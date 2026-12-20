import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { beforeAll, describe, expect, it } from 'vitest';
import * as schema from '../src/db/schema';
import type { Database } from '../src/db/client';
import { AuditService } from '../src/modules/platform/audit.service';
import { PortalService } from '../src/modules/portal/portal.service';

const memDb = drizzle(new PGlite(), { schema });
const db = memDb as unknown as Database;
const service = new PortalService(db, new AuditService(db));

let tenantAId = '';
let tenantBId = '';
let supplierId = '';
let otherSupplierId = '';
let customerId = '';
let poId = '';
let poOtherId = '';
let soId = '';
const actorId = randomUUID();
const orderCreator = randomUUID();

beforeAll(async () => {
  await memDb.execute(sql`set row_security = off`);
  await migrate(memDb, { migrationsFolder: path.resolve(__dirname, '../migrations') });
  const [tA] = await memDb.insert(schema.tenant).values({ tenantCode: 'PTLA', tenantName: '门户租户A' }).returning();
  const [tB] = await memDb.insert(schema.tenant).values({ tenantCode: 'PTLB', tenantName: '门户租户B' }).returning();
  tenantAId = tA.id;
  tenantBId = tB.id;
  const [s1] = await memDb.insert(schema.supplier).values({ tenantId: tenantAId, supplierCode: 'S1', supplierName: '供应商一' }).returning();
  supplierId = s1.id;
  const [s2] = await memDb.insert(schema.supplier).values({ tenantId: tenantAId, supplierCode: 'S2', supplierName: '供应商二' }).returning();
  otherSupplierId = s2.id;
  const [c1] = await memDb.insert(schema.customer).values({ tenantId: tenantAId, customerCode: 'C1', customerName: '客户一' }).returning();
  customerId = c1.id;
  const [po] = await memDb.insert(schema.purchaseOrder).values({
    tenantId: tenantAId, documentNo: 'PO-PORTAL-1', supplierId, businessDate: '2026-12-18', status: 'APPROVED',
    totalAmount: '100', taxAmount: '0', createdBy: orderCreator,
  }).returning();
  poId = po.id;
  const [poOther] = await memDb.insert(schema.purchaseOrder).values({
    tenantId: tenantAId, documentNo: 'PO-PORTAL-2', supplierId: otherSupplierId, businessDate: '2026-12-18', status: 'APPROVED',
    totalAmount: '50', taxAmount: '0', createdBy: orderCreator,
  }).returning();
  poOtherId = poOther.id;
  const [so] = await memDb.insert(schema.salesOrder).values({
    tenantId: tenantAId, documentNo: 'SO-PORTAL-1', customerId, businessDate: '2026-12-18', status: 'APPROVED',
    totalAmount: '200', taxAmount: '0', createdBy: orderCreator,
  }).returning();
  soId = so.id;
});

describe('供应链协同门户（受限令牌）', () => {
  it('创建/列出/撤销授权，租户隔离；无效合作方被拒', async () => {
    const created = await service.createToken(tenantAId, actorId, { partyType: 'SUPPLIER', partyId: supplierId }, {});
    expect(created.token).toHaveLength(48);
    expect(created.partyName).toBe('供应商一');
    expect((await service.listTokens(tenantAId)).items.some((t) => t.id === created.id)).toBe(true);
    expect((await service.listTokens(tenantBId)).items).toHaveLength(0);
    await expect(service.createToken(tenantAId, actorId, { partyType: 'SUPPLIER', partyId: randomUUID() }, {})).rejects.toMatchObject({ status: 400 });
  });

  it('供应商门户只能看到本主体订单；确认采购订单幂等并通知创建人', async () => {
    const token = (await service.createToken(tenantAId, actorId, { partyType: 'SUPPLIER', partyId: supplierId }, {})).token;
    const overview = await service.getOverview(token);
    expect(overview.partyName).toBe('供应商一');
    expect(overview.orders.map((o) => o.documentNo)).toEqual(['PO-PORTAL-1']);
    expect(overview.orders[0].confirmed).toBe(false);
    expect(overview.orders.some((o) => o.id === poOtherId)).toBe(false);

    const record = await service.confirmPurchaseOrder(token, poId, '交期确认', {});
    expect(record).toMatchObject({ action: 'PO_CONFIRM', orderNo: 'PO-PORTAL-1', alreadyConfirmed: false });
    const again = await service.confirmPurchaseOrder(token, poId, '重复确认', {});
    expect(again.alreadyConfirmed).toBe(true);
    expect(again.id).toBe(record.id);

    const after = await service.getOverview(token);
    expect(after.orders.find((o) => o.id === poId)!.confirmed).toBe(true);
    const notices = await db.select().from(schema.notification);
    expect(notices.some((n) => n.userId === orderCreator && n.title.includes('PO-PORTAL-1'))).toBe(true);

    // 其他主体的订单不可确认
    await expect(service.confirmPurchaseOrder(token, poOtherId, '', {})).rejects.toMatchObject({ status: 404 });
  });

  it('对账确认与质量反馈写入门户记录', async () => {
    const token = (await service.createToken(tenantAId, actorId, { partyType: 'SUPPLIER', partyId: supplierId }, {})).token;
    const statement = await service.confirmStatement(token, '对账无误', {});
    expect(statement.action).toBe('STATEMENT_CONFIRM');
    const feedback = await service.submitFeedback(token, { orderNo: 'PO-PORTAL-1', content: '包装需加固' }, {});
    expect(feedback).toMatchObject({ action: 'FEEDBACK', remark: '包装需加固' });
    const overview = await service.getOverview(token);
    expect(overview.records.some((r) => r.action === 'STATEMENT_CONFIRM')).toBe(true);
    expect(overview.records.some((r) => r.action === 'FEEDBACK')).toBe(true);
  });

  it('普通账号受RLS隔离，受限函数只解析有效门户令牌', async () => {
    const created = await service.createToken(tenantAId, actorId, { partyType: 'SUPPLIER', partyId: supplierId }, {});
    await db.execute(sql`create role portal_runtime_test nosuperuser nobypassrls`);
    await db.execute(sql`grant usage on schema public to portal_runtime_test`);
    await db.execute(sql`grant select, insert, update, delete on all tables in schema public to portal_runtime_test`);
    await db.execute(sql`grant execute on function public.resolve_portal_tenant(text) to portal_runtime_test`);
    await db.execute(sql`set row_security = on`);
    await db.execute(sql`set role portal_runtime_test`);
    try {
      expect(await db.select().from(schema.portalToken)).toHaveLength(0);
      const overview = await service.getOverview(created.token);
      expect(overview.partyName).toBe('供应商一');
      expect(overview.orders.map(o => o.id)).toEqual([poId]);
      await expect(service.getOverview('a'.repeat(48))).rejects.toMatchObject({ status: 404 });
    } finally {
      await db.execute(sql`reset role`);
      await db.execute(sql`set row_security = off`);
    }
  });

  it('客户门户只读本主体销售订单且不可确认采购订单；撤销/过期令牌失效', async () => {
    const customerToken = (await service.createToken(tenantAId, actorId, { partyType: 'CUSTOMER', partyId: customerId }, {})).token;
    const overview = await service.getOverview(customerToken);
    expect(overview.partyType).toBe('CUSTOMER');
    expect(overview.partyName).toBe('客户一');
    expect(overview.orders.map((o) => o.documentNo)).toEqual(['SO-PORTAL-1']);
    expect(overview.orders[0].id).toBe(soId);
    await expect(service.confirmPurchaseOrder(customerToken, poId, '', {})).rejects.toMatchObject({ status: 400 });

    const created = await service.createToken(tenantAId, actorId, { partyType: 'SUPPLIER', partyId: supplierId }, {});
    await service.revokeToken(tenantAId, actorId, created.id, {});
    await expect(service.getOverview(created.token)).rejects.toMatchObject({ status: 404 });

    const expired = await service.createToken(tenantAId, actorId, {
      partyType: 'SUPPLIER', partyId: supplierId, expiresAt: new Date(Date.now() - 3600e3).toISOString(),
    }, {});
    await expect(service.getOverview(expired.token)).rejects.toMatchObject({ status: 404 });
    await expect(service.getOverview('not-a-real-token')).rejects.toMatchObject({ status: 404 });
  });
});

import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { and, eq, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { beforeAll, describe, expect, it } from 'vitest';
import * as schema from '../src/db/schema';
import type { Database } from '../src/db/client';
import { AuditService } from '../src/modules/platform/audit.service';
import { SubscriptionService } from '../src/modules/subscriptions/subscription.service';

const db = drizzle(new PGlite(), { schema }) as unknown as Database;
const audit = new AuditService(db);
const subscriptions = new SubscriptionService(db, audit);

let tenantAId = '';
let tenantBId = '';
let ownerId = '';
const month = new Date().toISOString().slice(0, 7);

beforeAll(async () => {
  await db.execute(sql`set row_security = off`);
  await migrate(db as never, { migrationsFolder: path.resolve(__dirname, '../migrations') });
  const [tA] = await db.insert(schema.tenant).values({ tenantCode: 'SBA', tenantName: '订阅租户A' }).returning();
  const [tB] = await db.insert(schema.tenant).values({ tenantCode: 'SBB', tenantName: '订阅租户B' }).returning();
  tenantAId = tA.id;
  tenantBId = tB.id;
  ownerId = randomUUID();
  await db.insert(schema.userAccount).values({ id: ownerId, loginName: 'sub_owner', displayName: '订阅用户', passwordHash: 'x' });
  const [cust] = await db.insert(schema.customer).values({ tenantId: tA.id, customerCode: 'SBC-1', customerName: '订阅客户' }).returning();
  const [mat] = await db.insert(schema.material).values({ tenantId: tA.id, materialCode: 'SBM-1', materialName: '订阅物料' }).returning();
  const [wh] = await db.insert(schema.warehouse).values({ tenantId: tA.id, warehouseCode: 'SBW-1', warehouseName: '订阅仓' }).returning();
  await db.insert(schema.inventoryBalance).values({ tenantId: tA.id, warehouseId: wh.id, materialId: mat.id, qty: '0' });

  // 销售订单：本月已批准 100、草稿 1 张；上月完成 50
  await db.insert(schema.salesOrder).values([
    { tenantId: tA.id, documentNo: 'SO-SUB-1', customerId: cust.id, businessDate: `${month}-05`, status: 'APPROVED', totalAmount: '100.000000', taxAmount: '0' },
    { tenantId: tA.id, documentNo: 'SO-SUB-2', customerId: cust.id, businessDate: `${month}-06`, status: 'DRAFT', totalAmount: '20.000000', taxAmount: '0' },
    { tenantId: tA.id, documentNo: 'SO-SUB-3', customerId: cust.id, businessDate: '2026-01-10', status: 'COMPLETED', totalAmount: '50.000000', taxAmount: '0' },
  ]);
  // 已开具发票：销项税 13、进项税 3
  await db.insert(schema.invoice).values([
    {
      tenantId: tA.id, invoiceNo: 'INV-SUB-1', invoiceType: 'SALES', sourceOrderId: randomUUID(), sourceOrderNo: 'SO-SUB-1',
      amount: '100.000000', taxAmount: '13.000000', totalAmount: '113.000000', invoiceDate: `${month}-08`, status: 'ISSUED',
    },
    {
      tenantId: tA.id, invoiceNo: 'INV-SUB-2', invoiceType: 'PURCHASE', sourceOrderId: randomUUID(), sourceOrderNo: 'PO-SUB-1',
      amount: '20.000000', taxAmount: '3.000000', totalAmount: '23.000000', invoiceDate: `${month}-09`, status: 'ISSUED',
    },
  ]);
});

describe('报表订阅', () => {
  it('订阅 CRUD：创建、重名冲突 409、更新、列表含创建人、删除', async () => {
    const created = await subscriptions.create(tenantAId, ownerId, {
      name: '每日销售日报', reportType: 'SALES_SUMMARY', intervalMinutes: 1440, enabled: true,
    }, {});
    expect(created).toMatchObject({ name: '每日销售日报', reportType: 'SALES_SUMMARY', intervalMinutes: 1440 });
    await expect(subscriptions.create(tenantAId, ownerId, {
      name: '每日销售日报', reportType: 'TAX_SUMMARY', intervalMinutes: 60, enabled: true,
    }, {})).rejects.toMatchObject({ status: 409 });

    const updated = await subscriptions.update(tenantAId, ownerId, created.id, { intervalMinutes: 120, enabled: false }, {});
    expect(updated).toMatchObject({ intervalMinutes: 120, enabled: false });
    const listed = await subscriptions.list(tenantAId);
    const row = listed.items.find((i) => i.id === created.id)!;
    expect(row.createdByName).toBe('订阅用户');
    expect((await subscriptions.list(tenantBId)).items).toHaveLength(0);

    await subscriptions.remove(tenantAId, ownerId, created.id, {});
    await expect(subscriptions.update(tenantAId, ownerId, created.id, { enabled: true }, {})).rejects.toMatchObject({ status: 404 });
  });

  it('手动触发销售概览：生成摘要、站内通知、审计与 lastRunAt', async () => {
    const sub = await subscriptions.create(tenantAId, ownerId, {
      name: '销售概览推送', reportType: 'SALES_SUMMARY', intervalMinutes: 60, enabled: true,
    }, {});
    const sent = await subscriptions.runById(tenantAId, ownerId, sub.id);
    expect(sent.title).toContain('报表订阅');
    expect(sent.title).toContain('销售概览');
    expect(sent.content).toContain('销售订单共 3 张');
    expect(sent.content).toContain('已批准/完成 2');
    expect(sent.content).toContain('100.00 CNY');

    const notes = await db
      .select()
      .from(schema.notification)
      .where(and(eq(schema.notification.tenantId, tenantAId), eq(schema.notification.userId, ownerId), eq(schema.notification.type, 'REPORT_SUBSCRIPTION')));
    expect(notes.length).toBe(1);
    expect(notes[0].link).toBe('/reports');

    const [after] = await db.select().from(schema.reportSubscription).where(eq(schema.reportSubscription.id, sub.id));
    expect(after.lastRunAt).not.toBeNull();
    const events = await db.select().from(schema.auditEvent).where(eq(schema.auditEvent.action, 'report.subscription.run'));
    expect(events.length).toBe(1);
  });

  it('runDue 按周期执行启用订阅；税务与库存摘要内容正确', async () => {
    const tax = await subscriptions.create(tenantAId, ownerId, {
      name: '税务概览', reportType: 'TAX_SUMMARY', intervalMinutes: 60, enabled: true,
    }, {});
    const stock = await subscriptions.create(tenantAId, ownerId, {
      name: '库存概览', reportType: 'INVENTORY_SUMMARY', intervalMinutes: 60, enabled: false,
    }, {});
    const stockSent = await subscriptions.runById(tenantAId, ownerId, stock.id);
    expect(stockSent.content).toContain('仓库 1 个');
    expect(stockSent.content).toContain('低库存预警（可用量 ≤ 0）1 条');

    // 到期执行（含上一条手动触发的销售订阅——已过 lastRunAt，但周期 60 分钟未到 → 跳过）
    const first = await subscriptions.runDue();
    expect(first.ran).toBeGreaterThanOrEqual(1);
    expect(first.skipped).toBeGreaterThanOrEqual(1);

    const taxNotes = await db
      .select()
      .from(schema.notification)
      .where(and(eq(schema.notification.tenantId, tenantAId), eq(schema.notification.type, 'REPORT_SUBSCRIPTION')));
    const taxNote = taxNotes.find((n) => n.title.includes('税务概览'));
    expect(taxNote?.content).toContain('销项税额 13.00');
    expect(taxNote?.content).toContain('进项税额 3.00');
    expect(taxNote?.content).toContain('应纳增值税 10.00');

    // 立即再次 runDue：税务订阅周期未到 → 不再执行
    const second = await subscriptions.runDue();
    expect(second.ran).toBe(0);
    const [taxAfter] = await db.select().from(schema.reportSubscription).where(eq(schema.reportSubscription.id, tax.id));
    expect(taxAfter.lastRunAt).not.toBeNull();
  });
});

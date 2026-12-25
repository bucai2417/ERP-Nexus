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
import { InventoryService } from '../src/modules/inventory/inventory.service';
import { ExtendedService, extendedPermission, EXTENDED_ENTITIES } from '../src/modules/extended/extended.service';
import { LedgerService } from '../src/modules/finance/ledger.service';

const db = drizzle(new PGlite(), { schema }) as unknown as Database;
const audit = new AuditService(db);
const service = new ExtendedService(db, audit, new InventoryService(db, audit));
const actorId = randomUUID();
let tenantAId = '';
let tenantBId = '';

beforeAll(async () => {
  await db.execute(sql`set row_security = off`);
  await migrate(db as never, { migrationsFolder: path.resolve(__dirname, '../migrations') });
  const [tA] = await db.insert(schema.tenant).values({ tenantCode: 'EXTA', tenantName: '扩展租户A' }).returning();
  const [tB] = await db.insert(schema.tenant).values({ tenantCode: 'EXTB', tenantName: '扩展租户B' }).returning();
  tenantAId = tA.id;
  tenantBId = tB.id;
});

describe('扩展业务模块（合同/项目/预算/质量/资产/HR/制造/零售/电商/CRM）', () => {
  it('二十六个业务实体（含 CRM）与权限点均已注册', () => {
    expect(Object.keys(EXTENDED_ENTITIES).length).toBe(26);
    expect(extendedPermission('contracts', 'view')).toBe('contract:view');
    expect(extendedPermission('ecommerce-orders', 'manage')).toBe('ecommerce:manage');
    expect(extendedPermission('crm-leads', 'view')).toBe('crm:view');
  });

  it('合同创建/查询/更新/重复编码拦截', async () => {
    const created = await service.create('contracts', tenantAId, actorId, {
      contractCode: 'HT-001', title: '年度采购框架合同', partyType: 'SUPPLIER', partyName: '供应商一',
      amount: '12000.5', startDate: '2026-01-01', endDate: '2026-12-31', status: 'ACTIVE',
    }, {});
    expect(created.contractCode).toBe('HT-001');
    expect(created.amount).toBe('12000.500000');
    const list = await service.list('contracts', tenantAId, { page: 1, size: 20, keyword: '框架' });
    expect(list.total).toBe(1);
    const updated = await service.update('contracts', tenantAId, actorId, created.id, { status: 'COMPLETED' }, {});
    expect(updated.status).toBe('COMPLETED');
    await expect(service.create('contracts', tenantAId, actorId, { contractCode: 'HT-001', title: '重复' }, {})).rejects.toMatchObject({ status: 409 });
  });

  it('枚举与数值校验、跨租户不可见/不可改', async () => {
    await expect(service.create('contracts', tenantAId, actorId, { contractCode: 'HT-002', title: '非法', partyType: 'BAD' }, {})).rejects.toMatchObject({ status: 400 });
    await expect(service.create('contracts', tenantAId, actorId, { contractCode: 'HT-003', title: '非法', amount: 'abc' }, {})).rejects.toMatchObject({ status: 400 });
    const list = (await service.list('contracts', tenantAId, { page: 1, size: 20 })).items;
    expect((await service.list('contracts', tenantBId, { page: 1, size: 20 })).total).toBe(0);
    await expect(service.update('contracts', tenantBId, actorId, list[0].id, { title: 'hack' }, {})).rejects.toMatchObject({ status: 404 });
  });

  it('生产工单与电商订单字段规范化', async () => {
    const po = await service.create('production-orders', tenantAId, actorId, {
      productionNo: 'MO-001', productName: '装配产品 A', bomCode: 'BOM-001', quantity: 10, status: 'PLANNED', plannedStartDate: '2026-12-20',
    }, {});
    expect(po.quantity).toBe('10.000000');
    const ec = await service.create('ecommerce-orders', tenantAId, actorId, {
      orderNo: 'EC-001', channel: 'DOUYIN', platformOrderNo: 'P-9901', customerName: '买家甲', amount: '199.9', orderDate: '2026-12-18',
    }, {});
    expect(ec.amount).toBe('199.900000');
    expect((await service.list('ecommerce-orders', tenantAId, { page: 1, size: 20, status: 'PENDING' })).total).toBe(1);
  });

  it('固定资产折旧试算：购入次月起直线法、累计封顶原值、租户隔离', async () => {
    const asset = await service.create('assets', tenantAId, actorId, {
      assetCode: 'FA-001', assetName: '应用服务器', originalValue: '12000', usefulLifeMonths: 12,
      purchaseDate: '2026-01-15', status: 'IN_USE',
    }, {});
    const march = await service.assetDepreciation(tenantAId, '2026-03');
    expect(march.items.find((item) => item.id === asset.id)).toMatchObject({
      monthsUsed: 2, monthlyDepreciation: '1000.000000', accumulatedDepreciation: '2000.000000', netValue: '10000.000000',
    });
    expect(march.totalOriginalValue).toBe('12000.000000');
    const before = await service.assetDepreciation(tenantAId, '2025-12');
    expect(before.items.find((item) => item.id === asset.id)).toMatchObject({ monthsUsed: 0, accumulatedDepreciation: '0.000000' });
    const later = await service.assetDepreciation(tenantAId, '2027-06');
    expect(later.items.find((item) => item.id === asset.id)).toMatchObject({
      monthsUsed: 12, accumulatedDepreciation: '12000.000000', netValue: '0.000000',
    });
    expect((await service.assetDepreciation(tenantBId, '2026-03')).items).toHaveLength(0);
  });

  it('折旧入账：按本期增量生成凭证、期间幂等、凭证借贷平衡', async () => {
    const ledger = new LedgerService(db, audit);
    const result = await service.postAssetDepreciation(tenantAId, actorId, null, '2026-03', {});
    // 2026-03 累计 2000，2026-02 累计 1000，本期应计提 1000
    expect(result).toMatchObject({ period: '2026-03', totalAmount: '1000.000000', assetCount: 1 });
    expect(result.voucherNo).toMatch(/^JE-\d{6}-\d{4}$/);
    await expect(service.postAssetDepreciation(tenantAId, actorId, null, '2026-03', {})).rejects.toMatchObject({ status: 409 });
    expect((await service.assetDepreciation(tenantAId, '2026-03')).posted).toBe(true);
    expect((await service.assetDepreciation(tenantAId, '2026-04')).posted).toBe(false);

    const trial = await ledger.trialBalance(tenantAId, '2026-03');
    expect(trial.items.find((i) => i.accountCode === '1602')?.balance).toBe('-1000.000000');
    expect(trial.items.find((i) => i.accountCode === '6602')?.balance).toBe('1000.000000');
    expect(trial.totalDebit).toBe(trial.totalCredit);

    // 没有应计提折旧的期间与没有资产的租户均拒绝
    await expect(service.postAssetDepreciation(tenantAId, actorId, null, '2025-12', {})).rejects.toMatchObject({ status: 400 });
    await expect(service.postAssetDepreciation(tenantBId, actorId, null, '2026-03', {})).rejects.toMatchObject({ status: 400 });
  });
});

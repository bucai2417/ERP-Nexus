import 'reflect-metadata';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { and, eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as schema from '../src/db/schema';
import type { Database } from '../src/db/client';
import { AuditService } from '../src/modules/platform/audit.service';
import { InventoryService } from '../src/modules/inventory/inventory.service';
import { ExtendedService } from '../src/modules/extended/extended.service';
import { LedgerService } from '../src/modules/finance/ledger.service';

const pg = new PGlite();
const db = drizzle(pg, { schema }) as unknown as Database;
const audit = new AuditService(db);
const inventory = new InventoryService(db, audit);
const service = new ExtendedService(db, audit, inventory);
const ledger = new LedgerService(db, audit);
const actorId = randomUUID();

let tenantId = '';
let warehouseId = '';
let productId = '';
let rawId = '';

async function linesOf(entryId: string) {
  return db
    .select({
      code: schema.ledgerAccount.accountCode,
      debit: schema.journalLine.debit,
      credit: schema.journalLine.credit,
    })
    .from(schema.journalLine)
    .innerJoin(schema.ledgerAccount, eq(schema.ledgerAccount.id, schema.journalLine.accountId))
    .where(and(eq(schema.journalLine.tenantId, tenantId), eq(schema.journalLine.entryId, entryId)));
}

async function newOrder(no: string, quantity: string) {
  return service.create('production-orders', tenantId, actorId, {
    productionNo: no, productName: '成品P', bomCode: 'BOM-P', materialId: productId, warehouseId, quantity,
  }, {});
}

beforeAll(async () => {
  await migrate(db as never, { migrationsFolder: path.resolve(__dirname, '../migrations') });
  const [t] = await db.insert(schema.tenant).values({ tenantCode: 'MFGPART', tenantName: '分次生产租户' }).returning();
  tenantId = t.id;
  const ins = async (values: Partial<typeof schema.material.$inferInsert> & { materialCode: string; materialName: string }) => {
    const [row] = await db.insert(schema.material).values({ tenantId, ...values }).returning();
    return row.id;
  };
  productId = await ins({ materialCode: 'FG-P', materialName: '成品P', materialType: 'FINISHED', trackingType: 'NONE' });
  rawId = await ins({ materialCode: 'RM-P', materialName: '原料P', materialType: 'RAW', trackingType: 'NONE' });
  const wh = await inventory.createWarehouse(tenantId, actorId, { warehouseCode: 'WH-P', warehouseName: '生产仓' }, {});
  warehouseId = wh.id;
  const bomRow = await service.create('boms', tenantId, actorId, {
    bomCode: 'BOM-P', productName: '成品P', version: 'V1', status: 'ACTIVE',
  }, {});
  // 单位用量 2：每生产 1 件成品耗用 2 件原料
  await service.replaceBomLines(tenantId, actorId, bomRow.id, { lines: [{ materialId: rawId, quantity: '2' }] }, {});
  await inventory.createMovement(tenantId, actorId, {
    warehouseId, materialId: rawId, direction: 'IN', quantity: '1000', businessType: 'PURCHASE_IN', unitCost: '10',
  }, {});
});
afterAll(() => pg.close());

describe('生产工单：分次领料、部分完工与费用归集', () => {
  it('分次领料按基准数量扣减，累计不超过计划数量，领足后拒绝', async () => {
    const order = await newOrder('MO-P1', '10');
    const first = await service.issueProductionOrder(tenantId, actorId, order.id, { quantity: '4', businessDate: '2026-12-01' }, {});
    expect(first).toMatchObject({ issueQuantity: '4.000000', materialCost: '80.000000', totalMaterialCost: '80.000000' });
    expect(first.order).toMatchObject({ status: 'IN_PROGRESS', issuedQty: '4.000000' });

    const preview = await service.productionOrderIssuePreview(tenantId, order.id);
    expect(preview.order).toMatchObject({ issuedQty: '4.000000', remainingQty: '6.000000' });
    expect(preview.lines[0].requiredQty).toBe('12.000000');

    const second = await service.issueProductionOrder(tenantId, actorId, order.id, { businessDate: '2026-12-02' }, {});
    expect(second).toMatchObject({ issueQuantity: '6.000000', materialCost: '120.000000', totalMaterialCost: '200.000000' });
    expect(second.order).toMatchObject({ issuedQty: '10.000000', materialCost: '200.000000' });

    // 领足后再领被拒，超额也被拒
    await expect(service.issueProductionOrder(tenantId, actorId, order.id, {}, {})).rejects.toMatchObject({ status: 400 });
    const order2 = await newOrder('MO-P1B', '5');
    await expect(service.issueProductionOrder(tenantId, actorId, order2.id, { quantity: '6' }, {}))
      .rejects.toMatchObject({ status: 400 });

    const balances = await inventory.listBalances(tenantId, { page: 1, size: 50 });
    // 计划 10 × 单位用量 2 = 20 件原料
    expect(balances.items.find((b) => b.materialId === rawId)?.qty).toBe('980.000000');
  });

  it('部分完工多次入库：成本按累计完工分摊，工单保持生产中直至完工', async () => {
    const order = await newOrder('MO-P2', '10');
    await service.issueProductionOrder(tenantId, actorId, order.id, { businessDate: '2026-12-01' }, {});
    // 人工 100 + 制造费用 50，与领料成本 200 合计 350
    const cost = await service.recordProductionCost(tenantId, actorId, order.id, {
      laborCost: '100', overheadCost: '50', businessDate: '2026-12-01',
    }, {});
    expect(cost).toMatchObject({ laborCost: '100.000000', overheadCost: '50.000000' });
    expect(cost.voucherNo).toMatch(/^JE-/);
    const costLines = await linesOf(cost.entryId);
    expect(costLines.map((l) => [l.code, l.debit, l.credit]).sort()).toEqual([
      ['2211', '0.000000', '100.000000'],
      ['2241', '0.000000', '50.000000'],
      ['5001', '100.000000', '0.000000'],
      ['5001', '50.000000', '0.000000'],
    ]);

    const first = await service.completeProductionOrder(tenantId, actorId, order.id, { quantity: '4', businessDate: '2026-12-03' }, {});
    // 350 × 4 / 10 = 140
    expect(first).toMatchObject({ completedCost: '140.000000', cumulativeQty: '4.000000', cumulativeCost: '140.000000', closed: false });
    expect(first.order).toMatchObject({ status: 'IN_PROGRESS', completedQty: '4.000000', completedCost: '140.000000' });

    const second = await service.completeProductionOrder(tenantId, actorId, order.id, { quantity: '6', businessDate: '2026-12-04' }, {});
    // 累计 10/10 → 结转剩余 210 并自动结案
    expect(second).toMatchObject({ completedCost: '210.000000', cumulativeCost: '350.000000', closed: true });
    expect(second.order).toMatchObject({ status: 'COMPLETED', completedQty: '10.000000', completedCost: '350.000000', unitCost: '35.000000' });

    // 超出剩余可完工数量被拒
    const order3 = await newOrder('MO-P2B', '5');
    await service.issueProductionOrder(tenantId, actorId, order3.id, {}, {});
    await service.completeProductionOrder(tenantId, actorId, order3.id, { quantity: '3' }, {});
    await expect(service.completeProductionOrder(tenantId, actorId, order3.id, { quantity: '3' }, {}))
      .rejects.toMatchObject({ status: 400 });
  });

  it('强制结案把剩余成本一并结转，生产成本不留余额', async () => {
    const order = await newOrder('MO-P3', '10');
    await service.issueProductionOrder(tenantId, actorId, order.id, {}, {});
    const done = await service.completeProductionOrder(tenantId, actorId, order.id, { quantity: '6', final: true }, {});
    expect(done.closed).toBe(true);
    expect(done.order).toMatchObject({ status: 'COMPLETED', completedQty: '6.000000', completedCost: '200.000000' });
    await expect(service.completeProductionOrder(tenantId, actorId, order.id, { quantity: '1' }, {}))
      .rejects.toMatchObject({ status: 400 });
  });

  it('费用归集仅限生产中工单，金额必须大于 0', async () => {
    const planned = await newOrder('MO-P4', '5');
    await expect(service.recordProductionCost(tenantId, actorId, planned.id, { laborCost: '10' }, {}))
      .rejects.toMatchObject({ status: 400 });

    await service.issueProductionOrder(tenantId, actorId, planned.id, {}, {});
    await expect(service.recordProductionCost(tenantId, actorId, planned.id, { laborCost: '0', overheadCost: '0' }, {}))
      .rejects.toMatchObject({ status: 400 });

    const twice = await service.recordProductionCost(tenantId, actorId, planned.id, { laborCost: '10' }, {});
    const again = await service.recordProductionCost(tenantId, actorId, planned.id, { laborCost: '15' }, {});
    expect(twice.laborCost).toBe('10.000000');
    expect(again.laborCost).toBe('25.000000');
  });

  it('全部凭证借贷平衡，生产成本只留在制工单余额', async () => {
    const trial = await ledger.trialBalance(tenantId);
    expect(trial.totalDebit).toBe(trial.totalCredit);
    // 未完工工单的在产品成本留在 5001：MO-P1 领料 200 + MO-P2B 未完工 40 + MO-P4 领料 100 与人工 25
    const cost = trial.items.find((row) => row.accountCode === '5001');
    expect(cost?.balance).toBe('365.000000');
  });
});

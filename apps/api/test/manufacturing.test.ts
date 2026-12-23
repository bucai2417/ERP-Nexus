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
import { ExtendedService } from '../src/modules/extended/extended.service';
import { LedgerService } from '../src/modules/finance/ledger.service';

const memDb = drizzle(new PGlite(), { schema });
const db = memDb as unknown as Database;
const audit = new AuditService(db);
const inventory = new InventoryService(db, audit);
const service = new ExtendedService(db, audit, inventory);
const actorId = randomUUID();

let tenantA = '';
let tenantB = '';
let warehouseId = '';
let warehouseBId = '';
let productId = '';
let productBatchId = '';
let rawNormalId = '';
let rawBatchId = '';
let serviceMaterialId = '';
let disabledMaterialId = '';
let bomRow: Record<string, any>;
let orderId = '';

beforeAll(async () => {
  await memDb.execute(sql`set row_security = off`);
  await migrate(memDb, { migrationsFolder: path.resolve(__dirname, '../migrations') });
  const [tA] = await memDb.insert(schema.tenant).values({ tenantCode: 'MFGA', tenantName: '制造租户A' }).returning();
  const [tB] = await memDb.insert(schema.tenant).values({ tenantCode: 'MFGB', tenantName: '制造租户B' }).returning();
  tenantA = tA.id;
  tenantB = tB.id;
  const ins = async (values: Partial<typeof schema.material.$inferInsert> & { materialCode: string; materialName: string }) => {
    const [row] = await memDb.insert(schema.material).values({ tenantId: tenantA, ...values }).returning();
    return row.id;
  };
  productId = await ins({ materialCode: 'FG-01', materialName: '成品A', materialType: 'FINISHED', trackingType: 'NONE' });
  productBatchId = await ins({ materialCode: 'FG-02', materialName: '批次成品', materialType: 'FINISHED', trackingType: 'BATCH' });
  rawNormalId = await ins({ materialCode: 'RM-01', materialName: '通用原料', materialType: 'RAW' });
  rawBatchId = await ins({ materialCode: 'RM-02', materialName: '批次原料', materialType: 'RAW', trackingType: 'BATCH' });
  serviceMaterialId = await ins({ materialCode: 'SV-01', materialName: '安装服务', materialType: 'SERVICE' });
  disabledMaterialId = await ins({ materialCode: 'RM-03', materialName: '停用原料', status: 'DISABLED' });
  const wh = await inventory.createWarehouse(tenantA, actorId, { warehouseCode: 'WH-M', warehouseName: '生产仓' }, {});
  warehouseId = wh.id;
  const whB = await inventory.createWarehouse(tenantB, actorId, { warehouseCode: 'WH-B', warehouseName: 'B仓' }, {});
  warehouseBId = whB.id;
});

describe('制造执行：BOM 物料明细、生产领料与完工入库', () => {
  it('BOM 明细校验（重复/服务/停用/跨租户）并替换保存、列表带物料行数', async () => {
    bomRow = await service.create(
      'boms',
      tenantA,
      actorId,
      { bomCode: 'BOM-FG1', productName: '成品A', version: 'V1', status: 'ACTIVE' },
      {},
    );
    await expect(
      service.replaceBomLines(tenantA, actorId, bomRow.id, {
        lines: [
          { materialId: rawNormalId, quantity: '2' },
          { materialId: rawNormalId, quantity: '1' },
        ],
      }, {}),
    ).rejects.toMatchObject({ status: 400 });
    await expect(
      service.replaceBomLines(tenantA, actorId, bomRow.id, { lines: [{ materialId: serviceMaterialId, quantity: '1' }] }, {}),
    ).rejects.toMatchObject({ status: 400 });
    await expect(
      service.replaceBomLines(tenantA, actorId, bomRow.id, { lines: [{ materialId: disabledMaterialId, quantity: '1' }] }, {}),
    ).rejects.toMatchObject({ status: 400 });
    await expect(
      service.replaceBomLines(tenantB, actorId, bomRow.id, { lines: [{ materialId: rawNormalId, quantity: '1' }] }, {}),
    ).rejects.toMatchObject({ status: 404 });

    const saved = await service.replaceBomLines(tenantA, actorId, bomRow.id, {
      lines: [
        { materialId: rawNormalId, quantity: '2' },
        { materialId: rawBatchId, quantity: '0.5', remark: '按批领用' },
      ],
    }, {});
    expect(saved.items).toHaveLength(2);
    expect(saved.items.map((line) => line.lineNo)).toEqual([1, 2]);
    expect(saved.items[0]).toMatchObject({ materialId: rawNormalId, quantity: '2.000000' });
    expect(saved.items[1]).toMatchObject({ quantity: '0.500000', remark: '按批领用', trackingType: 'BATCH' });

    const listed = await service.list('boms', tenantA, { page: 1, size: 20 });
    expect((listed.items[0] as Record<string, unknown>).lineCount).toBe(2);
    const lines = await service.listBomLines(tenantA, bomRow.id);
    expect(lines.bom.bomCode).toBe('BOM-FG1');
  });

  it('生产工单创建：状态只能为已计划，校验物料与仓库有效性及租户归属', async () => {
    await expect(
      service.create('production-orders', tenantA, actorId, {
        productionNo: 'MO-BAD1', productName: '成品A', materialId: productId, warehouseId, quantity: '10', status: 'IN_PROGRESS',
      }, {}),
    ).rejects.toMatchObject({ status: 400 });
    await expect(
      service.create('production-orders', tenantA, actorId, {
        productionNo: 'MO-BAD2', productName: '成品A', materialId: serviceMaterialId, warehouseId, quantity: '10',
      }, {}),
    ).rejects.toMatchObject({ status: 400 });
    await expect(
      service.create('production-orders', tenantA, actorId, {
        productionNo: 'MO-BAD3', productName: '成品A', materialId: productId, warehouseId: warehouseBId, quantity: '10',
      }, {}),
    ).rejects.toMatchObject({ status: 400 });
    await expect(
      service.create('production-orders', tenantA, actorId, {
        productionNo: 'MO-BAD4', productName: '成品A', materialId: 'not-a-uuid', warehouseId, quantity: '10',
      }, {}),
    ).rejects.toMatchObject({ status: 400 });

    const created = await service.create('production-orders', tenantA, actorId, {
      productionNo: 'MO-001', productName: '成品A', bomCode: 'BOM-FG1', materialId: productId, warehouseId, quantity: '10',
    }, {});
    expect(created.status).toBe('PLANNED');
    expect(created.materialId).toBe(productId);
    orderId = created.id;

    const listed = await service.list('production-orders', tenantA, { page: 1, size: 20 });
    const row = listed.items.find((item) => item.id === orderId) as Record<string, unknown>;
    expect(row).toMatchObject({
      materialName: '成品A', materialTrackingType: 'NONE', warehouseName: '生产仓', status: 'PLANNED',
    });
  });

  it('领料预览与领料：缺批次/库存不足整体回滚，成功后按用量扣减并置为生产中', async () => {
    await inventory.createMovement(tenantA, actorId, {
      warehouseId, materialId: rawNormalId, direction: 'IN', quantity: '1000', businessType: 'PURCHASE_IN',
    }, {});
    await inventory.createMovement(tenantA, actorId, {
      warehouseId, materialId: rawBatchId, direction: 'IN', quantity: '3', businessType: 'PURCHASE_IN', batchNo: 'RB-001',
    }, {});

    const preview = await service.productionOrderIssuePreview(tenantA, orderId);
    expect(preview.bom.bomCode).toBe('BOM-FG1');
    expect(preview.warehouseName).toBe('生产仓');
    expect(preview.lines.map((line) => line.requiredQty)).toEqual(['20.000000', '5.000000']);
    expect(preview.lines[1].batches).toEqual([{ batchNo: 'RB-001', quantity: '3.000000', expiryDate: null }]);

    const beforeTx = (await inventory.listTransactions(tenantA, { page: 1, size: 100 })).total;
    await expect(
      service.issueProductionOrder(tenantA, actorId, orderId, { batches: [{ materialId: rawBatchId, batchNo: 'RB-001' }] }, {}),
    ).rejects.toMatchObject({ status: 400 });
    const afterFail = await inventory.listBalances(tenantA, { page: 1, size: 50 });
    expect(afterFail.items.find((b) => b.materialId === rawNormalId)?.qty).toBe('1000.000000');
    expect((await inventory.listTransactions(tenantA, { page: 1, size: 100 })).total).toBe(beforeTx);
    let orders = await service.list('production-orders', tenantA, { page: 1, size: 20 });
    expect(orders.items.find((item) => item.id === orderId)?.status).toBe('PLANNED');

    await inventory.createMovement(tenantA, actorId, {
      warehouseId, materialId: rawBatchId, direction: 'IN', quantity: '10', businessType: 'PURCHASE_IN', batchNo: 'RB-002',
    }, {});
    const issued = await service.issueProductionOrder(tenantA, actorId, orderId, {
      businessDate: '2026-12-21',
      batches: [{ materialId: rawBatchId, batchNo: 'RB-002' }],
    }, {});
    expect(issued.order.status).toBe('IN_PROGRESS');
    expect(issued.issuedLineCount).toBe(2);

    const balances = await inventory.listBalances(tenantA, { page: 1, size: 50 });
    expect(balances.items.find((b) => b.materialId === rawNormalId)?.qty).toBe('980.000000');
    const batches = await inventory.listBatches(tenantA, { page: 1, size: 50, materialId: rawBatchId });
    expect(batches.items.find((b) => b.batchNo === 'RB-001')?.quantity).toBe('3.000000');
    expect(batches.items.find((b) => b.batchNo === 'RB-002')?.quantity).toBe('5.000000');

    const txList = await inventory.listTransactions(tenantA, { page: 1, size: 100 });
    const issueTx = txList.items.filter((t) => t.businessType === 'PRODUCTION_ISSUE');
    expect(issueTx).toHaveLength(2);
    expect(issueTx.map((t) => t.quantity).sort()).toEqual(['20.000000', '5.000000']);
    expect(issueTx.every((t) => t.direction === 'OUT')).toBe(true);

    await expect(service.issueProductionOrder(tenantA, actorId, orderId, {}, {})).rejects.toMatchObject({ status: 400 });
    orders = await service.list('production-orders', tenantA, { page: 1, size: 20 });
    expect(orders.items.find((item) => item.id === orderId)?.status).toBe('IN_PROGRESS');
  });

  it('领料后工单不可改产品/BOM/仓库/数量或手工改状态，已计划工单可取消', async () => {
    await expect(service.update('production-orders', tenantA, actorId, orderId, { quantity: '20' }, {})).rejects.toMatchObject({ status: 400 });
    await expect(service.update('production-orders', tenantA, actorId, orderId, { status: 'COMPLETED' }, {})).rejects.toMatchObject({ status: 400 });
    await expect(service.update('production-orders', tenantA, actorId, orderId, { status: 'CANCELLED' }, {})).rejects.toMatchObject({ status: 400 });

    const cancelOrder = await service.create('production-orders', tenantA, actorId, {
      productionNo: 'MO-CANCEL', productName: '成品A', bomCode: 'BOM-FG1', materialId: productId, warehouseId, quantity: '1',
    }, {});
    const cancelled = await service.update('production-orders', tenantA, actorId, cancelOrder.id, { status: 'CANCELLED' }, {});
    expect(cancelled.status).toBe('CANCELLED');
    await expect(service.issueProductionOrder(tenantA, actorId, cancelOrder.id, {}, {})).rejects.toMatchObject({ status: 400 });
    await expect(service.completeProductionOrder(tenantA, actorId, cancelOrder.id, { quantity: '1' }, {})).rejects.toMatchObject({ status: 400 });
  });

  it('完工入库：仅生产中工单可入库，产成品入库、重复入库被拒，完工后不可改数量', async () => {
    const done = await service.completeProductionOrder(tenantA, actorId, orderId, { quantity: '9.5', final: true, businessDate: '2026-12-21' }, {});
    expect(done.order).toMatchObject({ status: 'COMPLETED', completedQty: '9.500000' });
    const balances = await inventory.listBalances(tenantA, { page: 1, size: 50 });
    expect(balances.items.find((b) => b.materialId === productId)?.qty).toBe('9.500000');

    await expect(service.completeProductionOrder(tenantA, actorId, orderId, { quantity: '1' }, {})).rejects.toMatchObject({ status: 400 });
    await expect(service.update('production-orders', tenantA, actorId, orderId, { quantity: '5' }, {})).rejects.toMatchObject({ status: 400 });

    const txList = await inventory.listTransactions(tenantA, { page: 1, size: 100 });
    expect(txList.items.find((t) => t.businessType === 'PRODUCTION_IN')).toMatchObject({
      materialId: productId, direction: 'IN', quantity: '9.500000',
    });
  });

  it('批次型产成品：未领料不能完工，完工须提供批次并生成批次库存', async () => {
    const bom2 = await service.create(
      'boms',
      tenantA,
      actorId,
      { bomCode: 'BOM-FG2', productName: '批次成品', version: 'V1', status: 'ACTIVE' },
      {},
    );
    await service.replaceBomLines(tenantA, actorId, bom2.id, { lines: [{ materialId: rawNormalId, quantity: '1' }] }, {});
    const order = await service.create('production-orders', tenantA, actorId, {
      productionNo: 'MO-002', productName: '批次成品', bomCode: 'BOM-FG2', materialId: productBatchId, warehouseId, quantity: '2',
    }, {});
    await expect(service.completeProductionOrder(tenantA, actorId, order.id, { quantity: '2' }, {})).rejects.toMatchObject({ status: 400 });

    const issued = await service.issueProductionOrder(tenantA, actorId, order.id, {}, {});
    expect(issued.order.status).toBe('IN_PROGRESS');
    await expect(service.completeProductionOrder(tenantA, actorId, order.id, { quantity: '2' }, {})).rejects.toMatchObject({ status: 400 });
    const done = await service.completeProductionOrder(
      tenantA,
      actorId,
      order.id,
      { quantity: '2', batchNo: 'FG-B1', expiryDate: '2027-12-31' },
      {},
    );
    expect(done.order).toMatchObject({ status: 'COMPLETED', completedQty: '2.000000' });

    const batches = await inventory.listBatches(tenantA, { page: 1, size: 50, materialId: productBatchId });
    expect(batches.items.find((b) => b.batchNo === 'FG-B1')).toMatchObject({ quantity: '2.000000', expiryDate: '2027-12-31' });
  });

  it('工单成本核算：领料按移动加权成本入账，完工按计划数量分摊并生成凭证', async () => {
    const ledger = new LedgerService(db, audit);
    const [raw] = await memDb.insert(schema.material).values({
      tenantId: tenantA, materialCode: 'RM-COST', materialName: '成本原料', materialType: 'RAW', trackingType: 'NONE',
    }).returning();
    await inventory.createMovement(tenantA, actorId, {
      warehouseId, materialId: raw.id, direction: 'IN', quantity: '100', businessType: 'PURCHASE_IN', unitCost: '10',
    }, {});
    const bomCost = await service.create('boms', tenantA, actorId, {
      bomCode: 'BOM-COST', productName: '成品A', version: 'V1', status: 'ACTIVE',
    }, {});
    await service.replaceBomLines(tenantA, actorId, bomCost.id, { lines: [{ materialId: raw.id, quantity: '2' }] }, {});
    const order = await service.create('production-orders', tenantA, actorId, {
      productionNo: 'MO-COST', productName: '成品A', bomCode: 'BOM-COST', materialId: productId, warehouseId, quantity: '5',
    }, {});

    const issued = await service.issueProductionOrder(tenantA, actorId, order.id, { businessDate: '2026-12-21' }, {});
    // 领用 2 × 5 = 10 件，移动加权成本 10 → 领料成本 100
    expect(issued.materialCost).toBe('100.000000');
    const issueEntries = await ledger.listJournalEntries(tenantA, { page: 1, size: 20, sourceType: 'PRODUCTION_ISSUE' });
    expect(issueEntries.total).toBe(1);
    const issueDetail = await ledger.getJournalEntry(tenantA, issueEntries.items[0].id);
    expect(issueDetail.lines.map((l) => [l.accountCode, l.debit, l.credit])).toEqual([
      ['5001', '100.000000', '0.000000'],
      ['1403', '0.000000', '100.000000'],
    ]);

    const done = await service.completeProductionOrder(tenantA, actorId, order.id, { quantity: '5', businessDate: '2026-12-21' }, {});
    expect(done.completedCost).toBe('100.000000');
    expect(done.unitCost).toBe('20.000000');
    const completeEntries = await ledger.listJournalEntries(tenantA, { page: 1, size: 20, sourceType: 'PRODUCTION_COMPLETE' });
    expect(completeEntries.total).toBe(1);
    const completeDetail = await ledger.getJournalEntry(tenantA, completeEntries.items[0].id);
    expect(completeDetail.lines.map((l) => [l.accountCode, l.debit, l.credit])).toEqual([
      ['1405', '100.000000', '0.000000'],
      ['5001', '0.000000', '100.000000'],
    ]);

    const trial = await ledger.trialBalance(tenantA);
    expect(trial.totalDebit).toBe(trial.totalCredit);
    const txList = await inventory.listTransactions(tenantA, { page: 1, size: 200 });
    const inTx = txList.items.find((t) => t.businessType === 'PRODUCTION_IN' && t.materialId === productId && t.quantity === '5.000000');
    expect(inTx?.unitCost).toBe('20.000000');
  });

  it('租户隔离：跨租户不可读取 BOM 明细、领料预览、领料或修改工单', async () => {
    await expect(service.listBomLines(tenantB, bomRow.id)).rejects.toMatchObject({ status: 404 });
    await expect(service.productionOrderIssuePreview(tenantB, orderId)).rejects.toMatchObject({ status: 404 });
    await expect(service.issueProductionOrder(tenantB, actorId, orderId, {}, {})).rejects.toMatchObject({ status: 404 });
    await expect(service.completeProductionOrder(tenantB, actorId, orderId, { quantity: '1' }, {})).rejects.toMatchObject({ status: 404 });
    await expect(service.update('production-orders', tenantB, actorId, orderId, { remark: 'x' }, {})).rejects.toMatchObject({ status: 404 });
  });
});

import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { beforeAll, describe, expect, it } from 'vitest';
import type { Database } from '../src/db/client';
import * as schema from '../src/db/schema';
import { material, tenant } from '../src/db/schema';
import { InventoryService } from '../src/modules/inventory/inventory.service';
import { AuditService } from '../src/modules/platform/audit.service';

const memDb = drizzle(new PGlite(), { schema });
const db = memDb as unknown as Database;
const service = new InventoryService(db, new AuditService(db));

let tenantAId = '';
let tenantBId = '';
let materialId = '';
let warehouseId = '';
const actorId = randomUUID();

beforeAll(async () => {
  await memDb.execute(sql`set row_security = off`);
  await migrate(memDb, { migrationsFolder: path.resolve(__dirname, '../migrations') });
  const [tA] = await memDb.insert(tenant).values({ tenantCode: 'INA', tenantName: '库存租户A' }).returning();
  const [tB] = await memDb.insert(tenant).values({ tenantCode: 'INB', tenantName: '库存租户B' }).returning();
  tenantAId = tA.id;
  tenantBId = tB.id;
  const [m] = await memDb.insert(material).values({ tenantId: tA.id, materialCode: 'M1', materialName: '物料一' }).returning();
  materialId = m.id;
});

describe('库存模块', () => {
  it('创建仓库并入库 → 余额增加', async () => {
    const wh = await service.createWarehouse(tenantAId, actorId, { warehouseCode: 'WH01', warehouseName: '主仓库' }, {});
    warehouseId = wh.id;
    const result = await service.createMovement(
      tenantAId,
      actorId,
      { warehouseId, materialId, direction: 'IN', quantity: '10', businessType: 'PURCHASE_IN' },
      {},
    );
    expect(result.balance?.qty).toBe('10.000000');
    const bal = await service.listBalances(tenantAId, { page: 1, size: 20 });
    expect(bal.total).toBe(1);
    expect(bal.items[0].qty).toBe('10.000000');
  });

  it('出库扣减；库存不足时报错且余额不变', async () => {
    const out = await service.createMovement(tenantAId, actorId, { warehouseId, materialId, direction: 'OUT', quantity: '3' }, {});
    expect(out.balance?.qty).toBe('7.000000');
    await expect(
      service.createMovement(tenantAId, actorId, { warehouseId, materialId, direction: 'OUT', quantity: '100' }, {}),
    ).rejects.toMatchObject({ status: 400 });
    const bal = await service.listBalances(tenantAId, { page: 1, size: 20 });
    expect(bal.items[0].qty).toBe('7.000000');
  });

  it('库存流水记录完整', async () => {
    const tx = await service.listTransactions(tenantAId, { page: 1, size: 20 });
    expect(tx.total).toBe(2);
    expect(tx.items.map((t) => t.direction).sort()).toEqual(['IN', 'OUT']);
    const summary = await service.getSummary(tenantAId);
    expect(summary.warehouseCount).toBe(1);
    expect(summary.balanceCount).toBe(1);
    expect(summary.transactionCount).toBe(2);
  });

  it('幂等重试不得重复记账，载荷变更返回 409', async () => {
    const input = { warehouseId, materialId, direction: 'IN' as const, quantity: '0.000001' };
    const key = randomUUID();
    const first = await service.createMovement(tenantAId, actorId, input, {}, key);
    const replay = await service.createMovement(tenantAId, actorId, input, {}, key);
    expect(first.transaction.id).toBe(replay.transaction.id);
    await expect(service.createMovement(tenantAId, actorId, { ...input, quantity: '9' }, {}, key)).rejects.toMatchObject({ status: 409 });
    const summary = await service.getSummary(tenantAId);
    expect(summary.transactionCount).toBe(3);
    expect(summary.quantityByUnit).toEqual([{ unit: 'PCS', quantity: '7.000001' }]);
  });

  it('出库不能动用预留量，错误方向不产生流水，不同单位分开汇总', async () => {
    await memDb.update(schema.inventoryBalance).set({ reservedQty: '2' });
    const input = { warehouseId, materialId, direction: 'OUT' as const, quantity: '6' };
    await expect(service.createMovement(tenantAId, actorId, input, {})).rejects.toMatchObject({ status: 400 });
    await expect(service.createMovement(tenantAId, actorId, { ...input, quantity: '1', businessType: 'PURCHASE_IN' }, {})).rejects.toMatchObject({ status: 400 });
    const [m] = await memDb.insert(material).values({ tenantId: tenantAId, materialCode: 'KG-A', materialName: '原料', uomCode: 'KG' }).returning();
    await service.createMovement(tenantAId, actorId, { warehouseId, materialId: m.id, quantity: '2.5', direction: 'IN' }, {});
    const summary = await service.getSummary(tenantAId);
    expect(summary.transactionCount).toBe(4);
    expect(summary.quantityByUnit).toEqual([{ unit: 'KG', quantity: '2.500000' }, { unit: 'PCS', quantity: '7.000001' }]);
    expect((await memDb.select().from(schema.auditEvent))).toHaveLength(5);
    expect((await memDb.select().from(schema.outboxEvent))).toHaveLength(5);
  });

  it('盘点单待审批：自审拦截、审批后按差异调整、驳回不动库存', async () => {
    const approverId = randomUUID();
    const currentQty = async () => (await service.listBalances(tenantAId, { page: 1, size: 20 }))
      .items.find((item) => item.warehouseId === warehouseId && item.materialId === materialId)?.qty;
    expect(await currentQty()).toBe('7.000001');

    const count = await service.createStockCount(tenantAId, actorId, null, {
      warehouseId, countDate: '2026-12-20', remark: '月度盘点',
      lines: [{ materialId, countedQty: '6' }],
    }, {});
    expect(count.status).toBe('PENDING_APPROVAL');
    expect(await currentQty()).toBe('7.000001');
    await expect(service.approveStockCount(tenantAId, actorId, count.id, {}, {})).rejects.toMatchObject({ status: 400 });

    const approved = await service.approveStockCount(tenantAId, approverId, count.id, { reason: '差异属实' }, {});
    expect(approved.status).toBe('APPROVED');
    expect(approved.lines[0]).toMatchObject({ systemQty: '7.000001', countedQty: '6.000000', diffQty: '-1.000001' });
    expect(await currentQty()).toBe('6.000000');
    expect((await service.listStockCounts(tenantAId, { page: 1, size: 20 })).items.find((item) => item.id === count.id)?.status).toBe('APPROVED');

    const rejectedCount = await service.createStockCount(tenantAId, actorId, null, {
      warehouseId, countDate: '2026-12-20', lines: [{ materialId, countedQty: '10' }],
    }, {});
    await expect(service.rejectStockCount(tenantAId, approverId, rejectedCount.id, { reason: '' }, {})).rejects.toMatchObject({ status: 400 });
    const rejected = await service.rejectStockCount(tenantAId, approverId, rejectedCount.id, { reason: '数量复核有误' }, {});
    expect(rejected).toMatchObject({ status: 'REJECTED', reviewNote: '数量复核有误' });
    expect(await currentQty()).toBe('6.000000');
    await expect(service.approveStockCount(tenantAId, approverId, rejectedCount.id, {}, {})).rejects.toMatchObject({ status: 400 });
    expect((await service.listStockCounts(tenantBId, { page: 1, size: 20 })).total).toBe(0);
    await expect(service.getStockCount(tenantBId, count.id)).rejects.toMatchObject({ status: 404 });
  });

  it('租户隔离：B 看不到 A 的库存', async () => {
    expect((await service.listBalances(tenantBId, { page: 1, size: 20 })).total).toBe(0);
    expect((await service.listWarehouses(tenantBId, { page: 1, size: 20 })).total).toBe(0);
  });
});

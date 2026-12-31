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
import { InventoryService } from '../src/modules/inventory/inventory.service';
import { AlertsService } from '../src/modules/alerts/alerts.service';

const memDb = drizzle(new PGlite(), { schema });
const db = memDb as unknown as Database;
const inventory = new InventoryService(db, new AuditService(db));
const alerts = new AlertsService(db);

let tenantId = '';
let warehouseId = '';
let warehouse2Id = '';
let materialId = '';
let batchMaterialId = '';
let openingMaterialId = '';
const actorId = randomUUID();

function dateOffset(days: number): string {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

beforeAll(async () => {
  await memDb.execute(sql`set row_security = off`);
  await migrate(memDb, { migrationsFolder: path.resolve(__dirname, '../migrations') });
  const [t] = await memDb.insert(schema.tenant).values({ tenantCode: 'BTA', tenantName: '批次租户' }).returning();
  tenantId = t.id;
  const [w] = await memDb.insert(schema.warehouse).values({ tenantId, warehouseCode: 'W1', warehouseName: '主仓' }).returning();
  warehouseId = w.id;
  const [w2] = await memDb.insert(schema.warehouse).values({ tenantId, warehouseCode: 'W2', warehouseName: '期初仓' }).returning();
  warehouse2Id = w2.id;
  const [m] = await memDb.insert(schema.material).values({ tenantId, materialCode: 'M1', materialName: '普通物料', trackingType: 'NONE' }).returning();
  materialId = m.id;
  const [bm] = await memDb.insert(schema.material).values({ tenantId, materialCode: 'M2', materialName: '批次物料', trackingType: 'BATCH' }).returning();
  batchMaterialId = bm.id;
  const [om] = await memDb.insert(schema.material).values({ tenantId, materialCode: 'M3', materialName: '期初物料', trackingType: 'NONE' }).returning();
  openingMaterialId = om.id;
});

describe('批次管理、移动加权平均成本与期初建账', () => {
  it('移动加权平均：入库 10@2 → 出库 4 → 入库 10@3，结存 16 平均成本 2.625 价值 42', async () => {
    const pause = () => new Promise((r) => setTimeout(r, 5));
    await inventory.createMovement(tenantId, actorId, { warehouseId, materialId, direction: 'IN', quantity: '10', unitCost: '2', businessType: 'PURCHASE_IN', businessDate: '2026-12-01' }, {});
    await pause();
    await inventory.createMovement(tenantId, actorId, { warehouseId, materialId, direction: 'OUT', quantity: '4', businessType: 'SALES_OUT', businessDate: '2026-12-02' }, {});
    await pause();
    await inventory.createMovement(tenantId, actorId, { warehouseId, materialId, direction: 'IN', quantity: '10', unitCost: '3', businessType: 'PURCHASE_IN', businessDate: '2026-12-03' }, {});
    const valuation = await inventory.getValuation(tenantId);
    const row = valuation.items.find((i) => i.materialId === materialId)!;
    expect(row.qty).toBe('16.000000');
    expect(row.avgCost).toBe('2.625000');
    expect(row.value).toBe('42.000000');
    expect(valuation.totalValue).toBe('42.000000');
  });

  it('批次物料必须带批次号；批次出入库增减与不足拦截；批次临期预警', async () => {
    await expect(inventory.createMovement(tenantId, actorId, {
      warehouseId, materialId: batchMaterialId, direction: 'IN', quantity: '5',
    }, {})).rejects.toMatchObject({ status: 400 });

    const expiry = dateOffset(5);
    await inventory.createMovement(tenantId, actorId, {
      warehouseId, materialId: batchMaterialId, direction: 'IN', quantity: '5', unitCost: '1', batchNo: 'B-001', expiryDate: expiry,
    }, {});
    await inventory.createMovement(tenantId, actorId, {
      warehouseId, materialId: batchMaterialId, direction: 'IN', quantity: '3', unitCost: '1', batchNo: 'B-001',
    }, {});
    await inventory.createMovement(tenantId, actorId, {
      warehouseId, materialId: batchMaterialId, direction: 'OUT', quantity: '4', batchNo: 'B-001',
    }, {});
    const batches = await inventory.listBatches(tenantId, { page: 1, size: 20, keyword: 'B-001' });
    expect(batches.items).toHaveLength(1);
    expect(batches.items[0]).toMatchObject({ batchNo: 'B-001', quantity: '4.000000', expiryDate: expiry, materialName: '批次物料' });

    await expect(inventory.createMovement(tenantId, actorId, {
      warehouseId, materialId: batchMaterialId, direction: 'OUT', quantity: '5', batchNo: 'B-001',
    }, {})).rejects.toMatchObject({ status: 400 });

    const alertData = await alerts.list(tenantId);
    const batchAlert = alertData.items.find((i) => i.type === 'BATCH_EXPIRING');
    expect(batchAlert).toBeTruthy();
    expect(batchAlert!.severity).toBe('WARNING');
    expect(batchAlert!.detail).toContain('B-001');
  });

  it('期初建账：无流水时可录入并进入成本，重复期初被拒', async () => {
    const result = await inventory.createOpeningStock(tenantId, actorId, {
      warehouseId: warehouse2Id,
      openingDate: '2026-12-01',
      lines: [{ materialId: openingMaterialId, quantity: '7', unitCost: '1.5' }],
    }, {});
    expect(result.count).toBe(1);
    const valuation = await inventory.getValuation(tenantId);
    const row = valuation.items.find((i) => i.materialId === openingMaterialId)!;
    expect(row.qty).toBe('7.000000');
    expect(row.avgCost).toBe('1.500000');
    expect(row.value).toBe('10.500000');

    await expect(inventory.createOpeningStock(tenantId, actorId, {
      warehouseId: warehouse2Id,
      openingDate: '2026-12-01',
      lines: [{ materialId: openingMaterialId, quantity: '1' }],
    }, {})).rejects.toMatchObject({ status: 400 });
  });

  it('序列号物料：出入库校验唯一序列号与数量，并同步台账状态', async () => {
    const [sm] = await memDb.insert(schema.material).values({
      tenantId, materialCode: 'SN-M1', materialName: '序列号物料', trackingType: 'SERIAL',
    }).returning();
    const meta = {};

    await expect(inventory.createMovement(tenantId, actorId, {
      warehouseId, materialId: sm.id, direction: 'IN', quantity: '2', batchNo: 'SN-001',
    }, meta)).rejects.toMatchObject({ status: 400 });

    await inventory.createMovement(tenantId, actorId, {
      warehouseId, materialId: sm.id, direction: 'IN', quantity: '1', batchNo: 'SN-001',
    }, meta);
    const [created] = await memDb.select().from(schema.inventorySerial)
      .where(and(eq(schema.inventorySerial.tenantId, tenantId), eq(schema.inventorySerial.serialNo, 'SN-001')));
    expect(created.status).toBe('IN_STOCK');
    expect(created.warehouseId).toBe(warehouseId);
    expect(created.materialId).toBe(sm.id);

    await expect(inventory.createMovement(tenantId, actorId, {
      warehouseId, materialId: sm.id, direction: 'IN', quantity: '1', batchNo: 'SN-001',
    }, meta)).rejects.toMatchObject({ status: 400 });

    await expect(inventory.createMovement(tenantId, actorId, {
      warehouseId, materialId: sm.id, direction: 'OUT', quantity: '1', batchNo: 'SN-999',
    }, meta)).rejects.toMatchObject({ status: 400 });

    await inventory.createMovement(tenantId, actorId, {
      warehouseId, materialId: sm.id, direction: 'OUT', quantity: '1', batchNo: 'SN-001',
    }, meta);
    const [issued] = await memDb.select().from(schema.inventorySerial)
      .where(eq(schema.inventorySerial.id, created.id));
    expect(issued.status).toBe('OUT');
    expect(issued.outboundDate).toBeTruthy();

    await expect(inventory.createMovement(tenantId, actorId, {
      warehouseId, materialId: sm.id, direction: 'OUT', quantity: '1', batchNo: 'SN-001',
    }, meta)).rejects.toMatchObject({ status: 400 });
  });
});

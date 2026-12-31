import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { and, eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PERMISSIONS as P } from '@nexus/shared';
import * as schema from '../src/db/schema';
import type { Database } from '../src/db/client';
import { AuditService } from '../src/modules/platform/audit.service';
import { InventoryService } from '../src/modules/inventory/inventory.service';
import { MrpPurchaseService } from '../src/modules/planning/mrp-purchase.service';
import { MrpService } from '../src/modules/planning/mrp.service';
import { PurchaseOrderService } from '../src/modules/purchase/purchase-order.service';
import { OutboxService } from '../src/modules/platform/outbox.service';
import { addMembers } from './members';

const pg = new PGlite();
const memory = drizzle(pg, { schema });
const db = memory as unknown as Database;
const audit = new AuditService(db);
const inventory = new InventoryService(db, audit);
const purchase = new PurchaseOrderService(db, audit, null as never, null as never);
const mrpPurchase = new MrpPurchaseService(db, new MrpService(db), purchase, audit);
const outbox = new OutboxService(db, audit);

let tenantId = '';
let warehouseId = '';
let materialId = '';
let supplierId = '';
const userId = randomUUID();
const actor = { tenantId: '', userId, permissions: Object.values(P) };

beforeAll(async () => {
  await db.execute(sql`set row_security = off`);
  await migrate(memory, { migrationsFolder: path.resolve(__dirname, '../migrations') });
  const [t] = await db.insert(schema.tenant).values({ tenantCode: 'RES-1', tenantName: '预留测试租户' }).returning();
  tenantId = t.id;
  actor.tenantId = tenantId;
  await addMembers(db, tenantId, [userId], Object.values(P));
  const [wh] = await db.insert(schema.warehouse).values({ tenantId, warehouseCode: 'RW1', warehouseName: '主仓' }).returning();
  const [mat] = await db.insert(schema.material).values({
    tenantId, materialCode: 'RM1', materialName: '预留物料', uomCode: 'PCS', standardPrice: '12.50', safetyStock: '2', minOrderQty: '10',
  }).returning();
  const [sup] = await db.insert(schema.supplier).values({ tenantId, supplierCode: 'RS1', supplierName: '预留供应商' }).returning();
  warehouseId = wh.id;
  materialId = mat.id;
  supplierId = sup.id;
  await db.insert(schema.inventoryBalance).values({ tenantId, warehouseId, materialId, qty: '10', reservedQty: '0' });
}, 30000);
afterAll(() => pg.close());

describe('库存预留与 MRP 采购闭环', () => {
  it('原子占用可用量，超占拒绝，释放后可再次占用', async () => {
    await withTx(async (tx) => {
      await inventory.reserveStockTx(tx, tenantId, userId, {
        warehouseId, materialId, quantity: '6', sourceType: 'SALES_ORDER', sourceId: randomUUID(),
      }, {});
    });
    let [bal] = await db.select().from(schema.inventoryBalance)
      .where(and(eq(schema.inventoryBalance.tenantId, tenantId), eq(schema.inventoryBalance.materialId, materialId)));
    expect(bal.reservedQty).toBe('6.000000');
    await expect(withTx((tx) => inventory.reserveStockTx(tx, tenantId, userId, {
      warehouseId, materialId, quantity: '5', sourceType: 'SALES_ORDER', sourceId: randomUUID(),
    }, {}))).rejects.toMatchObject({ status: 400 });
    await withTx(async (tx) => {
      await inventory.releaseStockTx(tx, tenantId, userId, {
        warehouseId, materialId, quantity: '6', sourceType: 'SALES_ORDER', sourceId: randomUUID(),
      }, {});
    });
    [bal] = await db.select().from(schema.inventoryBalance)
      .where(and(eq(schema.inventoryBalance.tenantId, tenantId), eq(schema.inventoryBalance.materialId, materialId)));
    expect(bal.reservedQty).toBe('0.000000');
  });

  it('MRP 按缺口生成采购草稿，幂等键不重复创建', async () => {
    const [cust] = await db.insert(schema.customer).values({ tenantId, customerCode: 'RC1', customerName: '需求客户' }).returning();
    const [order] = await db.insert(schema.salesOrder).values({
      tenantId, documentNo: 'RES-SO-1', customerId: cust.id, status: 'APPROVED',
      businessDate: new Date().toISOString().slice(0, 10), totalAmount: '100', taxAmount: '0',
    }).returning();
    await db.insert(schema.salesOrderLine).values({
      tenantId, orderId: order.id, lineNo: 1, materialId, quantity: '20', unitPrice: '12.5', amount: '250', taxAmount: '0',
    });
    const input = { supplierId, idempotencyKey: 'mrp-reserve-key-0001' };
    const first = await mrpPurchase.generatePurchaseOrder(actor, input, {});
    const second = await mrpPurchase.generatePurchaseOrder(actor, input, {});
    expect(first.id).toBe(second.id);
    const lines = await db.select().from(schema.purchaseOrderLine)
      .where(eq(schema.purchaseOrderLine.orderId, first.id));
    expect(lines).toHaveLength(1);
    expect(Number(lines[0].quantity)).toBeGreaterThanOrEqual(12);
    const orders = await db.select().from(schema.purchaseOrder).where(eq(schema.purchaseOrder.tenantId, tenantId));
    expect(orders).toHaveLength(1);
  });
});

async function withTx<T>(fn: (tx: Database) => Promise<T>): Promise<T> {
  return db.transaction(async (tx) => fn(tx as unknown as Database));
}

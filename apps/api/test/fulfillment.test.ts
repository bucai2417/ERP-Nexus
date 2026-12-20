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
import { FulfillmentService } from '../src/modules/fulfillment/fulfillment.service';
import { PurchaseOrderService } from '../src/modules/purchase/purchase-order.service';
import { SalesOrderService } from '../src/modules/sales/sales-order.service';
import { WorkflowService } from '../src/modules/workflow/workflow.service';

const db = drizzle(new PGlite(), { schema }) as unknown as Database;
const audit = new AuditService(db);
const inventory = new InventoryService(db, audit);
const fulfillment = new FulfillmentService(db, audit, inventory);
const workflow = new WorkflowService(db, audit);
const purchases = new PurchaseOrderService(db, audit, workflow);
const sales = new SalesOrderService(db, audit, workflow);

let tenantAId = '';
let tenantBId = '';
let supplierId = '';
let customerId = '';
let materialId = '';
let warehouseId = '';
const actorId = randomUUID();

beforeAll(async () => {
  await db.execute(sql`set row_security = off`);
  await migrate(db as never, { migrationsFolder: path.resolve(__dirname, '../migrations') });
  const [tA] = await db.insert(schema.tenant).values({ tenantCode: 'FUA', tenantName: '履约租户A' }).returning();
  const [tB] = await db.insert(schema.tenant).values({ tenantCode: 'FUB', tenantName: '履约租户B' }).returning();
  tenantAId = tA.id;
  tenantBId = tB.id;
  const [c] = await db.insert(schema.customer).values({ tenantId: tA.id, customerCode: 'C1', customerName: '客户一' }).returning();
  customerId = c.id;
  const [s] = await db.insert(schema.supplier).values({ tenantId: tA.id, supplierCode: 'S1', supplierName: '供应商一' }).returning();
  supplierId = s.id;
  const [m] = await db.insert(schema.material).values({ tenantId: tA.id, materialCode: 'M1', materialName: '物料一', trackingType: 'NONE' }).returning();
  materialId = m.id;
  const [w] = await db.insert(schema.warehouse).values({ tenantId: tA.id, warehouseCode: 'W1', warehouseName: '主仓' }).returning();
  warehouseId = w.id;
});

describe('履约：采购收货与销售发货 → 库存联动', () => {
  let poId = '';
  let poLineId = '';

  it('部分收货：入库并回写已收数量，订单保持已批准；超收被拒', async () => {
    const [po] = await db.insert(schema.purchaseOrder).values({
      tenantId: tenantAId, documentNo: 'PO-TEST-0001', supplierId, businessDate: '2026-12-18',
      status: 'APPROVED', totalAmount: '20.000000', taxAmount: '0', createdBy: actorId,
    }).returning();
    poId = po.id;
    const [line] = await db.insert(schema.purchaseOrderLine).values({
      tenantId: tenantAId, orderId: poId, lineNo: 1, materialId, quantity: '10.000000',
      unitPrice: '2.000000', taxRate: '0', amount: '20.000000', taxAmount: '0.000000',
    }).returning();
    poLineId = line.id;

    const partial = await fulfillment.receivePurchaseOrder(tenantAId, actorId, null, poId, {
      warehouseId, receiptDate: '2026-12-18', lines: [{ lineId: poLineId, quantity: '4' }],
    }, {});
    expect(partial.receipt.documentNo).toMatch(/^GR-\d{6}-\d{4}$/);
    expect(partial.orderStatus).toBe('APPROVED');
    const detail = await purchases.getPurchaseOrder(tenantAId, poId);
    expect(detail.lines[0].receivedQty).toBe('4.000000');
    const balances = await inventory.listBalances(tenantAId, { page: 1, size: 20 });
    expect(balances.items[0].qty).toBe('4.000000');

    await expect(fulfillment.receivePurchaseOrder(tenantAId, actorId, null, poId, {
      warehouseId, receiptDate: '2026-12-18', lines: [{ lineId: poLineId, quantity: '7' }],
    }, {})).rejects.toMatchObject({ status: 400 });
  });

  it('收完剩余数量 → 订单自动 COMPLETED；再次收货被拒；租户隔离', async () => {
    const rest = await fulfillment.receivePurchaseOrder(tenantAId, actorId, null, poId, {
      warehouseId, receiptDate: '2026-12-18', lines: [{ lineId: poLineId, quantity: '6' }],
    }, {});
    expect(rest.orderStatus).toBe('COMPLETED');
    expect((await purchases.getPurchaseOrder(tenantAId, poId)).status).toBe('COMPLETED');
    const balances = await inventory.listBalances(tenantAId, { page: 1, size: 20 });
    expect(balances.items[0].qty).toBe('10.000000');
    await expect(fulfillment.receivePurchaseOrder(tenantAId, actorId, null, poId, {
      warehouseId, receiptDate: '2026-12-18', lines: [{ lineId: poLineId, quantity: '1' }],
    }, {})).rejects.toMatchObject({ status: 400 });
    await expect(fulfillment.receivePurchaseOrder(tenantBId, actorId, null, poId, {
      warehouseId, receiptDate: '2026-12-18', lines: [{ lineId: poLineId, quantity: '1' }],
    }, {})).rejects.toMatchObject({ status: 404 });
    expect(await fulfillment.listPurchaseReceipts(tenantBId, null, poId)).toHaveLength(0);
    expect((await fulfillment.listPurchaseReceipts(tenantAId, null, poId)).length).toBe(2);
  });

  it('销售发货：出库扣减库存、部分发货、超发拦截；库存不足整体回滚', async () => {
    const [so] = await db.insert(schema.salesOrder).values({
      tenantId: tenantAId, documentNo: 'SO-TEST-0001', customerId, businessDate: '2026-12-18',
      status: 'APPROVED', totalAmount: '18.000000', taxAmount: '0', createdBy: actorId,
    }).returning();
    const [line] = await db.insert(schema.salesOrderLine).values({
      tenantId: tenantAId, orderId: so.id, lineNo: 1, materialId, quantity: '6.000000',
      unitPrice: '3.000000', taxRate: '0', amount: '18.000000', taxAmount: '0.000000',
    }).returning();

    const first = await fulfillment.deliverSalesOrder(tenantAId, actorId, null, so.id, {
      warehouseId, deliveryDate: '2026-12-18', lines: [{ lineId: line.id, quantity: '2' }],
    }, {});
    expect(first.delivery.documentNo).toMatch(/^DO-\d{6}-\d{4}$/);
    expect(first.orderStatus).toBe('APPROVED');
    expect((await sales.getSalesOrder(tenantAId, so.id)).lines[0].deliveredQty).toBe('2.000000');
    let balances = await inventory.listBalances(tenantAId, { page: 1, size: 20 });
    expect(balances.items[0].qty).toBe('8.000000');

    await expect(fulfillment.deliverSalesOrder(tenantAId, actorId, null, so.id, {
      warehouseId, deliveryDate: '2026-12-18', lines: [{ lineId: line.id, quantity: '5' }],
    }, {})).rejects.toMatchObject({ status: 400 });

    const [bigSo] = await db.insert(schema.salesOrder).values({
      tenantId: tenantAId, documentNo: 'SO-TEST-0002', customerId, businessDate: '2026-12-18',
      status: 'APPROVED', totalAmount: '999.000000', taxAmount: '0', createdBy: actorId,
    }).returning();
    const [bigLine] = await db.insert(schema.salesOrderLine).values({
      tenantId: tenantAId, orderId: bigSo.id, lineNo: 1, materialId, quantity: '100.000000',
      unitPrice: '3.000000', taxRate: '0', amount: '300.000000', taxAmount: '0.000000',
    }).returning();
    await expect(fulfillment.deliverSalesOrder(tenantAId, actorId, null, bigSo.id, {
      warehouseId, deliveryDate: '2026-12-18', lines: [{ lineId: bigLine.id, quantity: '100' }],
    }, {})).rejects.toMatchObject({ status: 400 });
    balances = await inventory.listBalances(tenantAId, { page: 1, size: 20 });
    expect(balances.items[0].qty).toBe('8.000000');
  });

  it('发完剩余数量 → 销售订单自动 COMPLETED，库存归 4', async () => {
    const list = await sales.listSalesOrders(tenantAId, { page: 1, size: 20, keyword: 'SO-TEST-0001' });
    const detail = await sales.getSalesOrder(tenantAId, list.items[0].id);
    const line = detail.lines[0];
    const rest = await fulfillment.deliverSalesOrder(tenantAId, actorId, null, detail.id, {
      warehouseId, deliveryDate: '2026-12-18', lines: [{ lineId: line.id, quantity: '4' }],
    }, {});
    expect(rest.orderStatus).toBe('COMPLETED');
    expect((await sales.getSalesOrder(tenantAId, detail.id)).status).toBe('COMPLETED');
    const balances = await inventory.listBalances(tenantAId, { page: 1, size: 20 });
    expect(balances.items[0].qty).toBe('4.000000');
  });
});

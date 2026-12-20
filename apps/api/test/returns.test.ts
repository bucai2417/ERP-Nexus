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
import { FulfillmentService } from '../src/modules/fulfillment/fulfillment.service';
import { ReturnsService } from '../src/modules/returns/returns.service';
import { PurchaseOrderService } from '../src/modules/purchase/purchase-order.service';
import { SalesOrderService } from '../src/modules/sales/sales-order.service';
import { WorkflowService } from '../src/modules/workflow/workflow.service';

const db = drizzle(new PGlite(), { schema }) as unknown as Database;
const audit = new AuditService(db);
const inventory = new InventoryService(db, audit);
const fulfillment = new FulfillmentService(db, audit, inventory);
const returns = new ReturnsService(db, audit, inventory);
const workflow = new WorkflowService(db, audit);
const purchases = new PurchaseOrderService(db, audit, workflow);
const sales = new SalesOrderService(db, audit, workflow);

let tenantAId = '';
let tenantBId = '';
let customerId = '';
let supplierId = '';
let materialId = '';
let warehouseId = '';
const actorId = randomUUID();
let poId = '';
let poLineId = '';
let soId = '';
let soLineId = '';

async function stockQty(): Promise<string> {
  const balances = await inventory.listBalances(tenantAId, { page: 1, size: 20 });
  return balances.items[0]?.qty ?? '0';
}

beforeAll(async () => {
  await db.execute(sql`set row_security = off`);
  await migrate(db as never, { migrationsFolder: path.resolve(__dirname, '../migrations') });
  const [tA] = await db.insert(schema.tenant).values({ tenantCode: 'RTA', tenantName: '退货租户A' }).returning();
  const [tB] = await db.insert(schema.tenant).values({ tenantCode: 'RTB', tenantName: '退货租户B' }).returning();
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

  const [po] = await db.insert(schema.purchaseOrder).values({
    tenantId: tenantAId, documentNo: 'PO-RT-0001', supplierId, businessDate: '2026-12-18',
    status: 'APPROVED', totalAmount: '20.000000', taxAmount: '0', createdBy: actorId,
  }).returning();
  poId = po.id;
  const [pol] = await db.insert(schema.purchaseOrderLine).values({
    tenantId: tenantAId, orderId: poId, lineNo: 1, materialId, quantity: '10.000000',
    unitPrice: '2.000000', taxRate: '0', amount: '20.000000', taxAmount: '0.000000',
  }).returning();
  poLineId = pol.id;
  await fulfillment.receivePurchaseOrder(tenantAId, actorId, null, poId, {
    warehouseId, receiptDate: '2026-12-18', lines: [{ lineId: poLineId, quantity: '10' }],
  }, {});

  const [so] = await db.insert(schema.salesOrder).values({
    tenantId: tenantAId, documentNo: 'SO-RT-0001', customerId, businessDate: '2026-12-18',
    status: 'APPROVED', totalAmount: '18.000000', taxAmount: '0', createdBy: actorId,
  }).returning();
  soId = so.id;
  const [sol] = await db.insert(schema.salesOrderLine).values({
    tenantId: tenantAId, orderId: soId, lineNo: 1, materialId, quantity: '6.000000',
    unitPrice: '3.000000', taxRate: '0', amount: '18.000000', taxAmount: '0.000000',
  }).returning();
  soLineId = sol.id;
  await fulfillment.deliverSalesOrder(tenantAId, actorId, null, soId, {
    warehouseId, deliveryDate: '2026-12-18', lines: [{ lineId: soLineId, quantity: '6' }],
  }, {});
});

describe('销售退货与采购退货闭环', () => {
  it('销售退货：回补库存、累计已退数量、生成冲减凭证；超退被拒', async () => {
    expect(await stockQty()).toBe('4.000000');
    const ret = await returns.createSalesReturn(tenantAId, actorId, null, soId, {
      warehouseId, returnDate: '2026-12-18', reason: '质量不符', lines: [{ lineId: soLineId, quantity: '2' }],
    }, {});
    expect(ret.documentNo).toMatch(/^SR-\d{6}-\d{4}$/);
    expect(ret.totalAmount).toBe('6.000000');
    expect(ret.lines).toHaveLength(1);
    expect(await stockQty()).toBe('6.000000');

    const detail = await sales.getSalesOrder(tenantAId, soId);
    expect(detail.lines[0].returnedQty).toBe('2.000000');
    expect(detail.status).toBe('COMPLETED');

    const [entry] = await db
      .select()
      .from(schema.journalEntry)
      .where(and(eq(schema.journalEntry.tenantId, tenantAId), eq(schema.journalEntry.sourceType, 'SALES_RETURN'), eq(schema.journalEntry.sourceId, ret.id)));
    expect(entry?.totalDebit).toBe('6.000000');
    expect(entry?.totalCredit).toBe('6.000000');

    const listed = await returns.listSalesReturns(tenantAId, null, soId);
    expect(listed).toHaveLength(1);
    expect(listed[0].lines[0].materialName).toBe('物料一');

    await expect(returns.createSalesReturn(tenantAId, actorId, null, soId, {
      warehouseId, returnDate: '2026-12-18', lines: [{ lineId: soLineId, quantity: '5' }],
    }, {})).rejects.toMatchObject({ status: 400 });
  });

  it('采购退货：扣减库存、生成冲回凭证；超过可退数量被拒', async () => {
    const ret = await returns.createPurchaseReturn(tenantAId, actorId, null, poId, {
      warehouseId, returnDate: '2026-12-18', reason: '来料不良', lines: [{ lineId: poLineId, quantity: '3' }],
    }, {});
    expect(ret.documentNo).toMatch(/^PRT-\d{6}-\d{4}$/);
    expect(ret.totalAmount).toBe('6.000000');
    expect(await stockQty()).toBe('3.000000');

    const detail = await purchases.getPurchaseOrder(tenantAId, poId);
    expect(detail.lines[0].returnedQty).toBe('3.000000');

    const [entry] = await db
      .select()
      .from(schema.journalEntry)
      .where(and(eq(schema.journalEntry.tenantId, tenantAId), eq(schema.journalEntry.sourceType, 'PURCHASE_RETURN'), eq(schema.journalEntry.sourceId, ret.id)));
    expect(entry?.totalDebit).toBe('6.000000');
    expect(entry?.totalCredit).toBe('6.000000');

    expect(await returns.listPurchaseReturns(tenantAId, null, poId)).toHaveLength(1);
    await expect(returns.createPurchaseReturn(tenantAId, actorId, null, poId, {
      warehouseId, returnDate: '2026-12-18', lines: [{ lineId: poLineId, quantity: '8' }],
    }, {})).rejects.toMatchObject({ status: 400 });
  });

  it('未履约或跨租户订单不可退货', async () => {
    const [draft] = await db.insert(schema.salesOrder).values({
      tenantId: tenantAId, documentNo: 'SO-RT-DRAFT', customerId, businessDate: '2026-12-18',
      status: 'DRAFT', totalAmount: '3.000000', taxAmount: '0', createdBy: actorId,
    }).returning();
    const [dl] = await db.insert(schema.salesOrderLine).values({
      tenantId: tenantAId, orderId: draft.id, lineNo: 1, materialId, quantity: '1.000000',
      unitPrice: '3.000000', taxRate: '0', amount: '3.000000', taxAmount: '0.000000',
    }).returning();
    await expect(returns.createSalesReturn(tenantAId, actorId, null, draft.id, {
      warehouseId, returnDate: '2026-12-18', lines: [{ lineId: dl.id, quantity: '1' }],
    }, {})).rejects.toMatchObject({ status: 400 });

    await expect(returns.createSalesReturn(tenantBId, actorId, null, soId, {
      warehouseId, returnDate: '2026-12-18', lines: [{ lineId: soLineId, quantity: '1' }],
    }, {})).rejects.toMatchObject({ status: 404 });
    expect(await returns.listSalesReturns(tenantBId, null, soId)).toHaveLength(0);
    expect(await returns.listPurchaseReturns(tenantBId, null, poId)).toHaveLength(0);
  });
});

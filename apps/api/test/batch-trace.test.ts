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
import { ReturnsService } from '../src/modules/returns/returns.service';

const db = drizzle(new PGlite(), { schema }) as unknown as Database;
const audit = new AuditService(db);
const inventory = new InventoryService(db, audit);
const fulfillment = new FulfillmentService(db, audit, inventory);
const returns = new ReturnsService(db, audit, inventory);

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
  const [tA] = await db.insert(schema.tenant).values({ tenantCode: 'BTA', tenantName: '追溯租户A' }).returning();
  const [tB] = await db.insert(schema.tenant).values({ tenantCode: 'BTB', tenantName: '追溯租户B' }).returning();
  tenantAId = tA.id;
  tenantBId = tB.id;
  const [c] = await db.insert(schema.customer).values({ tenantId: tA.id, customerCode: 'BTC-1', customerName: '追溯客户' }).returning();
  customerId = c.id;
  const [s] = await db.insert(schema.supplier).values({ tenantId: tA.id, supplierCode: 'BTS-1', supplierName: '追溯供应商' }).returning();
  supplierId = s.id;
  const [m] = await db.insert(schema.material).values({
    tenantId: tA.id, materialCode: 'BTM-1', materialName: '追溯物料', trackingType: 'BATCH', shelfLifeDays: 365,
  }).returning();
  materialId = m.id;
  const [w] = await db.insert(schema.warehouse).values({ tenantId: tA.id, warehouseCode: 'BTW-1', warehouseName: '追溯仓' }).returning();
  warehouseId = w.id;
});

describe('批次追溯与库存流水来源单据', () => {
  it('批次物料收货/发货需批次号；追溯链路关联来源单据与往来单位', async () => {
    const [po] = await db.insert(schema.purchaseOrder).values({
      tenantId: tenantAId, documentNo: 'PO-TRACE-0001', supplierId, businessDate: '2026-12-19',
      status: 'APPROVED', totalAmount: '50.000000', taxAmount: '0', createdBy: actorId,
    }).returning();
    const [poLine] = await db.insert(schema.purchaseOrderLine).values({
      tenantId: tenantAId, orderId: po.id, lineNo: 1, materialId, quantity: '5.000000',
      unitPrice: '10.000000', taxRate: '0', amount: '50.000000', taxAmount: '0.000000',
    }).returning();

    // 批次物料未填批次号 → 拦截
    await expect(fulfillment.receivePurchaseOrder(tenantAId, actorId, null, po.id, {
      warehouseId, receiptDate: '2026-12-19', lines: [{ lineId: poLine.id, quantity: '5' }],
    }, {})).rejects.toMatchObject({ status: 400 });

    const received = await fulfillment.receivePurchaseOrder(tenantAId, actorId, null, po.id, {
      warehouseId, receiptDate: '2026-12-19',
      lines: [{ lineId: poLine.id, quantity: '5', batchNo: 'LOT-001', expiryDate: '2027-12-31' }],
    }, {});
    expect(received.orderStatus).toBe('COMPLETED');
    const batches = await inventory.listBatches(tenantAId, { page: 1, size: 20, keyword: 'LOT-001' });
    expect(batches.items[0]).toMatchObject({ batchNo: 'LOT-001', quantity: '5.000000', expiryDate: '2027-12-31' });

    const [so] = await db.insert(schema.salesOrder).values({
      tenantId: tenantAId, documentNo: 'SO-TRACE-0001', customerId, businessDate: '2026-12-19',
      status: 'APPROVED', totalAmount: '40.000000', taxAmount: '0', createdBy: actorId,
    }).returning();
    const [soLine] = await db.insert(schema.salesOrderLine).values({
      tenantId: tenantAId, orderId: so.id, lineNo: 1, materialId, quantity: '4.000000',
      unitPrice: '10.000000', taxRate: '0', amount: '40.000000', taxAmount: '0.000000',
    }).returning();

    const delivered = await fulfillment.deliverSalesOrder(tenantAId, actorId, null, so.id, {
      warehouseId, deliveryDate: '2026-12-19', lines: [{ lineId: soLine.id, quantity: '2', batchNo: 'LOT-001' }],
    }, {});
    expect(delivered.orderStatus).toBe('APPROVED');

    const trace = await inventory.traceBatch(tenantAId, 'LOT-001');
    expect(trace.inbound).toBe('5.000000');
    expect(trace.outbound).toBe('2.000000');
    expect(trace.stock).toHaveLength(1);
    expect(trace.stock[0].quantity).toBe('3.000000');
    expect(trace.events).toHaveLength(2);
    expect(trace.events[0]).toMatchObject({
      businessType: 'PURCHASE_IN', direction: 'IN', sourceType: 'PURCHASE_RECEIPT',
      orderNo: 'PO-TRACE-0001', partyName: '追溯供应商',
    });
    expect(trace.events[0].sourceNo).toMatch(/^GR-/);
    expect(trace.events[1]).toMatchObject({
      businessType: 'SALES_OUT', direction: 'OUT', sourceType: 'DELIVERY',
      orderNo: 'SO-TRACE-0001', partyName: '追溯客户',
    });
    expect(trace.events[1].sourceNo).toMatch(/^DO-/);

    // 租户隔离
    const otherTrace = await inventory.traceBatch(tenantBId, 'LOT-001');
    expect(otherTrace.events).toHaveLength(0);
  });

  it('销售退货批次回补并关联退货单', async () => {
    const [so] = await db.insert(schema.salesOrder).values({
      tenantId: tenantAId, documentNo: 'SO-TRACE-0002', customerId, businessDate: '2026-12-19',
      status: 'APPROVED', totalAmount: '40.000000', taxAmount: '0', createdBy: actorId,
    }).returning();
    const [soLine] = await db.insert(schema.salesOrderLine).values({
      tenantId: tenantAId, orderId: so.id, lineNo: 1, materialId, quantity: '4.000000',
      unitPrice: '10.000000', taxRate: '0', amount: '40.000000', taxAmount: '0.000000',
    }).returning();
    await fulfillment.deliverSalesOrder(tenantAId, actorId, null, so.id, {
      warehouseId, deliveryDate: '2026-12-19', lines: [{ lineId: soLine.id, quantity: '2', batchNo: 'LOT-001' }],
    }, {});
    const ret = await returns.createSalesReturn(tenantAId, actorId, null, so.id, {
      warehouseId, returnDate: '2026-12-19', reason: '质量问题',
      lines: [{ lineId: soLine.id, quantity: '1', batchNo: 'LOT-001' }],
    }, {});
    expect(ret.documentNo).toMatch(/^SR-/);

    const trace = await inventory.traceBatch(tenantAId, 'LOT-001');
    const last = trace.events[trace.events.length - 1];
    expect(last).toMatchObject({
      businessType: 'SALES_RETURN', direction: 'IN', sourceType: 'SALES_RETURN',
      sourceNo: ret.documentNo, orderNo: 'SO-TRACE-0002', partyName: '追溯客户',
    });
    expect(trace.inbound).toBe('6.000000');
    expect(trace.outbound).toBe('4.000000');
  });
});

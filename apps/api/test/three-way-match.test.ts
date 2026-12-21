import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { beforeAll, describe, expect, it } from 'vitest';
import * as schema from '../src/db/schema';
import type { Database } from '../src/db/client';
import { PERMISSIONS } from '@nexus/shared';
import { ReportsController } from '../src/modules/ai/reports.controller';

const memDb = drizzle(new PGlite(), { schema });
const db = memDb as unknown as Database;
const controller = new ReportsController(db);

let tenantAId = '';
let supplierId = '';
let materialId = '';
let warehouseId = '';
const actorId = randomUUID();
const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Shanghai' }).format(new Date());

async function createOrder(documentNo: string, totalAmount: string, quantity: string, unitPrice: string) {
  const [order] = await memDb.insert(schema.purchaseOrder).values({
    tenantId: tenantAId, documentNo, supplierId, businessDate: today, status: 'APPROVED',
    totalAmount, taxAmount: '0',
  }).returning();
  const [line] = await memDb.insert(schema.purchaseOrderLine).values({
    tenantId: tenantAId, orderId: order.id, lineNo: 1, materialId,
    quantity, unitPrice, taxRate: '0', amount: totalAmount, taxAmount: '0',
  }).returning();
  return { order, line };
}

beforeAll(async () => {
  await memDb.execute(sql`set row_security = off`);
  await migrate(memDb, { migrationsFolder: path.resolve(__dirname, '../migrations') });
  const [tenant] = await memDb.insert(schema.tenant).values({ tenantCode: 'TWM', tenantName: '三单匹配租户' }).returning();
  tenantAId = tenant.id;
  const [supplier] = await memDb.insert(schema.supplier).values({ tenantId: tenantAId, supplierCode: 'TWMS', supplierName: '匹配供应商' }).returning();
  supplierId = supplier.id;
  const [material] = await memDb.insert(schema.material).values({ tenantId: tenantAId, materialCode: 'TWM1', materialName: '匹配物料' }).returning();
  materialId = material.id;
  const [warehouse] = await memDb.insert(schema.warehouse).values({ tenantId: tenantAId, warehouseCode: 'TWMW', warehouseName: '匹配仓' }).returning();
  warehouseId = warehouse.id;

  const matched = await createOrder('PO-TWM-MATCH', '100.000000', '10', '10');
  const [receipt1] = await memDb.insert(schema.goodsReceipt).values({
    tenantId: tenantAId, documentNo: 'GR-TWM-1', purchaseOrderId: matched.order.id, warehouseId, receiptDate: today,
  }).returning();
  await memDb.insert(schema.goodsReceiptLine).values({
    tenantId: tenantAId, receiptId: receipt1.id, lineNo: 1, purchaseOrderLineId: matched.line.id, materialId, quantity: '10',
  });
  await memDb.insert(schema.invoice).values({
    tenantId: tenantAId, invoiceNo: 'INV-TWM-1', invoiceType: 'PURCHASE', sourceOrderId: matched.order.id, sourceOrderNo: matched.order.documentNo,
    amount: '100.000000', taxAmount: '13.000000', totalAmount: '113.000000', invoiceDate: today, status: 'ISSUED',
  });

  await createOrder('PO-TWM-PENDING', '200.000000', '20', '10');

  const noInvoice = await createOrder('PO-TWM-NOINV', '300.000000', '30', '10');
  const [receipt2] = await memDb.insert(schema.goodsReceipt).values({
    tenantId: tenantAId, documentNo: 'GR-TWM-2', purchaseOrderId: noInvoice.order.id, warehouseId, receiptDate: today,
  }).returning();
  await memDb.insert(schema.goodsReceiptLine).values({
    tenantId: tenantAId, receiptId: receipt2.id, lineNo: 1, purchaseOrderLineId: noInvoice.line.id, materialId, quantity: '30',
  });

  const variance = await createOrder('PO-TWM-VAR', '400.000000', '40', '10');
  const [receipt3] = await memDb.insert(schema.goodsReceipt).values({
    tenantId: tenantAId, documentNo: 'GR-TWM-3', purchaseOrderId: variance.order.id, warehouseId, receiptDate: today,
  }).returning();
  await memDb.insert(schema.goodsReceiptLine).values({
    tenantId: tenantAId, receiptId: receipt3.id, lineNo: 1, purchaseOrderLineId: variance.line.id, materialId, quantity: '40',
  });
  await memDb.insert(schema.invoice).values({
    tenantId: tenantAId, invoiceNo: 'INV-TWM-2', invoiceType: 'PURCHASE', sourceOrderId: variance.order.id, sourceOrderNo: variance.order.documentNo,
    amount: '350.000000', taxAmount: '45.500000', totalAmount: '395.500000', invoiceDate: today, status: 'ISSUED',
  });

  const over = await createOrder('PO-TWM-OVER', '50.000000', '5', '10');
  const [receipt4] = await memDb.insert(schema.goodsReceipt).values({
    tenantId: tenantAId, documentNo: 'GR-TWM-4', purchaseOrderId: over.order.id, warehouseId, receiptDate: today,
  }).returning();
  await memDb.insert(schema.goodsReceiptLine).values({
    tenantId: tenantAId, receiptId: receipt4.id, lineNo: 1, purchaseOrderLineId: over.line.id, materialId, quantity: '6',
  });
});

describe('采购三单匹配', () => {
  it('按订单 / 收货 / 发票金额匹配并分类异常', async () => {
    const result = await controller.threeWayMatch({
      session: { tenantId: tenantAId, userId: actorId, permissions: Object.values(PERMISSIONS), legalEntityId: null },
    } as never);
    expect(result.total).toBe(5);
    expect(result.matched).toBe(1);
    expect(result.exceptionCount).toBe(4);
    const byNo = (no: string) => result.items.find((item) => item.documentNo === no)!;
    expect(byNo('PO-TWM-MATCH')).toMatchObject({
      status: 'MATCHED', orderAmount: '100.000000', receivedAmount: '100.000000', invoicedAmount: '100.000000', invoiceCount: 1,
    });
    expect(byNo('PO-TWM-PENDING')).toMatchObject({ status: 'RECEIPT_PENDING', receivedAmount: '0.000000' });
    expect(byNo('PO-TWM-NOINV')).toMatchObject({ status: 'INVOICE_PENDING', receivedAmount: '300.000000', invoicedAmount: '0.000000' });
    expect(byNo('PO-TWM-VAR')).toMatchObject({ status: 'INVOICE_VARIANCE', invoiceVariance: '-50.000000' });
    expect(byNo('PO-TWM-OVER')).toMatchObject({ status: 'RECEIPT_OVER', receiptVariance: '10.000000' });
  });

  it('无采购查看权限返回空结果', async () => {
    const result = await controller.threeWayMatch({
      session: { tenantId: tenantAId, userId: actorId, permissions: [PERMISSIONS.REPORT_DASHBOARD_VIEW], legalEntityId: null },
    } as never);
    expect(result).toMatchObject({ total: 0, matched: 0, exceptionCount: 0, items: [] });
  });
});

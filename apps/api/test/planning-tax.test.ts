import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { beforeAll, describe, expect, it } from 'vitest';
import * as schema from '../src/db/schema';
import type { Database } from '../src/db/client';
import { ReportsController } from '../src/modules/ai/reports.controller';
import { MrpService } from '../src/modules/planning/mrp.service';

const memDb = drizzle(new PGlite(), { schema });
const db = memDb as unknown as Database;
const reports = new ReportsController(db);
const mrp = new MrpService(db);

let tenantAId = '';
let tenantBId = '';
let material1Id = '';
let material2Id = '';

beforeAll(async () => {
  await memDb.execute(sql`set row_security = off`);
  await migrate(memDb, { migrationsFolder: path.resolve(__dirname, '../migrations') });
  const [tA] = await memDb.insert(schema.tenant).values({ tenantCode: 'PTA', tenantName: '测算租户A' }).returning();
  const [tB] = await memDb.insert(schema.tenant).values({ tenantCode: 'PTB', tenantName: '测算租户B' }).returning();
  tenantAId = tA.id;
  tenantBId = tB.id;

  const [cust] = await memDb.insert(schema.customer).values({ tenantId: tenantAId, customerCode: 'C1', customerName: '客户一' }).returning();
  const [sup] = await memDb.insert(schema.supplier).values({ tenantId: tenantAId, supplierCode: 'S1', supplierName: '供应商一' }).returning();
  const [m1] = await memDb.insert(schema.material).values({ tenantId: tenantAId, materialCode: 'M1', materialName: '物料一', trackingType: 'NONE' }).returning();
  const [m2] = await memDb.insert(schema.material).values({ tenantId: tenantAId, materialCode: 'M2', materialName: '物料二', trackingType: 'NONE' }).returning();
  material1Id = m1.id;
  material2Id = m2.id;
  const [wh] = await memDb.insert(schema.warehouse).values({ tenantId: tenantAId, warehouseCode: 'W1', warehouseName: '主仓' }).returning();

  // 发票：销项 13 + 26，进项 10；作废发票不计入
  await memDb.insert(schema.invoice).values([
    { tenantId: tenantAId, invoiceNo: 'INV-S1', invoiceType: 'SALES', sourceOrderId: randomUUID(), sourceOrderNo: 'SO-1', partyName: '客户一', amount: '100', taxAmount: '13', totalAmount: '113', invoiceDate: '2026-11-10', status: 'ISSUED' },
    { tenantId: tenantAId, invoiceNo: 'INV-S2', invoiceType: 'SALES', sourceOrderId: randomUUID(), sourceOrderNo: 'SO-2', partyName: '客户一', amount: '200', taxAmount: '26', totalAmount: '226', invoiceDate: '2026-12-05', status: 'ISSUED' },
    { tenantId: tenantAId, invoiceNo: 'INV-P1', invoiceType: 'PURCHASE', sourceOrderId: randomUUID(), sourceOrderNo: 'PO-1', partyName: '供应商一', amount: '100', taxAmount: '10', totalAmount: '110', invoiceDate: '2026-11-15', status: 'ISSUED' },
    { tenantId: tenantAId, invoiceNo: 'INV-S3', invoiceType: 'SALES', sourceOrderId: randomUUID(), sourceOrderNo: 'SO-3', partyName: '客户一', amount: '999', taxAmount: '999', totalAmount: '1998', invoiceDate: '2026-12-10', status: 'VOID' },
  ]);
  await memDb.insert(schema.inventoryBalance).values({ tenantId: tenantAId, warehouseId: wh.id, materialId: material1Id, qty: '5', reservedQty: '0' });

  // 销售：SO-A 物料一 10 已发 4（未发 6）；SO-B 物料二 10 未发
  const [soA] = await memDb.insert(schema.salesOrder).values({ tenantId: tenantAId, documentNo: 'SO-A', customerId: cust.id, businessDate: '2026-12-01', status: 'APPROVED', totalAmount: '100', taxAmount: '0' }).returning();
  const [solA] = await memDb.insert(schema.salesOrderLine).values({ tenantId: tenantAId, orderId: soA.id, lineNo: 1, materialId: material1Id, quantity: '10', unitPrice: '10', taxRate: '0', amount: '100', taxAmount: '0' }).returning();
  const [delivery] = await memDb.insert(schema.deliveryOrder).values({ tenantId: tenantAId, documentNo: 'DO-A', salesOrderId: soA.id, warehouseId: wh.id, deliveryDate: '2026-12-02' }).returning();
  await memDb.insert(schema.deliveryOrderLine).values({ tenantId: tenantAId, deliveryOrderId: delivery.id, lineNo: 1, salesOrderLineId: solA.id, materialId: material1Id, quantity: '4' });
  const [soB] = await memDb.insert(schema.salesOrder).values({ tenantId: tenantAId, documentNo: 'SO-B', customerId: cust.id, businessDate: '2026-12-03', status: 'APPROVED', totalAmount: '200', taxAmount: '0' }).returning();
  await memDb.insert(schema.salesOrderLine).values({ tenantId: tenantAId, orderId: soB.id, lineNo: 1, materialId: material2Id, quantity: '10', unitPrice: '20', taxRate: '0', amount: '200', taxAmount: '0' });

  // 采购在途：PO-A 物料一 8 已收 3（在途 5）
  const [po] = await memDb.insert(schema.purchaseOrder).values({ tenantId: tenantAId, documentNo: 'PO-A', supplierId: sup.id, businessDate: '2026-12-01', status: 'APPROVED', totalAmount: '80', taxAmount: '0' }).returning();
  const [pol] = await memDb.insert(schema.purchaseOrderLine).values({ tenantId: tenantAId, orderId: po.id, lineNo: 1, materialId: material1Id, quantity: '8', unitPrice: '10', taxRate: '0', amount: '80', taxAmount: '0' }).returning();
  const [receipt] = await memDb.insert(schema.goodsReceipt).values({ tenantId: tenantAId, documentNo: 'GR-A', purchaseOrderId: po.id, warehouseId: wh.id, receiptDate: '2026-12-02' }).returning();
  await memDb.insert(schema.goodsReceiptLine).values({ tenantId: tenantAId, receiptId: receipt.id, lineNo: 1, purchaseOrderLineId: pol.id, materialId: material1Id, quantity: '3' });
});

describe('税务测算与 MRP 供需平衡', () => {
  it('增值税测算：销项/进项汇总、作废发票不计入、月度应纳额', async () => {
    const result = await reports.tax({ session: { tenantId: tenantAId } } as never);
    expect(result.outputVat).toBe('39.000000');
    expect(result.inputVat).toBe('10.000000');
    expect(result.payable).toBe('29.000000');
    expect(result.credit).toBe('0.000000');
    expect(result.monthly).toEqual([
      { month: '2026-11', outputVat: '13.000000', inputVat: '10.000000', payable: '3.000000' },
      { month: '2026-12', outputVat: '26.000000', inputVat: '0.000000', payable: '26.000000' },
    ]);
  });

  it('MRP：需求=未发数量，供给=可用库存+采购在途，输出缺口与建议采购量', async () => {
    const result = await mrp.getMaterialRequirements(tenantAId);
    expect(result.shortageItems).toBe(1);
    const m2 = result.items.find((i) => i.materialId === material2Id)!;
    expect(m2).toMatchObject({ demand: '10.000000', available: '0.000000', inTransit: '0.000000', shortage: '10.000000', suggestedPurchase: '10.000000' });
    const m1 = result.items.find((i) => i.materialId === material1Id)!;
    expect(m1).toMatchObject({ demand: '6.000000', available: '5.000000', inTransit: '5.000000', shortage: '0.000000', suggestedPurchase: '0.000000' });
    expect(result.items[0].materialId).toBe(material2Id);

    const other = await mrp.getMaterialRequirements(tenantBId);
    expect(other.items).toHaveLength(0);
    expect(other.shortageItems).toBe(0);
  });
});

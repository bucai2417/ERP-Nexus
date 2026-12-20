import { pgTable, index, uniqueIndex, varchar, uuid, timestamp, numeric, integer, date, text } from 'drizzle-orm/pg-core';
import { v7 as uuidv7 } from 'uuid';
import { tenant } from './tenant';
import { material } from './masterdata';
import { purchaseOrder, purchaseOrderLine } from './purchase';
import { salesOrder, salesOrderLine } from './sales';
import { warehouse } from './inventory';

export const goodsReceipt = pgTable(
  'goods_receipt',
  {
    id: uuid('id').primaryKey().$defaultFn(() => uuidv7()),
    tenantId: uuid('tenant_id').notNull().references(() => tenant.id),
    legalEntityId: uuid('legal_entity_id'),
    documentNo: varchar('document_no', { length: 50 }).notNull(),
    purchaseOrderId: uuid('purchase_order_id').notNull().references(() => purchaseOrder.id),
    warehouseId: uuid('warehouse_id').notNull().references(() => warehouse.id),
    receiptDate: date('receipt_date').notNull(),
    remark: text('remark'),
    createdBy: uuid('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('uk_goods_receipt_document_no').on(t.tenantId, t.documentNo),
    index('idx_goods_receipt_po').on(t.tenantId, t.purchaseOrderId),
  ],
);

export const goodsReceiptLine = pgTable(
  'goods_receipt_line',
  {
    id: uuid('id').primaryKey().$defaultFn(() => uuidv7()),
    tenantId: uuid('tenant_id').notNull().references(() => tenant.id),
    receiptId: uuid('receipt_id').notNull().references(() => goodsReceipt.id),
    lineNo: integer('line_no').notNull(),
    purchaseOrderLineId: uuid('purchase_order_line_id').notNull().references(() => purchaseOrderLine.id),
    materialId: uuid('material_id').notNull().references(() => material.id),
    quantity: numeric('quantity', { precision: 20, scale: 6 }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('uk_goods_receipt_line').on(t.tenantId, t.receiptId, t.lineNo)],
);

export const deliveryOrder = pgTable(
  'delivery_order',
  {
    id: uuid('id').primaryKey().$defaultFn(() => uuidv7()),
    tenantId: uuid('tenant_id').notNull().references(() => tenant.id),
    legalEntityId: uuid('legal_entity_id'),
    documentNo: varchar('document_no', { length: 50 }).notNull(),
    salesOrderId: uuid('sales_order_id').notNull().references(() => salesOrder.id),
    warehouseId: uuid('warehouse_id').notNull().references(() => warehouse.id),
    deliveryDate: date('delivery_date').notNull(),
    remark: text('remark'),
    createdBy: uuid('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('uk_delivery_order_document_no').on(t.tenantId, t.documentNo),
    index('idx_delivery_order_so').on(t.tenantId, t.salesOrderId),
  ],
);

export const deliveryOrderLine = pgTable(
  'delivery_order_line',
  {
    id: uuid('id').primaryKey().$defaultFn(() => uuidv7()),
    tenantId: uuid('tenant_id').notNull().references(() => tenant.id),
    deliveryOrderId: uuid('delivery_order_id').notNull().references(() => deliveryOrder.id),
    lineNo: integer('line_no').notNull(),
    salesOrderLineId: uuid('sales_order_line_id').notNull().references(() => salesOrderLine.id),
    materialId: uuid('material_id').notNull().references(() => material.id),
    quantity: numeric('quantity', { precision: 20, scale: 6 }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('uk_delivery_order_line').on(t.tenantId, t.deliveryOrderId, t.lineNo)],
);

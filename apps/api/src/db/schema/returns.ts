import { pgTable, uniqueIndex, index, varchar, uuid, timestamp, numeric, integer, date, text } from 'drizzle-orm/pg-core';
import { v7 as uuidv7 } from 'uuid';
import { tenant } from './tenant';
import { customer, supplier, material } from './masterdata';
import { salesOrder, salesOrderLine } from './sales';
import { purchaseOrder, purchaseOrderLine } from './purchase';
import { warehouse } from './inventory';

export const salesReturn = pgTable(
  'sales_return',
  {
    id: uuid('id').primaryKey().$defaultFn(() => uuidv7()),
    tenantId: uuid('tenant_id').notNull().references(() => tenant.id),
    legalEntityId: uuid('legal_entity_id'),
    documentNo: varchar('document_no', { length: 50 }).notNull(),
    salesOrderId: uuid('sales_order_id').notNull().references(() => salesOrder.id),
    customerId: uuid('customer_id').notNull().references(() => customer.id),
    warehouseId: uuid('warehouse_id').notNull().references(() => warehouse.id),
    returnDate: date('return_date').notNull(),
    reason: varchar('reason', { length: 300 }),
    totalAmount: numeric('total_amount', { precision: 20, scale: 6 }).notNull().default('0'),
    taxAmount: numeric('tax_amount', { precision: 20, scale: 6 }).notNull().default('0'),
    remark: text('remark'),
    createdBy: uuid('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('uk_sales_return_document_no').on(t.tenantId, t.documentNo),
    index('idx_sales_return_order').on(t.tenantId, t.salesOrderId),
  ],
);

export const salesReturnLine = pgTable(
  'sales_return_line',
  {
    id: uuid('id').primaryKey().$defaultFn(() => uuidv7()),
    tenantId: uuid('tenant_id').notNull().references(() => tenant.id),
    returnId: uuid('return_id').notNull().references(() => salesReturn.id),
    lineNo: integer('line_no').notNull(),
    salesOrderLineId: uuid('sales_order_line_id').notNull().references(() => salesOrderLine.id),
    materialId: uuid('material_id').notNull().references(() => material.id),
    quantity: numeric('quantity', { precision: 20, scale: 6 }).notNull(),
    unitPrice: numeric('unit_price', { precision: 20, scale: 6 }).notNull(),
    taxRate: numeric('tax_rate', { precision: 9, scale: 6 }).notNull().default('0'),
    amount: numeric('amount', { precision: 20, scale: 6 }).notNull(),
    taxAmount: numeric('tax_amount', { precision: 20, scale: 6 }).notNull().default('0'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('uk_sales_return_line').on(t.tenantId, t.returnId, t.lineNo)],
);

export const purchaseReturn = pgTable(
  'purchase_return',
  {
    id: uuid('id').primaryKey().$defaultFn(() => uuidv7()),
    tenantId: uuid('tenant_id').notNull().references(() => tenant.id),
    legalEntityId: uuid('legal_entity_id'),
    documentNo: varchar('document_no', { length: 50 }).notNull(),
    purchaseOrderId: uuid('purchase_order_id').notNull().references(() => purchaseOrder.id),
    supplierId: uuid('supplier_id').notNull().references(() => supplier.id),
    warehouseId: uuid('warehouse_id').notNull().references(() => warehouse.id),
    returnDate: date('return_date').notNull(),
    reason: varchar('reason', { length: 300 }),
    totalAmount: numeric('total_amount', { precision: 20, scale: 6 }).notNull().default('0'),
    taxAmount: numeric('tax_amount', { precision: 20, scale: 6 }).notNull().default('0'),
    remark: text('remark'),
    createdBy: uuid('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('uk_purchase_return_document_no').on(t.tenantId, t.documentNo),
    index('idx_purchase_return_order').on(t.tenantId, t.purchaseOrderId),
  ],
);

export const purchaseReturnLine = pgTable(
  'purchase_return_line',
  {
    id: uuid('id').primaryKey().$defaultFn(() => uuidv7()),
    tenantId: uuid('tenant_id').notNull().references(() => tenant.id),
    returnId: uuid('return_id').notNull().references(() => purchaseReturn.id),
    lineNo: integer('line_no').notNull(),
    purchaseOrderLineId: uuid('purchase_order_line_id').notNull().references(() => purchaseOrderLine.id),
    materialId: uuid('material_id').notNull().references(() => material.id),
    quantity: numeric('quantity', { precision: 20, scale: 6 }).notNull(),
    unitPrice: numeric('unit_price', { precision: 20, scale: 6 }).notNull(),
    taxRate: numeric('tax_rate', { precision: 9, scale: 6 }).notNull().default('0'),
    amount: numeric('amount', { precision: 20, scale: 6 }).notNull(),
    taxAmount: numeric('tax_amount', { precision: 20, scale: 6 }).notNull().default('0'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('uk_purchase_return_line').on(t.tenantId, t.returnId, t.lineNo)],
);

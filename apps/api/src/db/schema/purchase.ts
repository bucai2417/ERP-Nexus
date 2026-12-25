import { pgTable, uniqueIndex, index, varchar, uuid, timestamp, numeric, integer, text, date } from 'drizzle-orm/pg-core';
import { v7 as uuidv7 } from 'uuid';
import { tenant } from './tenant';
import { supplier, material } from './masterdata';

export const purchaseOrder = pgTable(
  'purchase_order',
  {
    id: uuid('id').primaryKey().$defaultFn(() => uuidv7()),
    tenantId: uuid('tenant_id').notNull().references(() => tenant.id),
    legalEntityId: uuid('legal_entity_id'),
    documentNo: varchar('document_no', { length: 50 }).notNull(),
    supplierId: uuid('supplier_id').notNull().references(() => supplier.id),
    businessDate: date('business_date').notNull(),
    currency: varchar('currency', { length: 3 }).notNull().default('CNY'),
    status: varchar('status', { length: 30 }).notNull().default('DRAFT'),
    totalAmount: numeric('total_amount', { precision: 20, scale: 6 }).notNull().default('0'),
    taxAmount: numeric('tax_amount', { precision: 20, scale: 6 }).notNull().default('0'),
    remark: text('remark'),
    budgetId: uuid('budget_id'),
    workflowInstanceId: uuid('workflow_instance_id'),
    createdBy: uuid('created_by'),
    version: integer('version').notNull().default(1),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('uk_purchase_order_document_no').on(t.tenantId, t.documentNo),
    index('idx_purchase_order_supplier').on(t.tenantId, t.supplierId),
    index('idx_purchase_order_status').on(t.tenantId, t.status, t.businessDate),
  ],
);

export const purchaseOrderLine = pgTable(
  'purchase_order_line',
  {
    id: uuid('id').primaryKey().$defaultFn(() => uuidv7()),
    tenantId: uuid('tenant_id').notNull().references(() => tenant.id),
    orderId: uuid('order_id').notNull().references(() => purchaseOrder.id),
    lineNo: integer('line_no').notNull(),
    materialId: uuid('material_id').notNull().references(() => material.id),
    quantity: numeric('quantity', { precision: 20, scale: 6 }).notNull(),
    unitPrice: numeric('unit_price', { precision: 20, scale: 6 }).notNull(),
    taxRate: numeric('tax_rate', { precision: 9, scale: 6 }).notNull().default('0'),
    amount: numeric('amount', { precision: 20, scale: 6 }).notNull(),
    taxAmount: numeric('tax_amount', { precision: 20, scale: 6 }).notNull().default('0'),
    remark: text('remark'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('uk_purchase_order_line').on(t.tenantId, t.orderId, t.lineNo)],
);

export const purchaseRequisition = pgTable(
  'purchase_requisition',
  {
    id: uuid('id').primaryKey().$defaultFn(() => uuidv7()),
    tenantId: uuid('tenant_id').notNull().references(() => tenant.id),
    legalEntityId: uuid('legal_entity_id'),
    requisitionNo: varchar('requisition_no', { length: 50 }).notNull(),
    supplierId: uuid('supplier_id').notNull().references(() => supplier.id),
    businessDate: date('business_date').notNull(),
    currency: varchar('currency', { length: 3 }).notNull().default('CNY'),
    status: varchar('status', { length: 30 }).notNull().default('DRAFT'),
    totalAmount: numeric('total_amount', { precision: 20, scale: 6 }).notNull().default('0'),
    taxAmount: numeric('tax_amount', { precision: 20, scale: 6 }).notNull().default('0'),
    remark: text('remark'),
    budgetId: uuid('budget_id'),
    reviewedBy: uuid('reviewed_by'),
    reviewedAt: timestamp('reviewed_at', { withTimezone: true }),
    reviewNote: varchar('review_note', { length: 500 }),
    convertedOrderId: uuid('converted_order_id').references(() => purchaseOrder.id),
    createdBy: uuid('created_by'),
    version: integer('version').notNull().default(1),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('uk_purchase_requisition_no').on(t.tenantId, t.requisitionNo),
    index('idx_purchase_requisition_supplier').on(t.tenantId, t.supplierId),
    index('idx_purchase_requisition_status').on(t.tenantId, t.status, t.businessDate),
  ],
);

export const purchaseRequisitionLine = pgTable(
  'purchase_requisition_line',
  {
    id: uuid('id').primaryKey().$defaultFn(() => uuidv7()),
    tenantId: uuid('tenant_id').notNull().references(() => tenant.id),
    requisitionId: uuid('requisition_id').notNull().references(() => purchaseRequisition.id),
    lineNo: integer('line_no').notNull(),
    materialId: uuid('material_id').notNull().references(() => material.id),
    quantity: numeric('quantity', { precision: 20, scale: 6 }).notNull(),
    unitPrice: numeric('unit_price', { precision: 20, scale: 6 }).notNull(),
    taxRate: numeric('tax_rate', { precision: 9, scale: 6 }).notNull().default('0'),
    amount: numeric('amount', { precision: 20, scale: 6 }).notNull(),
    taxAmount: numeric('tax_amount', { precision: 20, scale: 6 }).notNull().default('0'),
    remark: text('remark'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('uk_purchase_requisition_line').on(t.tenantId, t.requisitionId, t.lineNo)],
);

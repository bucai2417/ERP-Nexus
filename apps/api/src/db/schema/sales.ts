import { pgTable, uniqueIndex, index, varchar, uuid, timestamp, numeric, integer, text, date, boolean } from 'drizzle-orm/pg-core';
import { v7 as uuidv7 } from 'uuid';
import { tenant } from './tenant';
import { customer, material } from './masterdata';

export const salesOrder = pgTable(
  'sales_order',
  {
    id: uuid('id').primaryKey().$defaultFn(() => uuidv7()),
    tenantId: uuid('tenant_id').notNull().references(() => tenant.id),
    legalEntityId: uuid('legal_entity_id'),
    documentNo: varchar('document_no', { length: 50 }).notNull(),
    customerId: uuid('customer_id').notNull().references(() => customer.id),
    businessDate: date('business_date').notNull(),
    currency: varchar('currency', { length: 3 }).notNull().default('CNY'),
    status: varchar('status', { length: 30 }).notNull().default('DRAFT'),
    totalAmount: numeric('total_amount', { precision: 20, scale: 6 }).notNull().default('0'),
    taxAmount: numeric('tax_amount', { precision: 20, scale: 6 }).notNull().default('0'),
    remark: text('remark'),
    workflowInstanceId: uuid('workflow_instance_id'),
    createdBy: uuid('created_by'),
    version: integer('version').notNull().default(1),
    grossMarginRate: numeric('gross_margin_rate', { precision: 20, scale: 6 }),
    requiresMarginApproval: boolean('requires_margin_approval').notNull().default(false),
    marginApprovedBy: uuid('margin_approved_by'),
    marginApprovedAt: timestamp('margin_approved_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('uk_sales_order_document_no').on(t.tenantId, t.documentNo),
    index('idx_sales_order_customer').on(t.tenantId, t.customerId),
    index('idx_sales_order_status').on(t.tenantId, t.status, t.businessDate),
  ],
);

export const salesOrderLine = pgTable(
  'sales_order_line',
  {
    id: uuid('id').primaryKey().$defaultFn(() => uuidv7()),
    tenantId: uuid('tenant_id').notNull().references(() => tenant.id),
    orderId: uuid('order_id').notNull().references(() => salesOrder.id),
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
  (t) => [uniqueIndex('uk_sales_order_line').on(t.tenantId, t.orderId, t.lineNo)],
);

export const quotation = pgTable(
  'quotation',
  {
    id: uuid('id').primaryKey().$defaultFn(() => uuidv7()),
    tenantId: uuid('tenant_id').notNull().references(() => tenant.id),
    legalEntityId: uuid('legal_entity_id'),
    quotationNo: varchar('quotation_no', { length: 50 }).notNull(),
    customerId: uuid('customer_id').notNull().references(() => customer.id),
    businessDate: date('business_date').notNull(),
    validUntil: date('valid_until'),
    currency: varchar('currency', { length: 3 }).notNull().default('CNY'),
    status: varchar('status', { length: 30 }).notNull().default('DRAFT'),
    totalAmount: numeric('total_amount', { precision: 20, scale: 6 }).notNull().default('0'),
    taxAmount: numeric('tax_amount', { precision: 20, scale: 6 }).notNull().default('0'),
    remark: text('remark'),
    convertedOrderId: uuid('converted_order_id').references(() => salesOrder.id),
    createdBy: uuid('created_by'),
    version: integer('version').notNull().default(1),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('uk_quotation_no').on(t.tenantId, t.quotationNo),
    index('idx_quotation_customer').on(t.tenantId, t.customerId),
    index('idx_quotation_status').on(t.tenantId, t.status, t.businessDate),
  ],
);

export const quotationLine = pgTable(
  'quotation_line',
  {
    id: uuid('id').primaryKey().$defaultFn(() => uuidv7()),
    tenantId: uuid('tenant_id').notNull().references(() => tenant.id),
    quotationId: uuid('quotation_id').notNull().references(() => quotation.id),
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
  (t) => [uniqueIndex('uk_quotation_line').on(t.tenantId, t.quotationId, t.lineNo)],
);

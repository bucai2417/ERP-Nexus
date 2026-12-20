import { pgTable, index, uniqueIndex, varchar, uuid, timestamp, numeric, date, text } from 'drizzle-orm/pg-core';
import { v7 as uuidv7 } from 'uuid';
import { tenant } from './tenant';

export const invoice = pgTable(
  'invoice',
  {
    id: uuid('id').primaryKey().$defaultFn(() => uuidv7()),
    tenantId: uuid('tenant_id').notNull().references(() => tenant.id),
    legalEntityId: uuid('legal_entity_id'),
    invoiceNo: varchar('invoice_no', { length: 50 }).notNull(),
    invoiceType: varchar('invoice_type', { length: 20 }).notNull(),
    sourceOrderId: uuid('source_order_id').notNull(),
    sourceOrderNo: varchar('source_order_no', { length: 50 }).notNull(),
    partyName: varchar('party_name', { length: 200 }),
    amount: numeric('amount', { precision: 20, scale: 6 }).notNull(),
    taxAmount: numeric('tax_amount', { precision: 20, scale: 6 }).notNull(),
    totalAmount: numeric('total_amount', { precision: 20, scale: 6 }).notNull(),
    invoiceDate: date('invoice_date').notNull(),
    status: varchar('status', { length: 20 }).notNull().default('ISSUED'),
    remark: text('remark'),
    createdBy: uuid('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('uk_invoice_no').on(t.tenantId, t.invoiceNo),
    index('idx_invoice_source').on(t.tenantId, t.invoiceType, t.sourceOrderId),
  ],
);

export const notification = pgTable(
  'notification',
  {
    id: uuid('id').primaryKey().$defaultFn(() => uuidv7()),
    tenantId: uuid('tenant_id').notNull().references(() => tenant.id),
    userId: uuid('user_id').notNull(),
    type: varchar('type', { length: 30 }).notNull().default('SYSTEM'),
    title: varchar('title', { length: 200 }).notNull(),
    content: varchar('content', { length: 500 }),
    link: varchar('link', { length: 200 }),
    readAt: timestamp('read_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('idx_notification_user').on(t.tenantId, t.userId, t.createdAt)],
);

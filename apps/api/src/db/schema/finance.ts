import { pgTable, index, uniqueIndex, varchar, uuid, timestamp, numeric, date, text, integer } from 'drizzle-orm/pg-core';
import { v7 as uuidv7 } from 'uuid';
import { tenant } from './tenant';

export const financePayment = pgTable(
  'finance_payment',
  {
    id: uuid('id').primaryKey().$defaultFn(() => uuidv7()),
    tenantId: uuid('tenant_id').notNull().references(() => tenant.id),
    legalEntityId: uuid('legal_entity_id'),
    paymentNo: varchar('payment_no', { length: 50 }).notNull(),
    direction: varchar('direction', { length: 20 }).notNull(),
    sourceType: varchar('source_type', { length: 30 }).notNull(),
    sourceId: uuid('source_id').notNull(),
    sourceNo: varchar('source_no', { length: 50 }).notNull(),
    counterpartyName: varchar('counterparty_name', { length: 200 }),
    amount: numeric('amount', { precision: 20, scale: 6 }).notNull(),
    paymentDate: date('payment_date').notNull(),
    method: varchar('method', { length: 30 }).notNull().default('TRANSFER'),
    accountId: uuid('account_id'),
    remark: text('remark'),
    status: varchar('status', { length: 30 }).notNull().default('APPROVED'),
    reviewedBy: uuid('reviewed_by'),
    reviewedAt: timestamp('reviewed_at', { withTimezone: true }),
    reviewNote: varchar('review_note', { length: 500 }),
    batchId: uuid('batch_id'),
    receiptNo: varchar('receipt_no', { length: 50 }),
    receiptDate: date('receipt_date'),
    version: integer('version').notNull().default(1),
    createdBy: uuid('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('uk_finance_payment_no').on(t.tenantId, t.paymentNo),
    index('idx_finance_payment_source').on(t.tenantId, t.sourceType, t.sourceId),
    index('idx_finance_payment_date').on(t.tenantId, t.paymentDate),
  ],
);

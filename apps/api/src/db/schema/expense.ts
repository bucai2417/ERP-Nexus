import { pgTable, index, uniqueIndex, varchar, uuid, timestamp, numeric, integer, date, text } from 'drizzle-orm/pg-core';
import { v7 as uuidv7 } from 'uuid';
import { tenant } from './tenant';

export const expenseClaim = pgTable(
  'expense_claim',
  {
    id: uuid('id').primaryKey().$defaultFn(() => uuidv7()),
    tenantId: uuid('tenant_id').notNull().references(() => tenant.id),
    legalEntityId: uuid('legal_entity_id'),
    documentNo: varchar('document_no', { length: 50 }).notNull(),
    applicantId: uuid('applicant_id').notNull(),
    businessDate: date('business_date').notNull(),
    status: varchar('status', { length: 30 }).notNull().default('DRAFT'),
    totalAmount: numeric('total_amount', { precision: 20, scale: 6 }).notNull().default('0'),
    remark: text('remark'),
    workflowInstanceId: uuid('workflow_instance_id'),
    version: integer('version').notNull().default(1),
    createdBy: uuid('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('uk_expense_claim_no').on(t.tenantId, t.documentNo),
    index('idx_expense_claim_applicant').on(t.tenantId, t.applicantId),
    index('idx_expense_claim_status').on(t.tenantId, t.status, t.businessDate),
  ],
);

export const expenseClaimLine = pgTable(
  'expense_claim_line',
  {
    id: uuid('id').primaryKey().$defaultFn(() => uuidv7()),
    tenantId: uuid('tenant_id').notNull().references(() => tenant.id),
    claimId: uuid('claim_id').notNull().references(() => expenseClaim.id),
    lineNo: integer('line_no').notNull(),
    expenseType: varchar('expense_type', { length: 30 }).notNull().default('OTHER'),
    description: varchar('description', { length: 300 }).notNull(),
    amount: numeric('amount', { precision: 20, scale: 6 }).notNull(),
    occurredDate: date('occurred_date').notNull(),
    remark: text('remark'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('uk_expense_claim_line').on(t.tenantId, t.claimId, t.lineNo)],
);

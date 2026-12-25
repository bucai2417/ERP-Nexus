import { pgTable, index, uniqueIndex, varchar, uuid, timestamp, numeric, integer, date, type AnyPgColumn } from 'drizzle-orm/pg-core';
import { v7 as uuidv7 } from 'uuid';
import { tenant, legalEntity } from './tenant';

export const ledgerAccount = pgTable(
  'ledger_account',
  {
    id: uuid('id').primaryKey().$defaultFn(() => uuidv7()),
    tenantId: uuid('tenant_id').notNull().references(() => tenant.id),
    legalEntityId: uuid('legal_entity_id'),
    accountCode: varchar('account_code', { length: 20 }).notNull(),
    accountName: varchar('account_name', { length: 100 }).notNull(),
    accountType: varchar('account_type', { length: 20 }).notNull().default('ASSET'),
    costCenterId: uuid('cost_center_id'),
    profitCenterId: uuid('profit_center_id'),
    status: varchar('status', { length: 20 }).notNull().default('ACTIVE'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('uk_ledger_account_code').on(t.tenantId, t.legalEntityId, t.accountCode),
    index('idx_ledger_account_legal').on(t.tenantId, t.legalEntityId),
  ],
);

export const accountingPeriod = pgTable(
  'accounting_period',
  {
    id: uuid('id').primaryKey().$defaultFn(() => uuidv7()),
    tenantId: uuid('tenant_id').notNull().references(() => tenant.id),
    legalEntityId: uuid('legal_entity_id'),
    period: varchar('period', { length: 7 }).notNull(),
    status: varchar('status', { length: 20 }).notNull().default('OPEN'),
    reason: varchar('reason', { length: 500 }),
    closedAt: timestamp('closed_at', { withTimezone: true }),
    closedBy: uuid('closed_by'),
    reopenedAt: timestamp('reopened_at', { withTimezone: true }),
    reopenedBy: uuid('reopened_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('uk_accounting_period').on(t.tenantId, t.legalEntityId, t.period)],
);

export const journalEntry = pgTable(
  'journal_entry',
  {
    id: uuid('id').primaryKey().$defaultFn(() => uuidv7()),
    tenantId: uuid('tenant_id').notNull().references(() => tenant.id),
    legalEntityId: uuid('legal_entity_id'),
    voucherNo: varchar('voucher_no', { length: 50 }).notNull(),
    voucherDate: date('voucher_date').notNull(),
    description: varchar('description', { length: 300 }).notNull(),
    sourceType: varchar('source_type', { length: 30 }),
    sourceId: uuid('source_id'),
    sourceNo: varchar('source_no', { length: 50 }),
    currency: varchar('currency', { length: 3 }).notNull().default('CNY'),
    exchangeRate: numeric('exchange_rate', { precision: 20, scale: 8 }).notNull().default('1'),
    status: varchar('status', { length: 20 }).notNull().default('POSTED'),
    reversalOfId: uuid('reversal_of_id').references((): AnyPgColumn => journalEntry.id),
    reversalReason: varchar('reversal_reason', { length: 500 }),
    reversedAt: timestamp('reversed_at', { withTimezone: true }),
    reversedBy: uuid('reversed_by'),
    reviewedAt: timestamp('reviewed_at', { withTimezone: true }),
    reviewedBy: uuid('reviewed_by'),
    counterpartyLegalEntityId: uuid('counterparty_legal_entity_id').references(() => legalEntity.id),
    totalDebit: numeric('total_debit', { precision: 20, scale: 6 }).notNull().default('0'),
    totalCredit: numeric('total_credit', { precision: 20, scale: 6 }).notNull().default('0'),
    createdBy: uuid('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('uk_journal_voucher_no').on(t.tenantId, t.legalEntityId, t.voucherNo),
    uniqueIndex('uk_journal_reversal').on(t.tenantId, t.reversalOfId),
    index('idx_journal_source').on(t.tenantId, t.sourceType, t.sourceId),
    index('idx_journal_date').on(t.tenantId, t.voucherDate),
    index('idx_journal_legal_date').on(t.tenantId, t.legalEntityId, t.voucherDate),
  ],
);

export const journalLine = pgTable(
  'journal_line',
  {
    id: uuid('id').primaryKey().$defaultFn(() => uuidv7()),
    tenantId: uuid('tenant_id').notNull().references(() => tenant.id),
    entryId: uuid('entry_id').notNull().references(() => journalEntry.id),
    lineNo: integer('line_no').notNull(),
    accountId: uuid('account_id').notNull().references(() => ledgerAccount.id),
    summary: varchar('summary', { length: 200 }),
    debit: numeric('debit', { precision: 20, scale: 6 }).notNull().default('0'),
    credit: numeric('credit', { precision: 20, scale: 6 }).notNull().default('0'),
    originalDebit: numeric('original_debit', { precision: 20, scale: 6 }),
    originalCredit: numeric('original_credit', { precision: 20, scale: 6 }),
    currency: varchar('currency', { length: 3 }).notNull().default('CNY'),
    exchangeRate: numeric('exchange_rate', { precision: 20, scale: 8 }).notNull().default('1'),
    departmentId: uuid('department_id'),
    projectId: uuid('project_id'),
    customerId: uuid('customer_id'),
    supplierId: uuid('supplier_id'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('uk_journal_line').on(t.tenantId, t.entryId, t.lineNo)],
);

// 期末损益结转记录：每个期间至多一次，唯一约束同时承担幂等键职责。
// 年结记录：每个会计年度至多一次，唯一约束同时承担幂等键职责。
export const yearClosing = pgTable(
  'year_closing',
  {
    id: uuid('id').primaryKey().$defaultFn(() => uuidv7()),
    tenantId: uuid('tenant_id').notNull().references(() => tenant.id),
    legalEntityId: uuid('legal_entity_id'),
    fiscalYear: varchar('fiscal_year', { length: 4 }).notNull(),
    entryId: uuid('entry_id').notNull().references(() => journalEntry.id),
    netProfit: numeric('net_profit', { precision: 20, scale: 6 }).notNull().default('0'),
    createdBy: uuid('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('uk_year_closing').on(t.tenantId, t.legalEntityId, t.fiscalYear)],
);

export const periodClosing = pgTable(
  'period_closing',
  {
    id: uuid('id').primaryKey().$defaultFn(() => uuidv7()),
    tenantId: uuid('tenant_id').notNull().references(() => tenant.id),
    legalEntityId: uuid('legal_entity_id'),
    period: varchar('period', { length: 7 }).notNull(),
    entryId: uuid('entry_id').notNull().references(() => journalEntry.id),
    totalRevenue: numeric('total_revenue', { precision: 20, scale: 6 }).notNull().default('0'),
    totalExpense: numeric('total_expense', { precision: 20, scale: 6 }).notNull().default('0'),
    netProfit: numeric('net_profit', { precision: 20, scale: 6 }).notNull().default('0'),
    createdBy: uuid('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('uk_period_closing').on(t.tenantId, t.legalEntityId, t.period)],
);

// 跨法人合并抵销分录：按科目编码在合并汇总层面调整，不写入任何单一账套的凭证。
export const consolidationElimination = pgTable(
  'consolidation_elimination',
  {
    id: uuid('id').primaryKey().$defaultFn(() => uuidv7()),
    tenantId: uuid('tenant_id').notNull().references(() => tenant.id),
    period: varchar('period', { length: 7 }).notNull(),
    description: varchar('description', { length: 300 }).notNull(),
    debitAccountCode: varchar('debit_account_code', { length: 20 }).notNull(),
    creditAccountCode: varchar('credit_account_code', { length: 20 }).notNull(),
    amount: numeric('amount', { precision: 20, scale: 6 }).notNull(),
    createdBy: uuid('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('idx_consolidation_elimination_period').on(t.tenantId, t.period)],
);

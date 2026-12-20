import { pgTable, uniqueIndex, index, varchar, uuid, timestamp, numeric, integer, date, text } from 'drizzle-orm/pg-core';
import { v7 as uuidv7 } from 'uuid';
import { tenant } from './tenant';

function baseCols() {
  return {
    id: uuid('id').primaryKey().$defaultFn(() => uuidv7()),
    tenantId: uuid('tenant_id').notNull().references(() => tenant.id),
    legalEntityId: uuid('legal_entity_id'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  };
}

export const bankAccount = pgTable(
  'bank_account',
  {
    ...baseCols(),
    accountCode: varchar('account_code', { length: 50 }).notNull(),
    accountName: varchar('account_name', { length: 100 }).notNull(),
    accountType: varchar('account_type', { length: 20 }).notNull().default('BANK'),
    bankName: varchar('bank_name', { length: 200 }),
    accountNo: varchar('account_no', { length: 100 }),
    currency: varchar('currency', { length: 3 }).notNull().default('CNY'),
    openingBalance: numeric('opening_balance', { precision: 20, scale: 6 }).notNull().default('0'),
    status: varchar('status', { length: 20 }).notNull().default('ACTIVE'),
    remark: text('remark'),
  },
  (t) => [uniqueIndex('uk_bank_account_code').on(t.tenantId, t.accountCode)],
);

export const fundTransfer = pgTable(
  'fund_transfer',
  {
    ...baseCols(),
    transferNo: varchar('transfer_no', { length: 50 }).notNull(),
    fromAccountId: uuid('from_account_id').notNull().references(() => bankAccount.id),
    toAccountId: uuid('to_account_id').notNull().references(() => bankAccount.id),
    amount: numeric('amount', { precision: 20, scale: 6 }).notNull(),
    transferDate: date('transfer_date').notNull(),
    remark: text('remark'),
    createdBy: uuid('created_by'),
  },
  (t) => [
    uniqueIndex('uk_fund_transfer_no').on(t.tenantId, t.transferNo),
    index('idx_fund_transfer_from').on(t.tenantId, t.fromAccountId),
    index('idx_fund_transfer_to').on(t.tenantId, t.toAccountId),
  ],
);

export const bankStatementLine = pgTable(
  'bank_statement_line',
  {
    id: uuid('id').primaryKey().$defaultFn(() => uuidv7()),
    tenantId: uuid('tenant_id').notNull().references(() => tenant.id),
    accountId: uuid('account_id').notNull().references(() => bankAccount.id),
    lineNo: integer('line_no').notNull(),
    transactionDate: date('transaction_date').notNull(),
    direction: varchar('direction', { length: 10 }).notNull(),
    amount: numeric('amount', { precision: 20, scale: 6 }).notNull(),
    counterpartyName: varchar('counterparty_name', { length: 200 }),
    summary: varchar('summary', { length: 300 }),
    bankRef: varchar('bank_ref', { length: 100 }),
    status: varchar('status', { length: 20 }).notNull().default('UNMATCHED'),
    matchedPaymentId: uuid('matched_payment_id'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('idx_bank_statement_account').on(t.tenantId, t.accountId, t.status),
    index('idx_bank_statement_date').on(t.tenantId, t.transactionDate),
  ],
);

export const exchangeRate = pgTable(
  'exchange_rate',
  {
    ...baseCols(),
    currency: varchar('currency', { length: 3 }).notNull(),
    rate: numeric('rate', { precision: 20, scale: 8 }).notNull(),
    effectiveDate: date('effective_date').notNull(),
    remark: text('remark'),
  },
  (t) => [
    uniqueIndex('uk_exchange_rate').on(t.tenantId, t.currency, t.effectiveDate),
    index('idx_exchange_rate_currency').on(t.tenantId, t.currency),
  ],
);

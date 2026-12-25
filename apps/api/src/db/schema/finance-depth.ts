import { pgTable, uniqueIndex, index, varchar, uuid, timestamp, numeric, integer, date, text } from 'drizzle-orm/pg-core';
import { v7 as uuidv7 } from 'uuid';
import { tenant } from './tenant';
import { budget } from './extended';
import { ledgerAccount, journalEntry } from './ledger';
import { material } from './masterdata';

function baseCols() {
  return {
    id: uuid('id').primaryKey().$defaultFn(() => uuidv7()),
    tenantId: uuid('tenant_id').notNull().references(() => tenant.id),
    legalEntityId: uuid('legal_entity_id'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  };
}

// ── 期末外币调汇 ────────────────────────────────────────────────────────────
export const fxRevaluation = pgTable(
  'fx_revaluation',
  {
    id: uuid('id').primaryKey().$defaultFn(() => uuidv7()),
    tenantId: uuid('tenant_id').notNull().references(() => tenant.id),
    legalEntityId: uuid('legal_entity_id'),
    period: varchar('period', { length: 7 }).notNull(),
    status: varchar('status', { length: 20 }).notNull().default('DRAFT'),
    totalGainLoss: numeric('total_gain_loss', { precision: 20, scale: 6 }).notNull().default('0'),
    journalEntryId: uuid('journal_entry_id').references(() => journalEntry.id),
    createdBy: uuid('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    postedAt: timestamp('posted_at', { withTimezone: true }),
    postedBy: uuid('posted_by'),
  },
  (t) => [uniqueIndex('uk_fx_revaluation_period').on(t.tenantId, t.legalEntityId, t.period)],
);

export const fxRevaluationLine = pgTable(
  'fx_revaluation_line',
  {
    id: uuid('id').primaryKey().$defaultFn(() => uuidv7()),
    tenantId: uuid('tenant_id').notNull().references(() => tenant.id),
    revaluationId: uuid('revaluation_id').notNull().references(() => fxRevaluation.id),
    accountId: uuid('account_id').notNull().references(() => ledgerAccount.id),
    currency: varchar('currency', { length: 3 }).notNull(),
    foreignBalance: numeric('foreign_balance', { precision: 20, scale: 6 }).notNull().default('0'),
    bookBalance: numeric('book_balance', { precision: 20, scale: 6 }).notNull().default('0'),
    closingRate: numeric('closing_rate', { precision: 20, scale: 8 }).notNull().default('1'),
    revaluedAmount: numeric('revalued_amount', { precision: 20, scale: 6 }).notNull().default('0'),
    adjustment: numeric('adjustment', { precision: 20, scale: 6 }).notNull().default('0'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('idx_fx_revaluation_line_revaluation').on(t.tenantId, t.revaluationId)],
);

// ── 全面预算：预算明细 / 预算调整 ──────────────────────────────────────────
export const budgetLine = pgTable(
  'budget_line',
  {
    id: uuid('id').primaryKey().$defaultFn(() => uuidv7()),
    tenantId: uuid('tenant_id').notNull().references(() => tenant.id),
    legalEntityId: uuid('legal_entity_id'),
    budgetId: uuid('budget_id').notNull().references(() => budget.id),
    lineNo: integer('line_no').notNull(),
    departmentId: uuid('department_id'),
    accountCode: varchar('account_code', { length: 20 }),
    category: varchar('category', { length: 50 }).notNull().default('其他'),
    annualAmount: numeric('annual_amount', { precision: 20, scale: 6 }).notNull().default('0'),
    remark: text('remark'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('uk_budget_line_no').on(t.tenantId, t.budgetId, t.lineNo)],
);

export const budgetAdjustment = pgTable(
  'budget_adjustment',
  {
    id: uuid('id').primaryKey().$defaultFn(() => uuidv7()),
    tenantId: uuid('tenant_id').notNull().references(() => tenant.id),
    legalEntityId: uuid('legal_entity_id'),
    budgetId: uuid('budget_id').notNull().references(() => budget.id),
    adjustmentNo: varchar('adjustment_no', { length: 50 }).notNull(),
    adjustmentDate: date('adjustment_date').notNull(),
    beforeAmount: numeric('before_amount', { precision: 20, scale: 6 }).notNull().default('0'),
    changeAmount: numeric('change_amount', { precision: 20, scale: 6 }).notNull().default('0'),
    afterAmount: numeric('after_amount', { precision: 20, scale: 6 }).notNull().default('0'),
    reason: varchar('reason', { length: 500 }).notNull(),
    createdBy: uuid('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('uk_budget_adjustment_no').on(t.tenantId, t.adjustmentNo)],
);

// ── 坏账准备 / 催收 ─────────────────────────────────────────────────────────
export const badDebtProvision = pgTable(
  'bad_debt_provision',
  {
    id: uuid('id').primaryKey().$defaultFn(() => uuidv7()),
    tenantId: uuid('tenant_id').notNull().references(() => tenant.id),
    legalEntityId: uuid('legal_entity_id'),
    period: varchar('period', { length: 7 }).notNull(),
    provisionNo: varchar('provision_no', { length: 50 }).notNull(),
    status: varchar('status', { length: 20 }).notNull().default('DRAFT'),
    totalProvision: numeric('total_provision', { precision: 20, scale: 6 }).notNull().default('0'),
    journalEntryId: uuid('journal_entry_id').references(() => journalEntry.id),
    createdBy: uuid('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    postedAt: timestamp('posted_at', { withTimezone: true }),
    postedBy: uuid('posted_by'),
  },
  (t) => [uniqueIndex('uk_bad_debt_provision_period').on(t.tenantId, t.legalEntityId, t.period)],
);

export const badDebtProvisionLine = pgTable(
  'bad_debt_provision_line',
  {
    id: uuid('id').primaryKey().$defaultFn(() => uuidv7()),
    tenantId: uuid('tenant_id').notNull().references(() => tenant.id),
    provisionId: uuid('provision_id').notNull().references(() => badDebtProvision.id),
    sourceType: varchar('source_type', { length: 20 }).notNull().default('SALES_ORDER'),
    sourceId: uuid('source_id').notNull(),
    sourceNo: varchar('source_no', { length: 50 }),
    partyName: varchar('party_name', { length: 200 }),
    outstandingAmount: numeric('outstanding_amount', { precision: 20, scale: 6 }).notNull().default('0'),
    ageDays: integer('age_days').notNull().default(0),
    bucket: varchar('bucket', { length: 20 }).notNull().default('0-30'),
    provisionRate: numeric('provision_rate', { precision: 20, scale: 6 }).notNull().default('0'),
    provisionAmount: numeric('provision_amount', { precision: 20, scale: 6 }).notNull().default('0'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('idx_bad_debt_provision_line_provision').on(t.tenantId, t.provisionId)],
);

export const collectionTask = pgTable(
  'collection_task',
  {
    ...baseCols(),
    taskNo: varchar('task_no', { length: 50 }).notNull(),
    sourceType: varchar('source_type', { length: 20 }).notNull().default('SALES_ORDER'),
    sourceId: uuid('source_id'),
    sourceNo: varchar('source_no', { length: 50 }),
    customerName: varchar('customer_name', { length: 200 }),
    outstandingAmount: numeric('outstanding_amount', { precision: 20, scale: 6 }).notNull().default('0'),
    ageDays: integer('age_days').notNull().default(0),
    status: varchar('status', { length: 20 }).notNull().default('OPEN'),
    ownerName: varchar('owner_name', { length: 100 }),
    nextFollowUpDate: date('next_follow_up_date'),
    note: text('note'),
    createdBy: uuid('created_by'),
  },
  (t) => [uniqueIndex('uk_collection_task_no').on(t.tenantId, t.taskNo)],
);

export const collectionRecord = pgTable(
  'collection_record',
  {
    id: uuid('id').primaryKey().$defaultFn(() => uuidv7()),
    tenantId: uuid('tenant_id').notNull().references(() => tenant.id),
    taskId: uuid('task_id').notNull().references(() => collectionTask.id),
    actionDate: date('action_date').notNull(),
    content: varchar('content', { length: 500 }).notNull(),
    promisedAmount: numeric('promised_amount', { precision: 20, scale: 6 }).notNull().default('0'),
    promisedDate: date('promised_date'),
    createdBy: uuid('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('idx_collection_record_task').on(t.tenantId, t.taskId)],
);

// ── 标准成本 / 成本中心 / 利润中心 ─────────────────────────────────────────
export const standardCost = pgTable(
  'standard_cost',
  {
    ...baseCols(),
    materialId: uuid('material_id').notNull().references(() => material.id),
    period: varchar('period', { length: 7 }).notNull(),
    standardUnitCost: numeric('standard_unit_cost', { precision: 20, scale: 6 }).notNull().default('0'),
    materialCost: numeric('material_cost', { precision: 20, scale: 6 }).notNull().default('0'),
    laborCost: numeric('labor_cost', { precision: 20, scale: 6 }).notNull().default('0'),
    overheadCost: numeric('overhead_cost', { precision: 20, scale: 6 }).notNull().default('0'),
    version: integer('version').notNull().default(1),
    status: varchar('status', { length: 20 }).notNull().default('ACTIVE'),
    createdBy: uuid('created_by'),
  },
  (t) => [uniqueIndex('uk_standard_cost').on(t.tenantId, t.legalEntityId, t.materialId, t.period)],
);

export const costCenter = pgTable(
  'cost_center',
  {
    ...baseCols(),
    centerCode: varchar('center_code', { length: 50 }).notNull(),
    centerName: varchar('center_name', { length: 200 }).notNull(),
    centerType: varchar('center_type', { length: 20 }).notNull().default('PRODUCTION'),
    managerName: varchar('manager_name', { length: 100 }),
    status: varchar('status', { length: 20 }).notNull().default('ACTIVE'),
    remark: text('remark'),
  },
  (t) => [uniqueIndex('uk_cost_center_code').on(t.tenantId, t.legalEntityId, t.centerCode)],
);

export const profitCenter = pgTable(
  'profit_center',
  {
    ...baseCols(),
    centerCode: varchar('center_code', { length: 50 }).notNull(),
    centerName: varchar('center_name', { length: 200 }).notNull(),
    managerName: varchar('manager_name', { length: 100 }),
    status: varchar('status', { length: 20 }).notNull().default('ACTIVE'),
    remark: text('remark'),
  },
  (t) => [uniqueIndex('uk_profit_center_code').on(t.tenantId, t.legalEntityId, t.centerCode)],
);

// ── 所得税汇算 / 纳税调整 / 进项转出 / 附加税 ──────────────────────────────
export const incomeTaxSettlement = pgTable(
  'income_tax_settlement',
  {
    id: uuid('id').primaryKey().$defaultFn(() => uuidv7()),
    tenantId: uuid('tenant_id').notNull().references(() => tenant.id),
    legalEntityId: uuid('legal_entity_id'),
    fiscalYear: varchar('fiscal_year', { length: 4 }).notNull(),
    settlementNo: varchar('settlement_no', { length: 50 }).notNull(),
    accountingProfit: numeric('accounting_profit', { precision: 20, scale: 6 }).notNull().default('0'),
    taxAdjustmentAdd: numeric('tax_adjustment_add', { precision: 20, scale: 6 }).notNull().default('0'),
    taxAdjustmentDeduct: numeric('tax_adjustment_deduct', { precision: 20, scale: 6 }).notNull().default('0'),
    taxableIncome: numeric('taxable_income', { precision: 20, scale: 6 }).notNull().default('0'),
    taxRate: numeric('tax_rate', { precision: 20, scale: 6 }).notNull().default('0.25'),
    taxPayable: numeric('tax_payable', { precision: 20, scale: 6 }).notNull().default('0'),
    prepaidTax: numeric('prepaid_tax', { precision: 20, scale: 6 }).notNull().default('0'),
    payableAmount: numeric('payable_amount', { precision: 20, scale: 6 }).notNull().default('0'),
    status: varchar('status', { length: 20 }).notNull().default('DRAFT'),
    journalEntryId: uuid('journal_entry_id').references(() => journalEntry.id),
    createdBy: uuid('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    postedAt: timestamp('posted_at', { withTimezone: true }),
    postedBy: uuid('posted_by'),
  },
  (t) => [uniqueIndex('uk_income_tax_settlement_year').on(t.tenantId, t.legalEntityId, t.fiscalYear)],
);

export const taxAdjustmentItem = pgTable(
  'tax_adjustment_item',
  {
    id: uuid('id').primaryKey().$defaultFn(() => uuidv7()),
    tenantId: uuid('tenant_id').notNull().references(() => tenant.id),
    settlementId: uuid('settlement_id').notNull().references(() => incomeTaxSettlement.id),
    itemName: varchar('item_name', { length: 200 }).notNull(),
    category: varchar('category', { length: 20 }).notNull().default('ADD'),
    amount: numeric('amount', { precision: 20, scale: 6 }).notNull().default('0'),
    reason: varchar('reason', { length: 500 }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('idx_tax_adjustment_item_settlement').on(t.tenantId, t.settlementId)],
);

export const inputTaxTransfer = pgTable(
  'input_tax_transfer',
  {
    id: uuid('id').primaryKey().$defaultFn(() => uuidv7()),
    tenantId: uuid('tenant_id').notNull().references(() => tenant.id),
    legalEntityId: uuid('legal_entity_id'),
    period: varchar('period', { length: 7 }).notNull(),
    transferNo: varchar('transfer_no', { length: 50 }).notNull(),
    amount: numeric('amount', { precision: 20, scale: 6 }).notNull().default('0'),
    reason: varchar('reason', { length: 500 }).notNull(),
    journalEntryId: uuid('journal_entry_id').references(() => journalEntry.id),
    status: varchar('status', { length: 20 }).notNull().default('POSTED'),
    createdBy: uuid('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('uk_input_tax_transfer_no').on(t.tenantId, t.transferNo)],
);

export const taxSurcharge = pgTable(
  'tax_surcharge',
  {
    id: uuid('id').primaryKey().$defaultFn(() => uuidv7()),
    tenantId: uuid('tenant_id').notNull().references(() => tenant.id),
    legalEntityId: uuid('legal_entity_id'),
    period: varchar('period', { length: 7 }).notNull(),
    calculationNo: varchar('calculation_no', { length: 50 }).notNull(),
    vatPayable: numeric('vat_payable', { precision: 20, scale: 6 }).notNull().default('0'),
    cityTaxRate: numeric('city_tax_rate', { precision: 20, scale: 6 }).notNull().default('0.07'),
    educationRate: numeric('education_rate', { precision: 20, scale: 6 }).notNull().default('0.03'),
    localEducationRate: numeric('local_education_rate', { precision: 20, scale: 6 }).notNull().default('0.02'),
    cityTax: numeric('city_tax', { precision: 20, scale: 6 }).notNull().default('0'),
    educationTax: numeric('education_tax', { precision: 20, scale: 6 }).notNull().default('0'),
    localEducationTax: numeric('local_education_tax', { precision: 20, scale: 6 }).notNull().default('0'),
    totalAmount: numeric('total_amount', { precision: 20, scale: 6 }).notNull().default('0'),
    status: varchar('status', { length: 20 }).notNull().default('DRAFT'),
    journalEntryId: uuid('journal_entry_id').references(() => journalEntry.id),
    createdBy: uuid('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    postedAt: timestamp('posted_at', { withTimezone: true }),
    postedBy: uuid('posted_by'),
  },
  (t) => [uniqueIndex('uk_tax_surcharge_period').on(t.tenantId, t.legalEntityId, t.period)],
);

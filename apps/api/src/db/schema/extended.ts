import { pgTable, uniqueIndex, varchar, uuid, timestamp, numeric, integer, date, text } from 'drizzle-orm/pg-core';
import { v7 as uuidv7 } from 'uuid';
import { tenant } from './tenant';
import { journalEntry } from './ledger';
import { material } from './masterdata';
import { inventoryTransaction, warehouse } from './inventory';

function baseCols() {
  return {
    id: uuid('id').primaryKey().$defaultFn(() => uuidv7()),
    tenantId: uuid('tenant_id').notNull().references(() => tenant.id),
    legalEntityId: uuid('legal_entity_id'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  };
}

export const contract = pgTable(
  'contract',
  {
    ...baseCols(),
    contractCode: varchar('contract_code', { length: 50 }).notNull(),
    title: varchar('title', { length: 200 }).notNull(),
    partyType: varchar('party_type', { length: 20 }).notNull().default('CUSTOMER'),
    partyName: varchar('party_name', { length: 200 }),
    amount: numeric('amount', { precision: 20, scale: 6 }).notNull().default('0'),
    startDate: date('start_date'),
    endDate: date('end_date'),
    status: varchar('status', { length: 20 }).notNull().default('DRAFT'),
    remark: text('remark'),
  },
  (t) => [uniqueIndex('uk_contract_code').on(t.tenantId, t.legalEntityId, t.contractCode)],
);

export const project = pgTable(
  'project',
  {
    ...baseCols(),
    projectCode: varchar('project_code', { length: 50 }).notNull(),
    projectName: varchar('project_name', { length: 200 }).notNull(),
    managerName: varchar('manager_name', { length: 100 }),
    startDate: date('start_date'),
    endDate: date('end_date'),
    budgetAmount: numeric('budget_amount', { precision: 20, scale: 6 }).notNull().default('0'),
    progress: integer('progress').notNull().default(0),
    status: varchar('status', { length: 20 }).notNull().default('PLANNING'),
    remark: text('remark'),
  },
  (t) => [uniqueIndex('uk_project_code').on(t.tenantId, t.legalEntityId, t.projectCode)],
);

export const budget = pgTable(
  'budget',
  {
    ...baseCols(),
    budgetCode: varchar('budget_code', { length: 50 }).notNull(),
    budgetName: varchar('budget_name', { length: 200 }).notNull(),
    fiscalYear: integer('fiscal_year').notNull(),
    totalAmount: numeric('total_amount', { precision: 20, scale: 6 }).notNull().default('0'),
    usedAmount: numeric('used_amount', { precision: 20, scale: 6 }).notNull().default('0'),
    status: varchar('status', { length: 20 }).notNull().default('DRAFT'),
    remark: text('remark'),
  },
  (t) => [uniqueIndex('uk_budget_code').on(t.tenantId, t.legalEntityId, t.budgetCode)],
);

export const qualityInspection = pgTable(
  'quality_inspection',
  {
    ...baseCols(),
    inspectionNo: varchar('inspection_no', { length: 50 }).notNull(),
    inspectionType: varchar('inspection_type', { length: 20 }).notNull().default('IQC'),
    materialId: uuid('material_id').references(() => material.id),
    materialName: varchar('material_name', { length: 200 }),
    warehouseId: uuid('warehouse_id').references(() => warehouse.id),
    batchNo: varchar('batch_no', { length: 100 }),
    quantity: numeric('quantity', { precision: 20, scale: 6 }).notNull().default('0'),
    qualifiedQty: numeric('qualified_qty', { precision: 20, scale: 6 }).notNull().default('0'),
    result: varchar('result', { length: 20 }).notNull().default('PENDING'),
    inspectorName: varchar('inspector_name', { length: 100 }),
    inspectedDate: date('inspected_date'),
    dispositionDate: date('disposition_date'),
    postedAt: timestamp('posted_at', { withTimezone: true }),
    postedBy: uuid('posted_by'),
    stockTxId: uuid('stock_tx_id').references(() => inventoryTransaction.id),
    entryId: uuid('entry_id').references(() => journalEntry.id),
    remark: text('remark'),
  },
  (t) => [uniqueIndex('uk_quality_inspection_no').on(t.tenantId, t.legalEntityId, t.inspectionNo)],
);

export const fixedAsset = pgTable(
  'fixed_asset',
  {
    ...baseCols(),
    assetCode: varchar('asset_code', { length: 50 }).notNull(),
    assetName: varchar('asset_name', { length: 200 }).notNull(),
    category: varchar('category', { length: 100 }),
    originalValue: numeric('original_value', { precision: 20, scale: 6 }).notNull().default('0'),
    usefulLifeMonths: integer('useful_life_months').notNull().default(60),
    residualValue: numeric('residual_value', { precision: 20, scale: 6 }).notNull().default('0'),
    depreciationMethod: varchar('depreciation_method', { length: 30 }).notNull().default('STRAIGHT_LINE'),
    purchaseDate: date('purchase_date'),
    department: varchar('department', { length: 100 }),
    custodian: varchar('custodian', { length: 100 }),
    status: varchar('status', { length: 20 }).notNull().default('IN_USE'),
    disposalDate: date('disposal_date'),
    disposalAmount: numeric('disposal_amount', { precision: 20, scale: 6 }).notNull().default('0'),
    disposalReason: varchar('disposal_reason', { length: 500 }),
    disposalEntryId: uuid('disposal_entry_id').references(() => journalEntry.id),
    impairmentAmount: numeric('impairment_amount', { precision: 20, scale: 6 }).notNull().default('0'),
    impairmentDate: date('impairment_date'),
    impairmentReason: varchar('impairment_reason', { length: 500 }),
    impairmentEntryId: uuid('impairment_entry_id').references(() => journalEntry.id),
    remark: text('remark'),
  },
  (t) => [uniqueIndex('uk_fixed_asset_code').on(t.tenantId, t.legalEntityId, t.assetCode)],
);

// 折旧入账记录：每个账套每个期间至多一次，唯一约束同时承担幂等键职责。
export const assetDepreciationPosting = pgTable(
  'asset_depreciation_posting',
  {
    id: uuid('id').primaryKey().$defaultFn(() => uuidv7()),
    tenantId: uuid('tenant_id').notNull().references(() => tenant.id),
    legalEntityId: uuid('legal_entity_id'),
    period: varchar('period', { length: 7 }).notNull(),
    entryId: uuid('entry_id').notNull().references(() => journalEntry.id),
    totalAmount: numeric('total_amount', { precision: 20, scale: 6 }).notNull().default('0'),
    assetCount: integer('asset_count').notNull().default(0),
    createdBy: uuid('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('uk_asset_depreciation_posting').on(t.tenantId, t.legalEntityId, t.period)],
);

export const employee = pgTable(
  'employee',
  {
    ...baseCols(),
    employeeNo: varchar('employee_no', { length: 50 }).notNull(),
    employeeName: varchar('employee_name', { length: 100 }).notNull(),
    department: varchar('department', { length: 100 }),
    position: varchar('position', { length: 100 }),
    phone: varchar('phone', { length: 50 }),
    email: varchar('email', { length: 200 }),
    hireDate: date('hire_date'),
    status: varchar('status', { length: 20 }).notNull().default('ACTIVE'),
    remark: text('remark'),
  },
  (t) => [uniqueIndex('uk_employee_no').on(t.tenantId, t.legalEntityId, t.employeeNo)],
);

export const bom = pgTable(
  'bom',
  {
    ...baseCols(),
    bomCode: varchar('bom_code', { length: 50 }).notNull(),
    productName: varchar('product_name', { length: 200 }).notNull(),
    version: varchar('version', { length: 20 }).notNull().default('V1'),
    status: varchar('status', { length: 20 }).notNull().default('ACTIVE'),
    remark: text('remark'),
  },
  (t) => [uniqueIndex('uk_bom_code').on(t.tenantId, t.legalEntityId, t.bomCode)],
);

export const productionOrder = pgTable(
  'production_order',
  {
    ...baseCols(),
    productionNo: varchar('production_no', { length: 50 }).notNull(),
    productName: varchar('product_name', { length: 200 }).notNull(),
    bomCode: varchar('bom_code', { length: 50 }),
    materialId: uuid('material_id').references(() => material.id),
    warehouseId: uuid('warehouse_id').references(() => warehouse.id),
    quantity: numeric('quantity', { precision: 20, scale: 6 }).notNull().default('0'),
    issuedQty: numeric('issued_qty', { precision: 20, scale: 6 }).notNull().default('0'),
    completedQty: numeric('completed_qty', { precision: 20, scale: 6 }),
    materialCost: numeric('material_cost', { precision: 20, scale: 6 }).notNull().default('0'),
    laborCost: numeric('labor_cost', { precision: 20, scale: 6 }).notNull().default('0'),
    overheadCost: numeric('overhead_cost', { precision: 20, scale: 6 }).notNull().default('0'),
    reworkCost: numeric('rework_cost', { precision: 20, scale: 6 }).notNull().default('0'),
    completedCost: numeric('completed_cost', { precision: 20, scale: 6 }).notNull().default('0'),
    unitCost: numeric('unit_cost', { precision: 20, scale: 6 }).default('0'),
    status: varchar('status', { length: 20 }).notNull().default('PLANNED'),
    plannedStartDate: date('planned_start_date'),
    plannedEndDate: date('planned_end_date'),
    issuedAt: timestamp('issued_at', { withTimezone: true }),
    issuedBy: uuid('issued_by'),
    completedAt: timestamp('completed_at', { withTimezone: true }),
    completedBy: uuid('completed_by'),
    remark: text('remark'),
  },
  (t) => [uniqueIndex('uk_production_order_no').on(t.tenantId, t.legalEntityId, t.productionNo)],
);

export const bomLine = pgTable(
  'bom_line',
  {
    id: uuid('id').primaryKey().$defaultFn(() => uuidv7()),
    tenantId: uuid('tenant_id').notNull().references(() => tenant.id),
    bomId: uuid('bom_id').notNull().references(() => bom.id),
    lineNo: integer('line_no').notNull(),
    materialId: uuid('material_id').notNull().references(() => material.id),
    quantity: numeric('quantity', { precision: 20, scale: 6 }).notNull().default('0'),
    remark: text('remark'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('uk_bom_line_no').on(t.tenantId, t.bomId, t.lineNo),
    uniqueIndex('uk_bom_line_material').on(t.tenantId, t.bomId, t.materialId),
  ],
);

export const retailStore = pgTable(
  'retail_store',
  {
    ...baseCols(),
    storeCode: varchar('store_code', { length: 50 }).notNull(),
    storeName: varchar('store_name', { length: 200 }).notNull(),
    address: varchar('address', { length: 500 }),
    managerName: varchar('manager_name', { length: 100 }),
    phone: varchar('phone', { length: 50 }),
    status: varchar('status', { length: 20 }).notNull().default('ACTIVE'),
    remark: text('remark'),
  },
  (t) => [uniqueIndex('uk_retail_store_code').on(t.tenantId, t.legalEntityId, t.storeCode)],
);

export const ecOrder = pgTable(
  'ec_order',
  {
    ...baseCols(),
    orderNo: varchar('order_no', { length: 50 }).notNull(),
    channel: varchar('channel', { length: 20 }).notNull().default('OTHER'),
    platformOrderNo: varchar('platform_order_no', { length: 100 }),
    customerName: varchar('customer_name', { length: 200 }),
    amount: numeric('amount', { precision: 20, scale: 6 }).notNull().default('0'),
    orderDate: date('order_date'),
    status: varchar('status', { length: 20 }).notNull().default('PENDING'),
    remark: text('remark'),
  },
  (t) => [uniqueIndex('uk_ec_order_no').on(t.tenantId, t.legalEntityId, t.orderNo)],
);

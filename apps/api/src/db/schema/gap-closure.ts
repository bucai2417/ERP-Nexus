import { pgTable, uniqueIndex, index, varchar, uuid, timestamp, numeric, integer, date, text, jsonb } from 'drizzle-orm/pg-core';
import { v7 as uuidv7 } from 'uuid';
import { tenant } from './tenant';
import { contract, project, budget, productionOrder, employee } from './extended';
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

/** 生产联产品 / 副产品：完工时按分摊成本入库。 */
export const productionOutput = pgTable(
  'production_output',
  {
    id: uuid('id').primaryKey().$defaultFn(() => uuidv7()),
    tenantId: uuid('tenant_id').notNull().references(() => tenant.id),
    legalEntityId: uuid('legal_entity_id'),
    productionOrderId: uuid('production_order_id').notNull().references(() => productionOrder.id),
    outputType: varchar('output_type', { length: 20 }).notNull().default('CO_PRODUCT'),
    productName: varchar('product_name', { length: 200 }).notNull(),
    materialId: uuid('material_id').references(() => material.id),
    quantity: numeric('quantity', { precision: 20, scale: 6 }).notNull().default('0'),
    allocatedCost: numeric('allocated_cost', { precision: 20, scale: 6 }).notNull().default('0'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('idx_production_output_order').on(t.tenantId, t.productionOrderId)],
);

/** 制造费用归集池：先归集到 5101 制造费用，再按分配明细转入各工单生产成本。 */
export const manufacturingOverhead = pgTable(
  'manufacturing_overhead',
  {
    id: uuid('id').primaryKey().$defaultFn(() => uuidv7()),
    tenantId: uuid('tenant_id').notNull().references(() => tenant.id),
    legalEntityId: uuid('legal_entity_id'),
    period: varchar('period', { length: 7 }).notNull(),
    description: varchar('description', { length: 300 }).notNull(),
    amount: numeric('amount', { precision: 20, scale: 6 }).notNull().default('0'),
    allocatedAmount: numeric('allocated_amount', { precision: 20, scale: 6 }).notNull().default('0'),
    status: varchar('status', { length: 20 }).notNull().default('COLLECTED'),
    allocations: jsonb('allocations').$type<{ productionOrderId: string; amount: string }[]>(),
    createdBy: uuid('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    allocatedAt: timestamp('allocated_at', { withTimezone: true }),
  },
  (t) => [index('idx_manufacturing_overhead_period').on(t.tenantId, t.period)],
);

/** 生产返工记录：返工成本计入工单，参与完工成本分摊。 */
export const productionRework = pgTable(
  'production_rework',
  {
    id: uuid('id').primaryKey().$defaultFn(() => uuidv7()),
    tenantId: uuid('tenant_id').notNull().references(() => tenant.id),
    legalEntityId: uuid('legal_entity_id'),
    productionOrderId: uuid('production_order_id').notNull().references(() => productionOrder.id),
    quantity: numeric('quantity', { precision: 20, scale: 6 }).notNull().default('0'),
    reason: varchar('reason', { length: 500 }).notNull(),
    cost: numeric('cost', { precision: 20, scale: 6 }).notNull().default('0'),
    businessDate: date('business_date'),
    createdBy: uuid('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('idx_production_rework_order').on(t.tenantId, t.productionOrderId)],
);

export const projectTask = pgTable(
  'project_task',
  {
    ...baseCols(),
    projectId: uuid('project_id').notNull().references(() => project.id),
    taskName: varchar('task_name', { length: 200 }).notNull(),
    assignee: varchar('assignee', { length: 100 }),
    startDate: date('start_date'),
    dueDate: date('due_date'),
    status: varchar('status', { length: 20 }).notNull().default('TODO'),
    progress: integer('progress').notNull().default(0),
    remark: text('remark'),
  },
  (t) => [index('idx_project_task_project').on(t.tenantId, t.projectId)],
);

export const projectCost = pgTable(
  'project_cost',
  {
    id: uuid('id').primaryKey().$defaultFn(() => uuidv7()),
    tenantId: uuid('tenant_id').notNull().references(() => tenant.id),
    legalEntityId: uuid('legal_entity_id'),
    projectId: uuid('project_id').notNull().references(() => project.id),
    category: varchar('category', { length: 20 }).notNull().default('OTHER'),
    amount: numeric('amount', { precision: 20, scale: 6 }).notNull().default('0'),
    costDate: date('cost_date'),
    description: varchar('description', { length: 500 }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('idx_project_cost_project').on(t.tenantId, t.projectId)],
);

export const contractChange = pgTable(
  'contract_change',
  {
    id: uuid('id').primaryKey().$defaultFn(() => uuidv7()),
    tenantId: uuid('tenant_id').notNull().references(() => tenant.id),
    legalEntityId: uuid('legal_entity_id'),
    contractId: uuid('contract_id').notNull().references(() => contract.id),
    changeNo: varchar('change_no', { length: 50 }).notNull(),
    changeDate: date('change_date'),
    changeAmount: numeric('change_amount', { precision: 20, scale: 6 }).notNull().default('0'),
    description: varchar('description', { length: 500 }),
    createdBy: uuid('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('uk_contract_change_no').on(t.tenantId, t.contractId, t.changeNo)],
);

export const budgetOccupation = pgTable(
  'budget_occupation',
  {
    id: uuid('id').primaryKey().$defaultFn(() => uuidv7()),
    tenantId: uuid('tenant_id').notNull().references(() => tenant.id),
    legalEntityId: uuid('legal_entity_id'),
    budgetId: uuid('budget_id').notNull().references(() => budget.id),
    amount: numeric('amount', { precision: 20, scale: 6 }).notNull().default('0'),
    description: varchar('description', { length: 500 }),
    occurredDate: date('occurred_date'),
    status: varchar('status', { length: 20 }).notNull().default('OCCUPIED'),
    createdBy: uuid('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('idx_budget_occupation_budget').on(t.tenantId, t.budgetId)],
);

export const attendanceRecord = pgTable(
  'attendance_record',
  {
    ...baseCols(),
    employeeNo: varchar('employee_no', { length: 50 }).notNull(),
    employeeName: varchar('employee_name', { length: 100 }),
    workDate: date('work_date').notNull(),
    status: varchar('status', { length: 20 }).notNull().default('PRESENT'),
    workHours: numeric('work_hours', { precision: 20, scale: 6 }).notNull().default('8'),
    overtimeHours: numeric('overtime_hours', { precision: 20, scale: 6 }).notNull().default('0'),
    remark: text('remark'),
  },
  (t) => [uniqueIndex('uk_attendance_employee_date').on(t.tenantId, t.legalEntityId, t.employeeNo, t.workDate)],
);

export const payrollRecord = pgTable(
  'payroll_record',
  {
    ...baseCols(),
    employeeNo: varchar('employee_no', { length: 50 }).notNull(),
    employeeName: varchar('employee_name', { length: 100 }),
    period: varchar('period', { length: 7 }).notNull(),
    baseSalary: numeric('base_salary', { precision: 20, scale: 6 }).notNull().default('0'),
    allowance: numeric('allowance', { precision: 20, scale: 6 }).notNull().default('0'),
    overtimePay: numeric('overtime_pay', { precision: 20, scale: 6 }).notNull().default('0'),
    deduction: numeric('deduction', { precision: 20, scale: 6 }).notNull().default('0'),
    socialInsurance: numeric('social_insurance', { precision: 20, scale: 6 }).notNull().default('0'),
    tax: numeric('tax', { precision: 20, scale: 6 }).notNull().default('0'),
    netPay: numeric('net_pay', { precision: 20, scale: 6 }).notNull().default('0'),
    status: varchar('status', { length: 20 }).notNull().default('DRAFT'),
    paidDate: date('paid_date'),
    remark: text('remark'),
  },
  (t) => [uniqueIndex('uk_payroll_employee_period').on(t.tenantId, t.legalEntityId, t.employeeNo, t.period)],
);

export const performanceReview = pgTable(
  'performance_review',
  {
    ...baseCols(),
    employeeNo: varchar('employee_no', { length: 50 }).notNull(),
    employeeName: varchar('employee_name', { length: 100 }),
    period: varchar('period', { length: 7 }).notNull(),
    score: integer('score').notNull().default(0),
    grade: varchar('grade', { length: 20 }),
    reviewerName: varchar('reviewer_name', { length: 100 }),
    reviewDate: date('review_date'),
    remark: text('remark'),
  },
  (t) => [index('idx_performance_review_employee').on(t.tenantId, t.employeeNo)],
);

export const recruitmentRequest = pgTable(
  'recruitment_request',
  {
    ...baseCols(),
    requestNo: varchar('request_no', { length: 50 }).notNull(),
    position: varchar('position', { length: 200 }).notNull(),
    department: varchar('department', { length: 100 }),
    headcount: integer('headcount').notNull().default(1),
    status: varchar('status', { length: 20 }).notNull().default('OPEN'),
    remark: text('remark'),
  },
  (t) => [uniqueIndex('uk_recruitment_request_no').on(t.tenantId, t.legalEntityId, t.requestNo)],
);

export const recruitmentCandidate = pgTable(
  'recruitment_candidate',
  {
    ...baseCols(),
    candidateName: varchar('candidate_name', { length: 100 }).notNull(),
    position: varchar('position', { length: 200 }),
    phone: varchar('phone', { length: 50 }),
    stage: varchar('stage', { length: 20 }).notNull().default('APPLIED'),
    interviewDate: date('interview_date'),
    remark: text('remark'),
  },
  (t) => [index('idx_recruitment_candidate_stage').on(t.tenantId, t.stage)],
);

export const retailMember = pgTable(
  'retail_member',
  {
    ...baseCols(),
    memberNo: varchar('member_no', { length: 50 }).notNull(),
    memberName: varchar('member_name', { length: 100 }).notNull(),
    phone: varchar('phone', { length: 50 }),
    level: varchar('level', { length: 20 }).notNull().default('NORMAL'),
    points: integer('points').notNull().default(0),
    totalSpent: numeric('total_spent', { precision: 20, scale: 6 }).notNull().default('0'),
    joinDate: date('join_date'),
    status: varchar('status', { length: 20 }).notNull().default('ACTIVE'),
    remark: text('remark'),
  },
  (t) => [uniqueIndex('uk_retail_member_no').on(t.tenantId, t.legalEntityId, t.memberNo)],
);

export const posOrder = pgTable(
  'pos_order',
  {
    ...baseCols(),
    orderNo: varchar('order_no', { length: 50 }).notNull(),
    storeName: varchar('store_name', { length: 200 }),
    memberName: varchar('member_name', { length: 100 }),
    amount: numeric('amount', { precision: 20, scale: 6 }).notNull().default('0'),
    paymentMethod: varchar('payment_method', { length: 20 }).notNull().default('CASH'),
    orderDate: date('order_date'),
    status: varchar('status', { length: 20 }).notNull().default('COMPLETED'),
    remark: text('remark'),
  },
  (t) => [uniqueIndex('uk_pos_order_no').on(t.tenantId, t.legalEntityId, t.orderNo)],
);

export const retailDailyClosing = pgTable(
  'retail_daily_closing',
  {
    ...baseCols(),
    storeName: varchar('store_name', { length: 200 }).notNull(),
    closeDate: date('close_date').notNull(),
    totalSales: numeric('total_sales', { precision: 20, scale: 6 }).notNull().default('0'),
    totalRefund: numeric('total_refund', { precision: 20, scale: 6 }).notNull().default('0'),
    cashTotal: numeric('cash_total', { precision: 20, scale: 6 }).notNull().default('0'),
    status: varchar('status', { length: 20 }).notNull().default('OPEN'),
    remark: text('remark'),
  },
  (t) => [uniqueIndex('uk_retail_daily_closing').on(t.tenantId, t.legalEntityId, t.storeName, t.closeDate)],
);

export const saasPlan = pgTable(
  'saas_plan',
  {
    ...baseCols(),
    planCode: varchar('plan_code', { length: 50 }).notNull(),
    planName: varchar('plan_name', { length: 100 }).notNull(),
    monthlyPrice: numeric('monthly_price', { precision: 20, scale: 6 }).notNull().default('0'),
    userLimit: integer('user_limit').notNull().default(0),
    status: varchar('status', { length: 20 }).notNull().default('ACTIVE'),
    remark: text('remark'),
  },
  (t) => [uniqueIndex('uk_saas_plan_code').on(t.tenantId, t.planCode)],
);

export const saasBill = pgTable(
  'saas_bill',
  {
    ...baseCols(),
    billNo: varchar('bill_no', { length: 50 }).notNull(),
    customerName: varchar('customer_name', { length: 200 }),
    period: varchar('period', { length: 7 }).notNull(),
    amount: numeric('amount', { precision: 20, scale: 6 }).notNull().default('0'),
    status: varchar('status', { length: 20 }).notNull().default('UNPAID'),
    dueDate: date('due_date'),
    remark: text('remark'),
  },
  (t) => [uniqueIndex('uk_saas_bill_no').on(t.tenantId, t.billNo)],
);

export const industryPlugin = pgTable(
  'industry_plugin',
  {
    ...baseCols(),
    pluginCode: varchar('plugin_code', { length: 50 }).notNull(),
    pluginName: varchar('plugin_name', { length: 100 }).notNull(),
    category: varchar('category', { length: 50 }),
    version: varchar('version', { length: 20 }).notNull().default('1.0.0'),
    status: varchar('status', { length: 20 }).notNull().default('AVAILABLE'),
    description: varchar('description', { length: 500 }),
  },
  (t) => [uniqueIndex('uk_industry_plugin_code').on(t.tenantId, t.pluginCode)],
);

import { pgTable, uniqueIndex, index, varchar, uuid, timestamp, numeric, integer, bigint, date, text, jsonb, boolean } from 'drizzle-orm/pg-core';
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

// ── P0-2 应收应付核销 / 预收预付 ────────────────────────────────────────────
export const financeSettlement = pgTable(
  'finance_settlement',
  {
    id: uuid('id').primaryKey().$defaultFn(() => uuidv7()),
    tenantId: uuid('tenant_id').notNull().references(() => tenant.id),
    legalEntityId: uuid('legal_entity_id'),
    settlementNo: varchar('settlement_no', { length: 50 }).notNull(),
    direction: varchar('direction', { length: 20 }).notNull(),
    counterpartyName: varchar('counterparty_name', { length: 200 }),
    settlementDate: date('settlement_date').notNull(),
    totalAmount: numeric('total_amount', { precision: 20, scale: 6 }).notNull().default('0'),
    status: varchar('status', { length: 20 }).notNull().default('POSTED'),
    remark: text('remark'),
    createdBy: uuid('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('uk_finance_settlement_no').on(t.tenantId, t.legalEntityId, t.settlementNo),
    index('idx_finance_settlement_direction').on(t.tenantId, t.direction, t.settlementDate),
  ],
);

export const financeSettlementLine = pgTable(
  'finance_settlement_line',
  {
    id: uuid('id').primaryKey().$defaultFn(() => uuidv7()),
    tenantId: uuid('tenant_id').notNull().references(() => tenant.id),
    settlementId: uuid('settlement_id').notNull().references(() => financeSettlement.id),
    lineNo: integer('line_no').notNull().default(1),
    sourceType: varchar('source_type', { length: 30 }).notNull(),
    sourceId: uuid('source_id').notNull(),
    sourceNo: varchar('source_no', { length: 50 }),
    amount: numeric('amount', { precision: 20, scale: 6 }).notNull().default('0'),
    remark: text('remark'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('idx_finance_settlement_line_settlement').on(t.tenantId, t.settlementId)],
);

export const financeAdvance = pgTable(
  'finance_advance',
  {
    ...baseCols(),
    advanceNo: varchar('advance_no', { length: 50 }).notNull(),
    direction: varchar('direction', { length: 20 }).notNull(),
    counterpartyName: varchar('counterparty_name', { length: 200 }),
    amount: numeric('amount', { precision: 20, scale: 6 }).notNull().default('0'),
    remainingAmount: numeric('remaining_amount', { precision: 20, scale: 6 }).notNull().default('0'),
    advanceDate: date('advance_date').notNull(),
    remark: text('remark'),
    createdBy: uuid('created_by'),
  },
  (t) => [uniqueIndex('uk_finance_advance_no').on(t.tenantId, t.legalEntityId, t.advanceNo)],
);

// ── P0-3 税务 ──────────────────────────────────────────────────────────────
export const taxCode = pgTable(
  'tax_code',
  {
    ...baseCols(),
    code: varchar('code', { length: 30 }).notNull(),
    name: varchar('name', { length: 100 }).notNull(),
    rate: numeric('rate', { precision: 20, scale: 6 }).notNull().default('0'),
    effectiveFrom: date('effective_from').notNull(),
    effectiveTo: date('effective_to'),
    status: varchar('status', { length: 20 }).notNull().default('ACTIVE'),
  },
  (t) => [uniqueIndex('uk_tax_code_version').on(t.tenantId, t.code, t.effectiveFrom)],
);

export const taxFiling = pgTable(
  'tax_filing',
  {
    ...baseCols(),
    period: varchar('period', { length: 7 }).notNull(),
    filingNo: varchar('filing_no', { length: 50 }).notNull(),
    status: varchar('status', { length: 20 }).notNull().default('DRAFT'),
    outputTax: numeric('output_tax', { precision: 20, scale: 6 }).notNull().default('0'),
    inputTax: numeric('input_tax', { precision: 20, scale: 6 }).notNull().default('0'),
    payableTax: numeric('payable_tax', { precision: 20, scale: 6 }).notNull().default('0'),
    creditCarry: numeric('credit_carry', { precision: 20, scale: 6 }).notNull().default('0'),
    filedAt: timestamp('filed_at', { withTimezone: true }),
    filedBy: uuid('filed_by'),
    createdBy: uuid('created_by'),
  },
  (t) => [uniqueIndex('uk_tax_filing_period').on(t.tenantId, t.legalEntityId, t.period)],
);

// ── P0-4 资金计划 / 付款批次 ────────────────────────────────────────────────
export const fundPlan = pgTable(
  'fund_plan',
  {
    ...baseCols(),
    period: varchar('period', { length: 7 }).notNull(),
    category: varchar('category', { length: 20 }).notNull().default('INFLOW'),
    description: varchar('description', { length: 200 }).notNull(),
    plannedAmount: numeric('planned_amount', { precision: 20, scale: 6 }).notNull().default('0'),
    actualAmount: numeric('actual_amount', { precision: 20, scale: 6 }).notNull().default('0'),
    status: varchar('status', { length: 20 }).notNull().default('ACTIVE'),
    createdBy: uuid('created_by'),
  },
  (t) => [index('idx_fund_plan_period').on(t.tenantId, t.period)],
);

export const paymentBatch = pgTable(
  'payment_batch',
  {
    ...baseCols(),
    batchNo: varchar('batch_no', { length: 50 }).notNull(),
    batchDate: date('batch_date').notNull(),
    status: varchar('status', { length: 20 }).notNull().default('DRAFT'),
    totalAmount: numeric('total_amount', { precision: 20, scale: 6 }).notNull().default('0'),
    paymentCount: integer('payment_count').notNull().default(0),
    remark: text('remark'),
    createdBy: uuid('created_by'),
    submittedAt: timestamp('submitted_at', { withTimezone: true }),
    paidAt: timestamp('paid_at', { withTimezone: true }),
  },
  (t) => [uniqueIndex('uk_payment_batch_no').on(t.tenantId, t.legalEntityId, t.batchNo)],
);

export const paymentBatchItem = pgTable(
  'payment_batch_item',
  {
    id: uuid('id').primaryKey().$defaultFn(() => uuidv7()),
    tenantId: uuid('tenant_id').notNull().references(() => tenant.id),
    batchId: uuid('batch_id').notNull().references(() => paymentBatch.id),
    paymentId: uuid('payment_id').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('uk_payment_batch_item').on(t.tenantId, t.batchId, t.paymentId)],
);

// ── P1-1 采购询价比价 / 供应商评价 / 订单版本 ─────────────────────────────
export const purchaseInquiry = pgTable(
  'purchase_inquiry',
  {
    ...baseCols(),
    inquiryNo: varchar('inquiry_no', { length: 50 }).notNull(),
    title: varchar('title', { length: 200 }).notNull(),
    deadline: date('deadline'),
    status: varchar('status', { length: 20 }).notNull().default('OPEN'),
    createdBy: uuid('created_by'),
  },
  (t) => [uniqueIndex('uk_purchase_inquiry_no').on(t.tenantId, t.legalEntityId, t.inquiryNo)],
);

export const purchaseInquiryLine = pgTable(
  'purchase_inquiry_line',
  {
    id: uuid('id').primaryKey().$defaultFn(() => uuidv7()),
    tenantId: uuid('tenant_id').notNull().references(() => tenant.id),
    inquiryId: uuid('inquiry_id').notNull().references(() => purchaseInquiry.id),
    lineNo: integer('line_no').notNull(),
    materialId: uuid('material_id').notNull(),
    quantity: numeric('quantity', { precision: 20, scale: 6 }).notNull().default('0'),
    remark: text('remark'),
  },
  (t) => [uniqueIndex('uk_purchase_inquiry_line').on(t.tenantId, t.inquiryId, t.lineNo)],
);

export const purchaseQuote = pgTable(
  'purchase_quote',
  {
    id: uuid('id').primaryKey().$defaultFn(() => uuidv7()),
    tenantId: uuid('tenant_id').notNull().references(() => tenant.id),
    inquiryId: uuid('inquiry_id').notNull().references(() => purchaseInquiry.id),
    supplierId: uuid('supplier_id').notNull(),
    unitPrice: numeric('unit_price', { precision: 20, scale: 6 }).notNull().default('0'),
    leadTimeDays: integer('lead_time_days').notNull().default(0),
    validUntil: date('valid_until'),
    remark: text('remark'),
    selected: boolean('selected').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('idx_purchase_quote_inquiry').on(t.tenantId, t.inquiryId)],
);

export const supplierEvaluation = pgTable(
  'supplier_evaluation',
  {
    ...baseCols(),
    supplierId: uuid('supplier_id').notNull(),
    period: varchar('period', { length: 7 }).notNull(),
    qualityScore: numeric('quality_score', { precision: 20, scale: 2 }).notNull().default('0'),
    deliveryScore: numeric('delivery_score', { precision: 20, scale: 2 }).notNull().default('0'),
    serviceScore: numeric('service_score', { precision: 20, scale: 2 }).notNull().default('0'),
    totalScore: numeric('total_score', { precision: 20, scale: 2 }).notNull().default('0'),
    grade: varchar('grade', { length: 10 }),
    comment: text('comment'),
    evaluator: varchar('evaluator', { length: 100 }),
  },
  (t) => [uniqueIndex('uk_supplier_evaluation_period').on(t.tenantId, t.supplierId, t.period)],
);

export const purchaseOrderRevision = pgTable(
  'purchase_order_revision',
  {
    id: uuid('id').primaryKey().$defaultFn(() => uuidv7()),
    tenantId: uuid('tenant_id').notNull().references(() => tenant.id),
    orderId: uuid('order_id').notNull(),
    version: integer('version').notNull(),
    reason: varchar('reason', { length: 500 }),
    snapshot: jsonb('snapshot').notNull(),
    changedBy: uuid('changed_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('uk_purchase_order_revision').on(t.tenantId, t.orderId, t.version)],
);

// ── P1-2 制造：工作中心 / 工艺路线 / 工序报工 / 产能日历 ───────────────────
export const workCenter = pgTable(
  'work_center',
  {
    ...baseCols(),
    workCenterCode: varchar('work_center_code', { length: 50 }).notNull(),
    workCenterName: varchar('work_center_name', { length: 200 }).notNull(),
    dailyCapacityHours: numeric('daily_capacity_hours', { precision: 20, scale: 6 }).notNull().default('8'),
    workdays: varchar('workdays', { length: 20 }).notNull().default('1-5'),
    status: varchar('status', { length: 20 }).notNull().default('ACTIVE'),
  },
  (t) => [uniqueIndex('uk_work_center_code').on(t.tenantId, t.legalEntityId, t.workCenterCode)],
);

export const workCenterCalendar = pgTable(
  'work_center_calendar',
  {
    id: uuid('id').primaryKey().$defaultFn(() => uuidv7()),
    tenantId: uuid('tenant_id').notNull().references(() => tenant.id),
    workCenterId: uuid('work_center_id').notNull().references(() => workCenter.id),
    calendarDate: date('calendar_date').notNull(),
    capacityHours: numeric('capacity_hours', { precision: 20, scale: 6 }).notNull().default('8'),
    isWorking: boolean('is_working').notNull().default(true),
  },
  (t) => [uniqueIndex('uk_work_center_calendar').on(t.tenantId, t.workCenterId, t.calendarDate)],
);

export const routing = pgTable(
  'routing',
  {
    ...baseCols(),
    routingCode: varchar('routing_code', { length: 50 }).notNull(),
    routingName: varchar('routing_name', { length: 200 }).notNull(),
    materialId: uuid('material_id'),
    version: varchar('version', { length: 20 }).notNull().default('V1'),
    status: varchar('status', { length: 20 }).notNull().default('ACTIVE'),
  },
  (t) => [uniqueIndex('uk_routing_code').on(t.tenantId, t.legalEntityId, t.routingCode)],
);

export const routingOperation = pgTable(
  'routing_operation',
  {
    id: uuid('id').primaryKey().$defaultFn(() => uuidv7()),
    tenantId: uuid('tenant_id').notNull().references(() => tenant.id),
    routingId: uuid('routing_id').notNull().references(() => routing.id),
    sequence: integer('sequence').notNull(),
    operationName: varchar('operation_name', { length: 200 }).notNull(),
    workCenterId: uuid('work_center_id').references(() => workCenter.id),
    setupMinutes: integer('setup_minutes').notNull().default(0),
    runMinutesPerUnit: numeric('run_minutes_per_unit', { precision: 20, scale: 6 }).notNull().default('0'),
    description: text('description'),
  },
  (t) => [uniqueIndex('uk_routing_operation').on(t.tenantId, t.routingId, t.sequence)],
);

export const productionReport = pgTable(
  'production_report',
  {
    id: uuid('id').primaryKey().$defaultFn(() => uuidv7()),
    tenantId: uuid('tenant_id').notNull().references(() => tenant.id),
    legalEntityId: uuid('legal_entity_id'),
    productionOrderId: uuid('production_order_id').notNull(),
    routingOperationId: uuid('routing_operation_id'),
    reportDate: date('report_date').notNull(),
    quantity: numeric('quantity', { precision: 20, scale: 6 }).notNull().default('0'),
    qualifiedQty: numeric('qualified_qty', { precision: 20, scale: 6 }).notNull().default('0'),
    workHours: numeric('work_hours', { precision: 20, scale: 6 }).notNull().default('0'),
    reportedBy: varchar('reported_by', { length: 100 }),
    remark: text('remark'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('idx_production_report_order').on(t.tenantId, t.productionOrderId)],
);

// ── P1-3 库存库位 / 序列号 / 销售价格折扣 ────────────────────────────────
export const warehouseLocation = pgTable(
  'warehouse_location',
  {
    ...baseCols(),
    warehouseId: uuid('warehouse_id').notNull(),
    locationCode: varchar('location_code', { length: 50 }).notNull(),
    locationName: varchar('location_name', { length: 200 }).notNull(),
    zone: varchar('zone', { length: 100 }),
    status: varchar('status', { length: 20 }).notNull().default('ACTIVE'),
  },
  (t) => [uniqueIndex('uk_warehouse_location').on(t.tenantId, t.warehouseId, t.locationCode)],
);

export const inventorySerial = pgTable(
  'inventory_serial',
  {
    ...baseCols(),
    warehouseId: uuid('warehouse_id').notNull(),
    materialId: uuid('material_id').notNull(),
    serialNo: varchar('serial_no', { length: 100 }).notNull(),
    batchNo: varchar('batch_no', { length: 100 }),
    status: varchar('status', { length: 20 }).notNull().default('IN_STOCK'),
    inboundDate: date('inbound_date'),
    outboundDate: date('outbound_date'),
    sourceType: varchar('source_type', { length: 30 }),
    sourceId: uuid('source_id'),
  },
  (t) => [uniqueIndex('uk_inventory_serial_no').on(t.tenantId, t.serialNo)],
);

export const priceList = pgTable(
  'price_list',
  {
    ...baseCols(),
    name: varchar('name', { length: 200 }).notNull(),
    customerId: uuid('customer_id'),
    currency: varchar('currency', { length: 3 }).notNull().default('CNY'),
    status: varchar('status', { length: 20 }).notNull().default('ACTIVE'),
    validFrom: date('valid_from'),
    validTo: date('valid_to'),
  },
  (t) => [uniqueIndex('uk_price_list_name').on(t.tenantId, t.legalEntityId, t.name)],
);

export const priceListItem = pgTable(
  'price_list_item',
  {
    id: uuid('id').primaryKey().$defaultFn(() => uuidv7()),
    tenantId: uuid('tenant_id').notNull().references(() => tenant.id),
    priceListId: uuid('price_list_id').notNull().references(() => priceList.id),
    materialId: uuid('material_id').notNull(),
    unitPrice: numeric('unit_price', { precision: 20, scale: 6 }).notNull().default('0'),
    minQty: numeric('min_qty', { precision: 20, scale: 6 }).notNull().default('1'),
  },
  (t) => [uniqueIndex('uk_price_list_item').on(t.tenantId, t.priceListId, t.materialId, t.minQty)],
);

export const discountPolicy = pgTable(
  'discount_policy',
  {
    ...baseCols(),
    name: varchar('name', { length: 200 }).notNull(),
    customerId: uuid('customer_id'),
    discountRate: numeric('discount_rate', { precision: 20, scale: 6 }).notNull().default('0'),
    minMarginRate: numeric('min_margin_rate', { precision: 20, scale: 6 }).notNull().default('0'),
    status: varchar('status', { length: 20 }).notNull().default('ACTIVE'),
    validFrom: date('valid_from'),
    validTo: date('valid_to'),
  },
  (t) => [index('idx_discount_policy_customer').on(t.tenantId, t.customerId)],
);

// ── P1-4 固定资产 / HR / 项目 / 零售 / 门户 ──────────────────────────────
export const assetTransfer = pgTable(
  'asset_transfer',
  {
    id: uuid('id').primaryKey().$defaultFn(() => uuidv7()),
    tenantId: uuid('tenant_id').notNull().references(() => tenant.id),
    assetId: uuid('asset_id').notNull(),
    fromDepartment: varchar('from_department', { length: 100 }),
    toDepartment: varchar('to_department', { length: 100 }),
    fromLocation: varchar('from_location', { length: 200 }),
    toLocation: varchar('to_location', { length: 200 }),
    transferDate: date('transfer_date').notNull(),
    reason: varchar('reason', { length: 500 }),
    createdBy: uuid('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('idx_asset_transfer_asset').on(t.tenantId, t.assetId)],
);

export const assetCount = pgTable(
  'asset_count',
  {
    id: uuid('id').primaryKey().$defaultFn(() => uuidv7()),
    tenantId: uuid('tenant_id').notNull().references(() => tenant.id),
    assetId: uuid('asset_id').notNull(),
    countDate: date('count_date').notNull(),
    result: varchar('result', { length: 20 }).notNull().default('FOUND'),
    remark: varchar('remark', { length: 500 }),
    createdBy: uuid('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('idx_asset_count_asset').on(t.tenantId, t.assetId)],
);

export const assetRepair = pgTable(
  'asset_repair',
  {
    id: uuid('id').primaryKey().$defaultFn(() => uuidv7()),
    tenantId: uuid('tenant_id').notNull().references(() => tenant.id),
    assetId: uuid('asset_id').notNull(),
    repairDate: date('repair_date').notNull(),
    description: varchar('description', { length: 500 }),
    cost: numeric('cost', { precision: 20, scale: 6 }).notNull().default('0'),
    status: varchar('status', { length: 20 }).notNull().default('OPEN'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('idx_asset_repair_asset').on(t.tenantId, t.assetId)],
);

export const shiftSchedule = pgTable(
  'shift_schedule',
  {
    id: uuid('id').primaryKey().$defaultFn(() => uuidv7()),
    tenantId: uuid('tenant_id').notNull().references(() => tenant.id),
    legalEntityId: uuid('legal_entity_id'),
    employeeNo: varchar('employee_no', { length: 50 }).notNull(),
    workDate: date('work_date').notNull(),
    shiftCode: varchar('shift_code', { length: 20 }).notNull().default('DAY'),
    startTime: varchar('start_time', { length: 5 }),
    endTime: varchar('end_time', { length: 5 }),
    status: varchar('status', { length: 20 }).notNull().default('PLANNED'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('uk_shift_schedule').on(t.tenantId, t.employeeNo, t.workDate)],
);

export const leaveRequest = pgTable(
  'leave_request',
  {
    ...baseCols(),
    employeeNo: varchar('employee_no', { length: 50 }).notNull(),
    leaveType: varchar('leave_type', { length: 20 }).notNull().default('ANNUAL'),
    startDate: date('start_date').notNull(),
    endDate: date('end_date').notNull(),
    days: numeric('days', { precision: 20, scale: 2 }).notNull().default('0'),
    status: varchar('status', { length: 20 }).notNull().default('PENDING'),
    reason: varchar('reason', { length: 500 }),
  },
  (t) => [index('idx_leave_request_employee').on(t.tenantId, t.employeeNo)],
);

export const projectMilestone = pgTable(
  'project_milestone',
  {
    ...baseCols(),
    projectId: uuid('project_id').notNull(),
    milestoneName: varchar('milestone_name', { length: 200 }).notNull(),
    dueDate: date('due_date'),
    status: varchar('status', { length: 20 }).notNull().default('PENDING'),
    completedDate: date('completed_date'),
  },
  (t) => [index('idx_project_milestone_project').on(t.tenantId, t.projectId)],
);

export const projectTimesheet = pgTable(
  'project_timesheet',
  {
    ...baseCols(),
    projectId: uuid('project_id').notNull(),
    employeeName: varchar('employee_name', { length: 100 }).notNull(),
    workDate: date('work_date').notNull(),
    hours: numeric('hours', { precision: 20, scale: 2 }).notNull().default('0'),
    description: varchar('description', { length: 500 }),
    status: varchar('status', { length: 20 }).notNull().default('SUBMITTED'),
  },
  (t) => [index('idx_project_timesheet_project').on(t.tenantId, t.projectId)],
);

export const retailPromotion = pgTable(
  'retail_promotion',
  {
    ...baseCols(),
    name: varchar('name', { length: 200 }).notNull(),
    promotionType: varchar('promotion_type', { length: 20 }).notNull().default('DISCOUNT'),
    discountRate: numeric('discount_rate', { precision: 20, scale: 6 }).notNull().default('0'),
    startDate: date('start_date'),
    endDate: date('end_date'),
    status: varchar('status', { length: 20 }).notNull().default('ACTIVE'),
  },
  (t) => [index('idx_retail_promotion_status').on(t.tenantId, t.status)],
);

export const ecommerceReconciliation = pgTable(
  'ecommerce_reconciliation',
  {
    ...baseCols(),
    period: varchar('period', { length: 7 }).notNull(),
    channel: varchar('channel', { length: 30 }).notNull(),
    orderCount: integer('order_count').notNull().default(0),
    salesAmount: numeric('sales_amount', { precision: 20, scale: 6 }).notNull().default('0'),
    platformFee: numeric('platform_fee', { precision: 20, scale: 6 }).notNull().default('0'),
    settlementAmount: numeric('settlement_amount', { precision: 20, scale: 6 }).notNull().default('0'),
    difference: numeric('difference', { precision: 20, scale: 6 }).notNull().default('0'),
    status: varchar('status', { length: 20 }).notNull().default('PENDING'),
  },
  (t) => [index('idx_ecommerce_reconciliation_period').on(t.tenantId, t.period, t.channel)],
);

export const portalAsn = pgTable(
  'portal_asn',
  {
    id: uuid('id').primaryKey().$defaultFn(() => uuidv7()),
    tenantId: uuid('tenant_id').notNull().references(() => tenant.id),
    portalTokenId: uuid('portal_token_id').notNull(),
    purchaseOrderId: uuid('purchase_order_id').notNull(),
    asnNo: varchar('asn_no', { length: 50 }).notNull(),
    shipDate: date('ship_date'),
    expectedDate: date('expected_date'),
    status: varchar('status', { length: 20 }).notNull().default('ANNOUNCED'),
    remark: varchar('remark', { length: 500 }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('uk_portal_asn_no').on(t.tenantId, t.asnNo)],
);

// ── P2 平台安全：API Token / SSO 配置 ─────────────────────────────────────
export const apiToken = pgTable(
  'api_token',
  {
    id: uuid('id').primaryKey().$defaultFn(() => uuidv7()),
    tenantId: uuid('tenant_id').notNull().references(() => tenant.id),
    userId: uuid('user_id').notNull(),
    name: varchar('name', { length: 100 }).notNull(),
    tokenPrefix: varchar('token_prefix', { length: 16 }).notNull(),
    tokenHash: varchar('token_hash', { length: 64 }).notNull(),
    scopes: jsonb('scopes').$type<string[]>(),
    legalEntityId: uuid('legal_entity_id'),
    rateLimitPerMinute: integer('rate_limit_per_minute'),
    dailyQuota: integer('daily_quota'),
    callCount: bigint('call_count', { mode: 'number' }).notNull().default(0),
    expiresAt: timestamp('expires_at', { withTimezone: true }),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    lastUsedAt: timestamp('last_used_at', { withTimezone: true }),
    createdBy: uuid('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('uk_api_token_hash').on(t.tokenHash), index('idx_api_token_tenant').on(t.tenantId, t.userId)],
);

export const ssoConfig = pgTable(
  'sso_config',
  {
    ...baseCols(),
    providerType: varchar('provider_type', { length: 20 }).notNull().default('OIDC'),
    name: varchar('name', { length: 100 }).notNull(),
    issuer: varchar('issuer', { length: 500 }),
    clientId: varchar('client_id', { length: 200 }),
    clientSecret: text('client_secret'),
    authorizationUrl: varchar('authorization_url', { length: 500 }),
    tokenUrl: varchar('token_url', { length: 500 }),
    userinfoUrl: varchar('userinfo_url', { length: 500 }),
    redirectUri: varchar('redirect_uri', { length: 500 }),
    scopes: varchar('scopes', { length: 300 }),
    samlEntityId: varchar('saml_entity_id', { length: 500 }),
    samlSsoUrl: varchar('saml_sso_url', { length: 500 }),
    samlCertificate: text('saml_certificate'),
    autoCreateUser: boolean('auto_create_user').notNull().default(false),
    entryUrl: varchar('entry_url', { length: 500 }),
    enabled: boolean('enabled').notNull().default(false),
  },
  (t) => [uniqueIndex('uk_sso_config_name').on(t.tenantId, t.name)],
);

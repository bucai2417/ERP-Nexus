import { BadRequestException, ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import type {
  AssetImpairmentInput,
  BomLinesReplaceInput,
  BudgetOccupationCreateInput,
  ContractChangeCreateInput,
  InspectionDispositionInput,
  ManufacturingOverheadAllocateByHoursInput,
  ManufacturingOverheadAllocateInput,
  ManufacturingOverheadCreateInput,
  ProductionOrderCompleteInput,
  ProductionOrderIssueInput,
  ProductionOutputsInput,
  ProductionReworkInput,
} from '@nexus/shared';
import { and, desc, eq, gte, ilike, inArray, isNull, lte, or, sql } from 'drizzle-orm';
import { Decimal } from 'decimal.js';
import type { PageQuery } from '../../common/pagination';
import { isUniqueViolation } from '../../common/zod';
import type { Database } from '../../db/client';
import {
  assetDepreciationPosting,
  attendanceRecord,
  bom,
  bomLine,
  budget,
  budgetOccupation,
  contract,
  contractChange,
  crmActivity,
  crmLead,
  crmOpportunity,
  customFieldValue,
  ecOrder,
  employee,
  fixedAsset,
  industryPlugin,
  inventoryBatch,
  journalEntry,
  manufacturingOverhead,
  material,
  payrollRecord,
  performanceReview,
  posOrder,
  productionOrder,
  productionOutput,
  productionReport,
  productionRework,
  project,
  projectCost,
  projectTask,
  qualityInspection,
  recruitmentCandidate,
  recruitmentRequest,
  retailDailyClosing,
  retailMember,
  retailStore,
  saasBill,
  saasPlan,
  warehouse,
} from '../../db/schema';
import { withTenant } from '../../db/tenant-tx';
import { InventoryService } from '../inventory/inventory.service';
import {
  ACCOUNTS_PAYABLE_CODE,
  ACCUMULATED_DEPRECIATION_CODE,
  ASSET_CLEARING_CODE,
  ASSET_DISPOSAL_SOURCE,
  ASSET_IMPAIRMENT_LOSS_CODE,
  ASSET_IMPAIRMENT_PROVISION_CODE,
  ASSET_IMPAIRMENT_SOURCE,
  CASH_CODE,
  DEPRECIATION_EXPENSE_CODE,
  FINISHED_GOODS_CODE,
  FIXED_ASSET_CODE,
  MANUFACTURING_OVERHEAD_CODE,
  NON_OPERATING_EXPENSE_CODE,
  NON_OPERATING_INCOME_CODE,
  OTHER_PAYABLE_CODE,
  PAYROLL_ACCRUAL_SOURCE,
  PAYROLL_EXPENSE_CODE,
  PAYROLL_PAYABLE_CODE,
  PAYROLL_PAYMENT_SOURCE,
  PRODUCTION_COST_CODE,
  PRODUCTION_COST_SOURCE,
  QUALITY_INSPECTION_SOURCE,
  RAW_MATERIAL_CODE,
  TAX_PAYABLE_CODE,
  postAutoJournal,
  type AutoJournalLine,
} from '../finance/ledger-posting';
import { AuditService } from '../platform/audit.service';
import { DATABASE } from '../platform/database.token';
import { t } from '../../common/i18n';
import { legalEntityCond } from '../../common/books';
import { assertOpenPeriod } from '../finance/accounting-period.service';

export interface ExtendedRequestMeta {
  requestId?: string | null;
  clientIp?: string | null;
}

/** 直线法、无残值：购入次月起计提，累计折旧封顶原值；处置当月照提，之后停止。 */
function monthsUsedAt(
  asset: { purchaseDate: string | null; usefulLifeMonths: number; disposalDate?: string | null },
  year: number,
  month: number,
): number {
  if (!asset.purchaseDate || asset.usefulLifeMonths <= 0) return 0;
  const [purchaseYear, purchaseMonth] = asset.purchaseDate.split('-').map(Number);
  const elapsed = (year * 12 + month) - (purchaseYear * 12 + purchaseMonth);
  const capped = asset.disposalDate
    ? Math.min(elapsed, (() => {
      const [disposalYear, disposalMonth] = asset.disposalDate!.split('-').map(Number);
      return (disposalYear * 12 + disposalMonth) - (purchaseYear * 12 + purchaseMonth);
    })())
    : elapsed;
  return Math.max(0, Math.min(asset.usefulLifeMonths, capped));
}

export const DEPRECIATION_METHODS = ['STRAIGHT_LINE', 'DOUBLE_DECLINING', 'SUM_OF_YEARS_DIGITS'] as const;
export type DepreciationMethod = (typeof DEPRECIATION_METHODS)[number];

/** 未填写使用部门的资产，其折旧归入该分摊桶。 */
const UNALLOCATED_DEPARTMENT = '未分配部门';

interface DepreciableAsset {
  purchaseDate: string | null;
  usefulLifeMonths: number;
  originalValue: string;
  residualValue?: string | null;
  depreciationMethod?: string | null;
  disposalDate?: string | null;
  impairmentAmount?: string | null;
}

/** 可折旧基数 = 原值 − 残值 − 已计提减值准备，不为负。 */
function depreciableBase(asset: DepreciableAsset): Decimal {
  const base = new Decimal(asset.originalValue)
    .minus(new Decimal(asset.residualValue ?? 0))
    .minus(new Decimal(asset.impairmentAmount ?? 0));
  return base.lt(0) ? new Decimal(0) : base;
}

/**
 * 累计折旧（截至该月末）：支持残值与三种方法，累计封顶可折旧基数。
 * - STRAIGHT_LINE：基数 ÷ 使用月数 × 已用月数
 * - DOUBLE_DECLINING：月率 2 ÷ 使用月数，按账面净值递减
 * - SUM_OF_YEARS_DIGITS：按剩余月数加权（年数总和法的月度形式）
 * month 传 0 表示上一年度 12 月。
 */
function accumulatedDepreciation(asset: DepreciableAsset, year: number, month: number): Decimal {
  const life = asset.usefulLifeMonths;
  if (!asset.purchaseDate || life <= 0) return new Decimal(0);
  const base = depreciableBase(asset);
  if (base.lte(0)) return new Decimal(0);
  const used = monthsUsedAt(asset, year, month);
  if (used <= 0) return new Decimal(0);
  const method = asset.depreciationMethod ?? 'STRAIGHT_LINE';
  let raw: Decimal;
  if (method === 'DOUBLE_DECLINING') {
    const rate = new Decimal(2).div(life);
    raw = base.mul(new Decimal(1).minus(new Decimal(1).minus(rate).pow(used)));
  } else if (method === 'SUM_OF_YEARS_DIGITS') {
    const total = new Decimal(life).mul(life + 1).div(2);
    const weighted = new Decimal(used).mul(life).minus(new Decimal(used).mul(used - 1).div(2));
    raw = base.mul(weighted).div(total);
  } else {
    raw = base.div(life).mul(used);
  }
  return (raw.gt(base) ? base : raw).toDecimalPlaces(6);
}

function periodEndDate(period: string): string {
  const [year, month] = period.split('-').map(Number);
  return new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10);
}

const PAYROLL_PERIOD_RE = /^[1-9]\d{3}-(0[1-9]|1[0-2])$/;

/** 应发工资 = 基本工资 + 津贴 + 加班费 − 扣款；实发工资 = 应发工资 − 社保 − 个税。 */
function payrollAmounts(row: {
  baseSalary?: string | null;
  allowance?: string | null;
  overtimePay?: string | null;
  deduction?: string | null;
  socialInsurance?: string | null;
  tax?: string | null;
  netPay?: string | null;
}) {
  const baseSalary = new Decimal(row.baseSalary ?? '0');
  const allowance = new Decimal(row.allowance ?? '0');
  const overtimePay = new Decimal(row.overtimePay ?? '0');
  const deduction = new Decimal(row.deduction ?? '0');
  const socialInsurance = new Decimal(row.socialInsurance ?? '0');
  const tax = new Decimal(row.tax ?? '0');
  const netPay = new Decimal(row.netPay ?? '0');
  const grossPay = baseSalary.plus(allowance).plus(overtimePay).minus(deduction);
  const expectedNetPay = grossPay.minus(socialInsurance).minus(tax);
  return { baseSalary, allowance, overtimePay, deduction, socialInsurance, tax, netPay, grossPay, expectedNetPay };
}

interface PayrollVoucherRef {
  id: string;
  voucherNo: string;
}

type FieldType = 'string' | 'decimal' | 'int' | 'date' | 'enum' | 'uuid';
interface FieldDef {
  name: string;
  type: FieldType;
  required?: boolean;
  enumValues?: string[];
  default?: unknown;
  max?: number;
}
export interface EntityDef {
  key: string;
  permission: string;
  table: any;
  codeField: string;
  keywordFields: string[];
  /** 非 status 列名做状态筛选时使用（如商机的 stage）。 */
  statusField?: string;
  fields: FieldDef[];
}

const DECIMAL_RE = /^\d{1,14}(\.\d{1,6})?$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const INT_RE = /^-?\d+$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const e = (name: string, enumValues: string[], defaultValue?: string): FieldDef => ({
  name, type: 'enum', enumValues, ...(defaultValue ? { default: defaultValue } : {}),
});
const s = (name: string, required = false, max = 200): FieldDef => ({ name, type: 'string', required, max });
const dec = (name: string, defaultValue = '0'): FieldDef => ({ name, type: 'decimal', default: defaultValue });
const dt = (name: string): FieldDef => ({ name, type: 'date' });
const int = (name: string, defaultValue = 0): FieldDef => ({ name, type: 'int', default: defaultValue });
const uid = (name: string): FieldDef => ({ name, type: 'uuid' });

export const EXTENDED_ENTITIES: Record<string, EntityDef> = {
  contracts: {
    key: 'contracts', permission: 'contract', table: contract, codeField: 'contractCode',
    keywordFields: ['contractCode', 'title', 'partyName'],
    fields: [
      s('contractCode', true, 50), s('title', true, 200), e('partyType', ['CUSTOMER', 'SUPPLIER'], 'CUSTOMER'),
      s('partyName', false, 200), dec('amount'), dt('startDate'), dt('endDate'),
      e('status', ['DRAFT', 'ACTIVE', 'COMPLETED', 'TERMINATED'], 'DRAFT'), s('remark', false, 1000),
    ],
  },
  projects: {
    key: 'projects', permission: 'project', table: project, codeField: 'projectCode',
    keywordFields: ['projectCode', 'projectName', 'managerName'],
    fields: [
      s('projectCode', true, 50), s('projectName', true, 200), s('managerName', false, 100),
      dt('startDate'), dt('endDate'), dec('budgetAmount'), int('progress', 0),
      e('status', ['PLANNING', 'IN_PROGRESS', 'PAUSED', 'COMPLETED'], 'PLANNING'), s('remark', false, 1000),
    ],
  },
  budgets: {
    key: 'budgets', permission: 'budget', table: budget, codeField: 'budgetCode',
    keywordFields: ['budgetCode', 'budgetName'],
    fields: [
      s('budgetCode', true, 50), s('budgetName', true, 200),
      { name: 'fiscalYear', type: 'int', required: true }, dec('totalAmount'), dec('usedAmount'),
      e('status', ['DRAFT', 'ACTIVE', 'CLOSED'], 'DRAFT'), s('remark', false, 1000),
    ],
  },
  inspections: {
    key: 'inspections', permission: 'quality', table: qualityInspection, codeField: 'inspectionNo',
    keywordFields: ['inspectionNo', 'materialName', 'batchNo'],
    fields: [
      s('inspectionNo', true, 50), e('inspectionType', ['IQC', 'FQC', 'OQC'], 'IQC'),
      uid('materialId'), s('materialName', false, 200), uid('warehouseId'), s('batchNo', false, 100),
      dec('quantity'), dec('qualifiedQty'),
      e('result', ['PENDING', 'PASS', 'FAIL', 'CONCESSION'], 'PENDING'), s('inspectorName', false, 100),
      dt('inspectedDate'), s('remark', false, 1000),
    ],
  },
  assets: {
    key: 'assets', permission: 'asset', table: fixedAsset, codeField: 'assetCode',
    keywordFields: ['assetCode', 'assetName', 'department'],
    fields: [
      s('assetCode', true, 50), s('assetName', true, 200), s('category', false, 100), dec('originalValue'),
      int('usefulLifeMonths', 60), dec('residualValue'),
      e('depreciationMethod', ['STRAIGHT_LINE', 'DOUBLE_DECLINING', 'SUM_OF_YEARS_DIGITS'], 'STRAIGHT_LINE'),
      dt('purchaseDate'), s('department', false, 100), s('custodian', false, 100),
      e('status', ['IN_USE', 'IDLE', 'DISPOSED'], 'IN_USE'), s('remark', false, 1000),
    ],
  },
  employees: {
    key: 'employees', permission: 'hr', table: employee, codeField: 'employeeNo',
    keywordFields: ['employeeNo', 'employeeName', 'department'],
    fields: [
      s('employeeNo', true, 50), s('employeeName', true, 100), s('department', false, 100), s('position', false, 100),
      s('phone', false, 50), s('email', false, 200), dt('hireDate'),
      e('status', ['ACTIVE', 'LEFT'], 'ACTIVE'), s('remark', false, 1000),
    ],
  },
  boms: {
    key: 'boms', permission: 'manufacturing', table: bom, codeField: 'bomCode',
    keywordFields: ['bomCode', 'productName'],
    fields: [
      s('bomCode', true, 50), s('productName', true, 200), { name: 'version', type: 'string', max: 20, default: 'V1' },
      e('status', ['DRAFT', 'ACTIVE', 'DISABLED'], 'ACTIVE'), s('remark', false, 1000),
    ],
  },
  'production-orders': {
    key: 'production-orders', permission: 'manufacturing', table: productionOrder, codeField: 'productionNo',
    keywordFields: ['productionNo', 'productName', 'bomCode'],
    fields: [
      s('productionNo', true, 50), s('productName', true, 200), s('bomCode', false, 50),
      uid('materialId'), uid('warehouseId'), dec('quantity'),
      e('status', ['PLANNED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED'], 'PLANNED'),
      dt('plannedStartDate'), dt('plannedEndDate'), s('remark', false, 1000),
    ],
  },
  stores: {
    key: 'stores', permission: 'retail', table: retailStore, codeField: 'storeCode',
    keywordFields: ['storeCode', 'storeName', 'address'],
    fields: [
      s('storeCode', true, 50), s('storeName', true, 200), s('address', false, 500), s('managerName', false, 100),
      s('phone', false, 50), e('status', ['ACTIVE', 'DISABLED'], 'ACTIVE'), s('remark', false, 1000),
    ],
  },
  'ecommerce-orders': {
    key: 'ecommerce-orders', permission: 'ecommerce', table: ecOrder, codeField: 'orderNo',
    keywordFields: ['orderNo', 'platformOrderNo', 'customerName'],
    fields: [
      s('orderNo', true, 50), e('channel', ['TAOBAO', 'JD', 'DOUYIN', 'OTHER'], 'OTHER'),
      s('platformOrderNo', false, 100), s('customerName', false, 200), dec('amount'), dt('orderDate'),
      e('status', ['PENDING', 'SHIPPED', 'COMPLETED', 'REFUNDED'], 'PENDING'), s('remark', false, 1000),
    ],
  },
  'crm-leads': {
    key: 'crm-leads', permission: 'crm', table: crmLead, codeField: 'leadCode',
    keywordFields: ['leadCode', 'leadName', 'companyName', 'contactName'],
    fields: [
      s('leadCode', true, 50), s('leadName', true, 200), s('companyName', false, 200),
      s('contactName', false, 100), s('phone', false, 50), s('email', false, 200),
      e('source', ['WALK_IN', 'REFERRAL', 'ONLINE', 'EXHIBITION', 'OTHER'], 'OTHER'),
      e('status', ['NEW', 'CONTACTED', 'QUALIFIED', 'CONVERTED', 'CLOSED'], 'NEW'),
      s('remark', false, 1000),
    ],
  },
  'crm-opportunities': {
    key: 'crm-opportunities', permission: 'crm', table: crmOpportunity, codeField: 'opportunityCode',
    keywordFields: ['opportunityCode', 'opportunityName', 'customerName'],
    statusField: 'stage',
    fields: [
      s('opportunityCode', true, 50), s('opportunityName', true, 200), s('customerName', false, 200),
      dec('amount'),
      e('stage', ['INITIAL', 'QUALIFICATION', 'PROPOSAL', 'NEGOTIATION', 'WON', 'LOST'], 'INITIAL'),
      dt('expectedCloseDate'), s('ownerName', false, 100), s('remark', false, 1000),
    ],
  },
  'crm-activities': {
    key: 'crm-activities', permission: 'crm', table: crmActivity, codeField: 'activityCode',
    keywordFields: ['activityCode', 'subject', 'customerName'],
    fields: [
      s('activityCode', true, 50),
      e('activityType', ['CALL', 'VISIT', 'EMAIL', 'MEETING', 'OTHER'], 'CALL'),
      s('subject', true, 200), s('customerName', false, 200), s('ownerName', false, 100),
      dt('activityDate'),
      e('status', ['PLANNED', 'DONE', 'CANCELLED'], 'PLANNED'),
      s('remark', false, 1000),
    ],
  },
  'attendance-records': {
    key: 'attendance-records', permission: 'hr', table: attendanceRecord, codeField: 'employeeNo',
    keywordFields: ['employeeNo', 'employeeName'],
    fields: [
      s('employeeNo', true, 50), s('employeeName', false, 100), { name: 'workDate', type: 'date', required: true },
      e('status', ['PRESENT', 'ABSENT', 'LEAVE', 'LATE'], 'PRESENT'),
      dec('workHours', '8'), dec('overtimeHours'), s('remark', false, 1000),
    ],
  },
  'payroll-records': {
    key: 'payroll-records', permission: 'hr', table: payrollRecord, codeField: 'employeeNo',
    keywordFields: ['employeeNo', 'employeeName', 'period'],
    fields: [
      s('employeeNo', true, 50), s('employeeName', false, 100), s('period', true, 7),
      dec('baseSalary'), dec('allowance'), dec('overtimePay'), dec('deduction'), dec('socialInsurance'), dec('tax'), dec('netPay'),
      e('status', ['DRAFT', 'PAID'], 'DRAFT'), dt('paidDate'), s('remark', false, 1000),
    ],
  },
  'performance-reviews': {
    key: 'performance-reviews', permission: 'hr', table: performanceReview, codeField: 'employeeNo',
    keywordFields: ['employeeNo', 'employeeName', 'period'],
    fields: [
      s('employeeNo', true, 50), s('employeeName', false, 100), s('period', true, 7),
      int('score'), s('grade', false, 20), s('reviewerName', false, 100), dt('reviewDate'), s('remark', false, 1000),
    ],
  },
  'recruitment-requests': {
    key: 'recruitment-requests', permission: 'hr', table: recruitmentRequest, codeField: 'requestNo',
    keywordFields: ['requestNo', 'position', 'department'],
    fields: [
      s('requestNo', true, 50), s('position', true, 200), s('department', false, 100), int('headcount', 1),
      e('status', ['OPEN', 'CLOSED'], 'OPEN'), s('remark', false, 1000),
    ],
  },
  'recruitment-candidates': {
    key: 'recruitment-candidates', permission: 'hr', table: recruitmentCandidate, codeField: 'candidateName',
    keywordFields: ['candidateName', 'position', 'phone'],
    fields: [
      s('candidateName', true, 100), s('position', false, 200), s('phone', false, 50),
      e('stage', ['APPLIED', 'INTERVIEW', 'OFFERED', 'HIRED', 'REJECTED'], 'APPLIED'),
      dt('interviewDate'), s('remark', false, 1000),
    ],
  },
  'retail-members': {
    key: 'retail-members', permission: 'retail', table: retailMember, codeField: 'memberNo',
    keywordFields: ['memberNo', 'memberName', 'phone'],
    fields: [
      s('memberNo', true, 50), s('memberName', true, 100), s('phone', false, 50),
      e('level', ['NORMAL', 'SILVER', 'GOLD'], 'NORMAL'), int('points'), dec('totalSpent'), dt('joinDate'),
      e('status', ['ACTIVE', 'DISABLED'], 'ACTIVE'), s('remark', false, 1000),
    ],
  },
  'pos-orders': {
    key: 'pos-orders', permission: 'retail', table: posOrder, codeField: 'orderNo',
    keywordFields: ['orderNo', 'storeName', 'memberName'],
    fields: [
      s('orderNo', true, 50), s('storeName', false, 200), s('memberName', false, 100), dec('amount'),
      e('paymentMethod', ['CASH', 'WECHAT', 'ALIPAY', 'CARD'], 'CASH'), dt('orderDate'),
      e('status', ['COMPLETED', 'REFUNDED'], 'COMPLETED'), s('remark', false, 1000),
    ],
  },
  'retail-daily-closings': {
    key: 'retail-daily-closings', permission: 'retail', table: retailDailyClosing, codeField: 'storeName',
    keywordFields: ['storeName'],
    fields: [
      s('storeName', true, 200), { name: 'closeDate', type: 'date', required: true },
      dec('totalSales'), dec('totalRefund'), dec('cashTotal'),
      e('status', ['OPEN', 'CLOSED'], 'OPEN'), s('remark', false, 1000),
    ],
  },
  'project-tasks': {
    key: 'project-tasks', permission: 'project', table: projectTask, codeField: 'taskName',
    keywordFields: ['taskName', 'assignee'],
    fields: [
      uid('projectId'), s('taskName', true, 200), s('assignee', false, 100), dt('startDate'), dt('dueDate'),
      e('status', ['TODO', 'IN_PROGRESS', 'DONE'], 'TODO'), int('progress'), s('remark', false, 1000),
    ],
  },
  'project-costs': {
    key: 'project-costs', permission: 'project', table: projectCost, codeField: 'description',
    keywordFields: ['description', 'category'],
    fields: [
      uid('projectId'), e('category', ['LABOR', 'MATERIAL', 'EXPENSE', 'OTHER'], 'OTHER'),
      dec('amount'), dt('costDate'), s('description', false, 500),
    ],
  },
  'saas-plans': {
    key: 'saas-plans', permission: 'saas', table: saasPlan, codeField: 'planCode',
    keywordFields: ['planCode', 'planName'],
    fields: [
      s('planCode', true, 50), s('planName', true, 100), dec('monthlyPrice'), int('userLimit'),
      e('status', ['ACTIVE', 'ARCHIVED'], 'ACTIVE'), s('remark', false, 1000),
    ],
  },
  'saas-bills': {
    key: 'saas-bills', permission: 'saas', table: saasBill, codeField: 'billNo',
    keywordFields: ['billNo', 'customerName', 'period'],
    fields: [
      s('billNo', true, 50), s('customerName', false, 200), s('period', true, 7), dec('amount'),
      e('status', ['UNPAID', 'PAID'], 'UNPAID'), dt('dueDate'), s('remark', false, 1000),
    ],
  },
  'industry-plugins': {
    key: 'industry-plugins', permission: 'plugin', table: industryPlugin, codeField: 'pluginCode',
    keywordFields: ['pluginCode', 'pluginName', 'category'],
    fields: [
      s('pluginCode', true, 50), s('pluginName', true, 100), s('category', false, 50), s('version', false, 20),
      e('status', ['AVAILABLE', 'ENABLED', 'DISABLED'], 'AVAILABLE'), s('description', false, 500),
    ],
  },
};

export function extendedPermission(entity: string, action: 'view' | 'manage'): string {
  const def = EXTENDED_ENTITIES[entity];
  if (!def) throw new NotFoundException({ code: 'SYSTEM_NOT_FOUND', message: t('err.unknown-business-entity') });
  return `${def.permission}:${action}`;
}

/** 扩展实体 slug → 自定义字段对象类型。 */
export const EXTENDED_OBJECT_TYPE: Record<string, string> = {
  contracts: 'contract',
  projects: 'project',
  budgets: 'budget',
  inspections: 'inspection',
  assets: 'asset',
  employees: 'employee',
  boms: 'bom',
  'production-orders': 'production-order',
  stores: 'store',
  'ecommerce-orders': 'ecommerce-order',
  'crm-leads': 'crm-lead',
  'crm-opportunities': 'crm-opportunity',
  'crm-activities': 'crm-activity',
};

@Injectable()
export class ExtendedService {
  constructor(
    @Inject(DATABASE) private readonly database: Database,
    private readonly audit: AuditService,
    private readonly inventory: InventoryService,
  ) {}

  async assetDepreciation(tenantId: string, asOf?: string, legalEntityId?: string | null) {
    const period = asOf ?? new Date().toISOString().slice(0, 7);
    const [year, month] = period.split('-').map(Number);
    return withTenant(this.database, tenantId, async (tx) => {
      const assets = await tx.select().from(fixedAsset)
        .where(and(eq(fixedAsset.tenantId, tenantId), legalEntityCond(fixedAsset.legalEntityId, legalEntityId)))
        .orderBy(fixedAsset.assetCode);
      const items = assets.map((asset) => {
        const original = new Decimal(asset.originalValue);
        const life = asset.usefulLifeMonths;
        const monthsUsed = monthsUsedAt(asset, year, month);
        const base = depreciableBase(asset);
        const accumulated = accumulatedDepreciation(asset, year, month);
        // 本期应计提 = 截至本月末累计 − 截至上月末累计（month 传 0 即上年 12 月）
        const monthly = accumulated.minus(accumulatedDepreciation(asset, year, month - 1));
        const impairment = new Decimal(asset.impairmentAmount ?? 0);
        const net = original.minus(accumulated).minus(impairment);
        return {
          id: asset.id, assetCode: asset.assetCode, assetName: asset.assetName, category: asset.category,
          status: asset.status, originalValue: original.toFixed(6), purchaseDate: asset.purchaseDate,
          usefulLifeMonths: life, monthsUsed, department: asset.department,
          residualValue: new Decimal(asset.residualValue ?? 0).toFixed(6),
          depreciationMethod: asset.depreciationMethod ?? 'STRAIGHT_LINE',
          depreciableBase: base.toFixed(6),
          monthlyDepreciation: monthly.toFixed(6),
          accumulatedDepreciation: accumulated.toFixed(6),
          impairmentAmount: impairment.toFixed(6),
          impairmentDate: asset.impairmentDate,
          netValue: net.toFixed(6),
          disposalDate: asset.disposalDate,
          disposalAmount: new Decimal(asset.disposalAmount ?? 0).toFixed(6),
        };
      });
      const sum = (pick: (item: (typeof items)[number]) => string) =>
        items.reduce((total, item) => total.plus(pick(item)), new Decimal(0)).toFixed(6);
      const postings = await tx.select().from(assetDepreciationPosting)
        .where(and(eq(assetDepreciationPosting.tenantId, tenantId), legalEntityCond(assetDepreciationPosting.legalEntityId, legalEntityId)));
      return {
        asOf: period,
        items,
        totalOriginalValue: sum((item) => item.originalValue),
        totalAccumulatedDepreciation: sum((item) => item.accumulatedDepreciation),
        totalNetValue: sum((item) => item.netValue),
        posted: postings.some((row) => row.period === period),
      };
    });
  }

  /**
   * 折旧入账：按「本期累计折旧 − 上期累计折旧」计提，避免重复入账；
   * 期间唯一约束保证同一期间只生成一张折旧凭证。
   */
  async postAssetDepreciation(
    tenantId: string,
    actorId: string,
    legalEntityId: string | null,
    period: string,
    meta: ExtendedRequestMeta,
  ) {
    const bookId = legalEntityId ?? null;
    const [year, month] = period.split('-').map(Number);
    const prevYear = month === 1 ? year - 1 : year;
    const prevMonth = month === 1 ? 12 : month - 1;
    return withTenant(this.database, tenantId, async (tx) => {
      const [existing] = await tx.select().from(assetDepreciationPosting)
        .where(and(
          eq(assetDepreciationPosting.tenantId, tenantId),
          legalEntityCond(assetDepreciationPosting.legalEntityId, bookId),
          eq(assetDepreciationPosting.period, period),
        ));
      if (existing) throw new ConflictException({
        code: 'CONFLICT_DUPLICATE',
        message: `期间 ${period} 已生成折旧凭证，不能重复入账`,
      });
      const assets = await tx.select().from(fixedAsset)
        .where(and(
          eq(fixedAsset.tenantId, tenantId),
          legalEntityCond(fixedAsset.legalEntityId, bookId),
          eq(fixedAsset.status, 'IN_USE'),
        ))
        .orderBy(fixedAsset.assetCode);
      let total = new Decimal(0);
      let assetCount = 0;
      // 部门分摊：借方按使用部门拆行，贷方累计折旧保持一行，合计仍等于本期计提总额。
      const byDepartment = new Map<string, { amount: Decimal; count: number }>();
      for (const asset of assets) {
        const incremental = accumulatedDepreciation(asset, year, month)
          .minus(accumulatedDepreciation(asset, prevYear, prevMonth));
        if (incremental.lte(0)) continue;
        total = total.plus(incremental);
        assetCount += 1;
        const department = (asset.department ?? '').trim() || UNALLOCATED_DEPARTMENT;
        const bucket = byDepartment.get(department) ?? { amount: new Decimal(0), count: 0 };
        byDepartment.set(department, { amount: bucket.amount.plus(incremental), count: bucket.count + 1 });
      }
      if (assetCount === 0 || total.lte(0)) throw new BadRequestException({
        code: 'VALIDATION_FAILED',
        message: `期间 ${period} 没有应计提的固定资产折旧`,
      });
      const departments = [...byDepartment.entries()]
        .sort(([a], [b]) => a.localeCompare(b, 'zh-Hans-CN'))
        .map(([department, bucket]) => ({
          department, assetCount: bucket.count, amount: bucket.amount.toFixed(6),
        }));
      const entryId = await postAutoJournal(tx, tenantId, bookId, {
        voucherDate: periodEndDate(period),
        description: `${period} 固定资产折旧计提`,
        sourceType: 'ASSET_DEPRECIATION',
        sourceNo: period,
        createdBy: actorId,
        lines: [
          ...departments.map((d) => ({
            accountCode: DEPRECIATION_EXPENSE_CODE,
            summary: `计提折旧—${d.department}（${d.assetCount} 项）`,
            debit: d.amount,
          })),
          { accountCode: ACCUMULATED_DEPRECIATION_CODE, summary: `计提 ${assetCount} 项固定资产折旧`, credit: total.toFixed(6) },
        ],
      });
      await tx.insert(assetDepreciationPosting).values({
        tenantId, legalEntityId: bookId, period, entryId, totalAmount: total.toFixed(6), assetCount, createdBy: actorId,
      });
      const [entry] = await tx.select({ voucherNo: journalEntry.voucherNo }).from(journalEntry)
        .where(and(eq(journalEntry.tenantId, tenantId), eq(journalEntry.id, entryId)));
      await this.audit.record(tx, {
        tenantId,
        userId: actorId,
        action: 'asset.depreciation.post',
        resourceType: 'fixed_asset',
        resourceId: entryId,
        payload: { period, voucherNo: entry?.voucherNo ?? null, totalAmount: total.toFixed(6), assetCount, departments },
        ...meta,
      });
      return {
        period,
        entryId,
        voucherNo: entry?.voucherNo ?? '',
        totalAmount: total.toFixed(6),
        assetCount,
        departments,
      };
    });
  }

  /** 读取一批工资单对应的有效计提 / 发放凭证（已冲销凭证视为未发生）。 */
  private async payrollEntryMap(tx: Database, tenantId: string, ids: string[]) {
    const map = new Map<string, { accrual?: PayrollVoucherRef; payment?: PayrollVoucherRef }>();
    if (!ids.length) return map;
    const rows = await tx
      .select({ id: journalEntry.id, sourceType: journalEntry.sourceType, sourceId: journalEntry.sourceId, voucherNo: journalEntry.voucherNo })
      .from(journalEntry)
      .where(and(
        eq(journalEntry.tenantId, tenantId),
        inArray(journalEntry.sourceType, [PAYROLL_ACCRUAL_SOURCE, PAYROLL_PAYMENT_SOURCE]),
        inArray(journalEntry.sourceId, ids),
        isNull(journalEntry.reversalOfId),
        isNull(journalEntry.reversedAt),
      ));
    for (const row of rows) {
      if (!row.sourceId) continue;
      const ref = { id: row.id, voucherNo: row.voucherNo };
      const entry = map.get(row.sourceId) ?? {};
      if (row.sourceType === PAYROLL_ACCRUAL_SOURCE) entry.accrual = ref;
      else if (row.sourceType === PAYROLL_PAYMENT_SOURCE) entry.payment = ref;
      map.set(row.sourceId, entry);
    }
    return map;
  }

  private assertPayrollAmounts(amounts: ReturnType<typeof payrollAmounts>) {
    if (amounts.grossPay.lte(0)) {
      throw new BadRequestException({ code: 'VALIDATION_FAILED', message: t('err.payroll.grossMustBePositive') });
    }
    if (amounts.expectedNetPay.lt(0)) {
      throw new BadRequestException({ code: 'VALIDATION_FAILED', message: t('err.payroll.netPayNegative') });
    }
    if (!amounts.expectedNetPay.eq(amounts.netPay)) {
      throw new BadRequestException({
        code: 'VALIDATION_FAILED',
        message: t('err.payroll.netPayMismatch', { expected: amounts.expectedNetPay.toFixed(6), actual: amounts.netPay.toFixed(6) }),
      });
    }
  }

  /** 工资计提：借 6602 管理费用（应发工资）/ 贷 2211 应付职工薪酬，同一工资单只能有效计提一次。 */
  async accruePayroll(
    tenantId: string,
    actorId: string,
    id: string,
    input: { voucherDate?: string },
    meta: ExtendedRequestMeta,
    legalEntityId?: string | null,
  ) {
    return withTenant(this.database, tenantId, async (tx) => {
      const [record] = await tx.select().from(payrollRecord)
        .where(and(eq(payrollRecord.tenantId, tenantId), legalEntityCond(payrollRecord.legalEntityId, legalEntityId), eq(payrollRecord.id, id)))
        .for('update');
      if (!record) throw new NotFoundException({ code: 'SYSTEM_NOT_FOUND', message: t('err.the-record-does-not-exist') });
      if (record.status === 'PAID') {
        throw new ConflictException({ code: 'CONFLICT_DUPLICATE', message: t('err.payroll.alreadyPaid') });
      }
      const entries = await this.payrollEntryMap(tx, tenantId, [id]);
      const existing = entries.get(id)?.accrual;
      if (existing) {
        throw new ConflictException({ code: 'CONFLICT_DUPLICATE', message: t('err.payroll.alreadyAccrued', { voucherNo: existing.voucherNo }) });
      }
      const amounts = payrollAmounts(record);
      this.assertPayrollAmounts(amounts);
      const voucherDate = input.voucherDate || periodEndDate(record.period);
      const gross = amounts.grossPay.toFixed(6);
      const net = amounts.netPay.toFixed(6);
      const label = `${record.period} ${record.employeeName || record.employeeNo}`;
      const entryId = await postAutoJournal(tx, tenantId, record.legalEntityId ?? null, {
        voucherDate,
        description: `计提工资 ${label}`,
        sourceType: PAYROLL_ACCRUAL_SOURCE,
        sourceId: record.id,
        sourceNo: record.employeeNo,
        createdBy: actorId,
        lines: [
          { accountCode: PAYROLL_EXPENSE_CODE, summary: `计提工资 ${label}`, debit: gross },
          { accountCode: PAYROLL_PAYABLE_CODE, summary: `应付职工薪酬 ${label}`, credit: gross },
        ],
      });
      const [entry] = await tx.select({ voucherNo: journalEntry.voucherNo }).from(journalEntry)
        .where(and(eq(journalEntry.tenantId, tenantId), eq(journalEntry.id, entryId)));
      await this.audit.record(tx, {
        tenantId,
        userId: actorId,
        action: 'payroll.accrue',
        resourceType: 'payroll_record',
        resourceId: id,
        payload: {
          employeeNo: record.employeeNo, period: record.period, grossPay: gross, netPay: net,
          voucherDate, voucherNo: entry?.voucherNo ?? null,
        },
        ...meta,
      });
      return { record, entryId, voucherNo: entry?.voucherNo ?? '', grossPay: gross, netPay: net };
    });
  }

  /** 工资发放：借 2211 应付职工薪酬（应发）/ 贷 1002 银行存款（实发）、2241 其他应付款（社保）、2221 应交税费（个税）。 */
  async payPayroll(
    tenantId: string,
    actorId: string,
    id: string,
    input: { paidDate?: string; voucherDate?: string },
    meta: ExtendedRequestMeta,
    legalEntityId?: string | null,
  ) {
    return withTenant(this.database, tenantId, async (tx) => {
      const [record] = await tx.select().from(payrollRecord)
        .where(and(eq(payrollRecord.tenantId, tenantId), legalEntityCond(payrollRecord.legalEntityId, legalEntityId), eq(payrollRecord.id, id)))
        .for('update');
      if (!record) throw new NotFoundException({ code: 'SYSTEM_NOT_FOUND', message: t('err.the-record-does-not-exist') });
      if (record.status === 'PAID') {
        throw new ConflictException({ code: 'CONFLICT_DUPLICATE', message: t('err.payroll.alreadyPaid') });
      }
      const entries = await this.payrollEntryMap(tx, tenantId, [id]);
      if (!entries.get(id)?.accrual) {
        throw new BadRequestException({ code: 'VALIDATION_FAILED', message: t('err.payroll.notAccrued') });
      }
      const amounts = payrollAmounts(record);
      this.assertPayrollAmounts(amounts);
      const paidDate = input.paidDate || new Date().toISOString().slice(0, 10);
      const voucherDate = input.voucherDate || paidDate;
      const gross = amounts.grossPay.toFixed(6);
      const net = amounts.netPay.toFixed(6);
      const social = amounts.socialInsurance;
      const tax = amounts.tax;
      const label = `${record.period} ${record.employeeName || record.employeeNo}`;
      const lines: AutoJournalLine[] = [
        { accountCode: PAYROLL_PAYABLE_CODE, summary: `发放工资 ${label}`, debit: gross },
        { accountCode: CASH_CODE, summary: `发放工资 ${label}`, credit: net },
      ];
      if (social.gt(0)) lines.push({ accountCode: OTHER_PAYABLE_CODE, summary: `代扣社保 ${label}`, credit: social.toFixed(6) });
      if (tax.gt(0)) lines.push({ accountCode: TAX_PAYABLE_CODE, summary: `代扣个人所得税 ${label}`, credit: tax.toFixed(6) });
      const entryId = await postAutoJournal(tx, tenantId, record.legalEntityId ?? null, {
        voucherDate,
        description: `发放工资 ${label}`,
        sourceType: PAYROLL_PAYMENT_SOURCE,
        sourceId: record.id,
        sourceNo: record.employeeNo,
        createdBy: actorId,
        lines,
      });
      const [updated] = await tx.update(payrollRecord)
        .set({ status: 'PAID', paidDate, updatedAt: new Date() })
        .where(and(eq(payrollRecord.tenantId, tenantId), eq(payrollRecord.id, id)))
        .returning();
      const [entry] = await tx.select({ voucherNo: journalEntry.voucherNo }).from(journalEntry)
        .where(and(eq(journalEntry.tenantId, tenantId), eq(journalEntry.id, entryId)));
      await this.audit.record(tx, {
        tenantId,
        userId: actorId,
        action: 'payroll.pay',
        resourceType: 'payroll_record',
        resourceId: id,
        payload: {
          employeeNo: record.employeeNo, period: record.period, grossPay: gross, netPay: net,
          socialInsurance: social.toFixed(6), tax: tax.toFixed(6),
          paidDate, voucherDate, voucherNo: entry?.voucherNo ?? null,
        },
        ...meta,
      });
      return { record: updated, entryId, voucherNo: entry?.voucherNo ?? '', grossPay: gross, netPay: net };
    });
  }

  /** 工资期间汇总：按当前账套与可选 YYYY-MM 期间统计人数、计提/发放数量与各项金额合计。 */
  async payrollSummary(tenantId: string, period?: string, legalEntityId?: string | null) {
    return withTenant(this.database, tenantId, async (tx) => {
      const conds: any[] = [eq(payrollRecord.tenantId, tenantId), legalEntityCond(payrollRecord.legalEntityId, legalEntityId)];
      if (period) conds.push(eq(payrollRecord.period, period));
      const rows = await tx.select().from(payrollRecord).where(and(...conds));
      const entries = await this.payrollEntryMap(tx, tenantId, rows.map((row) => row.id));
      let grossTotal = new Decimal(0);
      let deductionTotal = new Decimal(0);
      let socialInsuranceTotal = new Decimal(0);
      let taxTotal = new Decimal(0);
      let netTotal = new Decimal(0);
      let paidNetTotal = new Decimal(0);
      let accruedCount = 0;
      let paidCount = 0;
      for (const row of rows) {
        const amounts = payrollAmounts(row);
        grossTotal = grossTotal.plus(amounts.grossPay);
        deductionTotal = deductionTotal.plus(amounts.deduction);
        socialInsuranceTotal = socialInsuranceTotal.plus(amounts.socialInsurance);
        taxTotal = taxTotal.plus(amounts.tax);
        netTotal = netTotal.plus(amounts.netPay);
        if (row.status === 'PAID') {
          paidCount += 1;
          paidNetTotal = paidNetTotal.plus(amounts.netPay);
        }
        if (entries.get(row.id)?.accrual) accruedCount += 1;
      }
      return {
        period: period ?? null,
        count: rows.length,
        accruedCount,
        paidCount,
        grossTotal: grossTotal.toFixed(6),
        deductionTotal: deductionTotal.toFixed(6),
        socialInsuranceTotal: socialInsuranceTotal.toFixed(6),
        taxTotal: taxTotal.toFixed(6),
        netTotal: netTotal.toFixed(6),
        paidNetTotal: paidNetTotal.toFixed(6),
      };
    });
  }

  /**
   * 资产处置：把原值与累计折旧转入「固定资产清理」，处置收入冲减清理余额，
   * 差额计入营业外收入/支出；资产标记 DISPOSED 并停止后续计提。
   */
  async disposeAsset(
    tenantId: string,
    actorId: string,
    legalEntityId: string | null,
    assetId: string,
    input: { disposalDate: string; disposalAmount: string; reason: string },
    meta: ExtendedRequestMeta,
  ) {
    return withTenant(this.database, tenantId, async (tx) => {
      const [asset] = await tx.select().from(fixedAsset)
        .where(and(
          eq(fixedAsset.tenantId, tenantId),
          legalEntityCond(fixedAsset.legalEntityId, legalEntityId),
          eq(fixedAsset.id, assetId),
        ))
        .for('update');
      if (!asset) throw new NotFoundException({ code: 'SYSTEM_NOT_FOUND', message: t('err.asset.notFound') });
      if (asset.status === 'DISPOSED') throw new ConflictException({
        code: 'CONFLICT_DUPLICATE',
        message: t('err.asset.alreadyDisposed', { code: asset.assetCode }),
      });
      if (!asset.purchaseDate) {
        throw new BadRequestException({ code: 'VALIDATION_FAILED', message: t('err.asset.purchaseDateRequired') });
      }
      if (input.disposalDate < asset.purchaseDate) {
        throw new BadRequestException({ code: 'VALIDATION_FAILED', message: t('err.asset.disposalBeforePurchase') });
      }
      const [year, month] = input.disposalDate.split('-').map(Number);
      const period = input.disposalDate.slice(0, 7);
      const prevYear = month === 1 ? year - 1 : year;
      const prevMonth = month === 1 ? 12 : month - 1;
      const disposedAsset = { ...asset, disposalDate: input.disposalDate };
      const accumulated = accumulatedDepreciation(disposedAsset, year, month);
      const prevAccumulated = accumulatedDepreciation(disposedAsset, prevYear, prevMonth);
      // 处置月之后已入账的折旧会让总账累计折旧高于处置口径，先要求改期处置或冲回。
      const laterPostings = await tx.select({ period: assetDepreciationPosting.period }).from(assetDepreciationPosting)
        .where(and(
          eq(assetDepreciationPosting.tenantId, tenantId),
          legalEntityCond(assetDepreciationPosting.legalEntityId, asset.legalEntityId ?? null),
          sql`${assetDepreciationPosting.period} > ${period}`,
        ));
      if (laterPostings.length) {
        throw new BadRequestException({
          code: 'VALIDATION_FAILED',
          message: t('err.asset.depreciationPostedAfterDisposal', { period: laterPostings[0].period }),
        });
      }
      // 处置月仍有折旧时必须先入账，否则该月费用漏记，处置凭证也会让累计折旧与总账不一致。
      if (accumulated.gt(prevAccumulated)) {
        const [current] = await tx.select({ period: assetDepreciationPosting.period }).from(assetDepreciationPosting)
          .where(and(
            eq(assetDepreciationPosting.tenantId, tenantId),
            legalEntityCond(assetDepreciationPosting.legalEntityId, asset.legalEntityId ?? null),
            eq(assetDepreciationPosting.period, period),
          ));
        if (!current) {
          throw new BadRequestException({
            code: 'VALIDATION_FAILED',
            message: t('err.asset.depreciationNotPosted', { period }),
          });
        }
      }
      const original = new Decimal(asset.originalValue);
      const netBook = original.minus(accumulated);
      const proceeds = new Decimal(input.disposalAmount);
      if (original.lte(0)) {
        throw new BadRequestException({ code: 'VALIDATION_FAILED', message: t('err.asset.originalValueZero') });
      }
      const gain = proceeds.minus(netBook);
      const lines: AutoJournalLine[] = [];
      const summary = `${asset.assetCode} ${asset.assetName} 处置`;
      if (accumulated.gt(0)) {
        lines.push({ accountCode: ACCUMULATED_DEPRECIATION_CODE, summary, debit: accumulated.toFixed(6) });
      }
      lines.push({ accountCode: FIXED_ASSET_CODE, summary, credit: original.toFixed(6) });
      if (netBook.gt(0)) {
        lines.push({ accountCode: ASSET_CLEARING_CODE, summary, debit: netBook.toFixed(6) });
        lines.push({ accountCode: ASSET_CLEARING_CODE, summary, credit: netBook.toFixed(6) });
      }
      if (proceeds.gt(0)) {
        lines.push({ accountCode: CASH_CODE, summary, debit: proceeds.toFixed(6) });
      }
      if (gain.gt(0)) {
        lines.push({ accountCode: NON_OPERATING_INCOME_CODE, summary, credit: gain.toFixed(6) });
      } else if (gain.lt(0)) {
        lines.push({ accountCode: NON_OPERATING_EXPENSE_CODE, summary, debit: gain.abs().toFixed(6) });
      }
      const entryId = await postAutoJournal(tx, tenantId, asset.legalEntityId ?? null, {
        voucherDate: input.disposalDate,
        description: `${summary}：${input.reason}`,
        sourceType: ASSET_DISPOSAL_SOURCE,
        sourceId: asset.id,
        sourceNo: asset.assetCode,
        createdBy: actorId,
        lines,
      });
      const [updated] = await tx.update(fixedAsset)
        .set({
          status: 'DISPOSED',
          disposalDate: input.disposalDate,
          disposalAmount: proceeds.toFixed(6),
          disposalReason: input.reason,
          disposalEntryId: entryId,
          updatedAt: new Date(),
        })
        .where(and(eq(fixedAsset.tenantId, tenantId), eq(fixedAsset.id, assetId)))
        .returning();
      const [entry] = await tx.select({ voucherNo: journalEntry.voucherNo }).from(journalEntry)
        .where(and(eq(journalEntry.tenantId, tenantId), eq(journalEntry.id, entryId)));
      await this.audit.record(tx, {
        tenantId,
        userId: actorId,
        action: 'asset.dispose',
        resourceType: 'fixed_asset',
        resourceId: assetId,
        payload: {
          assetCode: asset.assetCode,
          disposalDate: input.disposalDate,
          disposalAmount: proceeds.toFixed(6),
          reason: input.reason,
          voucherNo: entry?.voucherNo ?? null,
          originalValue: original.toFixed(6),
          accumulatedDepreciation: accumulated.toFixed(6),
          netBookValue: netBook.toFixed(6),
          gainOrLoss: gain.toFixed(6),
        },
        ...meta,
      });
      return {
        asset: updated,
        entryId,
        voucherNo: entry?.voucherNo ?? '',
        originalValue: original.toFixed(6),
        accumulatedDepreciation: accumulated.toFixed(6),
        netBookValue: netBook.toFixed(6),
        disposalAmount: proceeds.toFixed(6),
        gainOrLoss: gain.toFixed(6),
      };
    });
  }

  /** 资产减值：借 6701 资产减值损失 / 贷 1604 固定资产减值准备，减值后折旧基数相应减少。 */
  async impairAsset(
    tenantId: string,
    actorId: string,
    legalEntityId: string | null,
    assetId: string,
    input: AssetImpairmentInput,
    meta: ExtendedRequestMeta,
  ) {
    return withTenant(this.database, tenantId, async (tx) => {
      const [asset] = await tx.select().from(fixedAsset)
        .where(and(eq(fixedAsset.tenantId, tenantId), legalEntityCond(fixedAsset.legalEntityId, legalEntityId), eq(fixedAsset.id, assetId)))
        .for('update');
      if (!asset) throw new NotFoundException({ code: 'SYSTEM_NOT_FOUND', message: t('err.asset.notFound') });
      if (asset.status === 'DISPOSED') {
        throw new ConflictException({ code: 'CONFLICT_DUPLICATE', message: t('err.asset.alreadyDisposed', { code: asset.assetCode }) });
      }
      if (!asset.purchaseDate) {
        throw new BadRequestException({ code: 'VALIDATION_FAILED', message: t('err.asset.purchaseDateRequired') });
      }
      if (input.impairmentDate < asset.purchaseDate) {
        throw new BadRequestException({ code: 'VALIDATION_FAILED', message: t('err.asset.impairmentBeforePurchase') });
      }
      const [year, month] = input.impairmentDate.split('-').map(Number);
      const accumulated = accumulatedDepreciation(asset, year, month);
      const original = new Decimal(asset.originalValue);
      const previous = new Decimal(asset.impairmentAmount ?? '0');
      const carrying = original.minus(accumulated).minus(previous);
      const amount = new Decimal(input.amount);
      if (carrying.lte(0) || amount.gt(carrying)) {
        throw new BadRequestException({ code: 'VALIDATION_FAILED', message: t('err.asset.impairmentExceedsCarrying') });
      }
      const entryId = await postAutoJournal(tx, tenantId, asset.legalEntityId ?? null, {
        voucherDate: input.impairmentDate,
        description: `${asset.assetCode} ${asset.assetName} 计提资产减值`,
        sourceType: ASSET_IMPAIRMENT_SOURCE,
        sourceId: asset.id,
        sourceNo: asset.assetCode,
        createdBy: actorId,
        lines: [
          { accountCode: ASSET_IMPAIRMENT_LOSS_CODE, summary: `资产减值损失 ${asset.assetCode}`, debit: amount.toFixed(6) },
          { accountCode: ASSET_IMPAIRMENT_PROVISION_CODE, summary: `固定资产减值准备 ${asset.assetCode}`, credit: amount.toFixed(6) },
        ],
      });
      const totalImpairment = previous.plus(amount);
      const [updated] = await tx.update(fixedAsset).set({
        impairmentAmount: totalImpairment.toFixed(6),
        impairmentDate: input.impairmentDate,
        impairmentReason: input.reason,
        impairmentEntryId: entryId,
        updatedAt: new Date(),
      }).where(and(eq(fixedAsset.tenantId, tenantId), eq(fixedAsset.id, assetId))).returning();
      const [entry] = await tx.select({ voucherNo: journalEntry.voucherNo }).from(journalEntry)
        .where(and(eq(journalEntry.tenantId, tenantId), eq(journalEntry.id, entryId)));
      await this.audit.record(tx, {
        tenantId,
        userId: actorId,
        action: 'asset.impair',
        resourceType: 'fixed_asset',
        resourceId: assetId,
        payload: {
          assetCode: asset.assetCode,
          impairmentDate: input.impairmentDate,
          amount: amount.toFixed(6),
          reason: input.reason,
          voucherNo: entry?.voucherNo ?? null,
          totalImpairment: totalImpairment.toFixed(6),
        },
        ...meta,
      });
      return {
        asset: updated,
        entryId,
        voucherNo: entry?.voucherNo ?? '',
        impairmentAmount: totalImpairment.toFixed(6),
        netBookValue: carrying.minus(amount).toFixed(6),
      };
    });
  }

  /** 联产品 / 副产品：整单替换某工单的产出物与分摊成本。 */
  async replaceProductionOutputs(
    tenantId: string,
    actorId: string,
    id: string,
    input: ProductionOutputsInput,
    meta: ExtendedRequestMeta,
    legalEntityId?: string | null,
  ) {
    return withTenant(this.database, tenantId, async (tx) => {
      const [order] = await tx.select().from(productionOrder)
        .where(and(eq(productionOrder.tenantId, tenantId), legalEntityCond(productionOrder.legalEntityId, legalEntityId), eq(productionOrder.id, id)))
        .for('update');
      if (!order) throw new NotFoundException({ code: 'SYSTEM_NOT_FOUND', message: t('err.the-production-order-does-not-exist') });
      if (order.status === 'COMPLETED' || order.status === 'CANCELLED') {
        throw new BadRequestException({ code: 'VALIDATION_FAILED', message: t('err.production.outputsLocked') });
      }
      for (const row of input.outputs) {
        if (row.materialId) {
          const [mat] = await tx.select().from(material)
            .where(and(eq(material.tenantId, tenantId), eq(material.id, row.materialId)));
          if (!mat || mat.status !== 'ACTIVE') {
            throw new BadRequestException({ code: 'VALIDATION_FAILED', message: t('err.production.outputMaterialInvalid') });
          }
        }
      }
      await tx.delete(productionOutput)
        .where(and(eq(productionOutput.tenantId, tenantId), eq(productionOutput.productionOrderId, id)));
      if (input.outputs.length) {
        await tx.insert(productionOutput).values(input.outputs.map((row) => ({
          tenantId,
          legalEntityId: order.legalEntityId ?? null,
          productionOrderId: id,
          outputType: row.outputType,
          productName: row.productName,
          materialId: row.materialId || null,
          quantity: new Decimal(row.quantity).toFixed(6),
          allocatedCost: new Decimal(row.allocatedCost || '0').toFixed(6),
        })));
      }
      const rows = await tx.select().from(productionOutput)
        .where(and(eq(productionOutput.tenantId, tenantId), eq(productionOutput.productionOrderId, id)));
      await this.audit.record(tx, {
        tenantId,
        userId: actorId,
        action: 'extended.production-orders.outputs',
        resourceType: 'production-orders',
        resourceId: id,
        payload: { productionNo: order.productionNo, count: rows.length },
        ...meta,
      });
      return { productionOrderId: id, outputs: rows };
    });
  }

  async listProductionOutputs(tenantId: string, id: string, legalEntityId?: string | null) {
    return withTenant(this.database, tenantId, async (tx) => {
      const rows = await tx.select().from(productionOutput)
        .where(and(eq(productionOutput.tenantId, tenantId), eq(productionOutput.productionOrderId, id)))
        .orderBy(desc(productionOutput.createdAt));
      return { items: rows };
    });
  }

  /** 生产返工：返工成本计入工单 reworkCost，参与完工成本分摊。 */
  async recordProductionRework(
    tenantId: string,
    actorId: string,
    id: string,
    input: ProductionReworkInput,
    meta: ExtendedRequestMeta,
    legalEntityId?: string | null,
  ) {
    return withTenant(this.database, tenantId, async (tx) => {
      const [order] = await tx.select().from(productionOrder)
        .where(and(eq(productionOrder.tenantId, tenantId), legalEntityCond(productionOrder.legalEntityId, legalEntityId), eq(productionOrder.id, id)))
        .for('update');
      if (!order) throw new NotFoundException({ code: 'SYSTEM_NOT_FOUND', message: t('err.the-production-order-does-not-exist') });
      if (order.status !== 'IN_PROGRESS') {
        throw new BadRequestException({ code: 'VALIDATION_FAILED', message: t('err.production.reworkOnlyInProgress') });
      }
      const cost = new Decimal(input.cost || '0');
      const businessDate = input.businessDate || new Date().toISOString().slice(0, 10);
      let entryId: string | null = null;
      if (cost.gt(0)) {
        entryId = await postAutoJournal(tx, tenantId, order.legalEntityId ?? null, {
          voucherDate: businessDate,
          description: `生产返工 ${order.productionNo}`,
          sourceType: 'PRODUCTION_REWORK',
          sourceId: order.id,
          sourceNo: order.productionNo,
          createdBy: actorId,
          lines: [
            { accountCode: PRODUCTION_COST_CODE, summary: `生产返工 ${order.productionNo}`, debit: cost.toFixed(6) },
            { accountCode: OTHER_PAYABLE_CODE, summary: `生产返工 ${order.productionNo}`, credit: cost.toFixed(6) },
          ],
        });
      } else {
        await assertOpenPeriod(tx, tenantId, businessDate, order.legalEntityId ?? null);
      }
      const [row] = await tx.insert(productionRework).values({
        tenantId,
        legalEntityId: order.legalEntityId ?? null,
        productionOrderId: id,
        quantity: new Decimal(input.quantity).toFixed(6),
        reason: input.reason,
        cost: cost.toFixed(6),
        businessDate,
        createdBy: actorId,
      }).returning();
      const totalRework = new Decimal(order.reworkCost ?? '0').plus(cost);
      const [updated] = await tx.update(productionOrder)
        .set({ reworkCost: totalRework.toFixed(6), updatedAt: new Date() })
        .where(and(eq(productionOrder.tenantId, tenantId), eq(productionOrder.id, id)))
        .returning();
      const [entry] = entryId
        ? await tx.select({ voucherNo: journalEntry.voucherNo }).from(journalEntry)
          .where(and(eq(journalEntry.tenantId, tenantId), eq(journalEntry.id, entryId)))
        : [];
      await this.audit.record(tx, {
        tenantId,
        userId: actorId,
        action: 'extended.production-orders.rework',
        resourceType: 'production-orders',
        resourceId: id,
        payload: { productionNo: order.productionNo, quantity: input.quantity, reason: input.reason, cost: cost.toFixed(6), voucherNo: entry?.voucherNo ?? null },
        ...meta,
      });
      return { rework: row, entryId, voucherNo: entry?.voucherNo ?? '', reworkCost: totalRework.toFixed(6), order: updated };
    });
  }

  /** 工单级成本差异分析：标准材料成本（BOM 用量 × 标准价）对比实际成本。 */
  async productionCostVariance(tenantId: string, id: string, legalEntityId?: string | null) {
    return withTenant(this.database, tenantId, async (tx) => {
      const [order] = await tx.select().from(productionOrder)
        .where(and(eq(productionOrder.tenantId, tenantId), legalEntityCond(productionOrder.legalEntityId, legalEntityId), eq(productionOrder.id, id)));
      if (!order) throw new NotFoundException({ code: 'SYSTEM_NOT_FOUND', message: t('err.the-production-order-does-not-exist') });
      let standardMaterialCost = new Decimal(0);
      if (order.bomCode) {
        const [bomRow] = await tx.select().from(bom)
          .where(and(eq(bom.tenantId, tenantId), legalEntityCond(bom.legalEntityId, order.legalEntityId ?? null), eq(bom.bomCode, order.bomCode)));
        if (bomRow) {
          const lines = await tx.select({ quantity: bomLine.quantity, standardPrice: material.standardPrice })
            .from(bomLine)
            .leftJoin(material, and(eq(bomLine.materialId, material.id), eq(material.tenantId, tenantId)))
            .where(and(eq(bomLine.tenantId, tenantId), eq(bomLine.bomId, bomRow.id)));
          for (const line of lines) {
            standardMaterialCost = standardMaterialCost.plus(
              new Decimal(line.quantity).mul(order.quantity).mul(new Decimal(line.standardPrice ?? '0')),
            );
          }
        }
      }
      const actualMaterial = new Decimal(order.materialCost ?? '0');
      const laborCost = new Decimal(order.laborCost ?? '0');
      const overheadCost = new Decimal(order.overheadCost ?? '0');
      const reworkCost = new Decimal(order.reworkCost ?? '0');
      const totalActualCost = actualMaterial.plus(laborCost).plus(overheadCost).plus(reworkCost);
      const variance = actualMaterial.minus(standardMaterialCost);
      return {
        productionNo: order.productionNo,
        status: order.status,
        plannedQuantity: order.quantity,
        completedQty: order.completedQty ?? '0',
        standardMaterialCost: standardMaterialCost.toFixed(6),
        actualMaterialCost: actualMaterial.toFixed(6),
        materialVariance: variance.toFixed(6),
        laborCost: laborCost.toFixed(6),
        overheadCost: overheadCost.toFixed(6),
        reworkCost: reworkCost.toFixed(6),
        totalActualCost: totalActualCost.toFixed(6),
        completedCost: new Decimal(order.completedCost ?? '0').toFixed(6),
        unitCost: new Decimal(order.unitCost ?? '0').toFixed(6),
        unfavorable: variance.gt(0),
      };
    });
  }

  async listManufacturingOverheads(tenantId: string, period?: string, legalEntityId?: string | null) {
    return withTenant(this.database, tenantId, async (tx) => {
      const conds: any[] = [eq(manufacturingOverhead.tenantId, tenantId), legalEntityCond(manufacturingOverhead.legalEntityId, legalEntityId)];
      if (period) conds.push(eq(manufacturingOverhead.period, period));
      const items = await tx.select().from(manufacturingOverhead).where(and(...conds)).orderBy(desc(manufacturingOverhead.createdAt));
      return { items };
    });
  }

  /** 制造费用归集：借 5101 制造费用 / 贷 2241 其他应付款。 */
  async createManufacturingOverhead(
    tenantId: string,
    actorId: string,
    legalEntityId: string | null,
    input: ManufacturingOverheadCreateInput,
    meta: ExtendedRequestMeta,
  ) {
    return withTenant(this.database, tenantId, async (tx) => {
      const amount = new Decimal(input.amount).toFixed(6);
      const voucherDate = periodEndDate(input.period);
      const entryId = await postAutoJournal(tx, tenantId, legalEntityId, {
        voucherDate,
        description: `制造费用归集 ${input.period}：${input.description}`,
        sourceType: 'MANUFACTURING_OVERHEAD',
        sourceNo: input.period,
        createdBy: actorId,
        lines: [
          { accountCode: MANUFACTURING_OVERHEAD_CODE, summary: `制造费用归集 ${input.period}`, debit: amount },
          { accountCode: OTHER_PAYABLE_CODE, summary: `制造费用归集 ${input.period}`, credit: amount },
        ],
      });
      const [row] = await tx.insert(manufacturingOverhead).values({
        tenantId,
        legalEntityId,
        period: input.period,
        description: input.description,
        amount,
        createdBy: actorId,
      }).returning();
      const [entry] = await tx.select({ voucherNo: journalEntry.voucherNo }).from(journalEntry)
        .where(and(eq(journalEntry.tenantId, tenantId), eq(journalEntry.id, entryId)));
      await this.audit.record(tx, {
        tenantId,
        userId: actorId,
        action: 'manufacturing.overhead.create',
        resourceType: 'manufacturing_overhead',
        resourceId: row.id,
        payload: { period: input.period, amount, voucherNo: entry?.voucherNo ?? null },
        ...meta,
      });
      return { overhead: row, entryId, voucherNo: entry?.voucherNo ?? '' };
    });
  }

  /** 制造费用分摊：按明细转入各在产工单的 overheadCost，借 5001 生产成本 / 贷 5101 制造费用。 */
  async allocateManufacturingOverhead(
    tenantId: string,
    actorId: string,
    id: string,
    input: ManufacturingOverheadAllocateInput,
    meta: ExtendedRequestMeta,
    legalEntityId?: string | null,
  ) {
    return withTenant(this.database, tenantId, async (tx) => {
      const [pool] = await tx.select().from(manufacturingOverhead)
        .where(and(eq(manufacturingOverhead.tenantId, tenantId), legalEntityCond(manufacturingOverhead.legalEntityId, legalEntityId), eq(manufacturingOverhead.id, id)))
        .for('update');
      if (!pool) throw new NotFoundException({ code: 'SYSTEM_NOT_FOUND', message: t('err.manufacturing.overheadNotFound') });
      if (pool.status === 'ALLOCATED') {
        throw new ConflictException({ code: 'CONFLICT_DUPLICATE', message: t('err.manufacturing.overheadAllocated') });
      }
      const remaining = new Decimal(pool.amount).minus(new Decimal(pool.allocatedAmount));
      const total = input.allocations.reduce((sum, row) => sum.plus(new Decimal(row.amount)), new Decimal(0));
      if (total.lte(0) || total.gt(remaining)) {
        throw new BadRequestException({ code: 'VALIDATION_FAILED', message: t('err.manufacturing.overheadExceeds', { remaining: remaining.toFixed(6) }) });
      }
      const businessDate = input.businessDate || periodEndDate(pool.period);
      const details: { productionOrderId: string; amount: string }[] = [];
      for (const alloc of input.allocations) {
        const [order] = await tx.select().from(productionOrder)
          .where(and(eq(productionOrder.tenantId, tenantId), legalEntityCond(productionOrder.legalEntityId, legalEntityId), eq(productionOrder.id, alloc.productionOrderId)))
          .for('update');
        if (!order) throw new NotFoundException({ code: 'SYSTEM_NOT_FOUND', message: t('err.the-production-order-does-not-exist') });
        if (order.status !== 'IN_PROGRESS') {
          throw new BadRequestException({ code: 'VALIDATION_FAILED', message: t('err.manufacturing.overheadOrderInProgress') });
        }
        const nextOverhead = new Decimal(order.overheadCost ?? '0').plus(new Decimal(alloc.amount));
        await tx.update(productionOrder).set({ overheadCost: nextOverhead.toFixed(6), updatedAt: new Date() })
          .where(and(eq(productionOrder.tenantId, tenantId), eq(productionOrder.id, alloc.productionOrderId)));
        details.push({ productionOrderId: alloc.productionOrderId, amount: new Decimal(alloc.amount).toFixed(6) });
      }
      const entryId = await postAutoJournal(tx, tenantId, pool.legalEntityId ?? null, {
        voucherDate: businessDate,
        description: `制造费用分摊 ${pool.period}：${pool.description}`,
        sourceType: 'MANUFACTURING_OVERHEAD_ALLOC',
        sourceNo: pool.period,
        createdBy: actorId,
        lines: [
          { accountCode: PRODUCTION_COST_CODE, summary: `制造费用分摊 ${pool.period}`, debit: total.toFixed(6) },
          { accountCode: MANUFACTURING_OVERHEAD_CODE, summary: `制造费用分摊 ${pool.period}`, credit: total.toFixed(6) },
        ],
      });
      const newAllocated = new Decimal(pool.allocatedAmount).plus(total);
      const [updated] = await tx.update(manufacturingOverhead).set({
        allocatedAmount: newAllocated.toFixed(6),
        status: newAllocated.gte(new Decimal(pool.amount)) ? 'ALLOCATED' : 'COLLECTED',
        allocations: [...(pool.allocations ?? []), ...details],
        allocatedAt: new Date(),
      }).where(and(eq(manufacturingOverhead.tenantId, tenantId), eq(manufacturingOverhead.id, id))).returning();
      const [entry] = await tx.select({ voucherNo: journalEntry.voucherNo }).from(journalEntry)
        .where(and(eq(journalEntry.tenantId, tenantId), eq(journalEntry.id, entryId)));
      await this.audit.record(tx, {
        tenantId,
        userId: actorId,
        action: 'manufacturing.overhead.allocate',
        resourceType: 'manufacturing_overhead',
        resourceId: id,
        payload: { period: pool.period, total: total.toFixed(6), allocations: details, voucherNo: entry?.voucherNo ?? null },
        ...meta,
      });
      return { overhead: updated, entryId, voucherNo: entry?.voucherNo ?? '', allocatedAmount: newAllocated.toFixed(6) };
    });
  }

  /** 按工时分摊制造费用：按期间内生产报工工时比例，将待分摊余额分摊至在产工单，尾差计入最后一张工单。 */
  async allocateManufacturingOverheadByHours(
    tenantId: string,
    actorId: string,
    id: string,
    input: ManufacturingOverheadAllocateByHoursInput,
    meta: ExtendedRequestMeta,
    legalEntityId?: string | null,
  ) {
    return withTenant(this.database, tenantId, async (tx) => {
      const [pool] = await tx.select().from(manufacturingOverhead)
        .where(and(eq(manufacturingOverhead.tenantId, tenantId), legalEntityCond(manufacturingOverhead.legalEntityId, legalEntityId), eq(manufacturingOverhead.id, id)))
        .for('update');
      if (!pool) throw new NotFoundException({ code: 'SYSTEM_NOT_FOUND', message: t('err.manufacturing.overheadNotFound') });
      if (pool.status === 'ALLOCATED') {
        throw new ConflictException({ code: 'CONFLICT_DUPLICATE', message: t('err.manufacturing.overheadAllocated') });
      }
      const remaining = new Decimal(pool.amount).minus(new Decimal(pool.allocatedAmount));
      if (remaining.lte(0)) {
        throw new ConflictException({ code: 'CONFLICT_DUPLICATE', message: t('err.manufacturing.overheadAllocated') });
      }
      const bookId = pool.legalEntityId ?? null;
      const reportRows = await tx.select({
        productionOrderId: productionReport.productionOrderId,
        workHours: sql<string>`sum(${productionReport.workHours})`,
      }).from(productionReport)
        .where(and(
          eq(productionReport.tenantId, tenantId),
          legalEntityCond(productionReport.legalEntityId, bookId),
          gte(productionReport.reportDate, `${pool.period}-01`),
          lte(productionReport.reportDate, periodEndDate(pool.period)),
        ))
        .groupBy(productionReport.productionOrderId);
      const hoursByOrder = new Map<string, Decimal>();
      for (const row of reportRows) {
        const hours = new Decimal(String(row.workHours ?? '0'));
        if (hours.gt(0)) hoursByOrder.set(row.productionOrderId, hours);
      }
      const orderIds = [...hoursByOrder.keys()];
      if (!orderIds.length) {
        throw new BadRequestException({ code: 'VALIDATION_FAILED', message: t('err.manufacturing.overheadNoWorkHours') });
      }
      const orderConds = and(
        eq(productionOrder.tenantId, tenantId),
        legalEntityCond(productionOrder.legalEntityId, bookId),
        inArray(productionOrder.id, orderIds),
      );
      const orders = input.dryRun
        ? await tx.select().from(productionOrder).where(orderConds)
        : await tx.select().from(productionOrder).where(orderConds).for('update');
      const eligible = orders
        .filter((order) => order.status === 'IN_PROGRESS' && hoursByOrder.has(order.id))
        .map((order) => ({ order, hours: hoursByOrder.get(order.id)! }))
        .sort((a, b) => b.hours.comparedTo(a.hours) || a.order.id.localeCompare(b.order.id));
      if (!eligible.length) {
        throw new BadRequestException({ code: 'VALIDATION_FAILED', message: t('err.manufacturing.overheadNoWorkHours') });
      }
      const totalHours = eligible.reduce((sum, row) => sum.plus(row.hours), new Decimal(0));
      const planned: { order: (typeof eligible)[number]['order']; hours: Decimal; amount: Decimal }[] = [];
      let assigned = new Decimal(0);
      eligible.forEach((row, index) => {
        const amount = index === eligible.length - 1
          ? remaining.minus(assigned)
          : remaining.mul(row.hours).div(totalHours).toDecimalPlaces(6, Decimal.ROUND_DOWN);
        if (amount.lte(0)) return;
        assigned = assigned.plus(amount);
        planned.push({ order: row.order, hours: row.hours, amount });
      });
      const details = planned.map((row) => ({
        productionOrderId: row.order.id,
        productionNo: row.order.productionNo,
        productName: row.order.productName,
        workHours: row.hours.toFixed(6),
        amount: row.amount.toFixed(6),
      }));
      if (input.dryRun) {
        return {
          dryRun: true,
          overhead: pool,
          totalHours: totalHours.toFixed(6),
          allocations: details,
          entryId: null,
          voucherNo: '',
          allocatedAmount: new Decimal(pool.allocatedAmount).toFixed(6),
          remaining: remaining.toFixed(6),
        };
      }
      for (const row of planned) {
        const nextOverhead = new Decimal(row.order.overheadCost ?? '0').plus(row.amount);
        await tx.update(productionOrder).set({ overheadCost: nextOverhead.toFixed(6), updatedAt: new Date() })
          .where(and(eq(productionOrder.tenantId, tenantId), eq(productionOrder.id, row.order.id)));
      }
      const businessDate = input.businessDate || periodEndDate(pool.period);
      const entryId = await postAutoJournal(tx, tenantId, bookId, {
        voucherDate: businessDate,
        description: `制造费用按工时分摊 ${pool.period}：${pool.description}`,
        sourceType: 'MANUFACTURING_OVERHEAD_ALLOC',
        sourceNo: pool.period,
        createdBy: actorId,
        lines: [
          { accountCode: PRODUCTION_COST_CODE, summary: `制造费用分摊 ${pool.period}`, debit: assigned.toFixed(6) },
          { accountCode: MANUFACTURING_OVERHEAD_CODE, summary: `制造费用分摊 ${pool.period}`, credit: assigned.toFixed(6) },
        ],
      });
      const newAllocated = new Decimal(pool.allocatedAmount).plus(assigned);
      const storedDetails = details.map((row) => ({ productionOrderId: row.productionOrderId, amount: row.amount }));
      const [updated] = await tx.update(manufacturingOverhead).set({
        allocatedAmount: newAllocated.toFixed(6),
        status: newAllocated.gte(new Decimal(pool.amount)) ? 'ALLOCATED' : 'COLLECTED',
        allocations: [...(pool.allocations ?? []), ...storedDetails],
        allocatedAt: new Date(),
      }).where(and(eq(manufacturingOverhead.tenantId, tenantId), eq(manufacturingOverhead.id, id))).returning();
      const [entry] = await tx.select({ voucherNo: journalEntry.voucherNo }).from(journalEntry)
        .where(and(eq(journalEntry.tenantId, tenantId), eq(journalEntry.id, entryId)));
      await this.audit.record(tx, {
        tenantId,
        userId: actorId,
        action: 'manufacturing.overhead.allocate',
        resourceType: 'manufacturing_overhead',
        resourceId: id,
        payload: {
          period: pool.period,
          basis: 'WORK_HOURS',
          totalHours: totalHours.toFixed(6),
          total: assigned.toFixed(6),
          allocations: storedDetails,
          voucherNo: entry?.voucherNo ?? null,
        },
        ...meta,
      });
      return {
        dryRun: false,
        overhead: updated,
        totalHours: totalHours.toFixed(6),
        allocations: details,
        entryId,
        voucherNo: entry?.voucherNo ?? '',
        allocatedAmount: newAllocated.toFixed(6),
        remaining: remaining.minus(assigned).toFixed(6),
      };
    });
  }

  /** 合同变更：登记变更金额并回写合同金额。 */
  async addContractChange(
    tenantId: string,
    actorId: string,
    legalEntityId: string | null,
    contractId: string,
    input: ContractChangeCreateInput,
    meta: ExtendedRequestMeta,
  ) {
    return withTenant(this.database, tenantId, async (tx) => {
      const [row] = await tx.select().from(contract)
        .where(and(eq(contract.tenantId, tenantId), legalEntityCond(contract.legalEntityId, legalEntityId), eq(contract.id, contractId)))
        .for('update');
      if (!row) throw new NotFoundException({ code: 'SYSTEM_NOT_FOUND', message: t('err.contract.notFound') });
      const changeAmount = new Decimal(input.changeAmount);
      const nextAmount = new Decimal(row.amount).plus(changeAmount);
      if (nextAmount.lt(0)) {
        throw new BadRequestException({ code: 'VALIDATION_FAILED', message: t('err.contract.changeNegative') });
      }
      const [change] = await tx.insert(contractChange).values({
        tenantId,
        legalEntityId: row.legalEntityId ?? null,
        contractId,
        changeNo: input.changeNo,
        changeDate: input.changeDate || null,
        changeAmount: changeAmount.toFixed(6),
        description: input.description || null,
        createdBy: actorId,
      }).returning();
      const [updated] = await tx.update(contract).set({ amount: nextAmount.toFixed(6), updatedAt: new Date() })
        .where(and(eq(contract.tenantId, tenantId), eq(contract.id, contractId))).returning();
      await this.audit.record(tx, {
        tenantId,
        userId: actorId,
        action: 'contract.change.create',
        resourceType: 'contract',
        resourceId: contractId,
        payload: { contractCode: row.contractCode, changeNo: input.changeNo, changeAmount: changeAmount.toFixed(6), newAmount: nextAmount.toFixed(6) },
        ...meta,
      });
      return { change, contract: updated };
    });
  }

  async listContractChanges(tenantId: string, contractId: string, legalEntityId?: string | null) {
    return withTenant(this.database, tenantId, async (tx) => {
      const rows = await tx.select().from(contractChange)
        .where(and(eq(contractChange.tenantId, tenantId), eq(contractChange.contractId, contractId), legalEntityCond(contractChange.legalEntityId, legalEntityId)))
        .orderBy(desc(contractChange.createdAt));
      return { items: rows };
    });
  }

  /** 预算占用：不得超过预算总额，回写已用金额。 */
  async occupyBudget(
    tenantId: string,
    actorId: string,
    legalEntityId: string | null,
    budgetId: string,
    input: BudgetOccupationCreateInput,
    meta: ExtendedRequestMeta,
  ) {
    return withTenant(this.database, tenantId, async (tx) => {
      const [row] = await tx.select().from(budget)
        .where(and(eq(budget.tenantId, tenantId), legalEntityCond(budget.legalEntityId, legalEntityId), eq(budget.id, budgetId)))
        .for('update');
      if (!row) throw new NotFoundException({ code: 'SYSTEM_NOT_FOUND', message: t('err.budget.notFound') });
      const amount = new Decimal(input.amount);
      const used = new Decimal(row.usedAmount);
      if (used.plus(amount).gt(new Decimal(row.totalAmount))) {
        throw new BadRequestException({ code: 'VALIDATION_FAILED', message: t('err.budget.overLimit') });
      }
      const [occupation] = await tx.insert(budgetOccupation).values({
        tenantId,
        legalEntityId: row.legalEntityId ?? null,
        budgetId,
        amount: amount.toFixed(6),
        description: input.description || null,
        occurredDate: input.occurredDate || null,
        createdBy: actorId,
      }).returning();
      const [updated] = await tx.update(budget).set({ usedAmount: used.plus(amount).toFixed(6), updatedAt: new Date() })
        .where(and(eq(budget.tenantId, tenantId), eq(budget.id, budgetId))).returning();
      await this.audit.record(tx, {
        tenantId,
        userId: actorId,
        action: 'budget.occupation.create',
        resourceType: 'budget',
        resourceId: budgetId,
        payload: { budgetCode: row.budgetCode, amount: amount.toFixed(6), usedAmount: used.plus(amount).toFixed(6) },
        ...meta,
      });
      return { occupation, budget: updated };
    });
  }

  async listBudgetOccupations(tenantId: string, budgetId: string) {
    return withTenant(this.database, tenantId, async (tx) => {
      const rows = await tx.select().from(budgetOccupation)
        .where(and(eq(budgetOccupation.tenantId, tenantId), eq(budgetOccupation.budgetId, budgetId)))
        .orderBy(desc(budgetOccupation.createdAt));
      return { items: rows };
    });
  }

  async releaseBudgetOccupation(tenantId: string, actorId: string, id: string, meta: ExtendedRequestMeta) {
    return withTenant(this.database, tenantId, async (tx) => {
      const [occupation] = await tx.select().from(budgetOccupation)
        .where(and(eq(budgetOccupation.tenantId, tenantId), eq(budgetOccupation.id, id)))
        .for('update');
      if (!occupation) throw new NotFoundException({ code: 'SYSTEM_NOT_FOUND', message: t('err.budget.occupationNotFound') });
      if (occupation.status === 'RELEASED') {
        throw new ConflictException({ code: 'CONFLICT_DUPLICATE', message: t('err.budget.occupationReleased') });
      }
      const [budgetRow] = await tx.select().from(budget).where(and(eq(budget.tenantId, tenantId), eq(budget.id, occupation.budgetId))).for('update');
      if (!budgetRow) throw new NotFoundException({ code: 'SYSTEM_NOT_FOUND', message: t('err.budget.notFound') });
      const nextUsed = Decimal.max(0, new Decimal(budgetRow.usedAmount).minus(new Decimal(occupation.amount)));
      await tx.update(budget).set({ usedAmount: nextUsed.toFixed(6), updatedAt: new Date() })
        .where(and(eq(budget.tenantId, tenantId), eq(budget.id, occupation.budgetId)));
      const [updated] = await tx.update(budgetOccupation).set({ status: 'RELEASED' })
        .where(and(eq(budgetOccupation.tenantId, tenantId), eq(budgetOccupation.id, id))).returning();
      await this.audit.record(tx, {
        tenantId,
        userId: actorId,
        action: 'budget.occupation.release',
        resourceType: 'budget',
        resourceId: occupation.budgetId,
        payload: { occupationId: id, amount: occupation.amount },
        ...meta,
      });
      return { occupation: updated, budget: { ...budgetRow, usedAmount: nextUsed.toFixed(6) } };
    });
  }

  /** 项目成本结算：按类别汇总项目成本，对比预算给出差额。 */
  async projectSettlement(tenantId: string, projectId: string, legalEntityId?: string | null) {
    return withTenant(this.database, tenantId, async (tx) => {
      const [row] = await tx.select().from(project)
        .where(and(eq(project.tenantId, tenantId), legalEntityCond(project.legalEntityId, legalEntityId), eq(project.id, projectId)));
      if (!row) throw new NotFoundException({ code: 'SYSTEM_NOT_FOUND', message: t('err.project.notFound') });
      const costs = await tx.select().from(projectCost)
        .where(and(eq(projectCost.tenantId, tenantId), eq(projectCost.projectId, projectId)));
      const categories = new Map<string, Decimal>();
      let total = new Decimal(0);
      for (const cost of costs) {
        const amount = new Decimal(cost.amount ?? '0');
        total = total.plus(amount);
        categories.set(cost.category, (categories.get(cost.category) ?? new Decimal(0)).plus(amount));
      }
      const tasks = await tx.select({ status: projectTask.status }).from(projectTask)
        .where(and(eq(projectTask.tenantId, tenantId), eq(projectTask.projectId, projectId)));
      const budget = new Decimal(row.budgetAmount ?? '0');
      return {
        project: { id: row.id, projectCode: row.projectCode, projectName: row.projectName, status: row.status, budgetAmount: budget.toFixed(6) },
        totalCost: total.toFixed(6),
        remaining: budget.minus(total).toFixed(6),
        overBudget: total.gt(budget),
        categories: [...categories.entries()].map(([category, amount]) => ({ category, amount: amount.toFixed(6) })),
        taskCount: tasks.length,
        completedTaskCount: tasks.filter((task) => task.status === 'DONE').length,
      };
    });
  }

  private def(entity: string): EntityDef {
    const d = EXTENDED_ENTITIES[entity];
    if (!d) throw new NotFoundException({ code: 'SYSTEM_NOT_FOUND', message: t('err.unknown-business-entity') });
    return d;
  }

  private normalize(def: EntityDef, input: Record<string, unknown>, partial: boolean): Record<string, unknown> {
    const out: Record<string, unknown> = {};
    for (const f of def.fields) {
      const present = Object.prototype.hasOwnProperty.call(input, f.name);
      const raw = input[f.name];
      if (!present || raw === undefined || raw === null || raw === '') {
        if (!partial && f.required) {
          throw new BadRequestException({ code: 'VALIDATION_FAILED', message: t('err.field.required', { name: f.name }) });
        }
        continue;
      }
      if (f.type === 'string') {
        const text = String(raw).trim();
        if (!text) {
          if (f.required) throw new BadRequestException({ code: 'VALIDATION_FAILED', message: t('err.field.required', { name: f.name }) });
          continue;
        }
        if (text.length > (f.max ?? 255)) {
          throw new BadRequestException({ code: 'VALIDATION_FAILED', message: t('err.field.tooLong', { name: f.name }) });
        }
        out[f.name] = text;
      } else if (f.type === 'uuid') {
        const text = String(raw).trim();
        if (!UUID_RE.test(text)) {
          throw new BadRequestException({ code: 'VALIDATION_FAILED', message: t('err.field.invalidId', { name: f.name }) });
        }
        out[f.name] = text;
      } else if (f.type === 'decimal') {
        const text = typeof raw === 'number' ? String(raw) : String(raw).trim();
        if (!DECIMAL_RE.test(text)) {
          throw new BadRequestException({ code: 'VALIDATION_FAILED', message: t('err.field.decimal', { name: f.name }) });
        }
        out[f.name] = new Decimal(text).toFixed(6);
      } else if (f.type === 'int') {
        const text = String(raw).trim();
        if (!INT_RE.test(text)) {
          throw new BadRequestException({ code: 'VALIDATION_FAILED', message: t('err.field.integer', { name: f.name }) });
        }
        out[f.name] = Number.parseInt(text, 10);
      } else if (f.type === 'date') {
        const text = String(raw).trim();
        if (!DATE_RE.test(text) || Number.isNaN(Date.parse(`${text}T00:00:00Z`))) {
          throw new BadRequestException({ code: 'VALIDATION_FAILED', message: t('err.field.date', { name: f.name }) });
        }
        out[f.name] = text;
      } else if (f.type === 'enum') {
        const text = String(raw).trim();
        if (!f.enumValues!.includes(text)) {
          throw new BadRequestException({ code: 'VALIDATION_FAILED', message: t('err.field.invalid', { name: f.name }) });
        }
        out[f.name] = text;
      }
    }
    return out;
  }

  async list(entity: string, tenantId: string, query: PageQuery & { status?: string; legalEntityId?: string | null }) {
    const def = this.def(entity);
    const table = def.table;
    return withTenant(this.database, tenantId, async (tx) => {
      const conditions: unknown[] = [eq(table.tenantId, tenantId)];
      if (query.legalEntityId !== undefined) conditions.push(legalEntityCond(table.legalEntityId, query.legalEntityId));
      if (query.status && query.status !== 'ALL') conditions.push(eq(table[def.statusField ?? 'status'], query.status));
      if (query.keyword) {
        conditions.push(or(...def.keywordFields.map((f) => ilike(table[f], `%${query.keyword}%`)))!);
      }
      const where = and(...(conditions as never[]));
      const countRows = (await tx.select({ count: sql<number>`count(*)::int` }).from(table).where(where)) as { count: number }[];
      const items = (await tx
        .select()
        .from(table)
        .where(where)
        .orderBy(desc(table.createdAt), desc(table.id))
        .limit(query.size)
        .offset((query.page - 1) * query.size)) as Record<string, unknown>[];
      const objectType = EXTENDED_OBJECT_TYPE[def.key];
      if (objectType && items.length) {
        const ids = items.map((r) => String(r.id));
        const valueRows = await tx
          .select({ objectId: customFieldValue.objectId, values: customFieldValue.values })
          .from(customFieldValue)
          .where(
            and(
              eq(customFieldValue.tenantId, tenantId),
              eq(customFieldValue.objectType, objectType),
              inArray(customFieldValue.objectId, ids),
            ),
          );
        const map = new Map(valueRows.map((v) => [v.objectId, v.values ?? {}]));
        for (const item of items) item.customValues = map.get(String(item.id)) ?? {};
      }
      if ((def.key === 'production-orders' || def.key === 'inspections') && items.length) {
        const materialIds = [...new Set(items.map((r) => (r.materialId ? String(r.materialId) : '')).filter(Boolean))];
        const warehouseIds = [...new Set(items.map((r) => (r.warehouseId ? String(r.warehouseId) : '')).filter(Boolean))];
        const mats = materialIds.length
          ? await tx
              .select({ id: material.id, materialCode: material.materialCode, materialName: material.materialName, trackingType: material.trackingType })
              .from(material)
              .where(and(eq(material.tenantId, tenantId), inArray(material.id, materialIds)))
          : [];
        const whs = warehouseIds.length
          ? await tx
              .select({ id: warehouse.id, warehouseCode: warehouse.warehouseCode, warehouseName: warehouse.warehouseName })
              .from(warehouse)
              .where(and(eq(warehouse.tenantId, tenantId), inArray(warehouse.id, warehouseIds)))
          : [];
        const matMap = new Map(mats.map((m) => [m.id, m]));
        const whMap = new Map(whs.map((w) => [w.id, w]));
        for (const item of items) {
          const m = item.materialId ? matMap.get(String(item.materialId)) : undefined;
          const w = item.warehouseId ? whMap.get(String(item.warehouseId)) : undefined;
          item.materialCode = m?.materialCode ?? null;
          if (def.key === 'production-orders') item.materialName = m?.materialName ?? null;
          item.materialTrackingType = m?.trackingType ?? null;
          item.warehouseCode = w?.warehouseCode ?? null;
          item.warehouseName = w?.warehouseName ?? null;
        }
      }
      if (def.key === 'boms' && items.length) {
        const ids = items.map((r) => String(r.id));
        const counts = await tx
          .select({ bomId: bomLine.bomId, count: sql<number>`count(*)::int` })
          .from(bomLine)
          .where(and(eq(bomLine.tenantId, tenantId), inArray(bomLine.bomId, ids)))
          .groupBy(bomLine.bomId);
        const map = new Map(counts.map((c) => [c.bomId, c.count]));
        for (const item of items) item.lineCount = map.get(String(item.id)) ?? 0;
      }
      if (def.key === 'payroll-records' && items.length) {
        const entries = await this.payrollEntryMap(tx, tenantId, items.map((r) => String(r.id)));
        for (const item of items) {
          const entry = entries.get(String(item.id));
          item.accrualEntryId = entry?.accrual?.id ?? null;
          item.accrualVoucherNo = entry?.accrual?.voucherNo ?? null;
          item.paymentEntryId = entry?.payment?.id ?? null;
          item.paymentVoucherNo = entry?.payment?.voucherNo ?? null;
          item.accrued = Boolean(entry?.accrual);
        }
      }
      return { items, total: countRows[0]?.count ?? 0, page: query.page, size: query.size };
    });
  }

  async create(
    entity: string,
    tenantId: string,
    actorId: string,
    input: Record<string, unknown>,
    meta: ExtendedRequestMeta,
    legalEntityId?: string | null,
  ) {
    const def = this.def(entity);
    const values = this.normalize(def, input, false);
    for (const f of def.fields) {
      if (values[f.name] === undefined && f.default !== undefined) values[f.name] = f.default;
    }
    if (def.key === 'production-orders' && values.status !== 'PLANNED') {
      throw new BadRequestException({ code: 'VALIDATION_FAILED', message: t('err.a-new-production-order-can-only-be-in-planned-') });
    }
    if (def.key === 'payroll-records') {
      this.validatePayrollPeriod(values);
      if (values.status === 'PAID') {
        throw new BadRequestException({ code: 'VALIDATION_FAILED', message: t('err.payroll.usePayAction') });
      }
    }
    try {
      return await withTenant(this.database, tenantId, async (tx) => {
        if (def.key === 'production-orders') await this.validateProductionOrderRefs(tx, tenantId, values);
        if (def.key === 'assets') this.validateAssetValues(values);
        if (def.key === 'inspections') {
          await this.validateInspectionRefs(tx, tenantId, values);
          this.validateInspectionQuantities(values);
        }
        const inserted = (await tx.insert(def.table)
          .values({ ...values, tenantId, ...(legalEntityId !== undefined ? { legalEntityId: legalEntityId ?? null } : {}) })
          .returning()) as Record<string, any>[];
        const row = inserted[0];
        await this.audit.record(tx, {
          tenantId,
          userId: actorId,
          action: `extended.${def.key}.create`,
          resourceType: def.key,
          resourceId: row.id,
          payload: { code: String(row[def.codeField]) },
          ...meta,
        });
        return row;
      });
    } catch (err) {
      if (isUniqueViolation(err)) {
        throw new ConflictException({ code: 'CONFLICT_DUPLICATE', message: t('err.the-code-already-exists') });
      }
      throw err;
    }
  }

  async update(
    entity: string,
    tenantId: string,
    actorId: string,
    id: string,
    input: Record<string, unknown>,
    meta: ExtendedRequestMeta,
    legalEntityId?: string | null,
  ) {
    const def = this.def(entity);
    const values = this.normalize(def, input, true);
    return withTenant(this.database, tenantId, async (tx) => {
      if (def.key === 'production-orders') {
        const [current] = await tx
          .select()
          .from(productionOrder)
          .where(and(eq(productionOrder.tenantId, tenantId), legalEntityCond(productionOrder.legalEntityId, legalEntityId), eq(productionOrder.id, id)))
          .for('update');
        if (!current) throw new NotFoundException({ code: 'SYSTEM_NOT_FOUND', message: t('err.the-record-does-not-exist') });
        if (values.status !== undefined && values.status !== current.status) {
          const allowedCancel = current.status === 'PLANNED' && values.status === 'CANCELLED';
          if (!allowedCancel) {
            throw new BadRequestException({
              code: 'VALIDATION_FAILED',
              message: '生产工单状态由领料与完工入库动作驱动，不能手工修改',
            });
          }
        }
        if (current.status !== 'PLANNED') {
          for (const key of ['bomCode', 'materialId', 'warehouseId', 'quantity']) {
            const next = values[key];
            if (next !== undefined && String(next) !== String((current as Record<string, unknown>)[key] ?? '')) {
              throw new BadRequestException({
                code: 'VALIDATION_FAILED',
                message: '工单已领料或已完工，不能修改产品、BOM、仓库或计划数量',
              });
            }
          }
        }
        await this.validateProductionOrderRefs(tx, tenantId, values);
      }
      if (def.key === 'assets') {
        const [current] = await tx
          .select()
          .from(fixedAsset)
          .where(and(eq(fixedAsset.tenantId, tenantId), legalEntityCond(fixedAsset.legalEntityId, legalEntityId), eq(fixedAsset.id, id)))
          .for('update');
        if (!current) throw new NotFoundException({ code: 'SYSTEM_NOT_FOUND', message: t('err.the-record-does-not-exist') });
        if (values.status === 'DISPOSED') {
          throw new BadRequestException({ code: 'VALIDATION_FAILED', message: t('err.asset.useDisposalAction') });
        }
        if (current.status === 'DISPOSED' && Object.keys(values).some((key) => key !== 'remark')) {
          throw new BadRequestException({ code: 'VALIDATION_FAILED', message: t('err.asset.disposedIsReadOnly') });
        }
        if (values.residualValue !== undefined || values.originalValue !== undefined) {
          this.validateAssetValues({
            residualValue: values.residualValue ?? current.residualValue,
            originalValue: values.originalValue ?? current.originalValue,
          });
        }
      }
      if (def.key === 'payroll-records') {
        this.validatePayrollPeriod(values);
        const [current] = await tx
          .select()
          .from(payrollRecord)
          .where(and(eq(payrollRecord.tenantId, tenantId), legalEntityCond(payrollRecord.legalEntityId, legalEntityId), eq(payrollRecord.id, id)))
          .for('update');
        if (!current) throw new NotFoundException({ code: 'SYSTEM_NOT_FOUND', message: t('err.the-record-does-not-exist') });
        const entries = await this.payrollEntryMap(tx, tenantId, [id]);
        const locked = current.status === 'PAID' || Boolean(entries.get(id)?.accrual);
        if (locked) {
          const changed = Object.entries(values).some(([key, value]) => {
            if (key === 'remark') return false;
            const prev = (current as Record<string, unknown>)[key];
            if ((value === null || value === undefined) && (prev === null || prev === undefined)) return false;
            if (value === null || value === undefined || prev === null || prev === undefined) return true;
            const sa = String(value).trim();
            const sb = String(prev).trim();
            if (sa === sb) return false;
            return !(/^-?\d+(?:\.\d+)?$/.test(sa) && /^-?\d+(?:\.\d+)?$/.test(sb) && new Decimal(sa).eq(new Decimal(sb)));
          });
          if (changed) {
            throw new BadRequestException({
              code: 'VALIDATION_FAILED',
              message: t(current.status === 'PAID' ? 'err.payroll.paidLocked' : 'err.payroll.accruedLocked'),
            });
          }
        } else if (values.status !== undefined && values.status !== current.status) {
          throw new BadRequestException({ code: 'VALIDATION_FAILED', message: t('err.payroll.usePayAction') });
        }
      }
      if (def.key === 'inspections') {
        const [current] = await tx
          .select()
          .from(qualityInspection)
          .where(and(eq(qualityInspection.tenantId, tenantId), legalEntityCond(qualityInspection.legalEntityId, legalEntityId), eq(qualityInspection.id, id)))
          .for('update');
        if (!current) throw new NotFoundException({ code: 'SYSTEM_NOT_FOUND', message: t('err.the-record-does-not-exist') });
        if (current.postedAt) {
          const changed = Object.entries(values).some(([key, value]) => {
            if (key === 'remark') return false;
            const prev = (current as Record<string, unknown>)[key];
            if ((value === null || value === undefined) && (prev === null || prev === undefined)) return false;
            if (value === null || value === undefined || prev === null || prev === undefined) return true;
            const sa = String(value).trim();
            const sb = String(prev).trim();
            if (sa === sb) return false;
            return !(/^-?\d+(?:\.\d+)?$/.test(sa) && /^-?\d+(?:\.\d+)?$/.test(sb) && new Decimal(sa).eq(new Decimal(sb)));
          });
          if (changed) {
            throw new BadRequestException({ code: 'VALIDATION_FAILED', message: t('err.inspection.disposedReadOnly') });
          }
        }
        await this.validateInspectionRefs(tx, tenantId, values);
        this.validateInspectionQuantities({
          quantity: values.quantity ?? current.quantity,
          qualifiedQty: values.qualifiedQty ?? current.qualifiedQty,
        });
      }
      const updated = (await tx
        .update(def.table)
        .set({ ...values, updatedAt: new Date() })
        .where(and(eq(def.table.tenantId, tenantId), legalEntityCond(def.table.legalEntityId, legalEntityId), eq(def.table.id, id)))
        .returning()) as Record<string, any>[];
      const row = updated[0];
      if (!row) throw new NotFoundException({ code: 'SYSTEM_NOT_FOUND', message: t('err.the-record-does-not-exist') });
      await this.audit.record(tx, {
        tenantId,
        userId: actorId,
        action: `extended.${def.key}.update`,
        resourceType: def.key,
        resourceId: id,
        payload: { code: String(row[def.codeField]), fields: Object.keys(values) },
        ...meta,
      });
      return row;
    });
  }

  /** 预计残值必须小于原值，否则可折旧基数为零、资产永不计提。 */
  private validateAssetValues(values: Record<string, unknown>) {
    if (values.residualValue === undefined || values.originalValue === undefined) return;
    if (new Decimal(String(values.residualValue)).gte(new Decimal(String(values.originalValue)))) {
      throw new BadRequestException({ code: 'VALIDATION_FAILED', message: t('err.asset.residualExceedsOriginal') });
    }
  }

  private validatePayrollPeriod(values: Record<string, unknown>) {
    if (values.period !== undefined && !PAYROLL_PERIOD_RE.test(String(values.period))) {
      throw new BadRequestException({ code: 'VALIDATION_FAILED', message: t('err.payroll.periodInvalid') });
    }
  }

  private validateInspectionQuantities(values: Record<string, unknown>) {
    if (values.quantity === undefined && values.qualifiedQty === undefined) return;
    const quantity = new Decimal(String(values.quantity ?? '0'));
    const qualified = new Decimal(String(values.qualifiedQty ?? '0'));
    if (qualified.gt(quantity)) {
      throw new BadRequestException({ code: 'VALIDATION_FAILED', message: t('err.inspection.qualifiedExceedsQuantity') });
    }
  }

  private async validateInspectionRefs(tx: Database, tenantId: string, values: Record<string, unknown>) {
    if (values.materialId !== undefined) {
      const [mat] = await tx
        .select()
        .from(material)
        .where(and(eq(material.tenantId, tenantId), eq(material.id, String(values.materialId))));
      if (!mat || mat.status !== 'ACTIVE' || mat.materialType === 'SERVICE') {
        throw new BadRequestException({ code: 'VALIDATION_FAILED', message: t('err.inspection.materialInvalid') });
      }
    }
    if (values.warehouseId !== undefined) {
      const [wh] = await tx
        .select()
        .from(warehouse)
        .where(and(eq(warehouse.tenantId, tenantId), eq(warehouse.id, String(values.warehouseId))));
      if (!wh || wh.status !== 'ACTIVE') {
        throw new BadRequestException({ code: 'VALIDATION_FAILED', message: t('err.inspection.warehouseInvalid') });
      }
    }
  }

  private async validateProductionOrderRefs(tx: Database, tenantId: string, values: Record<string, unknown>) {
    if (values.materialId !== undefined) {
      const [mat] = await tx
        .select()
        .from(material)
        .where(and(eq(material.tenantId, tenantId), eq(material.id, String(values.materialId))));
      if (!mat || mat.status !== 'ACTIVE') {
        throw new BadRequestException({ code: 'VALIDATION_FAILED', message: t('err.the-finished-material-does-not-exist-or-is-dis') });
      }
      if (mat.materialType === 'SERVICE') {
        throw new BadRequestException({ code: 'VALIDATION_FAILED', message: t('err.a-service-item-cannot-be-a-finished-product') });
      }
    }
    if (values.warehouseId !== undefined) {
      const [wh] = await tx
        .select()
        .from(warehouse)
        .where(and(eq(warehouse.tenantId, tenantId), eq(warehouse.id, String(values.warehouseId))));
      if (!wh || wh.status !== 'ACTIVE') {
        throw new BadRequestException({ code: 'VALIDATION_FAILED', message: t('err.the-production-warehouse-does-not-exist-or-is-') });
      }
    }
  }

  private async loadBomLines(tx: Database, tenantId: string, bomId: string) {
    return tx
      .select({
        id: bomLine.id,
        bomId: bomLine.bomId,
        lineNo: bomLine.lineNo,
        materialId: bomLine.materialId,
        quantity: bomLine.quantity,
        remark: bomLine.remark,
        materialCode: material.materialCode,
        materialName: material.materialName,
        spec: material.spec,
        uomCode: material.uomCode,
        trackingType: material.trackingType,
      })
      .from(bomLine)
      .innerJoin(material, and(eq(bomLine.materialId, material.id), eq(material.tenantId, tenantId)))
      .where(and(eq(bomLine.tenantId, tenantId), eq(bomLine.bomId, bomId)))
      .orderBy(bomLine.lineNo);
  }

  async listBomLines(tenantId: string, bomId: string, legalEntityId?: string | null) {
    return withTenant(this.database, tenantId, async (tx) => {
      const [bomRow] = await tx.select().from(bom)
        .where(and(eq(bom.tenantId, tenantId), legalEntityCond(bom.legalEntityId, legalEntityId), eq(bom.id, bomId)));
      if (!bomRow) throw new NotFoundException({ code: 'SYSTEM_NOT_FOUND', message: t('err.the-bom-does-not-exist') });
      const items = await this.loadBomLines(tx, tenantId, bomId);
      return {
        bom: { id: bomRow.id, bomCode: bomRow.bomCode, productName: bomRow.productName, version: bomRow.version, status: bomRow.status },
        items,
      };
    });
  }

  async replaceBomLines(
    tenantId: string,
    actorId: string,
    bomId: string,
    input: BomLinesReplaceInput,
    meta: ExtendedRequestMeta,
    legalEntityId?: string | null,
  ) {
    return withTenant(this.database, tenantId, async (tx) => {
      const [bomRow] = await tx
        .select()
        .from(bom)
        .where(and(eq(bom.tenantId, tenantId), legalEntityCond(bom.legalEntityId, legalEntityId), eq(bom.id, bomId)))
        .for('update');
      if (!bomRow) throw new NotFoundException({ code: 'SYSTEM_NOT_FOUND', message: t('err.the-bom-does-not-exist') });
      const seen = new Set<string>();
      for (const line of input.lines) {
        if (seen.has(line.materialId)) {
          throw new BadRequestException({ code: 'VALIDATION_FAILED', message: t('err.a-material-cannot-appear-twice-in-the-bom-line') });
        }
        seen.add(line.materialId);
      }
      if (input.lines.length > 0) {
        const mats = await tx
          .select()
          .from(material)
          .where(and(eq(material.tenantId, tenantId), inArray(material.id, [...seen])));
        const matMap = new Map(mats.map((m) => [m.id, m]));
        for (const line of input.lines) {
          const mat = matMap.get(line.materialId);
          if (!mat) throw new BadRequestException({ code: 'VALIDATION_FAILED', message: t('err.a-bom-line-material-does-not-exist') });
          if (mat.status !== 'ACTIVE') {
            throw new BadRequestException({ code: 'VALIDATION_FAILED', message: t('err.bom.materialDisabled', { code: mat.materialCode }) });
          }
          if (mat.materialType === 'SERVICE') {
            throw new BadRequestException({ code: 'VALIDATION_FAILED', message: t('err.bom.serviceMaterial', { code: mat.materialCode }) });
          }
        }
      }
      await tx.delete(bomLine).where(and(eq(bomLine.tenantId, tenantId), eq(bomLine.bomId, bomId)));
      if (input.lines.length > 0) {
        await tx.insert(bomLine).values(
          input.lines.map((line, index) => ({
            tenantId,
            bomId,
            lineNo: index + 1,
            materialId: line.materialId,
            quantity: new Decimal(line.quantity).toFixed(6),
            remark: line.remark?.trim() || null,
          })),
        );
      }
      const items = await this.loadBomLines(tx, tenantId, bomId);
      await this.audit.record(tx, {
        tenantId,
        userId: actorId,
        action: 'extended.boms.lines.update',
        resourceType: 'boms',
        resourceId: bomId,
        payload: { bomCode: bomRow.bomCode, lineCount: input.lines.length },
        ...meta,
      });
      return {
        bom: { id: bomRow.id, bomCode: bomRow.bomCode, productName: bomRow.productName, version: bomRow.version, status: bomRow.status },
        items,
      };
    });
  }

  async productionOrderIssuePreview(tenantId: string, id: string, legalEntityId?: string | null) {
    return withTenant(this.database, tenantId, async (tx) => {
      const [order] = await tx
        .select()
        .from(productionOrder)
        .where(and(eq(productionOrder.tenantId, tenantId), legalEntityCond(productionOrder.legalEntityId, legalEntityId), eq(productionOrder.id, id)));
      if (!order) throw new NotFoundException({ code: 'SYSTEM_NOT_FOUND', message: t('err.the-production-order-does-not-exist') });
      if (!order.bomCode) {
        throw new BadRequestException({ code: 'VALIDATION_FAILED', message: t('err.the-order-has-no-bom-so-the-issue-list-cannot-') });
      }
      const [bomRow] = await tx.select().from(bom)
        .where(and(eq(bom.tenantId, tenantId), legalEntityCond(bom.legalEntityId, order.legalEntityId ?? null), eq(bom.bomCode, order.bomCode)));
      if (!bomRow) throw new BadRequestException({ code: 'VALIDATION_FAILED', message: t('err.bom.notFound', { code: order.bomCode }) });
      const lines = await tx
        .select({
          lineId: bomLine.id,
          lineNo: bomLine.lineNo,
          materialId: bomLine.materialId,
          unitQuantity: bomLine.quantity,
          remark: bomLine.remark,
          materialCode: material.materialCode,
          materialName: material.materialName,
          uomCode: material.uomCode,
          trackingType: material.trackingType,
          materialStatus: material.status,
        })
        .from(bomLine)
        .leftJoin(material, and(eq(bomLine.materialId, material.id), eq(material.tenantId, tenantId)))
        .where(and(eq(bomLine.tenantId, tenantId), eq(bomLine.bomId, bomRow.id)))
        .orderBy(bomLine.lineNo);
      const plannedQty = new Decimal(order.quantity);
      const issuedQty = new Decimal(order.issuedQty ?? '0');
      const remainingQty = Decimal.max(0, plannedQty.minus(issuedQty));
      const result = [];
      for (const line of lines) {
        const required = new Decimal(line.unitQuantity).mul(remainingQty).toDecimalPlaces(6, Decimal.ROUND_HALF_UP);
        let batches: { batchNo: string; quantity: string; expiryDate: string | null }[] = [];
        if (line.trackingType && line.trackingType !== 'NONE' && order.warehouseId) {
          batches = await tx
            .select({ batchNo: inventoryBatch.batchNo, quantity: inventoryBatch.quantity, expiryDate: inventoryBatch.expiryDate })
            .from(inventoryBatch)
            .where(
              and(
                eq(inventoryBatch.tenantId, tenantId),
                eq(inventoryBatch.warehouseId, order.warehouseId),
                eq(inventoryBatch.materialId, line.materialId),
                sql`${inventoryBatch.quantity} > 0`,
              ),
            )
            .orderBy(sql`${inventoryBatch.expiryDate} asc nulls last`, inventoryBatch.batchNo);
        }
        result.push({ ...line, requiredQty: required.toFixed(6), batches });
      }
      let warehouseName: string | null = null;
      if (order.warehouseId) {
        const [wh] = await tx
          .select({ warehouseName: warehouse.warehouseName })
          .from(warehouse)
          .where(and(eq(warehouse.tenantId, tenantId), eq(warehouse.id, order.warehouseId)));
        warehouseName = wh?.warehouseName ?? null;
      }
      return {
        order: {
          id: order.id,
          productionNo: order.productionNo,
          productName: order.productName,
          bomCode: order.bomCode,
          quantity: order.quantity,
          issuedQty: issuedQty.toFixed(6),
          remainingQty: remainingQty.toFixed(6),
          status: order.status,
        },
        bom: { id: bomRow.id, bomCode: bomRow.bomCode, productName: bomRow.productName, status: bomRow.status },
        warehouseId: order.warehouseId,
        warehouseName,
        lines: result,
      };
    });
  }

  async issueProductionOrder(
    tenantId: string,
    actorId: string,
    id: string,
    input: ProductionOrderIssueInput,
    meta: ExtendedRequestMeta,
    legalEntityId?: string | null,
  ) {
    return withTenant(this.database, tenantId, async (tx) => {
      const [order] = await tx
        .select()
        .from(productionOrder)
        .where(and(eq(productionOrder.tenantId, tenantId), legalEntityCond(productionOrder.legalEntityId, legalEntityId), eq(productionOrder.id, id)))
        .for('update');
      if (!order) throw new NotFoundException({ code: 'SYSTEM_NOT_FOUND', message: t('err.the-production-order-does-not-exist') });
      if (order.status !== 'PLANNED' && order.status !== 'IN_PROGRESS') {
        throw new BadRequestException({ code: 'VALIDATION_FAILED', message: t('err.only-a-planned-production-order-can-issue-mate') });
      }
      if (!order.bomCode) throw new BadRequestException({ code: 'VALIDATION_FAILED', message: t('err.the-order-has-no-bom-so-materials-cannot-be-is') });
      if (!order.warehouseId) {
        throw new BadRequestException({ code: 'VALIDATION_FAILED', message: t('err.the-order-has-no-production-warehouse-so-mater') });
      }
      const orderQty = new Decimal(order.quantity);
      if (orderQty.lte(0)) {
        throw new BadRequestException({ code: 'VALIDATION_FAILED', message: t('err.the-planned-quantity-must-be-greater-than-0') });
      }
      // 分次领料：本次领料对应的产量基准缺省为剩余未领数量，累计不得超过计划数量。
      const issuedSoFar = new Decimal(order.issuedQty ?? '0');
      const remaining = orderQty.minus(issuedSoFar);
      const issueBasis = input.quantity ? new Decimal(input.quantity) : remaining;
      if (issueBasis.lte(0) || issueBasis.gt(remaining)) {
        throw new BadRequestException({
          code: 'VALIDATION_FAILED',
          message: t('err.production.issueExceedsRemaining', { remaining: remaining.toFixed(6) }),
        });
      }
      const [bomRow] = await tx.select().from(bom)
        .where(and(eq(bom.tenantId, tenantId), legalEntityCond(bom.legalEntityId, order.legalEntityId ?? null), eq(bom.bomCode, order.bomCode)));
      if (!bomRow) throw new BadRequestException({ code: 'VALIDATION_FAILED', message: t('err.bom.notFound', { code: order.bomCode }) });
      if (bomRow.status !== 'ACTIVE') {
        throw new BadRequestException({ code: 'VALIDATION_FAILED', message: t('err.the-bom-is-not-active-or-is-disabled-so-materi') });
      }
      const lines = await tx
        .select()
        .from(bomLine)
        .where(and(eq(bomLine.tenantId, tenantId), eq(bomLine.bomId, bomRow.id)))
        .orderBy(bomLine.lineNo);
      if (lines.length === 0) {
        throw new BadRequestException({ code: 'VALIDATION_FAILED', message: t('err.the-bom-has-no-material-lines-maintain-the-bom') });
      }
      const batchByMaterial = new Map<string, string>();
      for (const batch of input.batches ?? []) {
        const no = (batch.batchNo ?? '').trim();
        if (no) batchByMaterial.set(batch.materialId, no);
      }
      const businessDate = input.businessDate || new Date().toISOString().slice(0, 10);
      // 领料成本按出库前的移动加权平均成本计算，避免把本次出库计入自身成本。
      const avgCosts = await this.inventory.averageCostsInTx(
        tx,
        tenantId,
        order.warehouseId,
        lines.map((line) => line.materialId),
      );
      let materialCost = new Decimal(0);
      for (const line of lines) {
        const requiredQty = new Decimal(line.quantity).mul(issueBasis).toDecimalPlaces(6, Decimal.ROUND_HALF_UP);
        if (requiredQty.lte(0)) {
          throw new BadRequestException({ code: 'VALIDATION_FAILED', message: t('err.the-bom-material-usage-must-be-greater-than-0') });
        }
        const unitCost = avgCosts.get(line.materialId) ?? new Decimal(0);
        materialCost = materialCost.plus(requiredQty.mul(unitCost).toDecimalPlaces(6, Decimal.ROUND_HALF_UP));
        await this.inventory.postMovementInTx(
          tx,
          tenantId,
          actorId,
          {
            warehouseId: order.warehouseId,
            materialId: line.materialId,
            direction: 'OUT',
            quantity: requiredQty.toFixed(6),
            businessType: 'PRODUCTION_ISSUE',
            businessDate,
            batchNo: batchByMaterial.get(line.materialId),
            sourceType: 'PRODUCTION_ISSUE',
            sourceId: order.id,
            remark: input.remark?.trim() || `生产领料 ${order.productionNo}`,
          },
          meta,
        );
      }
      const cost = materialCost.toDecimalPlaces(6, Decimal.ROUND_HALF_UP);
      if (cost.gt(0)) {
        await postAutoJournal(tx, tenantId, order.legalEntityId ?? null, {
          voucherDate: businessDate,
          description: `生产领料 ${order.productionNo}`,
          sourceType: 'PRODUCTION_ISSUE',
          sourceId: order.id,
          sourceNo: order.productionNo,
          createdBy: actorId,
          lines: [
            { accountCode: PRODUCTION_COST_CODE, summary: `生产领料 ${order.productionNo}`, debit: cost.toFixed(6) },
            { accountCode: RAW_MATERIAL_CODE, summary: `生产领料 ${order.productionNo}`, credit: cost.toFixed(6) },
          ],
        });
      } else {
        await assertOpenPeriod(tx, tenantId, businessDate, order.legalEntityId ?? null);
      }
      const totalMaterialCost = new Decimal(order.materialCost ?? '0').plus(cost).toDecimalPlaces(6, Decimal.ROUND_HALF_UP);
      const [updated] = await tx
        .update(productionOrder)
        .set({
          status: 'IN_PROGRESS',
          issuedQty: issuedSoFar.plus(issueBasis).toDecimalPlaces(6, Decimal.ROUND_HALF_UP).toFixed(6),
          materialCost: totalMaterialCost.toFixed(6),
          issuedAt: new Date(),
          issuedBy: actorId,
          updatedAt: new Date(),
        })
        .where(and(eq(productionOrder.tenantId, tenantId), eq(productionOrder.id, id)))
        .returning();
      await this.audit.record(tx, {
        tenantId,
        userId: actorId,
        action: 'extended.production-orders.issue',
        resourceType: 'production-orders',
        resourceId: id,
        payload: {
          productionNo: order.productionNo,
          lineCount: lines.length,
          businessDate,
          issueQuantity: issueBasis.toFixed(6),
          issuedQty: issuedSoFar.plus(issueBasis).toFixed(6),
          materialCost: cost.toFixed(6),
          totalMaterialCost: totalMaterialCost.toFixed(6),
        },
        ...meta,
      });
      return {
        order: updated,
        issuedLineCount: lines.length,
        issueQuantity: issueBasis.toFixed(6),
        materialCost: cost.toFixed(6),
        totalMaterialCost: totalMaterialCost.toFixed(6),
      };
    });
  }

  async completeProductionOrder(
    tenantId: string,
    actorId: string,
    id: string,
    input: ProductionOrderCompleteInput,
    meta: ExtendedRequestMeta,
    legalEntityId?: string | null,
  ) {
    return withTenant(this.database, tenantId, async (tx) => {
      const [order] = await tx
        .select()
        .from(productionOrder)
        .where(and(eq(productionOrder.tenantId, tenantId), legalEntityCond(productionOrder.legalEntityId, legalEntityId), eq(productionOrder.id, id)))
        .for('update');
      if (!order) throw new NotFoundException({ code: 'SYSTEM_NOT_FOUND', message: t('err.the-production-order-does-not-exist') });
      if (order.status === 'COMPLETED') {
        throw new BadRequestException({ code: 'VALIDATION_FAILED', message: t('err.the-production-order-was-already-completed-and') });
      }
      if (order.status !== 'IN_PROGRESS') {
        throw new BadRequestException({ code: 'VALIDATION_FAILED', message: t('err.only-a-production-order-in-production-can-be-c') });
      }
      if (!order.materialId) {
        throw new BadRequestException({ code: 'VALIDATION_FAILED', message: t('err.the-order-has-no-finished-material-so-completi') });
      }
      if (!order.warehouseId) {
        throw new BadRequestException({ code: 'VALIDATION_FAILED', message: t('err.the-order-has-no-production-warehouse-so-compl') });
      }
      const qty = new Decimal(input.quantity).toFixed(6);
      const businessDate = input.businessDate || new Date().toISOString().slice(0, 10);
      // 完工成本按累计完工数量分摊全部已发生成本（材料 + 人工 + 制造费用），
      // 本次结转 = 累计应分摊 − 已分摊；未完工部分留在生产成本（在产品）。
      const totalCost = new Decimal(order.materialCost ?? '0')
        .plus(new Decimal(order.laborCost ?? '0'))
        .plus(new Decimal(order.overheadCost ?? '0'))
        .plus(new Decimal(order.reworkCost ?? '0'));
      const planned = new Decimal(order.quantity);
      const completedBefore = new Decimal(order.completedQty ?? '0');
      const completed = new Decimal(qty);
      const cumulativeQty = completedBefore.plus(completed);
      if (cumulativeQty.gt(planned)) {
        throw new BadRequestException({
          code: 'VALIDATION_FAILED',
          message: t('err.production.completeExceedsPlanned', { remaining: planned.minus(completedBefore).toFixed(6) }),
        });
      }
      const closing = input.final === true || cumulativeQty.eq(planned);
      const allocatedBefore = new Decimal(order.completedCost ?? '0');
      let cumulativeCost = planned.gt(0)
        ? totalCost.mul(cumulativeQty).div(planned).toDecimalPlaces(6, Decimal.ROUND_HALF_UP)
        : new Decimal(0);
      if (cumulativeCost.gt(totalCost)) cumulativeCost = totalCost;
      // 强制结案时把剩余成本一并结转，避免生产成本长期挂账。
      if (closing) cumulativeCost = totalCost;
      let completedCost = cumulativeCost.minus(allocatedBefore);
      if (completedCost.lt(0)) completedCost = new Decimal(0);
      const outputRows = await tx.select().from(productionOutput)
        .where(and(eq(productionOutput.tenantId, tenantId), eq(productionOutput.productionOrderId, id)));
      if (outputRows.length > 0 && !closing) {
        throw new BadRequestException({ code: 'VALIDATION_FAILED', message: t('err.production.outputsOnlyOnClosing') });
      }
      const outputCost = outputRows.reduce((sum, row) => sum.plus(new Decimal(row.allocatedCost ?? '0')), new Decimal(0));
      if (outputCost.gt(completedCost)) {
        throw new BadRequestException({ code: 'VALIDATION_FAILED', message: t('err.production.outputsCostExceeds') });
      }
      const mainCompletedCost = completedCost.minus(outputCost);
      const unitCost = completed.gt(0)
        ? mainCompletedCost.div(completed).toDecimalPlaces(6, Decimal.ROUND_HALF_UP)
        : new Decimal(0);
      await this.inventory.postMovementInTx(
        tx,
        tenantId,
        actorId,
        {
          warehouseId: order.warehouseId,
          materialId: order.materialId,
          direction: 'IN',
          quantity: qty,
          unitCost: unitCost.toFixed(6),
          businessType: 'PRODUCTION_IN',
          businessDate,
          batchNo: input.batchNo?.trim() || undefined,
          expiryDate: input.expiryDate || undefined,
          sourceType: 'PRODUCTION_COMPLETE',
          sourceId: order.id,
          remark: input.remark?.trim() || `生产完工入库 ${order.productionNo}`,
        },
        meta,
      );
      for (const output of outputRows) {
        if (!output.materialId) continue;
        const outputQty = new Decimal(output.quantity);
        const outputUnitCost = outputQty.gt(0)
          ? new Decimal(output.allocatedCost).div(outputQty).toDecimalPlaces(6, Decimal.ROUND_HALF_UP)
          : new Decimal(0);
        await this.inventory.postMovementInTx(
          tx,
          tenantId,
          actorId,
          {
            warehouseId: order.warehouseId,
            materialId: output.materialId,
            direction: 'IN',
            quantity: outputQty.toFixed(6),
            unitCost: outputUnitCost.toFixed(6),
            businessType: 'PRODUCTION_IN',
            businessDate,
            sourceType: 'PRODUCTION_COMPLETE',
            sourceId: order.id,
            remark: `联产品/副产品入库 ${output.productName}`,
          },
          meta,
        );
      }
      if (completedCost.gt(0)) {
        await postAutoJournal(tx, tenantId, order.legalEntityId ?? null, {
          voucherDate: businessDate,
          description: `生产完工入库 ${order.productionNo}`,
          sourceType: 'PRODUCTION_COMPLETE',
          sourceId: order.id,
          sourceNo: order.productionNo,
          createdBy: actorId,
          lines: [
            { accountCode: FINISHED_GOODS_CODE, summary: `生产完工入库 ${order.productionNo}`, debit: completedCost.toFixed(6) },
            { accountCode: PRODUCTION_COST_CODE, summary: `生产完工入库 ${order.productionNo}`, credit: completedCost.toFixed(6) },
          ],
        });
      } else {
        await assertOpenPeriod(tx, tenantId, businessDate, order.legalEntityId ?? null);
      }
      const averageUnitCost = cumulativeQty.gt(0)
        ? cumulativeCost.div(cumulativeQty).toDecimalPlaces(6, Decimal.ROUND_HALF_UP)
        : new Decimal(0);
      const [updated] = await tx
        .update(productionOrder)
        .set({
          status: closing ? 'COMPLETED' : 'IN_PROGRESS',
          completedQty: cumulativeQty.toFixed(6),
          completedCost: cumulativeCost.toFixed(6),
          unitCost: averageUnitCost.toFixed(6),
          completedAt: closing ? new Date() : order.completedAt,
          completedBy: closing ? actorId : order.completedBy,
          updatedAt: new Date(),
        })
        .where(and(eq(productionOrder.tenantId, tenantId), eq(productionOrder.id, id)))
        .returning();
      await this.audit.record(tx, {
        tenantId,
        userId: actorId,
        action: 'extended.production-orders.complete',
        resourceType: 'production-orders',
        resourceId: id,
        payload: {
          productionNo: order.productionNo,
          quantity: qty,
          cumulativeQty: cumulativeQty.toFixed(6),
          businessDate,
          completedCost: completedCost.toFixed(6),
          cumulativeCost: cumulativeCost.toFixed(6),
          unitCost: unitCost.toFixed(6),
          reworkCost: new Decimal(order.reworkCost ?? '0').toFixed(6),
          outputCost: outputCost.toFixed(6),
          closed: closing,
        },
        ...meta,
      });
      return {
        order: updated,
        completedCost: completedCost.toFixed(6),
        mainCompletedCost: mainCompletedCost.toFixed(6),
        outputCost: outputCost.toFixed(6),
        outputs: outputRows.map((row) => ({
          id: row.id, outputType: row.outputType, productName: row.productName,
          quantity: row.quantity, allocatedCost: row.allocatedCost,
        })),
        unitCost: unitCost.toFixed(6),
        cumulativeQty: cumulativeQty.toFixed(6),
        cumulativeCost: cumulativeCost.toFixed(6),
        closed: closing,
      };
    });
  }

  /**
   * 归集人工与制造费用：借生产成本，贷应付职工薪酬 / 其他应付款；可多次累加，
   * 后续完工按累计完工数量把全部已发生成本分摊进产成品。
   */
  async recordProductionCost(
    tenantId: string,
    actorId: string,
    id: string,
    input: { laborCost?: string; overheadCost?: string; businessDate?: string; remark?: string },
    meta: ExtendedRequestMeta,
    legalEntityId?: string | null,
  ) {
    return withTenant(this.database, tenantId, async (tx) => {
      const [order] = await tx
        .select()
        .from(productionOrder)
        .where(and(eq(productionOrder.tenantId, tenantId), legalEntityCond(productionOrder.legalEntityId, legalEntityId), eq(productionOrder.id, id)))
        .for('update');
      if (!order) throw new NotFoundException({ code: 'SYSTEM_NOT_FOUND', message: t('err.the-production-order-does-not-exist') });
      if (order.status !== 'IN_PROGRESS') {
        throw new BadRequestException({ code: 'VALIDATION_FAILED', message: t('err.production.costOnlyInProgress') });
      }
      const labor = new Decimal(input.laborCost || '0').toDecimalPlaces(6, Decimal.ROUND_HALF_UP);
      const overhead = new Decimal(input.overheadCost || '0').toDecimalPlaces(6, Decimal.ROUND_HALF_UP);
      if (labor.lt(0) || overhead.lt(0) || labor.plus(overhead).lte(0)) {
        throw new BadRequestException({ code: 'VALIDATION_FAILED', message: t('err.production.costAmountRequired') });
      }
      const businessDate = input.businessDate || new Date().toISOString().slice(0, 10);
      const lines: AutoJournalLine[] = [];
      if (labor.gt(0)) {
        lines.push({ accountCode: PRODUCTION_COST_CODE, summary: `生产人工 ${order.productionNo}`, debit: labor.toFixed(6) });
        lines.push({ accountCode: PAYROLL_PAYABLE_CODE, summary: `生产人工 ${order.productionNo}`, credit: labor.toFixed(6) });
      }
      if (overhead.gt(0)) {
        lines.push({ accountCode: PRODUCTION_COST_CODE, summary: `制造费用 ${order.productionNo}`, debit: overhead.toFixed(6) });
        lines.push({ accountCode: OTHER_PAYABLE_CODE, summary: `制造费用 ${order.productionNo}`, credit: overhead.toFixed(6) });
      }
      const entryId = await postAutoJournal(tx, tenantId, order.legalEntityId ?? null, {
        voucherDate: businessDate,
        description: input.remark?.trim() || `生产费用归集 ${order.productionNo}`,
        sourceType: PRODUCTION_COST_SOURCE,
        sourceId: order.id,
        sourceNo: order.productionNo,
        createdBy: actorId,
        lines,
      });
      const totalLabor = new Decimal(order.laborCost ?? '0').plus(labor).toDecimalPlaces(6, Decimal.ROUND_HALF_UP);
      const totalOverhead = new Decimal(order.overheadCost ?? '0').plus(overhead).toDecimalPlaces(6, Decimal.ROUND_HALF_UP);
      const [updated] = await tx
        .update(productionOrder)
        .set({
          laborCost: totalLabor.toFixed(6),
          overheadCost: totalOverhead.toFixed(6),
          updatedAt: new Date(),
        })
        .where(and(eq(productionOrder.tenantId, tenantId), eq(productionOrder.id, id)))
        .returning();
      const [entry] = await tx.select({ voucherNo: journalEntry.voucherNo }).from(journalEntry)
        .where(and(eq(journalEntry.tenantId, tenantId), eq(journalEntry.id, entryId)));
      await this.audit.record(tx, {
        tenantId,
        userId: actorId,
        action: 'extended.production-orders.cost',
        resourceType: 'production-orders',
        resourceId: id,
        payload: {
          productionNo: order.productionNo,
          businessDate,
          laborCost: labor.toFixed(6),
          overheadCost: overhead.toFixed(6),
          voucherNo: entry?.voucherNo ?? null,
        },
        ...meta,
      });
      return {
        order: updated,
        entryId,
        voucherNo: entry?.voucherNo ?? '',
        laborCost: totalLabor.toFixed(6),
        overheadCost: totalOverhead.toFixed(6),
      };
    });
  }

  /**
   * 质检处置：PASS / CONCESSION 按合格数量办理质检入库并生成暂估应付凭证，
   * 不合格数量不入库；FAIL 整批不入库，仅关闭质检单。每张质检单只能处置一次。
   */
  async disposeInspection(
    tenantId: string,
    actorId: string,
    id: string,
    input: InspectionDispositionInput,
    meta: ExtendedRequestMeta,
    legalEntityId?: string | null,
  ) {
    return withTenant(this.database, tenantId, async (tx) => {
      const [inspection] = await tx
        .select()
        .from(qualityInspection)
        .where(and(
          eq(qualityInspection.tenantId, tenantId),
          legalEntityCond(qualityInspection.legalEntityId, legalEntityId),
          eq(qualityInspection.id, id),
        ))
        .for('update');
      if (!inspection) throw new NotFoundException({ code: 'SYSTEM_NOT_FOUND', message: t('err.inspection.notFound') });
      if (inspection.postedAt) {
        throw new ConflictException({ code: 'CONFLICT_DUPLICATE', message: t('err.inspection.alreadyDisposed', { no: inspection.inspectionNo }) });
      }
      if (inspection.result === 'PENDING') {
        throw new BadRequestException({ code: 'VALIDATION_FAILED', message: t('err.inspection.pendingResult') });
      }
      const materialId = inspection.materialId;
      const warehouseId = inspection.warehouseId;
      if (!materialId) {
        throw new BadRequestException({ code: 'VALIDATION_FAILED', message: t('err.inspection.materialRequired') });
      }
      if (!warehouseId) {
        throw new BadRequestException({ code: 'VALIDATION_FAILED', message: t('err.inspection.warehouseRequired') });
      }
      const [mat] = await tx.select().from(material)
        .where(and(eq(material.tenantId, tenantId), eq(material.id, materialId)));
      if (!mat || mat.status !== 'ACTIVE' || mat.materialType === 'SERVICE') {
        throw new BadRequestException({ code: 'VALIDATION_FAILED', message: t('err.inspection.materialInvalid') });
      }
      const [wh] = await tx.select().from(warehouse)
        .where(and(eq(warehouse.tenantId, tenantId), eq(warehouse.id, warehouseId)));
      if (!wh || wh.status !== 'ACTIVE') {
        throw new BadRequestException({ code: 'VALIDATION_FAILED', message: t('err.inspection.warehouseInvalid') });
      }
      const quantity = new Decimal(inspection.quantity);
      const qualified = new Decimal(inspection.qualifiedQty);
      if (qualified.gt(quantity)) {
        throw new BadRequestException({ code: 'VALIDATION_FAILED', message: t('err.inspection.qualifiedExceedsQuantity') });
      }
      const failed = inspection.result === 'FAIL';
      if (failed && qualified.gt(0)) {
        throw new BadRequestException({ code: 'VALIDATION_FAILED', message: t('err.inspection.failNoQualified') });
      }
      if (!failed && qualified.lte(0)) {
        throw new BadRequestException({ code: 'VALIDATION_FAILED', message: t('err.inspection.passRequiresQualified') });
      }
      const stockInQty = failed ? new Decimal(0) : qualified;
      const rejectedQty = quantity.minus(qualified);
      const businessDate = input.dispositionDate || inspection.inspectedDate || new Date().toISOString().slice(0, 10);
      const unitCost = new Decimal(input.unitCost || (stockInQty.gt(0) ? mat.standardPrice : '0'))
        .toDecimalPlaces(6, Decimal.ROUND_HALF_UP);
      const inventoryAmount = stockInQty.mul(unitCost).toDecimalPlaces(6, Decimal.ROUND_HALF_UP);
      let transactionId: string | null = null;
      let entryId: string | null = null;
      if (stockInQty.gt(0)) {
        const moved = await this.inventory.postMovementInTx(
          tx,
          tenantId,
          actorId,
          {
            warehouseId,
            materialId,
            direction: 'IN',
            quantity: stockInQty.toFixed(6),
            businessType: 'QUALITY_IN',
            unitCost: unitCost.toFixed(6),
            businessDate,
            batchNo: inspection.batchNo ?? undefined,
            sourceType: QUALITY_INSPECTION_SOURCE,
            sourceId: inspection.id,
            remark: input.remark?.trim() || `质检入库 ${inspection.inspectionNo}`,
          },
          meta,
        );
        transactionId = moved.transaction.id;
        if (inventoryAmount.gt(0)) {
          const inventoryAccount = mat.materialType === 'FINISHED' ? FINISHED_GOODS_CODE : RAW_MATERIAL_CODE;
          entryId = await postAutoJournal(tx, tenantId, inspection.legalEntityId ?? null, {
            voucherDate: businessDate,
            description: `质检入库 ${inspection.inspectionNo}`,
            sourceType: QUALITY_INSPECTION_SOURCE,
            sourceId: inspection.id,
            sourceNo: inspection.inspectionNo,
            createdBy: actorId,
            lines: [
              { accountCode: inventoryAccount, summary: `质检入库 ${inspection.inspectionNo}`, debit: inventoryAmount.toFixed(6) },
              { accountCode: ACCOUNTS_PAYABLE_CODE, summary: `质检暂估应付 ${inspection.inspectionNo}`, credit: inventoryAmount.toFixed(6) },
            ],
          });
        } else {
          await assertOpenPeriod(tx, tenantId, businessDate, inspection.legalEntityId ?? null);
        }
      }
      const now = new Date();
      const [updated] = await tx
        .update(qualityInspection)
        .set({
          dispositionDate: businessDate,
          postedAt: now,
          postedBy: actorId,
          stockTxId: transactionId,
          entryId,
          updatedAt: now,
        })
        .where(and(eq(qualityInspection.tenantId, tenantId), eq(qualityInspection.id, id)))
        .returning();
      const [entry] = entryId
        ? await tx.select({ voucherNo: journalEntry.voucherNo }).from(journalEntry)
          .where(and(eq(journalEntry.tenantId, tenantId), eq(journalEntry.id, entryId)))
        : [];
      await this.audit.record(tx, {
        tenantId,
        userId: actorId,
        action: 'extended.inspections.dispose',
        resourceType: 'inspections',
        resourceId: id,
        payload: {
          inspectionNo: inspection.inspectionNo,
          result: inspection.result,
          quantity: quantity.toFixed(6),
          qualifiedQty: qualified.toFixed(6),
          rejectedQty: rejectedQty.toFixed(6),
          stockInQty: stockInQty.toFixed(6),
          unitCost: unitCost.toFixed(6),
          inventoryAmount: inventoryAmount.toFixed(6),
          businessDate,
          transactionId,
          voucherNo: entry?.voucherNo ?? null,
        },
        ...meta,
      });
      return {
        inspection: updated,
        qualifiedQty: qualified.toFixed(6),
        rejectedQty: rejectedQty.toFixed(6),
        stockInQty: stockInQty.toFixed(6),
        unitCost: unitCost.toFixed(6),
        inventoryAmount: inventoryAmount.toFixed(6),
        transactionId,
        entryId,
        voucherNo: entry?.voucherNo ?? '',
      };
    });
  }
}

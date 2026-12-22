import { BadRequestException, ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import type { BomLinesReplaceInput, ProductionOrderCompleteInput, ProductionOrderIssueInput } from '@nexus/shared';
import { and, desc, eq, ilike, inArray, or, sql } from 'drizzle-orm';
import { Decimal } from 'decimal.js';
import type { PageQuery } from '../../common/pagination';
import { isUniqueViolation } from '../../common/zod';
import type { Database } from '../../db/client';
import {
  assetDepreciationPosting,
  bom,
  bomLine,
  budget,
  contract,
  crmActivity,
  crmLead,
  crmOpportunity,
  customFieldValue,
  ecOrder,
  employee,
  fixedAsset,
  inventoryBatch,
  journalEntry,
  material,
  productionOrder,
  project,
  qualityInspection,
  retailStore,
  warehouse,
} from '../../db/schema';
import { withTenant } from '../../db/tenant-tx';
import { InventoryService } from '../inventory/inventory.service';
import {
  ACCUMULATED_DEPRECIATION_CODE,
  DEPRECIATION_EXPENSE_CODE,
  FINISHED_GOODS_CODE,
  PRODUCTION_COST_CODE,
  RAW_MATERIAL_CODE,
  postAutoJournal,
} from '../finance/ledger-posting';
import { AuditService } from '../platform/audit.service';
import { DATABASE } from '../platform/database.token';
import { t } from '../../common/i18n';

export interface ExtendedRequestMeta {
  requestId?: string | null;
  clientIp?: string | null;
}

/** 直线法、无残值：购入次月起计提，累计折旧封顶原值。 */
function monthsUsedAt(
  asset: { purchaseDate: string | null; usefulLifeMonths: number },
  year: number,
  month: number,
): number {
  if (!asset.purchaseDate || asset.usefulLifeMonths <= 0) return 0;
  const [purchaseYear, purchaseMonth] = asset.purchaseDate.split('-').map(Number);
  const elapsed = (year * 12 + month) - (purchaseYear * 12 + purchaseMonth);
  return Math.max(0, Math.min(asset.usefulLifeMonths, elapsed));
}

export const DEPRECIATION_METHODS = ['STRAIGHT_LINE', 'DOUBLE_DECLINING', 'SUM_OF_YEARS_DIGITS'] as const;
export type DepreciationMethod = (typeof DEPRECIATION_METHODS)[number];

interface DepreciableAsset {
  purchaseDate: string | null;
  usefulLifeMonths: number;
  originalValue: string;
  residualValue?: string | null;
  depreciationMethod?: string | null;
}

/** 可折旧基数 = 原值 − 残值，不为负。 */
function depreciableBase(asset: DepreciableAsset): Decimal {
  const base = new Decimal(asset.originalValue).minus(new Decimal(asset.residualValue ?? 0));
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
      s('inspectionNo', true, 50), e('inspectionType', ['IQC', 'FQC', 'OQC'], 'IQC'), s('materialName', false, 200),
      s('batchNo', false, 100), dec('quantity'), dec('qualifiedQty'),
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

  async assetDepreciation(tenantId: string, asOf?: string) {
    const period = asOf ?? new Date().toISOString().slice(0, 7);
    const [year, month] = period.split('-').map(Number);
    return withTenant(this.database, tenantId, async (tx) => {
      const assets = await tx.select().from(fixedAsset).where(eq(fixedAsset.tenantId, tenantId)).orderBy(fixedAsset.assetCode);
      const items = assets.map((asset) => {
        const original = new Decimal(asset.originalValue);
        const life = asset.usefulLifeMonths;
        const monthsUsed = monthsUsedAt(asset, year, month);
        const base = depreciableBase(asset);
        const accumulated = accumulatedDepreciation(asset, year, month);
        // 本期应计提 = 截至本月末累计 − 截至上月末累计（month 传 0 即上年 12 月）
        const monthly = accumulated.minus(accumulatedDepreciation(asset, year, month - 1));
        const net = original.minus(accumulated);
        return {
          id: asset.id, assetCode: asset.assetCode, assetName: asset.assetName, category: asset.category,
          status: asset.status, originalValue: original.toFixed(6), purchaseDate: asset.purchaseDate,
          usefulLifeMonths: life, monthsUsed,
          residualValue: new Decimal(asset.residualValue ?? 0).toFixed(6),
          depreciationMethod: asset.depreciationMethod ?? 'STRAIGHT_LINE',
          depreciableBase: base.toFixed(6),
          monthlyDepreciation: monthly.toFixed(6),
          accumulatedDepreciation: accumulated.toFixed(6),
          netValue: net.toFixed(6),
        };
      });
      const sum = (pick: (item: (typeof items)[number]) => string) =>
        items.reduce((total, item) => total.plus(pick(item)), new Decimal(0)).toFixed(6);
      const postings = await tx.select().from(assetDepreciationPosting)
        .where(eq(assetDepreciationPosting.tenantId, tenantId));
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
    const [year, month] = period.split('-').map(Number);
    const prevYear = month === 1 ? year - 1 : year;
    const prevMonth = month === 1 ? 12 : month - 1;
    return withTenant(this.database, tenantId, async (tx) => {
      const [existing] = await tx.select().from(assetDepreciationPosting)
        .where(and(eq(assetDepreciationPosting.tenantId, tenantId), eq(assetDepreciationPosting.period, period)));
      if (existing) throw new ConflictException({
        code: 'CONFLICT_DUPLICATE',
        message: `期间 ${period} 已生成折旧凭证，不能重复入账`,
      });
      const assets = await tx.select().from(fixedAsset)
        .where(and(eq(fixedAsset.tenantId, tenantId), eq(fixedAsset.status, 'IN_USE')))
        .orderBy(fixedAsset.assetCode);
      let total = new Decimal(0);
      let assetCount = 0;
      for (const asset of assets) {
        const incremental = accumulatedDepreciation(asset, year, month)
          .minus(accumulatedDepreciation(asset, prevYear, prevMonth));
        if (incremental.lte(0)) continue;
        total = total.plus(incremental);
        assetCount += 1;
      }
      if (assetCount === 0 || total.lte(0)) throw new BadRequestException({
        code: 'VALIDATION_FAILED',
        message: `期间 ${period} 没有应计提的固定资产折旧`,
      });
      const entryId = await postAutoJournal(tx, tenantId, legalEntityId, {
        voucherDate: periodEndDate(period),
        description: `${period} 固定资产折旧计提`,
        sourceType: 'ASSET_DEPRECIATION',
        sourceNo: period,
        createdBy: actorId,
        lines: [
          { accountCode: DEPRECIATION_EXPENSE_CODE, summary: `计提 ${assetCount} 项固定资产折旧`, debit: total.toFixed(6) },
          { accountCode: ACCUMULATED_DEPRECIATION_CODE, summary: `计提 ${assetCount} 项固定资产折旧`, credit: total.toFixed(6) },
        ],
      });
      await tx.insert(assetDepreciationPosting).values({
        tenantId, period, entryId, totalAmount: total.toFixed(6), assetCount, createdBy: actorId,
      });
      const [entry] = await tx.select({ voucherNo: journalEntry.voucherNo }).from(journalEntry)
        .where(and(eq(journalEntry.tenantId, tenantId), eq(journalEntry.id, entryId)));
      await this.audit.record(tx, {
        tenantId,
        userId: actorId,
        action: 'asset.depreciation.post',
        resourceType: 'fixed_asset',
        resourceId: entryId,
        payload: { period, voucherNo: entry?.voucherNo ?? null, totalAmount: total.toFixed(6), assetCount },
        ...meta,
      });
      return {
        period,
        entryId,
        voucherNo: entry?.voucherNo ?? '',
        totalAmount: total.toFixed(6),
        assetCount,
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

  async list(entity: string, tenantId: string, query: PageQuery & { status?: string }) {
    const def = this.def(entity);
    const table = def.table;
    return withTenant(this.database, tenantId, async (tx) => {
      const conditions: unknown[] = [eq(table.tenantId, tenantId)];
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
      if (def.key === 'production-orders' && items.length) {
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
          item.materialName = m?.materialName ?? null;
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
      return { items, total: countRows[0]?.count ?? 0, page: query.page, size: query.size };
    });
  }

  async create(entity: string, tenantId: string, actorId: string, input: Record<string, unknown>, meta: ExtendedRequestMeta) {
    const def = this.def(entity);
    const values = this.normalize(def, input, false);
    for (const f of def.fields) {
      if (values[f.name] === undefined && f.default !== undefined) values[f.name] = f.default;
    }
    if (def.key === 'production-orders' && values.status !== 'PLANNED') {
      throw new BadRequestException({ code: 'VALIDATION_FAILED', message: t('err.a-new-production-order-can-only-be-in-planned-') });
    }
    try {
      return await withTenant(this.database, tenantId, async (tx) => {
        if (def.key === 'production-orders') await this.validateProductionOrderRefs(tx, tenantId, values);
        if (def.key === 'assets') this.validateAssetValues(values);
        const inserted = (await tx.insert(def.table).values({ ...values, tenantId }).returning()) as Record<string, any>[];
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

  async update(entity: string, tenantId: string, actorId: string, id: string, input: Record<string, unknown>, meta: ExtendedRequestMeta) {
    const def = this.def(entity);
    const values = this.normalize(def, input, true);
    return withTenant(this.database, tenantId, async (tx) => {
      if (def.key === 'production-orders') {
        const [current] = await tx
          .select()
          .from(productionOrder)
          .where(and(eq(productionOrder.tenantId, tenantId), eq(productionOrder.id, id)))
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
      if (def.key === 'assets' && values.residualValue !== undefined) {
        const [current] = await tx
          .select()
          .from(fixedAsset)
          .where(and(eq(fixedAsset.tenantId, tenantId), eq(fixedAsset.id, id)))
          .for('update');
        if (!current) throw new NotFoundException({ code: 'SYSTEM_NOT_FOUND', message: t('err.the-record-does-not-exist') });
        this.validateAssetValues({
          residualValue: values.residualValue,
          originalValue: values.originalValue ?? current.originalValue,
        });
      }
      const updated = (await tx
        .update(def.table)
        .set({ ...values, updatedAt: new Date() })
        .where(and(eq(def.table.tenantId, tenantId), eq(def.table.id, id)))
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

  async listBomLines(tenantId: string, bomId: string) {
    return withTenant(this.database, tenantId, async (tx) => {
      const [bomRow] = await tx.select().from(bom).where(and(eq(bom.tenantId, tenantId), eq(bom.id, bomId)));
      if (!bomRow) throw new NotFoundException({ code: 'SYSTEM_NOT_FOUND', message: t('err.the-bom-does-not-exist') });
      const items = await this.loadBomLines(tx, tenantId, bomId);
      return {
        bom: { id: bomRow.id, bomCode: bomRow.bomCode, productName: bomRow.productName, version: bomRow.version, status: bomRow.status },
        items,
      };
    });
  }

  async replaceBomLines(tenantId: string, actorId: string, bomId: string, input: BomLinesReplaceInput, meta: ExtendedRequestMeta) {
    return withTenant(this.database, tenantId, async (tx) => {
      const [bomRow] = await tx
        .select()
        .from(bom)
        .where(and(eq(bom.tenantId, tenantId), eq(bom.id, bomId)))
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

  async productionOrderIssuePreview(tenantId: string, id: string) {
    return withTenant(this.database, tenantId, async (tx) => {
      const [order] = await tx
        .select()
        .from(productionOrder)
        .where(and(eq(productionOrder.tenantId, tenantId), eq(productionOrder.id, id)));
      if (!order) throw new NotFoundException({ code: 'SYSTEM_NOT_FOUND', message: t('err.the-production-order-does-not-exist') });
      if (!order.bomCode) {
        throw new BadRequestException({ code: 'VALIDATION_FAILED', message: t('err.the-order-has-no-bom-so-the-issue-list-cannot-') });
      }
      const [bomRow] = await tx.select().from(bom).where(and(eq(bom.tenantId, tenantId), eq(bom.bomCode, order.bomCode)));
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
      const orderQty = new Decimal(order.quantity);
      const result = [];
      for (const line of lines) {
        const required = new Decimal(line.unitQuantity).mul(orderQty).toDecimalPlaces(6, Decimal.ROUND_HALF_UP);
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
  ) {
    return withTenant(this.database, tenantId, async (tx) => {
      const [order] = await tx
        .select()
        .from(productionOrder)
        .where(and(eq(productionOrder.tenantId, tenantId), eq(productionOrder.id, id)))
        .for('update');
      if (!order) throw new NotFoundException({ code: 'SYSTEM_NOT_FOUND', message: t('err.the-production-order-does-not-exist') });
      if (order.status !== 'PLANNED') {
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
      const [bomRow] = await tx.select().from(bom).where(and(eq(bom.tenantId, tenantId), eq(bom.bomCode, order.bomCode)));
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
        const requiredQty = new Decimal(line.quantity).mul(orderQty).toDecimalPlaces(6, Decimal.ROUND_HALF_UP);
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
      }
      const [updated] = await tx
        .update(productionOrder)
        .set({
          status: 'IN_PROGRESS',
          materialCost: cost.toFixed(6),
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
        payload: { productionNo: order.productionNo, lineCount: lines.length, businessDate, materialCost: cost.toFixed(6) },
        ...meta,
      });
      return { order: updated, issuedLineCount: lines.length, materialCost: cost.toFixed(6) };
    });
  }

  async completeProductionOrder(
    tenantId: string,
    actorId: string,
    id: string,
    input: ProductionOrderCompleteInput,
    meta: ExtendedRequestMeta,
  ) {
    return withTenant(this.database, tenantId, async (tx) => {
      const [order] = await tx
        .select()
        .from(productionOrder)
        .where(and(eq(productionOrder.tenantId, tenantId), eq(productionOrder.id, id)))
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
      // 完工成本按计划数量分摊领料成本，未完工部分留在生产成本（在产品）。
      const materialCost = new Decimal(order.materialCost ?? '0');
      const planned = new Decimal(order.quantity);
      const completed = new Decimal(qty);
      let completedCost = planned.gt(0)
        ? materialCost.mul(completed).div(planned).toDecimalPlaces(6, Decimal.ROUND_HALF_UP)
        : new Decimal(0);
      if (completedCost.gt(materialCost)) completedCost = materialCost;
      const unitCost = completed.gt(0)
        ? completedCost.div(completed).toDecimalPlaces(6, Decimal.ROUND_HALF_UP)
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
      }
      const [updated] = await tx
        .update(productionOrder)
        .set({
          status: 'COMPLETED',
          completedQty: qty,
          completedCost: completedCost.toFixed(6),
          unitCost: unitCost.toFixed(6),
          completedAt: new Date(),
          completedBy: actorId,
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
          businessDate,
          completedCost: completedCost.toFixed(6),
          unitCost: unitCost.toFixed(6),
        },
        ...meta,
      });
      return { order: updated, completedCost: completedCost.toFixed(6), unitCost: unitCost.toFixed(6) };
    });
  }
}

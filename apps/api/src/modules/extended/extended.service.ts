import { BadRequestException, ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { and, desc, eq, ilike, inArray, or, sql } from 'drizzle-orm';
import { Decimal } from 'decimal.js';
import type { PageQuery } from '../../common/pagination';
import { isUniqueViolation } from '../../common/zod';
import type { Database } from '../../db/client';
import {
  bom,
  budget,
  contract,
  crmActivity,
  crmLead,
  crmOpportunity,
  customFieldValue,
  ecOrder,
  employee,
  fixedAsset,
  productionOrder,
  project,
  qualityInspection,
  retailStore,
} from '../../db/schema';
import { withTenant } from '../../db/tenant-tx';
import { AuditService } from '../platform/audit.service';
import { DATABASE } from '../platform/database.token';

export interface ExtendedRequestMeta {
  requestId?: string | null;
  clientIp?: string | null;
}

type FieldType = 'string' | 'decimal' | 'int' | 'date' | 'enum';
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

const e = (name: string, enumValues: string[], defaultValue?: string): FieldDef => ({
  name, type: 'enum', enumValues, ...(defaultValue ? { default: defaultValue } : {}),
});
const s = (name: string, required = false, max = 200): FieldDef => ({ name, type: 'string', required, max });
const dec = (name: string, defaultValue = '0'): FieldDef => ({ name, type: 'decimal', default: defaultValue });
const dt = (name: string): FieldDef => ({ name, type: 'date' });
const int = (name: string, defaultValue = 0): FieldDef => ({ name, type: 'int', default: defaultValue });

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
      int('usefulLifeMonths', 60), dt('purchaseDate'), s('department', false, 100), s('custodian', false, 100),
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
      s('productionNo', true, 50), s('productName', true, 200), s('bomCode', false, 50), dec('quantity'),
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
  if (!def) throw new NotFoundException({ code: 'SYSTEM_NOT_FOUND', message: '未知业务实体' });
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
  ) {}

  async assetDepreciation(tenantId: string, asOf?: string) {
    const period = asOf ?? new Date().toISOString().slice(0, 7);
    const [year, month] = period.split('-').map(Number);
    return withTenant(this.database, tenantId, async (tx) => {
      const assets = await tx.select().from(fixedAsset).where(eq(fixedAsset.tenantId, tenantId)).orderBy(fixedAsset.assetCode);
      const items = assets.map((asset) => {
        const original = new Decimal(asset.originalValue);
        const life = asset.usefulLifeMonths;
        let monthsUsed = 0;
        if (asset.purchaseDate && life > 0) {
          const [purchaseYear, purchaseMonth] = asset.purchaseDate.split('-').map(Number);
          const elapsed = (year * 12 + month) - (purchaseYear * 12 + purchaseMonth);
          monthsUsed = Math.max(0, Math.min(life, elapsed));
        }
        const monthly = life > 0 ? original.div(life).toDecimalPlaces(6) : new Decimal(0);
        const rawAccumulated = monthly.mul(monthsUsed);
        const accumulated = (rawAccumulated.gt(original) ? original : rawAccumulated).toDecimalPlaces(6);
        const net = original.minus(accumulated);
        return {
          id: asset.id, assetCode: asset.assetCode, assetName: asset.assetName, category: asset.category,
          status: asset.status, originalValue: original.toFixed(6), purchaseDate: asset.purchaseDate,
          usefulLifeMonths: life, monthsUsed,
          monthlyDepreciation: monthly.toFixed(6),
          accumulatedDepreciation: accumulated.toFixed(6),
          netValue: net.toFixed(6),
        };
      });
      const sum = (pick: (item: (typeof items)[number]) => string) =>
        items.reduce((total, item) => total.plus(pick(item)), new Decimal(0)).toFixed(6);
      return {
        asOf: period,
        items,
        totalOriginalValue: sum((item) => item.originalValue),
        totalAccumulatedDepreciation: sum((item) => item.accumulatedDepreciation),
        totalNetValue: sum((item) => item.netValue),
      };
    });
  }

  private def(entity: string): EntityDef {
    const d = EXTENDED_ENTITIES[entity];
    if (!d) throw new NotFoundException({ code: 'SYSTEM_NOT_FOUND', message: '未知业务实体' });
    return d;
  }

  private normalize(def: EntityDef, input: Record<string, unknown>, partial: boolean): Record<string, unknown> {
    const out: Record<string, unknown> = {};
    for (const f of def.fields) {
      const present = Object.prototype.hasOwnProperty.call(input, f.name);
      const raw = input[f.name];
      if (!present || raw === undefined || raw === null || raw === '') {
        if (!partial && f.required) {
          throw new BadRequestException({ code: 'VALIDATION_FAILED', message: `${f.name} 不能为空` });
        }
        continue;
      }
      if (f.type === 'string') {
        const text = String(raw).trim();
        if (!text) {
          if (f.required) throw new BadRequestException({ code: 'VALIDATION_FAILED', message: `${f.name} 不能为空` });
          continue;
        }
        if (text.length > (f.max ?? 255)) {
          throw new BadRequestException({ code: 'VALIDATION_FAILED', message: `${f.name} 长度超出限制` });
        }
        out[f.name] = text;
      } else if (f.type === 'decimal') {
        const text = typeof raw === 'number' ? String(raw) : String(raw).trim();
        if (!DECIMAL_RE.test(text)) {
          throw new BadRequestException({ code: 'VALIDATION_FAILED', message: `${f.name} 应为非负数字，最多 6 位小数` });
        }
        out[f.name] = new Decimal(text).toFixed(6);
      } else if (f.type === 'int') {
        const text = String(raw).trim();
        if (!INT_RE.test(text)) {
          throw new BadRequestException({ code: 'VALIDATION_FAILED', message: `${f.name} 应为整数` });
        }
        out[f.name] = Number.parseInt(text, 10);
      } else if (f.type === 'date') {
        const text = String(raw).trim();
        if (!DATE_RE.test(text) || Number.isNaN(Date.parse(`${text}T00:00:00Z`))) {
          throw new BadRequestException({ code: 'VALIDATION_FAILED', message: `${f.name} 应为有效日期 YYYY-MM-DD` });
        }
        out[f.name] = text;
      } else if (f.type === 'enum') {
        const text = String(raw).trim();
        if (!f.enumValues!.includes(text)) {
          throw new BadRequestException({ code: 'VALIDATION_FAILED', message: `${f.name} 取值不合法` });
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
      return { items, total: countRows[0]?.count ?? 0, page: query.page, size: query.size };
    });
  }

  async create(entity: string, tenantId: string, actorId: string, input: Record<string, unknown>, meta: ExtendedRequestMeta) {
    const def = this.def(entity);
    const values = this.normalize(def, input, false);
    for (const f of def.fields) {
      if (values[f.name] === undefined && f.default !== undefined) values[f.name] = f.default;
    }
    try {
      return await withTenant(this.database, tenantId, async (tx) => {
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
        throw new ConflictException({ code: 'CONFLICT_DUPLICATE', message: '编码已存在' });
      }
      throw err;
    }
  }

  async update(entity: string, tenantId: string, actorId: string, id: string, input: Record<string, unknown>, meta: ExtendedRequestMeta) {
    const def = this.def(entity);
    const values = this.normalize(def, input, true);
    return withTenant(this.database, tenantId, async (tx) => {
      const updated = (await tx
        .update(def.table)
        .set({ ...values, updatedAt: new Date() })
        .where(and(eq(def.table.tenantId, tenantId), eq(def.table.id, id)))
        .returning()) as Record<string, any>[];
      const row = updated[0];
      if (!row) throw new NotFoundException({ code: 'SYSTEM_NOT_FOUND', message: '记录不存在' });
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
}

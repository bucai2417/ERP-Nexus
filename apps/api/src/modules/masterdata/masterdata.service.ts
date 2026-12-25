import { BadRequestException, ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { and, desc, eq, getTableColumns, ilike, inArray, or, sql } from 'drizzle-orm';
import type {
  CustomerCreateInput,
  CustomerUpdateInput,
  MaterialCreateInput,
  MaterialUpdateInput,
  SupplierCreateInput,
  SupplierUpdateInput,
} from '@nexus/shared';
import { ERROR_CODES, customerCreateSchema, materialCreateSchema, supplierCreateSchema } from '@nexus/shared';
import type { PageQuery } from '../../common/pagination';
import { isUniqueViolation } from '../../common/zod';
import type { Database } from '../../db/client';
import { customer, customFieldValue, material, supplier } from '../../db/schema';
import { withTenant } from '../../db/tenant-tx';
import { AuditService } from '../platform/audit.service';
import { ChangeLogService } from '../platform/change-log.service';
import { DATABASE } from '../platform/database.token';
import { t } from '../../common/i18n';

export interface MasterDataRequestMeta {
  requestId?: string | null;
  clientIp?: string | null;
}

const labels = { customer: '客户', supplier: '供应商', material: '物料' };

const CUSTOMER_CHANGE_FIELDS = [
  ['customerCode', '客户编码'], ['customerName', '客户名称'], ['customerType', '客户类型'],
  ['contactName', '联系人'], ['contactPhone', '联系电话'], ['email', '邮箱'], ['address', '地址'],
  ['taxNo', '税号'], ['creditLimit', '信用额度'], ['currency', '币种'], ['status', '状态'],
] as const;

const SUPPLIER_CHANGE_FIELDS = [
  ['supplierCode', '供应商编码'], ['supplierName', '供应商名称'], ['supplierType', '供应商类型'],
  ['contactName', '联系人'], ['contactPhone', '联系电话'], ['email', '邮箱'], ['address', '地址'],
  ['taxNo', '税号'], ['bankName', '开户行'], ['bankAccount', '银行账号'], ['riskLevel', '风险等级'], ['status', '状态'],
] as const;

const MATERIAL_CHANGE_FIELDS = [
  ['materialCode', '物料编码'], ['materialName', '物料名称'], ['materialType', '物料类型'],
  ['category', '分类'], ['spec', '规格'], ['uomCode', '单位'], ['trackingType', '追踪方式'],
  ['shelfLifeDays', '保质期天数'], ['standardPrice', '标准价'], ['taxRate', '税率'],
  ['leadTimeDays', '提前期天数'], ['safetyStock', '安全库存'], ['minOrderQty', '最小起订量'],
  ['status', '状态'], ['remark', '备注'],
] as const;

function maskBankAccount(value: unknown): unknown {
  if (typeof value !== 'string') return value;
  const trimmed = value.trim();
  if (!trimmed) return null;
  return trimmed.length <= 4 ? '****' : `****${trimmed.slice(-4)}`;
}

async function loadCustomValues(
  tx: Database,
  tenantId: string,
  objectType: string,
  ids: string[],
): Promise<Map<string, Record<string, unknown>>> {
  if (ids.length === 0) return new Map();
  const rows = await tx
    .select({ objectId: customFieldValue.objectId, values: customFieldValue.values })
    .from(customFieldValue)
    .where(
      and(
        eq(customFieldValue.tenantId, tenantId),
        eq(customFieldValue.objectType, objectType),
        inArray(customFieldValue.objectId, ids),
      ),
    );
  return new Map(rows.map((r) => [r.objectId, r.values ?? {}]));
}
type Rows = {
  customer: typeof customer.$inferSelect;
  supplier: typeof supplier.$inferSelect;
  material: typeof material.$inferSelect;
};

// 列表和写入回执共用同一投影，原账号不离开数据库。短账号不显示任何原字符。
const supplierView = {
  ...getTableColumns(supplier),
  bankAccount: sql<string | null>`case
    when nullif(trim(${supplier.bankAccount}), '') is null then null
    when length(trim(${supplier.bankAccount})) <= 4 then '****'
    else '****' || right(trim(${supplier.bankAccount}), 4)
  end`,
};

function invalid(message: string): never {
  throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message });
}

function requiredText(value: string, label: string) {
  return value?.trim() || invalid(`${label}不能为空`);
}

function patchText(value: string | undefined, label: string) {
  return value === undefined ? undefined : requiredText(value, label);
}

// Drizzle 不更新 undefined；显式清空的可空字段落为 SQL NULL。
function nullableText(value?: string | null) {
  return value === undefined ? undefined : value?.trim() || null;
}

function decimal(value: string | undefined, label: string, integerDigits = 14) {
  if (value === undefined) return undefined;
  const text = requiredText(value, label);
  if (!/^\d+(\.\d{1,6})?$/.test(text) || text.split('.')[0].replace(/^0+/, '').length > integerDigits) {
    invalid(`${label}应为非负数字，整数最多 ${integerDigits} 位，小数最多 6 位`);
  }
  return text;
}

function contactFields(input: CustomerUpdateInput | SupplierUpdateInput) {
  return {
    contactName: nullableText(input.contactName),
    contactPhone: nullableText(input.contactPhone),
    email: nullableText(input.email),
    address: nullableText(input.address),
    taxNo: nullableText(input.taxNo),
  };
}

function customerFields(input: CustomerUpdateInput) {
  const currency = patchText(input.currency, '币种');
  if (currency !== undefined && currency.length !== 3) invalid('币种应为三位代码');
  return {
    ...contactFields(input),
    customerType: input.customerType,
    creditLimit: decimal(input.creditLimit, '信用额度'),
    currency,
  };
}

function supplierFields(input: SupplierUpdateInput, editing: boolean) {
  let bankAccount = nullableText(input.bankAccount);
  // 兼容旧客户端回传脱敏值；只有新账号或显式清空才能改写原值。
  if (editing && bankAccount?.startsWith('****')) bankAccount = undefined;
  if (bankAccount?.includes('*')) invalid('请输入完整银行账号');
  return {
    ...contactFields(input),
    supplierType: input.supplierType,
    bankName: nullableText(input.bankName),
    bankAccount,
    riskLevel: input.riskLevel,
  };
}

type MaterialPatch = Omit<MaterialUpdateInput, 'shelfLifeDays'> & { shelfLifeDays?: number | null };

function materialFields(input: MaterialPatch) {
  return {
    materialType: input.materialType,
    category: nullableText(input.category),
    spec: nullableText(input.spec),
    uomCode: patchText(input.uomCode, '单位'),
    trackingType: input.trackingType,
    shelfLifeDays: input.shelfLifeDays,
    standardPrice: decimal(input.standardPrice, '标准价'),
    taxRate: decimal(input.taxRate, '税率', 3),
    leadTimeDays: input.leadTimeDays,
    safetyStock: decimal(input.safetyStock, '安全库存'),
    minOrderQty: decimal(input.minOrderQty, '最小起订量'),
    remark: nullableText(input.remark),
  };
}

function auditPayload(row: Rows[keyof Rows]) {
  if ('customerCode' in row) return { customerCode: row.customerCode, status: row.status };
  if ('supplierCode' in row) return { supplierCode: row.supplierCode, status: row.status };
  return { materialCode: row.materialCode, status: row.status };
}

@Injectable()
export class MasterDataService {
  constructor(
    @Inject(DATABASE) private readonly database: Database,
    private readonly audit: AuditService,
    private readonly changeLog?: ChangeLogService,
  ) {}

  private write<K extends keyof Rows>(
    tenantId: string,
    actorId: string,
    meta: MasterDataRequestMeta,
    kind: K,
    action: 'create' | 'update',
    run: (tx: Database) => Promise<Rows[K][]>,
  ) {
    return withTenant(this.database, tenantId, async (tx) => {
      // 只翻译本次业务写入的编码冲突，不能将审计或其他唯一键错误误报为重码。
      const [row] = await run(tx).catch((error: unknown) => {
        const pg = error instanceof Error && !isUniqueViolation(error) ? error.cause : error;
        if (isUniqueViolation(pg) && typeof pg === 'object' && pg !== null &&
            (!('constraint' in pg) || pg.constraint === `uk_${kind}_code`)) {
          throw new ConflictException({ code: ERROR_CODES.CONFLICT_DUPLICATE, message: t('err.masterdata.codeExists', { kind: labels[kind] }) });
        }
        throw error;
      });
      if (!row) throw new NotFoundException({ code: ERROR_CODES.SYSTEM_NOT_FOUND, message: t('err.masterdata.notFound', { kind: labels[kind] }) });
      await this.audit.record(tx, {
        tenantId,
        userId: actorId,
        action: `masterdata.${kind}.${action}`,
        resourceType: kind,
        resourceId: row.id,
        payload: auditPayload(row),
        requestId: meta.requestId,
        clientIp: meta.clientIp,
      });
      return row;
    });
  }

  async listCustomers(tenantId: string, query: PageQuery) {
    return withTenant(this.database, tenantId, async (tx) => {
      const where = query.keyword
        ? and(
            eq(customer.tenantId, tenantId),
            or(ilike(customer.customerCode, `%${query.keyword}%`), ilike(customer.customerName, `%${query.keyword}%`)),
          )
        : eq(customer.tenantId, tenantId);
      const [countRow] = await tx.select({ count: sql<number>`count(*)::int` }).from(customer).where(where);
      const items = await tx
        .select()
        .from(customer)
        .where(where)
        .orderBy(desc(customer.createdAt), desc(customer.id))
        .limit(query.size)
        .offset((query.page - 1) * query.size);
      const customValues = await loadCustomValues(tx, tenantId, 'customer', items.map((r) => r.id));
      return {
        items: items.map((r) => ({ ...r, customValues: customValues.get(r.id) ?? {} })),
        total: countRow?.count ?? 0,
        page: query.page,
        size: query.size,
      };
    });
  }

  async createCustomer(tenantId: string, actorId: string, input: CustomerCreateInput, meta: MasterDataRequestMeta) {
    return this.write(tenantId, actorId, meta, 'customer', 'create', (tx) =>
      tx.insert(customer).values({
        tenantId,
        customerCode: requiredText(input.customerCode, '客户编码'),
        customerName: requiredText(input.customerName, '客户名称'),
        ...customerFields(input),
      }).returning(),
    );
  }

  async updateCustomer(tenantId: string, actorId: string, id: string, input: CustomerUpdateInput, meta: MasterDataRequestMeta) {
    return this.write(tenantId, actorId, meta, 'customer', 'update', async (tx) => {
      const [before] = await tx
        .select()
        .from(customer)
        .where(and(eq(customer.tenantId, tenantId), eq(customer.id, id)))
        .limit(1);
      const rows = await tx.update(customer).set({
        customerCode: patchText(input.customerCode, '客户编码'),
        customerName: patchText(input.customerName, '客户名称'),
        ...customerFields(input),
        status: input.status,
        updatedAt: new Date(),
      }).where(and(eq(customer.tenantId, tenantId), eq(customer.id, id))).returning();
      const [after] = rows;
      if (before && after) {
        await this.changeLog?.recordDiff(tx, {
          tenantId,
          entityType: 'customer',
          entityId: id,
          entityNo: after.customerCode,
          changedBy: actorId,
          before,
          after,
          fields: CUSTOMER_CHANGE_FIELDS,
        });
      }
      return rows;
    });
  }

  async listSuppliers(tenantId: string, query: PageQuery) {
    return withTenant(this.database, tenantId, async (tx) => {
      const where = query.keyword
        ? and(
            eq(supplier.tenantId, tenantId),
            or(ilike(supplier.supplierCode, `%${query.keyword}%`), ilike(supplier.supplierName, `%${query.keyword}%`)),
          )
        : eq(supplier.tenantId, tenantId);
      const [countRow] = await tx.select({ count: sql<number>`count(*)::int` }).from(supplier).where(where);
      const items = await tx
        .select(supplierView)
        .from(supplier)
        .where(where)
        .orderBy(desc(supplier.createdAt), desc(supplier.id))
        .limit(query.size)
        .offset((query.page - 1) * query.size);
      const customValues = await loadCustomValues(tx, tenantId, 'supplier', items.map((r) => r.id));
      return {
        items: items.map((r) => ({ ...r, customValues: customValues.get(r.id) ?? {} })),
        total: countRow?.count ?? 0,
        page: query.page,
        size: query.size,
      };
    });
  }

  async createSupplier(tenantId: string, actorId: string, input: SupplierCreateInput, meta: MasterDataRequestMeta) {
    return this.write(tenantId, actorId, meta, 'supplier', 'create', (tx) =>
      tx.insert(supplier).values({
        tenantId,
        supplierCode: requiredText(input.supplierCode, '供应商编码'),
        supplierName: requiredText(input.supplierName, '供应商名称'),
        ...supplierFields(input, false),
      }).returning(supplierView),
    );
  }

  async updateSupplier(tenantId: string, actorId: string, id: string, input: SupplierUpdateInput, meta: MasterDataRequestMeta) {
    return this.write(tenantId, actorId, meta, 'supplier', 'update', async (tx) => {
      const [before] = await tx
        .select()
        .from(supplier)
        .where(and(eq(supplier.tenantId, tenantId), eq(supplier.id, id)))
        .limit(1);
      const rows = await tx.update(supplier).set({
        supplierCode: patchText(input.supplierCode, '供应商编码'),
        supplierName: patchText(input.supplierName, '供应商名称'),
        ...supplierFields(input, true),
        status: input.status,
        updatedAt: new Date(),
      }).where(and(eq(supplier.tenantId, tenantId), eq(supplier.id, id))).returning(supplierView);
      const [after] = rows;
      if (before && after) {
        await this.changeLog?.recordDiff(tx, {
          tenantId,
          entityType: 'supplier',
          entityId: id,
          entityNo: after.supplierCode,
          changedBy: actorId,
          before: { ...before, bankAccount: maskBankAccount(before.bankAccount) },
          after,
          fields: SUPPLIER_CHANGE_FIELDS,
        });
      }
      return rows;
    });
  }

  async listMaterials(tenantId: string, query: PageQuery) {
    return withTenant(this.database, tenantId, async (tx) => {
      const where = query.keyword
        ? and(
            eq(material.tenantId, tenantId),
            or(ilike(material.materialCode, `%${query.keyword}%`), ilike(material.materialName, `%${query.keyword}%`)),
          )
        : eq(material.tenantId, tenantId);
      const [countRow] = await tx.select({ count: sql<number>`count(*)::int` }).from(material).where(where);
      const items = await tx
        .select()
        .from(material)
        .where(where)
        .orderBy(desc(material.createdAt), desc(material.id))
        .limit(query.size)
        .offset((query.page - 1) * query.size);
      const customValues = await loadCustomValues(tx, tenantId, 'material', items.map((r) => r.id));
      return {
        items: items.map((r) => ({ ...r, customValues: customValues.get(r.id) ?? {} })),
        total: countRow?.count ?? 0,
        page: query.page,
        size: query.size,
      };
    });
  }

  async createMaterial(tenantId: string, actorId: string, input: MaterialCreateInput, meta: MasterDataRequestMeta) {
    return this.write(tenantId, actorId, meta, 'material', 'create', (tx) =>
      tx.insert(material).values({
        tenantId,
        materialCode: requiredText(input.materialCode, '物料编码'),
        materialName: requiredText(input.materialName, '物料名称'),
        ...materialFields(input),
      }).returning(),
    );
  }

  async updateMaterial(tenantId: string, actorId: string, id: string, input: MaterialPatch, meta: MasterDataRequestMeta) {
    return this.write(tenantId, actorId, meta, 'material', 'update', async (tx) => {
      const [before] = await tx
        .select()
        .from(material)
        .where(and(eq(material.tenantId, tenantId), eq(material.id, id)))
        .limit(1);
      const rows = await tx.update(material).set({
        materialCode: patchText(input.materialCode, '物料编码'),
        materialName: patchText(input.materialName, '物料名称'),
        ...materialFields(input),
        status: input.status,
        updatedAt: new Date(),
      }).where(and(eq(material.tenantId, tenantId), eq(material.id, id))).returning();
      const [after] = rows;
      if (before && after) {
        await this.changeLog?.recordDiff(tx, {
          tenantId,
          entityType: 'material',
          entityId: id,
          entityNo: after.materialCode,
          changedBy: actorId,
          before,
          after,
          fields: MATERIAL_CHANGE_FIELDS,
        });
      }
      return rows;
    });
  }

  /** 批量导入主数据（期初建账模板）：逐条校验、重复编码跳过并返回错误清单。 */
  async importMasterData(
    kind: 'customer' | 'supplier' | 'material',
    tenantId: string,
    actorId: string,
    items: unknown[],
    meta: MasterDataRequestMeta,
  ) {
    const schema = kind === 'customer' ? customerCreateSchema : kind === 'supplier' ? supplierCreateSchema : materialCreateSchema;
    return withTenant(this.database, tenantId, async (tx) => {
      let imported = 0;
      const errors: { index: number; message: string }[] = [];
      for (let index = 0; index < items.length; index += 1) {
        const parsed = schema.safeParse(items[index]);
        if (!parsed.success) {
          errors.push({ index, message: parsed.error.issues[0]?.message ?? '校验失败' });
          continue;
        }
        try {
          let inserted: { id: string } | undefined;
          if (kind === 'customer') {
            const input = parsed.data as CustomerCreateInput;
            [inserted] = await tx.insert(customer).values({
              tenantId,
              customerCode: requiredText(input.customerCode, '客户编码'),
              customerName: requiredText(input.customerName, '客户名称'),
              ...customerFields(input),
            }).onConflictDoNothing().returning({ id: customer.id });
          } else if (kind === 'supplier') {
            const input = parsed.data as SupplierCreateInput;
            [inserted] = await tx.insert(supplier).values({
              tenantId,
              supplierCode: requiredText(input.supplierCode, '供应商编码'),
              supplierName: requiredText(input.supplierName, '供应商名称'),
              ...supplierFields(input, false),
            }).onConflictDoNothing().returning({ id: supplier.id });
          } else {
            const input = parsed.data as MaterialCreateInput;
            [inserted] = await tx.insert(material).values({
              tenantId,
              materialCode: requiredText(input.materialCode, '物料编码'),
              materialName: requiredText(input.materialName, '物料名称'),
              ...materialFields(input),
            }).onConflictDoNothing().returning({ id: material.id });
          }
          if (!inserted) {
            errors.push({ index, message: '编码已存在' });
            continue;
          }
          imported += 1;
        } catch (err) {
          if (err instanceof BadRequestException) {
            const response = err.getResponse() as { message?: string };
            errors.push({ index, message: response.message ?? '校验失败' });
            continue;
          }
          throw err;
        }
      }
      await this.audit.record(tx, {
        tenantId,
        userId: actorId,
        action: `masterdata.${kind}.import`,
        resourceType: kind,
        resourceId: tenantId,
        payload: { total: items.length, imported, failed: errors.length },
        ...meta,
      });
      return { total: items.length, imported, failed: errors.length, errors: errors.slice(0, 50) };
    });
  }
}

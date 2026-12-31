import { BadRequestException, ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { and, desc, eq, ilike, or, sql } from 'drizzle-orm';
import type { DataSourceCreateInput, DataSourceUpdateInput } from '@nexus/shared';
import { ERROR_CODES, PERMISSIONS } from '@nexus/shared';
import { createdByScopeCondition, resolveDataScope } from '../../common/data-scope';
import { safeOutboundFetch } from '../../common/safe-outbound';
import { decryptSecrets, encryptSecrets } from '../../common/secret-box';
import type { Database } from '../../db/client';
import {
  customer,
  dataSource,
  dataSourceRun,
  inventoryBalance,
  journalEntry,
  material,
  purchaseOrder,
  salesOrder,
  supplier,
  warehouse,
} from '../../db/schema';
import { withTenant } from '../../db/tenant-tx';
import { MasterDataService } from '../masterdata/masterdata.service';
import { AuditService } from '../platform/audit.service';
import { DATABASE } from '../platform/database.token';
import { t } from '../../common/i18n';

export interface DataRequestMeta {
  requestId?: string | null;
  clientIp?: string | null;
}

export interface DataExportActor {
  userId: string;
  orgUnitId?: string | null;
}

export interface ExportEntityDef {
  label: string;
  permission: string;
  columns: { key: string; label: string }[];
}

export const EXPORT_ENTITIES: Record<string, ExportEntityDef> = {
  customers: {
    label: '客户',
    permission: PERMISSIONS.MASTERDATA_CUSTOMER_VIEW,
    columns: [
      { key: 'customerCode', label: '客户编码' },
      { key: 'customerName', label: '客户名称' },
      { key: 'customerType', label: '客户类型' },
      { key: 'contactName', label: '联系人' },
      { key: 'contactPhone', label: '联系电话' },
      { key: 'email', label: '邮箱' },
      { key: 'creditLimit', label: '信用额度' },
      { key: 'currency', label: '币种' },
      { key: 'status', label: '状态' },
    ],
  },
  suppliers: {
    label: '供应商',
    permission: PERMISSIONS.MASTERDATA_SUPPLIER_VIEW,
    columns: [
      { key: 'supplierCode', label: '供应商编码' },
      { key: 'supplierName', label: '供应商名称' },
      { key: 'supplierType', label: '类型' },
      { key: 'contactName', label: '联系人' },
      { key: 'contactPhone', label: '联系电话' },
      { key: 'riskLevel', label: '风险等级' },
      { key: 'status', label: '状态' },
    ],
  },
  materials: {
    label: '物料',
    permission: PERMISSIONS.MASTERDATA_MATERIAL_VIEW,
    columns: [
      { key: 'materialCode', label: '物料编码' },
      { key: 'materialName', label: '物料名称' },
      { key: 'materialType', label: '物料类型' },
      { key: 'category', label: '分类' },
      { key: 'spec', label: '规格' },
      { key: 'uomCode', label: '单位' },
      { key: 'trackingType', label: '追踪方式' },
      { key: 'standardPrice', label: '标准价' },
      { key: 'taxRate', label: '税率' },
      { key: 'status', label: '状态' },
    ],
  },
  'sales-orders': {
    label: '销售订单',
    permission: PERMISSIONS.SALES_ORDER_VIEW,
    columns: [
      { key: 'documentNo', label: '订单号' },
      { key: 'businessDate', label: '业务日期' },
      { key: 'customerName', label: '客户' },
      { key: 'status', label: '状态' },
      { key: 'totalAmount', label: '未税金额' },
      { key: 'taxAmount', label: '税额' },
      { key: 'currency', label: '币种' },
      { key: 'createdAt', label: '创建时间' },
    ],
  },
  'purchase-orders': {
    label: '采购订单',
    permission: PERMISSIONS.PURCHASE_ORDER_VIEW,
    columns: [
      { key: 'documentNo', label: '订单号' },
      { key: 'businessDate', label: '业务日期' },
      { key: 'supplierName', label: '供应商' },
      { key: 'status', label: '状态' },
      { key: 'totalAmount', label: '未税金额' },
      { key: 'taxAmount', label: '税额' },
      { key: 'currency', label: '币种' },
      { key: 'createdAt', label: '创建时间' },
    ],
  },
  'inventory-balances': {
    label: '库存余额',
    permission: PERMISSIONS.INVENTORY_STOCK_VIEW,
    columns: [
      { key: 'warehouseName', label: '仓库' },
      { key: 'materialCode', label: '物料编码' },
      { key: 'materialName', label: '物料名称' },
      { key: 'uomCode', label: '单位' },
      { key: 'qty', label: '库存数量' },
      { key: 'reservedQty', label: '预留数量' },
      { key: 'updatedAt', label: '更新时间' },
    ],
  },
  'journal-entries': {
    label: '记账凭证',
    permission: PERMISSIONS.FINANCE_LEDGER_VIEW,
    columns: [
      { key: 'voucherNo', label: '凭证号' },
      { key: 'voucherDate', label: '凭证日期' },
      { key: 'description', label: '摘要' },
      { key: 'sourceType', label: '来源类型' },
      { key: 'sourceNo', label: '来源单号' },
      { key: 'totalDebit', label: '借方合计' },
      { key: 'totalCredit', label: '贷方合计' },
      { key: 'status', label: '状态' },
    ],
  },
};

function csvCell(value: unknown): string {
  if (value === null || value === undefined) return '';
  const text = value instanceof Date ? value.toISOString() : String(value);
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function buildCsv(columns: { key: string; label: string }[], rows: Record<string, unknown>[]): string {
  const head = columns.map((c) => csvCell(c.label)).join(',');
  const body = rows.map((row) => columns.map((c) => csvCell(row[c.key])).join(','));
  return '﻿' + [head, ...body].join('\r\n') + '\r\n';
}

/** 极简 CSV 解析（支持引号与转义），首行为表头。 */
function parseCsv(text: string): Record<string, string>[] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cur = '';
  let inQuote = false;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (inQuote) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          cur += '"';
          i += 1;
        } else inQuote = false;
      } else cur += ch;
    } else if (ch === '"') inQuote = true;
    else if (ch === ',') {
      row.push(cur);
      cur = '';
    } else if (ch === '\n') {
      row.push(cur);
      cur = '';
      if (row.some((c) => c.trim() !== '')) rows.push(row);
      row = [];
    } else if (ch !== '\r') cur += ch;
  }
  if (cur || row.length) {
    row.push(cur);
    if (row.some((c) => c.trim() !== '')) rows.push(row);
  }
  if (!rows.length) return [];
  const header = rows[0].map((h) => h.trim());
  return rows.slice(1).map((r) => Object.fromEntries(header.map((h, i) => [h, (r[i] ?? '').trim()])));
}

type DataSourceRow = typeof dataSource.$inferSelect;

@Injectable()
export class DataService {
  constructor(
    @Inject(DATABASE) private readonly database: Database,
    private readonly audit: AuditService,
    private readonly masterdata: MasterDataService,
  ) {}

  async overview(tenantId: string) {
    return withTenant(this.database, tenantId, async (tx) => {
      const count = async (table: unknown): Promise<number> => {
        const rows = (await (tx.select({ count: sql<number>`count(*)::int` }) as any).from(table)) as { count: number }[];
        return rows[0]?.count ?? 0;
      };
      return {
        customers: await count(customer),
        suppliers: await count(supplier),
        materials: await count(material),
        salesOrders: await count(salesOrder),
        purchaseOrders: await count(purchaseOrder),
        inventoryBalances: await count(inventoryBalance),
        journalEntries: await count(journalEntry),
      };
    });
  }

  async exportCsv(
    tenantId: string,
    actor: DataExportActor,
    entity: string,
    query: { keyword?: string; status?: string },
    meta: DataRequestMeta,
  ) {
    const def = EXPORT_ENTITIES[entity];
    if (!def) throw new NotFoundException({ code: ERROR_CODES.SYSTEM_NOT_FOUND, message: t('err.unsupported-export-entity') });
    return withTenant(this.database, tenantId, async (tx) => {
      let rows: Record<string, unknown>[] = [];
      if (entity === 'customers') {
        rows = await tx
          .select({
            customerCode: customer.customerCode, customerName: customer.customerName, customerType: customer.customerType,
            contactName: customer.contactName, contactPhone: customer.contactPhone, email: customer.email,
            creditLimit: customer.creditLimit, currency: customer.currency, status: customer.status,
          })
          .from(customer)
          .where(
            and(
              eq(customer.tenantId, tenantId),
              query.keyword
                ? or(ilike(customer.customerCode, `%${query.keyword}%`), ilike(customer.customerName, `%${query.keyword}%`))
                : undefined,
            ),
          )
          .orderBy(customer.customerCode)
          .limit(5000);
      } else if (entity === 'suppliers') {
        rows = await tx
          .select({
            supplierCode: supplier.supplierCode, supplierName: supplier.supplierName, supplierType: supplier.supplierType,
            contactName: supplier.contactName, contactPhone: supplier.contactPhone, riskLevel: supplier.riskLevel, status: supplier.status,
          })
          .from(supplier)
          .where(
            and(
              eq(supplier.tenantId, tenantId),
              query.keyword
                ? or(ilike(supplier.supplierCode, `%${query.keyword}%`), ilike(supplier.supplierName, `%${query.keyword}%`))
                : undefined,
            ),
          )
          .orderBy(supplier.supplierCode)
          .limit(5000);
      } else if (entity === 'materials') {
        rows = await tx
          .select({
            materialCode: material.materialCode, materialName: material.materialName, materialType: material.materialType,
            category: material.category, spec: material.spec, uomCode: material.uomCode, trackingType: material.trackingType,
            standardPrice: material.standardPrice, taxRate: material.taxRate, status: material.status,
          })
          .from(material)
          .where(
            and(
              eq(material.tenantId, tenantId),
              query.keyword
                ? or(ilike(material.materialCode, `%${query.keyword}%`), ilike(material.materialName, `%${query.keyword}%`))
                : undefined,
            ),
          )
          .orderBy(material.materialCode)
          .limit(5000);
      } else if (entity === 'sales-orders' || entity === 'purchase-orders') {
        const isSales = entity === 'sales-orders';
        const table = isSales ? salesOrder : purchaseOrder;
        const conditions: unknown[] = [eq(table.tenantId, tenantId)];
        if (query.status && query.status !== 'ALL') conditions.push(eq(table.status, query.status));
        if (query.keyword) conditions.push(ilike(table.documentNo, `%${query.keyword}%`));
        const scope = await resolveDataScope(tx, tenantId, actor.userId, actor.orgUnitId ?? null);
        const scopeCond = createdByScopeCondition(table.createdBy, tenantId, scope);
        if (scopeCond) conditions.push(scopeCond);
        if (isSales) {
          rows = await tx
            .select({
              documentNo: salesOrder.documentNo, businessDate: salesOrder.businessDate, customerName: customer.customerName,
              status: salesOrder.status, totalAmount: salesOrder.totalAmount, taxAmount: salesOrder.taxAmount,
              currency: salesOrder.currency, createdAt: salesOrder.createdAt,
            })
            .from(salesOrder)
            .leftJoin(customer, and(eq(customer.id, salesOrder.customerId), eq(customer.tenantId, tenantId)))
            .where(and(...(conditions as never[])))
            .orderBy(desc(salesOrder.createdAt))
            .limit(5000);
        } else {
          rows = await tx
            .select({
              documentNo: purchaseOrder.documentNo, businessDate: purchaseOrder.businessDate, supplierName: supplier.supplierName,
              status: purchaseOrder.status, totalAmount: purchaseOrder.totalAmount, taxAmount: purchaseOrder.taxAmount,
              currency: purchaseOrder.currency, createdAt: purchaseOrder.createdAt,
            })
            .from(purchaseOrder)
            .leftJoin(supplier, and(eq(supplier.id, purchaseOrder.supplierId), eq(supplier.tenantId, tenantId)))
            .where(and(...(conditions as never[])))
            .orderBy(desc(purchaseOrder.createdAt))
            .limit(5000);
        }
      } else if (entity === 'inventory-balances') {
        rows = await tx
          .select({
            warehouseName: warehouse.warehouseName, materialCode: material.materialCode, materialName: material.materialName,
            uomCode: material.uomCode, qty: inventoryBalance.qty, reservedQty: inventoryBalance.reservedQty,
            updatedAt: inventoryBalance.updatedAt,
          })
          .from(inventoryBalance)
          .leftJoin(warehouse, and(eq(warehouse.id, inventoryBalance.warehouseId), eq(warehouse.tenantId, tenantId)))
          .leftJoin(material, and(eq(material.id, inventoryBalance.materialId), eq(material.tenantId, tenantId)))
          .where(eq(inventoryBalance.tenantId, tenantId))
          .orderBy(warehouse.warehouseCode, material.materialCode)
          .limit(5000);
      } else if (entity === 'journal-entries') {
        rows = await tx
          .select({
            voucherNo: journalEntry.voucherNo, voucherDate: journalEntry.voucherDate, description: journalEntry.description,
            sourceType: journalEntry.sourceType, sourceNo: journalEntry.sourceNo, totalDebit: journalEntry.totalDebit,
            totalCredit: journalEntry.totalCredit, status: journalEntry.status,
          })
          .from(journalEntry)
          .where(eq(journalEntry.tenantId, tenantId))
          .orderBy(desc(journalEntry.voucherDate), desc(journalEntry.voucherNo))
          .limit(5000);
      }

      const csv = buildCsv(def.columns, rows);
      await this.audit.record(tx, {
        tenantId,
        userId: actor.userId,
        action: 'data.export',
        resourceType: 'data_export',
        resourceId: entity,
        payload: { entity, rowCount: rows.length, keyword: query.keyword ?? null, status: query.status ?? null },
        ...meta,
      });
      return {
        filename: `${entity}-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}.csv`,
        csv,
        rowCount: rows.length,
      };
    });
  }

  // ---------------------------------------------------------------- data sources

  private sourceView(row: DataSourceRow) {
    const { authToken, authTokenEncrypted, ...rest } = row;
    const plain = this.readSourceToken(row);
    return { ...rest, hasToken: Boolean(plain) };
  }

  private readSourceToken(row: DataSourceRow): string | null {
    if (row.authTokenEncrypted) return decryptSecrets(row.authTokenEncrypted).token ?? null;
    return row.authToken ?? null;
  }

  async listSources(tenantId: string) {
    return withTenant(this.database, tenantId, async (tx) => {
      const rows = await tx.select().from(dataSource).where(eq(dataSource.tenantId, tenantId)).orderBy(desc(dataSource.createdAt));
      return { items: rows.map((r) => this.sourceView(r)) };
    });
  }

  private async loadSource(tx: Database, tenantId: string, id: string) {
    const [row] = await tx.select().from(dataSource).where(and(eq(dataSource.tenantId, tenantId), eq(dataSource.id, id))).limit(1);
    if (!row) throw new NotFoundException({ code: ERROR_CODES.SYSTEM_NOT_FOUND, message: t('err.the-data-source-does-not-exist') });
    return row;
  }

  async createSource(tenantId: string, actorId: string, input: DataSourceCreateInput, meta: DataRequestMeta) {
    return withTenant(this.database, tenantId, async (tx) => {
      const [dup] = await tx.select({ id: dataSource.id }).from(dataSource).where(and(eq(dataSource.tenantId, tenantId), eq(dataSource.code, input.code))).limit(1);
      if (dup) throw new ConflictException({ code: ERROR_CODES.CONFLICT_DUPLICATE, message: t('err.the-data-source-code-already-exists') });
      const [row] = await tx
        .insert(dataSource)
        .values({
          tenantId,
          code: input.code,
          name: input.name,
          sourceType: input.sourceType,
          url: input.url,
          authType: input.authType,
          authToken: null,
          authTokenEncrypted: input.authToken ? encryptSecrets({ token: input.authToken }) : null,
          targetKind: input.targetKind,
          enabled: input.enabled,
          remark: input.remark || null,
        })
        .returning();
      await this.audit.record(tx, {
        tenantId,
        userId: actorId,
        action: 'data.source.create',
        resourceType: 'data_source',
        resourceId: row.id,
        payload: { code: row.code, sourceType: row.sourceType, targetKind: row.targetKind, enabled: row.enabled },
        ...meta,
      });
      return this.sourceView(row);
    });
  }

  async updateSource(tenantId: string, actorId: string, id: string, input: DataSourceUpdateInput, meta: DataRequestMeta) {
    return withTenant(this.database, tenantId, async (tx) => {
      const row = await this.loadSource(tx, tenantId, id);
      const plainToken = input.authToken === undefined ? this.readSourceToken(row) : input.authToken || null;
      const [updated] = await tx
        .update(dataSource)
        .set({
          ...(input.name !== undefined ? { name: input.name } : {}),
          ...(input.sourceType !== undefined ? { sourceType: input.sourceType } : {}),
          ...(input.url !== undefined ? { url: input.url } : {}),
          ...(input.authType !== undefined ? { authType: input.authType } : {}),
          authToken: null,
          authTokenEncrypted: plainToken ? encryptSecrets({ token: plainToken }) : null,
          ...(input.targetKind !== undefined ? { targetKind: input.targetKind } : {}),
          ...(input.enabled !== undefined ? { enabled: input.enabled } : {}),
          ...(input.remark !== undefined ? { remark: input.remark || null } : {}),
          updatedAt: new Date(),
        })
        .where(and(eq(dataSource.tenantId, tenantId), eq(dataSource.id, id)))
        .returning();
      await this.audit.record(tx, {
        tenantId,
        userId: actorId,
        action: 'data.source.update',
        resourceType: 'data_source',
        resourceId: id,
        payload: { code: row.code, fields: Object.keys(input) },
        ...meta,
      });
      return this.sourceView(updated);
    });
  }

  private async fetchItems(source: DataSourceRow): Promise<unknown[]> {
    const headers: Record<string, string> = {};
    const token = this.readSourceToken(source);
    if (source.authType === 'API_KEY' && token) headers['X-API-Key'] = token;
    if (source.authType === 'BEARER' && token) headers['Authorization'] = `Bearer ${token}`;
    const res = await safeOutboundFetch(source.url, { method: 'GET', headers, signal: AbortSignal.timeout(8000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const text = await res.text();
    if (text.length > 2 * 1024 * 1024) throw new Error('响应内容超过 2MB 限制');
    if (source.sourceType === 'CSV_URL') return parseCsv(text);
    const parsed = JSON.parse(text) as unknown;
    if (!Array.isArray(parsed)) throw new Error('REST_JSON 数据源需返回 JSON 数组');
    return parsed;
  }

  async testSource(tenantId: string, id: string) {
    const source = await withTenant(this.database, tenantId, (tx) => this.loadSource(tx, tenantId, id));
    try {
      const items = await this.fetchItems(source);
      return { ok: true, count: items.length, sample: items.slice(0, 2) };
    } catch (err) {
      return { ok: false, error: (err as Error).message.slice(0, 300) };
    }
  }

  async syncSource(tenantId: string, actorId: string, id: string, meta: DataRequestMeta) {
    const source = await withTenant(this.database, tenantId, (tx) => this.loadSource(tx, tenantId, id));
    if (!source.enabled) throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message: t('err.the-data-source-is-disabled') });
    try {
      const items = await this.fetchItems(source);
      const kind = source.targetKind === 'suppliers' ? 'supplier' : source.targetKind === 'materials' ? 'material' : 'customer';
      const result = await this.masterdata.importMasterData(kind, tenantId, actorId, items, meta);
      const [run] = await withTenant(this.database, tenantId, async (tx) => {
        const [inserted] = await tx
          .insert(dataSourceRun)
          .values({
            tenantId,
            dataSourceId: id,
            status: 'SUCCESS',
            fetched: items.length,
            imported: result.imported,
            failed: result.failed,
            message: `导入 ${result.imported} 条，失败 ${result.failed} 条`,
          })
          .returning();
        await this.audit.record(tx, {
          tenantId,
          userId: actorId,
          action: 'data.source.sync',
          resourceType: 'data_source',
          resourceId: id,
          payload: { code: source.code, fetched: items.length, imported: result.imported, failed: result.failed },
          ...meta,
        });
        return [inserted];
      });
      return { run, result };
    } catch (err) {
      const message = (err as Error).message.slice(0, 500);
      const [run] = await withTenant(this.database, tenantId, async (tx) => {
        const [inserted] = await tx
          .insert(dataSourceRun)
          .values({ tenantId, dataSourceId: id, status: 'FAILED', fetched: 0, imported: 0, failed: 0, message })
          .returning();
        await this.audit.record(tx, {
          tenantId,
          userId: actorId,
          action: 'data.source.sync',
          resourceType: 'data_source',
          resourceId: id,
          payload: { code: source.code, status: 'FAILED', message },
          ...meta,
        });
        return [inserted];
      });
      return { run, result: null };
    }
  }

  async listRuns(tenantId: string, sourceId: string) {
    return withTenant(this.database, tenantId, async (tx) => {
      await this.loadSource(tx, tenantId, sourceId);
      const items = await tx
        .select()
        .from(dataSourceRun)
        .where(and(eq(dataSourceRun.tenantId, tenantId), eq(dataSourceRun.dataSourceId, sourceId)))
        .orderBy(desc(dataSourceRun.createdAt), desc(dataSourceRun.id))
        .limit(50);
      return { items };
    });
  }
}

import { ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { and, asc, eq } from 'drizzle-orm';
import { Decimal } from 'decimal.js';
import {
  DOCUMENT_ENTITY_TYPES,
  ERROR_CODES,
  type DocumentEntityType,
  type PrintRecordCreateInput,
  type PrintTemplateConfig,
  type PrintTemplateCreateInput,
  type PrintTemplateUpdateInput,
} from '@nexus/shared';
import { statusLabel } from '../../common/change-log-labels';
import { canAccessOwner, resolveDataScope } from '../../common/data-scope';
import { loadDocumentEntityNo } from '../../common/document-entity';
import { isUniqueViolation } from '../../common/zod';
import type { Database } from '../../db/client';
import {
  customer,
  expenseClaim,
  expenseClaimLine,
  journalEntry,
  journalLine,
  ledgerAccount,
  material,
  printRecord,
  printTemplate,
  purchaseOrder,
  purchaseOrderLine,
  salesOrder,
  salesOrderLine,
  supplier,
  userAccount,
} from '../../db/schema';
import { withTenant } from '../../db/tenant-tx';
import { AuditService } from '../platform/audit.service';
import { DATABASE } from '../platform/database.token';
import { t, tOr } from '../../common/i18n';

export interface PrintRequestMeta {
  requestId?: string | null;
  clientIp?: string | null;
}

export interface PrintActor {
  userId: string;
  orgUnitId?: string | null;
}

export interface RenderedDocument {
  entityType: DocumentEntityType;
  entityId: string;
  entityNo: string;
  data: Record<string, string>;
  lines: Record<string, string>[];
}

const EXPENSE_TYPE_LABEL: Record<string, string> = { TRAVEL: '差旅', MEAL: '餐饮', OFFICE: '办公', OTHER: '其他' };

export function isDocumentEntityType(value: string): value is DocumentEntityType {
  return (DOCUMENT_ENTITY_TYPES as readonly string[]).includes(value);
}

function fmtTime(value: Date | null | undefined): string {
  return value ? value.toLocaleString('zh-CN', { hour12: false }) : '';
}

function text(value: unknown): string {
  return value === null || value === undefined ? '' : String(value);
}

function sum(a: string, b: string): string {
  return new Decimal(a || '0').plus(b || '0').toFixed(2);
}

const DEFAULT_CONFIGS: Record<DocumentEntityType, PrintTemplateConfig> = {
  'sales-order': {
    title: '销售订单',
    headerFields: [
      { label: '订单号', field: 'documentNo' },
      { label: '业务日期', field: 'businessDate' },
      { label: '客户', field: 'customerName' },
      { label: '联系人', field: 'customerContact' },
      { label: '币种', field: 'currency' },
      { label: '状态', field: 'statusLabel' },
      { label: '未税金额', field: 'totalAmount' },
      { label: '税额', field: 'taxAmount' },
      { label: '价税合计', field: 'grandTotal' },
      { label: '备注', field: 'remark' },
    ],
    lineColumns: [
      { label: '行号', field: 'lineNo', align: 'center' },
      { label: '物料编码', field: 'materialCode' },
      { label: '物料名称', field: 'materialName' },
      { label: '规格', field: 'spec' },
      { label: '单位', field: 'uomCode', align: 'center' },
      { label: '数量', field: 'quantity', align: 'right' },
      { label: '单价', field: 'unitPrice', align: 'right' },
      { label: '税率', field: 'taxRate', align: 'right' },
      { label: '金额', field: 'amount', align: 'right' },
      { label: '税额', field: 'taxAmount', align: 'right' },
    ],
    footerFields: [
      { label: '价税合计', field: 'grandTotal' },
      { label: '制单时间', field: 'createdAt' },
    ],
    note: '',
  },
  'purchase-order': {
    title: '采购订单',
    headerFields: [
      { label: '订单号', field: 'documentNo' },
      { label: '业务日期', field: 'businessDate' },
      { label: '供应商', field: 'supplierName' },
      { label: '联系人', field: 'supplierContact' },
      { label: '币种', field: 'currency' },
      { label: '状态', field: 'statusLabel' },
      { label: '未税金额', field: 'totalAmount' },
      { label: '税额', field: 'taxAmount' },
      { label: '价税合计', field: 'grandTotal' },
      { label: '备注', field: 'remark' },
    ],
    lineColumns: [
      { label: '行号', field: 'lineNo', align: 'center' },
      { label: '物料编码', field: 'materialCode' },
      { label: '物料名称', field: 'materialName' },
      { label: '规格', field: 'spec' },
      { label: '单位', field: 'uomCode', align: 'center' },
      { label: '数量', field: 'quantity', align: 'right' },
      { label: '单价', field: 'unitPrice', align: 'right' },
      { label: '税率', field: 'taxRate', align: 'right' },
      { label: '金额', field: 'amount', align: 'right' },
      { label: '税额', field: 'taxAmount', align: 'right' },
    ],
    footerFields: [
      { label: '价税合计', field: 'grandTotal' },
      { label: '制单时间', field: 'createdAt' },
    ],
    note: '',
  },
  'expense-claim': {
    title: '费用报销单',
    headerFields: [
      { label: '单号', field: 'documentNo' },
      { label: '申请人', field: 'applicantName' },
      { label: '报销日期', field: 'businessDate' },
      { label: '状态', field: 'statusLabel' },
      { label: '合计金额', field: 'totalAmount' },
      { label: '说明', field: 'remark' },
    ],
    lineColumns: [
      { label: '行号', field: 'lineNo', align: 'center' },
      { label: '费用类型', field: 'expenseTypeLabel' },
      { label: '费用说明', field: 'description' },
      { label: '发生日期', field: 'occurredDate', align: 'center' },
      { label: '金额', field: 'amount', align: 'right' },
      { label: '备注', field: 'remark' },
    ],
    footerFields: [
      { label: '合计金额', field: 'totalAmount' },
      { label: '制单时间', field: 'createdAt' },
    ],
    note: '',
  },
  'journal-entry': {
    title: '记账凭证',
    headerFields: [
      { label: '凭证号', field: 'voucherNo' },
      { label: '凭证日期', field: 'voucherDate' },
      { label: '摘要', field: 'description' },
      { label: '来源单号', field: 'sourceNo' },
      { label: '状态', field: 'statusLabel' },
      { label: '借方合计', field: 'totalDebit' },
      { label: '贷方合计', field: 'totalCredit' },
    ],
    lineColumns: [
      { label: '行号', field: 'lineNo', align: 'center' },
      { label: '科目编码', field: 'accountCode' },
      { label: '科目名称', field: 'accountName' },
      { label: '摘要', field: 'summary' },
      { label: '借方金额', field: 'debit', align: 'right' },
      { label: '贷方金额', field: 'credit', align: 'right' },
    ],
    footerFields: [
      { label: '制单时间', field: 'createdAt' },
    ],
    note: '',
  },
};

function localizeDefaultConfig(entityType: DocumentEntityType, config: PrintTemplateConfig): PrintTemplateConfig {
  const field = (f: { label: string; field: string; align?: 'left' | 'right' | 'center' }) => ({
    ...f,
    label: tOr(`print.field.${entityType}.${f.field}`, f.label),
  });
  return {
    ...config,
    title: tOr(`print.title.${entityType}`, config.title),
    headerFields: config.headerFields.map(field),
    lineColumns: config.lineColumns.map(field),
    ...(config.footerFields ? { footerFields: config.footerFields.map(field) } : {}),
  };
}

export function defaultPrintConfig(entityType: DocumentEntityType): PrintTemplateConfig {
  return localizeDefaultConfig(entityType, DEFAULT_CONFIGS[entityType]);
}

@Injectable()
export class PrintService {
  constructor(
    @Inject(DATABASE) private readonly database: Database,
    private readonly audit: AuditService,
  ) {}

  async listTemplates(tenantId: string, entityType?: string) {
    return withTenant(this.database, tenantId, async (tx) => {
      const types = entityType && isDocumentEntityType(entityType) ? [entityType] : [...DOCUMENT_ENTITY_TYPES];
      const saved = await tx
        .select()
        .from(printTemplate)
        .where(eq(printTemplate.tenantId, tenantId))
        .orderBy(asc(printTemplate.entityType), asc(printTemplate.name));
      const items = types.flatMap((type) => [
        {
          id: null as string | null,
          entityType: type,
          name: tOr('print.systemTemplateName', '系统默认模板'),
          isSystem: true,
          config: defaultPrintConfig(type) as unknown as Record<string, unknown>,
          createdAt: null as Date | null,
          updatedAt: null as Date | null,
        },
        ...saved
          .filter((row) => row.entityType === type)
          .map((row) => ({
            id: row.id as string | null,
            entityType: row.entityType,
            name: row.name,
            isSystem: false,
            config: row.config,
            createdAt: row.createdAt as Date | null,
            updatedAt: row.updatedAt as Date | null,
          })),
      ]);
      return { items };
    });
  }

  async createTemplate(tenantId: string, actorId: string, input: PrintTemplateCreateInput, meta: PrintRequestMeta) {
    return withTenant(this.database, tenantId, async (tx) => {
      const [row] = await tx
        .insert(printTemplate)
        .values({
          tenantId,
          entityType: input.entityType,
          name: input.name,
          config: input.config as unknown as Record<string, unknown>,
          createdBy: actorId,
        })
        .returning()
        .catch((error: unknown) => {
          if (isUniqueViolation(error)) {
            throw new ConflictException({ code: ERROR_CODES.CONFLICT_DUPLICATE, message: t('err.a-print-template-with-the-same-name-already-ex') });
          }
          throw error;
        });
      await this.audit.record(tx, {
        tenantId,
        userId: actorId,
        action: 'print.template.create',
        resourceType: 'print_template',
        resourceId: row.id,
        payload: { entityType: row.entityType, name: row.name },
        ...meta,
      });
      return row;
    });
  }

  async updateTemplate(tenantId: string, actorId: string, id: string, input: PrintTemplateUpdateInput, meta: PrintRequestMeta) {
    return withTenant(this.database, tenantId, async (tx) => {
      const [row] = await tx
        .update(printTemplate)
        .set({
          ...(input.name !== undefined ? { name: input.name } : {}),
          ...(input.config !== undefined ? { config: input.config as unknown as Record<string, unknown> } : {}),
          updatedAt: new Date(),
        })
        .where(and(eq(printTemplate.tenantId, tenantId), eq(printTemplate.id, id)))
        .returning()
        .catch((error: unknown) => {
          if (isUniqueViolation(error)) {
            throw new ConflictException({ code: ERROR_CODES.CONFLICT_DUPLICATE, message: t('err.a-print-template-with-the-same-name-already-ex') });
          }
          throw error;
        });
      if (!row) throw new NotFoundException({ code: ERROR_CODES.SYSTEM_NOT_FOUND, message: t('err.the-print-template-does-not-exist') });
      await this.audit.record(tx, {
        tenantId,
        userId: actorId,
        action: 'print.template.update',
        resourceType: 'print_template',
        resourceId: row.id,
        payload: { entityType: row.entityType, name: row.name },
        ...meta,
      });
      return row;
    });
  }

  async deleteTemplate(tenantId: string, actorId: string, id: string, meta: PrintRequestMeta) {
    return withTenant(this.database, tenantId, async (tx) => {
      const [row] = await tx
        .delete(printTemplate)
        .where(and(eq(printTemplate.tenantId, tenantId), eq(printTemplate.id, id)))
        .returning({ id: printTemplate.id, name: printTemplate.name, entityType: printTemplate.entityType });
      if (!row) throw new NotFoundException({ code: ERROR_CODES.SYSTEM_NOT_FOUND, message: t('err.the-print-template-does-not-exist') });
      await this.audit.record(tx, {
        tenantId,
        userId: actorId,
        action: 'print.template.delete',
        resourceType: 'print_template',
        resourceId: row.id,
        payload: { entityType: row.entityType, name: row.name },
        ...meta,
      });
      return { ok: true as const };
    });
  }

  /** 组装单据的可打印数据（变量 + 明细循环），遵循数据范围。 */
  async render(tenantId: string, entityType: DocumentEntityType, entityId: string, actor?: PrintActor): Promise<RenderedDocument> {
    const doc = await withTenant(this.database, tenantId, async (tx) => {
      if (entityType === 'sales-order') return this.renderSalesOrder(tx, tenantId, entityId, actor);
      if (entityType === 'purchase-order') return this.renderPurchaseOrder(tx, tenantId, entityId, actor);
      if (entityType === 'expense-claim') return this.renderExpenseClaim(tx, tenantId, entityId, actor);
      return this.renderJournalEntry(tx, tenantId, entityId);
    });
    if (!doc) throw new NotFoundException({ code: ERROR_CODES.SYSTEM_NOT_FOUND, message: t('err.the-document-does-not-exist') });
    return doc;
  }

  async recordPrint(tenantId: string, actorId: string, input: PrintRecordCreateInput, meta: PrintRequestMeta) {
    return withTenant(this.database, tenantId, async (tx) => {
      const ref = await loadDocumentEntityNo(tx, tenantId, input.entityType, input.entityId);
      if (!ref) throw new NotFoundException({ code: ERROR_CODES.SYSTEM_NOT_FOUND, message: t('err.the-document-does-not-exist') });
      const [row] = await tx
        .insert(printRecord)
        .values({
          tenantId,
          templateId: input.templateId ?? null,
          templateName: input.templateName || null,
          entityType: input.entityType,
          entityId: input.entityId,
          entityNo: ref.entityNo,
          printedBy: actorId,
        })
        .returning();
      await this.audit.record(tx, {
        tenantId,
        userId: actorId,
        action: 'print.record',
        resourceType: input.entityType,
        resourceId: input.entityId,
        payload: { entityNo: ref.entityNo, templateName: input.templateName || null },
        ...meta,
      });
      return row;
    });
  }

  private async renderSalesOrder(tx: Database, tenantId: string, id: string, actor?: PrintActor): Promise<RenderedDocument | null> {
    const [order] = await tx
      .select({
        id: salesOrder.id,
        documentNo: salesOrder.documentNo,
        businessDate: salesOrder.businessDate,
        currency: salesOrder.currency,
        status: salesOrder.status,
        totalAmount: salesOrder.totalAmount,
        taxAmount: salesOrder.taxAmount,
        remark: salesOrder.remark,
        createdBy: salesOrder.createdBy,
        createdAt: salesOrder.createdAt,
        customerName: customer.customerName,
        customerContact: customer.contactName,
      })
      .from(salesOrder)
      .leftJoin(customer, and(eq(salesOrder.customerId, customer.id), eq(salesOrder.tenantId, customer.tenantId)))
      .where(and(eq(salesOrder.tenantId, tenantId), eq(salesOrder.id, id)))
      .limit(1);
    if (!order) return null;
    if (actor) {
      const scope = await resolveDataScope(tx, tenantId, actor.userId, actor.orgUnitId ?? null);
      if (!(await canAccessOwner(tx, tenantId, scope, order.createdBy ?? null))) return null;
    }
    const lines = await tx
      .select({
        lineNo: salesOrderLine.lineNo,
        materialCode: material.materialCode,
        materialName: material.materialName,
        spec: material.spec,
        uomCode: material.uomCode,
        quantity: salesOrderLine.quantity,
        unitPrice: salesOrderLine.unitPrice,
        taxRate: salesOrderLine.taxRate,
        amount: salesOrderLine.amount,
        taxAmount: salesOrderLine.taxAmount,
        remark: salesOrderLine.remark,
      })
      .from(salesOrderLine)
      .leftJoin(material, and(eq(salesOrderLine.materialId, material.id), eq(salesOrderLine.tenantId, material.tenantId)))
      .where(and(eq(salesOrderLine.tenantId, tenantId), eq(salesOrderLine.orderId, id)))
      .orderBy(asc(salesOrderLine.lineNo));
    return {
      entityType: 'sales-order',
      entityId: order.id,
      entityNo: order.documentNo,
      data: {
        documentNo: order.documentNo,
        businessDate: order.businessDate,
        customerName: text(order.customerName),
        customerContact: text(order.customerContact),
        currency: order.currency,
        status: order.status,
        statusLabel: statusLabel(order.status),
        totalAmount: order.totalAmount,
        taxAmount: order.taxAmount,
        grandTotal: sum(order.totalAmount, order.taxAmount),
        remark: text(order.remark),
        createdAt: fmtTime(order.createdAt),
      },
      lines: lines.map((line) => this.lineText(line)),
    };
  }

  private async renderPurchaseOrder(tx: Database, tenantId: string, id: string, actor?: PrintActor): Promise<RenderedDocument | null> {
    const [order] = await tx
      .select({
        id: purchaseOrder.id,
        documentNo: purchaseOrder.documentNo,
        businessDate: purchaseOrder.businessDate,
        currency: purchaseOrder.currency,
        status: purchaseOrder.status,
        totalAmount: purchaseOrder.totalAmount,
        taxAmount: purchaseOrder.taxAmount,
        remark: purchaseOrder.remark,
        createdBy: purchaseOrder.createdBy,
        createdAt: purchaseOrder.createdAt,
        supplierName: supplier.supplierName,
        supplierContact: supplier.contactName,
      })
      .from(purchaseOrder)
      .leftJoin(supplier, and(eq(purchaseOrder.supplierId, supplier.id), eq(purchaseOrder.tenantId, supplier.tenantId)))
      .where(and(eq(purchaseOrder.tenantId, tenantId), eq(purchaseOrder.id, id)))
      .limit(1);
    if (!order) return null;
    if (actor) {
      const scope = await resolveDataScope(tx, tenantId, actor.userId, actor.orgUnitId ?? null);
      if (!(await canAccessOwner(tx, tenantId, scope, order.createdBy ?? null))) return null;
    }
    const lines = await tx
      .select({
        lineNo: purchaseOrderLine.lineNo,
        materialCode: material.materialCode,
        materialName: material.materialName,
        spec: material.spec,
        uomCode: material.uomCode,
        quantity: purchaseOrderLine.quantity,
        unitPrice: purchaseOrderLine.unitPrice,
        taxRate: purchaseOrderLine.taxRate,
        amount: purchaseOrderLine.amount,
        taxAmount: purchaseOrderLine.taxAmount,
        remark: purchaseOrderLine.remark,
      })
      .from(purchaseOrderLine)
      .leftJoin(material, and(eq(purchaseOrderLine.materialId, material.id), eq(purchaseOrderLine.tenantId, material.tenantId)))
      .where(and(eq(purchaseOrderLine.tenantId, tenantId), eq(purchaseOrderLine.orderId, id)))
      .orderBy(asc(purchaseOrderLine.lineNo));
    return {
      entityType: 'purchase-order',
      entityId: order.id,
      entityNo: order.documentNo,
      data: {
        documentNo: order.documentNo,
        businessDate: order.businessDate,
        supplierName: text(order.supplierName),
        supplierContact: text(order.supplierContact),
        currency: order.currency,
        status: order.status,
        statusLabel: statusLabel(order.status),
        totalAmount: order.totalAmount,
        taxAmount: order.taxAmount,
        grandTotal: sum(order.totalAmount, order.taxAmount),
        remark: text(order.remark),
        createdAt: fmtTime(order.createdAt),
      },
      lines: lines.map((line) => this.lineText(line)),
    };
  }

  private async renderExpenseClaim(tx: Database, tenantId: string, id: string, actor?: PrintActor): Promise<RenderedDocument | null> {
    const [claim] = await tx
      .select({
        id: expenseClaim.id,
        documentNo: expenseClaim.documentNo,
        businessDate: expenseClaim.businessDate,
        status: expenseClaim.status,
        totalAmount: expenseClaim.totalAmount,
        remark: expenseClaim.remark,
        applicantId: expenseClaim.applicantId,
        applicantName: userAccount.displayName,
        createdAt: expenseClaim.createdAt,
      })
      .from(expenseClaim)
      .leftJoin(userAccount, eq(userAccount.id, expenseClaim.applicantId))
      .where(and(eq(expenseClaim.tenantId, tenantId), eq(expenseClaim.id, id)))
      .limit(1);
    if (!claim) return null;
    if (actor) {
      const scope = await resolveDataScope(tx, tenantId, actor.userId, actor.orgUnitId ?? null);
      if (!(await canAccessOwner(tx, tenantId, scope, claim.applicantId))) return null;
    }
    const lines = await tx
      .select()
      .from(expenseClaimLine)
      .where(and(eq(expenseClaimLine.tenantId, tenantId), eq(expenseClaimLine.claimId, id)))
      .orderBy(asc(expenseClaimLine.lineNo));
    return {
      entityType: 'expense-claim',
      entityId: claim.id,
      entityNo: claim.documentNo,
      data: {
        documentNo: claim.documentNo,
        applicantName: text(claim.applicantName),
        businessDate: claim.businessDate,
        status: claim.status,
        statusLabel: statusLabel(claim.status),
        totalAmount: claim.totalAmount,
        remark: text(claim.remark),
        createdAt: fmtTime(claim.createdAt),
      },
      lines: lines.map((line) => ({
        lineNo: String(line.lineNo),
        expenseType: line.expenseType,
        expenseTypeLabel: tOr('print.expenseType.' + line.expenseType, EXPENSE_TYPE_LABEL[line.expenseType] ?? line.expenseType),
        description: line.description,
        occurredDate: line.occurredDate,
        amount: line.amount,
        remark: text(line.remark),
      })),
    };
  }

  private async renderJournalEntry(tx: Database, tenantId: string, id: string): Promise<RenderedDocument | null> {
    const [entry] = await tx
      .select()
      .from(journalEntry)
      .where(and(eq(journalEntry.tenantId, tenantId), eq(journalEntry.id, id)))
      .limit(1);
    if (!entry) return null;
    const lines = await tx
      .select({
        lineNo: journalLine.lineNo,
        accountCode: ledgerAccount.accountCode,
        accountName: ledgerAccount.accountName,
        summary: journalLine.summary,
        debit: journalLine.debit,
        credit: journalLine.credit,
      })
      .from(journalLine)
      .leftJoin(ledgerAccount, and(eq(journalLine.accountId, ledgerAccount.id), eq(journalLine.tenantId, ledgerAccount.tenantId)))
      .where(and(eq(journalLine.tenantId, tenantId), eq(journalLine.entryId, id)))
      .orderBy(asc(journalLine.lineNo));
    return {
      entityType: 'journal-entry',
      entityId: entry.id,
      entityNo: entry.voucherNo,
      data: {
        voucherNo: entry.voucherNo,
        voucherDate: entry.voucherDate,
        description: entry.description,
        sourceNo: text(entry.sourceNo),
        status: entry.status,
        statusLabel: statusLabel(entry.status),
        totalDebit: entry.totalDebit,
        totalCredit: entry.totalCredit,
        createdAt: fmtTime(entry.createdAt),
      },
      lines: lines.map((line) => ({
        lineNo: String(line.lineNo),
        accountCode: text(line.accountCode),
        accountName: text(line.accountName),
        summary: text(line.summary),
        debit: line.debit,
        credit: line.credit,
      })),
    };
  }

  private lineText(line: Record<string, unknown>): Record<string, string> {
    const out: Record<string, string> = {};
    for (const [key, value] of Object.entries(line)) out[key] = text(value);
    return out;
  }
}

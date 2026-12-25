import { BadRequestException, ConflictException, HttpException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { and, asc, desc, eq, ilike, or, sql } from 'drizzle-orm';
import { ERROR_CODES, type OrderBatchActionInput, type PurchaseOrderCreateInput, type PurchaseOrderUpdateInput } from '@nexus/shared';
import { nextDocumentNo } from '../../common/document-number';
import { prepareOrderLines } from '../../common/order-lines';
import type { OrderListSortField, PageQuery } from '../../common/pagination';
import type { Database } from '../../db/client';
import { goodsReceipt, goodsReceiptLine, material, purchaseOrder, purchaseOrderLine, purchaseOrderRevision, purchaseReturn, purchaseReturnLine, supplier } from '../../db/schema';
import { withTenant } from '../../db/tenant-tx';
import { canAccessOwner, createdByScopeCondition, resolveDataScope } from '../../common/data-scope';
import { statusLabel } from '../../common/change-log-labels';
import { AuditService } from '../platform/audit.service';
import { ChangeLogService } from '../platform/change-log.service';
import { DATABASE } from '../platform/database.token';
import { WorkflowService } from '../workflow/workflow.service';
import { t } from '../../common/i18n';
import { legalEntityCond } from '../../common/books';
import { occupyBudget } from '../finance/budget-occupation';

export interface PurchaseRequestMeta {
  requestId?: string | null;
  clientIp?: string | null;
}

export type PurchaseOrderQuery = PageQuery & { status?: string; sort?: OrderListSortField; order?: 'asc' | 'desc' };

const supplierJoin = and(eq(purchaseOrder.supplierId, supplier.id), eq(purchaseOrder.tenantId, supplier.tenantId));
const orderFields = {
  id: purchaseOrder.id,
  documentNo: purchaseOrder.documentNo,
  supplierId: purchaseOrder.supplierId,
  supplierName: supplier.supplierName,
  businessDate: purchaseOrder.businessDate,
  currency: purchaseOrder.currency,
  status: purchaseOrder.status,
  totalAmount: purchaseOrder.totalAmount,
  taxAmount: purchaseOrder.taxAmount,
  workflowInstanceId: purchaseOrder.workflowInstanceId,
  createdAt: purchaseOrder.createdAt,
  updatedAt: purchaseOrder.updatedAt,
};

@Injectable()
export class PurchaseOrderService {
  constructor(
    @Inject(DATABASE) private readonly database: Database,
    private readonly audit: AuditService,
    private readonly workflowService: WorkflowService,
    private readonly changeLog?: ChangeLogService,
  ) {}

  async listPurchaseOrders(tenantId: string, query: PurchaseOrderQuery, actor?: { userId: string; orgUnitId?: string | null; legalEntityId?: string | null }) {
    return withTenant(this.database, tenantId, async (tx) => {
      const conditions = [eq(purchaseOrder.tenantId, tenantId)];
      if (query.status && query.status !== 'ALL') conditions.push(eq(purchaseOrder.status, query.status));
      if (query.keyword) {
        conditions.push(
          or(
            ilike(purchaseOrder.documentNo, `%${query.keyword}%`),
            ilike(supplier.supplierName, `%${query.keyword}%`),
          )!,
        );
      }
      if (actor?.legalEntityId !== undefined) conditions.push(legalEntityCond(purchaseOrder.legalEntityId, actor.legalEntityId)!);
      if (actor) {
        const scope = await resolveDataScope(tx, tenantId, actor.userId, actor.orgUnitId ?? null);
        const scopeCond = createdByScopeCondition(purchaseOrder.createdBy, tenantId, scope);
        if (scopeCond) conditions.push(scopeCond);
      }
      const where = and(...conditions);
      const [countRow] = await tx
        .select({ count: sql<number>`count(*)::int` })
        .from(purchaseOrder)
        .leftJoin(supplier, supplierJoin)
        .where(where);
      const sortColumns = {
        documentNo: purchaseOrder.documentNo, businessDate: purchaseOrder.businessDate,
        totalAmount: purchaseOrder.totalAmount, status: purchaseOrder.status, createdAt: purchaseOrder.createdAt,
      };
      const sortColumn = sortColumns[query.sort ?? 'createdAt'];
      const sortDirection = query.order === 'asc' ? asc : desc;
      const items = await tx
        .select(orderFields)
        .from(purchaseOrder)
        .leftJoin(supplier, supplierJoin)
        .where(where)
        .orderBy(sortDirection(sortColumn), desc(purchaseOrder.id))
        .limit(query.size)
        .offset((query.page - 1) * query.size);
      return { items, total: countRow?.count ?? 0, page: query.page, size: query.size };
    });
  }

  async getPurchaseOrder(tenantId: string, id: string, actor?: { userId: string; orgUnitId?: string | null; legalEntityId?: string | null }) {
    return withTenant(this.database, tenantId, async (tx) => {
      const detail = await this.loadDetail(tx, tenantId, id);
      if (actor?.legalEntityId !== undefined && (detail.legalEntityId ?? null) !== actor.legalEntityId) {
        throw new NotFoundException({ code: ERROR_CODES.SYSTEM_NOT_FOUND, message: t('err.the-purchase-order-does-not-exist') });
      }
      if (actor) {
        const scope = await resolveDataScope(tx, tenantId, actor.userId, actor.orgUnitId ?? null);
        if (!(await canAccessOwner(tx, tenantId, scope, detail.createdBy ?? null))) {
          throw new NotFoundException({ code: ERROR_CODES.SYSTEM_NOT_FOUND, message: t('err.the-purchase-order-does-not-exist') });
        }
      }
      return detail;
    });
  }

  async createPurchaseOrder(
    tenantId: string,
    actorId: string,
    input: PurchaseOrderCreateInput,
    legalEntityId: string | null,
    meta: PurchaseRequestMeta,
  ) {
    return withTenant(this.database, tenantId, tx => this.createDraft(tx, tenantId, actorId, input, legalEntityId, meta));
  }

  async createDraft(tx: Database, tenantId: string, actorId: string, input: PurchaseOrderCreateInput, legalEntityId: string | null, meta: PurchaseRequestMeta) {
      const [sup] = await tx
        .select({ id: supplier.id })
        .from(supplier)
        .where(and(eq(supplier.tenantId, tenantId), eq(supplier.id, input.supplierId), eq(supplier.status, 'ACTIVE')))
        .for('share');
      if (!sup) throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message: t('err.the-supplier-does-not-exist-or-is-disabled') });

      const { items, totalAmount, taxAmount } = await prepareOrderLines(tx, tenantId, input.lines);
      const documentNo = await nextDocumentNo(tx, tenantId, 'PURCHASE_ORDER', 'PO');
      const [order] = await tx
        .insert(purchaseOrder)
        .values({
          tenantId,
          legalEntityId,
          documentNo,
          supplierId: input.supplierId,
          businessDate: input.businessDate,
          currency: input.currency ?? 'CNY',
          status: 'DRAFT',
          totalAmount,
          taxAmount,
          remark: input.remark || null,
          budgetId: input.budgetId ?? null,
          createdBy: actorId,
        })
        .returning({ id: purchaseOrder.id });
      await tx.insert(purchaseOrderLine).values(items.map((line) => ({ tenantId, orderId: order.id, ...line })));
      if (input.budgetId) {
        await occupyBudget(tx, tenantId, legalEntityId, input.budgetId, totalAmount, `采购订单 ${documentNo}`, input.businessDate, actorId);
      }
      await this.audit.record(tx, {
        tenantId,
        userId: actorId,
        action: 'purchase.order.create',
        resourceType: 'purchase_order',
        resourceId: order.id,
        payload: { documentNo, supplierId: input.supplierId, totalAmount },
        ...meta,
      });
      return this.loadDetail(tx, tenantId, order.id);
  }

  async updateDraft(
    tenantId: string, actorId: string, id: string, input: PurchaseOrderUpdateInput,
    orgUnitId: string | null, meta: PurchaseRequestMeta, legalEntityId?: string | null,
  ) {
    return withTenant(this.database, tenantId, async (tx) => {
      const header = await this.loadHeader(tx, tenantId, id, true);
      if (legalEntityId !== undefined && (header.legalEntityId ?? null) !== legalEntityId) {
        throw new NotFoundException({ code: ERROR_CODES.SYSTEM_NOT_FOUND, message: t('err.the-purchase-order-does-not-exist') });
      }
      const scope = await resolveDataScope(tx, tenantId, actorId, orgUnitId);
      if (!(await canAccessOwner(tx, tenantId, scope, header.createdBy))) {
        throw new NotFoundException({ code: ERROR_CODES.SYSTEM_NOT_FOUND, message: t('err.the-purchase-order-does-not-exist') });
      }
      if (header.status !== 'DRAFT') {
        throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message: t('err.only-a-draft-order-can-be-edited') });
      }
      if (header.version !== input.version) {
        throw new ConflictException({ code: ERROR_CODES.CONFLICT_IDEMPOTENCY, message: t('err.the-order-was-modified-reopen-the-detail-page-') });
      }
      const [partner] = await tx.select({ id: supplier.id }).from(supplier).where(and(
        eq(supplier.tenantId, tenantId), eq(supplier.id, input.supplierId), eq(supplier.status, 'ACTIVE'),
      )).for('share');
      if (!partner) throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message: t('err.the-supplier-does-not-exist-or-is-disabled') });
      const { items, totalAmount, taxAmount } = await prepareOrderLines(tx, tenantId, input.lines);
      const before = await this.loadDetail(tx, tenantId, id);
      await tx.update(purchaseOrder).set({
        supplierId: input.supplierId, businessDate: input.businessDate, currency: input.currency ?? 'CNY',
        remark: input.remark || null, totalAmount, taxAmount,
        version: sql`${purchaseOrder.version} + 1`, updatedAt: new Date(),
      }).where(and(eq(purchaseOrder.tenantId, tenantId), eq(purchaseOrder.id, id)));
      await tx.delete(purchaseOrderLine).where(and(eq(purchaseOrderLine.tenantId, tenantId), eq(purchaseOrderLine.orderId, id)));
      await tx.insert(purchaseOrderLine).values(items.map((line) => ({ tenantId, orderId: id, ...line })));
      const after = await this.loadDetail(tx, tenantId, id);
      await tx.insert(purchaseOrderRevision).values({
        tenantId, orderId: id, version: after.version,
        reason: input.changeReason ?? null, snapshot: after as unknown as Record<string, unknown>, changedBy: actorId,
      });
      await this.changeLog?.recordChanges(tx, {
        tenantId, entityType: 'purchase-order', entityId: id, entityNo: header.documentNo, changedBy: actorId,
        changes: [
          ...([['supplierName', '供应商'], ['businessDate', '业务日期'], ['currency', '币种'],
            ['remark', '订单备注'], ['totalAmount', '未税金额'], ['taxAmount', '税额']] as const).map(([field, fieldLabel]) =>
            ({ field, fieldLabel, oldValue: before[field], newValue: after[field] })),
          { field: 'lines', fieldLabel: '订单明细',
            oldValue: before.lines.map(({ lineNo, materialId, quantity, unitPrice, taxRate, amount, taxAmount, remark }) =>
              ({ lineNo, materialId, quantity, unitPrice, taxRate, amount, taxAmount, remark })), newValue: items },
        ],
      });
      await this.audit.record(tx, {
        tenantId, userId: actorId, action: 'purchase.order.update', resourceType: 'purchase_order', resourceId: id,
        payload: { documentNo: header.documentNo, version: after.version, totalAmount, taxAmount, lineCount: items.length }, ...meta,
      });
      return after;
    });
  }

  async submitPurchaseOrder(tenantId: string, actorId: string, id: string, meta: PurchaseRequestMeta, legalEntityId?: string | null) {
    return this.transition(tenantId, actorId, id, 'submit', meta, legalEntityId);
  }

  async cancelPurchaseOrder(tenantId: string, actorId: string, id: string, meta: PurchaseRequestMeta, legalEntityId?: string | null) {
    return this.transition(tenantId, actorId, id, 'cancel', meta, legalEntityId);
  }

  async batchAction(tenantId: string, actorId: string, input: OrderBatchActionInput, meta: PurchaseRequestMeta, legalEntityId?: string | null) {
    type BatchItem = { id: string; ok: boolean; documentNo?: string; status?: string; message?: string };
    const items: BatchItem[] = [];
    for (const id of input.ids) {
      try {
        const order = input.action === 'submit'
          ? await this.submitPurchaseOrder(tenantId, actorId, id, meta, legalEntityId)
          : await this.cancelPurchaseOrder(tenantId, actorId, id, meta, legalEntityId);
        items.push({ id, ok: true, documentNo: order.documentNo, status: order.status });
      } catch (error) {
        const response = error instanceof HttpException ? error.getResponse() : null;
        const message = response && typeof response === 'object' && 'message' in response
          ? String((response as { message?: unknown }).message)
          : error instanceof Error ? error.message : '操作失败';
        items.push({ id, ok: false, message });
      }
    }
    const succeeded = items.filter((item) => item.ok).length;
    return { total: items.length, succeeded, failed: items.length - succeeded, items };
  }

  private async transition(
    tenantId: string,
    actorId: string,
    id: string,
    action: 'submit' | 'cancel',
    meta: PurchaseRequestMeta,
    legalEntityId?: string | null,
  ) {
    return withTenant(this.database, tenantId, async (tx) => {
      const order = await this.loadHeader(tx, tenantId, id, true);
      if (legalEntityId !== undefined && (order.legalEntityId ?? null) !== legalEntityId) {
        throw new NotFoundException({ code: ERROR_CODES.SYSTEM_NOT_FOUND, message: t('err.the-purchase-order-does-not-exist') });
      }
      if (order.status !== 'DRAFT') {
        throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message: t('err.only-a-draft-purchase-order-can-be-submitted-o') });
      }
      const status = action === 'submit' ? 'PENDING_APPROVAL' : 'CANCELLED';
      const binding: { workflowInstanceId?: string } = {};
      if (action === 'submit') {
        binding.workflowInstanceId = await this.workflowService.submitOrderInTx(
          tx, actorId, { ...order, businessType: 'PURCHASE_ORDER' }, meta,
        );
      }
      const [changed] = await tx
        .update(purchaseOrder)
        .set({ status, ...binding, version: sql`${purchaseOrder.version} + 1`, updatedAt: new Date() })
        .where(and(eq(purchaseOrder.tenantId, tenantId), eq(purchaseOrder.id, id), eq(purchaseOrder.status, 'DRAFT')))
        .returning({ id: purchaseOrder.id });
      if (!changed) throw new ConflictException({ code: ERROR_CODES.CONFLICT_IDEMPOTENCY, message: t('err.the-purchase-order-status-has-changed') });
      await this.changeLog?.recordChanges(tx, {
        tenantId,
        entityType: 'purchase-order',
        entityId: id,
        entityNo: order.documentNo,
        changedBy: actorId,
        changes: [{ field: 'status', fieldLabel: '状态', oldValue: statusLabel('DRAFT'), newValue: statusLabel(status) }],
      });
      await this.audit.record(tx, {
        tenantId,
        userId: actorId,
        action: `purchase.order.${action}`,
        resourceType: 'purchase_order',
        resourceId: id,
        payload: { documentNo: order.documentNo, ...binding },
        ...meta,
      });
      return this.loadDetail(tx, tenantId, id);
    });
  }

  private async loadHeader(tx: Database, tenantId: string, id: string, lock = false) {
    const query = tx
      .select({
        ...orderFields,
        tenantId: purchaseOrder.tenantId,
        legalEntityId: purchaseOrder.legalEntityId,
        remark: purchaseOrder.remark,
        createdBy: purchaseOrder.createdBy,
        version: purchaseOrder.version,
      })
      .from(purchaseOrder)
      .leftJoin(supplier, supplierJoin)
      .where(and(eq(purchaseOrder.tenantId, tenantId), eq(purchaseOrder.id, id)));
    const [order] = await (lock ? query.for('update', { of: purchaseOrder }) : query);
    if (!order) throw new NotFoundException({ code: ERROR_CODES.SYSTEM_NOT_FOUND, message: t('err.the-purchase-order-does-not-exist') });
    return order;
  }

  private async loadDetail(tx: Database, tenantId: string, id: string) {
    const order = await this.loadHeader(tx, tenantId, id);
    const lines = await tx
      .select({
        id: purchaseOrderLine.id,
        lineNo: purchaseOrderLine.lineNo,
        materialId: purchaseOrderLine.materialId,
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
      .orderBy(purchaseOrderLine.lineNo);
    const receivedRows = await tx
      .select({ lineId: goodsReceiptLine.purchaseOrderLineId, qty: sql<string>`sum(${goodsReceiptLine.quantity})::text` })
      .from(goodsReceiptLine)
      .innerJoin(goodsReceipt, and(eq(goodsReceipt.id, goodsReceiptLine.receiptId), eq(goodsReceipt.tenantId, tenantId)))
      .where(eq(goodsReceipt.purchaseOrderId, id))
      .groupBy(goodsReceiptLine.purchaseOrderLineId);
    const receivedMap = new Map(receivedRows.map((r) => [r.lineId, r.qty ?? '0.000000']));
    const returnedRows = await tx
      .select({ lineId: purchaseReturnLine.purchaseOrderLineId, qty: sql<string>`sum(${purchaseReturnLine.quantity})::text` })
      .from(purchaseReturnLine)
      .innerJoin(purchaseReturn, and(eq(purchaseReturn.id, purchaseReturnLine.returnId), eq(purchaseReturn.tenantId, tenantId)))
      .where(eq(purchaseReturn.purchaseOrderId, id))
      .groupBy(purchaseReturnLine.purchaseOrderLineId);
    const returnedMap = new Map(returnedRows.map((r) => [r.lineId, r.qty ?? '0.000000']));
    return {
      ...order,
      lines: lines.map((line) => ({
        ...line,
        receivedQty: receivedMap.get(line.id) ?? '0.000000',
        returnedQty: returnedMap.get(line.id) ?? '0.000000',
      })),
    };
  }
}

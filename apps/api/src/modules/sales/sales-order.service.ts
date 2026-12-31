import { BadRequestException, ConflictException, HttpException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { Decimal } from 'decimal.js';
import { and, asc, desc, eq, ilike, inArray, or, sql } from 'drizzle-orm';
import { ERROR_CODES, type OrderBatchActionInput, type SalesOrderCreateInput, type SalesOrderUpdateInput } from '@nexus/shared';
import { emitAutomationEvent } from '../../common/automation-bus';
import { nextDocumentNo } from '../../common/document-number';
import { prepareOrderLines } from '../../common/order-lines';
import type { OrderListSortField, PageQuery } from '../../common/pagination';
import type { Database } from '../../db/client';
import { customer, deliveryOrder, deliveryOrderLine, financePayment, inventoryBalance, inventoryTransaction, material, salesOrder, salesOrderLine, salesReturn, salesReturnLine } from '../../db/schema';
import { withTenant } from '../../db/tenant-tx';
import { canAccessOwner, createdByScopeCondition, resolveDataScope } from '../../common/data-scope';
import { statusLabel } from '../../common/change-log-labels';
import { AuditService } from '../platform/audit.service';
import { ChangeLogService } from '../platform/change-log.service';
import { DATABASE } from '../platform/database.token';
import { WorkflowService } from '../workflow/workflow.service';
import { t } from '../../common/i18n';
import { legalEntityCond } from '../../common/books';

export interface SalesRequestMeta {
  requestId?: string | null;
  clientIp?: string | null;
}

export type SalesOrderQuery = PageQuery & { status?: string; sort?: OrderListSortField; order?: 'asc' | 'desc' };

const customerJoin = and(eq(salesOrder.customerId, customer.id), eq(salesOrder.tenantId, customer.tenantId));
const orderFields = {
  id: salesOrder.id,
  documentNo: salesOrder.documentNo,
  customerId: salesOrder.customerId,
  customerName: customer.customerName,
  businessDate: salesOrder.businessDate,
  currency: salesOrder.currency,
  status: salesOrder.status,
  totalAmount: salesOrder.totalAmount,
  taxAmount: salesOrder.taxAmount,
  workflowInstanceId: salesOrder.workflowInstanceId,
  createdAt: salesOrder.createdAt,
  updatedAt: salesOrder.updatedAt,
};

@Injectable()
export class SalesOrderService {
  constructor(
    @Inject(DATABASE) private readonly database: Database,
    private readonly audit: AuditService,
    private readonly workflowService: WorkflowService,
    private readonly changeLog?: ChangeLogService,
  ) {}

  async listSalesOrders(tenantId: string, query: SalesOrderQuery, actor?: { userId: string; orgUnitId?: string | null; legalEntityId?: string | null }) {
    return withTenant(this.database, tenantId, async (tx) => {
      const conditions = [eq(salesOrder.tenantId, tenantId)];
      if (query.status && query.status !== 'ALL') conditions.push(eq(salesOrder.status, query.status));
      if (query.keyword) {
        conditions.push(
          or(
            ilike(salesOrder.documentNo, `%${query.keyword}%`),
            ilike(customer.customerName, `%${query.keyword}%`),
          )!,
        );
      }
      if (actor?.legalEntityId !== undefined) conditions.push(legalEntityCond(salesOrder.legalEntityId, actor.legalEntityId)!);
      if (actor) {
        const scope = await resolveDataScope(tx, tenantId, actor.userId, actor.orgUnitId ?? null);
        const scopeCond = createdByScopeCondition(salesOrder.createdBy, tenantId, scope);
        if (scopeCond) conditions.push(scopeCond);
      }
      const where = and(...conditions);
      const [countRow] = await tx
        .select({ count: sql<number>`count(*)::int` })
        .from(salesOrder)
        .leftJoin(customer, customerJoin)
        .where(where);
      const sortColumns = {
        documentNo: salesOrder.documentNo, businessDate: salesOrder.businessDate,
        totalAmount: salesOrder.totalAmount, status: salesOrder.status, createdAt: salesOrder.createdAt,
      };
      const sortColumn = sortColumns[query.sort ?? 'createdAt'];
      const sortDirection = query.order === 'asc' ? asc : desc;
      const items = await tx
        .select(orderFields)
        .from(salesOrder)
        .leftJoin(customer, customerJoin)
        .where(where)
        .orderBy(sortDirection(sortColumn), desc(salesOrder.id))
        .limit(query.size)
        .offset((query.page - 1) * query.size);
      return { items, total: countRow?.count ?? 0, page: query.page, size: query.size };
    });
  }

  async getSalesOrder(tenantId: string, id: string, actor?: { userId: string; orgUnitId?: string | null; legalEntityId?: string | null }) {
    return withTenant(this.database, tenantId, async (tx) => {
      const detail = await this.loadDetail(tx, tenantId, id);
      if (actor?.legalEntityId !== undefined && (detail.legalEntityId ?? null) !== actor.legalEntityId) {
        throw new NotFoundException({ code: ERROR_CODES.SYSTEM_NOT_FOUND, message: t('err.the-sales-order-does-not-exist') });
      }
      if (actor) {
        const scope = await resolveDataScope(tx, tenantId, actor.userId, actor.orgUnitId ?? null);
        if (!(await canAccessOwner(tx, tenantId, scope, detail.createdBy ?? null))) {
          throw new NotFoundException({ code: ERROR_CODES.SYSTEM_NOT_FOUND, message: t('err.the-sales-order-does-not-exist') });
        }
      }
      return detail;
    });
  }

  async createSalesOrder(
    tenantId: string,
    actorId: string,
    input: SalesOrderCreateInput,
    legalEntityId: string | null,
    meta: SalesRequestMeta,
  ) {
    return withTenant(this.database, tenantId, tx => this.createDraft(tx, tenantId, actorId, input, legalEntityId, meta));
  }

  async createDraft(tx: Database, tenantId: string, actorId: string, input: SalesOrderCreateInput, legalEntityId: string | null, meta: SalesRequestMeta) {
      const [cust] = await tx
        .select({ id: customer.id })
        .from(customer)
        .where(and(eq(customer.tenantId, tenantId), eq(customer.id, input.customerId), eq(customer.status, 'ACTIVE')))
        .for('share');
      if (!cust) throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message: t('err.the-customer-does-not-exist-or-is-disabled') });

      const { items, totalAmount, taxAmount } = await prepareOrderLines(tx, tenantId, input.lines);
      const documentNo = await nextDocumentNo(tx, tenantId, 'SALES_ORDER', 'SO');
      const [order] = await tx
        .insert(salesOrder)
        .values({
          tenantId,
          legalEntityId,
          documentNo,
          customerId: input.customerId,
          businessDate: input.businessDate,
          currency: input.currency ?? 'CNY',
          status: 'DRAFT',
          totalAmount,
          taxAmount,
          remark: input.remark || null,
          createdBy: actorId,
        })
        .returning({ id: salesOrder.id });
      await tx.insert(salesOrderLine).values(items.map((line) => ({ tenantId, orderId: order.id, ...line })));
      await this.audit.record(tx, {
        tenantId,
        userId: actorId,
        action: 'sales.order.create',
        resourceType: 'sales_order',
        resourceId: order.id,
        payload: { documentNo, customerId: input.customerId, totalAmount },
        ...meta,
      });
      return this.loadDetail(tx, tenantId, order.id);
  }

  async updateDraft(
    tenantId: string, actorId: string, id: string, input: SalesOrderUpdateInput,
    orgUnitId: string | null, meta: SalesRequestMeta, legalEntityId?: string | null,
  ) {
    return withTenant(this.database, tenantId, async (tx) => {
      const header = await this.loadHeader(tx, tenantId, id, true);
      if (legalEntityId !== undefined && (header.legalEntityId ?? null) !== legalEntityId) {
        throw new NotFoundException({ code: ERROR_CODES.SYSTEM_NOT_FOUND, message: t('err.the-sales-order-does-not-exist') });
      }
      const scope = await resolveDataScope(tx, tenantId, actorId, orgUnitId);
      if (!(await canAccessOwner(tx, tenantId, scope, header.createdBy))) {
        throw new NotFoundException({ code: ERROR_CODES.SYSTEM_NOT_FOUND, message: t('err.the-sales-order-does-not-exist') });
      }
      if (header.status !== 'DRAFT') {
        throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message: t('err.only-a-draft-order-can-be-edited') });
      }
      if (header.version !== input.version) {
        throw new ConflictException({ code: ERROR_CODES.CONFLICT_IDEMPOTENCY, message: t('err.the-order-was-modified-reopen-the-detail-page-') });
      }
      const [partner] = await tx.select({ id: customer.id }).from(customer).where(and(
        eq(customer.tenantId, tenantId), eq(customer.id, input.customerId), eq(customer.status, 'ACTIVE'),
      )).for('share');
      if (!partner) throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message: t('err.the-customer-does-not-exist-or-is-disabled') });
      const { items, totalAmount, taxAmount } = await prepareOrderLines(tx, tenantId, input.lines);
      const before = await this.loadDetail(tx, tenantId, id);
      await tx.update(salesOrder).set({
        customerId: input.customerId, businessDate: input.businessDate, currency: input.currency ?? 'CNY',
        remark: input.remark || null, totalAmount, taxAmount,
        version: sql`${salesOrder.version} + 1`, updatedAt: new Date(),
      }).where(and(eq(salesOrder.tenantId, tenantId), eq(salesOrder.id, id)));
      await tx.delete(salesOrderLine).where(and(eq(salesOrderLine.tenantId, tenantId), eq(salesOrderLine.orderId, id)));
      await tx.insert(salesOrderLine).values(items.map((line) => ({ tenantId, orderId: id, ...line })));
      const after = await this.loadDetail(tx, tenantId, id);
      await this.changeLog?.recordChanges(tx, {
        tenantId, entityType: 'sales-order', entityId: id, entityNo: header.documentNo, changedBy: actorId,
        changes: [
          ...([['customerName', '客户'], ['businessDate', '业务日期'], ['currency', '币种'],
            ['remark', '订单备注'], ['totalAmount', '未税金额'], ['taxAmount', '税额']] as const).map(([field, fieldLabel]) =>
            ({ field, fieldLabel, oldValue: before[field], newValue: after[field] })),
          { field: 'lines', fieldLabel: '订单明细',
            oldValue: before.lines.map(({ lineNo, materialId, quantity, unitPrice, taxRate, amount, taxAmount, remark }) =>
              ({ lineNo, materialId, quantity, unitPrice, taxRate, amount, taxAmount, remark })), newValue: items },
        ],
      });
      await this.audit.record(tx, {
        tenantId, userId: actorId, action: 'sales.order.update', resourceType: 'sales_order', resourceId: id,
        payload: { documentNo: header.documentNo, version: after.version, totalAmount, taxAmount, lineCount: items.length }, ...meta,
      });
      return after;
    });
  }

  async submitSalesOrder(tenantId: string, actorId: string, id: string, meta: SalesRequestMeta, legalEntityId?: string | null) {
    return this.transition(tenantId, actorId, id, 'submit', meta, legalEntityId);
  }

  async cancelSalesOrder(tenantId: string, actorId: string, id: string, meta: SalesRequestMeta, legalEntityId?: string | null) {
    return this.transition(tenantId, actorId, id, 'cancel', meta, legalEntityId);
  }

  async completeSalesOrder(tenantId: string, actorId: string, id: string, meta: SalesRequestMeta, legalEntityId?: string | null) {
    const order = await this.transition(tenantId, actorId, id, 'complete', meta, legalEntityId);
    void emitAutomationEvent({
      tenantId,
      triggerType: 'SALES_ORDER_COMPLETED',
      entityType: 'sales-order',
      entityId: order.id,
      entityNo: order.documentNo,
      amount: order.totalAmount,
      ownerId: order.createdBy,
      link: '/sales/orders',
    });
    return order;
  }

  async batchAction(tenantId: string, actorId: string, input: OrderBatchActionInput, meta: SalesRequestMeta, legalEntityId?: string | null) {
    type BatchItem = { id: string; ok: boolean; documentNo?: string; status?: string; message?: string };
    const items: BatchItem[] = [];
    for (const id of input.ids) {
      try {
        const order = input.action === 'submit'
          ? await this.submitSalesOrder(tenantId, actorId, id, meta, legalEntityId)
          : await this.cancelSalesOrder(tenantId, actorId, id, meta, legalEntityId);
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
    action: 'submit' | 'cancel' | 'complete',
    meta: SalesRequestMeta,
    legalEntityId?: string | null,
  ) {
    return withTenant(this.database, tenantId, async (tx) => {
      const order = await this.loadHeader(tx, tenantId, id, true);
      if (legalEntityId !== undefined && (order.legalEntityId ?? null) !== legalEntityId) {
        throw new NotFoundException({ code: ERROR_CODES.SYSTEM_NOT_FOUND, message: t('err.the-sales-order-does-not-exist') });
      }
      const from = action === 'complete' ? 'APPROVED' : 'DRAFT';
      if (order.status !== from) {
        throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message: t('err.the-current-sales-order-status-does-not-allow-') });
      }
      const status = { submit: 'PENDING_APPROVAL', cancel: 'CANCELLED', complete: 'COMPLETED' }[action];
      const binding: { workflowInstanceId?: string } = {};
      if (action === 'submit') {
        await this.assertCreditLimit(tx, tenantId, order);
        binding.workflowInstanceId = await this.workflowService.submitOrderInTx(
          tx, actorId, { ...order, businessType: 'SALES_ORDER' }, meta,
        );
        await this.syncStockReservation(tx, tenantId, actorId, id, 'reserve', meta);
      }
      if (action === 'cancel') {
        await this.syncStockReservation(tx, tenantId, actorId, id, 'release', meta);
      }
      const [changed] = await tx
        .update(salesOrder)
        .set({ status, ...binding, version: sql`${salesOrder.version} + 1`, updatedAt: new Date() })
        .where(and(eq(salesOrder.tenantId, tenantId), eq(salesOrder.id, id), eq(salesOrder.status, from)))
        .returning({ id: salesOrder.id });
      if (!changed) throw new ConflictException({ code: ERROR_CODES.CONFLICT_IDEMPOTENCY, message: t('err.the-sales-order-status-has-changed') });
      await this.changeLog?.recordChanges(tx, {
        tenantId,
        entityType: 'sales-order',
        entityId: id,
        entityNo: order.documentNo,
        changedBy: actorId,
        changes: [{ field: 'status', fieldLabel: '状态', oldValue: statusLabel(from), newValue: statusLabel(status) }],
      });
      await this.audit.record(tx, {
        tenantId,
        userId: actorId,
        action: `sales.order.${action}`,
        resourceType: 'sales_order',
        resourceId: id,
        payload: { documentNo: order.documentNo, ...binding },
        ...meta,
      });
      return this.loadDetail(tx, tenantId, id);
    });
  }

  private async syncStockReservation(tx: Database, tenantId: string, actorId: string, id: string, action: 'reserve' | 'release', meta: SalesRequestMeta) {
    const lines = await tx.select({
      materialId: salesOrderLine.materialId,
      quantity: salesOrderLine.quantity,
    }).from(salesOrderLine).where(and(eq(salesOrderLine.tenantId, tenantId), eq(salesOrderLine.orderId, id)));
    const [defaultWh] = await tx.select({ id: inventoryBalance.warehouseId })
      .from(inventoryBalance).where(eq(inventoryBalance.tenantId, tenantId)).limit(1);
    if (!defaultWh) return;
    for (const line of lines) {
      const remaining = new Decimal(line.quantity);
      if (!remaining.gt(0)) continue;
      const [bal] = await tx.select({ reservedQty: inventoryBalance.reservedQty, qty: inventoryBalance.qty })
        .from(inventoryBalance)
        .where(and(
          eq(inventoryBalance.tenantId, tenantId),
          eq(inventoryBalance.warehouseId, defaultWh.id),
          eq(inventoryBalance.materialId, line.materialId),
        ));
      if (action === 'release') {
        const reserved = new Decimal(bal?.reservedQty ?? '0');
        if (reserved.lte(0)) continue;
        await tx.update(inventoryBalance)
          .set({ reservedQty: sql`greatest(${inventoryBalance.reservedQty} - ${remaining.toFixed(6)}, 0)`, updatedAt: new Date() })
          .where(and(
            eq(inventoryBalance.tenantId, tenantId),
            eq(inventoryBalance.warehouseId, defaultWh.id),
            eq(inventoryBalance.materialId, line.materialId),
          ));
      } else if (bal && new Decimal(bal.qty).minus(bal.reservedQty).gte(remaining)) {
        await tx.update(inventoryBalance)
          .set({ reservedQty: sql`${inventoryBalance.reservedQty} + ${remaining.toFixed(6)}`, updatedAt: new Date() })
          .where(and(
            eq(inventoryBalance.tenantId, tenantId),
            eq(inventoryBalance.warehouseId, defaultWh.id),
            eq(inventoryBalance.materialId, line.materialId),
            sql`${inventoryBalance.qty} - ${inventoryBalance.reservedQty} >= ${remaining.toFixed(6)}`,
          ));
      }
      await tx.insert(inventoryTransaction).values({
        tenantId, warehouseId: defaultWh.id, materialId: line.materialId,
        businessType: action === 'reserve' ? 'RESERVE' : 'RELEASE_RESERVE',
        direction: 'OUT', quantity: remaining.toFixed(6),
        businessDate: new Date().toISOString().slice(0, 10),
        sourceType: 'SALES_ORDER', sourceId: id, operatorId: actorId,
      });
      await this.audit.record(tx, {
        tenantId, userId: actorId, action: `inventory.${action === 'reserve' ? 'reserve' : 'release'}`,
        resourceType: 'sales_order', resourceId: id,
        payload: { materialId: line.materialId, quantity: remaining.toFixed(6), warehouseId: defaultWh.id },
        ...meta,
      });
    }
  }

  private async assertCreditLimit(
    tx: Database,
    tenantId: string,
    order: { customerId: string; currency: string; totalAmount: string },
  ) {
    const [cust] = await tx
      .select({ creditLimit: customer.creditLimit, currency: customer.currency })
      .from(customer)
      .where(and(eq(customer.tenantId, tenantId), eq(customer.id, order.customerId)))
      .for('update');
    if (!cust) return;
    const limit = new Decimal(cust.creditLimit);
    if (limit.lte(0)) return;
    if (cust.currency !== order.currency) {
      throw new BadRequestException({
        code: ERROR_CODES.VALIDATION_FAILED,
        message: `客户信用额度以 ${cust.currency} 管理，当前订单币种为 ${order.currency}，无法校验信用额度`,
      });
    }
    const rows = await tx
      .select({ id: salesOrder.id, totalAmount: salesOrder.totalAmount })
      .from(salesOrder)
      .where(and(
        eq(salesOrder.tenantId, tenantId),
        eq(salesOrder.customerId, order.customerId),
        inArray(salesOrder.status, ['PENDING_APPROVAL', 'APPROVED', 'COMPLETED']),
      ));
    let used = new Decimal(0);
    for (const row of rows) used = used.plus(new Decimal(row.totalAmount));
    if (rows.length) {
      const [paid] = await tx
        .select({ total: sql<string>`coalesce(sum(${financePayment.amount}), 0)::text` })
        .from(financePayment)
        .where(and(
          eq(financePayment.tenantId, tenantId),
          eq(financePayment.sourceType, 'SALES_ORDER'),
          eq(financePayment.status, 'APPROVED'),
          inArray(financePayment.sourceId, rows.map((row) => row.id)),
        ));
      used = used.minus(new Decimal(paid?.total ?? '0'));
    }
    const amount = new Decimal(order.totalAmount);
    if (used.plus(amount).gt(limit)) {
      throw new BadRequestException({
        code: ERROR_CODES.VALIDATION_FAILED,
        message: `客户信用额度不足：信用额度 ${limit.toFixed(6)}，已占用 ${used.toFixed(6)}，本单金额 ${amount.toFixed(6)}`,
      });
    }
  }

  private async loadHeader(tx: Database, tenantId: string, id: string, lock = false) {
    const query = tx
      .select({
        ...orderFields,
        tenantId: salesOrder.tenantId,
        legalEntityId: salesOrder.legalEntityId,
        remark: salesOrder.remark,
        createdBy: salesOrder.createdBy,
        version: salesOrder.version,
      })
      .from(salesOrder)
      .leftJoin(customer, customerJoin)
      .where(and(eq(salesOrder.tenantId, tenantId), eq(salesOrder.id, id)));
    const [order] = await (lock ? query.for('update', { of: salesOrder }) : query);
    if (!order) throw new NotFoundException({ code: ERROR_CODES.SYSTEM_NOT_FOUND, message: t('err.the-sales-order-does-not-exist') });
    return order;
  }

  private async loadDetail(tx: Database, tenantId: string, id: string) {
    const order = await this.loadHeader(tx, tenantId, id);
    const lines = await tx
      .select({
        id: salesOrderLine.id,
        lineNo: salesOrderLine.lineNo,
        materialId: salesOrderLine.materialId,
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
      .orderBy(salesOrderLine.lineNo);
    const deliveredRows = await tx
      .select({ lineId: deliveryOrderLine.salesOrderLineId, qty: sql<string>`sum(${deliveryOrderLine.quantity})::text` })
      .from(deliveryOrderLine)
      .innerJoin(deliveryOrder, and(eq(deliveryOrder.id, deliveryOrderLine.deliveryOrderId), eq(deliveryOrder.tenantId, tenantId)))
      .where(eq(deliveryOrder.salesOrderId, id))
      .groupBy(deliveryOrderLine.salesOrderLineId);
    const deliveredMap = new Map(deliveredRows.map((r) => [r.lineId, r.qty ?? '0.000000']));
    const returnedRows = await tx
      .select({ lineId: salesReturnLine.salesOrderLineId, qty: sql<string>`sum(${salesReturnLine.quantity})::text` })
      .from(salesReturnLine)
      .innerJoin(salesReturn, and(eq(salesReturn.id, salesReturnLine.returnId), eq(salesReturn.tenantId, tenantId)))
      .where(eq(salesReturn.salesOrderId, id))
      .groupBy(salesReturnLine.salesOrderLineId);
    const returnedMap = new Map(returnedRows.map((r) => [r.lineId, r.qty ?? '0.000000']));
    return {
      ...order,
      lines: lines.map((line) => ({
        ...line,
        deliveredQty: deliveredMap.get(line.id) ?? '0.000000',
        returnedQty: returnedMap.get(line.id) ?? '0.000000',
      })),
    };
  }
}

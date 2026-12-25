import { BadRequestException, ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { and, desc, eq, ilike, inArray, isNull, or, sql } from 'drizzle-orm';
import { Decimal } from 'decimal.js';
import type { FinancePaymentCreateInput, FinancePaymentReviewInput, InvoiceCreateInput } from '@nexus/shared';
import { ERROR_CODES } from '@nexus/shared';
import { nextDocumentNo } from '../../common/document-number';
import { emitAutomationEvent } from '../../common/automation-bus';
import type { PageQuery } from '../../common/pagination';
import type { Database } from '../../db/client';
import { bankAccount, customer, financePayment, financeSettlement, financeSettlementLine, invoice, purchaseOrder, salesOrder, supplier } from '../../db/schema';
import { withTenant } from '../../db/tenant-tx';
import { AuditService } from '../platform/audit.service';
import { DATABASE } from '../platform/database.token';
import { postAutoJournal } from './ledger-posting';
import { assertOpenPeriod } from './accounting-period.service';
import { t } from '../../common/i18n';

export interface FinanceRequestMeta {
  requestId?: string | null;
  clientIp?: string | null;
}

export type FinanceLedgerQuery = PageQuery & { keyword?: string };
export type FinancePaymentQuery = PageQuery & { direction?: string };

const Dec = Decimal.clone({ precision: 40, rounding: Decimal.ROUND_HALF_UP });
const ZERO = new Dec(0);

function mixedCurrency(rows: { currency: string }[]): boolean {
  return new Set(rows.map((r) => r.currency)).size > 1;
}

@Injectable()
export class FinanceService {
  constructor(
    @Inject(DATABASE) private readonly database: Database,
    private readonly audit: AuditService,
  ) {}

  async listInvoices(tenantId: string, legalEntityId: string | null, query: PageQuery & { invoiceType?: string }) {
    return withTenant(this.database, tenantId, async (tx) => {
      const conditions = [this.legalScope(invoice, tenantId, legalEntityId)!];
      if (query.invoiceType && query.invoiceType !== 'ALL') conditions.push(eq(invoice.invoiceType, query.invoiceType));
      if (query.keyword) {
        conditions.push(
          or(
            ilike(invoice.invoiceNo, `%${query.keyword}%`),
            ilike(invoice.sourceOrderNo, `%${query.keyword}%`),
            ilike(invoice.partyName, `%${query.keyword}%`),
          )!,
        );
      }
      const where = and(...conditions);
      const [countRow] = await tx.select({ count: sql<number>`count(*)::int` }).from(invoice).where(where);
      const items = await tx
        .select()
        .from(invoice)
        .where(where)
        .orderBy(desc(invoice.invoiceDate), desc(invoice.createdAt))
        .limit(query.size)
        .offset((query.page - 1) * query.size);
      return { items, total: countRow?.count ?? 0, page: query.page, size: query.size };
    });
  }

  async createInvoice(tenantId: string, actorId: string, legalEntityId: string | null, input: InvoiceCreateInput, meta: FinanceRequestMeta) {
    const row = await withTenant(this.database, tenantId, (tx) =>
      this.createInvoiceInTx(tx, tenantId, actorId, legalEntityId, input, meta),
    );
    void emitAutomationEvent({
      tenantId,
      triggerType: 'INVOICE_ISSUED',
      entityType: 'invoice',
      entityId: row.id,
      entityNo: row.invoiceNo,
      amount: row.totalAmount,
      ownerId: row.createdBy,
      link: '/finance',
      detail: `来源订单 ${row.sourceOrderNo}`,
    });
    return row;
  }

  /** 供自动化「自动开票」动作在既有事务内复用（不重复触发 INVOICE_ISSUED 事件）。 */
  async createInvoiceInTx(
    tx: Database,
    tenantId: string,
    actorId: string,
    legalEntityId: string | null,
    input: InvoiceCreateInput,
    meta: FinanceRequestMeta,
  ) {
      const isSales = input.invoiceType === 'SALES';
      const orderTable = isSales ? salesOrder : purchaseOrder;
      const [order] = await tx
        .select()
        .from(orderTable)
        .where(
          and(
            eq(orderTable.tenantId, tenantId),
            eq(orderTable.id, input.sourceOrderId),
            legalEntityId ? eq(orderTable.legalEntityId, legalEntityId) : isNull(orderTable.legalEntityId),
          ),
        )
        .for('update');
      if (!order) throw new NotFoundException({ code: ERROR_CODES.SYSTEM_NOT_FOUND, message: t('err.the-source-order-does-not-exist') });
      if (!['APPROVED', 'COMPLETED'].includes(order.status)) {
        throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message: t('err.only-an-approved-or-completed-order-can-be-inv') });
      }
      const [existing] = await tx
        .select({ id: invoice.id })
        .from(invoice)
        .where(
          and(
            eq(invoice.tenantId, tenantId),
            eq(invoice.invoiceType, input.invoiceType),
            eq(invoice.sourceOrderId, input.sourceOrderId),
            eq(invoice.status, 'ISSUED'),
          ),
        )
        .limit(1);
      if (existing) throw new ConflictException({ code: ERROR_CODES.CONFLICT_DUPLICATE, message: t('err.this-order-already-has-an-invoice-that-is-not-') });

      let partyName: string | null = null;
      if (isSales) {
        const [c] = await tx
          .select({ name: customer.customerName })
          .from(customer)
          .where(and(eq(customer.tenantId, tenantId), eq(customer.id, (order as typeof salesOrder.$inferSelect).customerId)));
        partyName = c?.name ?? null;
      } else {
        const [s2] = await tx
          .select({ name: supplier.supplierName })
          .from(supplier)
          .where(and(eq(supplier.tenantId, tenantId), eq(supplier.id, (order as typeof purchaseOrder.$inferSelect).supplierId)));
        partyName = s2?.name ?? null;
      }
      const amount = new Dec(order.totalAmount);
      const taxAmount = new Dec(order.taxAmount);
      const totalAmount = amount.plus(taxAmount);
      const invoiceNo = await nextDocumentNo(tx, tenantId, 'INVOICE', 'INV');
      const [row] = await tx
        .insert(invoice)
        .values({
          tenantId,
          legalEntityId,
          invoiceNo,
          invoiceType: input.invoiceType,
          sourceOrderId: input.sourceOrderId,
          sourceOrderNo: order.documentNo,
          partyName,
          amount: amount.toFixed(6),
          taxAmount: taxAmount.toFixed(6),
          totalAmount: totalAmount.toFixed(6),
          invoiceDate: input.invoiceDate,
          status: 'ISSUED',
          remark: input.remark || null,
          createdBy: actorId,
        })
        .returning();
      await this.audit.record(tx, {
        tenantId,
        userId: actorId,
        action: 'finance.invoice.create',
        resourceType: 'invoice',
        resourceId: row.id,
        payload: { invoiceNo, invoiceType: input.invoiceType, sourceOrderNo: order.documentNo, totalAmount: totalAmount.toFixed(6) },
        ...meta,
      });
      return row;
  }

  async voidInvoice(tenantId: string, actorId: string, legalEntityId: string | null, id: string, meta: FinanceRequestMeta) {
    return withTenant(this.database, tenantId, async (tx) => {
      const [row] = await tx
        .select()
        .from(invoice)
        .where(and(eq(invoice.tenantId, tenantId), eq(invoice.id, id), this.legalScope(invoice, tenantId, legalEntityId)!))
        .for('update');
      if (!row) throw new NotFoundException({ code: ERROR_CODES.SYSTEM_NOT_FOUND, message: t('err.the-invoice-does-not-exist') });
      if (row.status !== 'ISSUED') {
        throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message: t('err.only-an-issued-invoice-can-be-voided') });
      }
      const [updated] = await tx
        .update(invoice)
        .set({ status: 'VOID', updatedAt: new Date() })
        .where(eq(invoice.id, id))
        .returning();
      await this.audit.record(tx, {
        tenantId,
        userId: actorId,
        action: 'finance.invoice.void',
        resourceType: 'invoice',
        resourceId: id,
        payload: { invoiceNo: row.invoiceNo },
        ...meta,
      });
      return updated;
    });
  }

  private legalScope<T extends { tenantId: any; legalEntityId: any }>(table: T, tenantId: string, legalEntityId: string | null) {
    return legalEntityId
      ? and(eq(table.tenantId, tenantId), eq(table.legalEntityId, legalEntityId))
      : and(eq(table.tenantId, tenantId), isNull(table.legalEntityId));
  }

  async getSummary(tenantId: string, legalEntityId: string | null) {
    return withTenant(this.database, tenantId, async (tx) => {
      const sales = await tx
        .select({ totalAmount: salesOrder.totalAmount, currency: salesOrder.currency })
        .from(salesOrder)
        .where(
          and(
            this.legalScope(salesOrder, tenantId, legalEntityId)!,
            inArray(salesOrder.status, ['APPROVED', 'COMPLETED']),
          ),
        );
      const purchases = await tx
        .select({ totalAmount: purchaseOrder.totalAmount, currency: purchaseOrder.currency })
        .from(purchaseOrder)
        .where(
          and(
            this.legalScope(purchaseOrder, tenantId, legalEntityId)!,
            inArray(purchaseOrder.status, ['APPROVED', 'COMPLETED']),
          ),
        );
      const payments = await tx
        .select({ direction: financePayment.direction, amount: financePayment.amount })
        .from(financePayment)
        .where(and(this.legalScope(financePayment, tenantId, legalEntityId)!, eq(financePayment.status, 'APPROVED')));

      const sum = (rows: { amount: string }[]) => rows.reduce((acc, r) => acc.plus(r.amount), ZERO);
      const receivableTotal = sum(sales.map((s) => ({ amount: s.totalAmount })));
      const payableTotal = sum(purchases.map((p) => ({ amount: p.totalAmount })));
      const receivedTotal = sum(payments.filter((p) => p.direction === 'RECEIPT'));
      const paidTotal = sum(payments.filter((p) => p.direction === 'PAYMENT'));
      const collectionRate = receivableTotal.gt(0)
        ? receivedTotal.div(receivableTotal).mul(100).toDecimalPlaces(1, Decimal.ROUND_HALF_UP).toFixed(1)
        : '0.0';

      return {
        receivableTotal: receivableTotal.toFixed(6),
        receivedTotal: receivedTotal.toFixed(6),
        receivableOutstanding: receivableTotal.minus(receivedTotal).toFixed(6),
        payableTotal: payableTotal.toFixed(6),
        paidTotal: paidTotal.toFixed(6),
        payableOutstanding: payableTotal.minus(paidTotal).toFixed(6),
        collectionRate,
        mixedCurrency: mixedCurrency(sales) || mixedCurrency(purchases),
      };
    });
  }

  async listReceivables(tenantId: string, legalEntityId: string | null, query: FinanceLedgerQuery) {
    return this.listLedger(tenantId, legalEntityId, query, 'sales');
  }

  async listPayables(tenantId: string, legalEntityId: string | null, query: FinanceLedgerQuery) {
    return this.listLedger(tenantId, legalEntityId, query, 'purchase');
  }

  private async listLedger(tenantId: string, legalEntityId: string | null, query: FinanceLedgerQuery, kind: 'sales' | 'purchase') {
    const table = kind === 'sales' ? salesOrder : purchaseOrder;
    const party = kind === 'sales' ? customer : supplier;
    const partyJoin = kind === 'sales'
      ? and(eq(salesOrder.customerId, customer.id), eq(salesOrder.tenantId, customer.tenantId))
      : and(eq(purchaseOrder.supplierId, supplier.id), eq(purchaseOrder.tenantId, supplier.tenantId));
    const partyName = kind === 'sales' ? customer.customerName : supplier.supplierName;
    const paymentType = kind === 'sales' ? 'SALES_ORDER' : 'PURCHASE_ORDER';
    const paidSubquery = sql<string>`coalesce((select sum(p.amount) from finance_payment p
      where p.tenant_id = ${table.tenantId} and p.source_type = ${paymentType} and p.source_id = ${table.id} and p.status = 'APPROVED'), 0)::text`;
    const settledSubquery = sql<string>`coalesce((select sum(sl.amount) from finance_settlement_line sl
      join finance_settlement s on s.id = sl.settlement_id
      where sl.tenant_id = ${table.tenantId} and sl.source_type = ${paymentType} and sl.source_id = ${table.id}
        and s.status = 'POSTED'), 0)::text`;

    return withTenant(this.database, tenantId, async (tx) => {
      const conditions = [
        this.legalScope(table, tenantId, legalEntityId)!,
        inArray(table.status, ['APPROVED', 'COMPLETED']),
      ];
      if (query.keyword) {
        conditions.push(or(ilike(table.documentNo, `%${query.keyword}%`), ilike(partyName, `%${query.keyword}%`))!);
      }
      const where = and(...conditions);
      const [countRow] = await tx
        .select({ count: sql<number>`count(*)::int` })
        .from(table)
        .leftJoin(party, partyJoin)
        .where(where);
      const rows = await tx
        .select({
          id: table.id,
          documentNo: table.documentNo,
          partyName,
          businessDate: table.businessDate,
          currency: table.currency,
          status: table.status,
          totalAmount: table.totalAmount,
          paidAmount: paidSubquery,
          settledAmount: settledSubquery,
        })
        .from(table)
        .leftJoin(party, partyJoin)
        .where(where)
        .orderBy(desc(table.businessDate), desc(table.createdAt))
        .limit(query.size)
        .offset((query.page - 1) * query.size);

      const items = rows.map((r) => {
        const total = new Dec(r.totalAmount);
        const paid = new Dec(r.paidAmount);
        const settled = new Dec(r.settledAmount);
        const outstanding = total.minus(paid).minus(settled);
        return {
          ...r,
          outstandingAmount: outstanding.toFixed(6),
          paymentStatus: outstanding.lte(0) ? 'PAID' : paid.gt(0) || settled.gt(0) ? 'PARTIAL' : 'UNPAID',
        };
      });
      return { items, total: countRow?.count ?? 0, page: query.page, size: query.size };
    });
  }

  async listPayments(tenantId: string, legalEntityId: string | null, query: FinancePaymentQuery) {
    return withTenant(this.database, tenantId, async (tx) => {
      const conditions = [this.legalScope(financePayment, tenantId, legalEntityId)!];
      if (query.direction && query.direction !== 'ALL') conditions.push(eq(financePayment.direction, query.direction));
      const where = and(...conditions);
      const [countRow] = await tx.select({ count: sql<number>`count(*)::int` }).from(financePayment).where(where);
      const items = await tx
        .select()
        .from(financePayment)
        .where(where)
        .orderBy(desc(financePayment.paymentDate), desc(financePayment.createdAt))
        .limit(query.size)
        .offset((query.page - 1) * query.size);
      return { items, total: countRow?.count ?? 0, page: query.page, size: query.size };
    });
  }

  async createPayment(
    tenantId: string,
    actorId: string,
    legalEntityId: string | null,
    input: FinancePaymentCreateInput,
    meta: FinanceRequestMeta,
  ) {
    const matches = (input.direction === 'RECEIPT' && input.sourceType === 'SALES_ORDER') ||
      (input.direction === 'PAYMENT' && input.sourceType === 'PURCHASE_ORDER');
    if (!matches) {
      throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message: t('err.the-payment-direction-does-not-match-the-sourc') });
    }
    const amount = new Dec(input.amount);
    if (amount.lte(0) || amount.decimalPlaces() > 6) {
      throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message: t('err.the-amount-must-be-greater-than-0-with-up-to-6') });
    }
    const requiresApproval = input.direction === 'PAYMENT';
    const result = await withTenant(this.database, tenantId, async (tx) => {
      await assertOpenPeriod(tx, tenantId, input.paymentDate, legalEntityId);
      const isSales = input.sourceType === 'SALES_ORDER';
      const orderTable = isSales ? salesOrder : purchaseOrder;
      const [order] = await tx
        .select()
        .from(orderTable)
        .where(
          and(
            eq(orderTable.tenantId, tenantId),
            eq(orderTable.id, input.sourceId),
            legalEntityId ? eq(orderTable.legalEntityId, legalEntityId) : isNull(orderTable.legalEntityId),
          ),
        )
        .for('update');
      if (!order) throw new NotFoundException({ code: ERROR_CODES.SYSTEM_NOT_FOUND, message: t('err.the-source-document-does-not-exist') });
      if (!['APPROVED', 'COMPLETED'].includes(order.status)) {
        throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message: t('err.only-an-approved-or-completed-document-can-reg') });
      }

      const [paidRow] = await tx
        .select({ total: sql<string>`coalesce(sum(${financePayment.amount}), 0)::text` })
        .from(financePayment)
        .where(
          and(
            eq(financePayment.tenantId, tenantId),
            eq(financePayment.sourceType, input.sourceType),
            eq(financePayment.sourceId, input.sourceId),
            eq(financePayment.status, 'APPROVED'),
          ),
        );
      const paid = new Dec(paidRow?.total ?? '0');
      const outstanding = new Dec(order.totalAmount).minus(paid);
      let pending = new Dec(0);
      if (requiresApproval) {
        const [pendingRow] = await tx
          .select({ total: sql<string>`coalesce(sum(${financePayment.amount}), 0)::text` })
          .from(financePayment)
          .where(and(
            eq(financePayment.tenantId, tenantId),
            eq(financePayment.sourceType, input.sourceType),
            eq(financePayment.sourceId, input.sourceId),
            eq(financePayment.status, 'PENDING_APPROVAL'),
          ));
        pending = new Dec(pendingRow?.total ?? '0');
      }
      if (outstanding.minus(pending).lt(amount)) {
        throw new BadRequestException({
          code: ERROR_CODES.VALIDATION_FAILED,
          message: pending.gt(0) ? '金额超过未结余额（含待审批付款）' : '金额超过未结余额',
        });
      }

      let counterpartyName: string | null = null;
      if (isSales) {
        const [c] = await tx.select({ name: customer.customerName }).from(customer)
          .where(and(eq(customer.tenantId, tenantId), eq(customer.id, (order as typeof salesOrder.$inferSelect).customerId)));
        counterpartyName = c?.name ?? null;
      } else {
        const [s] = await tx.select({ name: supplier.supplierName }).from(supplier)
          .where(and(eq(supplier.tenantId, tenantId), eq(supplier.id, (order as typeof purchaseOrder.$inferSelect).supplierId)));
        counterpartyName = s?.name ?? null;
      }

      const scope = input.direction === 'RECEIPT' ? 'FINANCE_RECEIPT' : 'FINANCE_PAYMENT';
      let accountId: string | null = null;
      if (input.accountId) {
        const [account] = await tx
          .select({ id: bankAccount.id, status: bankAccount.status })
          .from(bankAccount)
          .where(and(eq(bankAccount.tenantId, tenantId), eq(bankAccount.id, input.accountId)))
          .limit(1);
        if (!account || account.status !== 'ACTIVE') {
          throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message: t('err.the-fund-account-does-not-exist-or-is-disabled') });
        }
        accountId = account.id;
      }
      const paymentNo = await nextDocumentNo(tx, tenantId, scope, input.direction === 'RECEIPT' ? 'RC' : 'PM');
      const [row] = await tx
        .insert(financePayment)
        .values({
          tenantId,
          legalEntityId,
          paymentNo,
          direction: input.direction,
          sourceType: input.sourceType,
          sourceId: input.sourceId,
          sourceNo: order.documentNo,
          counterpartyName,
          amount: amount.toFixed(6),
          paymentDate: input.paymentDate,
          method: input.method ?? 'TRANSFER',
          accountId,
          remark: input.remark || null,
          status: requiresApproval ? 'PENDING_APPROVAL' : 'APPROVED',
          createdBy: actorId,
        })
        .returning();

      await this.audit.record(tx, {
        tenantId,
        userId: actorId,
        action: 'finance.payment.create',
        resourceType: 'finance_payment',
        resourceId: row.id,
        payload: { paymentNo, direction: input.direction, sourceNo: order.documentNo, amount: amount.toFixed(6), status: row.status, ...(accountId ? { accountId } : {}) },
        ...meta,
      });

      if (!requiresApproval) {
        await this.postPaymentJournal(tx, tenantId, legalEntityId, row, actorId);
      }

      return {
        ...row,
        outstandingAfter: requiresApproval
          ? outstanding.minus(pending).minus(amount).toFixed(6)
          : outstanding.minus(amount).toFixed(6),
      };
    });
    if (result.status === 'APPROVED') {
      void emitAutomationEvent({
        tenantId,
        triggerType: 'PAYMENT_REGISTERED',
        entityType: 'finance_payment',
        entityId: result.id,
        entityNo: result.paymentNo,
        amount: result.amount,
        ownerId: result.createdBy,
        link: '/finance',
        detail: `${input.direction === 'RECEIPT' ? '收款' : '付款'}（来源 ${result.sourceNo}）`,
      });
    }
    return result;
  }

  async approvePayment(tenantId: string, actorId: string, id: string, input: FinancePaymentReviewInput, meta: FinanceRequestMeta) {
    const result = await withTenant(this.database, tenantId, async (tx) => {
      const [payment] = await tx.select().from(financePayment)
        .where(and(eq(financePayment.tenantId, tenantId), eq(financePayment.id, id))).for('update');
      if (!payment) throw new NotFoundException({ code: ERROR_CODES.SYSTEM_NOT_FOUND, message: t('err.the-payment-record-does-not-exist') });
      if (payment.direction !== 'PAYMENT') {
        throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message: t('err.only-payment-registration-requires-approval') });
      }
      if (payment.status !== 'PENDING_APPROVAL') {
        throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message: t('err.only-a-payment-pending-approval-can-be-approve') });
      }
      if (payment.createdBy === actorId) {
        throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message: t('err.the-payment-applicant-cannot-approve-their-own') });
      }
      if (payment.sourceType !== 'PURCHASE_ORDER') {
        throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message: t('err.the-payment-source-document-type-is-invalid') });
      }
      const [order] = await tx.select().from(purchaseOrder)
        .where(and(eq(purchaseOrder.tenantId, tenantId), eq(purchaseOrder.id, payment.sourceId))).for('update');
      if (!order) throw new NotFoundException({ code: ERROR_CODES.SYSTEM_NOT_FOUND, message: t('err.the-source-document-does-not-exist') });
      if (!['APPROVED', 'COMPLETED'].includes(order.status)) {
        throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message: t('err.the-source-document-status-does-not-allow-paym') });
      }
      const [paidRow] = await tx
        .select({ total: sql<string>`coalesce(sum(${financePayment.amount}), 0)::text` })
        .from(financePayment)
        .where(and(
          eq(financePayment.tenantId, tenantId),
          eq(financePayment.sourceType, payment.sourceType),
          eq(financePayment.sourceId, payment.sourceId),
          eq(financePayment.status, 'APPROVED'),
        ));
      const paid = new Dec(paidRow?.total ?? '0');
      const amount = new Dec(payment.amount);
      const outstanding = new Dec(order.totalAmount).minus(paid);
      if (amount.gt(outstanding)) {
        throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message: t('err.the-amount-exceeds-the-outstanding-balance') });
      }
      await this.postPaymentJournal(tx, tenantId, payment.legalEntityId, payment, actorId);
      const [updated] = await tx.update(financePayment).set({
        status: 'APPROVED',
        reviewedBy: actorId,
        reviewedAt: new Date(),
        reviewNote: input.reason || null,
        version: sql`${financePayment.version} + 1`,
      }).where(and(eq(financePayment.tenantId, tenantId), eq(financePayment.id, id))).returning();
      await this.audit.record(tx, {
        tenantId,
        userId: actorId,
        action: 'finance.payment.approve',
        resourceType: 'finance_payment',
        resourceId: id,
        payload: { paymentNo: payment.paymentNo, sourceNo: payment.sourceNo, amount: payment.amount, reason: input.reason || null },
        ...meta,
      });
      return { ...updated, outstandingAfter: outstanding.minus(amount).toFixed(6) };
    });
    void emitAutomationEvent({
      tenantId,
      triggerType: 'PAYMENT_REGISTERED',
      entityType: 'finance_payment',
      entityId: result.id,
      entityNo: result.paymentNo,
      amount: result.amount,
      ownerId: result.createdBy,
      link: '/finance',
      detail: `付款（来源 ${result.sourceNo}）`,
    });
    return result;
  }

  async rejectPayment(tenantId: string, actorId: string, id: string, input: FinancePaymentReviewInput, meta: FinanceRequestMeta) {
    return withTenant(this.database, tenantId, async (tx) => {
      const [payment] = await tx.select().from(financePayment)
        .where(and(eq(financePayment.tenantId, tenantId), eq(financePayment.id, id))).for('update');
      if (!payment) throw new NotFoundException({ code: ERROR_CODES.SYSTEM_NOT_FOUND, message: t('err.the-payment-record-does-not-exist') });
      if (payment.direction !== 'PAYMENT') {
        throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message: t('err.only-payment-registration-requires-approval') });
      }
      if (payment.status !== 'PENDING_APPROVAL') {
        throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message: t('err.only-a-payment-pending-approval-can-be-rejecte') });
      }
      if (payment.createdBy === actorId) {
        throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message: t('err.the-payment-applicant-cannot-approve-their-own') });
      }
      const reason = input.reason?.trim();
      if (!reason) throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message: t('err.enter-the-rejection-reason') });
      const [updated] = await tx.update(financePayment).set({
        status: 'REJECTED',
        reviewedBy: actorId,
        reviewedAt: new Date(),
        reviewNote: reason,
        version: sql`${financePayment.version} + 1`,
      }).where(and(eq(financePayment.tenantId, tenantId), eq(financePayment.id, id))).returning();
      await this.audit.record(tx, {
        tenantId,
        userId: actorId,
        action: 'finance.payment.reject',
        resourceType: 'finance_payment',
        resourceId: id,
        payload: { paymentNo: payment.paymentNo, reason },
        ...meta,
      });
      return updated;
    });
  }

  private async postPaymentJournal(
    tx: Database,
    tenantId: string,
    legalEntityId: string | null,
    payment: { id: string; direction: string; amount: string; paymentNo: string; paymentDate: string; sourceNo: string },
    actorId: string,
  ) {
    const amount = new Dec(payment.amount);
    await postAutoJournal(tx, tenantId, legalEntityId, {
      voucherDate: payment.paymentDate,
      description: `${payment.direction === 'RECEIPT' ? '收款' : '付款'} ${payment.paymentNo}（${payment.sourceNo}）`,
      sourceType: 'FINANCE_PAYMENT',
      sourceId: payment.id,
      sourceNo: payment.paymentNo,
      createdBy: actorId,
      lines:
        payment.direction === 'RECEIPT'
          ? [
              { accountCode: '1002', summary: '收到货款', debit: amount.toFixed(6) },
              { accountCode: '1122', summary: '冲减应收账款', credit: amount.toFixed(6) },
            ]
          : [
              { accountCode: '2202', summary: '支付货款', debit: amount.toFixed(6) },
              { accountCode: '1002', summary: '银行付款', credit: amount.toFixed(6) },
            ],
    });
  }
}

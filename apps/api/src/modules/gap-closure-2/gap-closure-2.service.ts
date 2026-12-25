import { BadRequestException, ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { and, asc, desc, eq, inArray, sql } from 'drizzle-orm';
import { Decimal } from 'decimal.js';
import { createHash, randomBytes } from 'node:crypto';
import { ERROR_CODES } from '@nexus/shared';
import { nextDocumentNo } from '../../common/document-number';
import { legalEntityCond } from '../../common/books';
import { isUniqueViolation } from '../../common/zod';
import { decryptSecrets } from '../../common/secret-box';
import type { Database } from '../../db/client';
import {
  apiToken,
  assetCount,
  assetRepair,
  assetTransfer,
  budget,
  discountPolicy,
  ecommerceReconciliation,
  exchangeRate,
  financeAdvance,
  financePayment,
  financeSettlement,
  financeSettlementLine,
  fundPlan,
  inventorySerial,
  invoice,
  journalEntry,
  journalLine,
  ledgerAccount,
  leaveRequest,
  material,
  paymentBatch,
  paymentBatchItem,
  portalAsn,
  priceList,
  priceListItem,
  productionOrder,
  productionReport,
  projectMilestone,
  projectTimesheet,
  purchaseInquiry,
  purchaseInquiryLine,
  purchaseOrder,
  purchaseOrderRevision,
  purchaseQuote,
  retailPromotion,
  role,
  routing,
  routingOperation,
  salesOrder,
  salesOrderLine,
  shiftSchedule,
  ssoConfig,
  supplierEvaluation,
  taxCode,
  taxFiling,
  tenant,
  warehouse,
  warehouseLocation,
  workCenter,
  workCenterCalendar,
} from '../../db/schema';
import { withTenant } from '../../db/tenant-tx';
import { AuditService } from '../platform/audit.service';
import { DATABASE } from '../platform/database.token';

const Dec = Decimal.clone({ precision: 40, rounding: Decimal.ROUND_HALF_UP });
const ZERO = new Dec(0);

export interface RequestMeta {
  requestId?: string | null;
  clientIp?: string | null;
}

function money(value: string | number | Decimal): string {
  return new Dec(value).toFixed(6);
}

function parseAmount(value: string, label = '金额'): Decimal {
  const d = new Dec(value);
  if (!d.isFinite() || d.lte(0)) {
    throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message: `${label}必须大于 0` });
  }
  return d;
}

@Injectable()
export class GapClosure2Service {
  constructor(
    @Inject(DATABASE) private readonly database: Database,
    private readonly audit: AuditService,
  ) {}

  // ── P0-1 多币种核算 ─────────────────────────────────────────────────────

  async currencySummary(tenantId: string, period?: string, legalEntityId?: string | null) {
    return withTenant(this.database, tenantId, async (tx) => {
      const rows = await tx
        .select({
          currency: journalLine.currency,
          debit: sql<string>`coalesce(sum(${journalLine.debit}), 0)::text`,
          credit: sql<string>`coalesce(sum(${journalLine.credit}), 0)::text`,
          originalDebit: sql<string>`coalesce(sum(coalesce(${journalLine.originalDebit}, ${journalLine.debit})), 0)::text`,
          originalCredit: sql<string>`coalesce(sum(coalesce(${journalLine.originalCredit}, ${journalLine.credit})), 0)::text`,
        })
        .from(journalLine)
        .innerJoin(journalEntry, and(eq(journalEntry.id, journalLine.entryId), eq(journalEntry.tenantId, tenantId)))
        .where(and(
          eq(journalLine.tenantId, tenantId),
          eq(journalEntry.status, 'POSTED'),
          legalEntityCond(journalEntry.legalEntityId, legalEntityId),
          period ? sql`to_char(${journalEntry.voucherDate}, 'YYYY-MM') = ${period}` : undefined,
        ))
        .groupBy(journalLine.currency)
        .orderBy(journalLine.currency);
      let totalDebit = ZERO;
      let totalCredit = ZERO;
      const items = rows.map((r) => {
        totalDebit = totalDebit.plus(r.debit);
        totalCredit = totalCredit.plus(r.credit);
        return {
          currency: r.currency,
          baseDebit: new Dec(r.debit).toFixed(6),
          baseCredit: new Dec(r.credit).toFixed(6),
          originalDebit: new Dec(r.originalDebit).toFixed(6),
          originalCredit: new Dec(r.originalCredit).toFixed(6),
        };
      });
      return { period: period ?? null, items, totalBaseDebit: totalDebit.toFixed(6), totalBaseCredit: totalCredit.toFixed(6) };
    });
  }

  async auxiliaryBalance(tenantId: string, dimension: string, period?: string, legalEntityId?: string | null) {
    const columns: Record<string, any> = {
      department: journalLine.departmentId,
      project: journalLine.projectId,
      customer: journalLine.customerId,
      supplier: journalLine.supplierId,
    };
    const column = columns[dimension];
    if (!column) {
      throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message: '辅助核算维度仅支持 department/project/customer/supplier' });
    }
    return withTenant(this.database, tenantId, async (tx) => {
      const rows = await tx
        .select({
          dimensionId: column,
          debit: sql<string>`coalesce(sum(${journalLine.debit}), 0)::text`,
          credit: sql<string>`coalesce(sum(${journalLine.credit}), 0)::text`,
        })
        .from(journalLine)
        .innerJoin(journalEntry, and(eq(journalEntry.id, journalLine.entryId), eq(journalEntry.tenantId, tenantId)))
        .where(and(
          eq(journalLine.tenantId, tenantId),
          eq(journalEntry.status, 'POSTED'),
          legalEntityCond(journalEntry.legalEntityId, legalEntityId),
          period ? sql`to_char(${journalEntry.voucherDate}, 'YYYY-MM') = ${period}` : undefined,
          sql`${column} is not null`,
        ))
        .groupBy(column);
      return {
        dimension,
        period: period ?? null,
        items: rows.map((r) => ({
          dimensionId: r.dimensionId,
          debit: new Dec(r.debit).toFixed(6),
          credit: new Dec(r.credit).toFixed(6),
          balance: new Dec(r.debit).minus(r.credit).toFixed(6),
        })),
      };
    });
  }

  async getFinanceSettings(tenantId: string) {
    const [row] = await this.database.select({ voucherReviewMode: tenant.voucherReviewMode }).from(tenant).where(eq(tenant.id, tenantId)).limit(1);
    return { voucherReviewMode: row?.voucherReviewMode ?? 'IMMEDIATE' };
  }

  async updateFinanceSettings(tenantId: string, actorId: string, mode: string, meta: RequestMeta) {
    if (mode !== 'IMMEDIATE' && mode !== 'REVIEW') {
      throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message: '凭证审核模式仅支持 IMMEDIATE 或 REVIEW' });
    }
    return withTenant(this.database, tenantId, async (tx) => {
      await tx.update(tenant).set({ voucherReviewMode: mode, updatedAt: new Date() }).where(eq(tenant.id, tenantId));
      await this.audit.record(tx, {
        tenantId, userId: actorId, action: 'finance.settings.update', resourceType: 'tenant', resourceId: tenantId,
        payload: { voucherReviewMode: mode }, ...meta,
      });
      return { voucherReviewMode: mode };
    });
  }

  // ── P0-2 应收应付核销 / 预收预付 ─────────────────────────────────────────

  private async getSettlementInTx(tx: Database, tenantId: string, id: string) {
    const [head] = await tx.select().from(financeSettlement).where(and(eq(financeSettlement.tenantId, tenantId), eq(financeSettlement.id, id))).limit(1);
    if (!head) throw new NotFoundException({ code: ERROR_CODES.SYSTEM_NOT_FOUND, message: '核销单不存在' });
    const lines = await tx.select().from(financeSettlementLine)
      .where(and(eq(financeSettlementLine.tenantId, tenantId), eq(financeSettlementLine.settlementId, id)))
      .orderBy(asc(financeSettlementLine.lineNo));
    return { ...head, lines };
  }

  async listSettlements(tenantId: string, legalEntityId: string | null, page: number, size: number, direction?: string) {
    return withTenant(this.database, tenantId, async (tx) => {
      const conds = [eq(financeSettlement.tenantId, tenantId), legalEntityCond(financeSettlement.legalEntityId, legalEntityId)];
      if (direction) conds.push(eq(financeSettlement.direction, direction));
      const where = and(...conds);
      const [countRow] = await tx.select({ count: sql<number>`count(*)::int` }).from(financeSettlement).where(where);
      const items = await tx.select().from(financeSettlement).where(where)
        .orderBy(desc(financeSettlement.settlementDate), desc(financeSettlement.createdAt))
        .limit(size).offset((page - 1) * size);
      const ids = items.map((i) => i.id);
      const lines = ids.length
        ? await tx.select().from(financeSettlementLine).where(and(eq(financeSettlementLine.tenantId, tenantId), inArray(financeSettlementLine.settlementId, ids)))
        : [];
      return { items: items.map((i) => ({ ...i, lines: lines.filter((l) => l.settlementId === i.id) })), total: countRow?.count ?? 0, page, size };
    });
  }

  async createSettlement(
    tenantId: string,
    actorId: string,
    legalEntityId: string | null,
    input: {
      direction: 'RECEIVABLE' | 'PAYABLE';
      settlementDate: string;
      counterpartyName?: string | null;
      remark?: string | null;
      lines: { sourceType: string; sourceId: string; sourceNo?: string | null; amount: string; remark?: string | null }[];
    },
    meta: RequestMeta,
  ) {
    if (!input.lines.length) throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message: '核销明细不能为空' });
    return withTenant(this.database, tenantId, async (tx) => {
      let total = ZERO;
      for (const line of input.lines) {
        const amount = parseAmount(line.amount, '核销金额');
        total = total.plus(amount);
        if (line.sourceType === 'ADVANCE') {
          const [adv] = await tx.select().from(financeAdvance)
            .where(and(eq(financeAdvance.tenantId, tenantId), eq(financeAdvance.id, line.sourceId))).for('update');
          if (!adv) throw new NotFoundException({ code: ERROR_CODES.SYSTEM_NOT_FOUND, message: '预收预付记录不存在' });
          const ok = (input.direction === 'RECEIVABLE' && adv.direction === 'RECEIVE') || (input.direction === 'PAYABLE' && adv.direction === 'PAY');
          if (!ok) throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message: '预收预付方向与核销方向不一致' });
          if (new Dec(adv.remainingAmount).lt(amount)) throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message: '核销金额超过预收预付余额' });
          await tx.update(financeAdvance).set({ remainingAmount: new Dec(adv.remainingAmount).minus(amount).toFixed(6), updatedAt: new Date() })
            .where(eq(financeAdvance.id, adv.id));
          continue;
        }
        const isSales = line.sourceType === 'SALES_ORDER';
        if (isSales !== (input.direction === 'RECEIVABLE')) {
          throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message: '核销方向与来源单据类型不一致' });
        }
        const table = isSales ? salesOrder : purchaseOrder;
        const [order] = await tx.select().from(table).where(and(eq(table.tenantId, tenantId), eq(table.id, line.sourceId))).limit(1);
        if (!order) throw new NotFoundException({ code: ERROR_CODES.SYSTEM_NOT_FOUND, message: '来源单据不存在' });
        if (!['APPROVED', 'COMPLETED'].includes(order.status)) {
          throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message: '仅已批准或已完成的单据可以核销' });
        }
        const [settledRow] = await tx.select({ total: sql<string>`coalesce(sum(${financeSettlementLine.amount}), 0)::text` })
          .from(financeSettlementLine)
          .innerJoin(financeSettlement, and(eq(financeSettlement.id, financeSettlementLine.settlementId), eq(financeSettlement.tenantId, tenantId), eq(financeSettlement.status, 'POSTED')))
          .where(and(eq(financeSettlementLine.tenantId, tenantId), eq(financeSettlementLine.sourceType, line.sourceType), eq(financeSettlementLine.sourceId, line.sourceId)));
        const [paidRow] = await tx.select({ total: sql<string>`coalesce(sum(${financePayment.amount}), 0)::text` })
          .from(financePayment)
          .where(and(eq(financePayment.tenantId, tenantId), eq(financePayment.sourceType, line.sourceType), eq(financePayment.sourceId, line.sourceId), eq(financePayment.status, 'APPROVED')));
        const outstanding = new Dec(order.totalAmount).minus(settledRow?.total ?? '0').minus(paidRow?.total ?? '0');
        if (amount.gt(outstanding)) {
          throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message: `核销金额超过未结金额（可核销 ${outstanding.toFixed(6)}）` });
        }
      }
      const settlementNo = await nextDocumentNo(tx, tenantId, 'FINANCE_SETTLEMENT', 'ST');
      const [head] = await tx.insert(financeSettlement).values({
        tenantId, legalEntityId, settlementNo, direction: input.direction,
        counterpartyName: input.counterpartyName ?? null, settlementDate: input.settlementDate,
        totalAmount: total.toFixed(6), status: 'POSTED', remark: input.remark ?? null, createdBy: actorId,
      }).returning();
      await tx.insert(financeSettlementLine).values(input.lines.map((l, i) => ({
        tenantId, settlementId: head.id, lineNo: i + 1, sourceType: l.sourceType, sourceId: l.sourceId,
        sourceNo: l.sourceNo ?? null, amount: new Dec(l.amount).toFixed(6), remark: l.remark ?? null,
      })));
      await this.audit.record(tx, {
        tenantId, userId: actorId, action: 'finance.settlement.create', resourceType: 'finance_settlement', resourceId: head.id,
        payload: { settlementNo, direction: input.direction, totalAmount: total.toFixed(6) }, ...meta,
      });
      return this.getSettlementInTx(tx, tenantId, head.id);
    });
  }

  async reverseSettlement(tenantId: string, actorId: string, id: string, meta: RequestMeta) {
    return withTenant(this.database, tenantId, async (tx) => {
      const [head] = await tx.select().from(financeSettlement).where(and(eq(financeSettlement.tenantId, tenantId), eq(financeSettlement.id, id))).for('update');
      if (!head) throw new NotFoundException({ code: ERROR_CODES.SYSTEM_NOT_FOUND, message: '核销单不存在' });
      if (head.status !== 'POSTED') throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message: '仅已核销的核销单可以撤销' });
      const lines = await tx.select().from(financeSettlementLine).where(and(eq(financeSettlementLine.tenantId, tenantId), eq(financeSettlementLine.settlementId, id)));
      for (const line of lines) {
        if (line.sourceType === 'ADVANCE') {
          const [adv] = await tx.select().from(financeAdvance).where(eq(financeAdvance.id, line.sourceId));
          if (adv) await tx.update(financeAdvance).set({ remainingAmount: new Dec(adv.remainingAmount).plus(line.amount).toFixed(6), updatedAt: new Date() }).where(eq(financeAdvance.id, adv.id));
        }
      }
      await tx.update(financeSettlement).set({ status: 'REVERSED' }).where(eq(financeSettlement.id, id));
      await this.audit.record(tx, { tenantId, userId: actorId, action: 'finance.settlement.reverse', resourceType: 'finance_settlement', resourceId: id, payload: { settlementNo: head.settlementNo }, ...meta });
      return this.getSettlementInTx(tx, tenantId, id);
    });
  }

  async listAdvances(tenantId: string, legalEntityId: string | null) {
    return withTenant(this.database, tenantId, async (tx) => tx.select().from(financeAdvance)
      .where(and(eq(financeAdvance.tenantId, tenantId), legalEntityCond(financeAdvance.legalEntityId, legalEntityId)))
      .orderBy(desc(financeAdvance.advanceDate)));
  }

  async createAdvance(tenantId: string, actorId: string, legalEntityId: string | null, input: { direction: 'RECEIVE' | 'PAY'; counterpartyName?: string | null; amount: string; advanceDate: string; remark?: string | null }, meta: RequestMeta) {
    const amount = parseAmount(input.amount, '预收预付金额');
    return withTenant(this.database, tenantId, async (tx) => {
      const advanceNo = await nextDocumentNo(tx, tenantId, 'FINANCE_ADVANCE', 'AD');
      const [row] = await tx.insert(financeAdvance).values({
        tenantId, legalEntityId, advanceNo, direction: input.direction, counterpartyName: input.counterpartyName ?? null,
        amount: amount.toFixed(6), remainingAmount: amount.toFixed(6), advanceDate: input.advanceDate,
        remark: input.remark ?? null, createdBy: actorId,
      }).returning();
      await this.audit.record(tx, { tenantId, userId: actorId, action: 'finance.advance.create', resourceType: 'finance_advance', resourceId: row.id, payload: { advanceNo, amount: amount.toFixed(6) }, ...meta });
      return row;
    });
  }

  async applyAdvance(tenantId: string, actorId: string, id: string, amountInput: string, settlementDate: string, meta: RequestMeta) {
    const amount = parseAmount(amountInput, '核销金额');
    return withTenant(this.database, tenantId, async (tx) => {
      const [adv] = await tx.select().from(financeAdvance).where(and(eq(financeAdvance.tenantId, tenantId), eq(financeAdvance.id, id))).for('update');
      if (!adv) throw new NotFoundException({ code: ERROR_CODES.SYSTEM_NOT_FOUND, message: '预收预付记录不存在' });
      if (new Dec(adv.remainingAmount).lt(amount)) throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message: '核销金额超过预收预付余额' });
      await tx.update(financeAdvance).set({ remainingAmount: new Dec(adv.remainingAmount).minus(amount).toFixed(6), updatedAt: new Date() }).where(eq(financeAdvance.id, id));
      const settlementNo = await nextDocumentNo(tx, tenantId, 'FINANCE_SETTLEMENT', 'ST');
      const direction = adv.direction === 'RECEIVE' ? 'RECEIVABLE' : 'PAYABLE';
      const [head] = await tx.insert(financeSettlement).values({
        tenantId, legalEntityId: adv.legalEntityId, settlementNo, direction, counterpartyName: adv.counterpartyName,
        settlementDate, totalAmount: amount.toFixed(6), status: 'POSTED', createdBy: actorId,
      }).returning();
      await tx.insert(financeSettlementLine).values({ tenantId, settlementId: head.id, lineNo: 1, sourceType: 'ADVANCE', sourceId: adv.id, sourceNo: adv.advanceNo, amount: amount.toFixed(6) });
      await this.audit.record(tx, { tenantId, userId: actorId, action: 'finance.advance.apply', resourceType: 'finance_advance', resourceId: id, payload: { amount: amount.toFixed(6), settlementNo }, ...meta });
      return this.getSettlementInTx(tx, tenantId, head.id);
    });
  }

  // ── P0-3 税务 ────────────────────────────────────────────────────────────

  async listTaxCodes(tenantId: string, legalEntityId: string | null) {
    return withTenant(this.database, tenantId, async (tx) => tx.select().from(taxCode)
      .where(and(eq(taxCode.tenantId, tenantId), legalEntityCond(taxCode.legalEntityId, legalEntityId)))
      .orderBy(taxCode.code, taxCode.effectiveFrom));
  }

  async createTaxCode(tenantId: string, actorId: string, legalEntityId: string | null, input: { code: string; name: string; rate: string; effectiveFrom: string; effectiveTo?: string | null; status?: string }, meta: RequestMeta) {
    try {
      return await withTenant(this.database, tenantId, async (tx) => {
        const [row] = await tx.insert(taxCode).values({
          tenantId, legalEntityId, code: input.code, name: input.name, rate: input.rate,
          effectiveFrom: input.effectiveFrom, effectiveTo: input.effectiveTo ?? null, status: input.status ?? 'ACTIVE',
        }).returning();
        await this.audit.record(tx, { tenantId, userId: actorId, action: 'tax.code.create', resourceType: 'tax_code', resourceId: row.id, payload: { code: row.code, rate: row.rate }, ...meta });
        return row;
      });
    } catch (err) {
      if (isUniqueViolation(err)) throw new ConflictException({ code: ERROR_CODES.CONFLICT_DUPLICATE, message: '该税码版本已存在' });
      throw err;
    }
  }

  async updateTaxCode(tenantId: string, actorId: string, id: string, input: { name?: string; rate?: string; effectiveTo?: string | null; status?: string }, meta: RequestMeta) {
    return withTenant(this.database, tenantId, async (tx) => {
      const [row] = await tx.update(taxCode).set({
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.rate !== undefined ? { rate: input.rate } : {}),
        ...(input.effectiveTo !== undefined ? { effectiveTo: input.effectiveTo } : {}),
        ...(input.status !== undefined ? { status: input.status } : {}),
        updatedAt: new Date(),
      }).where(and(eq(taxCode.tenantId, tenantId), eq(taxCode.id, id))).returning();
      if (!row) throw new NotFoundException({ code: ERROR_CODES.SYSTEM_NOT_FOUND, message: '税码不存在' });
      await this.audit.record(tx, { tenantId, userId: actorId, action: 'tax.code.update', resourceType: 'tax_code', resourceId: id, payload: { code: row.code }, ...meta });
      return row;
    });
  }

  calcTax(amountInput: string, rateInput: string, inclusive: boolean) {
    const amount = new Dec(amountInput);
    const rate = new Dec(rateInput);
    if (!amount.isFinite() || amount.lt(0) || !rate.isFinite() || rate.lt(0)) {
      throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message: '金额与税率必须为非负数' });
    }
    if (inclusive) {
      const net = amount.div(new Dec(1).plus(rate));
      const tax = amount.minus(net);
      return { inclusive: true, totalAmount: amount.toFixed(6), netAmount: net.toFixed(6), taxAmount: tax.toFixed(6) };
    }
    const tax = amount.mul(rate);
    return { inclusive: false, totalAmount: amount.plus(tax).toFixed(6), netAmount: amount.toFixed(6), taxAmount: tax.toFixed(6) };
  }

  async listTaxFilings(tenantId: string, legalEntityId: string | null, period?: string) {
    return withTenant(this.database, tenantId, async (tx) => tx.select().from(taxFiling)
      .where(and(eq(taxFiling.tenantId, tenantId), legalEntityCond(taxFiling.legalEntityId, legalEntityId), period ? eq(taxFiling.period, period) : undefined))
      .orderBy(desc(taxFiling.period)));
  }

  async generateTaxFiling(tenantId: string, actorId: string, legalEntityId: string | null, period: string, meta: RequestMeta) {
    return withTenant(this.database, tenantId, async (tx) => {
      const [existing] = await tx.select().from(taxFiling).where(and(
        eq(taxFiling.tenantId, tenantId), legalEntityCond(taxFiling.legalEntityId, legalEntityId), eq(taxFiling.period, period),
      )).limit(1);
      if (existing) return existing;
      const rows = await tx.select({
        invoiceType: invoice.invoiceType,
        taxAmount: sql<string>`coalesce(sum(${invoice.taxAmount}), 0)::text`,
      }).from(invoice).where(and(
        eq(invoice.tenantId, tenantId), legalEntityCond(invoice.legalEntityId, legalEntityId),
        eq(invoice.status, 'ISSUED'), sql`to_char(${invoice.invoiceDate}, 'YYYY-MM') = ${period}`,
      )).groupBy(invoice.invoiceType);
      const outputTax = new Dec(rows.find((r) => r.invoiceType === 'SALES')?.taxAmount ?? '0');
      const inputTax = new Dec(rows.find((r) => r.invoiceType === 'PURCHASE')?.taxAmount ?? '0');
      const payable = outputTax.gt(inputTax) ? outputTax.minus(inputTax) : ZERO;
      const credit = inputTax.gt(outputTax) ? inputTax.minus(outputTax) : ZERO;
      const filingNo = await nextDocumentNo(tx, tenantId, 'TAX_FILING', 'TF');
      const [row] = await tx.insert(taxFiling).values({
        tenantId, legalEntityId, period, filingNo, status: 'DRAFT', outputTax: outputTax.toFixed(6),
        inputTax: inputTax.toFixed(6), payableTax: payable.toFixed(6), creditCarry: credit.toFixed(6), createdBy: actorId,
      }).returning();
      await this.audit.record(tx, { tenantId, userId: actorId, action: 'tax.filing.generate', resourceType: 'tax_filing', resourceId: row.id, payload: { period, filingNo }, ...meta });
      return row;
    });
  }

  async fileTaxFiling(tenantId: string, actorId: string, id: string, meta: RequestMeta) {
    return withTenant(this.database, tenantId, async (tx) => {
      const [row] = await tx.select().from(taxFiling).where(and(eq(taxFiling.tenantId, tenantId), eq(taxFiling.id, id))).for('update');
      if (!row) throw new NotFoundException({ code: ERROR_CODES.SYSTEM_NOT_FOUND, message: '纳税申报表不存在' });
      if (row.status === 'FILED') return row;
      const [updated] = await tx.update(taxFiling).set({ status: 'FILED', filedAt: new Date(), filedBy: actorId, updatedAt: new Date() }).where(eq(taxFiling.id, id)).returning();
      await this.audit.record(tx, { tenantId, userId: actorId, action: 'tax.filing.file', resourceType: 'tax_filing', resourceId: id, payload: { period: row.period, filingNo: row.filingNo }, ...meta });
      return updated;
    });
  }

  // ── P0-4 资金计划 / 现金流预测 / 付款批次 ────────────────────────────────

  async listFundPlans(tenantId: string, legalEntityId: string | null, period?: string) {
    return withTenant(this.database, tenantId, async (tx) => tx.select().from(fundPlan)
      .where(and(eq(fundPlan.tenantId, tenantId), legalEntityCond(fundPlan.legalEntityId, legalEntityId), period ? eq(fundPlan.period, period) : undefined))
      .orderBy(desc(fundPlan.period)));
  }

  async createFundPlan(tenantId: string, actorId: string, legalEntityId: string | null, input: { period: string; category: string; description: string; plannedAmount: string }, meta: RequestMeta) {
    return withTenant(this.database, tenantId, async (tx) => {
      const [row] = await tx.insert(fundPlan).values({
        tenantId, legalEntityId, period: input.period, category: input.category, description: input.description,
        plannedAmount: new Dec(input.plannedAmount).toFixed(6), createdBy: actorId,
      }).returning();
      await this.audit.record(tx, { tenantId, userId: actorId, action: 'funds.plan.create', resourceType: 'fund_plan', resourceId: row.id, payload: { period: row.period }, ...meta });
      return row;
    });
  }

  async updateFundPlan(tenantId: string, actorId: string, id: string, input: { plannedAmount?: string; actualAmount?: string; status?: string; description?: string }, meta: RequestMeta) {
    return withTenant(this.database, tenantId, async (tx) => {
      const [row] = await tx.update(fundPlan).set({
        ...(input.plannedAmount !== undefined ? { plannedAmount: new Dec(input.plannedAmount).toFixed(6) } : {}),
        ...(input.actualAmount !== undefined ? { actualAmount: new Dec(input.actualAmount).toFixed(6) } : {}),
        ...(input.status !== undefined ? { status: input.status } : {}),
        ...(input.description !== undefined ? { description: input.description } : {}),
        updatedAt: new Date(),
      }).where(and(eq(fundPlan.tenantId, tenantId), eq(fundPlan.id, id))).returning();
      if (!row) throw new NotFoundException({ code: ERROR_CODES.SYSTEM_NOT_FOUND, message: '资金计划不存在' });
      await this.audit.record(tx, { tenantId, userId: actorId, action: 'funds.plan.update', resourceType: 'fund_plan', resourceId: id, payload: { period: row.period }, ...meta });
      return row;
    });
  }

  async cashForecast(tenantId: string, legalEntityId: string | null, from?: string, months = 3) {
    const start = from ?? new Date().toISOString().slice(0, 7);
    const [y, m] = start.split('-').map(Number);
    const periods = Array.from({ length: Math.min(Math.max(months, 1), 24) }, (_, i) => {
      const d = new Date(Date.UTC(y, m - 1 + i, 1));
      return d.toISOString().slice(0, 7);
    });
    return withTenant(this.database, tenantId, async (tx) => {
      const plans = await tx.select().from(fundPlan).where(and(
        eq(fundPlan.tenantId, tenantId), legalEntityCond(fundPlan.legalEntityId, legalEntityId), inArray(fundPlan.period, periods),
      ));
      const [cashRow] = await tx.select({ total: sql<string>`coalesce(sum(${journalLine.debit} - ${journalLine.credit}), 0)::text` })
        .from(journalLine)
        .innerJoin(journalEntry, and(eq(journalEntry.id, journalLine.entryId), eq(journalEntry.tenantId, tenantId), eq(journalEntry.status, 'POSTED')))
        .innerJoin(ledgerAccount, and(eq(ledgerAccount.id, journalLine.accountId), eq(ledgerAccount.tenantId, tenantId)))
        .where(and(eq(journalLine.tenantId, tenantId), legalEntityCond(journalEntry.legalEntityId, legalEntityId), inArray(ledgerAccount.accountCode, ['1001', '1002', '1012'])));
      let closing = new Dec(cashRow?.total ?? '0');
      const opening = closing;
      const items = periods.map((period) => {
        const inflow = plans.filter((p) => p.period === period && p.category === 'INFLOW').reduce((s, p) => s.plus(p.plannedAmount), ZERO);
        const outflow = plans.filter((p) => p.period === period && p.category === 'OUTFLOW').reduce((s, p) => s.plus(p.plannedAmount), ZERO);
        const net = inflow.minus(outflow);
        closing = closing.plus(net);
        return { period, plannedInflow: inflow.toFixed(6), plannedOutflow: outflow.toFixed(6), netFlow: net.toFixed(6), closingCash: closing.toFixed(6) };
      });
      return { from: start, openingCash: opening.toFixed(6), items };
    });
  }

  async listPaymentBatches(tenantId: string, legalEntityId: string | null) {
    return withTenant(this.database, tenantId, async (tx) => {
      const batches = await tx.select().from(paymentBatch)
        .where(and(eq(paymentBatch.tenantId, tenantId), legalEntityCond(paymentBatch.legalEntityId, legalEntityId)))
        .orderBy(desc(paymentBatch.batchDate));
      const ids = batches.map((b) => b.id);
      const items = ids.length ? await tx.select().from(paymentBatchItem).where(and(eq(paymentBatchItem.tenantId, tenantId), inArray(paymentBatchItem.batchId, ids))) : [];
      return batches.map((b) => ({ ...b, items: items.filter((i) => i.batchId === b.id) }));
    });
  }

  async createPaymentBatch(tenantId: string, actorId: string, legalEntityId: string | null, input: { batchDate: string; remark?: string | null; paymentIds: string[] }, meta: RequestMeta) {
    const ids = [...new Set(input.paymentIds)];
    if (!ids.length) throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message: '请选择付款记录' });
    return withTenant(this.database, tenantId, async (tx) => {
      const payments = await tx.select().from(financePayment).where(and(eq(financePayment.tenantId, tenantId), inArray(financePayment.id, ids)));
      if (payments.length !== ids.length) throw new NotFoundException({ code: ERROR_CODES.SYSTEM_NOT_FOUND, message: '部分付款记录不存在' });
      let total = ZERO;
      for (const p of payments) {
        if (p.direction !== 'PAYMENT' || p.status !== 'APPROVED') throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message: '仅已批准的付款记录可加入付款批次' });
        if (p.batchId) throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message: '付款记录已在其他批次中' });
        total = total.plus(p.amount);
      }
      const batchNo = await nextDocumentNo(tx, tenantId, 'PAYMENT_BATCH', 'PB');
      const [batch] = await tx.insert(paymentBatch).values({
        tenantId, legalEntityId, batchNo, batchDate: input.batchDate, status: 'DRAFT', totalAmount: total.toFixed(6),
        paymentCount: ids.length, remark: input.remark ?? null, createdBy: actorId,
      }).returning();
      await tx.update(financePayment).set({ batchId: batch.id }).where(and(eq(financePayment.tenantId, tenantId), inArray(financePayment.id, ids)));
      await tx.insert(paymentBatchItem).values(ids.map((paymentId) => ({ tenantId, batchId: batch.id, paymentId })));
      await this.audit.record(tx, { tenantId, userId: actorId, action: 'funds.payment_batch.create', resourceType: 'payment_batch', resourceId: batch.id, payload: { batchNo, totalAmount: total.toFixed(6), paymentCount: ids.length }, ...meta });
      return batch;
    });
  }

  async submitPaymentBatch(tenantId: string, actorId: string, id: string, meta: RequestMeta) {
    return withTenant(this.database, tenantId, async (tx) => {
      const [batch] = await tx.select().from(paymentBatch).where(and(eq(paymentBatch.tenantId, tenantId), eq(paymentBatch.id, id))).for('update');
      if (!batch) throw new NotFoundException({ code: ERROR_CODES.SYSTEM_NOT_FOUND, message: '付款批次不存在' });
      if (batch.status !== 'DRAFT') throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message: '仅草稿批次可提交' });
      const [row] = await tx.update(paymentBatch).set({ status: 'SUBMITTED', submittedAt: new Date(), updatedAt: new Date() }).where(eq(paymentBatch.id, id)).returning();
      await this.audit.record(tx, { tenantId, userId: actorId, action: 'funds.payment_batch.submit', resourceType: 'payment_batch', resourceId: id, payload: { batchNo: batch.batchNo }, ...meta });
      return row;
    });
  }

  async confirmPaymentBatch(tenantId: string, actorId: string, id: string, input: { receiptNo?: string | null; receiptDate?: string | null }, meta: RequestMeta) {
    return withTenant(this.database, tenantId, async (tx) => {
      const [batch] = await tx.select().from(paymentBatch).where(and(eq(paymentBatch.tenantId, tenantId), eq(paymentBatch.id, id))).for('update');
      if (!batch) throw new NotFoundException({ code: ERROR_CODES.SYSTEM_NOT_FOUND, message: '付款批次不存在' });
      if (batch.status !== 'SUBMITTED') throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message: '仅已提交批次可确认回执' });
      const [row] = await tx.update(paymentBatch).set({ status: 'PAID', paidAt: new Date(), updatedAt: new Date() }).where(eq(paymentBatch.id, id)).returning();
      const items = await tx.select().from(paymentBatchItem).where(and(eq(paymentBatchItem.tenantId, tenantId), eq(paymentBatchItem.batchId, id)));
      if (items.length) {
        await tx.update(financePayment).set({ receiptNo: input.receiptNo ?? batch.batchNo, receiptDate: input.receiptDate ?? batch.batchDate })
          .where(and(eq(financePayment.tenantId, tenantId), inArray(financePayment.id, items.map((i) => i.paymentId))));
      }
      await this.audit.record(tx, { tenantId, userId: actorId, action: 'funds.payment_batch.confirm', resourceType: 'payment_batch', resourceId: id, payload: { batchNo: batch.batchNo }, ...meta });
      return row;
    });
  }

  // ── P1-1 采购询价比价 / 供应商评价 / 订单版本 ────────────────────────────

  async listInquiries(tenantId: string, legalEntityId: string | null) {
    return withTenant(this.database, tenantId, async (tx) => tx.select().from(purchaseInquiry)
      .where(and(eq(purchaseInquiry.tenantId, tenantId), legalEntityCond(purchaseInquiry.legalEntityId, legalEntityId)))
      .orderBy(desc(purchaseInquiry.createdAt)));
  }

  async getInquiry(tenantId: string, id: string) {
    return withTenant(this.database, tenantId, async (tx) => {
      const [head] = await tx.select().from(purchaseInquiry).where(and(eq(purchaseInquiry.tenantId, tenantId), eq(purchaseInquiry.id, id))).limit(1);
      if (!head) throw new NotFoundException({ code: ERROR_CODES.SYSTEM_NOT_FOUND, message: '询价单不存在' });
      const lines = await tx.select().from(purchaseInquiryLine).where(and(eq(purchaseInquiryLine.tenantId, tenantId), eq(purchaseInquiryLine.inquiryId, id))).orderBy(purchaseInquiryLine.lineNo);
      const quotes = await tx.select().from(purchaseQuote).where(and(eq(purchaseQuote.tenantId, tenantId), eq(purchaseQuote.inquiryId, id)));
      return { ...head, lines, quotes: quotes.sort((a, b) => new Dec(a.unitPrice).comparedTo(new Dec(b.unitPrice))) };
    });
  }

  async createInquiry(tenantId: string, actorId: string, legalEntityId: string | null, input: { title: string; deadline?: string | null; lines: { materialId: string; quantity: string; remark?: string | null }[] }, meta: RequestMeta) {
    return withTenant(this.database, tenantId, async (tx) => {
      const inquiryNo = await nextDocumentNo(tx, tenantId, 'PURCHASE_INQUIRY', 'PI');
      const [head] = await tx.insert(purchaseInquiry).values({ tenantId, legalEntityId, inquiryNo, title: input.title, deadline: input.deadline ?? null, status: 'OPEN', createdBy: actorId }).returning();
      if (input.lines.length) {
        await tx.insert(purchaseInquiryLine).values(input.lines.map((l, i) => ({ tenantId, inquiryId: head.id, lineNo: i + 1, materialId: l.materialId, quantity: new Dec(l.quantity).toFixed(6), remark: l.remark ?? null })));
      }
      await this.audit.record(tx, { tenantId, userId: actorId, action: 'purchase.inquiry.create', resourceType: 'purchase_inquiry', resourceId: head.id, payload: { inquiryNo }, ...meta });
      const lines = await tx.select().from(purchaseInquiryLine).where(and(eq(purchaseInquiryLine.tenantId, tenantId), eq(purchaseInquiryLine.inquiryId, head.id))).orderBy(purchaseInquiryLine.lineNo);
      return { ...head, lines, quotes: [] };
    });
  }

  async addQuote(tenantId: string, actorId: string, inquiryId: string, input: { supplierId: string; unitPrice: string; leadTimeDays?: number; validUntil?: string | null; remark?: string | null }, meta: RequestMeta) {
    return withTenant(this.database, tenantId, async (tx) => {
      const [head] = await tx.select().from(purchaseInquiry).where(and(eq(purchaseInquiry.tenantId, tenantId), eq(purchaseInquiry.id, inquiryId))).limit(1);
      if (!head) throw new NotFoundException({ code: ERROR_CODES.SYSTEM_NOT_FOUND, message: '询价单不存在' });
      const [row] = await tx.insert(purchaseQuote).values({
        tenantId, inquiryId, supplierId: input.supplierId, unitPrice: new Dec(input.unitPrice).toFixed(6),
        leadTimeDays: input.leadTimeDays ?? 0, validUntil: input.validUntil ?? null, remark: input.remark ?? null,
      }).returning();
      await this.audit.record(tx, { tenantId, userId: actorId, action: 'purchase.quote.create', resourceType: 'purchase_quote', resourceId: row.id, payload: { inquiryId, supplierId: input.supplierId }, ...meta });
      return row;
    });
  }

  async selectQuote(tenantId: string, actorId: string, quoteId: string, meta: RequestMeta) {
    return withTenant(this.database, tenantId, async (tx) => {
      const [quote] = await tx.select().from(purchaseQuote).where(and(eq(purchaseQuote.tenantId, tenantId), eq(purchaseQuote.id, quoteId))).for('update');
      if (!quote) throw new NotFoundException({ code: ERROR_CODES.SYSTEM_NOT_FOUND, message: '报价不存在' });
      await tx.update(purchaseQuote).set({ selected: false }).where(and(eq(purchaseQuote.tenantId, tenantId), eq(purchaseQuote.inquiryId, quote.inquiryId)));
      const [row] = await tx.update(purchaseQuote).set({ selected: true }).where(eq(purchaseQuote.id, quoteId)).returning();
      await tx.update(purchaseInquiry).set({ status: 'AWARDED', updatedAt: new Date() }).where(eq(purchaseInquiry.id, quote.inquiryId));
      await this.audit.record(tx, { tenantId, userId: actorId, action: 'purchase.quote.select', resourceType: 'purchase_quote', resourceId: quoteId, payload: { inquiryId: quote.inquiryId }, ...meta });
      return row;
    });
  }

  async listSupplierEvaluations(tenantId: string, legalEntityId: string | null, supplierId?: string) {
    return withTenant(this.database, tenantId, async (tx) => tx.select().from(supplierEvaluation).where(and(
      eq(supplierEvaluation.tenantId, tenantId), legalEntityCond(supplierEvaluation.legalEntityId, legalEntityId),
      supplierId ? eq(supplierEvaluation.supplierId, supplierId) : undefined,
    )).orderBy(desc(supplierEvaluation.period)));
  }

  async createSupplierEvaluation(tenantId: string, actorId: string, legalEntityId: string | null, input: { supplierId: string; period: string; qualityScore: string; deliveryScore: string; serviceScore: string; comment?: string | null; evaluator?: string | null }, meta: RequestMeta) {
    const q = new Dec(input.qualityScore); const d = new Dec(input.deliveryScore); const s = new Dec(input.serviceScore);
    const total = q.mul(0.4).plus(d.mul(0.4)).plus(s.mul(0.2));
    const grade = total.gte(90) ? 'A' : total.gte(80) ? 'B' : total.gte(70) ? 'C' : 'D';
    try {
      return await withTenant(this.database, tenantId, async (tx) => {
        const [row] = await tx.insert(supplierEvaluation).values({
          tenantId, legalEntityId, supplierId: input.supplierId, period: input.period,
          qualityScore: q.toFixed(2), deliveryScore: d.toFixed(2), serviceScore: s.toFixed(2),
          totalScore: total.toFixed(2), grade, comment: input.comment ?? null, evaluator: input.evaluator ?? null,
        }).returning();
        await this.audit.record(tx, { tenantId, userId: actorId, action: 'purchase.supplier_evaluation.create', resourceType: 'supplier_evaluation', resourceId: row.id, payload: { supplierId: input.supplierId, period: input.period, grade }, ...meta });
        return row;
      });
    } catch (err) {
      if (isUniqueViolation(err)) throw new ConflictException({ code: ERROR_CODES.CONFLICT_DUPLICATE, message: '该供应商当期评价已存在' });
      throw err;
    }
  }

  async listOrderRevisions(tenantId: string, orderId: string) {
    return withTenant(this.database, tenantId, async (tx) => tx.select().from(purchaseOrderRevision)
      .where(and(eq(purchaseOrderRevision.tenantId, tenantId), eq(purchaseOrderRevision.orderId, orderId)))
      .orderBy(desc(purchaseOrderRevision.version)));
  }

  // ── P1-2 制造：工作中心 / 工艺路线 / 工序报工 ───────────────────────────

  async listWorkCenters(tenantId: string, legalEntityId: string | null) {
    return withTenant(this.database, tenantId, async (tx) => tx.select().from(workCenter)
      .where(and(eq(workCenter.tenantId, tenantId), legalEntityCond(workCenter.legalEntityId, legalEntityId)))
      .orderBy(workCenter.workCenterCode));
  }

  async createWorkCenter(tenantId: string, actorId: string, legalEntityId: string | null, input: { workCenterCode: string; workCenterName: string; dailyCapacityHours?: string; workdays?: string }, meta: RequestMeta) {
    return withTenant(this.database, tenantId, async (tx) => {
      const [row] = await tx.insert(workCenter).values({
        tenantId, legalEntityId, workCenterCode: input.workCenterCode, workCenterName: input.workCenterName,
        dailyCapacityHours: input.dailyCapacityHours ?? '8', workdays: input.workdays ?? '1-5',
      }).returning();
      await this.audit.record(tx, { tenantId, userId: actorId, action: 'manufacturing.work_center.create', resourceType: 'work_center', resourceId: row.id, payload: { workCenterCode: row.workCenterCode }, ...meta });
      return row;
    });
  }

  async upsertWorkCenterCalendar(tenantId: string, workCenterId: string, input: { calendarDate: string; capacityHours?: string; isWorking?: boolean }) {
    return withTenant(this.database, tenantId, async (tx) => {
      const [row] = await tx.insert(workCenterCalendar).values({
        tenantId, workCenterId, calendarDate: input.calendarDate,
        capacityHours: input.capacityHours ?? '8', isWorking: input.isWorking ?? true,
      }).onConflictDoUpdate({
        target: [workCenterCalendar.tenantId, workCenterCalendar.workCenterId, workCenterCalendar.calendarDate],
        set: { capacityHours: input.capacityHours ?? '8', isWorking: input.isWorking ?? true },
      }).returning();
      return row;
    });
  }

  async getWorkCenterCalendar(tenantId: string, workCenterId: string) {
    return withTenant(this.database, tenantId, async (tx) => tx.select().from(workCenterCalendar)
      .where(and(eq(workCenterCalendar.tenantId, tenantId), eq(workCenterCalendar.workCenterId, workCenterId)))
      .orderBy(workCenterCalendar.calendarDate));
  }

  async listRoutings(tenantId: string, legalEntityId: string | null) {
    return withTenant(this.database, tenantId, async (tx) => tx.select().from(routing)
      .where(and(eq(routing.tenantId, tenantId), legalEntityCond(routing.legalEntityId, legalEntityId)))
      .orderBy(routing.routingCode));
  }

  async getRouting(tenantId: string, id: string) {
    return withTenant(this.database, tenantId, async (tx) => {
      const [head] = await tx.select().from(routing).where(and(eq(routing.tenantId, tenantId), eq(routing.id, id))).limit(1);
      if (!head) throw new NotFoundException({ code: ERROR_CODES.SYSTEM_NOT_FOUND, message: '工艺路线不存在' });
      const operations = await tx.select().from(routingOperation).where(and(eq(routingOperation.tenantId, tenantId), eq(routingOperation.routingId, id))).orderBy(routingOperation.sequence);
      return { ...head, operations };
    });
  }

  async createRouting(tenantId: string, actorId: string, legalEntityId: string | null, input: { routingCode: string; routingName: string; materialId?: string | null; version?: string }, meta: RequestMeta) {
    return withTenant(this.database, tenantId, async (tx) => {
      const [row] = await tx.insert(routing).values({
        tenantId, legalEntityId, routingCode: input.routingCode, routingName: input.routingName,
        materialId: input.materialId ?? null, version: input.version ?? 'V1',
      }).returning();
      await this.audit.record(tx, { tenantId, userId: actorId, action: 'manufacturing.routing.create', resourceType: 'routing', resourceId: row.id, payload: { routingCode: row.routingCode }, ...meta });
      return row;
    });
  }

  async addRoutingOperation(tenantId: string, routingId: string, input: { sequence: number; operationName: string; workCenterId?: string | null; setupMinutes?: number; runMinutesPerUnit?: string; description?: string | null }) {
    return withTenant(this.database, tenantId, async (tx) => {
      const [row] = await tx.insert(routingOperation).values({
        tenantId, routingId, sequence: input.sequence, operationName: input.operationName,
        workCenterId: input.workCenterId ?? null, setupMinutes: input.setupMinutes ?? 0,
        runMinutesPerUnit: input.runMinutesPerUnit ?? '0', description: input.description ?? null,
      }).returning();
      return row;
    });
  }

  async listProductionReports(tenantId: string, productionOrderId?: string) {
    return withTenant(this.database, tenantId, async (tx) => tx.select().from(productionReport)
      .where(and(eq(productionReport.tenantId, tenantId), productionOrderId ? eq(productionReport.productionOrderId, productionOrderId) : undefined))
      .orderBy(desc(productionReport.reportDate)));
  }

  async createProductionReport(tenantId: string, actorId: string, legalEntityId: string | null, input: { productionOrderId: string; routingOperationId?: string | null; reportDate: string; quantity: string; qualifiedQty?: string; workHours?: string; reportedBy?: string | null; remark?: string | null }, meta: RequestMeta) {
    return withTenant(this.database, tenantId, async (tx) => {
      const [order] = await tx.select({ id: productionOrder.id }).from(productionOrder).where(and(eq(productionOrder.tenantId, tenantId), eq(productionOrder.id, input.productionOrderId))).limit(1);
      if (!order) throw new NotFoundException({ code: ERROR_CODES.SYSTEM_NOT_FOUND, message: '生产订单不存在' });
      const [row] = await tx.insert(productionReport).values({
        tenantId, legalEntityId, productionOrderId: input.productionOrderId, routingOperationId: input.routingOperationId ?? null,
        reportDate: input.reportDate, quantity: new Dec(input.quantity).toFixed(6), qualifiedQty: new Dec(input.qualifiedQty ?? '0').toFixed(6),
        workHours: new Dec(input.workHours ?? '0').toFixed(6), reportedBy: input.reportedBy ?? null, remark: input.remark ?? null,
      }).returning();
      await this.audit.record(tx, { tenantId, userId: actorId, action: 'manufacturing.production_report.create', resourceType: 'production_report', resourceId: row.id, payload: { productionOrderId: input.productionOrderId, quantity: row.quantity }, ...meta });
      return row;
    });
  }

  // ── P1-3 库位 / 序列号 / 价格表 / 折扣政策 ─────────────────────────────

  async listWarehouseLocations(tenantId: string, warehouseId?: string) {
    return withTenant(this.database, tenantId, async (tx) => tx.select().from(warehouseLocation)
      .where(and(eq(warehouseLocation.tenantId, tenantId), warehouseId ? eq(warehouseLocation.warehouseId, warehouseId) : undefined))
      .orderBy(warehouseLocation.locationCode));
  }

  async createWarehouseLocation(tenantId: string, actorId: string, legalEntityId: string | null, input: { warehouseId: string; locationCode: string; locationName: string; zone?: string | null }, meta: RequestMeta) {
    return withTenant(this.database, tenantId, async (tx) => {
      const [wh] = await tx.select({ id: warehouse.id }).from(warehouse).where(and(eq(warehouse.tenantId, tenantId), eq(warehouse.id, input.warehouseId))).limit(1);
      if (!wh) throw new NotFoundException({ code: ERROR_CODES.SYSTEM_NOT_FOUND, message: '仓库不存在' });
      const [row] = await tx.insert(warehouseLocation).values({
        tenantId, legalEntityId, warehouseId: input.warehouseId, locationCode: input.locationCode,
        locationName: input.locationName, zone: input.zone ?? null,
      }).returning();
      await this.audit.record(tx, { tenantId, userId: actorId, action: 'inventory.location.create', resourceType: 'warehouse_location', resourceId: row.id, payload: { locationCode: row.locationCode }, ...meta });
      return row;
    });
  }

  async listInventorySerials(tenantId: string, query: { materialId?: string; status?: string; keyword?: string }) {
    return withTenant(this.database, tenantId, async (tx) => tx.select().from(inventorySerial).where(and(
      eq(inventorySerial.tenantId, tenantId),
      query.materialId ? eq(inventorySerial.materialId, query.materialId) : undefined,
      query.status ? eq(inventorySerial.status, query.status) : undefined,
      query.keyword ? sql`${inventorySerial.serialNo} ilike ${'%' + query.keyword + '%'}` : undefined,
    )).orderBy(desc(inventorySerial.createdAt)));
  }

  async createInventorySerial(tenantId: string, actorId: string, legalEntityId: string | null, input: { warehouseId: string; materialId: string; serialNo: string; batchNo?: string | null; inboundDate?: string | null; sourceType?: string | null; sourceId?: string | null }, meta: RequestMeta) {
    return withTenant(this.database, tenantId, async (tx) => {
      const [row] = await tx.insert(inventorySerial).values({
        tenantId, legalEntityId, warehouseId: input.warehouseId, materialId: input.materialId, serialNo: input.serialNo,
        batchNo: input.batchNo ?? null, status: 'IN_STOCK', inboundDate: input.inboundDate ?? null,
        sourceType: input.sourceType ?? null, sourceId: input.sourceId ?? null,
      }).returning();
      await this.audit.record(tx, { tenantId, userId: actorId, action: 'inventory.serial.create', resourceType: 'inventory_serial', resourceId: row.id, payload: { serialNo: row.serialNo }, ...meta });
      return row;
    });
  }

  async updateInventorySerial(tenantId: string, actorId: string, id: string, input: { status: string; outboundDate?: string | null }, meta: RequestMeta) {
    return withTenant(this.database, tenantId, async (tx) => {
      const [row] = await tx.update(inventorySerial).set({
        status: input.status, outboundDate: input.outboundDate ?? null, updatedAt: new Date(),
      }).where(and(eq(inventorySerial.tenantId, tenantId), eq(inventorySerial.id, id))).returning();
      if (!row) throw new NotFoundException({ code: ERROR_CODES.SYSTEM_NOT_FOUND, message: '序列号记录不存在' });
      await this.audit.record(tx, { tenantId, userId: actorId, action: 'inventory.serial.update', resourceType: 'inventory_serial', resourceId: id, payload: { status: input.status }, ...meta });
      return row;
    });
  }

  async listPriceLists(tenantId: string, legalEntityId: string | null) {
    return withTenant(this.database, tenantId, async (tx) => tx.select().from(priceList)
      .where(and(eq(priceList.tenantId, tenantId), legalEntityCond(priceList.legalEntityId, legalEntityId)))
      .orderBy(priceList.name));
  }

  async createPriceList(tenantId: string, actorId: string, legalEntityId: string | null, input: { name: string; customerId?: string | null; currency?: string; validFrom?: string | null; validTo?: string | null }, meta: RequestMeta) {
    return withTenant(this.database, tenantId, async (tx) => {
      const [row] = await tx.insert(priceList).values({
        tenantId, legalEntityId, name: input.name, customerId: input.customerId ?? null,
        currency: input.currency ?? 'CNY', validFrom: input.validFrom ?? null, validTo: input.validTo ?? null,
      }).returning();
      await this.audit.record(tx, { tenantId, userId: actorId, action: 'sales.price_list.create', resourceType: 'price_list', resourceId: row.id, payload: { name: row.name }, ...meta });
      return row;
    });
  }

  async addPriceListItem(tenantId: string, priceListId: string, input: { materialId: string; unitPrice: string; minQty?: string }) {
    return withTenant(this.database, tenantId, async (tx) => {
      const [row] = await tx.insert(priceListItem).values({
        tenantId, priceListId, materialId: input.materialId, unitPrice: new Dec(input.unitPrice).toFixed(6), minQty: new Dec(input.minQty ?? '1').toFixed(6),
      }).returning();
      return row;
    });
  }

  async lookupPrice(tenantId: string, materialId: string, customerId?: string | null, quantity?: string) {
    const qty = new Dec(quantity ?? '1');
    return withTenant(this.database, tenantId, async (tx) => {
      const rows = await tx.select({
        priceListId: priceList.id, unitPrice: priceListItem.unitPrice, minQty: priceListItem.minQty, customerId: priceList.customerId,
      }).from(priceListItem)
        .innerJoin(priceList, and(eq(priceList.id, priceListItem.priceListId), eq(priceList.tenantId, tenantId), eq(priceList.status, 'ACTIVE')))
        .where(and(eq(priceListItem.tenantId, tenantId), eq(priceListItem.materialId, materialId)));
      const applicable = rows.filter((r) => (r.customerId === null || r.customerId === customerId) && new Dec(r.minQty).lte(qty))
        .sort((a, b) => (b.customerId ? 1 : 0) - (a.customerId ? 1 : 0) || new Dec(a.unitPrice).comparedTo(new Dec(b.unitPrice)));
      if (applicable.length) return { unitPrice: applicable[0].unitPrice, priceListId: applicable[0].priceListId, source: 'PRICE_LIST' };
      const [mat] = await tx.select({ standardPrice: material.standardPrice }).from(material).where(and(eq(material.tenantId, tenantId), eq(material.id, materialId))).limit(1);
      return { unitPrice: mat?.standardPrice ?? '0', priceListId: null, source: 'STANDARD' };
    });
  }

  async listDiscountPolicies(tenantId: string, legalEntityId: string | null) {
    return withTenant(this.database, tenantId, async (tx) => tx.select().from(discountPolicy)
      .where(and(eq(discountPolicy.tenantId, tenantId), legalEntityCond(discountPolicy.legalEntityId, legalEntityId)))
      .orderBy(discountPolicy.name));
  }

  async createDiscountPolicy(tenantId: string, actorId: string, legalEntityId: string | null, input: { name: string; customerId?: string | null; discountRate: string; minMarginRate: string; validFrom?: string | null; validTo?: string | null }, meta: RequestMeta) {
    return withTenant(this.database, tenantId, async (tx) => {
      const [row] = await tx.insert(discountPolicy).values({
        tenantId, legalEntityId, name: input.name, customerId: input.customerId ?? null,
        discountRate: new Dec(input.discountRate).toFixed(6), minMarginRate: new Dec(input.minMarginRate).toFixed(6),
        validFrom: input.validFrom ?? null, validTo: input.validTo ?? null,
      }).returning();
      await this.audit.record(tx, { tenantId, userId: actorId, action: 'sales.discount_policy.create', resourceType: 'discount_policy', resourceId: row.id, payload: { name: row.name }, ...meta });
      return row;
    });
  }

  async evaluateOrderMargin(tenantId: string, orderId: string) {
    return withTenant(this.database, tenantId, async (tx) => {
      const [order] = await tx.select().from(salesOrder).where(and(eq(salesOrder.tenantId, tenantId), eq(salesOrder.id, orderId))).limit(1);
      if (!order) throw new NotFoundException({ code: ERROR_CODES.SYSTEM_NOT_FOUND, message: '销售订单不存在' });
      const lines = await tx.select().from(salesOrderLine).where(and(eq(salesOrderLine.tenantId, tenantId), eq(salesOrderLine.orderId, orderId)));
      const matIds = lines.map((l) => l.materialId);
      const mats = matIds.length ? await tx.select({ id: material.id, standardPrice: material.standardPrice }).from(material).where(and(eq(material.tenantId, tenantId), inArray(material.id, matIds))) : [];
      const costMap = new Map(mats.map((m) => [m.id, new Dec(m.standardPrice)]));
      let revenue = ZERO; let cost = ZERO;
      for (const l of lines) {
        revenue = revenue.plus(l.amount);
        cost = cost.plus(new Dec(l.quantity).mul(costMap.get(l.materialId) ?? ZERO));
      }
      const marginRate = revenue.gt(0) ? revenue.minus(cost).div(revenue) : ZERO;
      const policies = await tx.select().from(discountPolicy).where(and(eq(discountPolicy.tenantId, tenantId), eq(discountPolicy.status, 'ACTIVE')));
      const threshold = policies.length ? new Dec(policies[0].minMarginRate) : ZERO;
      const requires = marginRate.lt(threshold);
      await tx.update(salesOrder).set({ grossMarginRate: marginRate.toFixed(6), requiresMarginApproval: requires, updatedAt: new Date() }).where(eq(salesOrder.id, orderId));
      return { orderId, revenue: revenue.toFixed(6), cost: cost.toFixed(6), grossMarginRate: marginRate.toFixed(6), minMarginRate: threshold.toFixed(6), requiresMarginApproval: requires };
    });
  }

  async approveOrderMargin(tenantId: string, actorId: string, orderId: string, meta: RequestMeta) {
    return withTenant(this.database, tenantId, async (tx) => {
      const [row] = await tx.update(salesOrder).set({ requiresMarginApproval: false, marginApprovedBy: actorId, marginApprovedAt: new Date(), updatedAt: new Date() })
        .where(and(eq(salesOrder.tenantId, tenantId), eq(salesOrder.id, orderId))).returning();
      if (!row) throw new NotFoundException({ code: ERROR_CODES.SYSTEM_NOT_FOUND, message: '销售订单不存在' });
      await this.audit.record(tx, { tenantId, userId: actorId, action: 'sales.order.margin_approve', resourceType: 'sales_order', resourceId: orderId, payload: { grossMarginRate: row.grossMarginRate }, ...meta });
      return row;
    });
  }

  // ── P1-4 固定资产 / HR / 项目 / 零售 / 门户 ─────────────────────────────

  async listAssetTransfers(tenantId: string, assetId?: string) {
    return withTenant(this.database, tenantId, async (tx) => tx.select().from(assetTransfer)
      .where(and(eq(assetTransfer.tenantId, tenantId), assetId ? eq(assetTransfer.assetId, assetId) : undefined)).orderBy(desc(assetTransfer.transferDate)));
  }

  async createAssetTransfer(tenantId: string, actorId: string, input: { assetId: string; fromDepartment?: string; toDepartment?: string; fromLocation?: string; toLocation?: string; transferDate: string; reason?: string }, meta: RequestMeta) {
    return withTenant(this.database, tenantId, async (tx) => {
      const [row] = await tx.insert(assetTransfer).values({ tenantId, ...input, createdBy: actorId }).returning();
      await this.audit.record(tx, { tenantId, userId: actorId, action: 'asset.transfer.create', resourceType: 'asset_transfer', resourceId: row.id, payload: { assetId: input.assetId }, ...meta });
      return row;
    });
  }

  async listAssetCounts(tenantId: string, assetId?: string) {
    return withTenant(this.database, tenantId, async (tx) => tx.select().from(assetCount)
      .where(and(eq(assetCount.tenantId, tenantId), assetId ? eq(assetCount.assetId, assetId) : undefined)).orderBy(desc(assetCount.countDate)));
  }

  async createAssetCount(tenantId: string, actorId: string, input: { assetId: string; countDate: string; result?: string; remark?: string }, meta: RequestMeta) {
    return withTenant(this.database, tenantId, async (tx) => {
      const [row] = await tx.insert(assetCount).values({ tenantId, ...input, result: input.result ?? 'FOUND', createdBy: actorId }).returning();
      await this.audit.record(tx, { tenantId, userId: actorId, action: 'asset.count.create', resourceType: 'asset_count', resourceId: row.id, payload: { assetId: input.assetId }, ...meta });
      return row;
    });
  }

  async listAssetRepairs(tenantId: string, assetId?: string) {
    return withTenant(this.database, tenantId, async (tx) => tx.select().from(assetRepair)
      .where(and(eq(assetRepair.tenantId, tenantId), assetId ? eq(assetRepair.assetId, assetId) : undefined)).orderBy(desc(assetRepair.repairDate)));
  }

  async createAssetRepair(tenantId: string, actorId: string, input: { assetId: string; repairDate: string; description?: string; cost?: string; status?: string }, meta: RequestMeta) {
    return withTenant(this.database, tenantId, async (tx) => {
      const [row] = await tx.insert(assetRepair).values({ tenantId, assetId: input.assetId, repairDate: input.repairDate, description: input.description ?? null, cost: new Dec(input.cost ?? '0').toFixed(6), status: input.status ?? 'OPEN' }).returning();
      await this.audit.record(tx, { tenantId, userId: actorId, action: 'asset.repair.create', resourceType: 'asset_repair', resourceId: row.id, payload: { assetId: input.assetId }, ...meta });
      return row;
    });
  }

  async listShiftSchedules(tenantId: string, workDate?: string) {
    return withTenant(this.database, tenantId, async (tx) => tx.select().from(shiftSchedule)
      .where(and(eq(shiftSchedule.tenantId, tenantId), workDate ? eq(shiftSchedule.workDate, workDate) : undefined)).orderBy(shiftSchedule.workDate));
  }

  async createShiftSchedule(tenantId: string, actorId: string, input: { employeeNo: string; workDate: string; shiftCode?: string; startTime?: string; endTime?: string }, meta: RequestMeta) {
    return withTenant(this.database, tenantId, async (tx) => {
      const [row] = await tx.insert(shiftSchedule).values({ tenantId, employeeNo: input.employeeNo, workDate: input.workDate, shiftCode: input.shiftCode ?? 'DAY', startTime: input.startTime ?? null, endTime: input.endTime ?? null }).returning();
      await this.audit.record(tx, { tenantId, userId: actorId, action: 'hr.shift_schedule.create', resourceType: 'shift_schedule', resourceId: row.id, payload: { employeeNo: input.employeeNo }, ...meta });
      return row;
    });
  }

  async listLeaveRequests(tenantId: string, employeeNo?: string) {
    return withTenant(this.database, tenantId, async (tx) => tx.select().from(leaveRequest)
      .where(and(eq(leaveRequest.tenantId, tenantId), employeeNo ? eq(leaveRequest.employeeNo, employeeNo) : undefined)).orderBy(desc(leaveRequest.startDate)));
  }

  async createLeaveRequest(tenantId: string, actorId: string, input: { employeeNo: string; leaveType?: string; startDate: string; endDate: string; days: string; reason?: string }, meta: RequestMeta) {
    return withTenant(this.database, tenantId, async (tx) => {
      const [row] = await tx.insert(leaveRequest).values({ tenantId, employeeNo: input.employeeNo, leaveType: input.leaveType ?? 'ANNUAL', startDate: input.startDate, endDate: input.endDate, days: new Dec(input.days).toFixed(2), reason: input.reason ?? null }).returning();
      await this.audit.record(tx, { tenantId, userId: actorId, action: 'hr.leave_request.create', resourceType: 'leave_request', resourceId: row.id, payload: { employeeNo: input.employeeNo }, ...meta });
      return row;
    });
  }

  async listProjectMilestones(tenantId: string, projectId?: string) {
    return withTenant(this.database, tenantId, async (tx) => tx.select().from(projectMilestone)
      .where(and(eq(projectMilestone.tenantId, tenantId), projectId ? eq(projectMilestone.projectId, projectId) : undefined)).orderBy(projectMilestone.dueDate));
  }

  async createProjectMilestone(tenantId: string, actorId: string, input: { projectId: string; milestoneName: string; dueDate?: string; status?: string }, meta: RequestMeta) {
    return withTenant(this.database, tenantId, async (tx) => {
      const [row] = await tx.insert(projectMilestone).values({ tenantId, projectId: input.projectId, milestoneName: input.milestoneName, dueDate: input.dueDate ?? null, status: input.status ?? 'PENDING' }).returning();
      await this.audit.record(tx, { tenantId, userId: actorId, action: 'project.milestone.create', resourceType: 'project_milestone', resourceId: row.id, payload: { projectId: input.projectId }, ...meta });
      return row;
    });
  }

  async listProjectTimesheets(tenantId: string, projectId?: string) {
    return withTenant(this.database, tenantId, async (tx) => tx.select().from(projectTimesheet)
      .where(and(eq(projectTimesheet.tenantId, tenantId), projectId ? eq(projectTimesheet.projectId, projectId) : undefined)).orderBy(desc(projectTimesheet.workDate)));
  }

  async createProjectTimesheet(tenantId: string, actorId: string, input: { projectId: string; employeeName: string; workDate: string; hours: string; description?: string }, meta: RequestMeta) {
    return withTenant(this.database, tenantId, async (tx) => {
      const [row] = await tx.insert(projectTimesheet).values({ tenantId, projectId: input.projectId, employeeName: input.employeeName, workDate: input.workDate, hours: new Dec(input.hours).toFixed(2), description: input.description ?? null }).returning();
      await this.audit.record(tx, { tenantId, userId: actorId, action: 'project.timesheet.create', resourceType: 'project_timesheet', resourceId: row.id, payload: { projectId: input.projectId }, ...meta });
      return row;
    });
  }

  async listRetailPromotions(tenantId: string) {
    return withTenant(this.database, tenantId, async (tx) => tx.select().from(retailPromotion).where(eq(retailPromotion.tenantId, tenantId)).orderBy(desc(retailPromotion.createdAt)));
  }

  async createRetailPromotion(tenantId: string, actorId: string, input: { name: string; promotionType?: string; discountRate: string; startDate?: string; endDate?: string }, meta: RequestMeta) {
    return withTenant(this.database, tenantId, async (tx) => {
      const [row] = await tx.insert(retailPromotion).values({ tenantId, name: input.name, promotionType: input.promotionType ?? 'DISCOUNT', discountRate: new Dec(input.discountRate).toFixed(6), startDate: input.startDate ?? null, endDate: input.endDate ?? null }).returning();
      await this.audit.record(tx, { tenantId, userId: actorId, action: 'retail.promotion.create', resourceType: 'retail_promotion', resourceId: row.id, payload: { name: input.name }, ...meta });
      return row;
    });
  }

  async listEcommerceReconciliations(tenantId: string, period?: string) {
    return withTenant(this.database, tenantId, async (tx) => tx.select().from(ecommerceReconciliation)
      .where(and(eq(ecommerceReconciliation.tenantId, tenantId), period ? eq(ecommerceReconciliation.period, period) : undefined)).orderBy(desc(ecommerceReconciliation.period)));
  }

  async createEcommerceReconciliation(tenantId: string, actorId: string, input: { period: string; channel: string; orderCount?: number; salesAmount?: string; platformFee?: string; settlementAmount?: string }, meta: RequestMeta) {
    return withTenant(this.database, tenantId, async (tx) => {
      const sales = new Dec(input.salesAmount ?? '0'); const fee = new Dec(input.platformFee ?? '0'); const settlement = new Dec(input.settlementAmount ?? '0');
      const [row] = await tx.insert(ecommerceReconciliation).values({
        tenantId, period: input.period, channel: input.channel, orderCount: input.orderCount ?? 0,
        salesAmount: sales.toFixed(6), platformFee: fee.toFixed(6), settlementAmount: settlement.toFixed(6),
        difference: sales.minus(fee).minus(settlement).toFixed(6),
      }).returning();
      await this.audit.record(tx, { tenantId, userId: actorId, action: 'retail.ecommerce_reconciliation.create', resourceType: 'ecommerce_reconciliation', resourceId: row.id, payload: { period: input.period }, ...meta });
      return row;
    });
  }

  async listPortalAsns(tenantId: string) {
    return withTenant(this.database, tenantId, async (tx) => tx.select().from(portalAsn).where(eq(portalAsn.tenantId, tenantId)).orderBy(desc(portalAsn.createdAt)));
  }

  async createPortalAsn(tenantId: string, actorId: string, input: { portalTokenId: string; purchaseOrderId: string; asnNo: string; shipDate?: string; expectedDate?: string; remark?: string }, meta: RequestMeta) {
    return withTenant(this.database, tenantId, async (tx) => {
      const [row] = await tx.insert(portalAsn).values({ tenantId, portalTokenId: input.portalTokenId, purchaseOrderId: input.purchaseOrderId, asnNo: input.asnNo, shipDate: input.shipDate ?? null, expectedDate: input.expectedDate ?? null, remark: input.remark ?? null }).returning();
      await this.audit.record(tx, { tenantId, userId: actorId, action: 'portal.asn.create', resourceType: 'portal_asn', resourceId: row.id, payload: { asnNo: input.asnNo }, ...meta });
      return row;
    });
  }

  // ── P2-1 API Token / SSO / 数据范围 ──────────────────────────────────────

  async listApiTokens(tenantId: string) {
    return this.database.select({
      id: apiToken.id, userId: apiToken.userId, name: apiToken.name, tokenPrefix: apiToken.tokenPrefix,
      scopes: apiToken.scopes, legalEntityId: apiToken.legalEntityId, expiresAt: apiToken.expiresAt,
      revokedAt: apiToken.revokedAt, lastUsedAt: apiToken.lastUsedAt, createdAt: apiToken.createdAt,
    }).from(apiToken).where(eq(apiToken.tenantId, tenantId)).orderBy(desc(apiToken.createdAt));
  }

  async createApiToken(tenantId: string, actorId: string, input: { userId: string; name: string; scopes?: string[] | null; expiresAt?: string | null; legalEntityId?: string | null }, meta: RequestMeta) {
    const token = `nxpat_${randomBytes(24).toString('hex')}`;
    const tokenHash = createHash('sha256').update(token).digest('hex');
    const tokenPrefix = token.slice(0, 16);
    return withTenant(this.database, tenantId, async (tx) => {
      const [row] = await tx.insert(apiToken).values({
        tenantId, userId: input.userId, name: input.name, tokenPrefix, tokenHash,
        scopes: input.scopes ?? null, legalEntityId: input.legalEntityId ?? null,
        expiresAt: input.expiresAt ? new Date(input.expiresAt) : null, createdBy: actorId,
      }).returning();
      await this.audit.record(tx, { tenantId, userId: actorId, action: 'platform.api_token.create', resourceType: 'api_token', resourceId: row.id, payload: { name: input.name, tokenPrefix }, ...meta });
      return { id: row.id, userId: row.userId, name: row.name, tokenPrefix: row.tokenPrefix, scopes: row.scopes, expiresAt: row.expiresAt, token };
    });
  }

  async revokeApiToken(tenantId: string, actorId: string, id: string, meta: RequestMeta) {
    return withTenant(this.database, tenantId, async (tx) => {
      const [row] = await tx.update(apiToken).set({ revokedAt: new Date() }).where(and(eq(apiToken.tenantId, tenantId), eq(apiToken.id, id))).returning();
      if (!row) throw new NotFoundException({ code: ERROR_CODES.SYSTEM_NOT_FOUND, message: 'API Token 不存在' });
      await this.audit.record(tx, { tenantId, userId: actorId, action: 'platform.api_token.revoke', resourceType: 'api_token', resourceId: id, payload: { name: row.name }, ...meta });
      return { id: row.id, revokedAt: row.revokedAt };
    });
  }

  async listSsoConfigs(tenantId: string) {
    const rows = await this.database.select().from(ssoConfig).where(eq(ssoConfig.tenantId, tenantId)).orderBy(ssoConfig.name);
    return rows.map(({ clientSecret, samlCertificate, ...rest }) => ({
      ...rest,
      hasClientSecret: Boolean(clientSecret && decryptSecrets(clientSecret).clientSecret),
      hasSamlCertificate: Boolean(samlCertificate),
    }));
  }

  async createSsoConfig(tenantId: string, actorId: string, input: { providerType?: string; name: string; issuer?: string | null; clientId?: string | null; entryUrl?: string | null; enabled?: boolean; authorizationUrl?: string | null; tokenUrl?: string | null; userinfoUrl?: string | null; redirectUri?: string | null; scopes?: string | null; samlEntityId?: string | null; samlSsoUrl?: string | null; samlCertificate?: string | null; autoCreateUser?: boolean }, meta: RequestMeta) {
    return withTenant(this.database, tenantId, async (tx) => {
      const [row] = await tx.insert(ssoConfig).values({
        tenantId, providerType: input.providerType ?? 'OIDC', name: input.name, issuer: input.issuer ?? null,
        clientId: input.clientId ?? null, entryUrl: input.entryUrl ?? null, enabled: input.enabled ?? false,
        authorizationUrl: input.authorizationUrl ?? null, tokenUrl: input.tokenUrl ?? null,
        userinfoUrl: input.userinfoUrl ?? null, redirectUri: input.redirectUri ?? null, scopes: input.scopes ?? null,
        samlEntityId: input.samlEntityId ?? null, samlSsoUrl: input.samlSsoUrl ?? null,
        samlCertificate: input.samlCertificate ?? null, autoCreateUser: input.autoCreateUser ?? false,
      }).returning();
      await this.audit.record(tx, { tenantId, userId: actorId, action: 'platform.sso_config.create', resourceType: 'sso_config', resourceId: row.id, payload: { name: input.name, providerType: row.providerType }, ...meta });
      return row;
    });
  }

  async updateSsoConfig(tenantId: string, actorId: string, id: string, input: { name?: string; issuer?: string | null; clientId?: string | null; entryUrl?: string | null; enabled?: boolean; authorizationUrl?: string | null; tokenUrl?: string | null; userinfoUrl?: string | null; redirectUri?: string | null; scopes?: string | null; samlEntityId?: string | null; samlSsoUrl?: string | null; samlCertificate?: string | null; autoCreateUser?: boolean }, meta: RequestMeta) {
    return withTenant(this.database, tenantId, async (tx) => {
      const [row] = await tx.update(ssoConfig).set({ ...input, updatedAt: new Date() }).where(and(eq(ssoConfig.tenantId, tenantId), eq(ssoConfig.id, id))).returning();
      if (!row) throw new NotFoundException({ code: ERROR_CODES.SYSTEM_NOT_FOUND, message: 'SSO 配置不存在' });
      await this.audit.record(tx, { tenantId, userId: actorId, action: 'platform.sso_config.update', resourceType: 'sso_config', resourceId: id, payload: { name: row.name }, ...meta });
      return row;
    });
  }

  async getRoleScope(tenantId: string, roleId: string) {
    const [row] = await this.database.select({ id: role.id, roleCode: role.roleCode, roleName: role.roleName, scopeType: role.scopeType, scopeConfig: role.scopeConfig }).from(role).where(and(eq(role.tenantId, tenantId), eq(role.id, roleId))).limit(1);
    if (!row) throw new NotFoundException({ code: ERROR_CODES.SYSTEM_NOT_FOUND, message: '角色不存在' });
    return row;
  }

  async updateRoleScope(tenantId: string, actorId: string, roleId: string, input: { scopeType: string; scopeConfig?: { legalEntityIds?: string[]; orgUnitIds?: string[] } | null }, meta: RequestMeta) {
    const allowed = ['ALL', 'DEPT_AND_SUB', 'DEPT', 'SELF', 'CUSTOM'];
    if (!allowed.includes(input.scopeType)) throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message: '数据范围类型不支持' });
    return withTenant(this.database, tenantId, async (tx) => {
      const [row] = await tx.update(role).set({ scopeType: input.scopeType, scopeConfig: input.scopeConfig ?? null }).where(and(eq(role.tenantId, tenantId), eq(role.id, roleId))).returning();
      if (!row) throw new NotFoundException({ code: ERROR_CODES.SYSTEM_NOT_FOUND, message: '角色不存在' });
      await this.audit.record(tx, { tenantId, userId: actorId, action: 'identity.role.scope_update', resourceType: 'role', resourceId: roleId, payload: { scopeType: input.scopeType }, ...meta });
      return { id: row.id, scopeType: row.scopeType, scopeConfig: row.scopeConfig };
    });
  }

  async resolveApiToken(token: string) {
    const tokenHash = createHash('sha256').update(token).digest('hex');
    const [row] = await this.database.select().from(apiToken).where(eq(apiToken.tokenHash, tokenHash)).limit(1);
    if (!row || row.revokedAt) return null;
    if (row.expiresAt && row.expiresAt.getTime() < Date.now()) return null;
    await this.database.update(apiToken).set({ lastUsedAt: new Date() }).where(eq(apiToken.id, row.id));
    return row;
  }
}

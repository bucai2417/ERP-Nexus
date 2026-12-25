import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import { Decimal } from 'decimal.js';
import { ERROR_CODES } from '@nexus/shared';
import { nextDocumentNo } from '../../common/document-number';
import { legalEntityCond } from '../../common/books';
import { isUniqueViolation } from '../../common/zod';
import type { Database } from '../../db/client';
import {
  accountingPeriod,
  badDebtProvision,
  badDebtProvisionLine,
  budget,
  budgetAdjustment,
  budgetLine,
  budgetOccupation,
  collectionRecord,
  collectionTask,
  costCenter,
  customer,
  exchangeRate,
  financePayment,
  financeSettlement,
  financeSettlementLine,
  incomeTaxSettlement,
  inputTaxTransfer,
  inventoryBalance,
  invoice,
  journalEntry,
  journalLine,
  ledgerAccount,
  material,
  profitCenter,
  salesOrder,
  standardCost,
  tenant,
  taxAdjustmentItem,
  taxSurcharge,
  taxFiling,
  fxRevaluation,
  fxRevaluationLine,
  productionOrder,
} from '../../db/schema';
import { withTenant } from '../../db/tenant-tx';
import { AuditService } from '../platform/audit.service';
import { DATABASE } from '../platform/database.token';
import { Inject } from '@nestjs/common';
import { assertOpenPeriod } from '../finance/accounting-period.service';
import {
  ensureDefaultAccounts,
  postAutoJournal,
  FX_REVALUATION_CODE,
  FX_REVALUATION_SOURCE,
  BAD_DEBT_PROVISION_CODE,
  BAD_DEBT_EXPENSE_CODE,
  BAD_DEBT_PROVISION_SOURCE,
  INCOME_TAX_CODE,
  INCOME_TAX_EXPENSE_CODE,
  INCOME_TAX_SOURCE,
  SURCHARGE_EXPENSE_CODE,
  SURCHARGE_SOURCE,
  INPUT_TAX_TRANSFER_CODE,
  INPUT_TAX_TRANSFER_SOURCE,
} from '../finance/ledger-posting';

const Dec = Decimal.clone({ precision: 40, rounding: Decimal.ROUND_HALF_UP });
const ZERO = new Dec(0);

export interface Meta {
  requestId?: string | null;
  clientIp?: string | null;
}

const money = (v: string | number | Decimal) => new Dec(v).toFixed(6);

function periodEndDate(period: string): string {
  const [year, month] = period.split('-').map(Number);
  return new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10);
}

function periodStartDate(period: string): string {
  return `${period}-01`;
}

function fail(status: number, message: string, code?: string) {
  const ErrorCtor = status === 404 ? NotFoundException : status === 409 ? ConflictException : BadRequestException;
  throw new ErrorCtor({ code: code ?? ERROR_CODES.VALIDATION_FAILED, message });
}

@Injectable()
export class FinanceDepthService {
  constructor(
    @Inject(DATABASE) private readonly database: Database,
    private readonly audit: AuditService,
  ) {}

  private async documentStatus(tx: Database, tenantId: string): Promise<'POSTED' | 'DRAFT'> {
    const [row] = await tx.select({ voucherReviewMode: tenant.voucherReviewMode }).from(tenant).where(eq(tenant.id, tenantId)).limit(1);
    return row?.voucherReviewMode === 'REVIEW' ? 'DRAFT' : 'POSTED';
  }

  private async periodOpen(tx: Database, tenantId: string, period: string, bookId: string | null) {
    await assertOpenPeriod(tx, tenantId, periodEndDate(period), bookId);
  }

  // ── 期末外币调汇 ──────────────────────────────────────────────────────────

  /** 事务内计算外币重估，供 preview 与 create 复用（避免 PGlite 单连接嵌套事务）。 */
  private async computeFxRevaluationTx(tx: Database, tenantId: string, period: string, bookId: string | null, closingRates?: Record<string, string>) {
    const dates = { from: periodStartDate(period), to: periodEndDate(period) };
    await ensureDefaultAccounts(tx, tenantId, bookId);
      const rows = await tx
        .select({
          accountId: journalLine.accountId,
          accountCode: ledgerAccount.accountCode,
          accountName: ledgerAccount.accountName,
          currency: journalLine.currency,
          balance: sql<string>`coalesce(sum(${journalLine.debit} - ${journalLine.credit}), 0)::text`,
          originalBalance: sql<string>`coalesce(sum(coalesce(${journalLine.originalDebit}, ${journalLine.debit}) - coalesce(${journalLine.originalCredit}, ${journalLine.credit})), 0)::text`,
        })
        .from(journalLine)
        .innerJoin(journalEntry, and(
          eq(journalEntry.id, journalLine.entryId),
          eq(journalEntry.tenantId, tenantId),
          eq(journalEntry.status, 'POSTED'),
        ))
        .innerJoin(ledgerAccount, and(eq(ledgerAccount.id, journalLine.accountId), eq(ledgerAccount.tenantId, tenantId)))
        .where(and(
          eq(journalLine.tenantId, tenantId),
          legalEntityCond(journalEntry.legalEntityId, bookId),
          sql`${journalEntry.voucherDate} <= ${dates.to}::date`,
          sql`${journalLine.currency} <> 'CNY'`,
        ))
        .groupBy(journalLine.accountId, ledgerAccount.accountCode, ledgerAccount.accountName, journalLine.currency);

      const rates = await tx.select().from(exchangeRate).where(eq(exchangeRate.tenantId, tenantId));
      const items = rows
        .filter((r) => FinanceDepthService.MONETARY_ACCOUNT_PREFIXES.some((p) => r.accountCode.startsWith(p)))
        .filter((r) => !new Dec(r.originalBalance).isZero())
        .map((r) => {
          const closing = closingRates?.[r.currency] ?? [...rates]
            .filter((x) => x.currency === r.currency && x.effectiveDate <= dates.to)
            .sort((a, b) => b.effectiveDate.localeCompare(a.effectiveDate))[0]?.rate;
          const rate = closing ? new Dec(closing) : null;
          const foreign = new Dec(r.originalBalance);
          const book = new Dec(r.balance);
          const revalued = rate ? foreign.mul(rate) : book;
          const adjustment = revalued.minus(book);
          return {
            accountId: r.accountId,
            accountCode: r.accountCode,
            accountName: r.accountName,
            currency: r.currency,
            foreignBalance: money(foreign),
            bookBalance: money(book),
            closingRate: rate?.toFixed(8) ?? null,
            revaluedAmount: money(revalued),
            adjustment: money(adjustment),
          };
        })
        .filter((i) => i.closingRate !== null);
      const totalGainLoss = items.reduce((acc, i) => acc.plus(i.adjustment), ZERO);
      return { period, legalEntityId: bookId, items, totalGainLoss: money(totalGainLoss) };
  }

  async previewFxRevaluation(tenantId: string, period: string, bookId: string | null, closingRates?: Record<string, string>) {
    return withTenant(this.database, tenantId, async (tx) => this.computeFxRevaluationTx(tx, tenantId, period, bookId, closingRates));
  }

  async createFxRevaluation(
    tenantId: string, actorId: string, period: string, bookId: string | null,
    closingRates: Record<string, string> | undefined, note: string, meta: Meta,
  ) {
    return withTenant(this.database, tenantId, async (tx) => {
      await this.periodOpen(tx, tenantId, period, bookId);
      const [exists] = await tx.select().from(fxRevaluation)
        .where(and(eq(fxRevaluation.tenantId, tenantId), legalEntityCond(fxRevaluation.legalEntityId, bookId), eq(fxRevaluation.period, period)));
      if (exists) fail(409, '该期间已存在外币调汇单');
      const preview = await this.computeFxRevaluationTx(tx, tenantId, period, bookId, closingRates);
      if (!preview.items.length) fail(400, '该期间无需要重估的外币货币性余额');
      const voucherDate = periodEndDate(period);
      const total = new Dec(preview.totalGainLoss);
      const lines = preview.items.filter((i) => !new Dec(i.adjustment).isZero()).map((i) => {
        const adj = new Dec(i.adjustment);
        return {
          accountCode: i.accountCode,
          summary: `外币调汇 ${i.currency} @ ${i.closingRate}`,
          debit: adj.gt(0) ? money(adj) : undefined,
          credit: adj.lt(0) ? money(adj.abs()) : undefined,
        };
      });
      let entryId: string | null = null;
      if (lines.length) {
        const balanceLine = {
          accountCode: FX_REVALUATION_CODE,
          summary: `期末汇兑损益 ${period}`,
          debit: total.lt(0) ? money(total.abs()) : undefined,
          credit: total.gt(0) ? money(total) : undefined,
        };
        entryId = await postAutoJournal(tx, tenantId, bookId, {
          voucherDate, description: `期末外币调汇 ${period}${note ? `：${note}` : ''}`,
          sourceType: FX_REVALUATION_SOURCE, createdBy: actorId,
          lines: [...lines.filter((l) => l.debit || l.credit), ...(balanceLine.debit || balanceLine.credit ? [balanceLine] : [])],
        });
      }
      const docStatus = await this.documentStatus(tx, tenantId);
      const [head] = await tx.insert(fxRevaluation).values({
        tenantId, legalEntityId: bookId, period, status: docStatus,
        totalGainLoss: money(total), journalEntryId: entryId, createdBy: actorId,
        ...(docStatus === 'POSTED' ? { postedAt: new Date(), postedBy: actorId } : {}),
      }).returning();
      await tx.insert(fxRevaluationLine).values(preview.items.map((i) => ({
        tenantId, revaluationId: head.id, accountId: i.accountId, currency: i.currency,
        foreignBalance: i.foreignBalance, bookBalance: i.bookBalance, closingRate: i.closingRate ?? '1',
        revaluedAmount: i.revaluedAmount, adjustment: i.adjustment,
      })));
      await this.audit.record(tx, {
        tenantId, userId: actorId, action: 'finance.fx_revaluation.create', resourceType: 'fx_revaluation',
        resourceId: head.id, payload: { period, totalGainLoss: money(total), journalEntryId: entryId }, ...meta,
      });
      return { ...head, lines: preview.items };
    });
  }

  async listFxRevaluations(tenantId: string, bookId: string | null) {
    return withTenant(this.database, tenantId, async (tx) => {
      const heads = await tx.select().from(fxRevaluation)
        .where(and(eq(fxRevaluation.tenantId, tenantId), legalEntityCond(fxRevaluation.legalEntityId, bookId)))
        .orderBy(desc(fxRevaluation.period));
      const lines = heads.length
        ? await tx.select().from(fxRevaluationLine).where(and(eq(fxRevaluationLine.tenantId, tenantId), inArray(fxRevaluationLine.revaluationId, heads.map((h) => h.id))))
        : [];
      return heads.map((h) => ({ ...h, lines: lines.filter((l) => l.revaluationId === h.id) }));
    });
  }

  /**
   * 货币性/非货币性项目划分用于两个层次：
   * - 本单位外币交易期末调汇（createFxRevaluation）：仅货币性项目重估，差额计入当期汇兑损益 6603；
   * - 境外经营外币报表折算（translatedTrialBalance）：资产负债按期末汇率、利润表按交易日汇率，折算差额统一计入 OCI 4002。
   */
  static readonly MONETARY_ACCOUNT_PREFIXES = ['1001', '1002', '1012', '1122', '1123', '1221', '1231', '2202', '2203', '2211', '2221', '2222', '2241', '2501'];
  static readonly OCI_ACCOUNT_CODE = '4002';

  /** 外币报表折算：区分货币性/非货币性项目汇率，折算差额统一计入其他综合收益（4002），不重复计入当期损益。 */
  async translatedTrialBalance(tenantId: string, period: string, targetCurrency: string, bookId: string | null, historicalRates?: Record<string, string>) {
    const target = targetCurrency.toUpperCase();
    const end = periodEndDate(period);
    return withTenant(this.database, tenantId, async (tx) => {
      await ensureDefaultAccounts(tx, tenantId, bookId);
      const rates = await tx.select().from(exchangeRate).where(and(eq(exchangeRate.tenantId, tenantId), sql`${exchangeRate.effectiveDate} <= ${end}::date`));
      const latest = (currency: string) => rates.filter((r) => r.currency === currency).sort((a, b) => b.effectiveDate.localeCompare(a.effectiveDate))[0]?.rate ?? null;
      const baseRate = target === 'CNY' ? '1' : latest(target);
      if (!baseRate) fail(400, `未找到 ${target} 在 ${end} 的汇率`);
      const rows = await tx
        .select({
          accountCode: ledgerAccount.accountCode,
          accountName: ledgerAccount.accountName,
          accountType: ledgerAccount.accountType,
          currency: journalLine.currency,
          debit: sql<string>`coalesce(sum(${journalLine.debit}), 0)::text`,
          credit: sql<string>`coalesce(sum(${journalLine.credit}), 0)::text`,
          originalDebit: sql<string>`coalesce(sum(coalesce(${journalLine.originalDebit}, ${journalLine.debit})), 0)::text`,
          originalCredit: sql<string>`coalesce(sum(coalesce(${journalLine.originalCredit}, ${journalLine.credit})), 0)::text`,
        })
        .from(journalLine)
        .innerJoin(journalEntry, and(eq(journalEntry.id, journalLine.entryId), eq(journalEntry.tenantId, tenantId), eq(journalEntry.status, 'POSTED')))
        .innerJoin(ledgerAccount, and(eq(ledgerAccount.id, journalLine.accountId), eq(ledgerAccount.tenantId, tenantId)))
        .where(and(
          eq(journalLine.tenantId, tenantId), legalEntityCond(journalEntry.legalEntityId, bookId),
          sql`to_char(${journalEntry.voucherDate}, 'YYYY-MM') <= ${period}`,
          eq(journalEntry.status, 'POSTED'),
        ))
        .groupBy(ledgerAccount.accountCode, ledgerAccount.accountName, ledgerAccount.accountType, journalLine.currency);
      const items = rows.map((r) => {
        const rate = r.currency === target ? '1' : latest(r.currency);
        if (!rate) fail(400, `未找到 ${r.currency} 在 ${end} 的汇率`);
        const closingCross = new Dec(rate).div(baseRate);
        const monetary = FinanceDepthService.MONETARY_ACCOUNT_PREFIXES.some((p) => r.accountCode.startsWith(p));
        // 默认按 CAS 19 现行汇率法：资产负债表全部项目按期末汇率折算；显式传入 historicalRates 时非货币性项目按历史汇率。
        const historical = !monetary && historicalRates?.[r.currency];
        const effectiveCross = historical ? new Dec(historical).div(baseRate) : closingCross;
        const originalBalance = new Dec(r.originalDebit).minus(r.originalCredit);
        const baseBalance = new Dec(r.debit).minus(r.credit);
        const translated = originalBalance.mul(effectiveCross);
        const translationDifference = translated.minus(baseBalance.div(baseRate));
        return {
          accountCode: r.accountCode, accountName: r.accountName, accountType: r.accountType,
          currency: r.currency, classification: monetary ? 'MONETARY' : 'NON_MONETARY',
          exchangeRate: effectiveCross.toFixed(8), closingRate: closingCross.toFixed(8),
          originalBalance: money(originalBalance), baseBalance: money(baseBalance),
          translatedBalance: money(translated), translationDifference: money(translationDifference),
          ociImpact: money(translationDifference),
        };
      });
      const totalOciImpact = items.reduce((a, i) => a.plus(i.ociImpact), ZERO);
      return {
        period, targetCurrency: target, targetRate: baseRate,
        monetaryPolicy: '本单位期末调汇仅重估货币性项目，差额计入当期汇兑损益（6603）；境外经营报表折算默认采用期末即期汇率，差额计入其他综合收益（4002），可用 historicalRates 指定非货币性项目历史汇率',
        ociAccountCode: FinanceDepthService.OCI_ACCOUNT_CODE,
        totalOciImpact: money(totalOciImpact),
        items,
      };
    });
  }

  // ── 全面预算：明细 / 调整 / 执行对比 / 超支预警 ──────────────────────────

  async saveBudgetLines(tenantId: string, actorId: string, budgetId: string, lines: { lineNo: number; departmentId?: string | null; accountCode?: string | null; category?: string; annualAmount: string; remark?: string | null }[], meta: Meta) {
    if (!lines.length) fail(400, '预算明细不能为空');
    const total = lines.reduce((acc, l) => acc.plus(l.annualAmount), ZERO);
    return withTenant(this.database, tenantId, async (tx) => {
      const [budgetRow] = await tx.select().from(budget)
        .where(and(eq(budget.tenantId, tenantId), eq(budget.id, budgetId))).for('update');
      if (!budgetRow) fail(404, '预算不存在', ERROR_CODES.SYSTEM_NOT_FOUND);
      if (budgetRow.status !== 'DRAFT') fail(400, '仅草稿预算可修改明细');
      await tx.delete(budgetLine).where(and(eq(budgetLine.tenantId, tenantId), eq(budgetLine.budgetId, budgetId)));
      await tx.insert(budgetLine).values(lines.map((l, idx) => ({
        tenantId, legalEntityId: budgetRow.legalEntityId, budgetId, lineNo: l.lineNo || idx + 1,
        departmentId: l.departmentId ?? null, accountCode: l.accountCode ?? null,
        category: l.category ?? '其他', annualAmount: money(l.annualAmount), remark: l.remark ?? null,
      })));
      await tx.update(budget).set({ totalAmount: money(total), updatedAt: new Date() }).where(eq(budget.id, budgetId));
      await this.audit.record(tx, {
        tenantId, userId: actorId, action: 'finance.budget.lines.save', resourceType: 'budget', resourceId: budgetId,
        payload: { lineCount: lines.length, totalAmount: money(total) }, ...meta,
      });
      return { budgetId, lineCount: lines.length, totalAmount: money(total) };
    });
  }

  async listBudgetLines(tenantId: string, budgetId: string) {
    return withTenant(this.database, tenantId, async (tx) => tx.select().from(budgetLine)
      .where(and(eq(budgetLine.tenantId, tenantId), eq(budgetLine.budgetId, budgetId)))
      .orderBy(budgetLine.lineNo));
  }

  async adjustBudget(tenantId: string, actorId: string, budgetId: string, input: { changeAmount: string; reason: string; adjustmentDate: string }, meta: Meta) {
    const change = new Dec(input.changeAmount);
    if (change.isZero()) fail(400, '调整金额不能为 0');
    if (!input.reason?.trim()) fail(400, '请填写调整原因');
    return withTenant(this.database, tenantId, async (tx) => {
      const [row] = await tx.select().from(budget)
        .where(and(eq(budget.tenantId, tenantId), eq(budget.id, budgetId))).for('update');
      if (!row) fail(404, '预算不存在', ERROR_CODES.SYSTEM_NOT_FOUND);
      if (row.status !== 'ACTIVE') fail(400, '仅生效中的预算可调整');
      const after = new Dec(row.totalAmount).plus(change);
      if (after.lt(row.usedAmount)) fail(400, '调整后预算总额不能低于已占用金额');
      const adjustmentNo = await nextDocumentNo(tx, tenantId, 'BUDGET_ADJUSTMENT', 'BA');
      const [adj] = await tx.insert(budgetAdjustment).values({
        tenantId, legalEntityId: row.legalEntityId, budgetId, adjustmentNo, adjustmentDate: input.adjustmentDate,
        beforeAmount: money(row.totalAmount), changeAmount: money(change), afterAmount: money(after),
        reason: input.reason.trim().slice(0, 500), createdBy: actorId,
      }).returning();
      await tx.update(budget).set({ totalAmount: money(after), updatedAt: new Date() }).where(eq(budget.id, budgetId));
      await this.audit.record(tx, {
        tenantId, userId: actorId, action: 'finance.budget.adjust', resourceType: 'budget', resourceId: budgetId,
        payload: { adjustmentNo, changeAmount: money(change), afterAmount: money(after) }, ...meta,
      });
      return adj;
    });
  }

  async listBudgetAdjustments(tenantId: string, budgetId: string) {
    return withTenant(this.database, tenantId, async (tx) => tx.select().from(budgetAdjustment)
      .where(and(eq(budgetAdjustment.tenantId, tenantId), eq(budgetAdjustment.budgetId, budgetId)))
      .orderBy(desc(budgetAdjustment.createdAt)));
  }

  /** 预算执行对比：按期间汇总已过账费用类凭证行（按部门/科目）+ 采购占用，输出执行率与超支预警。 */
  async budgetExecution(tenantId: string, fiscalYear: number, bookId: string | null) {
    return withTenant(this.database, tenantId, async (tx) => {
      const budgets = await tx.select().from(budget).where(and(
        eq(budget.tenantId, tenantId), legalEntityCond(budget.legalEntityId, bookId), eq(budget.fiscalYear, fiscalYear),
      ));
      if (!budgets.length) return { fiscalYear, items: [], overBudgetCount: 0 };
      const budgetIds = budgets.map((b) => b.id);
      const [lines, occupations, expenses] = await Promise.all([
        tx.select().from(budgetLine).where(and(eq(budgetLine.tenantId, tenantId), inArray(budgetLine.budgetId, budgetIds))),
        tx.select().from(budgetOccupation).where(and(eq(budgetOccupation.tenantId, tenantId), inArray(budgetOccupation.budgetId, budgetIds), eq(budgetOccupation.status, 'OCCUPIED'))),
        tx.select({
          departmentId: journalLine.departmentId,
          accountCode: ledgerAccount.accountCode,
          debit: sql<string>`coalesce(sum(${journalLine.debit} - ${journalLine.credit}), 0)::text`,
        }).from(journalLine)
          .innerJoin(journalEntry, and(eq(journalEntry.id, journalLine.entryId), eq(journalEntry.tenantId, tenantId), eq(journalEntry.status, 'POSTED')))
          .innerJoin(ledgerAccount, and(eq(ledgerAccount.id, journalLine.accountId), eq(ledgerAccount.tenantId, tenantId)))
          .where(and(
            eq(journalLine.tenantId, tenantId), legalEntityCond(journalEntry.legalEntityId, bookId),
            sql`${journalEntry.voucherDate} >= ${`${fiscalYear}-01-01`}::date`,
            sql`${journalEntry.voucherDate} <= ${`${fiscalYear}-12-31`}::date`,
            inArray(ledgerAccount.accountType, ['EXPENSE']),
          ))
          .groupBy(journalLine.departmentId, ledgerAccount.accountCode),
      ]);
      const items = budgets.map((b) => {
        const occupied = occupations.filter((o) => o.budgetId === b.id).reduce((acc, o) => acc.plus(o.amount), ZERO);
        const posted = expenses.reduce((acc, e) => {
          const matchLine = lines.some((l) => l.budgetId === b.id
            && (!l.accountCode || l.accountCode === e.accountCode)
            && (!l.departmentId || l.departmentId === e.departmentId));
          return matchLine ? acc.plus(e.debit) : acc;
        }, ZERO);
        const executed = occupied.plus(posted);
        const total = new Dec(b.totalAmount);
        const executionRate = total.gt(0) ? executed.div(total).mul(100).toDecimalPlaces(2, Dec.ROUND_HALF_UP).toFixed(2) : '0.00';
        const remaining = total.minus(executed);
        return {
          id: b.id, budgetCode: b.budgetCode, budgetName: b.budgetName, fiscalYear: b.fiscalYear, status: b.status,
          totalAmount: money(total), occupiedAmount: money(occupied), postedExpense: money(posted),
          executedAmount: money(executed), remainingAmount: money(remaining),
          executionRate, overBudget: remaining.lt(0), warning: remaining.lte(0) || total.gt(0) && executed.div(total).gte(0.9),
          lineCount: lines.filter((l) => l.budgetId === b.id).length,
        };
      });
      return { fiscalYear, items, overBudgetCount: items.filter((i) => i.overBudget).length };
    });
  }

  // ── 坏账准备与催收 ───────────────────────────────────────────────────────

  /** 账龄分桶与计提比例（可覆盖）：0-30 0%、31-60 5%、61-90 10%、91-180 20%、181-365 50%、365+ 100%。 */
  static readonly DEFAULT_BAD_DEBT_RATES: Record<string, string> = {
    '0-30': '0', '31-60': '0.05', '61-90': '0.1', '91-180': '0.2', '181-365': '0.5', '365+': '1',
  };

  static ageBucket(days: number): string {
    if (days <= 30) return '0-30';
    if (days <= 60) return '31-60';
    if (days <= 90) return '61-90';
    if (days <= 180) return '91-180';
    if (days <= 365) return '181-365';
    return '365+';
  }

  private async computeReceivableAgingTx(tx: Database, tenantId: string, asOfDate: string, bookId: string | null) {
    const orders = await tx.select({
        id: salesOrder.id, documentNo: salesOrder.documentNo, businessDate: salesOrder.businessDate,
        totalAmount: salesOrder.totalAmount, customerId: salesOrder.customerId,
        partyName: customer.customerName,
      }).from(salesOrder)
        .leftJoin(customer, and(eq(customer.tenantId, tenantId), eq(customer.id, salesOrder.customerId)))
        .where(and(
          eq(salesOrder.tenantId, tenantId), legalEntityCond(salesOrder.legalEntityId, bookId),
          inArray(salesOrder.status, ['APPROVED', 'COMPLETED']),
          sql`${salesOrder.businessDate} <= ${asOfDate}::date`,
        ));
      const [payments, settlements] = await Promise.all([
        tx.select({ sourceId: financePayment.sourceId, amount: financePayment.amount }).from(financePayment)
          .where(and(eq(financePayment.tenantId, tenantId), eq(financePayment.sourceType, 'SALES_ORDER'), eq(financePayment.status, 'APPROVED'))),
        tx.select({ sourceId: financeSettlementLine.sourceId, amount: financeSettlementLine.amount }).from(financeSettlementLine)
          .innerJoin(financeSettlement, and(eq(financeSettlement.id, financeSettlementLine.settlementId), eq(financeSettlement.status, 'POSTED')))
          .where(and(eq(financeSettlementLine.tenantId, tenantId), eq(financeSettlementLine.sourceType, 'SALES_ORDER'))),
      ]);
      const asOf = new Date(`${asOfDate}T00:00:00Z`).getTime();
      const items = orders.map((o) => {
        const paid = payments.filter((p) => p.sourceId === o.id).reduce((a, p) => a.plus(p.amount), ZERO);
        const settled = settlements.filter((s) => s.sourceId === o.id).reduce((a, s) => a.plus(s.amount), ZERO);
        const outstanding = new Dec(o.totalAmount).minus(paid).minus(settled);
        const ageDays = Math.max(0, Math.floor((asOf - new Date(`${o.businessDate}T00:00:00Z`).getTime()) / 86400000));
        return {
          sourceId: o.id, sourceNo: o.documentNo, customerId: o.customerId, partyName: o.partyName,
          businessDate: o.businessDate, outstandingAmount: money(outstanding.gt(0) ? outstanding : ZERO),
          ageDays, bucket: FinanceDepthService.ageBucket(ageDays),
        };
      }).filter((i) => new Dec(i.outstandingAmount).gt(0));
      const buckets = Object.keys(FinanceDepthService.DEFAULT_BAD_DEBT_RATES).map((bucket) => ({
        bucket, rate: FinanceDepthService.DEFAULT_BAD_DEBT_RATES[bucket],
        amount: money(items.filter((i) => i.bucket === bucket).reduce((a, i) => a.plus(i.outstandingAmount), ZERO)),
      }));
    return { asOfDate, buckets, items, totalOutstanding: money(items.reduce((a, i) => a.plus(i.outstandingAmount), ZERO)) };
  }

  async receivableAging(tenantId: string, asOfDate: string, bookId: string | null) {
    return withTenant(this.database, tenantId, async (tx) => this.computeReceivableAgingTx(tx, tenantId, asOfDate, bookId));
  }

  async createBadDebtProvision(
    tenantId: string, actorId: string, period: string, bookId: string | null,
    rates: Record<string, string> | undefined, note: string, meta: Meta,
  ) {
    const effectiveRates = { ...FinanceDepthService.DEFAULT_BAD_DEBT_RATES, ...(rates ?? {}) };
    return withTenant(this.database, tenantId, async (tx) => {
      await this.periodOpen(tx, tenantId, period, bookId);
      const [exists] = await tx.select().from(badDebtProvision)
        .where(and(eq(badDebtProvision.tenantId, tenantId), legalEntityCond(badDebtProvision.legalEntityId, bookId), eq(badDebtProvision.period, period)));
      if (exists) fail(409, '该期间已存在坏账计提单');
      const aging = await this.computeReceivableAgingTx(tx, tenantId, periodEndDate(period), bookId);
      const lines = aging.items.map((i) => {
        const rate = new Dec(effectiveRates[i.bucket] ?? '0');
        return { ...i, provisionRate: money(rate), provisionAmount: money(new Dec(i.outstandingAmount).mul(rate)) };
      });
      const [prior] = await tx.select({ total: sql<string>`coalesce(sum(${badDebtProvisionLine.provisionAmount}), 0)::text` })
        .from(badDebtProvisionLine)
        .innerJoin(badDebtProvision, and(eq(badDebtProvision.id, badDebtProvisionLine.provisionId), eq(badDebtProvision.status, 'POSTED')))
        .where(and(eq(badDebtProvision.tenantId, tenantId), legalEntityCond(badDebtProvision.legalEntityId, bookId), sql`${badDebtProvision.period} < ${period}`));
      const targetBalance = lines.reduce((a, l) => a.plus(l.provisionAmount), ZERO);
      const delta = targetBalance.minus(prior?.total ?? '0');
      let entryId: string | null = null;
      if (!delta.isZero()) {
        entryId = await postAutoJournal(tx, tenantId, bookId, {
          voucherDate: periodEndDate(period),
          description: `坏账准备计提 ${period}${note ? `：${note}` : ''}`,
          sourceType: BAD_DEBT_PROVISION_SOURCE, createdBy: actorId,
          lines: delta.gt(0)
            ? [
                { accountCode: BAD_DEBT_EXPENSE_CODE, summary: '信用减值损失', debit: money(delta) },
                { accountCode: BAD_DEBT_PROVISION_CODE, summary: '坏账准备', credit: money(delta) },
              ]
            : [
                { accountCode: BAD_DEBT_PROVISION_CODE, summary: '冲回坏账准备', debit: money(delta.abs()) },
                { accountCode: BAD_DEBT_EXPENSE_CODE, summary: '冲回信用减值损失', credit: money(delta.abs()) },
              ],
        });
      }
      const provisionNo = await nextDocumentNo(tx, tenantId, 'BAD_DEBT_PROVISION', 'BDP');
      const docStatus = await this.documentStatus(tx, tenantId);
      const [head] = await tx.insert(badDebtProvision).values({
        tenantId, legalEntityId: bookId, period, provisionNo, status: docStatus,
        totalProvision: money(targetBalance), journalEntryId: entryId,
        createdBy: actorId,
        ...(docStatus === 'POSTED' ? { postedAt: new Date(), postedBy: actorId } : {}),
      }).returning();
      await tx.insert(badDebtProvisionLine).values(lines.map((l) => ({
        tenantId, provisionId: head.id, sourceType: 'SALES_ORDER', sourceId: l.sourceId, sourceNo: l.sourceNo,
        partyName: l.partyName, outstandingAmount: l.outstandingAmount, ageDays: l.ageDays, bucket: l.bucket,
        provisionRate: l.provisionRate, provisionAmount: l.provisionAmount,
      })));
      await this.audit.record(tx, {
        tenantId, userId: actorId, action: 'finance.bad_debt_provision.create', resourceType: 'bad_debt_provision',
        resourceId: head.id, payload: { period, totalProvision: money(targetBalance), delta: money(delta), journalEntryId: entryId }, ...meta,
      });
      return { ...head, delta: money(delta), lines };
    });
  }

  async listBadDebtProvisions(tenantId: string, bookId: string | null) {
    return withTenant(this.database, tenantId, async (tx) => tx.select().from(badDebtProvision)
      .where(and(eq(badDebtProvision.tenantId, tenantId), legalEntityCond(badDebtProvision.legalEntityId, bookId)))
      .orderBy(desc(badDebtProvision.period)));
  }

  async createCollectionTask(
    tenantId: string, actorId: string, bookId: string | null,
    input: { sourceId?: string | null; sourceNo?: string | null; customerName?: string | null; outstandingAmount: string; ageDays?: number; ownerName?: string | null; nextFollowUpDate?: string | null; note?: string | null },
    meta: Meta,
  ) {
    return withTenant(this.database, tenantId, async (tx) => {
      const taskNo = await nextDocumentNo(tx, tenantId, 'COLLECTION_TASK', 'CT');
      const [row] = await tx.insert(collectionTask).values({
        tenantId, legalEntityId: bookId, taskNo, sourceId: input.sourceId ?? null, sourceNo: input.sourceNo ?? null,
        customerName: input.customerName ?? null, outstandingAmount: money(input.outstandingAmount),
        ageDays: input.ageDays ?? 0, status: 'OPEN', ownerName: input.ownerName ?? null,
        nextFollowUpDate: input.nextFollowUpDate ?? null, note: input.note ?? null, createdBy: actorId,
      }).returning();
      await this.audit.record(tx, {
        tenantId, userId: actorId, action: 'finance.collection_task.create', resourceType: 'collection_task',
        resourceId: row.id, payload: { taskNo }, ...meta,
      });
      return row;
    });
  }

  async listCollectionTasks(tenantId: string, bookId: string | null, status?: string) {
    return withTenant(this.database, tenantId, async (tx) => {
      const tasks = await tx.select().from(collectionTask).where(and(
        eq(collectionTask.tenantId, tenantId), legalEntityCond(collectionTask.legalEntityId, bookId),
        status && status !== 'ALL' ? eq(collectionTask.status, status) : undefined,
      )).orderBy(desc(collectionTask.createdAt));
      const records = tasks.length
        ? await tx.select().from(collectionRecord).where(and(eq(collectionRecord.tenantId, tenantId), inArray(collectionRecord.taskId, tasks.map((t) => t.id))))
        : [];
      return tasks.map((t) => ({ ...t, records: records.filter((r) => r.taskId === t.id) }));
    });
  }

  async addCollectionRecord(tenantId: string, actorId: string, taskId: string, input: { content: string; actionDate: string; promisedAmount?: string; promisedDate?: string | null; status?: string }, meta: Meta) {
    return withTenant(this.database, tenantId, async (tx) => {
      const [task] = await tx.select().from(collectionTask)
        .where(and(eq(collectionTask.tenantId, tenantId), eq(collectionTask.id, taskId))).for('update');
      if (!task) fail(404, '催收任务不存在', ERROR_CODES.SYSTEM_NOT_FOUND);
      const [row] = await tx.insert(collectionRecord).values({
        tenantId, taskId, actionDate: input.actionDate, content: input.content.trim().slice(0, 500),
        promisedAmount: money(input.promisedAmount ?? '0'), promisedDate: input.promisedDate ?? null, createdBy: actorId,
      }).returning();
      const nextStatus = input.status ?? (new Dec(input.promisedAmount ?? '0').gt(0) ? 'PROMISED' : task.status);
      await tx.update(collectionTask).set({ status: nextStatus, updatedAt: new Date() }).where(eq(collectionTask.id, taskId));
      await this.audit.record(tx, {
        tenantId, userId: actorId, action: 'finance.collection_record.create', resourceType: 'collection_task',
        resourceId: taskId, payload: { status: nextStatus, promisedAmount: row.promisedAmount }, ...meta,
      });
      return { ...row, status: nextStatus };
    });
  }

  // ── 标准成本 / 成本中心 / 利润中心 ───────────────────────────────────────

  async upsertStandardCost(
    tenantId: string, actorId: string, bookId: string | null,
    input: { materialId: string; period: string; standardUnitCost: string; materialCost?: string; laborCost?: string; overheadCost?: string },
    meta: Meta,
  ) {
    const materialCost = new Dec(input.materialCost ?? input.standardUnitCost);
    const laborCost = new Dec(input.laborCost ?? '0');
    const overheadCost = new Dec(input.overheadCost ?? '0');
    const unitCost = new Dec(input.standardUnitCost);
    if (unitCost.lte(0) || materialCost.lt(0) || laborCost.lt(0) || overheadCost.lt(0)) fail(400, '标准成本必须大于 0');
    if (!materialCost.plus(laborCost).plus(overheadCost).eq(unitCost)) fail(400, '材料+人工+制造费用须等于标准单位成本');
    return withTenant(this.database, tenantId, async (tx) => {
      const [mat] = await tx.select({ id: material.id }).from(material).where(and(eq(material.tenantId, tenantId), eq(material.id, input.materialId)));
      if (!mat) fail(404, '物料不存在', ERROR_CODES.SYSTEM_NOT_FOUND);
      const [existing] = await tx.select().from(standardCost).where(and(
        eq(standardCost.tenantId, tenantId), legalEntityCond(standardCost.legalEntityId, bookId),
        eq(standardCost.materialId, input.materialId), eq(standardCost.period, input.period),
      ));
      if (existing) {
        if (existing.status !== 'ACTIVE') fail(400, '已停用版本不可修改');
        const [row] = await tx.update(standardCost).set({
          standardUnitCost: money(unitCost), materialCost: money(materialCost),
          laborCost: money(laborCost), overheadCost: money(overheadCost),
          version: existing.version + 1, updatedAt: new Date(),
        }).where(eq(standardCost.id, existing.id)).returning();
        return row;
      }
      const [row] = await tx.insert(standardCost).values({
        tenantId, legalEntityId: bookId, materialId: input.materialId, period: input.period,
        standardUnitCost: money(unitCost), materialCost: money(materialCost),
        laborCost: money(laborCost), overheadCost: money(overheadCost), createdBy: actorId,
      }).returning();
      await this.audit.record(tx, {
        tenantId, userId: actorId, action: 'finance.standard_cost.upsert', resourceType: 'standard_cost',
        resourceId: row.id, payload: { materialId: input.materialId, period: input.period, standardUnitCost: money(unitCost) }, ...meta,
      });
      return row;
    });
  }

  /** 标准成本差异分析：按已完工/在制工单比较实际单位成本与生效标准成本。 */
  async costVariance(tenantId: string, period: string, bookId: string | null) {
    return withTenant(this.database, tenantId, async (tx) => {
      const orders = await tx.select().from(productionOrder).where(and(
        eq(productionOrder.tenantId, tenantId), legalEntityCond(productionOrder.legalEntityId, bookId),
        sql`coalesce(${productionOrder.completedAt}, ${productionOrder.createdAt}) >= ${`${period}-01`}::date`,
        sql`coalesce(${productionOrder.completedAt}, ${productionOrder.createdAt}) < ${`${Number(period.slice(0, 4)) + (Number(period.slice(5, 7)) === 12 ? 1 : 0)}-${String(Number(period.slice(5, 7)) % 12 + 1).padStart(2, '0')}-01`}::date`,
        sql`${productionOrder.completedQty} > 0`,
      ));
      const standards = await tx.select().from(standardCost).where(and(
        eq(standardCost.tenantId, tenantId), legalEntityCond(standardCost.legalEntityId, bookId),
        eq(standardCost.status, 'ACTIVE'), sql`${standardCost.period} <= ${period}`,
      ));
      const mats = await tx.select({ id: material.id, materialName: material.materialName, standardPrice: material.standardPrice })
        .from(material).where(eq(material.tenantId, tenantId));
      const matMap = new Map(mats.map((m) => [m.id, m]));
      const items = orders.map((o) => {
        const actualTotal = new Dec(o.materialCost).plus(o.laborCost).plus(o.overheadCost).plus(o.reworkCost);
        const qty = new Dec(o.completedQty ?? '0');
        const actualUnit = qty.gt(0) ? actualTotal.div(qty) : ZERO;
        const candidates = standards.filter((s) => (o.materialId && s.materialId === o.materialId) || (!o.materialId && matMap.get(s.materialId)?.materialName === o.productName))
          .sort((a, b) => b.period.localeCompare(a.period));
        const stdUnit = candidates[0] ? new Dec(candidates[0].standardUnitCost) : new Dec(matMap.get(o.materialId ?? '')?.standardPrice ?? '0');
        const diffUnit = actualUnit.minus(stdUnit);
        const diffTotal = diffUnit.mul(qty);
        return {
          productionOrderId: o.id, productionNo: o.productionNo, productName: o.productName,
          completedQty: money(qty), actualTotalCost: money(actualTotal), actualUnitCost: money(actualUnit),
          standardUnitCost: money(stdUnit), standardTotalCost: money(stdUnit.mul(qty)),
          unitVariance: money(diffUnit), totalVariance: money(diffTotal), favorable: diffTotal.lte(0),
          hasStandard: candidates.length > 0 || Boolean(o.materialId && matMap.get(o.materialId)?.standardPrice),
        };
      });
      return {
        period, items,
        totalVariance: money(items.reduce((a, i) => a.plus(i.totalVariance), ZERO)),
      };
    });
  }

  async createCostCenter(tenantId: string, actorId: string, bookId: string | null, input: { centerCode: string; centerName: string; centerType?: string; managerName?: string; remark?: string }, meta: Meta) {
    try {
      return await withTenant(this.database, tenantId, async (tx) => {
        const [row] = await tx.insert(costCenter).values({
          tenantId, legalEntityId: bookId, centerCode: input.centerCode, centerName: input.centerName,
          centerType: input.centerType ?? 'PRODUCTION', managerName: input.managerName ?? null, remark: input.remark ?? null,
        }).returning();
        await this.audit.record(tx, { tenantId, userId: actorId, action: 'finance.cost_center.create', resourceType: 'cost_center', resourceId: row.id, payload: { centerCode: row.centerCode }, ...meta });
        return row;
      });
    } catch (err) {
      if (isUniqueViolation(err)) fail(409, '成本中心编码已存在', ERROR_CODES.CONFLICT_DUPLICATE);
      throw err;
    }
  }

  async listCostCenters(tenantId: string, bookId: string | null) {
    return withTenant(this.database, tenantId, async (tx) => tx.select().from(costCenter)
      .where(and(eq(costCenter.tenantId, tenantId), legalEntityCond(costCenter.legalEntityId, bookId)))
      .orderBy(costCenter.centerCode));
  }

  async createProfitCenter(tenantId: string, actorId: string, bookId: string | null, input: { centerCode: string; centerName: string; managerName?: string; remark?: string }, meta: Meta) {
    try {
      return await withTenant(this.database, tenantId, async (tx) => {
        const [row] = await tx.insert(profitCenter).values({
          tenantId, legalEntityId: bookId, centerCode: input.centerCode, centerName: input.centerName,
          managerName: input.managerName ?? null, remark: input.remark ?? null,
        }).returning();
        await this.audit.record(tx, { tenantId, userId: actorId, action: 'finance.profit_center.create', resourceType: 'profit_center', resourceId: row.id, payload: { centerCode: row.centerCode }, ...meta });
        return row;
      });
    } catch (err) {
      if (isUniqueViolation(err)) fail(409, '利润中心编码已存在', ERROR_CODES.CONFLICT_DUPLICATE);
      throw err;
    }
  }

  async listProfitCenters(tenantId: string, bookId: string | null) {
    return withTenant(this.database, tenantId, async (tx) => tx.select().from(profitCenter)
      .where(and(eq(profitCenter.tenantId, tenantId), legalEntityCond(profitCenter.legalEntityId, bookId)))
      .orderBy(profitCenter.centerCode));
  }

  /** 科目挂成本/利润中心。 */
  async assignAccountCenters(tenantId: string, actorId: string, accountId: string, input: { costCenterId?: string | null; profitCenterId?: string | null }, meta: Meta) {
    return withTenant(this.database, tenantId, async (tx) => {
      const [account] = await tx.select().from(ledgerAccount).where(and(eq(ledgerAccount.tenantId, tenantId), eq(ledgerAccount.id, accountId)));
      if (!account) fail(404, '科目不存在', ERROR_CODES.SYSTEM_NOT_FOUND);
      if (input.costCenterId) {
        const [c] = await tx.select({ id: costCenter.id }).from(costCenter).where(and(eq(costCenter.tenantId, tenantId), eq(costCenter.id, input.costCenterId)));
        if (!c) fail(400, '成本中心不存在');
      }
      if (input.profitCenterId) {
        const [p] = await tx.select({ id: profitCenter.id }).from(profitCenter).where(and(eq(profitCenter.tenantId, tenantId), eq(profitCenter.id, input.profitCenterId)));
        if (!p) fail(400, '利润中心不存在');
      }
      const [row] = await tx.update(ledgerAccount).set({
        costCenterId: input.costCenterId ?? null, profitCenterId: input.profitCenterId ?? null, updatedAt: new Date(),
      }).where(eq(ledgerAccount.id, accountId)).returning();
      await this.audit.record(tx, { tenantId, userId: actorId, action: 'finance.account.assign_centers', resourceType: 'ledger_account', resourceId: accountId, payload: input, ...meta });
      return row;
    });
  }

  /** 企业所得税常见纳税调整规则建议（按账载科目发生额推导，实际申报以主管税务机关口径为准）。 */
  async suggestTaxAdjustments(tenantId: string, fiscalYear: string, bookId: string | null, revenueAmount?: string) {
    const start = `${fiscalYear}-01-01`;
    const end = `${fiscalYear}-12-31`;
    const rows = await withTenant(this.database, tenantId, async (tx) => tx
      .select({
        accountCode: ledgerAccount.accountCode,
        accountName: ledgerAccount.accountName,
        amount: sql<string>`coalesce(sum(${journalLine.debit} - ${journalLine.credit}), 0)::text`,
      })
      .from(journalLine)
      .innerJoin(journalEntry, and(eq(journalEntry.id, journalLine.entryId), eq(journalEntry.tenantId, tenantId), eq(journalEntry.status, 'POSTED')))
      .innerJoin(ledgerAccount, and(eq(ledgerAccount.id, journalLine.accountId), eq(ledgerAccount.tenantId, tenantId)))
      .where(and(
        eq(journalLine.tenantId, tenantId), legalEntityCond(journalEntry.legalEntityId, bookId),
        sql`${journalEntry.voucherDate} >= ${start}::date`, sql`${journalEntry.voucherDate} <= ${end}::date`,
      ))
      .groupBy(ledgerAccount.accountCode, ledgerAccount.accountName));
    const amountOf = (code: string) => rows.filter((r) => r.accountCode === code).reduce((a, r) => a.plus(r.amount), ZERO);
    const rev = revenueAmount ? new Dec(revenueAmount) : amountOf('6001');
    const salesRevenue = rev.gt(0) ? rev : ZERO;
    const entertainment = amountOf('660201');
    const advertising = amountOf('660202');
    const welfare = amountOf('221101');
    const rnd = amountOf('660203');
    const suggestions: Record<string, { accountCode: string; category: 'ADD' | 'DEDUCT'; amount: string; reason: string }> = {};
    if (entertainment.gt(0)) {
      const cap = Dec.min(entertainment.mul('0.6'), salesRevenue.mul('0.005'));
      const add = entertainment.minus(cap);
      if (add.gt(0)) suggestions.entertainment = {
        accountCode: '660201', category: 'ADD', amount: money(add),
        reason: '业务招待费按发生额 60% 与销售收入 5‰ 孰低扣除，超出部分纳税调增',
      };
    }
    if (advertising.gt(0)) {
      const cap = salesRevenue.mul('0.15');
      const add = advertising.minus(cap);
      if (add.gt(0)) suggestions.advertising = {
        accountCode: '660202', category: 'ADD', amount: money(add),
        reason: '广告费和业务宣传费一般不超过销售收入 15%，超出部分调增（可结转以后年度）',
      };
    }
    if (welfare.gt(0)) {
      const cap = amountOf('2211').mul('0.14');
      const add = welfare.minus(cap);
      if (add.gt(0)) suggestions.welfare = {
        accountCode: '221101', category: 'ADD', amount: money(add),
        reason: '职工福利费不超过工资薪金总额 14%，超出部分纳税调增',
      };
    }
    if (rnd.gt(0)) suggestions.rnd = {
      accountCode: '660203', category: 'DEDUCT', amount: money(rnd),
      reason: '研发费用按实际发生额 100% 加计扣除，具体归集范围与行业限制以税收政策为准',
    };
    return {
      fiscalYear, revenueBase: money(salesRevenue),
      items: Object.values(suggestions),
      disclaimer: '规则建议基于常用中国企业所得税口径，不替代税务师申报复核；需在科目表中细分 660201/660202/660203/221101 才能生成对应建议',
    };
  }

  /** 责任中心报表：按费用科目绑定的成本中心 / 利润中心汇总当期发生额。 */
  async responsibilityReport(tenantId: string, period: string, bookId: string | null) {
    return withTenant(this.database, tenantId, async (tx) => {
      const [centers, pcenters, rows] = await Promise.all([
        tx.select().from(costCenter).where(and(eq(costCenter.tenantId, tenantId), legalEntityCond(costCenter.legalEntityId, bookId))).orderBy(costCenter.centerCode),
        tx.select().from(profitCenter).where(and(eq(profitCenter.tenantId, tenantId), legalEntityCond(profitCenter.legalEntityId, bookId))).orderBy(profitCenter.centerCode),
        tx.select({
          costCenterId: ledgerAccount.costCenterId, profitCenterId: ledgerAccount.profitCenterId,
          accountType: ledgerAccount.accountType,
          amount: sql<string>`coalesce(sum(${journalLine.debit} - ${journalLine.credit}), 0)::text`,
        }).from(journalLine)
          .innerJoin(journalEntry, and(eq(journalEntry.id, journalLine.entryId), eq(journalEntry.tenantId, tenantId), eq(journalEntry.status, 'POSTED')))
          .innerJoin(ledgerAccount, and(eq(ledgerAccount.id, journalLine.accountId), eq(ledgerAccount.tenantId, tenantId)))
          .where(and(
            eq(journalLine.tenantId, tenantId), legalEntityCond(journalEntry.legalEntityId, bookId),
            sql`to_char(${journalEntry.voucherDate}, 'YYYY-MM') = ${period}`,
          ))
          .groupBy(ledgerAccount.costCenterId, ledgerAccount.profitCenterId, ledgerAccount.accountType),
      ]);
      const sum = (predicate: (r: (typeof rows)[number]) => boolean, sign: number) =>
        money(rows.filter(predicate).reduce((a, r) => a.plus(new Dec(r.amount).mul(sign)), ZERO));
      return {
        period,
        costCenters: centers.map((c) => ({ ...c, expenseAmount: sum((r) => r.costCenterId === c.id && r.accountType === 'EXPENSE', 1) })),
        profitCenters: pcenters.map((p) => ({
          ...p,
          revenueAmount: sum((r) => r.profitCenterId === p.id && r.accountType === 'REVENUE', 1),
          expenseAmount: sum((r) => r.profitCenterId === p.id && r.accountType === 'EXPENSE', 1),
        })),
        unassignedExpense: sum((r) => !r.costCenterId && !r.profitCenterId && r.accountType === 'EXPENSE', 1),
      };
    });
  }

  // ── 所得税汇算 / 纳税调整 / 进项转出 / 附加税 ────────────────────────────

  async createIncomeTaxSettlement(
    tenantId: string, actorId: string, bookId: string | null,
    input: { fiscalYear: string; taxRate?: string; prepaidTax?: string; adjustments?: { itemName: string; category: 'ADD' | 'DEDUCT'; amount: string; reason?: string }[] },
    meta: Meta,
  ) {
    const rate = new Dec(input.taxRate ?? '0.25');
    if (rate.lt(0) || rate.gt(1)) fail(400, '所得税税率应在 0–1 之间');
    return withTenant(this.database, tenantId, async (tx) => {
      const [exists] = await tx.select().from(incomeTaxSettlement).where(and(
        eq(incomeTaxSettlement.tenantId, tenantId), legalEntityCond(incomeTaxSettlement.legalEntityId, bookId),
        eq(incomeTaxSettlement.fiscalYear, input.fiscalYear),
      ));
      if (exists) fail(409, '该年度已存在所得税汇算清缴单');
      const [profitRow] = await tx.select({
        amount: sql<string>`coalesce(sum(${journalLine.debit} - ${journalLine.credit}), 0)::text`,
      }).from(journalLine)
        .innerJoin(journalEntry, and(eq(journalEntry.id, journalLine.entryId), eq(journalEntry.tenantId, tenantId), eq(journalEntry.status, 'POSTED')))
        .innerJoin(ledgerAccount, and(eq(ledgerAccount.id, journalLine.accountId), eq(ledgerAccount.tenantId, tenantId)))
        .where(and(
          eq(journalLine.tenantId, tenantId), legalEntityCond(journalEntry.legalEntityId, bookId),
          sql`${journalEntry.voucherDate} >= ${`${input.fiscalYear}-01-01`}::date`,
          sql`${journalEntry.voucherDate} <= ${`${input.fiscalYear}-12-31`}::date`,
          inArray(ledgerAccount.accountType, ['REVENUE', 'EXPENSE']),
        ));
      const accountingProfit = new Dec(profitRow?.amount ?? '0').neg();
      const adjustments = input.adjustments ?? [];
      const add = adjustments.filter((a) => a.category === 'ADD').reduce((s, a) => s.plus(a.amount), ZERO);
      const deduct = adjustments.filter((a) => a.category === 'DEDUCT').reduce((s, a) => s.plus(a.amount), ZERO);
      const taxableIncome = accountingProfit.plus(add).minus(deduct);
      const taxPayable = taxableIncome.gt(0) ? taxableIncome.mul(rate) : ZERO;
      const prepaid = new Dec(input.prepaidTax ?? '0');
      const payable = taxPayable.minus(prepaid);
      const settlementNo = await nextDocumentNo(tx, tenantId, 'INCOME_TAX_SETTLEMENT', 'ITS');
      let entryId: string | null = null;
      if (!payable.isZero()) {
        entryId = await postAutoJournal(tx, tenantId, bookId, {
          voucherDate: `${input.fiscalYear}-12-31`,
          description: `${input.fiscalYear} 年度所得税汇算清缴`,
          sourceType: INCOME_TAX_SOURCE, createdBy: actorId,
          lines: payable.gt(0)
            ? [
                { accountCode: INCOME_TAX_EXPENSE_CODE, summary: '所得税费用', debit: money(payable) },
                { accountCode: INCOME_TAX_CODE, summary: '应交所得税', credit: money(payable) },
              ]
            : [
                { accountCode: INCOME_TAX_CODE, summary: '退回多缴所得税', debit: money(payable.abs()) },
                { accountCode: INCOME_TAX_EXPENSE_CODE, summary: '冲回所得税费用', credit: money(payable.abs()) },
              ],
        });
      }
      const docStatus = await this.documentStatus(tx, tenantId);
      const [head] = await tx.insert(incomeTaxSettlement).values({
        tenantId, legalEntityId: bookId, fiscalYear: input.fiscalYear, settlementNo,
        accountingProfit: money(accountingProfit), taxAdjustmentAdd: money(add), taxAdjustmentDeduct: money(deduct),
        taxableIncome: money(taxableIncome), taxRate: money(rate), taxPayable: money(taxPayable),
        prepaidTax: money(prepaid), payableAmount: money(payable), status: docStatus,
        journalEntryId: entryId, createdBy: actorId,
        ...(docStatus === 'POSTED' ? { postedAt: new Date(), postedBy: actorId } : {}),
      }).returning();
      if (adjustments.length) {
        await tx.insert(taxAdjustmentItem).values(adjustments.map((a) => ({
          tenantId, settlementId: head.id, itemName: a.itemName, category: a.category,
          amount: money(a.amount), reason: a.reason ?? null,
        })));
      }
      await this.audit.record(tx, {
        tenantId, userId: actorId, action: 'finance.income_tax_settlement.create', resourceType: 'income_tax_settlement',
        resourceId: head.id, payload: { fiscalYear: input.fiscalYear, taxableIncome: money(taxableIncome), payableAmount: money(payable) }, ...meta,
      });
      return head;
    });
  }

  async listIncomeTaxSettlements(tenantId: string, bookId: string | null) {
    return withTenant(this.database, tenantId, async (tx) => {
      const heads = await tx.select().from(incomeTaxSettlement)
        .where(and(eq(incomeTaxSettlement.tenantId, tenantId), legalEntityCond(incomeTaxSettlement.legalEntityId, bookId)))
        .orderBy(desc(incomeTaxSettlement.fiscalYear));
      const items = heads.length
        ? await tx.select().from(taxAdjustmentItem).where(and(eq(taxAdjustmentItem.tenantId, tenantId), inArray(taxAdjustmentItem.settlementId, heads.map((h) => h.id))))
        : [];
      return heads.map((h) => ({ ...h, adjustments: items.filter((i) => i.settlementId === h.id) }));
    });
  }

  async createInputTaxTransfer(
    tenantId: string, actorId: string, bookId: string | null,
    input: { period: string; amount: string; reason: string },
    meta: Meta,
  ) {
    const amount = new Dec(input.amount);
    if (amount.lte(0)) fail(400, '转出金额必须大于 0');
    return withTenant(this.database, tenantId, async (tx) => {
      await this.periodOpen(tx, tenantId, input.period, bookId);
      const voucherDate = periodEndDate(input.period);
      const entryId = await postAutoJournal(tx, tenantId, bookId, {
        voucherDate, description: `进项税额转出 ${input.period}：${input.reason}`,
        sourceType: INPUT_TAX_TRANSFER_SOURCE, createdBy: actorId,
        lines: [
          { accountCode: SURCHARGE_EXPENSE_CODE, summary: '进项税额转出', debit: money(amount) },
          { accountCode: INPUT_TAX_TRANSFER_CODE, summary: '应交税费—应交增值税（进项税额转出）', credit: money(amount) },
        ],
      });
      const transferNo = await nextDocumentNo(tx, tenantId, 'INPUT_TAX_TRANSFER', 'ITT');
      const [row] = await tx.insert(inputTaxTransfer).values({
        tenantId, legalEntityId: bookId, period: input.period, transferNo, amount: money(amount),
        reason: input.reason.trim().slice(0, 500), journalEntryId: entryId, createdBy: actorId,
      }).returning();
      await this.audit.record(tx, {
        tenantId, userId: actorId, action: 'finance.input_tax_transfer.create', resourceType: 'input_tax_transfer',
        resourceId: row.id, payload: { period: input.period, amount: money(amount) }, ...meta,
      });
      return row;
    });
  }

  async listInputTaxTransfers(tenantId: string, bookId: string | null) {
    return withTenant(this.database, tenantId, async (tx) => tx.select().from(inputTaxTransfer)
      .where(and(eq(inputTaxTransfer.tenantId, tenantId), legalEntityCond(inputTaxTransfer.legalEntityId, bookId)))
      .orderBy(desc(inputTaxTransfer.createdAt)));
  }

  async calculateTaxSurcharge(
    tenantId: string, actorId: string, bookId: string | null,
    input: { period: string; vatPayable?: string; cityTaxRate?: string; educationRate?: string; localEducationRate?: string },
    meta: Meta,
  ) {
    return withTenant(this.database, tenantId, async (tx) => {
      await this.periodOpen(tx, tenantId, input.period, bookId);
      const [exists] = await tx.select().from(taxSurcharge).where(and(
        eq(taxSurcharge.tenantId, tenantId), legalEntityCond(taxSurcharge.legalEntityId, bookId), eq(taxSurcharge.period, input.period),
      ));
      if (exists) fail(409, '该期间已计算附加税');
      let vat = input.vatPayable ? new Dec(input.vatPayable) : null;
      if (!vat) {
        const [filing] = await tx.select().from(taxFiling).where(and(
          eq(taxFiling.tenantId, tenantId), legalEntityCond(taxFiling.legalEntityId, bookId), eq(taxFiling.period, input.period),
        ));
        vat = filing ? new Dec(filing.payableTax) : ZERO;
      }
      if (vat.lt(0)) fail(400, '增值税应纳税额不能为负数');
      const cityRate = new Dec(input.cityTaxRate ?? '0.07');
      const eduRate = new Dec(input.educationRate ?? '0.03');
      const localEduRate = new Dec(input.localEducationRate ?? '0.02');
      const cityTax = vat.mul(cityRate);
      const educationTax = vat.mul(eduRate);
      const localEducationTax = vat.mul(localEduRate);
      const total = cityTax.plus(educationTax).plus(localEducationTax);
      const calculationNo = await nextDocumentNo(tx, tenantId, 'TAX_SURCHARGE', 'TS');
      let entryId: string | null = null;
      if (total.gt(0)) {
        entryId = await postAutoJournal(tx, tenantId, bookId, {
          voucherDate: periodEndDate(input.period), description: `计提税金及附加 ${input.period}`,
          sourceType: SURCHARGE_SOURCE, createdBy: actorId,
          lines: [
            { accountCode: SURCHARGE_EXPENSE_CODE, summary: '城建税/教育费附加/地方教育附加', debit: money(total) },
            { accountCode: INPUT_TAX_TRANSFER_CODE, summary: '应交税费', credit: money(total) },
          ],
        });
      }
      const docStatus = await this.documentStatus(tx, tenantId);
      const [row] = await tx.insert(taxSurcharge).values({
        tenantId, legalEntityId: bookId, period: input.period, calculationNo,
        vatPayable: money(vat), cityTaxRate: money(cityRate), educationRate: money(eduRate),
        localEducationRate: money(localEduRate), cityTax: money(cityTax), educationTax: money(educationTax),
        localEducationTax: money(localEducationTax), totalAmount: money(total), status: docStatus,
        journalEntryId: entryId, createdBy: actorId,
        ...(docStatus === 'POSTED' ? { postedAt: new Date(), postedBy: actorId } : {}),
      }).returning();
      await this.audit.record(tx, {
        tenantId, userId: actorId, action: 'finance.tax_surcharge.create', resourceType: 'tax_surcharge',
        resourceId: row.id, payload: { period: input.period, totalAmount: money(total) }, ...meta,
      });
      return row;
    });
  }

  async listTaxSurcharges(tenantId: string, bookId: string | null) {
    return withTenant(this.database, tenantId, async (tx) => tx.select().from(taxSurcharge)
      .where(and(eq(taxSurcharge.tenantId, tenantId), legalEntityCond(taxSurcharge.legalEntityId, bookId)))
      .orderBy(desc(taxSurcharge.period)));
  }

  // ── 财务报表深化 ─────────────────────────────────────────────────────────

  /** 所有者权益变动表：按期间拆解实收资本/资本公积/本年利润/未分配利润的期初、增减与期末。 */
  async statementOfChangesInEquity(tenantId: string, fiscalYear: string, bookId: string | null) {
    return withTenant(this.database, tenantId, async (tx) => {
      const rows = await tx
        .select({
          accountCode: ledgerAccount.accountCode,
          accountName: ledgerAccount.accountName,
          opening: sql<string>`coalesce(sum(${journalLine.debit} - ${journalLine.credit}) filter (where ${journalEntry.voucherDate} < ${`${fiscalYear}-01-01`}::date), 0)::text`,
          debit: sql<string>`coalesce(sum(${journalLine.debit}) filter (where to_char(${journalEntry.voucherDate}, 'YYYY') = ${fiscalYear}), 0)::text`,
          credit: sql<string>`coalesce(sum(${journalLine.credit}) filter (where to_char(${journalEntry.voucherDate}, 'YYYY') = ${fiscalYear}), 0)::text`,
          incomeDebit: sql<string>`coalesce(sum(${journalLine.debit}) filter (where ${ledgerAccount.accountType} = 'REVENUE' and to_char(${journalEntry.voucherDate}, 'YYYY') = ${fiscalYear}), 0)::text`,
          incomeCredit: sql<string>`coalesce(sum(${journalLine.credit}) filter (where ${ledgerAccount.accountType} = 'REVENUE' and to_char(${journalEntry.voucherDate}, 'YYYY') = ${fiscalYear}), 0)::text`,
          expenseDebit: sql<string>`coalesce(sum(${journalLine.debit}) filter (where ${ledgerAccount.accountType} = 'EXPENSE' and to_char(${journalEntry.voucherDate}, 'YYYY') = ${fiscalYear}), 0)::text`,
          expenseCredit: sql<string>`coalesce(sum(${journalLine.credit}) filter (where ${ledgerAccount.accountType} = 'EXPENSE' and to_char(${journalEntry.voucherDate}, 'YYYY') = ${fiscalYear}), 0)::text`,
        })
        .from(journalLine)
        .innerJoin(journalEntry, and(eq(journalEntry.id, journalLine.entryId), eq(journalEntry.tenantId, tenantId), eq(journalEntry.status, 'POSTED')))
        .innerJoin(ledgerAccount, and(eq(ledgerAccount.id, journalLine.accountId), eq(ledgerAccount.tenantId, tenantId)))
        .where(and(
          eq(journalLine.tenantId, tenantId), legalEntityCond(journalEntry.legalEntityId, bookId),
          sql`${journalEntry.voucherDate} <= ${`${fiscalYear}-12-31`}::date`,
        ))
        .groupBy(ledgerAccount.accountCode, ledgerAccount.accountName)
        .orderBy(ledgerAccount.accountCode);
      const currentProfit = rows.reduce((acc, r) => acc
        .plus(new Dec(r.incomeCredit)).minus(new Dec(r.incomeDebit))
        .minus(new Dec(r.expenseDebit)).plus(new Dec(r.expenseCredit)), ZERO);
      const items = rows.filter((r) => r.accountCode.startsWith('4')).map((r) => {
        const opening = new Dec(r.opening);
        const increase = new Dec(r.credit);
        const decrease = new Dec(r.debit);
        const closing = opening.minus(increase).plus(decrease);
        return {
          accountCode: r.accountCode, accountName: r.accountName,
          openingBalance: money(opening), increaseAmount: money(increase), decreaseAmount: money(decrease),
          closingBalance: money(closing),
        };
      });
      return {
        fiscalYear, items,
        currentYearProfit: money(currentProfit),
        totalOpeningEquity: money(items.reduce((a, i) => a.plus(i.openingBalance), ZERO)),
        totalClosingEquity: money(items.reduce((a, i) => a.plus(i.closingBalance), ZERO).plus(currentProfit)),
      };
    });
  }

  /** 间接法现金流量表：净利润 + 非现金/非经营调整项 → 经营活动现金流量净额。 */
  async indirectCashFlow(tenantId: string, period: string, bookId: string | null) {
    return withTenant(this.database, tenantId, async (tx) => {
      const rows = await tx
        .select({
          accountCode: ledgerAccount.accountCode,
          accountName: ledgerAccount.accountName,
          accountType: ledgerAccount.accountType,
          debit: sql<string>`coalesce(sum(${journalLine.debit}), 0)::text`,
          credit: sql<string>`coalesce(sum(${journalLine.credit}), 0)::text`,
        })
        .from(journalLine)
        .innerJoin(journalEntry, and(eq(journalEntry.id, journalLine.entryId), eq(journalEntry.tenantId, tenantId), eq(journalEntry.status, 'POSTED')))
        .innerJoin(ledgerAccount, and(eq(ledgerAccount.id, journalLine.accountId), eq(ledgerAccount.tenantId, tenantId)))
        .where(and(
          eq(journalLine.tenantId, tenantId), legalEntityCond(journalEntry.legalEntityId, bookId),
          sql`to_char(${journalEntry.voucherDate}, 'YYYY-MM') = ${period}`,
        ))
        .groupBy(ledgerAccount.accountCode, ledgerAccount.accountName, ledgerAccount.accountType);
      const balance = (code: string) => {
        const r = rows.find((x) => x.accountCode === code);
        return r ? new Dec(r.debit).minus(r.credit) : ZERO;
      };
      const netProfit = rows
        .filter((r) => r.accountType === 'REVENUE' || r.accountType === 'EXPENSE')
        .reduce((acc, r) => acc.plus(new Dec(r.credit)).minus(new Dec(r.debit)), ZERO);
      const depreciation = balance('1602').neg();
      const impairment = balance('1604').neg().plus(balance('1221').neg());
      const financialExpense = balance('6603');
      const investmentIncome = rows.filter((r) => r.accountCode.startsWith('6111')).reduce((a, r) => a.minus(new Dec(r.credit)).plus(new Dec(r.debit)), ZERO);
      const operatingAdjustments = depreciation.plus(impairment).plus(financialExpense).plus(investmentIncome);
      const netOperatingCashFlow = netProfit.plus(operatingAdjustments);
      const items = [
        { item: '净利润', amount: money(netProfit) },
        { item: '加：资产减值准备与信用减值损失', amount: money(impairment) },
        { item: '加：固定资产折旧', amount: money(depreciation) },
        { item: '加：财务费用（汇兑损益等）', amount: money(financialExpense) },
        { item: '减：投资收益', amount: money(investmentIncome) },
        { item: '经营活动产生的现金流量净额（间接法）', amount: money(netOperatingCashFlow) },
      ];
      return { period, items, netProfit: money(netProfit), operatingAdjustments: money(operatingAdjustments), netOperatingCashFlow: money(netOperatingCashFlow) };
    });
  }

  async listStandardCosts(tenantId: string, bookId: string | null) {
    return withTenant(this.database, tenantId, async (tx) => tx.select().from(standardCost)
      .where(and(eq(standardCost.tenantId, tenantId), legalEntityCond(standardCost.legalEntityId, bookId)))
      .orderBy(desc(standardCost.period), desc(standardCost.version)));
  }
}

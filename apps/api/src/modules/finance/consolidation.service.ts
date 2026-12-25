import { BadRequestException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { and, asc, eq, inArray, sql, type SQL } from 'drizzle-orm';
import { Decimal } from 'decimal.js';
import { accountingPeriodSchema, consolidationEliminationCreateSchema, ERROR_CODES } from '@nexus/shared';
import type { ConsolidationEliminationCreateInput } from '@nexus/shared';
import { t } from '../../common/i18n';
import { parseOrThrow } from '../../common/zod';
import type { Database } from '../../db/client';
import { consolidationElimination, journalEntry, journalLine, ledgerAccount, legalEntity } from '../../db/schema';
import { withTenant } from '../../db/tenant-tx';
import { AuditService } from '../platform/audit.service';
import { DATABASE } from '../platform/database.token';
import { CARRY_FORWARD_SOURCE, CASH_ACCOUNT_CODES } from './ledger-posting';

const Dec = Decimal.clone({ precision: 40, rounding: Decimal.ROUND_HALF_UP });

export interface ConsolidationRequestMeta {
  requestId?: string | null;
  clientIp?: string | null;
}

const RECONCILIATION_ACCOUNT_CODES = new Set(['1122', '1123', '1221', '2202', '2203', '2241']);
const RECONCILIATION_ACCOUNT_NAME = /应收|应付|预收|预付/;
const INVESTING_ACCOUNT_CODES = new Set(['1501', '1511', '6301', '6711']);
const INVESTING_ACCOUNT_PREFIXES = ['16', '17'];
const FINANCING_ACCOUNT_CODES = new Set(['2001', '2232', '2501', '2701', '4001', '4002', '4103', '4104']);
type CashFlowActivity = 'operating' | 'investing' | 'financing';
function cashFlowActivity(accountCode: string): CashFlowActivity {
  if (INVESTING_ACCOUNT_CODES.has(accountCode)
    || INVESTING_ACCOUNT_PREFIXES.some((prefix) => accountCode.startsWith(prefix))) return 'investing';
  if (FINANCING_ACCOUNT_CODES.has(accountCode)) return 'financing';
  return 'operating';
}

function isReconciliationAccount(accountCode: string, accountName: string): boolean {
  return RECONCILIATION_ACCOUNT_CODES.has(accountCode) || RECONCILIATION_ACCOUNT_NAME.test(accountName);
}

function periodEndDate(period: string): string {
  const [year, month] = period.split('-').map(Number);
  return new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10);
}

type AccountBalance = {
  accountCode: string;
  accountName: string;
  accountType: string;
  balance: Decimal;
};

type EntityBucket = {
  assets: Decimal;
  liabilities: Decimal;
  equity: Decimal;
  unclosed: Decimal;
  revenue: Decimal;
  expense: Decimal;
};

function emptyBucket(): EntityBucket {
  return {
    assets: new Dec(0),
    liabilities: new Dec(0),
    equity: new Dec(0),
    unclosed: new Dec(0),
    revenue: new Dec(0),
    expense: new Dec(0),
  };
}

@Injectable()
export class ConsolidationService {
  constructor(
    @Inject(DATABASE) private readonly database: Database,
    private readonly audit: AuditService,
  ) {}

  private requirePeriod(periodInput: string | undefined): string {
    if (!periodInput) {
      throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message: t('err.consolidation.periodRequired') });
    }
    return parseOrThrow(accountingPeriodSchema, periodInput);
  }

  private async activeEntities(tx: Database, tenantId: string) {
    return tx
      .select({
        id: legalEntity.id,
        entityCode: legalEntity.entityCode,
        entityName: legalEntity.entityName,
        baseCurrency: legalEntity.baseCurrency,
      })
      .from(legalEntity)
      .where(and(eq(legalEntity.tenantId, tenantId), eq(legalEntity.status, 'ACTIVE')))
      .orderBy(asc(legalEntity.entityCode));
  }

  private async accountNameMap(tx: Database, tenantId: string) {
    const rows = await tx
      .select({ accountCode: ledgerAccount.accountCode, accountName: ledgerAccount.accountName })
      .from(ledgerAccount)
      .where(eq(ledgerAccount.tenantId, tenantId));
    const map = new Map<string, string>();
    for (const row of rows) if (!map.has(row.accountCode)) map.set(row.accountCode, row.accountName);
    return map;
  }

  async listEliminations(tenantId: string, periodInput?: string) {
    const period = periodInput ? parseOrThrow(accountingPeriodSchema, periodInput) : undefined;
    return withTenant(this.database, tenantId, async (tx) => {
      const rows = await tx
        .select()
        .from(consolidationElimination)
        .where(and(
          eq(consolidationElimination.tenantId, tenantId),
          period ? eq(consolidationElimination.period, period) : undefined,
        ))
        .orderBy(asc(consolidationElimination.period), asc(consolidationElimination.createdAt));
      const names = await this.accountNameMap(tx, tenantId);
      return rows.map((row) => ({
        ...row,
        debitAccountName: names.get(row.debitAccountCode) ?? null,
        creditAccountName: names.get(row.creditAccountCode) ?? null,
      }));
    });
  }

  async createElimination(
    tenantId: string,
    actorId: string,
    input: ConsolidationEliminationCreateInput,
    meta: ConsolidationRequestMeta,
  ) {
    const data = parseOrThrow(consolidationEliminationCreateSchema, input);
    const amount = new Dec(data.amount);
    if (amount.lte(0)) {
      throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message: t('err.consolidation.amountRequired') });
    }
    return withTenant(this.database, tenantId, async (tx) => {
      const names = await this.accountNameMap(tx, tenantId);
      const missing = [data.debitAccountCode, data.creditAccountCode].find((code) => !names.has(code));
      if (missing) {
        throw new BadRequestException({
          code: ERROR_CODES.VALIDATION_FAILED,
          message: t('err.consolidation.accountMissing', { code: missing }),
        });
      }
      const [row] = await tx.insert(consolidationElimination).values({
        tenantId,
        period: data.period,
        description: data.description.slice(0, 300),
        debitAccountCode: data.debitAccountCode,
        creditAccountCode: data.creditAccountCode,
        amount: amount.toFixed(6),
        createdBy: actorId,
      }).returning();
      await this.audit.record(tx, {
        tenantId,
        userId: actorId,
        action: 'finance.consolidation.elimination.create',
        resourceType: 'consolidation_elimination',
        resourceId: row.id,
        payload: { period: row.period, description: row.description, debitAccountCode: row.debitAccountCode,
          creditAccountCode: row.creditAccountCode, amount: row.amount },
        ...meta,
      });
      return {
        ...row,
        debitAccountName: names.get(row.debitAccountCode) ?? null,
        creditAccountName: names.get(row.creditAccountCode) ?? null,
      };
    });
  }

  async deleteElimination(tenantId: string, actorId: string, id: string, meta: ConsolidationRequestMeta) {
    return withTenant(this.database, tenantId, async (tx) => {
      const [row] = await tx.select().from(consolidationElimination)
        .where(and(eq(consolidationElimination.tenantId, tenantId), eq(consolidationElimination.id, id)));
      if (!row) {
        throw new NotFoundException({ code: ERROR_CODES.SYSTEM_NOT_FOUND, message: t('err.consolidation.eliminationNotFound') });
      }
      await tx.delete(consolidationElimination)
        .where(and(eq(consolidationElimination.tenantId, tenantId), eq(consolidationElimination.id, id)));
      await this.audit.record(tx, {
        tenantId,
        userId: actorId,
        action: 'finance.consolidation.elimination.delete',
        resourceType: 'consolidation_elimination',
        resourceId: id,
        payload: { period: row.period, description: row.description, amount: row.amount },
        ...meta,
      });
      return { ok: true as const };
    });
  }

  /**
   * 跨法人合并报表：把全部启用法人账套的科目余额按科目编码汇总，
   * 再按期间内的抵销分录调整（借增贷减，与凭证记账方向一致），输出抵销前后合计。
   */
  async report(tenantId: string, periodInput?: string) {
    const period = this.requirePeriod(periodInput);
    return withTenant(this.database, tenantId, async (tx) => {
      const entities = await this.activeEntities(tx, tenantId);
      const eliminations = await tx
        .select()
        .from(consolidationElimination)
        .where(and(eq(consolidationElimination.tenantId, tenantId), eq(consolidationElimination.period, period)))
        .orderBy(asc(consolidationElimination.createdAt));
      const names = await this.accountNameMap(tx, tenantId);
      const eliminationViews = eliminations.map((row) => ({
        ...row,
        debitAccountName: names.get(row.debitAccountCode) ?? null,
        creditAccountName: names.get(row.creditAccountCode) ?? null,
      }));

      const ids = entities.map((e) => e.id);
      const buckets = new Map<string, EntityBucket>();
      for (const e of entities) buckets.set(e.id, emptyBucket());

      if (ids.length === 0) {
        const zero = '0.000000';
        return {
          period,
          asOfDate: periodEndDate(period),
          entities: [],
          preElimination: { totalAssets: zero, totalLiabilities: zero, totalEquity: zero,
            totalRevenue: zero, totalExpense: zero, netProfit: zero, balanced: true },
          eliminations: eliminationViews,
          eliminationCount: eliminationViews.length,
          consolidated: {
            assets: [], totalAssets: zero, liabilities: [], totalLiabilities: zero, equity: [],
            unclosedProfit: zero, totalEquity: zero, totalLiabilitiesAndEquity: zero, balanced: true,
            revenue: [], totalRevenue: zero, expense: [], totalExpense: zero, netProfit: zero,
          },
        };
      }

      const cumulativeRows = await tx
        .select({
          legalEntityId: journalEntry.legalEntityId,
          accountCode: ledgerAccount.accountCode,
          accountName: ledgerAccount.accountName,
          accountType: ledgerAccount.accountType,
          debit: sql<string>`coalesce(sum(${journalLine.debit}), 0)::text`,
          credit: sql<string>`coalesce(sum(${journalLine.credit}), 0)::text`,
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
          inArray(journalEntry.legalEntityId, ids),
          sql`to_char(${journalEntry.voucherDate}, 'YYYY-MM') <= ${period}`,
        ))
        .groupBy(journalEntry.legalEntityId, ledgerAccount.accountCode, ledgerAccount.accountName, ledgerAccount.accountType);

      const pnlRows = await tx
        .select({
          legalEntityId: journalEntry.legalEntityId,
          accountCode: ledgerAccount.accountCode,
          accountName: ledgerAccount.accountName,
          accountType: ledgerAccount.accountType,
          debit: sql<string>`coalesce(sum(${journalLine.debit}), 0)::text`,
          credit: sql<string>`coalesce(sum(${journalLine.credit}), 0)::text`,
        })
        .from(journalLine)
        .innerJoin(journalEntry, and(
          eq(journalEntry.id, journalLine.entryId),
          eq(journalEntry.tenantId, tenantId),
          eq(journalEntry.status, 'POSTED'),
          sql`${journalEntry.sourceType} is distinct from ${CARRY_FORWARD_SOURCE}`,
        ))
        .innerJoin(ledgerAccount, and(eq(ledgerAccount.id, journalLine.accountId), eq(ledgerAccount.tenantId, tenantId)))
        .where(and(
          eq(journalLine.tenantId, tenantId),
          inArray(journalEntry.legalEntityId, ids),
          sql`${ledgerAccount.accountType} in ('REVENUE', 'EXPENSE')`,
          sql`to_char(${journalEntry.voucherDate}, 'YYYY-MM') = ${period}`,
        ))
        .groupBy(journalEntry.legalEntityId, ledgerAccount.accountCode, ledgerAccount.accountName, ledgerAccount.accountType);

      for (const row of cumulativeRows) {
        const bucket = buckets.get(row.legalEntityId!) ?? emptyBucket();
        const balance = new Dec(row.debit).minus(new Dec(row.credit));
        if (row.accountType === 'ASSET') bucket.assets = bucket.assets.plus(balance);
        else if (row.accountType === 'LIABILITY') bucket.liabilities = bucket.liabilities.minus(balance);
        else if (row.accountType === 'EQUITY') bucket.equity = bucket.equity.minus(balance);
        else bucket.unclosed = bucket.unclosed.minus(balance);
      }
      for (const row of pnlRows) {
        const bucket = buckets.get(row.legalEntityId!) ?? emptyBucket();
        const balance = new Dec(row.debit).minus(new Dec(row.credit));
        if (row.accountType === 'REVENUE') bucket.revenue = bucket.revenue.minus(balance);
        else bucket.expense = bucket.expense.plus(balance);
      }

      const entityViews = entities.map((entity) => {
        const b = buckets.get(entity.id)!;
        const totalEquity = b.equity.plus(b.unclosed);
        return {
          legalEntityId: entity.id,
          entityCode: entity.entityCode,
          entityName: entity.entityName,
          baseCurrency: entity.baseCurrency,
          totalAssets: b.assets.toFixed(6),
          totalLiabilities: b.liabilities.toFixed(6),
          totalEquity: totalEquity.toFixed(6),
          totalRevenue: b.revenue.toFixed(6),
          totalExpense: b.expense.toFixed(6),
          netProfit: b.revenue.minus(b.expense).toFixed(6),
          balanced: b.assets.eq(b.liabilities.plus(totalEquity)),
        };
      });

      const preTotals = entityViews.reduce((acc, e) => ({
        totalAssets: acc.totalAssets.plus(e.totalAssets),
        totalLiabilities: acc.totalLiabilities.plus(e.totalLiabilities),
        totalEquity: acc.totalEquity.plus(e.totalEquity),
        totalRevenue: acc.totalRevenue.plus(e.totalRevenue),
        totalExpense: acc.totalExpense.plus(e.totalExpense),
        netProfit: acc.netProfit.plus(e.netProfit),
      }), { totalAssets: new Dec(0), totalLiabilities: new Dec(0), totalEquity: new Dec(0),
        totalRevenue: new Dec(0), totalExpense: new Dec(0), netProfit: new Dec(0) });
      const preElimination = {
        totalAssets: preTotals.totalAssets.toFixed(6),
        totalLiabilities: preTotals.totalLiabilities.toFixed(6),
        totalEquity: preTotals.totalEquity.toFixed(6),
        totalRevenue: preTotals.totalRevenue.toFixed(6),
        totalExpense: preTotals.totalExpense.toFixed(6),
        netProfit: preTotals.netProfit.toFixed(6),
        balanced: preTotals.totalAssets.eq(preTotals.totalLiabilities.plus(preTotals.totalEquity)),
      };

      const combined = new Map<string, AccountBalance>();
      for (const row of cumulativeRows) {
        const balance = new Dec(row.debit).minus(new Dec(row.credit));
        const cur = combined.get(row.accountCode);
        if (cur) cur.balance = cur.balance.plus(balance);
        else combined.set(row.accountCode, {
          accountCode: row.accountCode, accountName: row.accountName,
          accountType: row.accountType, balance,
        });
      }
      const combinedPnl = new Map<string, AccountBalance>();
      for (const row of pnlRows) {
        const balance = new Dec(row.debit).minus(new Dec(row.credit));
        const cur = combinedPnl.get(row.accountCode);
        if (cur) cur.balance = cur.balance.plus(balance);
        else combinedPnl.set(row.accountCode, {
          accountCode: row.accountCode, accountName: row.accountName,
          accountType: row.accountType, balance,
        });
      }
      for (const elimination of eliminations) {
        const amount = new Dec(elimination.amount);
        const debit = combined.get(elimination.debitAccountCode);
        if (debit) debit.balance = debit.balance.plus(amount);
        const credit = combined.get(elimination.creditAccountCode);
        if (credit) credit.balance = credit.balance.minus(amount);
        const debitPnl = combinedPnl.get(elimination.debitAccountCode);
        if (debitPnl) debitPnl.balance = debitPnl.balance.plus(amount);
        const creditPnl = combinedPnl.get(elimination.creditAccountCode);
        if (creditPnl) creditPnl.balance = creditPnl.balance.minus(amount);
      }

      const byCode = (map: Map<string, AccountBalance>) => [...map.values()].sort((a, b) => a.accountCode.localeCompare(b.accountCode));
      const sumAmount = (items: { amount: string }[]) => items.reduce((total, item) => total.plus(item.amount), new Dec(0));

      const assets = byCode(combined)
        .filter((x) => x.accountType === 'ASSET' && !x.balance.isZero())
        .map((x) => ({ accountCode: x.accountCode, accountName: x.accountName, amount: x.balance.toFixed(6) }));
      const liabilities = byCode(combined)
        .filter((x) => x.accountType === 'LIABILITY' && !x.balance.isZero())
        .map((x) => ({ accountCode: x.accountCode, accountName: x.accountName, amount: x.balance.neg().toFixed(6) }));
      const equity = byCode(combined)
        .filter((x) => x.accountType === 'EQUITY' && !x.balance.isZero())
        .map((x) => ({ accountCode: x.accountCode, accountName: x.accountName, amount: x.balance.neg().toFixed(6) }));
      const unclosedProfit = byCode(combined)
        .filter((x) => x.accountType === 'REVENUE' || x.accountType === 'EXPENSE')
        .reduce((total, x) => total.minus(x.balance), new Dec(0));
      const totalAssets = sumAmount(assets);
      const totalLiabilities = sumAmount(liabilities);
      const totalEquity = sumAmount(equity).plus(unclosedProfit);
      const totalLiabilitiesAndEquity = totalLiabilities.plus(totalEquity);

      const revenue = byCode(combinedPnl)
        .filter((x) => x.accountType === 'REVENUE' && !x.balance.isZero())
        .map((x) => ({ accountCode: x.accountCode, accountName: x.accountName, amount: x.balance.neg().toFixed(6) }));
      const expense = byCode(combinedPnl)
        .filter((x) => x.accountType === 'EXPENSE' && !x.balance.isZero())
        .map((x) => ({ accountCode: x.accountCode, accountName: x.accountName, amount: x.balance.toFixed(6) }));
      const totalRevenue = sumAmount(revenue);
      const totalExpense = sumAmount(expense);

      return {
        period,
        asOfDate: periodEndDate(period),
        entities: entityViews,
        preElimination,
        eliminations: eliminationViews,
        eliminationCount: eliminationViews.length,
        consolidated: {
          assets,
          totalAssets: totalAssets.toFixed(6),
          liabilities,
          totalLiabilities: totalLiabilities.toFixed(6),
          equity,
          unclosedProfit: unclosedProfit.toFixed(6),
          totalEquity: totalEquity.toFixed(6),
          totalLiabilitiesAndEquity: totalLiabilitiesAndEquity.toFixed(6),
          balanced: totalAssets.eq(totalLiabilitiesAndEquity),
          revenue,
          totalRevenue: totalRevenue.toFixed(6),
          expense,
          totalExpense: totalExpense.toFixed(6),
          netProfit: totalRevenue.minus(totalExpense).toFixed(6),
        },
      };
    });
  }

  /**
   * 集团内往来对账：按「往来法人」标记的已过账凭证，汇总各法人对另一法人的往来类科目（应收/应付/预收/预付）
   * 借−贷净额；同一对法人的两侧净额应互为相反数（差额为 0 即已对平）。
   */
  async intercompany(tenantId: string, periodInput?: string) {
    const period = this.requirePeriod(periodInput);
    return withTenant(this.database, tenantId, async (tx) => {
      const entities = await this.activeEntities(tx, tenantId);
      const indexById = new Map(entities.map((e, index) => [e.id, index]));
      const entityById = new Map(entities.map((e) => [e.id, e]));
      const ids = entities.map((e) => e.id);

      if (ids.length === 0) {
        return { period, pairs: [], summary: { pairCount: 0, reconciledCount: 0, unreconciledCount: 0, differenceTotal: '0.000000' } };
      }

      const rows = await tx
        .select({
          legalEntityId: journalEntry.legalEntityId,
          counterpartyLegalEntityId: journalEntry.counterpartyLegalEntityId,
          accountCode: ledgerAccount.accountCode,
          accountName: ledgerAccount.accountName,
          debit: sql<string>`coalesce(sum(${journalLine.debit}), 0)::text`,
          credit: sql<string>`coalesce(sum(${journalLine.credit}), 0)::text`,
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
          inArray(journalEntry.legalEntityId, ids),
          sql`${journalEntry.counterpartyLegalEntityId} is not null`,
          sql`to_char(${journalEntry.voucherDate}, 'YYYY-MM') <= ${period}`,
        ))
        .groupBy(journalEntry.legalEntityId, journalEntry.counterpartyLegalEntityId,
          ledgerAccount.accountCode, ledgerAccount.accountName);

      type SideLine = { accountCode: string; accountName: string; amount: Decimal };
      type PairBucket = { aId: string; bId: string; aLines: Map<string, SideLine>; bLines: Map<string, SideLine> };
      const pairMap = new Map<string, PairBucket>();

      for (const row of rows) {
        if (!row.legalEntityId || !row.counterpartyLegalEntityId) continue;
        const selfIndex = indexById.get(row.legalEntityId);
        const otherIndex = indexById.get(row.counterpartyLegalEntityId);
        if (selfIndex === undefined || otherIndex === undefined || selfIndex === otherIndex) continue;
        const [aId, bId] = selfIndex < otherIndex
          ? [row.legalEntityId, row.counterpartyLegalEntityId]
          : [row.counterpartyLegalEntityId, row.legalEntityId];
        const key = `${aId}|${bId}`;
        let bucket = pairMap.get(key);
        if (!bucket) bucket = { aId, bId, aLines: new Map(), bLines: new Map() };
        pairMap.set(key, bucket);
        if (!isReconciliationAccount(row.accountCode, row.accountName)) continue;
        const amount = new Dec(row.debit).minus(new Dec(row.credit));
        const lines = row.legalEntityId === aId ? bucket.aLines : bucket.bLines;
        const cur = lines.get(row.accountCode);
        if (cur) cur.amount = cur.amount.plus(amount);
        else lines.set(row.accountCode, { accountCode: row.accountCode, accountName: row.accountName, amount });
      }

      const toLines = (lines: Map<string, SideLine>) => [...lines.values()]
        .filter((line) => !line.amount.isZero())
        .sort((x, y) => x.accountCode.localeCompare(y.accountCode))
        .map((line) => ({ accountCode: line.accountCode, accountName: line.accountName, amount: line.amount.toFixed(6) }));
      const sumLines = (lines: Map<string, SideLine>) =>
        [...lines.values()].reduce((total, line) => total.plus(line.amount), new Dec(0));

      let differenceTotal = new Dec(0);
      const pairs = [...pairMap.values()]
        .sort((x, y) => (entityById.get(x.aId)!.entityCode).localeCompare(entityById.get(y.aId)!.entityCode)
          || (entityById.get(x.bId)!.entityCode).localeCompare(entityById.get(y.bId)!.entityCode))
        .map((bucket) => {
          const aBalance = sumLines(bucket.aLines);
          const bBalance = sumLines(bucket.bLines);
          const difference = aBalance.plus(bBalance);
          differenceTotal = differenceTotal.plus(difference.abs());
          const a = entityById.get(bucket.aId)!;
          const b = entityById.get(bucket.bId)!;
          return {
            entityA: { id: a.id, entityCode: a.entityCode, entityName: a.entityName },
            entityB: { id: b.id, entityCode: b.entityCode, entityName: b.entityName },
            aBalance: aBalance.toFixed(6),
            bBalance: bBalance.toFixed(6),
            difference: difference.toFixed(6),
            reconciled: difference.isZero(),
            aLines: toLines(bucket.aLines),
            bLines: toLines(bucket.bLines),
          };
        });

      return {
        period,
        pairs,
        summary: {
          pairCount: pairs.length,
          reconciledCount: pairs.filter((p) => p.reconciled).length,
          unreconciledCount: pairs.filter((p) => !p.reconciled).length,
          differenceTotal: differenceTotal.toFixed(6),
        },
      };
    });
  }

  /**
   * 跨法人合并现金流量表：汇总各启用法人账套的直接法现金流量，并按法人列示净额。
   */
  async cashFlow(tenantId: string, periodInput?: string) {
    const period = this.requirePeriod(periodInput);
    return withTenant(this.database, tenantId, async (tx) => {
      const entities = await this.activeEntities(tx, tenantId);
      const ids = entities.map((e) => e.id);
      const zero = '0.000000';
      if (ids.length === 0) {
        return {
          period,
          asOfDate: periodEndDate(period),
          entities: [],
          operating: [], totalOperating: zero,
          investing: [], totalInvesting: zero,
          financing: [], totalFinancing: zero,
          netCashFlow: zero, openingCash: zero, endingCash: zero, reconciled: true,
        };
      }
      const cashCodes = sql.join(CASH_ACCOUNT_CODES.map((code) => sql`${code}`), sql`, `);
      const entryScope = and(
        eq(journalEntry.tenantId, tenantId),
        eq(journalEntry.status, 'POSTED'),
        inArray(journalEntry.legalEntityId, ids),
      );
      const cashBalance = async (dateCond: SQL | undefined) => {
        const [row] = await tx
          .select({ total: sql<string>`coalesce(sum(${journalLine.debit} - ${journalLine.credit}), 0)::text` })
          .from(journalLine)
          .innerJoin(journalEntry, and(eq(journalEntry.id, journalLine.entryId), entryScope))
          .innerJoin(ledgerAccount, and(eq(ledgerAccount.id, journalLine.accountId), eq(ledgerAccount.tenantId, tenantId)))
          .where(and(
            eq(journalLine.tenantId, tenantId),
            sql`${ledgerAccount.accountCode} in (${cashCodes})`,
            dateCond,
          ));
        return new Dec(row?.total ?? '0');
      };
      const openingCash = await cashBalance(sql`to_char(${journalEntry.voucherDate}, 'YYYY-MM') < ${period}`);
      const ledgerCash = await cashBalance(sql`to_char(${journalEntry.voucherDate}, 'YYYY-MM') <= ${period}`);
      const rows = await tx
        .select({
          legalEntityId: journalEntry.legalEntityId,
          accountCode: ledgerAccount.accountCode,
          accountName: ledgerAccount.accountName,
          amount: sql<string>`coalesce(sum(${journalLine.credit} - ${journalLine.debit}), 0)::text`,
        })
        .from(journalLine)
        .innerJoin(journalEntry, and(eq(journalEntry.id, journalLine.entryId), entryScope))
        .innerJoin(ledgerAccount, and(eq(ledgerAccount.id, journalLine.accountId), eq(ledgerAccount.tenantId, tenantId)))
        .where(and(
          eq(journalLine.tenantId, tenantId),
          sql`to_char(${journalEntry.voucherDate}, 'YYYY-MM') = ${period}`,
          sql`not (${ledgerAccount.accountCode} in (${cashCodes}))`,
          sql`exists (
            select 1
            from journal_line cash_line
            join journal_entry cash_entry on cash_entry.id = cash_line.entry_id
            join ledger_account cash_account on cash_account.id = cash_line.account_id
            where cash_line.entry_id = ${journalLine.entryId}
              and cash_entry.tenant_id = ${journalEntry.tenantId}
              and cash_entry.status = 'POSTED'
              and cash_account.tenant_id = ${ledgerAccount.tenantId}
              and cash_account.account_code in (${cashCodes})
          )`,
        ))
        .groupBy(journalEntry.legalEntityId, ledgerAccount.accountCode, ledgerAccount.accountName);

      const buckets: Record<CashFlowActivity, Map<string, { accountCode: string; accountName: string; amount: Decimal }>> = {
        operating: new Map(),
        investing: new Map(),
        financing: new Map(),
      };
      const entityNet = new Map<string, Decimal>();
      for (const row of rows) {
        const amount = new Dec(row.amount);
        if (amount.isZero()) continue;
        const bucket = buckets[cashFlowActivity(row.accountCode)];
        const cur = bucket.get(row.accountCode);
        if (cur) cur.amount = cur.amount.plus(amount);
        else bucket.set(row.accountCode, { accountCode: row.accountCode, accountName: row.accountName, amount });
        if (row.legalEntityId) {
          entityNet.set(row.legalEntityId, (entityNet.get(row.legalEntityId) ?? new Dec(0)).plus(amount));
        }
      }
      const toLines = (bucket: Map<string, { accountCode: string; accountName: string; amount: Decimal }>) =>
        [...bucket.values()].sort((x, y) => x.accountCode.localeCompare(y.accountCode))
          .map((line) => ({ accountCode: line.accountCode, accountName: line.accountName, amount: line.amount.toFixed(6) }));
      const sumBucket = (bucket: Map<string, { accountCode: string; accountName: string; amount: Decimal }>) =>
        [...bucket.values()].reduce((total, line) => total.plus(line.amount), new Dec(0));
      const totalOperating = sumBucket(buckets.operating);
      const totalInvesting = sumBucket(buckets.investing);
      const totalFinancing = sumBucket(buckets.financing);
      const netCashFlow = totalOperating.plus(totalInvesting).plus(totalFinancing);
      const endingCash = openingCash.plus(netCashFlow);

      return {
        period,
        asOfDate: periodEndDate(period),
        entities: entities.map((entity) => ({
          legalEntityId: entity.id,
          entityCode: entity.entityCode,
          entityName: entity.entityName,
          netCashFlow: (entityNet.get(entity.id) ?? new Dec(0)).toFixed(6),
        })),
        operating: toLines(buckets.operating),
        totalOperating: totalOperating.toFixed(6),
        investing: toLines(buckets.investing),
        totalInvesting: totalInvesting.toFixed(6),
        financing: toLines(buckets.financing),
        totalFinancing: totalFinancing.toFixed(6),
        netCashFlow: netCashFlow.toFixed(6),
        openingCash: openingCash.toFixed(6),
        endingCash: endingCash.toFixed(6),
        reconciled: endingCash.toFixed(6) === ledgerCash.toFixed(6),
      };
    });
  }
}

import { BadRequestException, ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { and, asc, desc, eq, ilike, inArray, or, sql } from 'drizzle-orm';
import { Decimal } from 'decimal.js';
import type { JournalEntryCreateInput, LedgerAccountCreateInput, JournalReverseInput } from '@nexus/shared';
import { ERROR_CODES, journalReverseSchema } from '@nexus/shared';
import { nextDocumentNo } from '../../common/document-number';
import type { PageQuery } from '../../common/pagination';
import { isUniqueViolation, parseOrThrow } from '../../common/zod';
import type { Database } from '../../db/client';
import { journalEntry, journalLine, ledgerAccount } from '../../db/schema';
import { withTenant } from '../../db/tenant-tx';
import { AuditService } from '../platform/audit.service';
import { DATABASE } from '../platform/database.token';
import { ensureDefaultAccounts } from './ledger-posting';
import { assertOpenPeriod } from './accounting-period.service';

export interface LedgerRequestMeta {
  requestId?: string | null;
  clientIp?: string | null;
}

const Dec = Decimal.clone({ precision: 40, rounding: Decimal.ROUND_HALF_UP });

function periodEndDate(period: string): string {
  const [year, month] = period.split('-').map(Number);
  return new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10);
}

@Injectable()
export class LedgerService {
  constructor(
    @Inject(DATABASE) private readonly database: Database,
    private readonly audit: AuditService,
  ) {}

  async listAccounts(tenantId: string) {
    return withTenant(this.database, tenantId, async (tx) => {
      await ensureDefaultAccounts(tx, tenantId);
      return tx.select().from(ledgerAccount).where(eq(ledgerAccount.tenantId, tenantId)).orderBy(ledgerAccount.accountCode);
    });
  }

  async createAccount(tenantId: string, actorId: string, input: LedgerAccountCreateInput, meta: LedgerRequestMeta) {
    try {
      return await withTenant(this.database, tenantId, async (tx) => {
        const [row] = await tx
          .insert(ledgerAccount)
          .values({
            tenantId,
            accountCode: input.accountCode,
            accountName: input.accountName,
            accountType: input.accountType,
          })
          .returning();
        await this.audit.record(tx, {
          tenantId,
          userId: actorId,
          action: 'finance.account.create',
          resourceType: 'ledger_account',
          resourceId: row.id,
          payload: { accountCode: row.accountCode, accountName: row.accountName },
          ...meta,
        });
        return row;
      });
    } catch (err) {
      if (isUniqueViolation(err)) {
        throw new ConflictException({ code: ERROR_CODES.CONFLICT_DUPLICATE, message: '会计科目编码已存在' });
      }
      throw err;
    }
  }

  async listJournalEntries(tenantId: string, query: PageQuery & { sourceType?: string }) {
    return withTenant(this.database, tenantId, async (tx) => {
      const conditions = [eq(journalEntry.tenantId, tenantId)];
      if (query.sourceType && query.sourceType !== 'ALL') conditions.push(eq(journalEntry.sourceType, query.sourceType));
      if (query.keyword) {
        conditions.push(
          or(
            ilike(journalEntry.voucherNo, `%${query.keyword}%`),
            ilike(journalEntry.description, `%${query.keyword}%`),
            ilike(journalEntry.sourceNo, `%${query.keyword}%`),
          )!,
        );
      }
      const where = and(...conditions);
      const [countRow] = await tx.select({ count: sql<number>`count(*)::int` }).from(journalEntry).where(where);
      const items = await tx
        .select()
        .from(journalEntry)
        .where(where)
        .orderBy(desc(journalEntry.voucherDate), desc(journalEntry.createdAt))
        .limit(query.size)
        .offset((query.page - 1) * query.size);
      return { items, total: countRow?.count ?? 0, page: query.page, size: query.size };
    });
  }

  async getJournalEntry(tenantId: string, id: string) {
    return withTenant(this.database, tenantId, tx => this.getJournalEntryInTx(tx, tenantId, id));
  }

  async createManualEntry(
    tenantId: string,
    actorId: string,
    legalEntityId: string | null,
    input: JournalEntryCreateInput,
    meta: LedgerRequestMeta,
  ) {
    const lines = input.lines.map((l, idx) => ({
      lineNo: idx + 1,
      accountId: l.accountId,
      summary: l.summary || null,
      debit: new Dec(l.debit ?? '0'),
      credit: new Dec(l.credit ?? '0'),
    }));
    for (const l of lines) {
      if (l.debit.lt(0) || l.credit.lt(0) || (l.debit.gt(0) && l.credit.gt(0)) || (l.debit.eq(0) && l.credit.eq(0))) {
        throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message: '每行须且仅在借方或贷方填写大于 0 的金额' });
      }
    }
    const totalDebit = lines.reduce((acc, l) => acc.plus(l.debit), new Dec(0));
    const totalCredit = lines.reduce((acc, l) => acc.plus(l.credit), new Dec(0));
    if (totalDebit.lte(0) || !totalDebit.eq(totalCredit)) {
      throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message: '凭证借贷必须平衡且金额大于 0' });
    }
    return withTenant(this.database, tenantId, async (tx) => {
      await assertOpenPeriod(tx, tenantId, input.voucherDate);
      const ids = [...new Set(input.lines.map((l) => l.accountId))];
      const accounts = await tx
        .select({ id: ledgerAccount.id })
        .from(ledgerAccount)
        .where(and(eq(ledgerAccount.tenantId, tenantId), inArray(ledgerAccount.id, ids), eq(ledgerAccount.status, 'ACTIVE')));
      if (accounts.length !== ids.length) {
        throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message: '包含不存在的会计科目' });
      }
      const voucherNo = await nextDocumentNo(tx, tenantId, 'JOURNAL_ENTRY', 'JE');
      const [entry] = await tx
        .insert(journalEntry)
        .values({
          tenantId,
          legalEntityId,
          voucherNo,
          voucherDate: input.voucherDate,
          description: input.description.slice(0, 300),
          sourceType: 'MANUAL',
          sourceId: actorId,
          status: 'POSTED',
          totalDebit: totalDebit.toFixed(6),
          totalCredit: totalCredit.toFixed(6),
          createdBy: actorId,
        })
        .returning({ id: journalEntry.id });
      await tx.insert(journalLine).values(
        lines.map((l) => ({
          tenantId,
          entryId: entry.id,
          lineNo: l.lineNo,
          accountId: l.accountId,
          summary: l.summary,
          debit: l.debit.toFixed(6),
          credit: l.credit.toFixed(6),
        })),
      );
      await this.audit.record(tx, {
        tenantId,
        userId: actorId,
        action: 'finance.journal.create',
        resourceType: 'journal_entry',
        resourceId: entry.id,
        payload: { totalDebit: totalDebit.toFixed(6), lines: lines.length },
        ...meta,
      });
      return this.getJournalEntryInTx(tx, tenantId, entry.id);
    });
  }

  async reverseEntry(tenantId: string, actorId: string, id: string, input: JournalReverseInput, meta: LedgerRequestMeta) {
    input = parseOrThrow(journalReverseSchema, input);
    return withTenant(this.database, tenantId, async tx => {
      const [existing] = await tx.select().from(journalEntry)
        .where(and(eq(journalEntry.tenantId, tenantId), eq(journalEntry.id, id)));
      if (!existing) throw new NotFoundException({ code: ERROR_CODES.SYSTEM_NOT_FOUND, message: '凭证不存在' });
      if (input.voucherDate < existing.voucherDate) throw new BadRequestException('冲销日期不能早于原凭证日期');
      await assertOpenPeriod(tx, tenantId, input.voucherDate);
      const [entry] = await tx.select().from(journalEntry)
        .where(and(eq(journalEntry.tenantId, tenantId), eq(journalEntry.id, id))).for('update');
      if (entry.status !== 'POSTED' || entry.reversalOfId) throw new BadRequestException('仅可冲销已过账的原凭证，反向凭证不可再次冲销');
      const [prior] = await tx.select().from(journalEntry)
        .where(and(eq(journalEntry.tenantId, tenantId), eq(journalEntry.reversalOfId, id)));
      if (prior) {
        if (prior.voucherDate !== input.voucherDate || prior.reversalReason !== input.reason) throw new ConflictException('该凭证已用其他日期或原因冲销');
        return this.getJournalEntryInTx(tx, tenantId, prior.id);
      }
      const lines = await tx.select().from(journalLine)
        .where(and(eq(journalLine.tenantId, tenantId), eq(journalLine.entryId, id))).orderBy(journalLine.lineNo);
      const debit = lines.reduce((sum, l) => sum.plus(l.debit), new Dec(0));
      const credit = lines.reduce((sum, l) => sum.plus(l.credit), new Dec(0));
      if (lines.length < 2 || !debit.eq(credit) || debit.lte(0)
        || !debit.eq(entry.totalDebit) || !credit.eq(entry.totalCredit)) throw new BadRequestException('原凭证分录或金额不完整，不能冲销');
      const voucherNo = await nextDocumentNo(tx, tenantId, 'JOURNAL_ENTRY', 'JE');
      const [reversal] = await tx.insert(journalEntry).values({
        tenantId, legalEntityId: entry.legalEntityId, voucherNo, voucherDate: input.voucherDate,
        description: `冲销 ${entry.voucherNo}：${input.reason}`.slice(0, 300), sourceType: 'REVERSAL',
        sourceId: entry.id, sourceNo: entry.voucherNo, status: 'POSTED', reversalOfId: entry.id,
        reversalReason: input.reason, totalDebit: entry.totalCredit, totalCredit: entry.totalDebit, createdBy: actorId,
      }).returning();
      await tx.insert(journalLine).values(lines.map(l => ({ tenantId, entryId: reversal.id,
        lineNo: l.lineNo, accountId: l.accountId, summary: l.summary, debit: l.credit, credit: l.debit })));
      await tx.update(journalEntry).set({ reversedAt: new Date(), reversedBy: actorId })
        .where(and(eq(journalEntry.tenantId, tenantId), eq(journalEntry.id, id)));
      await this.audit.record(tx, { tenantId, userId: actorId, action: 'finance.journal.reverse',
        resourceType: 'journal_entry', resourceId: entry.id,
        payload: { reversalId: reversal.id, voucherNo, originalNo: entry.voucherNo, voucherDate: input.voucherDate, reason: input.reason }, ...meta });
      return this.getJournalEntryInTx(tx, tenantId, reversal.id);
    });
  }

  async trialBalance(tenantId: string, period?: string) {
    return withTenant(this.database, tenantId, async (tx) => {
      const rows = await tx
        .select({
          accountId: ledgerAccount.id,
          accountCode: ledgerAccount.accountCode,
          accountName: ledgerAccount.accountName,
          accountType: ledgerAccount.accountType,
          debit: period ? sql<string>`coalesce(sum(${journalLine.debit}) filter (where to_char(${journalEntry.voucherDate}, 'YYYY-MM') = ${period}), 0)::text` : sql<string>`coalesce(sum(${journalLine.debit}), 0)::text`,
          credit: period ? sql<string>`coalesce(sum(${journalLine.credit}) filter (where to_char(${journalEntry.voucherDate}, 'YYYY-MM') = ${period}), 0)::text` : sql<string>`coalesce(sum(${journalLine.credit}), 0)::text`,
          openingBalance: period ? sql<string>`coalesce(sum(${journalLine.debit} - ${journalLine.credit}) filter (where to_char(${journalEntry.voucherDate}, 'YYYY-MM') < ${period}), 0)::text` : sql<string>`'0.000000'`,
        })
        .from(journalLine)
        .innerJoin(
          journalEntry,
          and(eq(journalEntry.id, journalLine.entryId), eq(journalEntry.tenantId, tenantId), eq(journalEntry.status, 'POSTED')),
        )
        .innerJoin(ledgerAccount, and(eq(ledgerAccount.id, journalLine.accountId), eq(ledgerAccount.tenantId, tenantId)))
        .where(and(eq(journalLine.tenantId, tenantId), period ? sql`to_char(${journalEntry.voucherDate}, 'YYYY-MM') <= ${period}` : undefined))
        .groupBy(ledgerAccount.id, ledgerAccount.accountCode, ledgerAccount.accountName, ledgerAccount.accountType)
        .orderBy(ledgerAccount.accountCode);
      let totalDebit = new Dec(0);
      let totalCredit = new Dec(0);
      const items = rows.map((r) => {
        const debit = new Dec(r.debit);
        const credit = new Dec(r.credit);
        totalDebit = totalDebit.plus(debit);
        totalCredit = totalCredit.plus(credit);
        return {
          accountId: r.accountId,
          accountCode: r.accountCode,
          accountName: r.accountName,
          accountType: r.accountType,
          debit: debit.toFixed(6),
          credit: credit.toFixed(6),
          openingBalance: new Dec(r.openingBalance).toFixed(6),
          balance: new Dec(r.openingBalance).plus(debit).minus(credit).toFixed(6),
        };
      });
      return { items, totalDebit: totalDebit.toFixed(6), totalCredit: totalCredit.toFixed(6) };
    });
  }

  async getBalanceSheet(tenantId: string, period?: string) {
    const trial = await this.trialBalance(tenantId, period);
    const toLine = (account: (typeof trial.items)[number], amount: Decimal) => ({
      accountId: account.accountId,
      accountCode: account.accountCode,
      accountName: account.accountName,
      amount: amount.toFixed(6),
    });
    const byType = (type: string, sign: 1 | -1) => trial.items
      .filter((item) => item.accountType === type)
      .map((item) => toLine(item, new Dec(item.balance).mul(sign)))
      .filter((item) => new Dec(item.amount).abs().gt(0));
    const sum = (items: { amount: string }[]) => items.reduce((total, item) => total.plus(item.amount), new Dec(0));
    const assets = byType('ASSET', 1);
    const liabilities = byType('LIABILITY', -1);
    const equity = byType('EQUITY', -1);
    const unclosedProfit = trial.items
      .filter((item) => item.accountType === 'REVENUE' || item.accountType === 'EXPENSE')
      .reduce((total, item) => total.minus(item.balance), new Dec(0));
    const totalAssets = sum(assets);
    const totalLiabilities = sum(liabilities);
    const totalEquity = sum(equity).plus(unclosedProfit);
    const totalLiabilitiesAndEquity = totalLiabilities.plus(totalEquity);
    return {
      period: period ?? null,
      asOfDate: period ? periodEndDate(period) : null,
      assets,
      totalAssets: totalAssets.toFixed(6),
      liabilities,
      totalLiabilities: totalLiabilities.toFixed(6),
      equity,
      unclosedProfit: unclosedProfit.toFixed(6),
      totalEquity: totalEquity.toFixed(6),
      totalLiabilitiesAndEquity: totalLiabilitiesAndEquity.toFixed(6),
      balanced: totalAssets.eq(totalLiabilitiesAndEquity),
    };
  }

  async getIncomeStatement(tenantId: string, period?: string) {
    const trial = await this.trialBalance(tenantId, period);
    const revenue = trial.items
      .filter((item) => item.accountType === 'REVENUE')
      .map((item) => ({ accountId: item.accountId, accountCode: item.accountCode, accountName: item.accountName,
        amount: new Dec(item.credit).minus(item.debit).toFixed(6) }))
      .filter((item) => new Dec(item.amount).abs().gt(0));
    const expense = trial.items
      .filter((item) => item.accountType === 'EXPENSE')
      .map((item) => ({ accountId: item.accountId, accountCode: item.accountCode, accountName: item.accountName,
        amount: new Dec(item.debit).minus(item.credit).toFixed(6) }))
      .filter((item) => new Dec(item.amount).abs().gt(0));
    const sum = (items: { amount: string }[]) => items.reduce((total, item) => total.plus(item.amount), new Dec(0));
    const totalRevenue = sum(revenue);
    const totalExpense = sum(expense);
    return {
      period: period ?? null,
      revenue,
      totalRevenue: totalRevenue.toFixed(6),
      expense,
      totalExpense: totalExpense.toFixed(6),
      netProfit: totalRevenue.minus(totalExpense).toFixed(6),
    };
  }

  private async getJournalEntryInTx(tx: Database, tenantId: string, id: string) {
    const [entry] = await tx.select().from(journalEntry).where(and(eq(journalEntry.tenantId, tenantId), eq(journalEntry.id, id))).limit(1);
    if (!entry) throw new NotFoundException({ code: ERROR_CODES.SYSTEM_NOT_FOUND, message: '凭证不存在' });
    const lines = await tx
      .select({
        id: journalLine.id,
        lineNo: journalLine.lineNo,
        accountId: journalLine.accountId,
        accountCode: ledgerAccount.accountCode,
        accountName: ledgerAccount.accountName,
        summary: journalLine.summary,
        debit: journalLine.debit,
        credit: journalLine.credit,
      })
      .from(journalLine)
      .leftJoin(ledgerAccount, eq(ledgerAccount.id, journalLine.accountId))
      .where(eq(journalLine.entryId, id))
      .orderBy(asc(journalLine.lineNo));
    const [reversal] = await tx.select({ id: journalEntry.id, voucherNo: journalEntry.voucherNo }).from(journalEntry)
      .where(and(eq(journalEntry.tenantId, tenantId), eq(journalEntry.reversalOfId, id)));
    const [original] = entry.reversalOfId ? await tx.select({ id: journalEntry.id, voucherNo: journalEntry.voucherNo }).from(journalEntry)
      .where(and(eq(journalEntry.tenantId, tenantId), eq(journalEntry.id, entry.reversalOfId))) : [];
    return { ...entry, lines, reversal: reversal ?? null, original: original ?? null };
  }
}

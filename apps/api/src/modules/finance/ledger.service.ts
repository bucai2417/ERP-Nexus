import { BadRequestException, ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { and, asc, desc, eq, ilike, inArray, lte, or, sql, type SQL } from 'drizzle-orm';
import { Decimal } from 'decimal.js';
import type { JournalEntryCreateInput, LedgerAccountCreateInput, JournalReverseInput } from '@nexus/shared';
import { ERROR_CODES, journalReverseSchema, accountingPeriodSchema, fiscalYearSchema } from '@nexus/shared';
import { nextDocumentNo } from '../../common/document-number';
import { journalSequenceScope, legalEntityCond } from '../../common/books';
import type { PageQuery } from '../../common/pagination';
import { isUniqueViolation, parseOrThrow } from '../../common/zod';
import type { Database } from '../../db/client';
import { accountingPeriod, exchangeRate, journalEntry, journalLine, ledgerAccount, legalEntity, periodClosing, yearClosing } from '../../db/schema';
import { withTenant } from '../../db/tenant-tx';
import { AuditService } from '../platform/audit.service';
import { DATABASE } from '../platform/database.token';
import { ensureDefaultAccounts, CARRY_FORWARD_SOURCE, PROFIT_ACCOUNT_CODE, RETAINED_EARNINGS_CODE, YEAR_CLOSE_SOURCE, CASH_ACCOUNT_CODES } from './ledger-posting';
import { assertOpenPeriod } from './accounting-period.service';
import { t } from '../../common/i18n';

export interface LedgerRequestMeta {
  requestId?: string | null;
  clientIp?: string | null;
}

const Dec = Decimal.clone({ precision: 40, rounding: Decimal.ROUND_HALF_UP });

function periodEndDate(period: string): string {
  const [year, month] = period.split('-').map(Number);
  return new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10);
}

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

@Injectable()
export class LedgerService {
  constructor(
    @Inject(DATABASE) private readonly database: Database,
    private readonly audit: AuditService,
  ) {}

  async listAccounts(tenantId: string, legalEntityId: string | null = null) {
    const bookId = legalEntityId ?? null;
    return withTenant(this.database, tenantId, async (tx) => {
      await ensureDefaultAccounts(tx, tenantId, bookId);
      return tx.select().from(ledgerAccount)
        .where(and(eq(ledgerAccount.tenantId, tenantId), legalEntityCond(ledgerAccount.legalEntityId, bookId)))
        .orderBy(ledgerAccount.accountCode);
    });
  }

  async createAccount(
    tenantId: string,
    actorId: string,
    input: LedgerAccountCreateInput,
    meta: LedgerRequestMeta,
    legalEntityId: string | null = null,
  ) {
    const bookId = legalEntityId ?? null;
    try {
      return await withTenant(this.database, tenantId, async (tx) => {
        const [row] = await tx
          .insert(ledgerAccount)
          .values({
            tenantId,
            legalEntityId: bookId,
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
          payload: { accountCode: row.accountCode, accountName: row.accountName, legalEntityId: bookId },
          ...meta,
        });
        return row;
      });
    } catch (err) {
      if (isUniqueViolation(err)) {
        throw new ConflictException({ code: ERROR_CODES.CONFLICT_DUPLICATE, message: t('err.the-account-code-already-exists') });
      }
      throw err;
    }
  }

  async listJournalEntries(tenantId: string, query: PageQuery & { sourceType?: string; status?: string; legalEntityId?: string | null }) {
    return withTenant(this.database, tenantId, async (tx) => {
      const conditions = [eq(journalEntry.tenantId, tenantId), legalEntityCond(journalEntry.legalEntityId, query.legalEntityId)].filter(Boolean);
      if (query.sourceType && query.sourceType !== 'ALL') conditions.push(eq(journalEntry.sourceType, query.sourceType)!);
      if (query.status && query.status !== 'ALL') conditions.push(eq(journalEntry.status, query.status)!);
      if (query.keyword) {
        conditions.push(
          or(
            ilike(journalEntry.voucherNo, `%${query.keyword}%`),
            ilike(journalEntry.description, `%${query.keyword}%`),
            ilike(journalEntry.sourceNo, `%${query.keyword}%`),
          )!,
        );
      }
      const where = and(...(conditions as never[]));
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

  async getJournalEntry(tenantId: string, id: string, legalEntityId?: string | null) {
    return withTenant(this.database, tenantId, tx => this.getJournalEntryInTx(tx, tenantId, id, legalEntityId));
  }

  async createManualEntry(
    tenantId: string,
    actorId: string,
    legalEntityId: string | null,
    input: JournalEntryCreateInput,
    meta: LedgerRequestMeta,
  ) {
    const bookId = legalEntityId ?? null;
    const currency = (input.currency ?? 'CNY').toUpperCase();
    const lines = input.lines.map((l, idx) => ({
      lineNo: idx + 1,
      accountId: l.accountId,
      summary: l.summary || null,
      debit: new Dec(l.debit ?? '0'),
      credit: new Dec(l.credit ?? '0'),
      departmentId: l.departmentId ?? null,
      projectId: l.projectId ?? null,
      customerId: l.customerId ?? null,
      supplierId: l.supplierId ?? null,
    }));
    for (const l of lines) {
      if (l.debit.lt(0) || l.credit.lt(0) || (l.debit.gt(0) && l.credit.gt(0)) || (l.debit.eq(0) && l.credit.eq(0))) {
        throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message: t('err.each-line-must-have-an-amount-greater-than-0-o') });
      }
    }
    const totalDebit = lines.reduce((acc, l) => acc.plus(l.debit), new Dec(0));
    const totalCredit = lines.reduce((acc, l) => acc.plus(l.credit), new Dec(0));
    if (totalDebit.lte(0) || !totalDebit.eq(totalCredit)) {
      throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message: t('err.the-journal-entry-must-be-balanced-and-the-amo') });
    }
    return withTenant(this.database, tenantId, async (tx) => {
      await assertOpenPeriod(tx, tenantId, input.voucherDate, bookId);
      let rate = new Dec(input.exchangeRate ?? '1');
      if (currency !== 'CNY' && !input.exchangeRate) {
        const [rateRow] = await tx.select().from(exchangeRate).where(and(
          eq(exchangeRate.tenantId, tenantId),
          eq(exchangeRate.currency, currency),
          lte(exchangeRate.effectiveDate, input.voucherDate),
        )).orderBy(desc(exchangeRate.effectiveDate)).limit(1);
        if (!rateRow) {
          throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message: `未找到 ${currency} 在 ${input.voucherDate} 的汇率，请先在资金汇率中维护` });
        }
        rate = new Dec(rateRow.rate);
      }
      if (!rate.isFinite() || rate.lte(0)) {
        throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message: '汇率必须大于 0' });
      }
      const baseTotalDebit = totalDebit.mul(rate);
      const baseTotalCredit = totalCredit.mul(rate);
      const ids = [...new Set(input.lines.map((l) => l.accountId))];
      const accounts = await tx
        .select({ id: ledgerAccount.id })
        .from(ledgerAccount)
        .where(and(
          eq(ledgerAccount.tenantId, tenantId),
          legalEntityCond(ledgerAccount.legalEntityId, bookId),
          inArray(ledgerAccount.id, ids),
          eq(ledgerAccount.status, 'ACTIVE'),
        ));
      if (accounts.length !== ids.length) {
        throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message: t('err.the-entry-contains-an-account-that-does-not-ex') });
      }
      const counterpartyLegalEntityId = input.counterpartyLegalEntityId ?? null;
      if (counterpartyLegalEntityId) {
        if (counterpartyLegalEntityId === bookId) {
          throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message: t('err.consolidation.counterpartySelf') });
        }
        const [counterparty] = await tx.select({ id: legalEntity.id, status: legalEntity.status }).from(legalEntity)
          .where(and(eq(legalEntity.tenantId, tenantId), eq(legalEntity.id, counterpartyLegalEntityId)));
        if (!counterparty || counterparty.status !== 'ACTIVE') {
          throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message: t('err.consolidation.counterpartyInvalid') });
        }
      }
      const voucherNo = await nextDocumentNo(tx, tenantId, journalSequenceScope(bookId), 'JE');
      const [entry] = await tx
        .insert(journalEntry)
        .values({
          tenantId,
          legalEntityId: bookId,
          voucherNo,
          voucherDate: input.voucherDate,
          description: input.description.slice(0, 300),
          sourceType: 'MANUAL',
          sourceId: actorId,
          status: 'DRAFT',
          counterpartyLegalEntityId,
          currency,
          exchangeRate: rate.toFixed(8),
          totalDebit: baseTotalDebit.toFixed(6),
          totalCredit: baseTotalCredit.toFixed(6),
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
          debit: l.debit.mul(rate).toFixed(6),
          credit: l.credit.mul(rate).toFixed(6),
          originalDebit: l.debit.toFixed(6),
          originalCredit: l.credit.toFixed(6),
          currency,
          exchangeRate: rate.toFixed(8),
          departmentId: l.departmentId,
          projectId: l.projectId,
          customerId: l.customerId,
          supplierId: l.supplierId,
        })),
      );
      await this.audit.record(tx, {
        tenantId,
        userId: actorId,
        action: 'finance.journal.create',
        resourceType: 'journal_entry',
        resourceId: entry.id,
        payload: { totalDebit: totalDebit.toFixed(6), lines: lines.length, status: 'DRAFT', legalEntityId: bookId, counterpartyLegalEntityId },
        ...meta,
      });
      return this.getJournalEntryInTx(tx, tenantId, entry.id, bookId);
    });
  }

  private entryBookScope(id: string, tenantId: string, legalEntityId?: string | null) {
    const cond = legalEntityCond(journalEntry.legalEntityId, legalEntityId);
    return cond
      ? and(eq(journalEntry.tenantId, tenantId), eq(journalEntry.id, id), cond)
      : and(eq(journalEntry.tenantId, tenantId), eq(journalEntry.id, id));
  }

  /** 审核过账：制单与审核必须分离，过账时重新校验期间开放与借贷平衡。 */
  async postEntry(tenantId: string, actorId: string, id: string, meta: LedgerRequestMeta, legalEntityId?: string | null) {
    return withTenant(this.database, tenantId, async (tx) => {
      const [entry] = await tx.select().from(journalEntry).where(this.entryBookScope(id, tenantId, legalEntityId)).for('update');
      if (!entry) throw new NotFoundException({ code: ERROR_CODES.SYSTEM_NOT_FOUND, message: t('err.the-journal-entry-does-not-exist') });
      if (entry.status !== 'DRAFT') {
        throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message: t('err.only-an-entry-pending-review-can-be-posted') });
      }
      if (entry.createdBy && entry.createdBy === actorId) {
        throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message: t('err.the-preparer-and-the-reviewer-cannot-be-the-sa') });
      }
      await assertOpenPeriod(tx, tenantId, entry.voucherDate, entry.legalEntityId);
      const lines = await tx.select().from(journalLine)
        .where(and(eq(journalLine.tenantId, tenantId), eq(journalLine.entryId, id))).orderBy(journalLine.lineNo);
      const debit = lines.reduce((sum, l) => sum.plus(l.debit), new Dec(0));
      const credit = lines.reduce((sum, l) => sum.plus(l.credit), new Dec(0));
      if (lines.length < 2 || debit.lte(0) || !debit.eq(credit)
        || !debit.eq(entry.totalDebit) || !credit.eq(entry.totalCredit)) {
        throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message: t('err.the-entry-lines-or-amounts-are-incomplete-so-i') });
      }
      const [updated] = await tx.update(journalEntry)
        .set({ status: 'POSTED', reviewedAt: new Date(), reviewedBy: actorId })
        .where(and(eq(journalEntry.tenantId, tenantId), eq(journalEntry.id, id), eq(journalEntry.status, 'DRAFT')))
        .returning({ id: journalEntry.id });
      if (!updated) throw new ConflictException({ code: ERROR_CODES.CONFLICT_DUPLICATE, message: t('err.the-entry-status-has-changed-refresh-and-try-a') });
      await this.audit.record(tx, {
        tenantId,
        userId: actorId,
        action: 'finance.journal.post',
        resourceType: 'journal_entry',
        resourceId: id,
        payload: { voucherNo: entry.voucherNo, voucherDate: entry.voucherDate, totalDebit: entry.totalDebit, legalEntityId: entry.legalEntityId },
        ...meta,
      });
      return this.getJournalEntryInTx(tx, tenantId, id, entry.legalEntityId);
    });
  }

  /** 仅未过账草稿可删除；已过账凭证只能冲销。 */
  async deleteDraftEntry(tenantId: string, actorId: string, id: string, meta: LedgerRequestMeta, legalEntityId?: string | null) {
    return withTenant(this.database, tenantId, async (tx) => {
      const [entry] = await tx.select().from(journalEntry).where(this.entryBookScope(id, tenantId, legalEntityId)).for('update');
      if (!entry) throw new NotFoundException({ code: ERROR_CODES.SYSTEM_NOT_FOUND, message: t('err.the-journal-entry-does-not-exist') });
      if (entry.status !== 'DRAFT') {
        throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message: t('err.only-an-entry-pending-review-can-be-deleted-us') });
      }
      await tx.delete(journalLine).where(and(eq(journalLine.tenantId, tenantId), eq(journalLine.entryId, id)));
      await tx.delete(journalEntry)
        .where(and(eq(journalEntry.tenantId, tenantId), eq(journalEntry.id, id), eq(journalEntry.status, 'DRAFT')));
      await this.audit.record(tx, {
        tenantId,
        userId: actorId,
        action: 'finance.journal.delete_draft',
        resourceType: 'journal_entry',
        resourceId: id,
        payload: { voucherNo: entry.voucherNo, voucherDate: entry.voucherDate, legalEntityId: entry.legalEntityId },
        ...meta,
      });
      return { ok: true };
    });
  }

  async reverseEntry(
    tenantId: string,
    actorId: string,
    id: string,
    input: JournalReverseInput,
    meta: LedgerRequestMeta,
    legalEntityId?: string | null,
  ) {
    input = parseOrThrow(journalReverseSchema, input);
    return withTenant(this.database, tenantId, tx => this.reverseEntryInTx(tx, tenantId, actorId, id, input, meta, legalEntityId));
  }

  async reverseEntryInTx(
    tx: Database,
    tenantId: string,
    actorId: string,
    id: string,
    input: JournalReverseInput,
    meta: LedgerRequestMeta,
    legalEntityId?: string | null,
  ) {
    {
      const [existing] = await tx.select().from(journalEntry).where(this.entryBookScope(id, tenantId, legalEntityId));
      if (!existing) throw new NotFoundException({ code: ERROR_CODES.SYSTEM_NOT_FOUND, message: t('err.the-journal-entry-does-not-exist') });
      if (input.voucherDate < existing.voucherDate) throw new BadRequestException(t('err.the-reversal-date-cannot-be-earlier-than-the-o'));
      // 年结凭证只含本年利润/未分配利润（权益类），不影响已结转损益余额，反年结时 12 月通常已损益结转。
      await assertOpenPeriod(tx, tenantId, input.voucherDate, existing.legalEntityId, {
        skipCarryForwardCheck: existing.sourceType === YEAR_CLOSE_SOURCE,
      });
      const [entry] = await tx.select().from(journalEntry)
        .where(and(eq(journalEntry.tenantId, tenantId), eq(journalEntry.id, id))).for('update');
      if (entry.status !== 'POSTED' || entry.reversalOfId) throw new BadRequestException(t('err.only-a-posted-original-entry-can-be-reversed-a'));
      const [prior] = await tx.select().from(journalEntry)
        .where(and(eq(journalEntry.tenantId, tenantId), eq(journalEntry.reversalOfId, id)));
      if (prior) {
        if (prior.voucherDate !== input.voucherDate || prior.reversalReason !== input.reason) throw new ConflictException(t('err.this-entry-was-already-reversed-with-a-differe'));
        return this.getJournalEntryInTx(tx, tenantId, prior.id, prior.legalEntityId);
      }
      const lines = await tx.select().from(journalLine)
        .where(and(eq(journalLine.tenantId, tenantId), eq(journalLine.entryId, id))).orderBy(journalLine.lineNo);
      const debit = lines.reduce((sum, l) => sum.plus(l.debit), new Dec(0));
      const credit = lines.reduce((sum, l) => sum.plus(l.credit), new Dec(0));
      if (lines.length < 2 || !debit.eq(credit) || debit.lte(0)
        || !debit.eq(entry.totalDebit) || !credit.eq(entry.totalCredit)) throw new BadRequestException(t('err.the-original-entry-lines-or-amounts-are-incomp'));
      const voucherNo = await nextDocumentNo(tx, tenantId, journalSequenceScope(entry.legalEntityId), 'JE');
      const [reversal] = await tx.insert(journalEntry).values({
        tenantId, legalEntityId: entry.legalEntityId, voucherNo, voucherDate: input.voucherDate,
        description: `冲销 ${entry.voucherNo}：${input.reason}`.slice(0, 300), sourceType: 'REVERSAL',
        sourceId: entry.id, sourceNo: entry.voucherNo, status: 'POSTED', reversalOfId: entry.id,
        reversalReason: input.reason, currency: entry.currency, exchangeRate: entry.exchangeRate,
        totalDebit: entry.totalCredit, totalCredit: entry.totalDebit, createdBy: actorId,
      }).returning();
      await tx.insert(journalLine).values(lines.map(l => ({ tenantId, entryId: reversal.id,
        lineNo: l.lineNo, accountId: l.accountId, summary: l.summary, debit: l.credit, credit: l.debit,
        originalDebit: l.originalCredit ?? l.credit, originalCredit: l.originalDebit ?? l.debit,
        currency: l.currency, exchangeRate: l.exchangeRate,
        departmentId: l.departmentId, projectId: l.projectId, customerId: l.customerId, supplierId: l.supplierId })));
      await tx.update(journalEntry).set({ reversedAt: new Date(), reversedBy: actorId })
        .where(and(eq(journalEntry.tenantId, tenantId), eq(journalEntry.id, id)));
      await this.audit.record(tx, { tenantId, userId: actorId, action: 'finance.journal.reverse',
        resourceType: 'journal_entry', resourceId: entry.id,
        payload: { reversalId: reversal.id, voucherNo, originalNo: entry.voucherNo, voucherDate: input.voucherDate, reason: input.reason, legalEntityId: entry.legalEntityId }, ...meta });
      return this.getJournalEntryInTx(tx, tenantId, reversal.id, reversal.legalEntityId);
    }
  }

  /** 期末损益结转：把当期已过账的收入/费用发生额结转至本年利润，每个账套每个期间仅一次。 */
  async carryForward(tenantId: string, actorId: string, legalEntityId: string | null, period: string, meta: LedgerRequestMeta) {
    parseOrThrow(accountingPeriodSchema, period);
    const bookId = legalEntityId ?? null;
    return withTenant(this.database, tenantId, async (tx) => {
      await tx.insert(accountingPeriod).values({ tenantId, legalEntityId: bookId, period })
        .onConflictDoNothing({ target: [accountingPeriod.tenantId, accountingPeriod.legalEntityId, accountingPeriod.period] });
      const [periodRow] = await tx.select().from(accountingPeriod)
        .where(and(
          eq(accountingPeriod.tenantId, tenantId),
          eq(accountingPeriod.period, period),
          legalEntityCond(accountingPeriod.legalEntityId, bookId),
        )).for('update');
      if (periodRow.status !== 'OPEN') throw new BadRequestException({
        code: ERROR_CODES.FINANCE_PERIOD_CLOSED,
        message: t('err.carryForward.closedPeriod', { period }),
      });
      const [existing] = await tx.select().from(periodClosing)
        .where(and(
          eq(periodClosing.tenantId, tenantId),
          eq(periodClosing.period, period),
          legalEntityCond(periodClosing.legalEntityId, bookId),
        ));
      if (existing) throw new ConflictException({
        code: ERROR_CODES.CONFLICT_DUPLICATE,
        message: t('err.carryForward.alreadyCarried', { period }),
      });
      const [draft] = await tx.select({ id: journalEntry.id }).from(journalEntry)
        .where(and(
          eq(journalEntry.tenantId, tenantId),
          legalEntityCond(journalEntry.legalEntityId, bookId),
          eq(journalEntry.status, 'DRAFT'),
          sql`to_char(${journalEntry.voucherDate}, 'YYYY-MM') = ${period}`,
        )).limit(1);
      if (draft) throw new BadRequestException({
        code: ERROR_CODES.VALIDATION_FAILED,
        message: t('err.carryForward.draftEntries', { period }),
      });
      const accounts = await ensureDefaultAccounts(tx, tenantId, bookId);
      const profitAccountId = accounts.get(PROFIT_ACCOUNT_CODE);
      if (!profitAccountId) throw new BadRequestException({
        code: ERROR_CODES.VALIDATION_FAILED,
        message: t('err.year.accountMissing', { code: PROFIT_ACCOUNT_CODE }),
      });
      const rows = await tx
        .select({
          accountId: ledgerAccount.id,
          accountCode: ledgerAccount.accountCode,
          accountName: ledgerAccount.accountName,
          accountType: ledgerAccount.accountType,
          debit: sql<string>`coalesce(sum(${journalLine.debit}), 0)::text`,
          credit: sql<string>`coalesce(sum(${journalLine.credit}), 0)::text`,
        })
        .from(journalLine)
        .innerJoin(
          journalEntry,
          and(
            eq(journalEntry.id, journalLine.entryId),
            eq(journalEntry.tenantId, tenantId),
            legalEntityCond(journalEntry.legalEntityId, bookId),
            eq(journalEntry.status, 'POSTED'),
            sql`${journalEntry.sourceType} is distinct from ${CARRY_FORWARD_SOURCE}`,
          ),
        )
        .innerJoin(ledgerAccount, and(
          eq(ledgerAccount.id, journalLine.accountId),
          eq(ledgerAccount.tenantId, tenantId),
          legalEntityCond(ledgerAccount.legalEntityId, bookId),
        ))
        .where(and(
          eq(journalLine.tenantId, tenantId),
          sql`${ledgerAccount.accountType} in ('REVENUE', 'EXPENSE')`,
          sql`to_char(${journalEntry.voucherDate}, 'YYYY-MM') = ${period}`,
        ))
        .groupBy(ledgerAccount.id, ledgerAccount.accountCode, ledgerAccount.accountName, ledgerAccount.accountType)
        .orderBy(ledgerAccount.accountCode);
      const lines: { accountId: string; summary: string; debit: string; credit: string }[] = [];
      let totalRevenue = new Dec(0);
      let totalExpense = new Dec(0);
      for (const row of rows) {
        const debit = new Dec(row.debit);
        const credit = new Dec(row.credit);
        if (row.accountType === 'REVENUE') {
          const net = credit.minus(debit);
          if (net.lte(0)) continue;
          totalRevenue = totalRevenue.plus(net);
          lines.push({ accountId: row.accountId, summary: `结转${row.accountName}`, debit: net.toFixed(6), credit: '0.000000' });
          lines.push({ accountId: profitAccountId, summary: `结转${row.accountName}`, debit: '0.000000', credit: net.toFixed(6) });
        } else {
          const net = debit.minus(credit);
          if (net.lte(0)) continue;
          totalExpense = totalExpense.plus(net);
          lines.push({ accountId: row.accountId, summary: `结转${row.accountName}`, debit: '0.000000', credit: net.toFixed(6) });
          lines.push({ accountId: profitAccountId, summary: `结转${row.accountName}`, debit: net.toFixed(6), credit: '0.000000' });
        }
      }
      if (!lines.length) throw new BadRequestException({
        code: ERROR_CODES.VALIDATION_FAILED,
        message: t('err.carryForward.noProfitLoss', { period }),
      });
      const total = totalRevenue.plus(totalExpense);
      const voucherNo = await nextDocumentNo(tx, tenantId, journalSequenceScope(bookId), 'JE');
      const [entry] = await tx.insert(journalEntry).values({
        tenantId,
        legalEntityId: bookId,
        voucherNo,
        voucherDate: periodEndDate(period),
        description: `${period} 期末损益结转`,
        sourceType: CARRY_FORWARD_SOURCE,
        sourceNo: period,
        status: 'POSTED',
        totalDebit: total.toFixed(6),
        totalCredit: total.toFixed(6),
        createdBy: actorId,
        reviewedAt: new Date(),
        reviewedBy: actorId,
      }).returning({ id: journalEntry.id });
      await tx.insert(journalLine).values(lines.map((l, idx) => ({ tenantId, entryId: entry.id, lineNo: idx + 1, ...l })));
      const netProfit = totalRevenue.minus(totalExpense);
      await tx.insert(periodClosing).values({
        tenantId,
        legalEntityId: bookId,
        period,
        entryId: entry.id,
        totalRevenue: totalRevenue.toFixed(6),
        totalExpense: totalExpense.toFixed(6),
        netProfit: netProfit.toFixed(6),
        createdBy: actorId,
      });
      await this.audit.record(tx, {
        tenantId,
        userId: actorId,
        action: 'finance.period.carry_forward',
        resourceType: 'accounting_period',
        resourceId: entry.id,
        payload: { period, legalEntityId: bookId, voucherNo, totalRevenue: totalRevenue.toFixed(6), totalExpense: totalExpense.toFixed(6), netProfit: netProfit.toFixed(6) },
        ...meta,
      });
      return {
        period,
        entryId: entry.id,
        voucherNo,
        totalRevenue: totalRevenue.toFixed(6),
        totalExpense: totalExpense.toFixed(6),
        netProfit: netProfit.toFixed(6),
      };
    });
  }

  /** 反结转：删除结转记录并生成反向凭证，仅在期间开放时允许。 */
  async reverseCarryForward(
    tenantId: string,
    actorId: string,
    period: string,
    reason: string,
    meta: LedgerRequestMeta,
    legalEntityId: string | null = null,
  ) {
    parseOrThrow(accountingPeriodSchema, period);
    const bookId = legalEntityId ?? null;
    return withTenant(this.database, tenantId, async (tx) => {
      await tx.insert(accountingPeriod).values({ tenantId, legalEntityId: bookId, period })
        .onConflictDoNothing({ target: [accountingPeriod.tenantId, accountingPeriod.legalEntityId, accountingPeriod.period] });
      const [periodRow] = await tx.select().from(accountingPeriod)
        .where(and(
          eq(accountingPeriod.tenantId, tenantId),
          eq(accountingPeriod.period, period),
          legalEntityCond(accountingPeriod.legalEntityId, bookId),
        )).for('update');
      if (periodRow.status !== 'OPEN') throw new BadRequestException({
        code: ERROR_CODES.FINANCE_PERIOD_CLOSED,
        message: t('err.carryForward.closedReverse', { period }),
      });
      const [closing] = await tx.select().from(periodClosing)
        .where(and(
          eq(periodClosing.tenantId, tenantId),
          eq(periodClosing.period, period),
          legalEntityCond(periodClosing.legalEntityId, bookId),
        )).for('update');
      if (!closing) throw new NotFoundException({
        code: ERROR_CODES.SYSTEM_NOT_FOUND,
        message: t('err.carryForward.notCarried', { period }),
      });
      const [entry] = await tx.select().from(journalEntry)
        .where(and(eq(journalEntry.tenantId, tenantId), eq(journalEntry.id, closing.entryId)));
      // 先删除结转记录，反向凭证才能通过期间可写校验；同一事务内失败即整体回滚。
      await tx.delete(periodClosing).where(eq(periodClosing.id, closing.id));
      const reversal = await this.reverseEntryInTx(tx, tenantId, actorId, closing.entryId, {
        voucherDate: entry.voucherDate,
        reason: `损益结转反结转：${reason}`,
      }, meta, bookId);
      await this.audit.record(tx, {
        tenantId,
        userId: actorId,
        action: 'finance.period.carry_forward.reverse',
        resourceType: 'accounting_period',
        resourceId: closing.entryId,
        payload: { period, legalEntityId: bookId, reversalId: reversal.id, voucherNo: reversal.voucherNo, reason },
        ...meta,
      });
      return { period, reversalId: reversal.id, voucherNo: reversal.voucherNo };
    });
  }

  /** 查询年度是否已年结。 */
  async getYearClosing(tenantId: string, year: string, legalEntityId: string | null = null) {
    parseOrThrow(fiscalYearSchema, year);
    const bookId = legalEntityId ?? null;
    return withTenant(this.database, tenantId, async (tx) => {
      const [closing] = await tx.select().from(yearClosing)
        .where(and(
          eq(yearClosing.tenantId, tenantId),
          eq(yearClosing.fiscalYear, year),
          legalEntityCond(yearClosing.legalEntityId, bookId),
        ));
      return closing
        ? { year, closed: true, entryId: closing.entryId, netProfit: closing.netProfit }
        : { year, closed: false, entryId: null, netProfit: null };
    });
  }

  /** 年结：把全年已过账的本年利润余额结转至未分配利润，每个账套每个会计年度仅一次。 */
  async closeYear(tenantId: string, actorId: string, legalEntityId: string | null, year: string, meta: LedgerRequestMeta) {
    parseOrThrow(fiscalYearSchema, year);
    const bookId = legalEntityId ?? null;
    return withTenant(this.database, tenantId, async (tx) => {
      const [existing] = await tx.select().from(yearClosing)
        .where(and(
          eq(yearClosing.tenantId, tenantId),
          eq(yearClosing.fiscalYear, year),
          legalEntityCond(yearClosing.legalEntityId, bookId),
        ));
      if (existing) throw new ConflictException({
        code: ERROR_CODES.CONFLICT_DUPLICATE,
        message: t('err.year.alreadyClosed', { year }),
      });
      const [draft] = await tx.select({ id: journalEntry.id }).from(journalEntry)
        .where(and(
          eq(journalEntry.tenantId, tenantId),
          legalEntityCond(journalEntry.legalEntityId, bookId),
          eq(journalEntry.status, 'DRAFT'),
          sql`to_char(${journalEntry.voucherDate}, 'YYYY') = ${year}`,
        )).limit(1);
      if (draft) throw new BadRequestException({
        code: ERROR_CODES.VALIDATION_FAILED,
        message: t('err.year.draftEntries', { year }),
      });
      // 有已过账凭证的期间必须已关账且已完成损益结转，否则本年利润余额不完整。
      const periods = await tx
        .select({ period: sql<string>`to_char(${journalEntry.voucherDate}, 'YYYY-MM')` })
        .from(journalEntry)
        .where(and(
          eq(journalEntry.tenantId, tenantId),
          legalEntityCond(journalEntry.legalEntityId, bookId),
          eq(journalEntry.status, 'POSTED'),
          sql`to_char(${journalEntry.voucherDate}, 'YYYY') = ${year}`,
        ))
        .groupBy(sql`to_char(${journalEntry.voucherDate}, 'YYYY-MM')`)
        .orderBy(sql`to_char(${journalEntry.voucherDate}, 'YYYY-MM')`);
      for (const { period } of periods) {
        const [periodRow] = await tx.select().from(accountingPeriod)
          .where(and(
            eq(accountingPeriod.tenantId, tenantId),
            eq(accountingPeriod.period, period),
            legalEntityCond(accountingPeriod.legalEntityId, bookId),
          ));
        if (!periodRow || periodRow.status !== 'CLOSED') throw new BadRequestException({
          code: ERROR_CODES.FINANCE_PERIOD_CLOSED,
          message: t('err.year.periodNotClosed', { period }),
        });
        const [closing] = await tx.select().from(periodClosing)
          .where(and(
            eq(periodClosing.tenantId, tenantId),
            eq(periodClosing.period, period),
            legalEntityCond(periodClosing.legalEntityId, bookId),
          ));
        if (!closing) throw new BadRequestException({
          code: ERROR_CODES.VALIDATION_FAILED,
          message: t('err.year.periodNotCarried', { period }),
        });
      }
      const accounts = await ensureDefaultAccounts(tx, tenantId, bookId);
      const profitAccountId = accounts.get(PROFIT_ACCOUNT_CODE);
      const retainedAccountId = accounts.get(RETAINED_EARNINGS_CODE);
      if (!profitAccountId) throw new BadRequestException({
        code: ERROR_CODES.VALIDATION_FAILED,
        message: t('err.year.accountMissing', { code: PROFIT_ACCOUNT_CODE }),
      });
      if (!retainedAccountId) throw new BadRequestException({
        code: ERROR_CODES.VALIDATION_FAILED,
        message: t('err.year.accountMissing', { code: RETAINED_EARNINGS_CODE }),
      });
      const [balance] = await tx
        .select({
          debit: sql<string>`coalesce(sum(${journalLine.debit}), 0)::text`,
          credit: sql<string>`coalesce(sum(${journalLine.credit}), 0)::text`,
        })
        .from(journalLine)
        .innerJoin(journalEntry, and(
          eq(journalEntry.id, journalLine.entryId),
          eq(journalEntry.tenantId, tenantId),
          legalEntityCond(journalEntry.legalEntityId, bookId),
          eq(journalEntry.status, 'POSTED'),
        ))
        .where(and(
          eq(journalLine.tenantId, tenantId),
          eq(journalLine.accountId, profitAccountId),
          sql`to_char(${journalEntry.voucherDate}, 'YYYY') = ${year}`,
        ));
      const net = new Dec(balance.credit).minus(new Dec(balance.debit));
      if (net.isZero()) throw new BadRequestException({
        code: ERROR_CODES.VALIDATION_FAILED,
        message: t('err.year.noProfit', { year }),
      });
      const amount = net.abs().toFixed(6);
      const profit = net.gt(0);
      const voucherNo = await nextDocumentNo(tx, tenantId, journalSequenceScope(bookId), 'JE');
      const [entry] = await tx.insert(journalEntry).values({
        tenantId,
        legalEntityId: bookId,
        voucherNo,
        voucherDate: `${year}-12-31`,
        description: `${year} 年度年结`,
        sourceType: YEAR_CLOSE_SOURCE,
        sourceNo: year,
        status: 'POSTED',
        totalDebit: amount,
        totalCredit: amount,
        createdBy: actorId,
        reviewedAt: new Date(),
        reviewedBy: actorId,
      }).returning({ id: journalEntry.id });
      await tx.insert(journalLine).values([
        {
          tenantId, entryId: entry.id, lineNo: 1, accountId: profitAccountId, summary: `${year} 年结`,
          debit: profit ? amount : '0.000000', credit: profit ? '0.000000' : amount,
        },
        {
          tenantId, entryId: entry.id, lineNo: 2, accountId: retainedAccountId, summary: `${year} 年结`,
          debit: profit ? '0.000000' : amount, credit: profit ? amount : '0.000000',
        },
      ]);
      await tx.insert(yearClosing).values({
        tenantId, legalEntityId: bookId, fiscalYear: year, entryId: entry.id, netProfit: net.toFixed(6), createdBy: actorId,
      });
      await this.audit.record(tx, {
        tenantId,
        userId: actorId,
        action: 'finance.year.close',
        resourceType: 'fiscal_year',
        resourceId: entry.id,
        payload: { year, legalEntityId: bookId, voucherNo, netProfit: net.toFixed(6) },
        ...meta,
      });
      return { year, entryId: entry.id, voucherNo, netProfit: net.toFixed(6) };
    });
  }

  /** 反年结：删除年结记录并生成反向凭证，仅在 12 月期间开放时允许。 */
  async reverseYearClose(
    tenantId: string,
    actorId: string,
    year: string,
    reason: string,
    meta: LedgerRequestMeta,
    legalEntityId: string | null = null,
  ) {
    parseOrThrow(fiscalYearSchema, year);
    const bookId = legalEntityId ?? null;
    return withTenant(this.database, tenantId, async (tx) => {
      const period = `${year}-12`;
      await tx.insert(accountingPeriod).values({ tenantId, legalEntityId: bookId, period })
        .onConflictDoNothing({ target: [accountingPeriod.tenantId, accountingPeriod.legalEntityId, accountingPeriod.period] });
      const [periodRow] = await tx.select().from(accountingPeriod)
        .where(and(
          eq(accountingPeriod.tenantId, tenantId),
          eq(accountingPeriod.period, period),
          legalEntityCond(accountingPeriod.legalEntityId, bookId),
        )).for('update');
      if (!periodRow || periodRow.status !== 'OPEN') throw new BadRequestException({
        code: ERROR_CODES.FINANCE_PERIOD_CLOSED,
        message: t('err.year.periodNotOpen', { period }),
      });
      const [closing] = await tx.select().from(yearClosing)
        .where(and(
          eq(yearClosing.tenantId, tenantId),
          eq(yearClosing.fiscalYear, year),
          legalEntityCond(yearClosing.legalEntityId, bookId),
        )).for('update');
      if (!closing) throw new NotFoundException({
        code: ERROR_CODES.SYSTEM_NOT_FOUND,
        message: t('err.year.notClosed', { year }),
      });
      const [entry] = await tx.select().from(journalEntry)
        .where(and(eq(journalEntry.tenantId, tenantId), eq(journalEntry.id, closing.entryId)));
      await tx.delete(yearClosing).where(eq(yearClosing.id, closing.id));
      const reversal = await this.reverseEntryInTx(tx, tenantId, actorId, closing.entryId, {
        voucherDate: entry.voucherDate,
        reason: `年结反结转：${reason}`,
      }, meta, bookId);
      await this.audit.record(tx, {
        tenantId,
        userId: actorId,
        action: 'finance.year.close.reverse',
        resourceType: 'fiscal_year',
        resourceId: closing.entryId,
        payload: { year, legalEntityId: bookId, reversalId: reversal.id, voucherNo: reversal.voucherNo, reason },
        ...meta,
      });
      return { year, reversalId: reversal.id, voucherNo: reversal.voucherNo };
    });
  }

  async trialBalance(tenantId: string, period?: string, legalEntityId?: string | null) {
    return withTenant(this.database, tenantId, async (tx) => {
      const bookScope = and(
        legalEntityCond(journalEntry.legalEntityId, legalEntityId),
        legalEntityCond(ledgerAccount.legalEntityId, legalEntityId),
      );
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
        .where(and(
          eq(journalLine.tenantId, tenantId),
          bookScope,
          period ? sql`to_char(${journalEntry.voucherDate}, 'YYYY-MM') <= ${period}` : undefined,
        ))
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

  async getBalanceSheet(tenantId: string, period?: string, legalEntityId?: string | null) {
    const trial = await this.trialBalance(tenantId, period, legalEntityId);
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

  async getIncomeStatement(tenantId: string, period?: string, legalEntityId?: string | null) {
    // 损益结转凭证会把当期损益科目清零，利润表必须排除它，否则结转后收入费用显示为 0。
    return withTenant(this.database, tenantId, async (tx) => {
      const rows = await tx
        .select({
          accountId: ledgerAccount.id,
          accountCode: ledgerAccount.accountCode,
          accountName: ledgerAccount.accountName,
          accountType: ledgerAccount.accountType,
          debit: sql<string>`coalesce(sum(${journalLine.debit}), 0)::text`,
          credit: sql<string>`coalesce(sum(${journalLine.credit}), 0)::text`,
        })
        .from(journalLine)
        .innerJoin(
          journalEntry,
          and(
            eq(journalEntry.id, journalLine.entryId),
            eq(journalEntry.tenantId, tenantId),
            legalEntityCond(journalEntry.legalEntityId, legalEntityId),
            eq(journalEntry.status, 'POSTED'),
            sql`${journalEntry.sourceType} is distinct from ${CARRY_FORWARD_SOURCE}`,
          ),
        )
        .innerJoin(ledgerAccount, and(
          eq(ledgerAccount.id, journalLine.accountId),
          eq(ledgerAccount.tenantId, tenantId),
          legalEntityCond(ledgerAccount.legalEntityId, legalEntityId),
        ))
        .where(and(
          eq(journalLine.tenantId, tenantId),
          sql`${ledgerAccount.accountType} in ('REVENUE', 'EXPENSE')`,
          period ? sql`to_char(${journalEntry.voucherDate}, 'YYYY-MM') = ${period}` : undefined,
        ))
        .groupBy(ledgerAccount.id, ledgerAccount.accountCode, ledgerAccount.accountName, ledgerAccount.accountType)
        .orderBy(ledgerAccount.accountCode);
      const revenue = rows
        .filter((item) => item.accountType === 'REVENUE')
        .map((item) => ({ accountId: item.accountId, accountCode: item.accountCode, accountName: item.accountName,
          amount: new Dec(item.credit).minus(item.debit).toFixed(6) }))
        .filter((item) => new Dec(item.amount).abs().gt(0));
      const expense = rows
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
    });
  }

  async getCashFlow(tenantId: string, period?: string, legalEntityId?: string | null) {
    // 直接法：按含现金类科目凭证的对方科目归类，现金账户之间的内部划转不影响现金流量。
    return withTenant(this.database, tenantId, async (tx) => {
      const entryScope = and(
        eq(journalEntry.tenantId, tenantId),
        legalEntityCond(journalEntry.legalEntityId, legalEntityId),
        eq(journalEntry.status, 'POSTED'),
      );
      const accountScope = and(
        eq(ledgerAccount.tenantId, tenantId),
        legalEntityCond(ledgerAccount.legalEntityId, legalEntityId),
      );
      const cashCodes = sql.join(CASH_ACCOUNT_CODES.map((code) => sql`${code}`), sql`, `);
      const cashBalance = async (dateCond: SQL | undefined) => {
        const [row] = await tx
          .select({ total: sql<string>`coalesce(sum(${journalLine.debit} - ${journalLine.credit}), 0)::text` })
          .from(journalLine)
          .innerJoin(journalEntry, and(eq(journalEntry.id, journalLine.entryId), entryScope))
          .innerJoin(ledgerAccount, and(eq(ledgerAccount.id, journalLine.accountId), accountScope))
          .where(and(
            eq(journalLine.tenantId, tenantId),
            sql`${ledgerAccount.accountCode} in (${cashCodes})`,
            dateCond,
          ));
        return new Dec(row?.total ?? '0');
      };
      const openingCash = period
        ? await cashBalance(sql`to_char(${journalEntry.voucherDate}, 'YYYY-MM') < ${period}`)
        : new Dec(0);
      const ledgerCash = await cashBalance(period
        ? sql`to_char(${journalEntry.voucherDate}, 'YYYY-MM') <= ${period}`
        : undefined);
      const rows = await tx
        .select({
          accountId: ledgerAccount.id,
          accountCode: ledgerAccount.accountCode,
          accountName: ledgerAccount.accountName,
          amount: sql<string>`coalesce(sum(${journalLine.credit} - ${journalLine.debit}), 0)::text`,
        })
        .from(journalLine)
        .innerJoin(journalEntry, and(eq(journalEntry.id, journalLine.entryId), entryScope))
        .innerJoin(ledgerAccount, and(eq(ledgerAccount.id, journalLine.accountId), accountScope))
        .where(and(
          eq(journalLine.tenantId, tenantId),
          period ? sql`to_char(${journalEntry.voucherDate}, 'YYYY-MM') = ${period}` : undefined,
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
        .groupBy(ledgerAccount.id, ledgerAccount.accountCode, ledgerAccount.accountName)
        .orderBy(ledgerAccount.accountCode);
      const buckets: Record<CashFlowActivity, { accountId: string; accountCode: string; accountName: string; amount: Decimal }[]> = {
        operating: [],
        investing: [],
        financing: [],
      };
      for (const row of rows) {
        const amount = new Dec(row.amount);
        if (amount.isZero()) continue;
        buckets[cashFlowActivity(row.accountCode)].push({
          accountId: row.accountId,
          accountCode: row.accountCode,
          accountName: row.accountName,
          amount,
        });
      }
      const toLines = (items: typeof buckets.operating) => items.map((item) => ({
        accountId: item.accountId,
        accountCode: item.accountCode,
        accountName: item.accountName,
        amount: item.amount.toFixed(6),
      }));
      const sum = (items: typeof buckets.operating) => items.reduce((total, item) => total.plus(item.amount), new Dec(0));
      const totalOperating = sum(buckets.operating);
      const totalInvesting = sum(buckets.investing);
      const totalFinancing = sum(buckets.financing);
      const netCashFlow = totalOperating.plus(totalInvesting).plus(totalFinancing);
      const endingCash = openingCash.plus(netCashFlow);
      return {
        period: period ?? null,
        asOfDate: period ? periodEndDate(period) : null,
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

  private async getJournalEntryInTx(tx: Database, tenantId: string, id: string, legalEntityId?: string | null) {
    const [entry] = await tx.select().from(journalEntry).where(this.entryBookScope(id, tenantId, legalEntityId)).limit(1);
    if (!entry) throw new NotFoundException({ code: ERROR_CODES.SYSTEM_NOT_FOUND, message: t('err.the-journal-entry-does-not-exist') });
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
        originalDebit: journalLine.originalDebit,
        originalCredit: journalLine.originalCredit,
        currency: journalLine.currency,
        exchangeRate: journalLine.exchangeRate,
        departmentId: journalLine.departmentId,
        projectId: journalLine.projectId,
        customerId: journalLine.customerId,
        supplierId: journalLine.supplierId,
      })
      .from(journalLine)
      .leftJoin(ledgerAccount, eq(ledgerAccount.id, journalLine.accountId))
      .where(eq(journalLine.entryId, id))
      .orderBy(asc(journalLine.lineNo));
    const [reversal] = await tx.select({ id: journalEntry.id, voucherNo: journalEntry.voucherNo }).from(journalEntry)
      .where(and(eq(journalEntry.tenantId, tenantId), eq(journalEntry.reversalOfId, id)));
    const [original] = entry.reversalOfId ? await tx.select({ id: journalEntry.id, voucherNo: journalEntry.voucherNo }).from(journalEntry)
      .where(and(eq(journalEntry.tenantId, tenantId), eq(journalEntry.id, entry.reversalOfId))) : [];
    const [counterparty] = entry.counterpartyLegalEntityId ? await tx.select({
      id: legalEntity.id, entityCode: legalEntity.entityCode, entityName: legalEntity.entityName,
    }).from(legalEntity)
      .where(and(eq(legalEntity.tenantId, tenantId), eq(legalEntity.id, entry.counterpartyLegalEntityId))) : [];
    return { ...entry, lines, reversal: reversal ?? null, original: original ?? null, counterparty: counterparty ?? null };
  }
}

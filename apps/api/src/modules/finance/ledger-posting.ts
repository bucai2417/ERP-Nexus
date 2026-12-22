import { BadRequestException } from '@nestjs/common';
import { Decimal } from 'decimal.js';
import { and, eq } from 'drizzle-orm';
import { ERROR_CODES } from '@nexus/shared';
import { nextDocumentNo } from '../../common/document-number';
import type { Database } from '../../db/client';
import { journalEntry, journalLine, ledgerAccount } from '../../db/schema';
import { assertOpenPeriod } from './accounting-period.service';
import { t } from '../../common/i18n';

const Money = Decimal.clone({ precision: 40, rounding: Decimal.ROUND_HALF_UP });

export const DEFAULT_ACCOUNTS: Record<string, { name: string; type: string }> = {
  '1002': { name: '银行存款', type: 'ASSET' },
  '1122': { name: '应收账款', type: 'ASSET' },
  '1405': { name: '库存商品', type: 'ASSET' },
  '1403': { name: '原材料', type: 'ASSET' },
  '1602': { name: '累计折旧', type: 'ASSET' },
  '5001': { name: '生产成本', type: 'ASSET' },
  '2202': { name: '应付账款', type: 'LIABILITY' },
  '2221': { name: '应交税费', type: 'LIABILITY' },
  '2241': { name: '其他应付款', type: 'LIABILITY' },
  '4103': { name: '本年利润', type: 'EQUITY' },
  '4104': { name: '未分配利润', type: 'EQUITY' },
  '6001': { name: '主营业务收入', type: 'REVENUE' },
  '6602': { name: '管理费用', type: 'EXPENSE' },
};

export const CARRY_FORWARD_SOURCE = 'CARRY_FORWARD';
export const PROFIT_ACCOUNT_CODE = '4103';
export const RETAINED_EARNINGS_CODE = '4104';
export const YEAR_CLOSE_SOURCE = 'YEAR_CLOSE';
export const DEPRECIATION_EXPENSE_CODE = '6602';
export const ACCUMULATED_DEPRECIATION_CODE = '1602';
export const RAW_MATERIAL_CODE = '1403';
export const PRODUCTION_COST_CODE = '5001';
export const FINISHED_GOODS_CODE = '1405';

export async function ensureDefaultAccounts(tx: Database, tenantId: string) {
  const existing = await tx
    .select({ id: ledgerAccount.id, accountCode: ledgerAccount.accountCode })
    .from(ledgerAccount)
    .where(eq(ledgerAccount.tenantId, tenantId));
  const map = new Map(existing.map((a) => [a.accountCode, a.id]));
  const missing = Object.entries(DEFAULT_ACCOUNTS).filter(([code]) => !map.has(code));
  if (missing.length) {
    await tx
      .insert(ledgerAccount)
      .values(missing.map(([code, def]) => ({ tenantId, accountCode: code, accountName: def.name, accountType: def.type })))
      .onConflictDoNothing();
    const rows = await tx
      .select({ id: ledgerAccount.id, accountCode: ledgerAccount.accountCode })
      .from(ledgerAccount)
      .where(eq(ledgerAccount.tenantId, tenantId));
    return new Map(rows.map((r) => [r.accountCode, r.id]));
  }
  return map;
}

export interface AutoJournalLine {
  accountCode: string;
  summary?: string;
  debit?: string;
  credit?: string;
}

export async function postAutoJournal(
  tx: Database,
  tenantId: string,
  legalEntityId: string | null,
  input: {
    voucherDate: string;
    description: string;
    sourceType: string;
    sourceId?: string | null;
    sourceNo?: string | null;
    createdBy?: string | null;
    lines: AutoJournalLine[];
  },
): Promise<string> {
  await assertOpenPeriod(tx, tenantId, input.voucherDate);
  const accounts = await ensureDefaultAccounts(tx, tenantId);
  const active = await tx.select({ id: ledgerAccount.id }).from(ledgerAccount)
    .where(and(eq(ledgerAccount.tenantId, tenantId), eq(ledgerAccount.status, 'ACTIVE')));
  const activeIds = new Set(active.map(a => a.id));
  let totalDebit = new Money(0);
  let totalCredit = new Money(0);
  const lines = input.lines.map((l, idx) => {
    const accountId = accounts.get(l.accountCode);
    if (!accountId || !activeIds.has(accountId)) {
      throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message: t('err.ledger.accountNotFound', { code: l.accountCode }) });
    }
    const debit = new Money(l.debit ?? '0');
    const credit = new Money(l.credit ?? '0');
    if (!debit.isFinite() || !credit.isFinite() || debit.lt(0) || credit.lt(0)
      || (debit.gt(0) && credit.gt(0)) || (debit.eq(0) && credit.eq(0))) {
      throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message: t('err.each-journal-line-needs-a-positive-amount-on-e') });
    }
    totalDebit = totalDebit.plus(debit);
    totalCredit = totalCredit.plus(credit);
    return { lineNo: idx + 1, accountId, summary: l.summary ?? null, debit: debit.toFixed(6), credit: credit.toFixed(6) };
  });
  if (!totalDebit.eq(totalCredit) || totalDebit.lte(0)) {
    throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message: t('err.the-journal-entry-is-not-balanced') });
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
      sourceType: input.sourceType,
      sourceId: input.sourceId ?? null,
      sourceNo: input.sourceNo ?? null,
      status: 'POSTED',
      totalDebit: totalDebit.toFixed(6),
      totalCredit: totalCredit.toFixed(6),
      createdBy: input.createdBy ?? null,
    })
    .returning({ id: journalEntry.id });
  await tx.insert(journalLine).values(lines.map((l) => ({ tenantId, entryId: entry.id, ...l })));
  return entry.id;
}

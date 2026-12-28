import { BadRequestException } from '@nestjs/common';
import { Decimal } from 'decimal.js';
import { and, eq } from 'drizzle-orm';
import { ERROR_CODES } from '@nexus/shared';
import { nextDocumentNo } from '../../common/document-number';
import { journalSequenceScope, legalEntityCond } from '../../common/books';
import type { Database } from '../../db/client';
import { journalEntry, journalLine, ledgerAccount, tenant } from '../../db/schema';
import { assertOpenPeriod } from './accounting-period.service';
import { t } from '../../common/i18n';

const Money = Decimal.clone({ precision: 40, rounding: Decimal.ROUND_HALF_UP });

export const DEFAULT_ACCOUNTS: Record<string, { name: string; type: string }> = {
  '1002': { name: '银行存款', type: 'ASSET' },
  '1122': { name: '应收账款', type: 'ASSET' },
  '1221': { name: '坏账准备', type: 'ASSET' },
  '1405': { name: '库存商品', type: 'ASSET' },
  '1403': { name: '原材料', type: 'ASSET' },
  '1602': { name: '累计折旧', type: 'ASSET' },
  '1601': { name: '固定资产', type: 'ASSET' },
  '1603': { name: '固定资产清理', type: 'ASSET' },
  '1604': { name: '固定资产减值准备', type: 'ASSET' },
  '5001': { name: '生产成本', type: 'ASSET' },
  '5101': { name: '制造费用', type: 'EXPENSE' },
  '2202': { name: '应付账款', type: 'LIABILITY' },
  '2211': { name: '应付职工薪酬', type: 'LIABILITY' },
  '2221': { name: '应交税费', type: 'LIABILITY' },
  '2222': { name: '应交所得税', type: 'LIABILITY' },
  '2241': { name: '其他应付款', type: 'LIABILITY' },
  '4002': { name: '其他综合收益', type: 'EQUITY' },
  '4103': { name: '本年利润', type: 'EQUITY' },
  '4104': { name: '未分配利润', type: 'EQUITY' },
  '6001': { name: '主营业务收入', type: 'REVENUE' },
  '6301': { name: '营业外收入', type: 'REVENUE' },
  '6403': { name: '税金及附加', type: 'EXPENSE' },
  '6801': { name: '所得税费用', type: 'EXPENSE' },
  '6602': { name: '管理费用', type: 'EXPENSE' },
  '6603': { name: '财务费用—汇兑损益', type: 'EXPENSE' },
  '6701': { name: '资产减值损失', type: 'EXPENSE' },
  '6702': { name: '信用减值损失', type: 'EXPENSE' },
  '6711': { name: '营业外支出', type: 'EXPENSE' },
};

export const CARRY_FORWARD_SOURCE = 'CARRY_FORWARD';
export const PROFIT_ACCOUNT_CODE = '4103';
export const RETAINED_EARNINGS_CODE = '4104';
export const YEAR_CLOSE_SOURCE = 'YEAR_CLOSE';
export const DEPRECIATION_EXPENSE_CODE = '6602';
export const ACCUMULATED_DEPRECIATION_CODE = '1602';
export const FIXED_ASSET_CODE = '1601';
export const ASSET_CLEARING_CODE = '1603';
export const CASH_CODE = '1002';
export const CASH_ACCOUNT_CODES = ['1001', '1002', '1012'];
export const NON_OPERATING_INCOME_CODE = '6301';
export const NON_OPERATING_EXPENSE_CODE = '6711';
export const ASSET_DISPOSAL_SOURCE = 'ASSET_DISPOSAL';
export const RAW_MATERIAL_CODE = '1403';
export const PRODUCTION_COST_CODE = '5001';
export const FINISHED_GOODS_CODE = '1405';
export const ACCOUNTS_PAYABLE_CODE = '2202';
export const QUALITY_INSPECTION_SOURCE = 'QUALITY_INSPECTION';
export const PAYROLL_PAYABLE_CODE = '2211';
export const OTHER_PAYABLE_CODE = '2241';
export const PRODUCTION_COST_SOURCE = 'PRODUCTION_COST';
export const ASSET_IMPAIRMENT_LOSS_CODE = '6701';
export const ASSET_IMPAIRMENT_PROVISION_CODE = '1604';
export const MANUFACTURING_OVERHEAD_CODE = '5101';
export const ASSET_IMPAIRMENT_SOURCE = 'ASSET_IMPAIRMENT';
export const FX_REVALUATION_CODE = '6603';
export const FX_REVALUATION_SOURCE = 'FX_REVALUATION';
export const BAD_DEBT_PROVISION_CODE = '1221';
export const BAD_DEBT_EXPENSE_CODE = '6702';
export const BAD_DEBT_PROVISION_SOURCE = 'BAD_DEBT_PROVISION';
export const INCOME_TAX_CODE = '2222';
export const INCOME_TAX_EXPENSE_CODE = '6801';
export const INCOME_TAX_SOURCE = 'INCOME_TAX_SETTLEMENT';
export const SURCHARGE_EXPENSE_CODE = '6403';
export const SURCHARGE_SOURCE = 'TAX_SURCHARGE';
export const INPUT_TAX_TRANSFER_CODE = '2221';
export const INPUT_TAX_TRANSFER_SOURCE = 'INPUT_TAX_TRANSFER';
export const PAYROLL_ACCRUAL_SOURCE = 'PAYROLL_ACCRUAL';
export const PAYROLL_PAYMENT_SOURCE = 'PAYROLL_PAYMENT';
export const PAYROLL_EXPENSE_CODE = '6602';
export const TAX_PAYABLE_CODE = '2221';

export async function ensureDefaultAccounts(tx: Database, tenantId: string, legalEntityId: string | null = null) {
  const bookId = legalEntityId ?? null;
  const scope = and(eq(ledgerAccount.tenantId, tenantId), legalEntityCond(ledgerAccount.legalEntityId, bookId));
  const existing = await tx
    .select({ id: ledgerAccount.id, accountCode: ledgerAccount.accountCode })
    .from(ledgerAccount)
    .where(scope);
  const map = new Map(existing.map((a) => [a.accountCode, a.id]));
  const missing = Object.entries(DEFAULT_ACCOUNTS).filter(([code]) => !map.has(code));
  if (missing.length) {
    await tx
      .insert(ledgerAccount)
      .values(missing.map(([code, def]) => ({
        tenantId, legalEntityId: bookId, accountCode: code, accountName: def.name, accountType: def.type,
      })))
      .onConflictDoNothing();
    const rows = await tx
      .select({ id: ledgerAccount.id, accountCode: ledgerAccount.accountCode })
      .from(ledgerAccount)
      .where(scope);
    return new Map(rows.map((r) => [r.accountCode, r.id]));
  }
  return map;
}

export interface AutoJournalLine {
  accountCode: string;
  summary?: string;
  debit?: string;
  credit?: string;
  currency?: string;
  originalDebit?: string;
  originalCredit?: string;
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
  const bookId = legalEntityId ?? null;
  await assertOpenPeriod(tx, tenantId, input.voucherDate, bookId);
  const accounts = await ensureDefaultAccounts(tx, tenantId, bookId);
  const active = await tx.select({ id: ledgerAccount.id }).from(ledgerAccount)
    .where(and(eq(ledgerAccount.tenantId, tenantId), legalEntityCond(ledgerAccount.legalEntityId, bookId), eq(ledgerAccount.status, 'ACTIVE')));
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
    return {
      lineNo: idx + 1, accountId, summary: l.summary ?? null,
      debit: debit.toFixed(6), credit: credit.toFixed(6),
      ...(l.currency ? { currency: l.currency } : {}),
      ...(l.originalDebit ? { originalDebit: new Money(l.originalDebit).toFixed(6) } : {}),
      ...(l.originalCredit ? { originalCredit: new Money(l.originalCredit).toFixed(6) } : {}),
    };
  });
  if (!totalDebit.eq(totalCredit) || totalDebit.lte(0)) {
    throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message: t('err.the-journal-entry-is-not-balanced') });
  }
  const voucherNo = await nextDocumentNo(tx, tenantId, journalSequenceScope(bookId), 'JE');
  const [tenantRow] = await tx.select({ voucherReviewMode: tenant.voucherReviewMode }).from(tenant).where(eq(tenant.id, tenantId)).limit(1);
  const reviewRequired = tenantRow?.voucherReviewMode === 'REVIEW';
  const [entry] = await tx
    .insert(journalEntry)
    .values({
      tenantId,
      legalEntityId: bookId,
      voucherNo,
      voucherDate: input.voucherDate,
      description: input.description.slice(0, 300),
      sourceType: input.sourceType,
      sourceId: input.sourceId ?? null,
      sourceNo: input.sourceNo ?? null,
      status: reviewRequired ? 'DRAFT' : 'POSTED',
      totalDebit: totalDebit.toFixed(6),
      totalCredit: totalCredit.toFixed(6),
      createdBy: input.createdBy ?? null,
    })
    .returning({ id: journalEntry.id });
  await tx.insert(journalLine).values(lines.map((l) => ({ tenantId, entryId: entry.id, ...l })));
  return entry.id;
}

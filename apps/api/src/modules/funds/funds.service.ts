import { BadRequestException, ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { and, asc, desc, eq, gte, isNull, lte, or, sql } from 'drizzle-orm';
import { Decimal } from 'decimal.js';
import type {
  BankAccountCreateInput,
  BankAccountUpdateInput,
  BankStatementImportInput,
  ExchangeRateCreateInput,
  FundTransferCreateInput,
} from '@nexus/shared';
import { ERROR_CODES } from '@nexus/shared';
import { nextDocumentNo } from '../../common/document-number';
import type { PageQuery } from '../../common/pagination';
import type { Database } from '../../db/client';
import { bankAccount, bankStatementLine, exchangeRate, financePayment, fundTransfer, purchaseOrder, salesOrder } from '../../db/schema';
import { withTenant } from '../../db/tenant-tx';
import { AuditService } from '../platform/audit.service';
import { DATABASE } from '../platform/database.token';
import { t } from '../../common/i18n';

export interface FundsRequestMeta {
  requestId?: string | null;
  clientIp?: string | null;
}

const ZERO = new Decimal(0);

function maskAccountNo(value: string | null): string | null {
  if (!value) return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  return trimmed.length <= 4 ? '****' : `****${trimmed.slice(-4)}`;
}

function accountView<T extends { accountNo: string | null }>(row: T) {
  return { ...row, accountNo: maskAccountNo(row.accountNo) };
}

@Injectable()
export class FundsService {
  constructor(
    @Inject(DATABASE) private readonly database: Database,
    private readonly audit: AuditService,
  ) {}

  private async requireAccount(tx: Database, tenantId: string, id: string, lock = false) {
    const query = tx.select().from(bankAccount).where(and(eq(bankAccount.tenantId, tenantId), eq(bankAccount.id, id)));
    const [account] = lock ? await query.for('update') : await query;
    if (!account) throw new NotFoundException({ code: ERROR_CODES.SYSTEM_NOT_FOUND, message: t('err.the-fund-account-does-not-exist') });
    return account;
  }

  private async accountBalance(tx: Database, tenantId: string, account: { id: string; openingBalance: string }) {
    const [pay] = await tx
      .select({
        receipts: sql<string>`coalesce(sum(case when ${financePayment.direction} = 'RECEIPT' then ${financePayment.amount} else 0 end), 0)::text`,
        payments: sql<string>`coalesce(sum(case when ${financePayment.direction} = 'PAYMENT' then ${financePayment.amount} else 0 end), 0)::text`,
      })
      .from(financePayment)
      .where(and(eq(financePayment.tenantId, tenantId), eq(financePayment.accountId, account.id), eq(financePayment.status, 'APPROVED')));
    const [out] = await tx
      .select({ total: sql<string>`coalesce(sum(${fundTransfer.amount}), 0)::text` })
      .from(fundTransfer)
      .where(and(eq(fundTransfer.tenantId, tenantId), eq(fundTransfer.fromAccountId, account.id)));
    const [inc] = await tx
      .select({ total: sql<string>`coalesce(sum(${fundTransfer.amount}), 0)::text` })
      .from(fundTransfer)
      .where(and(eq(fundTransfer.tenantId, tenantId), eq(fundTransfer.toAccountId, account.id)));
    return new Decimal(account.openingBalance)
      .plus(pay?.receipts ?? '0')
      .minus(pay?.payments ?? '0')
      .minus(out?.total ?? '0')
      .plus(inc?.total ?? '0');
  }

  async listAccounts(tenantId: string) {
    return withTenant(this.database, tenantId, async (tx) => {
      const accounts = await tx
        .select()
        .from(bankAccount)
        .where(eq(bankAccount.tenantId, tenantId))
        .orderBy(asc(bankAccount.accountCode));
      const items = [];
      for (const account of accounts) {
        const balance = await this.accountBalance(tx, tenantId, account);
        items.push({ ...accountView(account), balance: balance.toFixed(6) });
      }
      return { items };
    });
  }

  async createAccount(tenantId: string, actorId: string, legalEntityId: string | null, input: BankAccountCreateInput, meta: FundsRequestMeta) {
    return withTenant(this.database, tenantId, async (tx) => {
      const [existing] = await tx
        .select({ id: bankAccount.id })
        .from(bankAccount)
        .where(and(eq(bankAccount.tenantId, tenantId), eq(bankAccount.accountCode, input.accountCode)))
        .limit(1);
      if (existing) throw new ConflictException({ code: ERROR_CODES.CONFLICT_DUPLICATE, message: t('err.the-fund-account-code-already-exists') });
      const [row] = await tx
        .insert(bankAccount)
        .values({
          tenantId,
          legalEntityId,
          accountCode: input.accountCode,
          accountName: input.accountName,
          accountType: input.accountType,
          bankName: input.bankName || null,
          accountNo: input.accountNo || null,
          currency: input.currency.toUpperCase(),
          openingBalance: new Decimal(input.openingBalance).toFixed(6),
          status: input.status,
          remark: input.remark || null,
        })
        .returning();
      await this.audit.record(tx, {
        tenantId,
        userId: actorId,
        action: 'funds.account.create',
        resourceType: 'bank_account',
        resourceId: row.id,
        payload: { accountCode: row.accountCode, accountName: row.accountName, accountType: row.accountType, currency: row.currency, openingBalance: row.openingBalance },
        ...meta,
      });
      const balance = await this.accountBalance(tx, tenantId, row);
      return { ...accountView(row), balance: balance.toFixed(6) };
    });
  }

  async updateAccount(tenantId: string, actorId: string, id: string, input: BankAccountUpdateInput, meta: FundsRequestMeta) {
    return withTenant(this.database, tenantId, async (tx) => {
      const account = await this.requireAccount(tx, tenantId, id, true);
      const patch: Record<string, unknown> = { updatedAt: new Date() };
      if (input.accountName !== undefined) patch.accountName = input.accountName;
      if (input.accountType !== undefined) patch.accountType = input.accountType;
      if (input.bankName !== undefined) patch.bankName = input.bankName || null;
      if (input.accountNo !== undefined) patch.accountNo = input.accountNo || null;
      if (input.currency !== undefined) patch.currency = input.currency.toUpperCase();
      if (input.openingBalance !== undefined) patch.openingBalance = new Decimal(input.openingBalance).toFixed(6);
      if (input.status !== undefined) patch.status = input.status;
      if (input.remark !== undefined) patch.remark = input.remark || null;
      const [row] = await tx.update(bankAccount).set(patch).where(and(eq(bankAccount.tenantId, tenantId), eq(bankAccount.id, id))).returning();
      await this.audit.record(tx, {
        tenantId,
        userId: actorId,
        action: 'funds.account.update',
        resourceType: 'bank_account',
        resourceId: id,
        payload: { accountCode: account.accountCode, changes: Object.keys(patch).filter((k) => k !== 'updatedAt') },
        ...meta,
      });
      const balance = await this.accountBalance(tx, tenantId, row);
      return { ...accountView(row), balance: balance.toFixed(6) };
    });
  }

  async listTransfers(tenantId: string) {
    return withTenant(this.database, tenantId, async (tx) => {
      const rows = await tx
        .select()
        .from(fundTransfer)
        .where(eq(fundTransfer.tenantId, tenantId))
        .orderBy(desc(fundTransfer.createdAt), desc(fundTransfer.id))
        .limit(200);
      const accounts = await tx.select({ id: bankAccount.id, accountName: bankAccount.accountName }).from(bankAccount).where(eq(bankAccount.tenantId, tenantId));
      const names = new Map(accounts.map((a) => [a.id, a.accountName]));
      return {
        items: rows.map((r) => ({
          ...r,
          fromAccountName: names.get(r.fromAccountId) ?? null,
          toAccountName: names.get(r.toAccountId) ?? null,
        })),
      };
    });
  }

  async createTransfer(tenantId: string, actorId: string, legalEntityId: string | null, input: FundTransferCreateInput, meta: FundsRequestMeta) {
    if (input.fromAccountId === input.toAccountId) {
      throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message: t('err.the-source-and-destination-accounts-cannot-be-') });
    }
    return withTenant(this.database, tenantId, async (tx) => {
      const from = await this.requireAccount(tx, tenantId, input.fromAccountId, true);
      const to = await this.requireAccount(tx, tenantId, input.toAccountId, true);
      if (from.status !== 'ACTIVE' || to.status !== 'ACTIVE') {
        throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message: t('err.the-fund-account-is-disabled') });
      }
      if (from.currency !== to.currency) {
        throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message: t('err.the-source-and-destination-accounts-use-differ') });
      }
      const amount = new Decimal(input.amount);
      const available = await this.accountBalance(tx, tenantId, from);
      if (amount.gt(available)) {
        throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message: t('err.the-source-account-balance-is-insufficient') });
      }
      const transferNo = await nextDocumentNo(tx, tenantId, 'FUND_TRANSFER', 'FT');
      const [row] = await tx
        .insert(fundTransfer)
        .values({
          tenantId,
          legalEntityId,
          transferNo,
          fromAccountId: input.fromAccountId,
          toAccountId: input.toAccountId,
          amount: amount.toFixed(6),
          transferDate: input.transferDate,
          remark: input.remark || null,
          createdBy: actorId,
        })
        .returning();
      await this.audit.record(tx, {
        tenantId,
        userId: actorId,
        action: 'funds.transfer.create',
        resourceType: 'fund_transfer',
        resourceId: row.id,
        payload: { transferNo, fromAccountId: input.fromAccountId, toAccountId: input.toAccountId, amount: row.amount },
        ...meta,
      });
      return { ...row, fromAccountName: from.accountName, toAccountName: to.accountName };
    });
  }

  async listStatement(tenantId: string, query: PageQuery & { accountId?: string; status?: string }) {
    return withTenant(this.database, tenantId, async (tx) => {
      const conditions = [eq(bankStatementLine.tenantId, tenantId)];
      if (query.accountId) conditions.push(eq(bankStatementLine.accountId, query.accountId));
      if (query.status && query.status !== 'ALL') conditions.push(eq(bankStatementLine.status, query.status));
      const where = and(...conditions);
      const [countRow] = await tx.select({ count: sql<number>`count(*)::int` }).from(bankStatementLine).where(where);
      const rows = await tx
        .select()
        .from(bankStatementLine)
        .where(where)
        .orderBy(desc(bankStatementLine.transactionDate), desc(bankStatementLine.lineNo))
        .limit(query.size)
        .offset((query.page - 1) * query.size);
      const accounts = await tx.select({ id: bankAccount.id, accountName: bankAccount.accountName }).from(bankAccount).where(eq(bankAccount.tenantId, tenantId));
      const names = new Map(accounts.map((a) => [a.id, a.accountName]));
      return {
        items: rows.map((r) => ({ ...r, accountName: names.get(r.accountId) ?? null })),
        total: countRow?.count ?? 0,
        page: query.page,
        size: query.size,
      };
    });
  }

  private async autoMatchLine(
    tx: Database,
    tenantId: string,
    accountId: string,
    line: { direction: string; amount: string; transactionDate: string },
  ): Promise<string | null> {
    const direction = line.direction === 'IN' ? 'RECEIPT' : 'PAYMENT';
    const base = new Date(`${line.transactionDate}T00:00:00Z`);
    const from = new Date(base.getTime() - 7 * 86400000).toISOString().slice(0, 10);
    const to = new Date(base.getTime() + 7 * 86400000).toISOString().slice(0, 10);
    const [payment] = await tx
      .select({ id: financePayment.id })
      .from(financePayment)
      .where(
        and(
          eq(financePayment.tenantId, tenantId),
          eq(financePayment.status, 'APPROVED'),
          eq(financePayment.direction, direction),
          eq(financePayment.amount, new Decimal(line.amount).toFixed(6)),
          gte(financePayment.paymentDate, from),
          lte(financePayment.paymentDate, to),
          or(eq(financePayment.accountId, accountId), isNull(financePayment.accountId))!,
          sql`not exists (select 1 from bank_statement_line b where b.tenant_id = ${tenantId} and b.matched_payment_id = ${financePayment.id} and b.status = 'MATCHED')`,
        ),
      )
      .orderBy(asc(financePayment.paymentDate), asc(financePayment.id))
      .limit(1);
    return payment?.id ?? null;
  }

  async importStatement(tenantId: string, actorId: string, input: BankStatementImportInput, meta: FundsRequestMeta) {
    return withTenant(this.database, tenantId, async (tx) => {
      const account = await this.requireAccount(tx, tenantId, input.accountId);
      if (account.status !== 'ACTIVE') {
        throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message: t('err.the-fund-account-is-disabled') });
      }
      const [maxRow] = await tx
        .select({ max: sql<number>`coalesce(max(${bankStatementLine.lineNo}), 0)::int` })
        .from(bankStatementLine)
        .where(and(eq(bankStatementLine.tenantId, tenantId), eq(bankStatementLine.accountId, input.accountId)));
      let lineNo = maxRow?.max ?? 0;
      let imported = 0;
      let matched = 0;
      let skipped = 0;
      for (const line of input.lines) {
        if (line.bankRef) {
          const [dup] = await tx
            .select({ id: bankStatementLine.id })
            .from(bankStatementLine)
            .where(
              and(
                eq(bankStatementLine.tenantId, tenantId),
                eq(bankStatementLine.accountId, input.accountId),
                eq(bankStatementLine.bankRef, line.bankRef),
              ),
            )
            .limit(1);
          if (dup) {
            skipped += 1;
            continue;
          }
        }
        lineNo += 1;
        const [row] = await tx
          .insert(bankStatementLine)
          .values({
            tenantId,
            accountId: input.accountId,
            lineNo,
            transactionDate: line.transactionDate,
            direction: line.direction,
            amount: new Decimal(line.amount).toFixed(6),
            counterpartyName: line.counterpartyName || null,
            summary: line.summary || null,
            bankRef: line.bankRef || null,
          })
          .returning();
        imported += 1;
        const paymentId = await this.autoMatchLine(tx, tenantId, input.accountId, line);
        if (paymentId) {
          await tx
            .update(bankStatementLine)
            .set({ status: 'MATCHED', matchedPaymentId: paymentId })
            .where(eq(bankStatementLine.id, row.id));
          matched += 1;
        }
      }
      await this.audit.record(tx, {
        tenantId,
        userId: actorId,
        action: 'funds.statement.import',
        resourceType: 'bank_statement_line',
        resourceId: input.accountId,
        payload: { accountId: input.accountId, imported, matched, skipped },
        ...meta,
      });
      return { imported, matched, unmatched: imported - matched, skipped };
    });
  }

  async matchStatementLine(tenantId: string, actorId: string, lineId: string, paymentId: string, meta: FundsRequestMeta) {
    return withTenant(this.database, tenantId, async (tx) => {
      const [line] = await tx
        .select()
        .from(bankStatementLine)
        .where(and(eq(bankStatementLine.tenantId, tenantId), eq(bankStatementLine.id, lineId)))
        .for('update');
      if (!line) throw new NotFoundException({ code: ERROR_CODES.SYSTEM_NOT_FOUND, message: t('err.the-bank-statement-line-does-not-exist') });
      if (line.status === 'MATCHED') {
        throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message: t('err.this-statement-line-is-already-matched') });
      }
      const [payment] = await tx
        .select()
        .from(financePayment)
        .where(and(eq(financePayment.tenantId, tenantId), eq(financePayment.id, paymentId)));
      if (!payment) throw new NotFoundException({ code: ERROR_CODES.SYSTEM_NOT_FOUND, message: t('err.the-payment-record-does-not-exist') });
      if (payment.status !== 'APPROVED') {
        throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message: t('err.only-an-approved-payment-can-be-matched-to-a-b') });
      }
      const expectedDirection = line.direction === 'IN' ? 'RECEIPT' : 'PAYMENT';
      if (payment.direction !== expectedDirection || !new Decimal(payment.amount).eq(line.amount)) {
        throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message: t('err.the-payment-and-the-statement-line-differ-in-d') });
      }
      const [taken] = await tx
        .select({ id: bankStatementLine.id })
        .from(bankStatementLine)
        .where(and(eq(bankStatementLine.tenantId, tenantId), eq(bankStatementLine.matchedPaymentId, paymentId), eq(bankStatementLine.status, 'MATCHED')))
        .limit(1);
      if (taken) throw new ConflictException({ code: ERROR_CODES.CONFLICT_DUPLICATE, message: t('err.this-payment-is-already-matched-to-another-sta') });
      const [row] = await tx
        .update(bankStatementLine)
        .set({ status: 'MATCHED', matchedPaymentId: paymentId })
        .where(eq(bankStatementLine.id, lineId))
        .returning();
      await this.audit.record(tx, {
        tenantId,
        userId: actorId,
        action: 'funds.statement.match',
        resourceType: 'bank_statement_line',
        resourceId: lineId,
        payload: { paymentId, paymentNo: payment.paymentNo },
        ...meta,
      });
      return row;
    });
  }

  async getSummary(tenantId: string) {
    return withTenant(this.database, tenantId, async (tx) => {
      const accounts = await tx.select().from(bankAccount).where(eq(bankAccount.tenantId, tenantId));
      let accountTotal = ZERO;
      for (const account of accounts) {
        accountTotal = accountTotal.plus(await this.accountBalance(tx, tenantId, account));
      }
      const payments = await tx
        .select({ direction: financePayment.direction, amount: financePayment.amount, paymentDate: financePayment.paymentDate })
        .from(financePayment)
        .where(and(eq(financePayment.tenantId, tenantId), eq(financePayment.status, 'APPROVED')));
      let received = ZERO;
      let paid = ZERO;
      const months = new Map<string, { inflow: Decimal; outflow: Decimal }>();
      for (const p of payments) {
        const month = p.paymentDate.slice(0, 7);
        const bucket = months.get(month) ?? { inflow: ZERO, outflow: ZERO };
        if (p.direction === 'RECEIPT') {
          received = received.plus(p.amount);
          bucket.inflow = bucket.inflow.plus(p.amount);
        } else {
          paid = paid.plus(p.amount);
          bucket.outflow = bucket.outflow.plus(p.amount);
        }
        months.set(month, bucket);
      }
      const monthly = [...months.entries()]
        .sort(([a], [b]) => a.localeCompare(b))
        .slice(-6)
        .map(([month, v]) => ({
          month,
          inflow: v.inflow.toFixed(6),
          outflow: v.outflow.toFixed(6),
          net: v.inflow.minus(v.outflow).toFixed(6),
        }));

      const [salesAgg] = await tx
        .select({ total: sql<string>`coalesce(sum(case when ${salesOrder.status} in ('APPROVED','COMPLETED') then ${salesOrder.totalAmount} else 0 end), 0)::text` })
        .from(salesOrder)
        .where(eq(salesOrder.tenantId, tenantId));
      const [purchaseAgg] = await tx
        .select({ total: sql<string>`coalesce(sum(case when ${purchaseOrder.status} in ('APPROVED','COMPLETED') then ${purchaseOrder.totalAmount} else 0 end), 0)::text` })
        .from(purchaseOrder)
        .where(eq(purchaseOrder.tenantId, tenantId));
      const expectedInflow = new Decimal(salesAgg?.total ?? '0').minus(received);
      const expectedOutflow = new Decimal(purchaseAgg?.total ?? '0').minus(paid);

      return {
        accountCount: accounts.length,
        accountTotal: accountTotal.toFixed(6),
        totalInflow: received.toFixed(6),
        totalOutflow: paid.toFixed(6),
        expectedInflow: expectedInflow.gt(0) ? expectedInflow.toFixed(6) : '0.000000',
        expectedOutflow: expectedOutflow.gt(0) ? expectedOutflow.toFixed(6) : '0.000000',
        projectedBalance: accountTotal.plus(expectedInflow.gt(0) ? expectedInflow : ZERO).minus(expectedOutflow.gt(0) ? expectedOutflow : ZERO).toFixed(6),
        monthly,
      };
    });
  }

  async listRates(tenantId: string) {
    return withTenant(this.database, tenantId, async (tx) => {
      const items = await tx
        .select()
        .from(exchangeRate)
        .where(eq(exchangeRate.tenantId, tenantId))
        .orderBy(asc(exchangeRate.currency), desc(exchangeRate.effectiveDate))
        .limit(200);
      return { items };
    });
  }

  async upsertRate(tenantId: string, actorId: string, input: ExchangeRateCreateInput, meta: FundsRequestMeta) {
    const currency = input.currency.toUpperCase();
    if (currency === 'CNY') {
      throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message: t('err.no-exchange-rate-is-needed-for-the-base-curren') });
    }
    return withTenant(this.database, tenantId, async (tx) => {
      const rate = new Decimal(input.rate).toFixed(8);
      const [row] = await tx
        .insert(exchangeRate)
        .values({
          tenantId,
          currency,
          rate,
          effectiveDate: input.effectiveDate,
          remark: input.remark || null,
        })
        .onConflictDoUpdate({
          target: [exchangeRate.tenantId, exchangeRate.currency, exchangeRate.effectiveDate],
          set: { rate, remark: input.remark || null, updatedAt: new Date() },
        })
        .returning();
      await this.audit.record(tx, {
        tenantId,
        userId: actorId,
        action: 'funds.exchange_rate.upsert',
        resourceType: 'exchange_rate',
        resourceId: row.id,
        payload: { currency, rate, effectiveDate: input.effectiveDate },
        ...meta,
      });
      return row;
    });
  }
}

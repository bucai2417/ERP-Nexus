import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { Decimal } from 'decimal.js';
import { PGlite } from '@electric-sql/pglite';
import { sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { beforeAll, describe, expect, it } from 'vitest';
import * as schema from '../src/db/schema';
import type { Database } from '../src/db/client';
import { AuditService } from '../src/modules/platform/audit.service';
import { LedgerService } from '../src/modules/finance/ledger.service';
import { AccountingPeriodService } from '../src/modules/finance/accounting-period.service';

const db = drizzle(new PGlite(), { schema }) as unknown as Database;
const audit = new AuditService(db);
const ledger = new LedgerService(db, audit);
const periods = new AccountingPeriodService(db, audit);
const actorId = randomUUID();
const reviewerId = randomUUID();
const period = '2029-03';
let tenantId = '';
let otherTenantId = '';

async function accountId(tenant: string, code: string) {
  const accounts = await ledger.listAccounts(tenant);
  return accounts.find((a) => a.accountCode === code)!.id;
}

/** 手工凭证需审核过账后才计入余额。 */
async function posted(tenant: string, voucherDate: string, description: string, debitCode: string, creditCode: string, amount: string) {
  const draft = await ledger.createManualEntry(tenant, actorId, null, {
    voucherDate,
    description,
    lines: [
      { accountId: await accountId(tenant, debitCode), debit: amount },
      { accountId: await accountId(tenant, creditCode), credit: amount },
    ],
  }, {});
  return ledger.postEntry(tenant, reviewerId, draft.id, {});
}

beforeAll(async () => {
  await db.execute(sql`set row_security = off`);
  await migrate(db as never, { migrationsFolder: path.resolve(__dirname, '../migrations') });
  const [t, other] = await db.insert(schema.tenant).values([
    { tenantCode: 'CLOSE', tenantName: '结转租户' },
    { tenantCode: 'CLOSE-OTHER', tenantName: '其他结转租户' },
  ]).returning();
  tenantId = t.id;
  otherTenantId = other.id;
  await ledger.listAccounts(tenantId);
  await ledger.listAccounts(otherTenantId);
});

describe('期末损益结转', () => {
  it('结转后损益科目清零、本年利润承接净额，利润表与资产负债表仍然自洽', async () => {
    await posted(tenantId, `${period}-05`, '销售收入', '1002', '6001', '1000.000000');
    await posted(tenantId, `${period}-06`, '管理费用', '6602', '1002', '300.000000');

    const result = await ledger.carryForward(tenantId, actorId, null, period, {});
    expect(result).toMatchObject({
      period,
      totalRevenue: '1000.000000',
      totalExpense: '300.000000',
      netProfit: '700.000000',
    });
    expect(result.voucherNo).toMatch(/^JE-\d{6}-\d{4}$/);

    const trial = await ledger.trialBalance(tenantId, period);
    const byCode = (code: string) => trial.items.find((i) => i.accountCode === code)!;
    expect(new Decimal(byCode('6001').balance).toFixed(6)).toBe('0.000000');
    expect(new Decimal(byCode('6602').balance).toFixed(6)).toBe('0.000000');
    expect(new Decimal(byCode('4103').balance).toFixed(6)).toBe('-700.000000');
    expect(trial.totalDebit).toBe(trial.totalCredit);

    // 利润表必须排除结转凭证，否则结转后收入费用显示为 0
    const income = await ledger.getIncomeStatement(tenantId, period);
    expect(income.totalRevenue).toBe('1000.000000');
    expect(income.totalExpense).toBe('300.000000');
    expect(income.netProfit).toBe('700.000000');

    const balanceSheet = await ledger.getBalanceSheet(tenantId, period);
    expect(balanceSheet.balanced).toBe(true);
    expect(balanceSheet.unclosedProfit).toBe('0.000000');
    expect(balanceSheet.totalEquity).toBe('700.000000');

    const entries = await ledger.listJournalEntries(tenantId, { page: 1, size: 20, sourceType: 'CARRY_FORWARD' });
    expect(entries.total).toBe(1);
    const month = (await periods.list(tenantId, 2029)).items[2];
    expect(month).toMatchObject({ period, carriedForward: true, netProfit: '700.000000' });
    expect(month.closingEntryId).toBe(result.entryId);
  });

  it('重复结转、结转后继续记账与存在未过账草稿均被拒绝；反结转后恢复可记账', async () => {
    await expect(ledger.carryForward(tenantId, actorId, null, period, {})).rejects.toMatchObject({ status: 409 });
    await expect(posted(tenantId, `${period}-20`, '结转后记账', '1002', '6001', '10.000000')).rejects.toMatchObject({ status: 400 });

    const reversed = await ledger.reverseCarryForward(tenantId, actorId, period, '测试反结转', {});
    expect(reversed.voucherNo).toMatch(/^JE-\d{6}-\d{4}$/);
    expect((await periods.list(tenantId, 2029)).items[2].carriedForward).toBe(false);
    await expect(ledger.reverseCarryForward(tenantId, actorId, period, '重复反结转', {})).rejects.toMatchObject({ status: 404 });

    // 反结转后损益科目恢复为结转前余额
    const trial = await ledger.trialBalance(tenantId, period);
    expect(new Decimal(trial.items.find((i) => i.accountCode === '6001')!.balance).toFixed(6)).toBe('-1000.000000');

    await posted(tenantId, `${period}-21`, '反结转后记账', '1002', '6001', '10.000000');
    await ledger.createManualEntry(tenantId, actorId, null, {
      voucherDate: `${period}-25`,
      description: '未过账草稿',
      lines: [
        { accountId: await accountId(tenantId, '6602'), debit: '5' },
        { accountId: await accountId(tenantId, '1002'), credit: '5' },
      ],
    }, {});
    await expect(ledger.carryForward(tenantId, actorId, null, period, {})).rejects.toMatchObject({ status: 400 });
  });

  it('已关闭期间不能结转或反结转；其他租户互不影响', async () => {
    await periods.changeStatus(tenantId, actorId, '2029-04', 'CLOSED', '测试关账', {});
    await expect(ledger.carryForward(tenantId, actorId, null, '2029-04', {})).rejects.toMatchObject({ status: 400 });
    await expect(ledger.reverseCarryForward(tenantId, actorId, '2029-04', '测试原因', {})).rejects.toMatchObject({ status: 400 });

    await posted(otherTenantId, `${period}-08`, '其他租户收入', '1002', '6001', '50.000000');
    const other = await ledger.carryForward(otherTenantId, actorId, null, period, {});
    expect(other.netProfit).toBe('50.000000');
    expect((await periods.list(otherTenantId, 2029)).items[2].carriedForward).toBe(true);
    expect((await periods.list(tenantId, 2029)).items[2].carriedForward).toBe(false);
  });
});

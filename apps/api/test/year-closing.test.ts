import 'reflect-metadata';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { and, eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Decimal } from 'decimal.js';
import * as schema from '../src/db/schema';
import type { Database } from '../src/db/client';
import { withTenant } from '../src/db/tenant-tx';
import { AuditService } from '../src/modules/platform/audit.service';
import { AccountingPeriodService } from '../src/modules/finance/accounting-period.service';
import { LedgerService } from '../src/modules/finance/ledger.service';
import { ensureDefaultAccounts } from '../src/modules/finance/ledger-posting';

const pg = new PGlite();
const db = drizzle(pg, { schema }) as unknown as Database;
const audit = new AuditService(db);
const periods = new AccountingPeriodService(db, audit);
const ledger = new LedgerService(db, audit);
const actorId = randomUUID();
const reviewerId = randomUUID();
let tenantId = '';
let otherTenantId = '';
let revenueId = '';
let cashId = '';
let profitId = '';
let retainedId = '';

const posted = async (voucherDate: string, description: string, amount: string) => {
  const draft = await ledger.createManualEntry(tenantId, actorId, null, {
    voucherDate,
    description,
    lines: [{ accountId: cashId, debit: amount }, { accountId: revenueId, credit: amount }],
  }, {});
  return ledger.postEntry(tenantId, reviewerId, draft.id, {});
};
const close = (period: string) => periods.changeStatus(tenantId, actorId, period, 'CLOSED', '测试关账', {});
const reopen = (period: string) => periods.changeStatus(tenantId, actorId, period, 'OPEN', '测试反结账', {});

/** 指定科目的净额（贷方减借方），只统计已过账凭证。 */
async function netBalance(accountId: string) {
  const rows = await db
    .select({ debit: schema.journalLine.debit, credit: schema.journalLine.credit, status: schema.journalEntry.status })
    .from(schema.journalLine)
    .innerJoin(schema.journalEntry, eq(schema.journalEntry.id, schema.journalLine.entryId))
    .where(and(eq(schema.journalLine.tenantId, tenantId), eq(schema.journalLine.accountId, accountId)));
  return rows
    .filter((r) => r.status === 'POSTED')
    .reduce((sum, r) => sum.plus(r.credit).minus(r.debit), new Decimal(0));
}

beforeAll(async () => {
  await migrate(db as never, { migrationsFolder: path.resolve(__dirname, '../migrations') });
  const [t, other] = await db.insert(schema.tenant).values([
    { tenantCode: 'YEARCLOSE', tenantName: '年结租户' },
    { tenantCode: 'YEARCLOSE-OTHER', tenantName: '其他租户' },
  ]).returning();
  tenantId = t.id;
  otherTenantId = other.id;
  await withTenant(db, tenantId, (tx) => ensureDefaultAccounts(tx, tenantId));
  const accounts = await ledger.listAccounts(tenantId);
  revenueId = accounts.find((a) => a.accountCode === '6001')!.id;
  cashId = accounts.find((a) => a.accountCode === '1002')!.id;
  profitId = accounts.find((a) => a.accountCode === '4103')!.id;
  retainedId = accounts.find((a) => a.accountCode === '4104')!.id;
});
afterAll(() => pg.close());

describe('年度结转（年结）', () => {
  it('默认科目含 4104 未分配利润', () => {
    expect(profitId).toBeTruthy();
    expect(retainedId).toBeTruthy();
    expect(profitId).not.toEqual(retainedId);
  });

  it('期间未关账或未结转损益时拒绝年结', async () => {
    await posted('2027-01-15', '年结测试收入', '100.000000');
    // 有已过账凭证但期间仍开放
    await expect(ledger.closeYear(tenantId, actorId, null, '2027', {})).rejects.toMatchObject({ status: 400 });
    await ledger.carryForward(tenantId, actorId, null, '2027-01', {});
    // 已结转但仍未关账
    await expect(ledger.closeYear(tenantId, actorId, null, '2027', {})).rejects.toMatchObject({ status: 400 });
  });

  it('年结把本年利润转入未分配利润，重复年结返回冲突', async () => {
    await close('2027-01');
    const result = await ledger.closeYear(tenantId, actorId, null, '2027', {});
    expect(result.year).toBe('2027');
    expect(result.netProfit).toBe('100.000000');
    expect(result.voucherNo).toMatch(/^JE-/);

    expect((await netBalance(profitId)).toFixed(6)).toBe('0.000000');
    expect((await netBalance(retainedId)).toFixed(6)).toBe('100.000000');

    await expect(ledger.closeYear(tenantId, actorId, null, '2027', {})).rejects.toMatchObject({ status: 409 });
  });

  it('反年结要求 12 月开放；成功后余额恢复，且不可重复反年结', async () => {
    await close('2027-12');
    await expect(ledger.reverseYearClose(tenantId, actorId, '2027', '测试', {})).rejects.toMatchObject({ status: 400 });

    await reopen('2027-12');
    const reversal = await ledger.reverseYearClose(tenantId, actorId, '2027', '测试反年结', {});
    expect(reversal.voucherNo).toMatch(/^JE-/);

    expect((await netBalance(retainedId)).toFixed(6)).toBe('0.000000');
    expect((await netBalance(profitId)).toFixed(6)).toBe('100.000000');

    await expect(ledger.reverseYearClose(tenantId, actorId, '2027', '再次反年结', {})).rejects.toMatchObject({ status: 404 });
  });

  it('年度内存在未过账草稿时拒绝年结', async () => {
    await posted('2028-02-10', '草稿阻断测试', '50.000000');
    await ledger.carryForward(tenantId, actorId, null, '2028-02', {});
    await close('2028-02');
    await ledger.createManualEntry(tenantId, actorId, null, {
      voucherDate: '2028-03-01',
      description: '未过账草稿',
      lines: [{ accountId: cashId, debit: '1.000000' }, { accountId: revenueId, credit: '1.000000' }],
    }, {});
    await expect(ledger.closeYear(tenantId, actorId, null, '2028', {})).rejects.toMatchObject({ status: 400 });
  });

  it('其他租户无本年利润时不能年结', async () => {
    await expect(ledger.closeYear(otherTenantId, actorId, null, '2027', {})).rejects.toMatchObject({ status: 400 });
  });

  it('年度格式非法被拒', async () => {
    await expect(ledger.closeYear(tenantId, actorId, null, '27', {})).rejects.toBeTruthy();
    await expect(ledger.closeYear(tenantId, actorId, null, '2027-01', {})).rejects.toBeTruthy();
  });
});

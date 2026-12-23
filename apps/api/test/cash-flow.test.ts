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
import { postAutoJournal } from '../src/modules/finance/ledger-posting';
import { withTenant } from '../src/db/tenant-tx';

const db = drizzle(new PGlite(), { schema }) as unknown as Database;
const audit = new AuditService(db);
const ledger = new LedgerService(db, audit);
const adminId = randomUUID();
const reviewerId = randomUUID();

let tenantId = '';
let bookA = '';
let bookB = '';

const CUSTOM_ACCOUNTS = [
  { accountCode: '1001', accountName: '库存现金', accountType: 'ASSET' as const },
  { accountCode: '2001', accountName: '短期借款', accountType: 'LIABILITY' as const },
  { accountCode: '4001', accountName: '实收资本', accountType: 'EQUITY' as const },
];

const accountCache = new Map<string, Map<string, string>>();

async function ensureBook(book: string | null) {
  const key = book ?? 'shared';
  const cached = accountCache.get(key);
  if (cached) return cached;
  let accounts = await ledger.listAccounts(tenantId, book);
  for (const def of CUSTOM_ACCOUNTS) {
    if (!accounts.some((a) => a.accountCode === def.accountCode)) {
      await ledger.createAccount(tenantId, adminId, def, {}, book);
    }
  }
  accounts = await ledger.listAccounts(tenantId, book);
  const map = new Map(accounts.map((a) => [a.accountCode, a.id]));
  accountCache.set(key, map);
  return map;
}

async function accountId(book: string | null, code: string): Promise<string> {
  const map = await ensureBook(book);
  const id = map.get(code);
  if (!id) throw new Error(`account ${code} missing in book ${book ?? 'shared'}`);
  return id;
}

async function post(
  book: string | null,
  voucherDate: string,
  lines: { code: string; debit?: string; credit?: string }[],
  description = '现金流测试',
) {
  const resolved = [];
  for (const line of lines) {
    resolved.push({ accountId: await accountId(book, line.code), debit: line.debit, credit: line.credit });
  }
  const draft = await ledger.createManualEntry(tenantId, adminId, book, { voucherDate, description, lines: resolved }, {});
  await ledger.postEntry(tenantId, reviewerId, draft.id, {}, book);
  return draft;
}

beforeAll(async () => {
  await db.execute(sql`set row_security = off`);
  await migrate(db as never, { migrationsFolder: path.resolve(__dirname, '../migrations') });
  const [tenant] = await db.insert(schema.tenant).values({ tenantCode: 'CFLOW', tenantName: '现金流租户' }).returning();
  tenantId = tenant.id;
  const [ea] = await db.insert(schema.legalEntity).values({ tenantId, entityCode: 'CF-A', entityName: '现金流甲法人', baseCurrency: 'CNY' }).returning();
  bookA = ea.id;
  const [eb] = await db.insert(schema.legalEntity).values({ tenantId, entityCode: 'CF-B', entityName: '现金流乙法人', baseCurrency: 'CNY' }).returning();
  bookB = eb.id;
  await ensureBook(null);
  await ensureBook(bookA);
  await ensureBook(bookB);
});

describe('现金流量表（直接法）', () => {
  it('按对方科目归类经营/投资/筹资，剔除内部现金划转、无现金凭证与草稿', async () => {
    await post(null, '2026-01-05', [{ code: '1002', debit: '10000' }, { code: '4001', credit: '10000' }], '股东注资');
    await post(null, '2026-01-06', [{ code: '1002', debit: '1130' }, { code: '1122', credit: '1130' }], '收回货款');
    await post(null, '2026-01-07', [{ code: '6602', debit: '300' }, { code: '1002', credit: '300' }], '支付管理费用');
    await post(null, '2026-01-08', [{ code: '1601', debit: '2000' }, { code: '1002', credit: '2000' }], '购置固定资产');
    await post(null, '2026-01-09', [{ code: '1002', debit: '4000' }, { code: '2001', credit: '4000' }], '取得短期借款');
    await post(null, '2026-01-10', [{ code: '2001', debit: '1000' }, { code: '1002', credit: '1000' }], '偿还短期借款');
    await post(null, '2026-01-11', [
      { code: '1002', debit: '800' },
      { code: '1602', debit: '200' },
      { code: '1601', credit: '1000' },
    ], '处置固定资产');
    await post(null, '2026-01-12', [{ code: '1001', debit: '500' }, { code: '1002', credit: '500' }], '现金内部划转');
    await post(null, '2026-01-13', [{ code: '6602', debit: '100' }, { code: '1602', credit: '100' }], '计提折旧');
    await ledger.createManualEntry(tenantId, adminId, null, {
      voucherDate: '2026-01-14',
      description: '草稿付款',
      lines: [
        { accountId: await accountId(null, '6602'), debit: '999' },
        { accountId: await accountId(null, '1002'), credit: '999' },
      ],
    }, {});
    await withTenant(db, tenantId, (tx) => postAutoJournal(tx, tenantId, null, {
      voucherDate: '2026-01-15',
      description: '自动凭证收款',
      sourceType: 'FINANCE_PAYMENT',
      lines: [
        { accountCode: '1002', debit: '70' },
        { accountCode: '1122', credit: '70' },
      ],
    }));

    const jan = await ledger.getCashFlow(tenantId, '2026-01', null);
    expect(jan.period).toBe('2026-01');
    expect(jan.asOfDate).toBe('2026-01-31');
    expect(jan.operating.map((l) => [l.accountCode, l.amount])).toEqual([
      ['1122', '1200.000000'],
      ['6602', '-300.000000'],
    ]);
    expect(jan.totalOperating).toBe('900.000000');
    expect(jan.investing.map((l) => [l.accountCode, l.amount])).toEqual([
      ['1601', '-1000.000000'],
      ['1602', '-200.000000'],
    ]);
    expect(jan.totalInvesting).toBe('-1200.000000');
    expect(jan.financing.map((l) => [l.accountCode, l.amount])).toEqual([
      ['2001', '3000.000000'],
      ['4001', '10000.000000'],
    ]);
    expect(jan.totalFinancing).toBe('13000.000000');
    expect(jan.netCashFlow).toBe('12700.000000');
    expect(jan.openingCash).toBe('0.000000');
    expect(jan.endingCash).toBe('12700.000000');
    expect(jan.reconciled).toBe(true);

    const trial = await ledger.trialBalance(tenantId, '2026-01', null);
    const cashFromLedger = trial.items
      .filter((i) => ['1001', '1002', '1012'].includes(i.accountCode))
      .reduce((total, i) => total.plus(i.balance), new Decimal(0));
    expect(cashFromLedger.toFixed(6)).toBe(jan.endingCash);
  });

  it('跨期期初/期末余额、全部期间与冲销凭证', async () => {
    await post(null, '2026-02-03', [{ code: '6602', debit: '100' }, { code: '1002', credit: '100' }], '二月费用');
    const feb = await ledger.getCashFlow(tenantId, '2026-02', null);
    expect(feb.asOfDate).toBe('2026-02-28');
    expect(feb.operating.map((l) => [l.accountCode, l.amount])).toEqual([['6602', '-100.000000']]);
    expect(feb.totalOperating).toBe('-100.000000');
    expect(feb.totalInvesting).toBe('0.000000');
    expect(feb.financing).toEqual([]);
    expect(feb.openingCash).toBe('12700.000000');
    expect(feb.endingCash).toBe('12600.000000');
    expect(feb.reconciled).toBe(true);

    const all = await ledger.getCashFlow(tenantId, undefined, null);
    expect(all.period).toBeNull();
    expect(all.asOfDate).toBeNull();
    expect(all.totalOperating).toBe('800.000000');
    expect(all.totalInvesting).toBe('-1200.000000');
    expect(all.totalFinancing).toBe('13000.000000');
    expect(all.netCashFlow).toBe('12600.000000');
    expect(all.openingCash).toBe('0.000000');
    expect(all.endingCash).toBe('12600.000000');
    expect(all.reconciled).toBe(true);

    const before = await ledger.getCashFlow(tenantId, '2025-12', null);
    expect(before.asOfDate).toBe('2025-12-31');
    expect(before.operating).toEqual([]);
    expect(before.totalOperating).toBe('0.000000');
    expect(before.openingCash).toBe('0.000000');
    expect(before.endingCash).toBe('0.000000');
    expect(before.reconciled).toBe(true);

    const marchEntry = await post(null, '2026-03-05', [{ code: '6602', debit: '70' }, { code: '1002', credit: '70' }], '三月费用');
    const march = await ledger.getCashFlow(tenantId, '2026-03', null);
    expect(march.totalOperating).toBe('-70.000000');
    expect(march.openingCash).toBe('12600.000000');
    expect(march.endingCash).toBe('12530.000000');
    expect(march.reconciled).toBe(true);

    await ledger.reverseEntry(tenantId, reviewerId, marchEntry.id, {
      voucherDate: '2026-04-02',
      reason: '冲销测试',
    }, {}, null);
    const april = await ledger.getCashFlow(tenantId, '2026-04', null);
    expect(april.operating.map((l) => [l.accountCode, l.amount])).toEqual([['6602', '70.000000']]);
    expect(april.totalOperating).toBe('70.000000');
    expect(april.openingCash).toBe('12530.000000');
    expect(april.endingCash).toBe('12600.000000');
    expect(april.reconciled).toBe(true);
    expect((await ledger.getCashFlow(tenantId, undefined, null)).endingCash).toBe('12600.000000');
  });

  it('按账套隔离现金流量与期初期末余额', async () => {
    await post(bookB, '2026-01-05', [{ code: '1002', debit: '500' }, { code: '4001', credit: '500' }], '乙公司注资');
    const bReport = await ledger.getCashFlow(tenantId, '2026-01', bookB);
    expect(bReport.operating).toEqual([]);
    expect(bReport.investing).toEqual([]);
    expect(bReport.financing.map((l) => [l.accountCode, l.amount])).toEqual([['4001', '500.000000']]);
    expect(bReport.totalFinancing).toBe('500.000000');
    expect(bReport.netCashFlow).toBe('500.000000');
    expect(bReport.openingCash).toBe('0.000000');
    expect(bReport.endingCash).toBe('500.000000');
    expect(bReport.reconciled).toBe(true);

    const aReport = await ledger.getCashFlow(tenantId, '2026-01', bookA);
    expect(aReport.operating).toEqual([]);
    expect(aReport.netCashFlow).toBe('0.000000');
    expect(aReport.reconciled).toBe(true);

    const shared = await ledger.getCashFlow(tenantId, '2026-01', null);
    expect(shared.totalFinancing).toBe('13000.000000');
    expect(shared.endingCash).toBe('12700.000000');

    const [other] = await db.insert(schema.tenant).values({ tenantCode: 'CFLOW-OTHER', tenantName: '外部租户' }).returning();
    const otherReport = await ledger.getCashFlow(other.id, '2026-01', null);
    expect(otherReport.operating).toEqual([]);
    expect(otherReport.totalFinancing).toBe('0.000000');
    expect(otherReport.endingCash).toBe('0.000000');
  });
});

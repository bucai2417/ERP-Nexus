import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { beforeAll, describe, expect, it } from 'vitest';
import { PERMISSIONS } from '@nexus/shared';
import * as schema from '../src/db/schema';
import type { Database } from '../src/db/client';
import { AuditService } from '../src/modules/platform/audit.service';
import { LedgerService } from '../src/modules/finance/ledger.service';
import { ConsolidationService } from '../src/modules/finance/consolidation.service';

const db = drizzle(new PGlite(), { schema }) as unknown as Database;
const audit = new AuditService(db);
const ledger = new LedgerService(db, audit);
const consolidation = new ConsolidationService(db, audit);

const adminId = randomUUID();
const reviewerId = randomUUID();

let tenantId = '';
let otherTenantId = '';
let bookA = '';
let bookB = '';
let otherBook = '';

async function accountId(book: string, code: string): Promise<string> {
  const accounts = await ledger.listAccounts(tenantId, book);
  const found = accounts.find((a) => a.accountCode === code);
  if (!found) throw new Error(`account ${code} missing in book ${book}`);
  return found.id;
}

async function post(
  book: string,
  voucherDate: string,
  lines: { code: string; debit?: string; credit?: string }[],
  description: string,
  counterpartyLegalEntityId?: string,
) {
  const resolved = [];
  for (const line of lines) {
    resolved.push({ accountId: await accountId(book, line.code), debit: line.debit, credit: line.credit });
  }
  const draft = await ledger.createManualEntry(tenantId, adminId, book, {
    voucherDate,
    description,
    lines: resolved,
    ...(counterpartyLegalEntityId ? { counterpartyLegalEntityId } : {}),
  }, {});
  await ledger.postEntry(tenantId, reviewerId, draft.id, {}, book);
  return draft;
}

beforeAll(async () => {
  await db.execute(sql`set row_security = off`);
  await migrate(db as never, { migrationsFolder: path.resolve(__dirname, '../migrations') });
  const [t] = await db.insert(schema.tenant).values({ tenantCode: 'CONSOL', tenantName: '合并报表租户' }).returning();
  tenantId = t.id;
  const [t2] = await db.insert(schema.tenant).values({ tenantCode: 'CONSOL-OTHER', tenantName: '合并报表其他租户' }).returning();
  otherTenantId = t2.id;

  const [a] = await db.insert(schema.legalEntity).values({ tenantId, entityCode: 'CG-A', entityName: '合并甲法人', baseCurrency: 'CNY' }).returning();
  bookA = a.id;
  const [b] = await db.insert(schema.legalEntity).values({ tenantId, entityCode: 'CG-B', entityName: '合并乙法人', baseCurrency: 'CNY' }).returning();
  bookB = b.id;
  const [o] = await db.insert(schema.legalEntity).values({ tenantId: otherTenantId, entityCode: 'CG-O', entityName: '其他租户法人', baseCurrency: 'CNY' }).returning();
  otherBook = o.id;

  for (const book of [bookA, bookB]) {
    await ledger.listAccounts(tenantId, book);
  }
  await ledger.listAccounts(otherTenantId, otherBook);
  await ledger.createAccount(tenantId, adminId, { accountCode: '4001', accountName: '实收资本', accountType: 'EQUITY' }, {}, bookA);
  await ledger.createAccount(tenantId, adminId, { accountCode: '4001', accountName: '实收资本', accountType: 'EQUITY' }, {}, bookB);
});

describe('跨法人合并抵销报表', () => {
  it('按启用法人汇总资产负债表与利润表（抵销前）', async () => {
    await post(bookA, '2026-01-05', [{ code: '1002', debit: '1000' }, { code: '4001', credit: '1000' }], '甲实收资本');
    await post(bookA, '2026-01-06', [{ code: '1122', debit: '300' }, { code: '6001', credit: '300' }], '甲确认收入');
    await post(bookB, '2026-01-07', [{ code: '1002', debit: '200' }, { code: '4001', credit: '200' }], '乙实收资本');
    await post(bookB, '2026-01-08', [{ code: '1405', debit: '400' }, { code: '2202', credit: '400' }], '乙采购入库');
    await post(bookB, '2026-01-09', [{ code: '6602', debit: '50' }, { code: '1002', credit: '50' }], '乙管理费用');

    const report = await consolidation.report(tenantId, '2026-01');
    expect(report.period).toBe('2026-01');
    expect(report.asOfDate).toBe('2026-01-31');
    expect(report.entities.map((e) => e.entityCode)).toEqual(['CG-A', 'CG-B']);

    const a = report.entities.find((e) => e.entityCode === 'CG-A')!;
    expect(a.totalAssets).toBe('1300.000000');
    expect(a.totalLiabilities).toBe('0.000000');
    expect(a.totalEquity).toBe('1300.000000');
    expect(a.totalRevenue).toBe('300.000000');
    expect(a.totalExpense).toBe('0.000000');
    expect(a.netProfit).toBe('300.000000');
    expect(a.balanced).toBe(true);

    const b = report.entities.find((e) => e.entityCode === 'CG-B')!;
    expect(b.totalAssets).toBe('550.000000');
    expect(b.totalLiabilities).toBe('400.000000');
    expect(b.totalEquity).toBe('150.000000');
    expect(b.totalRevenue).toBe('0.000000');
    expect(b.totalExpense).toBe('50.000000');
    expect(b.netProfit).toBe('-50.000000');
    expect(b.balanced).toBe(true);

    expect(report.preElimination.totalAssets).toBe('1850.000000');
    expect(report.preElimination.totalLiabilities).toBe('400.000000');
    expect(report.preElimination.totalEquity).toBe('1450.000000');
    expect(report.preElimination.totalRevenue).toBe('300.000000');
    expect(report.preElimination.totalExpense).toBe('50.000000');
    expect(report.preElimination.netProfit).toBe('250.000000');
    expect(report.preElimination.balanced).toBe(true);

    expect(report.eliminationCount).toBe(0);
    expect(report.consolidated.totalAssets).toBe('1850.000000');
    expect(report.consolidated.balanced).toBe(true);
    expect(report.consolidated.assets.find((l) => l.accountCode === '1002')?.amount).toBe('1150.000000');
    expect(report.consolidated.assets.find((l) => l.accountCode === '1122')?.amount).toBe('300.000000');
    expect(report.consolidated.revenue.find((l) => l.accountCode === '6001')?.amount).toBe('300.000000');
    expect(report.consolidated.netProfit).toBe('250.000000');
  });

  it('抵销分录创建后调整合并数，删除后恢复；校验科目与金额', async () => {
    const created = await consolidation.createElimination(tenantId, adminId, {
      period: '2026-01',
      description: '内部往来抵销',
      debitAccountCode: '2202',
      creditAccountCode: '1122',
      amount: '100',
    }, {});
    expect(created.debitAccountName).toBe('应付账款');
    expect(created.creditAccountName).toBe('应收账款');

    const report = await consolidation.report(tenantId, '2026-01');
    expect(report.eliminationCount).toBe(1);
    expect(report.consolidated.totalAssets).toBe('1750.000000');
    expect(report.consolidated.totalLiabilities).toBe('300.000000');
    expect(report.consolidated.totalEquity).toBe('1450.000000');
    expect(report.consolidated.balanced).toBe(true);
    expect(report.consolidated.assets.find((l) => l.accountCode === '1122')?.amount).toBe('200.000000');
    expect(report.consolidated.liabilities.find((l) => l.accountCode === '2202')?.amount).toBe('300.000000');

    const list = await consolidation.listEliminations(tenantId, '2026-01');
    expect(list).toHaveLength(1);
    expect(list[0].description).toBe('内部往来抵销');

    const feb = await consolidation.report(tenantId, '2026-02');
    expect(feb.eliminationCount).toBe(0);
    expect(feb.preElimination.totalAssets).toBe('1850.000000');

    await consolidation.deleteElimination(tenantId, adminId, created.id, {});
    const after = await consolidation.report(tenantId, '2026-01');
    expect(after.eliminationCount).toBe(0);
    expect(after.consolidated.totalAssets).toBe('1850.000000');

    await expect(consolidation.createElimination(tenantId, adminId, {
      period: '2026-01', description: '同科目', debitAccountCode: '1122', creditAccountCode: '1122', amount: '10',
    }, {})).rejects.toThrow();
    await expect(consolidation.createElimination(tenantId, adminId, {
      period: '2026-01', description: '未知科目', debitAccountCode: '9999', creditAccountCode: '1122', amount: '10',
    }, {})).rejects.toThrow();
    await expect(consolidation.createElimination(tenantId, adminId, {
      period: '2026-01', description: '零金额', debitAccountCode: '2202', creditAccountCode: '1122', amount: '0',
    }, {})).rejects.toThrow();
    await expect(consolidation.deleteElimination(tenantId, adminId, randomUUID(), {})).rejects.toThrow();
  });

  it('集团内往来对账：按往来法人汇总应收/应付净额并标出差异', async () => {
    await post(bookA, '2026-02-03', [{ code: '1122', debit: '500' }, { code: '6001', credit: '500' }], '甲对乙内部销售', bookB);
    await post(bookB, '2026-02-03', [{ code: '1405', debit: '500' }, { code: '2202', credit: '500' }], '乙对甲内部采购', bookA);

    const reconciled = await consolidation.intercompany(tenantId, '2026-02');
    expect(reconciled.pairs).toHaveLength(1);
    const pair = reconciled.pairs[0];
    expect(pair.entityA.entityCode).toBe('CG-A');
    expect(pair.entityB.entityCode).toBe('CG-B');
    expect(pair.aBalance).toBe('500.000000');
    expect(pair.bBalance).toBe('-500.000000');
    expect(pair.difference).toBe('0.000000');
    expect(pair.reconciled).toBe(true);
    expect(pair.aLines).toEqual([{ accountCode: '1122', accountName: '应收账款', amount: '500.000000' }]);
    expect(pair.bLines).toEqual([{ accountCode: '2202', accountName: '应付账款', amount: '-500.000000' }]);
    expect(reconciled.summary).toMatchObject({ pairCount: 1, reconciledCount: 1, unreconciledCount: 0 });

    await post(bookA, '2026-02-04', [{ code: '1122', debit: '200' }, { code: '6001', credit: '200' }], '甲对乙单边确认', bookB);
    const unreconciled = await consolidation.intercompany(tenantId, '2026-02');
    expect(unreconciled.pairs[0].difference).toBe('200.000000');
    expect(unreconciled.pairs[0].reconciled).toBe(false);
    expect(unreconciled.summary).toMatchObject({ pairCount: 1, reconciledCount: 0, unreconciledCount: 1, differenceTotal: '200.000000' });

    const detail = await ledger.getJournalEntry(tenantId, (await post(bookA, '2026-02-05', [{ code: '1122', debit: '1' }, { code: '6001', credit: '1' }], '带往来法人', bookB)).id, bookA);
    expect(detail.counterparty?.entityCode).toBe('CG-B');

    await expect(post(bookA, '2026-02-06', [{ code: '1122', debit: '1' }, { code: '6001', credit: '1' }], '自身往来', bookA)).rejects.toThrow();
    await expect(post(bookA, '2026-02-07', [{ code: '1122', debit: '1' }, { code: '6001', credit: '1' }], '无效往来', randomUUID())).rejects.toThrow();
  });

  it('租户隔离与权限常量', async () => {
    expect(PERMISSIONS.FINANCE_CONSOLIDATION_VIEW).toBe('finance:consolidation:view');
    expect(PERMISSIONS.FINANCE_CONSOLIDATION_MANAGE).toBe('finance:consolidation:manage');

    const listOther = await consolidation.listEliminations(otherTenantId, '2026-01');
    expect(listOther).toEqual([]);

    const otherReport = await consolidation.report(otherTenantId, '2026-01');
    expect(otherReport.entities.map((e) => e.entityCode)).toEqual(['CG-O']);
    expect(otherReport.preElimination.totalAssets).toBe('0.000000');

    await expect(consolidation.report(tenantId)).rejects.toThrow();
    await expect(consolidation.report(tenantId, '2026-13')).rejects.toThrow();
  });
});

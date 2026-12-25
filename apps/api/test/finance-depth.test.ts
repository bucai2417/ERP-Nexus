import 'reflect-metadata';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { Decimal } from 'decimal.js';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as schema from '../src/db/schema';
import type { Database } from '../src/db/client';
import { withTenant } from '../src/db/tenant-tx';
import { AuditService } from '../src/modules/platform/audit.service';
import { LedgerService } from '../src/modules/finance/ledger.service';
import { FinanceDepthService } from '../src/modules/finance-depth/finance-depth.service';

const pg = new PGlite();
const db = drizzle(pg, { schema }) as unknown as Database;
const audit = new AuditService(db);
const ledger = new LedgerService(db, audit);
const depth = new FinanceDepthService(db, audit);
const actorId = randomUUID();
const reviewerId = randomUUID();
let tenantId = '';
let bankAccountId = '';
let revenueAccountId = '';
let expenseAccountId = '';
let materialId = '';
let customerId = '';
const meta = { requestId: 'test-request', clientIp: '127.0.0.1' };

beforeAll(async () => {
  await migrate(db as never, { migrationsFolder: path.resolve(__dirname, '../migrations') });
  const [t] = await db.insert(schema.tenant).values({ tenantCode: 'FDEPTH', tenantName: '财务深化租户' }).returning();
  tenantId = t.id;
  const accounts = await ledger.listAccounts(tenantId, null);
  bankAccountId = accounts.find((a) => a.accountCode === '1002')!.id;
  revenueAccountId = accounts.find((a) => a.accountCode === '6001')!.id;
  expenseAccountId = accounts.find((a) => a.accountCode === '6602')!.id;
  const [m] = await db.insert(schema.material).values({
    tenantId, materialCode: 'FD-M1', materialName: '标准成本物料', standardPrice: '10', trackingType: 'NONE',
  }).returning();
  materialId = m.id;
  const [c] = await db.insert(schema.customer).values({ tenantId, customerCode: 'FD-C1', customerName: '账龄客户' }).returning();
  customerId = c.id;
  await db.insert(schema.exchangeRate).values([
    { tenantId, currency: 'USD', rate: '7.0', effectiveDate: '2026-01-01' },
    { tenantId, currency: 'USD', rate: '7.5', effectiveDate: '2026-03-31' },
  ]);
});
afterAll(() => pg.close());

async function postEntry(date: string, debitAccountId: string, creditAccountId: string, debit: string, currency = 'CNY', originalDebit?: string) {
  const draft = await ledger.createManualEntry(tenantId, actorId, null, {
    voucherDate: date, description: '多币种测试凭证', currency,
    lines: [
      { accountId: debitAccountId, debit, ...(originalDebit ? { originalDebit } : {}) },
      { accountId: creditAccountId, credit: debit, ...(originalDebit ? { originalCredit: originalDebit } : {}) },
    ],
  }, {});
  return ledger.postEntry(tenantId, reviewerId, draft.id, {});
}

describe('期末外币调汇与外币报表折算', () => {
  it('按期末汇率产生汇兑损益凭证并禁止重复调汇', async () => {
    await postEntry('2026-03-10', bankAccountId, revenueAccountId, '100', 'USD', '100');
    const preview = await depth.previewFxRevaluation(tenantId, '2026-03', null);
    const item = preview.items.find((i) => i.accountId === bankAccountId && i.currency === 'USD');
    expect(item?.closingRate).toBe('7.50000000');
    expect(item?.adjustment).toBe('50.000000');
    expect(preview.totalGainLoss).toBe('50.000000');

    const created = await depth.createFxRevaluation(tenantId, actorId, '2026-03', null, undefined, '期末调汇', meta);
    expect(created.status).toBe('POSTED');
    expect(created.journalEntryId).toBeTruthy();
    expect(created.totalGainLoss).toBe('50.000000');
    const [entry] = await db.select().from(schema.journalEntry).where(eq(schema.journalEntry.id, created.journalEntryId!));
    expect(entry.status).toBe('POSTED');
    expect(entry.totalDebit).toBe('50.000000');
    await expect(depth.createFxRevaluation(tenantId, actorId, '2026-03', null, undefined, '重复调汇', meta)).rejects.toMatchObject({ status: 409 });

    const translated = await depth.translatedTrialBalance(tenantId, '2026-03', 'CNY', null);
    expect(translated.items.length).toBeGreaterThan(0);
    expect(translated.ociAccountCode).toBe('4002');
    expect(translated.totalOciImpact).toBe('0.000000');
    const bank = translated.items.find((i) => i.accountCode === '1002' && i.currency === 'USD');
    expect(bank?.classification).toBe('MONETARY');
    expect(bank?.exchangeRate).toBe('7.50000000');
    const revenue = translated.items.find((i) => i.accountCode === '6001' && i.currency === 'USD');
    expect(revenue?.classification).toBe('NON_MONETARY');
    expect(revenue?.exchangeRate).toBe('7.50000000');
  });

  it('报表折算按货币性/非货币性区分汇率，折算差额归集到其他综合收益（4002）', async () => {
    await postEntry('2026-04-05', bankAccountId, revenueAccountId, '100', 'USD', '100');
    const translated = await depth.translatedTrialBalance(tenantId, '2026-04', 'CNY', null, { USD: '7.0' });
    const bank = translated.items.find((i) => i.accountCode === '1002' && i.currency === 'USD');
    const revenue = translated.items.find((i) => i.accountCode === '6001' && i.currency === 'USD');
    expect(bank?.exchangeRate).toBe('7.50000000');
    expect(bank?.ociImpact).toBe('50.000000');
    expect(revenue?.exchangeRate).toBe('7.00000000');
    expect(revenue?.ociImpact).toBe('50.000000');
    expect(translated.totalOciImpact).toBe('100.000000');
  });
});

describe('所得税纳税调整规则建议', () => {
  it('按账载科目推导业务招待费调增与研发费用加计扣除', async () => {
    await db.insert(schema.ledgerAccount).values([
      { tenantId, accountCode: '660201', accountName: '业务招待费', accountType: 'EXPENSE' },
      { tenantId, accountCode: '660203', accountName: '研发费用', accountType: 'EXPENSE' },
    ]).onConflictDoNothing();
    await db.insert(schema.exchangeRate).values({ tenantId, currency: 'CNY', rate: '1', effectiveDate: '2025-01-01' }).onConflictDoNothing();
    const accs = await db.select().from(schema.ledgerAccount).where(eq(schema.ledgerAccount.tenantId, tenantId));
    const find = (code: string) => accs.find((a) => a.accountCode === code)!.id;
    await postEntry('2026-05-01', find('660201'), bankAccountId, '100');
    await postEntry('2026-05-02', find('660203'), bankAccountId, '40');
    const suggestions = await depth.suggestTaxAdjustments(tenantId, '2026', null, '100');
    expect(suggestions.revenueBase).toBe('100.000000');
    const entertainment = suggestions.items.find((i) => i.accountCode === '660201');
    expect(entertainment?.category).toBe('ADD');
    expect(entertainment?.amount).toBe('99.500000');
    const rnd = suggestions.items.find((i) => i.accountCode === '660203');
    expect(rnd?.category).toBe('DEDUCT');
    expect(rnd?.amount).toBe('40.000000');
  });
});

describe('全面预算：明细、调整与执行对比', () => {
  it('保存预算明细并累积调整金额，执行对比输出超支预警', async () => {
    const [b] = await db.insert(schema.budget).values({
      tenantId, budgetCode: 'FD-B1', budgetName: '2026 年度费用', fiscalYear: 2026, totalAmount: '0', status: 'DRAFT',
    }).returning();
    const lines = await depth.saveBudgetLines(tenantId, actorId, b.id, [
      { lineNo: 1, category: '人工', annualAmount: '1000' },
      { lineNo: 2, category: '差旅', annualAmount: '500' },
    ], meta);
    expect(lines.totalAmount).toBe('1500.000000');
    await withTenant(db, tenantId, (tx) => tx.update(schema.budget).set({ status: 'ACTIVE' }).where(eq(schema.budget.id, b.id)));

    const adj = await depth.adjustBudget(tenantId, actorId, b.id, {
      changeAmount: '-1000', reason: '预算削减', adjustmentDate: '2026-03-15',
    }, meta);
    expect(adj.beforeAmount).toBe('1500.000000');
    expect(adj.afterAmount).toBe('500.000000');
    await expect(depth.adjustBudget(tenantId, actorId, b.id, {
      changeAmount: '-2000', reason: '超额削减', adjustmentDate: '2026-03-16',
    }, meta)).rejects.toMatchObject({ status: 400 });

    const exec = await depth.budgetExecution(tenantId, 2026, null);
    expect(exec.items.find((i) => i.id === b.id)?.totalAmount).toBe('500.000000');
  });
});

describe('应收账龄、坏账准备与催收', () => {
  it('按账龄计提坏账准备并对同一期间幂等冲突', async () => {
    const [order] = await db.insert(schema.salesOrder).values({
      tenantId, customerId, documentNo: 'FD-SO-1', businessDate: '2025-01-01',
      status: 'APPROVED', totalAmount: '100', createdBy: actorId,
    }).returning();
    const aging = await depth.receivableAging(tenantId, '2026-03-31', null);
    expect(aging.items.find((i) => i.sourceId === order.id)?.bucket).toBe('365+');
    expect(aging.totalOutstanding).toBe('100.000000');

    const provision = await depth.createBadDebtProvision(tenantId, actorId, '2026-03', null, undefined, '期末计提', meta);
    expect(provision.totalProvision).toBe('100.000000');
    expect(provision.status).toBe('POSTED');
    expect(provision.journalEntryId).toBeTruthy();
    await expect(depth.createBadDebtProvision(tenantId, actorId, '2026-03', null, undefined, '重复', meta)).rejects.toMatchObject({ status: 409 });
  });

  it('创建催收任务与跟进记录并同步状态', async () => {
    const task = await depth.createCollectionTask(tenantId, actorId, null, {
      customerName: '账龄客户', outstandingAmount: '100', ageDays: 180, ownerName: '张三',
      nextFollowUpDate: '2026-04-10', note: '电话催收',
    }, meta);
    expect(task.status).toBe('OPEN');
    const updated = await depth.addCollectionRecord(tenantId, actorId, task.id, {
      content: '客户承诺下月付款', actionDate: '2026-04-01', promisedAmount: '50',
      promisedDate: '2026-05-01', status: 'IN_PROGRESS',
    }, meta);
    expect(updated.status).toBe('IN_PROGRESS');
    expect(updated.promisedAmount).toBe('50.000000');
  });
});

describe('标准成本、责任中心与差异分析', () => {
  it('维护标准成本与成本/利润中心，按科目汇总责任报表', async () => {
    const cost = await depth.upsertStandardCost(tenantId, actorId, null, {
      materialId, period: '2026-04', standardUnitCost: '12', materialCost: '8', laborCost: '2', overheadCost: '2',
    }, meta);
    expect(cost.standardUnitCost).toBe('12.000000');
    const [po] = await db.insert(schema.productionOrder).values({
      tenantId, productionNo: 'FD-PO-1', productName: '标准成本物料', materialId,
      planQty: '10', completedQty: '10', materialCost: '90', laborCost: '20', overheadCost: '20', reworkCost: '0',
      status: 'COMPLETED', createdAt: new Date('2026-04-10T00:00:00Z'), completedAt: new Date('2026-04-15T00:00:00Z'),
    }).returning();
    expect(po.id).toBeTruthy();
    const variance = await depth.costVariance(tenantId, '2026-04', null);
    expect(variance.items.length).toBeGreaterThanOrEqual(1);

    const cc = await depth.createCostCenter(tenantId, actorId, null, { centerCode: 'CC-01', centerName: '生产一部' }, meta);
    const pc = await depth.createProfitCenter(tenantId, actorId, null, { centerCode: 'PC-01', centerName: '华东区' }, meta);
    await depth.assignAccountCenters(tenantId, actorId, expenseAccountId, { costCenterId: cc.id, profitCenterId: pc.id }, meta);
    await postEntry('2026-04-20', expenseAccountId, bankAccountId, '30');
    const report = await depth.responsibilityReport(tenantId, '2026-04', null);
    expect(report.costCenters.find((c) => c.id === cc.id)?.expenseAmount).toBe('30.000000');
    expect(report.profitCenters.find((p) => p.id === pc.id)).toBeTruthy();
  });
});

describe('所得税汇算、进项转出、附加税与深化报表', () => {
  it('生成所得税汇算、进项转出与附加税凭证', async () => {
    const tax = await depth.createIncomeTaxSettlement(tenantId, actorId, null, {
      fiscalYear: '2026', taxRate: '0.25', prepaidTax: '10',
      adjustments: [{ itemName: '业务招待费', category: 'ADD', amount: '20', reason: '纳税调增' }],
    }, meta);
    expect(tax.taxAdjustmentAdd).toBe('20.000000');
    expect(tax.status).toBe('POSTED');

    const transfer = await depth.createInputTaxTransfer(tenantId, actorId, null, {
      period: '2026-05', amount: '5', reason: '免税项目进项转出',
    }, meta);
    expect(transfer.status).toBe('POSTED');

    const surcharge = await depth.calculateTaxSurcharge(tenantId, actorId, null, {
      period: '2026-05', vatPayable: '100', cityTaxRate: '0.07', educationRate: '0.03', localEducationRate: '0.02',
    }, meta);
    expect(surcharge.totalAmount).toBe('12.000000');
    expect(surcharge.status).toBe('POSTED');
  });

  it('输出所有者权益变动表与间接法现金流量表', async () => {
    const equity = await depth.statementOfChangesInEquity(tenantId, '2026', null);
    expect(equity.fiscalYear).toBe('2026');
    expect(Array.isArray(equity.items)).toBe(true);
    const cashFlow = await depth.indirectCashFlow(tenantId, '2026-04', null);
    expect(cashFlow.period).toBe('2026-04');
    expect(cashFlow.items.length).toBeGreaterThan(0);
  });
});

describe('审核模式一致性', () => {
  it('REVIEW 模式下新财务单据与自动凭证同为 DRAFT', async () => {
    await withTenant(db, tenantId, (tx) => tx.update(schema.tenant).set({ voucherReviewMode: 'REVIEW' }).where(eq(schema.tenant.id, tenantId)));
    try {
      const surcharge = await depth.calculateTaxSurcharge(tenantId, actorId, null, {
        period: '2026-06', vatPayable: '100',
      }, meta);
      expect(surcharge.status).toBe('DRAFT');
      const [entry] = await db.select().from(schema.journalEntry).where(eq(schema.journalEntry.id, surcharge.journalEntryId!));
      expect(entry.status).toBe('DRAFT');
    } finally {
      await withTenant(db, tenantId, (tx) => tx.update(schema.tenant).set({ voucherReviewMode: 'IMMEDIATE' }).where(eq(schema.tenant.id, tenantId)));
    }
  });
});

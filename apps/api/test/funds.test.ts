import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { beforeAll, describe, expect, it } from 'vitest';
import * as schema from '../src/db/schema';
import type { Database } from '../src/db/client';
import { AuditService } from '../src/modules/platform/audit.service';
import { FundsService } from '../src/modules/funds/funds.service';

const memDb = drizzle(new PGlite(), { schema });
const db = memDb as unknown as Database;
const service = new FundsService(db, new AuditService(db));

let tenantAId = '';
let tenantBId = '';
const actorId = randomUUID();
let bankId = '';
let cashId = '';
let usdId = '';
let receiptPaymentId = '';

beforeAll(async () => {
  await memDb.execute(sql`set row_security = off`);
  await migrate(memDb, { migrationsFolder: path.resolve(__dirname, '../migrations') });
  const [tA] = await memDb.insert(schema.tenant).values({ tenantCode: 'FNA', tenantName: '资金租户A' }).returning();
  const [tB] = await memDb.insert(schema.tenant).values({ tenantCode: 'FNB', tenantName: '资金租户B' }).returning();
  tenantAId = tA.id;
  tenantBId = tB.id;
  const bank = await service.createAccount(tenantAId, actorId, null, {
    accountCode: 'BANK-001', accountName: '基本户', accountType: 'BANK', bankName: '示例银行', accountNo: '6222000012345678',
    currency: 'CNY', openingBalance: '1000', status: 'ACTIVE',
  }, {});
  bankId = bank.id;
  expect(bank.accountNo).toBe('****5678');
  const cash = await service.createAccount(tenantAId, actorId, null, {
    accountCode: 'CASH-001', accountName: '备用金', accountType: 'CASH', currency: 'CNY', openingBalance: '200', status: 'ACTIVE',
  }, {});
  cashId = cash.id;
  const usd = await service.createAccount(tenantAId, actorId, null, {
    accountCode: 'USD-001', accountName: '美元户', accountType: 'BANK', currency: 'USD', openingBalance: '50', status: 'ACTIVE',
  }, {});
  usdId = usd.id;

  const [rc] = await memDb.insert(schema.financePayment).values({
    tenantId: tenantAId, paymentNo: 'RC-FT-1', direction: 'RECEIPT', sourceType: 'SALES_ORDER', sourceId: randomUUID(),
    sourceNo: 'SO-X', counterpartyName: '客户一', amount: '300', paymentDate: '2026-12-10', accountId: bankId,
  }).returning();
  receiptPaymentId = rc.id;
  await memDb.insert(schema.financePayment).values({
    tenantId: tenantAId, paymentNo: 'PM-FT-1', direction: 'PAYMENT', sourceType: 'PURCHASE_ORDER', sourceId: randomUUID(),
    sourceNo: 'PO-X', counterpartyName: '供应商一', amount: '100', paymentDate: '2026-12-10', accountId: bankId,
  });
});

describe('资金管理（账户 / 转账 / 流水匹配 / 汇率）', () => {
  it('账户余额 = 期初 + 收款 - 付款；重复编码 409', async () => {
    const accounts = await service.listAccounts(tenantAId);
    expect(accounts.items.find((a) => a.id === bankId)!.balance).toBe('1200.000000');
    expect(accounts.items.find((a) => a.id === cashId)!.balance).toBe('200.000000');
    await expect(service.createAccount(tenantAId, actorId, null, {
      accountCode: 'BANK-001', accountName: '重复', accountType: 'BANK', currency: 'CNY', openingBalance: '0', status: 'ACTIVE',
    }, {})).rejects.toMatchObject({ status: 409 });
  });

  it('内部转账：余额校验、币种一致、同账户拦截', async () => {
    const transfer = await service.createTransfer(tenantAId, actorId, null, {
      fromAccountId: bankId, toAccountId: cashId, amount: '150', transferDate: '2026-12-11', remark: '提现',
    }, {});
    expect(transfer.transferNo).toMatch(/^FT-\d{6}-\d{4}$/);
    const accounts = await service.listAccounts(tenantAId);
    expect(accounts.items.find((a) => a.id === bankId)!.balance).toBe('1050.000000');
    expect(accounts.items.find((a) => a.id === cashId)!.balance).toBe('350.000000');

    await expect(service.createTransfer(tenantAId, actorId, null, {
      fromAccountId: bankId, toAccountId: bankId, amount: '1', transferDate: '2026-12-11',
    }, {})).rejects.toMatchObject({ status: 400 });
    await expect(service.createTransfer(tenantAId, actorId, null, {
      fromAccountId: bankId, toAccountId: cashId, amount: '999999', transferDate: '2026-12-11',
    }, {})).rejects.toMatchObject({ status: 400 });
    await expect(service.createTransfer(tenantAId, actorId, null, {
      fromAccountId: bankId, toAccountId: usdId, amount: '10', transferDate: '2026-12-11',
    }, {})).rejects.toMatchObject({ status: 400 });
    expect((await service.listTransfers(tenantAId)).items).toHaveLength(1);
  });

  it('银行流水导入：自动匹配收付款、重复流水号跳过、手工匹配校验', async () => {
    const first = await service.importStatement(tenantAId, actorId, {
      accountId: bankId,
      lines: [
        { transactionDate: '2026-12-11', direction: 'IN', amount: '300', counterpartyName: '客户一', summary: '货款', bankRef: 'B1' },
        { transactionDate: '2026-12-10', direction: 'OUT', amount: '100', counterpartyName: '供应商一', summary: '货款', bankRef: 'B2' },
        { transactionDate: '2026-12-12', direction: 'OUT', amount: '55', counterpartyName: '未知', summary: '手续费', bankRef: 'B3' },
      ],
    }, {});
    expect(first).toMatchObject({ imported: 3, matched: 2, unmatched: 1, skipped: 0 });

    const dup = await service.importStatement(tenantAId, actorId, {
      accountId: bankId,
      lines: [{ transactionDate: '2026-12-11', direction: 'IN', amount: '300', bankRef: 'B1' }],
    }, {});
    expect(dup).toMatchObject({ imported: 0, matched: 0, skipped: 1 });

    const unmatched = await service.listStatement(tenantAId, { page: 1, size: 20, status: 'UNMATCHED' });
    expect(unmatched.total).toBe(1);
    expect(unmatched.items[0].accountName).toBe('基本户');
    const line = unmatched.items[0];

    // 方向/金额不一致不可匹配
    await expect(service.matchStatementLine(tenantAId, actorId, line.id, receiptPaymentId, {})).rejects.toMatchObject({ status: 400 });

    const [extra] = await memDb.insert(schema.financePayment).values({
      tenantId: tenantAId, paymentNo: 'PM-FT-2', direction: 'PAYMENT', sourceType: 'PURCHASE_ORDER', sourceId: randomUUID(),
      sourceNo: 'PO-Y', counterpartyName: '未知', amount: '55', paymentDate: '2026-12-12',
    }).returning();
    const matched = await service.matchStatementLine(tenantAId, actorId, line.id, extra.id, {});
    expect(matched.status).toBe('MATCHED');
    expect(matched.matchedPaymentId).toBe(extra.id);
    await expect(service.matchStatementLine(tenantAId, actorId, line.id, extra.id, {})).rejects.toMatchObject({ status: 400 });
  });

  it('资金汇总：账户总额、收支与预测；租户隔离', async () => {
    const summary = await service.getSummary(tenantAId);
    expect(summary.accountCount).toBe(3);
    expect(summary.accountTotal).toBe('1450.000000');
    expect(summary.totalInflow).toBe('300.000000');
    expect(summary.totalOutflow).toBe('155.000000');
    const dec = summary.monthly.find((m) => m.month === '2026-12');
    expect(dec).toMatchObject({ inflow: '300.000000', outflow: '155.000000', net: '145.000000' });
    expect((await service.listAccounts(tenantBId)).items).toHaveLength(0);
    expect((await service.getSummary(tenantBId)).accountCount).toBe(0);
    expect((await service.listStatement(tenantBId, { page: 1, size: 20 })).total).toBe(0);
  });

  it('汇率维护：新增/覆盖更新、本位币拦截、租户隔离', async () => {
    const created = await service.upsertRate(tenantAId, actorId, { currency: 'USD', rate: '7.1', effectiveDate: '2026-12-01' }, {});
    expect(created.rate).toBe('7.10000000');
    const updated = await service.upsertRate(tenantAId, actorId, { currency: 'usd', rate: '7.2', effectiveDate: '2026-12-01', remark: '调整' }, {});
    expect(updated.id).toBe(created.id);
    expect(updated.rate).toBe('7.20000000');
    const rates = await service.listRates(tenantAId);
    expect(rates.items).toHaveLength(1);
    await expect(service.upsertRate(tenantAId, actorId, { currency: 'CNY', rate: '1', effectiveDate: '2026-12-01' }, {})).rejects.toMatchObject({ status: 400 });
    expect((await service.listRates(tenantBId)).items).toHaveLength(0);
  });
});

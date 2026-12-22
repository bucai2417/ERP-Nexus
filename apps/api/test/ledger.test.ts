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
import { FinanceService } from '../src/modules/finance/finance.service';
import { InventoryService } from '../src/modules/inventory/inventory.service';
import { FulfillmentService } from '../src/modules/fulfillment/fulfillment.service';

const db = drizzle(new PGlite(), { schema }) as unknown as Database;
const audit = new AuditService(db);
const ledger = new LedgerService(db, audit);
const finance = new FinanceService(db, audit);
const inventory = new InventoryService(db, audit);
const fulfillment = new FulfillmentService(db, audit, inventory);
const actorId = randomUUID();

let tenantAId = '';
let customerId = '';
let supplierId = '';
let materialId = '';
let warehouseId = '';
let warehouse2Id = '';
let salesOrderId = '';
let salesLineId = '';
const businessDate = '2026-12-18';

beforeAll(async () => {
  await db.execute(sql`set row_security = off`);
  await migrate(db as never, { migrationsFolder: path.resolve(__dirname, '../migrations') });
  const [t] = await db.insert(schema.tenant).values({ tenantCode: 'LDG', tenantName: '总账租户' }).returning();
  tenantAId = t.id;
  const [c] = await db.insert(schema.customer).values({ tenantId: t.id, customerCode: 'C1', customerName: '客户一' }).returning();
  customerId = c.id;
  const [s] = await db.insert(schema.supplier).values({ tenantId: t.id, supplierCode: 'S1', supplierName: '供应商一' }).returning();
  supplierId = s.id;
  const [m] = await db.insert(schema.material).values({ tenantId: t.id, materialCode: 'M1', materialName: '商品一', trackingType: 'NONE' }).returning();
  materialId = m.id;
  const [w1] = await db.insert(schema.warehouse).values({ tenantId: t.id, warehouseCode: 'W1', warehouseName: '主仓' }).returning();
  warehouseId = w1.id;
  const [w2] = await db.insert(schema.warehouse).values({ tenantId: t.id, warehouseCode: 'W2', warehouseName: '二仓' }).returning();
  warehouse2Id = w2.id;
  await inventory.createMovement(tenantAId, actorId, { warehouseId, materialId, direction: 'IN', quantity: '10' }, {});
  const [so] = await db.insert(schema.salesOrder).values({
    tenantId: t.id, documentNo: 'SO-LDG-0001', customerId, businessDate, status: 'APPROVED',
    totalAmount: '20.000000', taxAmount: '2.600000', createdBy: actorId,
  }).returning();
  salesOrderId = so.id;
  const [sl] = await db.insert(schema.salesOrderLine).values({
    tenantId: t.id, orderId: so.id, lineNo: 1, materialId, quantity: '2.000000', unitPrice: '10.000000',
    taxRate: '0.130000', amount: '20.000000', taxAmount: '2.600000',
  }).returning();
  salesLineId = sl.id;
});

describe('总账、发票与库存调拨/盘点', () => {
  it('默认科目自动建立；发货生成收入凭证；试算平衡', async () => {
    expect((await ledger.listAccounts(tenantAId)).length).toBeGreaterThanOrEqual(8);
    const delivered = await fulfillment.deliverSalesOrder(tenantAId, actorId, null, salesOrderId, {
      warehouseId, deliveryDate: businessDate, lines: [{ lineId: salesLineId, quantity: '2' }],
    }, {});
    expect(delivered.orderStatus).toBe('COMPLETED');
    const entries = await ledger.listJournalEntries(tenantAId, { page: 1, size: 20, sourceType: 'DELIVERY' });
    expect(entries.total).toBe(1);
    expect(entries.items[0].totalDebit).toBe('22.600000');
    expect(entries.items[0].totalCredit).toBe('22.600000');
    const detail = await ledger.getJournalEntry(tenantAId, entries.items[0].id);
    expect(detail.lines.map((l) => l.accountCode).sort()).toEqual(['1122', '2221', '6001']);
    const trial = await ledger.trialBalance(tenantAId);
    expect(trial.totalDebit).toBe(trial.totalCredit);
    expect(trial.totalDebit).toBe('22.600000');
    const recv = trial.items.find((i) => i.accountCode === '1122');
    expect(recv?.balance).toBe('22.600000');
  });

  it('手工凭证必须借贷平衡；制单与审核分离；收付款生成凭证', async () => {
    const accounts = await ledger.listAccounts(tenantAId);
    const bank = accounts.find((a) => a.accountCode === '1002')!;
    const expense = accounts.find((a) => a.accountCode === '6602')!;
    await expect(
      ledger.createManualEntry(tenantAId, actorId, null, {
        voucherDate: businessDate, description: '不平衡测试',
        lines: [{ accountId: expense.id, debit: '100', summary: '' }, { accountId: bank.id, credit: '90', summary: '' }],
      }, {}),
    ).rejects.toMatchObject({ status: 400 });
    const manual = await ledger.createManualEntry(tenantAId, actorId, null, {
      voucherDate: businessDate, description: '支付办公费用',
      lines: [{ accountId: expense.id, debit: '100', summary: '办公费' }, { accountId: bank.id, credit: '100', summary: '银行付款' }],
    }, {});
    expect(manual.voucherNo).toMatch(/^JE-\d{6}-\d{4}$/);
    expect(manual.sourceType).toBe('MANUAL');
    expect(manual.status).toBe('DRAFT');
    // 未过账草稿不进入科目余额
    const beforePost = await ledger.trialBalance(tenantAId);
    expect(beforePost.items.find((i) => i.accountCode === '6602')?.balance ?? '0.000000').toBe('0.000000');
    // 制单人不能自审
    await expect(ledger.postEntry(tenantAId, actorId, manual.id, {})).rejects.toMatchObject({ status: 400 });
    const posted = await ledger.postEntry(tenantAId, randomUUID(), manual.id, {});
    expect(posted.status).toBe('POSTED');
    expect(posted.reviewedAt).toBeTruthy();
    await expect(ledger.postEntry(tenantAId, randomUUID(), manual.id, {})).rejects.toMatchObject({ status: 400 });
    await expect(ledger.deleteDraftEntry(tenantAId, actorId, manual.id, {})).rejects.toMatchObject({ status: 400 });
    const draft = await ledger.createManualEntry(tenantAId, actorId, null, {
      voucherDate: businessDate, description: '待删除草稿',
      lines: [{ accountId: expense.id, debit: '1', summary: '' }, { accountId: bank.id, credit: '1', summary: '' }],
    }, {});
    expect(await ledger.deleteDraftEntry(tenantAId, actorId, draft.id, {})).toEqual({ ok: true });
    await expect(ledger.getJournalEntry(tenantAId, draft.id)).rejects.toMatchObject({ status: 404 });

    const payment = await finance.createPayment(tenantAId, actorId, null, {
      direction: 'RECEIPT', sourceType: 'SALES_ORDER', sourceId: salesOrderId, amount: '10', paymentDate: businessDate,
    }, {});
    expect(payment.paymentNo).toMatch(/^RC-/);
    const pays = await ledger.listJournalEntries(tenantAId, { page: 1, size: 20, sourceType: 'FINANCE_PAYMENT' });
    expect(pays.total).toBe(1);
    const trial = await ledger.trialBalance(tenantAId);
    expect(trial.totalDebit).toBe(trial.totalCredit);
    expect(trial.items.find((i) => i.accountCode === '6602')?.balance).toBe('100.000000');
  });

  it('发票开具、重复拦截、作废与重新开具', async () => {
    const inv = await finance.createInvoice(tenantAId, actorId, null, {
      invoiceType: 'SALES', sourceOrderId: salesOrderId, invoiceDate: businessDate, remark: '',
    }, {});
    expect(inv.invoiceNo).toMatch(/^INV-\d{6}-\d{4}$/);
    expect(inv.amount).toBe('20.000000');
    expect(inv.taxAmount).toBe('2.600000');
    expect(inv.totalAmount).toBe('22.600000');
    expect(inv.status).toBe('ISSUED');
    await expect(
      finance.createInvoice(tenantAId, actorId, null, { invoiceType: 'SALES', sourceOrderId: salesOrderId, invoiceDate: businessDate }, {}),
    ).rejects.toMatchObject({ status: 409 });
    const voided = await finance.voidInvoice(tenantAId, actorId, null, inv.id, {});
    expect(voided.status).toBe('VOID');
    const again = await finance.createInvoice(tenantAId, actorId, null, { invoiceType: 'SALES', sourceOrderId: salesOrderId, invoiceDate: businessDate }, {});
    expect(again.invoiceNo).not.toBe(inv.invoiceNo);
    const list = await finance.listInvoices(tenantAId, null, { page: 1, size: 20 });
    expect(list.total).toBe(2);
  });

  it('库存调拨双仓增减；盘点差异自动调整', async () => {
    const transfer = await inventory.createTransfer(tenantAId, actorId, null, {
      fromWarehouseId: warehouseId, toWarehouseId: warehouse2Id, transferDate: businessDate, remark: '',
      lines: [{ materialId, quantity: '3' }],
    }, {});
    expect(transfer.documentNo).toMatch(/^TR-\d{6}-\d{4}$/);
    let balances = await inventory.listBalances(tenantAId, { page: 1, size: 20 });
    const byWh = (id: string) => balances.items.find((b) => b.warehouseId === id)?.qty;
    expect(byWh(warehouseId)).toBe('5.000000');
    expect(byWh(warehouse2Id)).toBe('3.000000');
    await expect(
      inventory.createTransfer(tenantAId, actorId, null, {
        fromWarehouseId: warehouseId, toWarehouseId: warehouseId, transferDate: businessDate, lines: [{ materialId, quantity: '1' }],
      }, {}),
    ).rejects.toMatchObject({ status: 400 });
    await expect(
      inventory.createTransfer(tenantAId, actorId, null, {
        fromWarehouseId: warehouseId, toWarehouseId: warehouse2Id, transferDate: businessDate, lines: [{ materialId, quantity: '999' }],
      }, {}),
    ).rejects.toMatchObject({ status: 400 });
    balances = await inventory.listBalances(tenantAId, { page: 1, size: 20 });
    expect(byWh(warehouseId)).toBe('5.000000');

    const count = await inventory.createStockCount(tenantAId, actorId, null, {
      warehouseId: warehouseId, countDate: businessDate, remark: '',
      lines: [{ materialId, countedQty: '4' }],
    }, {});
    expect(count.documentNo).toMatch(/^SC-\d{6}-\d{4}$/);
    expect(count.status).toBe('PENDING_APPROVAL');
    balances = await inventory.listBalances(tenantAId, { page: 1, size: 20 });
    expect(byWh(warehouseId)).toBe('5.000000');
    const approved = await inventory.approveStockCount(tenantAId, randomUUID(), count.id, {}, {});
    expect(approved.status).toBe('APPROVED');
    balances = await inventory.listBalances(tenantAId, { page: 1, size: 20 });
    expect(byWh(warehouseId)).toBe('4.000000');
    const trial = await ledger.trialBalance(tenantAId);
    expect(trial.totalDebit).toBe(trial.totalCredit);

    const tx = await inventory.listTransactions(tenantAId, { page: 1, size: 50 });
    expect(tx.items.some((t) => t.remark?.includes('盘点调整'))).toBe(true);
    expect(supplierId).toBeTruthy();
  });

  it('资产负债表与利润表从已过账凭证汇总并自平衡', async () => {
    const trial = await ledger.trialBalance(tenantAId);
    const sum = (items: { amount: string }[]) => items.reduce((total, item) => total.plus(item.amount), new Decimal(0));
    const bs = await ledger.getBalanceSheet(tenantAId);
    const trialAssets = trial.items.filter((i) => i.accountType === 'ASSET')
      .reduce((total, i) => total.plus(i.balance), new Decimal(0));
    expect(bs.totalAssets).toBe(trialAssets.toFixed(6));
    expect(bs.totalAssets).toBe(sum(bs.assets).toFixed(6));
    expect(bs.balanced).toBe(true);
    expect(bs.totalAssets).toBe(bs.totalLiabilitiesAndEquity);
    expect(bs.assets.length + bs.liabilities.length).toBeGreaterThan(0);

    const income = await ledger.getIncomeStatement(tenantAId);
    expect(new Decimal(income.netProfit).eq(new Decimal(income.totalRevenue).minus(income.totalExpense))).toBe(true);
    expect(bs.unclosedProfit).toBe(income.netProfit);

    const monthly = await ledger.getBalanceSheet(tenantAId, '2026-12');
    expect(monthly.asOfDate).toBe('2026-12-31');
    expect(monthly.balanced).toBe(true);
    expect(monthly.totalAssets).toBe(bs.totalAssets);
    expect((await ledger.getIncomeStatement(tenantAId, '2026-12')).netProfit).toBe(income.netProfit);
  });
});

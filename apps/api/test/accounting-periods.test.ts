import 'reflect-metadata';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { Decimal } from 'decimal.js';
import { and, eq, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { Reflector } from '@nestjs/core';
import type { ExecutionContext } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { accountingPeriodActionSchema, accountingPeriodQuerySchema, accountingPeriodSchema, journalReverseSchema, PERMISSIONS } from '@nexus/shared';
import * as schema from '../src/db/schema';
import type { Database } from '../src/db/client';
import { withTenant } from '../src/db/tenant-tx';
import { PermissionsGuard } from '../src/common/permissions.guard';
import { AccountingPeriodController } from '../src/modules/finance/accounting-period.controller';
import { AccountingPeriodService, assertOpenPeriod } from '../src/modules/finance/accounting-period.service';
import { LedgerController } from '../src/modules/finance/ledger.controller';
import { LedgerService } from '../src/modules/finance/ledger.service';
import { postAutoJournal } from '../src/modules/finance/ledger-posting';
import { FinanceService } from '../src/modules/finance/finance.service';
import { FulfillmentService } from '../src/modules/fulfillment/fulfillment.service';
import { InventoryService } from '../src/modules/inventory/inventory.service';
import { ReturnsService } from '../src/modules/returns/returns.service';
import { AuditService } from '../src/modules/platform/audit.service';

const pg = new PGlite();
const db = drizzle(pg, { schema }) as unknown as Database;
const audit = new AuditService(db);
const periods = new AccountingPeriodService(db, audit);
const ledger = new LedgerService(db, audit);
const inventory = new InventoryService(db, audit);
const fulfillment = new FulfillmentService(db, audit, inventory);
const returns = new ReturnsService(db, audit, inventory);
const finance = new FinanceService(db, audit);
const actorId = randomUUID();
const reviewerId = randomUUID();
let tenantId = '';
let otherTenantId = '';
let warehouseId = '';
let materialId = '';
let customerId = '';
let supplierId = '';
let debitId = '';
let creditId = '';

const createDraft = (voucherDate: string, description: string, amount = '10.000001') => ledger.createManualEntry(tenantId, actorId, null, {
  voucherDate, description, lines: [{ accountId: debitId, debit: amount }, { accountId: creditId, credit: amount }],
}, {});
/** 制单与审核必须分离：草稿由 actorId 创建，reviewerId 审核过账。 */
const manual = async (voucherDate: string, description: string, amount = '10.000001') => {
  const draft = await createDraft(voucherDate, description, amount);
  return ledger.postEntry(tenantId, reviewerId, draft.id, {});
};
const close = (period: string) => periods.changeStatus(tenantId, actorId, period, 'CLOSED', '测试关账', {});
const reopen = (period: string) => periods.changeStatus(tenantId, actorId, period, 'OPEN', '测试反结账', {});

async function order(kind: 'sales' | 'purchase', code: string, unitPrice = '10') {
  const [header] = kind === 'sales'
    ? await db.insert(schema.salesOrder).values({ tenantId, customerId, documentNo: code, businessDate: '2026-01-01', status: 'APPROVED', totalAmount: '20', createdBy: actorId }).returning()
    : await db.insert(schema.purchaseOrder).values({ tenantId, supplierId, documentNo: code, businessDate: '2026-01-01', status: 'APPROVED', totalAmount: '20', createdBy: actorId }).returning();
  const table = kind === 'sales' ? schema.salesOrderLine : schema.purchaseOrderLine;
  const [line] = await db.insert(table).values({ tenantId, orderId: header.id, lineNo: 1, materialId, quantity: '2', unitPrice, taxRate: '0', amount: unitPrice === '0' ? '0' : '20', taxAmount: '0' }).returning();
  return { id: header.id, lineId: line.id };
}

async function businessSnapshot() {
  const tables = [schema.inventoryBalance, schema.inventoryTransaction, schema.goodsReceipt, schema.goodsReceiptLine,
    schema.deliveryOrder, schema.deliveryOrderLine, schema.salesReturn, schema.salesReturnLine,
    schema.purchaseReturn, schema.purchaseReturnLine, schema.financePayment, schema.journalEntry, schema.journalLine];
  const rows = await Promise.all(tables.map(table => db.select().from(table).where(eq(table.tenantId, tenantId))));
  return JSON.stringify(rows.map(items => [...items].sort((a, b) => a.id.localeCompare(b.id))));
}

beforeAll(async () => {
  await migrate(db as never, { migrationsFolder: path.resolve(__dirname, '../migrations') });
  const [t, other] = await db.insert(schema.tenant).values([
    { tenantCode: 'PERIODS', tenantName: '会计期间租户' }, { tenantCode: 'PERIODS-OTHER', tenantName: '其他租户' },
  ]).returning();
  tenantId = t.id;
  otherTenantId = other.id;
  const [c] = await db.insert(schema.customer).values({ tenantId, customerCode: 'PER-C', customerName: '测试客户' }).returning();
  customerId = c.id;
  const [s] = await db.insert(schema.supplier).values({ tenantId, supplierCode: 'PER-S', supplierName: '测试供应商' }).returning();
  supplierId = s.id;
  const [m] = await db.insert(schema.material).values({ tenantId, materialCode: 'PER-M', materialName: '测试物料', trackingType: 'NONE' }).returning();
  materialId = m.id;
  const [w] = await db.insert(schema.warehouse).values({ tenantId, warehouseCode: 'PER-W', warehouseName: '测试仓' }).returning();
  warehouseId = w.id;
  await inventory.createMovement(tenantId, actorId, { warehouseId, materialId, direction: 'IN', quantity: '100' }, {});
  const accounts = await ledger.listAccounts(tenantId);
  debitId = accounts.find(a => a.accountCode === '6602')!.id;
  creditId = accounts.find(a => a.accountCode === '1002')!.id;
});
afterAll(() => pg.close());

describe('租户自然月会计期间', () => {
  it('年度列表返回12月，查看不写表；首次登记幂等、关账和反结账均留审计', async () => {
    expect((await periods.list(tenantId, 2026)).items).toHaveLength(12);
    expect(await db.select().from(schema.accountingPeriod)).toHaveLength(0);
    await Promise.all(Array.from({ length: 3 }, () => withTenant(db, tenantId, tx => assertOpenPeriod(tx, tenantId, '2026-01-05'))));
    expect(await db.select().from(schema.accountingPeriod)).toHaveLength(1);
    await manual('2026-01-05', '期间测试');
    const row = await close('2026-01');
    expect(row).toMatchObject({ status: 'CLOSED', closedBy: actorId, reason: '测试关账' });
    expect((await close('2026-01')).closedAt).toEqual(row.closedAt);
    const jan = (await periods.list(tenantId, 2026)).items[0];
    expect(jan).toMatchObject({ entryCount: 1, totalDebit: '10.000001', totalCredit: '10.000001' });
    await expect(manual('2026-01-06', '不应入账')).rejects.toMatchObject({ status: 400 });
    const open = await reopen('2026-01');
    expect(open).toMatchObject({ status: 'OPEN', reopenedBy: actorId });
    await manual('2026-01-06', '反结账后入账');
    const events = await db.select().from(schema.auditEvent).where(eq(schema.auditEvent.resourceType, 'accounting_period'));
    expect(events.map(e => e.action)).toEqual(['finance.period.close', 'finance.period.reopen']);
  });

  it('月份、年度和原因校验；关闭权限不能代替反结账或冲销权限', () => {
    for (const bad of ['2026-00', '2026-13', '2026-1', 'abcd-01']) expect(accountingPeriodSchema.safeParse(bad).success).toBe(false);
    expect(accountingPeriodQuerySchema.safeParse({ year: '2026' }).success).toBe(true);
    expect(accountingPeriodQuerySchema.safeParse({ year: '1' }).success).toBe(false);
    expect(accountingPeriodActionSchema.safeParse({ reason: ' ' }).success).toBe(false);
    expect(journalReverseSchema.safeParse({ voucherDate: '2026-02-30', reason: '校正' }).success).toBe(false);
    const permissions = new PermissionsGuard(new Reflector());
    const context = (handler: Function, cls: Function) => ({ getHandler: () => handler, getClass: () => cls,
      switchToHttp: () => ({ getRequest: () => ({ session: { permissions: [PERMISSIONS.FINANCE_PERIOD_MANAGE] } }) }),
    }) as unknown as ExecutionContext;
    expect(permissions.canActivate(context(AccountingPeriodController.prototype.close, AccountingPeriodController))).toBe(true);
    expect(() => permissions.canActivate(context(AccountingPeriodController.prototype.reopen, AccountingPeriodController))).toThrow();
    expect(() => permissions.canActivate(context(LedgerController.prototype.reverse, LedgerController))).toThrow();
  });

  it('其他租户关账不影响本租户，关闭月凭证余额或分录不一致时拒绝', async () => {
    await periods.changeStatus(otherTenantId, actorId, '2026-03', 'CLOSED', '其他租户关账', {});
    await manual('2026-03-10', '租户隔离');
    const entry = await manual('2026-04-01', '待核对凭证');
    await db.update(schema.journalLine).set({ debit: '9' }).where(eq(schema.journalLine.id, entry.lines[0].id));
    await expect(close('2026-04')).rejects.toMatchObject({ status: 400 });
    expect((await periods.list(tenantId, 2026)).items[3].status).toBe('OPEN');
    await db.update(schema.journalLine).set({ debit: '10.000001' }).where(eq(schema.journalLine.id, entry.lines[0].id));
  });

  it('过账与关账并发后期间关闭且没有后续穿透写入', async () => {
    const draft = await createDraft('2028-01-01', '并发过账');
    const results = await Promise.allSettled([ledger.postEntry(tenantId, reviewerId, draft.id, {}), close('2028-01')]);
    const period = (await periods.list(tenantId, 2028)).items[0];
    const posted = await ledger.listJournalEntries(tenantId, { page: 1, size: 50, keyword: '并发过账', status: 'POSTED' });
    if (results[0].status === 'fulfilled') {
      expect(results[1].status).toBe('fulfilled');
      expect(period.status).toBe('CLOSED');
      expect(posted.total).toBe(1);
      await expect(manual('2028-01-02', '关闭后写入')).rejects.toMatchObject({ status: 400 });
    } else {
      // 过账输给关账时，关账必须因存在未过账凭证而拒绝，期间保持开放且没有已过账凭证。
      expect(period.status).toBe('OPEN');
      expect(posted.total).toBe(0);
      await expect(manual('2028-01-02', '开放期写入')).resolves.toMatchObject({ status: 'POSTED' });
    }
  });

  it('关闭后自动记账整体回滚，不留下默认科目、编号或凭证', async () => {
    await periods.changeStatus(otherTenantId, actorId, '2026-05', 'CLOSED', '关账', {});
    await expect(withTenant(db, otherTenantId, tx => postAutoJournal(tx, otherTenantId, null, {
      voucherDate: '2026-05-01', description: '关闭期内自动记账', sourceType: 'TEST', sourceId: randomUUID(),
      lines: [{ accountCode: '1002', debit: '1' }, { accountCode: '1122', credit: '1' }],
    }))).rejects.toMatchObject({ status: 400 });
    expect(await db.select().from(schema.journalEntry).where(eq(schema.journalEntry.tenantId, otherTenantId))).toHaveLength(0);
    expect(await db.select().from(schema.ledgerAccount).where(eq(schema.ledgerAccount.tenantId, otherTenantId))).toHaveLength(0);
    expect(await db.select().from(schema.documentSequence).where(eq(schema.documentSequence.tenantId, otherTenantId))).toHaveLength(0);
  });
});

describe('关账后的业务事务', () => {
  it('收货、发货、收付款被拦截且不改变库存或业务流水；零金额也不能绕过', async () => {
    const po = await order('purchase', 'PO-PER-CLOSED');
    const so = await order('sales', 'SO-PER-CLOSED');
    const zero = await order('sales', 'SO-PER-ZERO', '0');
    await close('2026-06');
    const before = await businessSnapshot();
    await expect(fulfillment.receivePurchaseOrder(tenantId, actorId, null, po.id, {
      warehouseId, receiptDate: '2026-06-02', lines: [{ lineId: po.lineId, quantity: '1' }],
    }, {})).rejects.toMatchObject({ status: 400 });
    for (const sales of [so, zero]) await expect(fulfillment.deliverSalesOrder(tenantId, actorId, null, sales.id, {
      warehouseId, deliveryDate: '2026-06-02', lines: [{ lineId: sales.lineId, quantity: '1' }],
    }, {})).rejects.toMatchObject({ status: 400 });
    await expect(finance.createPayment(tenantId, actorId, null, {
      direction: 'PAYMENT', sourceType: 'PURCHASE_ORDER', sourceId: po.id, amount: '1', paymentDate: '2026-06-02',
    }, {})).rejects.toMatchObject({ status: 400 });
    expect(await businessSnapshot()).toBe(before);
    expect((await db.select().from(schema.salesOrder).where(eq(schema.salesOrder.id, so.id)))[0].status).toBe('APPROVED');
  });

  it('已履约订单在关闭期退货被拒，库存与凭证不变；开放期允许正常退货', async () => {
    const po = await order('purchase', 'PO-PER-RET');
    const so = await order('sales', 'SO-PER-RET');
    await fulfillment.receivePurchaseOrder(tenantId, actorId, null, po.id, { warehouseId, receiptDate: '2026-07-01', lines: [{ lineId: po.lineId, quantity: '2' }] }, {});
    await fulfillment.deliverSalesOrder(tenantId, actorId, null, so.id, { warehouseId, deliveryDate: '2026-07-01', lines: [{ lineId: so.lineId, quantity: '2' }] }, {});
    await close('2026-07');
    const before = await businessSnapshot();
    await expect(returns.createSalesReturn(tenantId, actorId, null, so.id, { warehouseId, returnDate: '2026-07-02', lines: [{ lineId: so.lineId, quantity: '1' }] }, {})).rejects.toMatchObject({ status: 400 });
    await expect(returns.createPurchaseReturn(tenantId, actorId, null, po.id, { warehouseId, returnDate: '2026-07-02', lines: [{ lineId: po.lineId, quantity: '1' }] }, {})).rejects.toMatchObject({ status: 400 });
    expect(await businessSnapshot()).toBe(before);
    expect((await returns.createSalesReturn(tenantId, actorId, null, so.id, { warehouseId, returnDate: '2026-08-01', lines: [{ lineId: so.lineId, quantity: '1' }] }, {})).lines).toHaveLength(1);
  });
});

describe('反向凭证与余额', () => {
  it('跨月冲销保留原凭证，目标月反向发生额抵消期初，关联可追溯', async () => {
    const entry = await manual('2027-01-03', '跨月原凭证', '123.456789');
    await close('2027-01');
    const reversal = await ledger.reverseEntry(tenantId, actorId, entry.id, { voucherDate: '2027-02-02', reason: '更正录入' }, {});
    expect(reversal).toMatchObject({ status: 'POSTED', reversalOfId: entry.id, reversalReason: '更正录入', original: { id: entry.id, voucherNo: entry.voucherNo } });
    expect(reversal.lines.map(l => [l.debit, l.credit])).toEqual(entry.lines.map(l => [l.credit, l.debit]));
    const original = await ledger.getJournalEntry(tenantId, entry.id);
    expect(original).toMatchObject({ status: 'POSTED', reversedBy: actorId, reversal: { id: reversal.id } });
    const jan = await ledger.trialBalance(tenantId, '2027-01');
    const feb = await ledger.trialBalance(tenantId, '2027-02');
    const janExpense = jan.items.find(i => i.accountId === debitId)!;
    const febExpense = feb.items.find(i => i.accountId === debitId)!;
    expect(febExpense.openingBalance).toBe(janExpense.balance);
    expect(febExpense.balance).toBe(new Decimal(janExpense.balance).minus('123.456789').toFixed(6));
    expect(febExpense.credit).toBe('123.456789');
    expect(feb.totalDebit).toBe(feb.totalCredit);
    expect((await periods.list(tenantId, 2027)).items[0].status).toBe('CLOSED');
  });

  it('同月冲销净余额不变，并发重复只返回同一反向凭证，不支持二次冲销', async () => {
    const before = await ledger.trialBalance(tenantId);
    const entry = await manual('2027-03-01', '同月原凭证', '99');
    const input = { voucherDate: '2027-03-02', reason: '同月校正' };
    const [a, b] = await Promise.all([ledger.reverseEntry(tenantId, actorId, entry.id, input, {}), ledger.reverseEntry(tenantId, actorId, entry.id, input, {})]);
    expect(a.id).toBe(b.id);
    expect(await db.select().from(schema.journalEntry).where(eq(schema.journalEntry.reversalOfId, entry.id))).toHaveLength(1);
    await expect(ledger.reverseEntry(tenantId, actorId, a.id, input, {})).rejects.toMatchObject({ status: 400 });
    await expect(ledger.reverseEntry(tenantId, actorId, entry.id, { ...input, reason: '另一原因' }, {})).rejects.toMatchObject({ status: 409 });
    const after = await ledger.trialBalance(tenantId);
    expect(after.items.map(i => [i.accountId, i.balance])).toEqual(before.items.map(i => [i.accountId, i.balance]));
  });

  it('关闭目标期、早于原凭证、跨租户和不存在凭证均拒绝，业务事实不被冲销改变', async () => {
    const entry = await manual('2027-04-01', '不能冲销');
    await close('2027-04');
    const before = await businessSnapshot();
    await expect(ledger.reverseEntry(tenantId, actorId, entry.id, { voucherDate: '2027-04-02', reason: '关闭期' }, {})).rejects.toMatchObject({ status: 400 });
    await expect(ledger.reverseEntry(tenantId, actorId, entry.id, { voucherDate: '2027-03-01', reason: '日期错误' }, {})).rejects.toMatchObject({ status: 400 });
    await expect(ledger.reverseEntry(otherTenantId, actorId, entry.id, { voucherDate: '2027-05-01', reason: '越权' }, {})).rejects.toMatchObject({ status: 404 });
    expect(await businessSnapshot()).toBe(before);
    const businessEntry = (await ledger.listJournalEntries(tenantId, { page: 1, size: 50, sourceType: 'DELIVERY' })).items[0];
    const stockBefore = await db.select().from(schema.inventoryBalance);
    const deliveriesBefore = await db.select().from(schema.deliveryOrder);
    await ledger.reverseEntry(tenantId, actorId, businessEntry.id, { voucherDate: '2027-05-01', reason: '只调整会计分录' }, {});
    expect(await db.select().from(schema.inventoryBalance)).toEqual(stockBefore);
    expect(await db.select().from(schema.deliveryOrder)).toEqual(deliveriesBefore);
  });
});

import 'reflect-metadata';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { and, eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as schema from '../src/db/schema';
import type { Database } from '../src/db/client';
import { AuditService } from '../src/modules/platform/audit.service';
import { InventoryService } from '../src/modules/inventory/inventory.service';
import { ExtendedService } from '../src/modules/extended/extended.service';
import { LedgerService } from '../src/modules/finance/ledger.service';
import { AccountingPeriodService } from '../src/modules/finance/accounting-period.service';

const pg = new PGlite();
const db = drizzle(pg, { schema }) as unknown as Database;
const audit = new AuditService(db);
const inventory = new InventoryService(db, audit);
const service = new ExtendedService(db, audit, inventory);
const ledger = new LedgerService(db, audit);
const periods = new AccountingPeriodService(db, audit);
const actorId = randomUUID();

let tenantId = '';
let bookA = '';
let bookB = '';

async function linesOf(entryId: string) {
  return db
    .select({
      code: schema.ledgerAccount.accountCode,
      debit: schema.journalLine.debit,
      credit: schema.journalLine.credit,
    })
    .from(schema.journalLine)
    .innerJoin(schema.ledgerAccount, eq(schema.ledgerAccount.id, schema.journalLine.accountId))
    .where(and(eq(schema.journalLine.tenantId, tenantId), eq(schema.journalLine.entryId, entryId)));
}

/** 10,000 + 1,000 + 500 − 200 = 11,300 应发；11,300 − 800 − 300 = 10,200 实发。 */
async function newPayroll(employeeNo: string, extra: Record<string, unknown> = {}, legalEntityId: string | null = null) {
  return service.create('payroll-records', tenantId, actorId, {
    employeeNo, employeeName: `员工${employeeNo}`, period: '2026-12',
    baseSalary: '10000', allowance: '1000', overtimePay: '500', deduction: '200',
    socialInsurance: '800', tax: '300', netPay: '10200', ...extra,
  }, {}, legalEntityId);
}

async function errorOf(promise: Promise<unknown>) {
  try {
    await promise;
  } catch (error) {
    return error as { status?: number; getResponse?: () => unknown };
  }
  throw new Error('expected promise to reject');
}

beforeAll(async () => {
  await migrate(db as never, { migrationsFolder: path.resolve(__dirname, '../migrations') });
  const [t] = await db.insert(schema.tenant).values({ tenantCode: 'PAYROLL', tenantName: '薪资闭环租户' }).returning();
  tenantId = t.id;
  bookA = randomUUID();
  bookB = randomUUID();
});
afterAll(() => pg.close());

describe('薪资计提 / 发放凭证闭环', () => {
  it('计提生成 6602/2211 凭证，发放生成 2211/1002/2241/2221 凭证并锁定工资单', async () => {
    const record = await newPayroll('E100');

    const accrue = await service.accruePayroll(tenantId, actorId, record.id, {}, {});
    expect(accrue).toMatchObject({ grossPay: '11300.000000', netPay: '10200.000000' });
    expect(accrue.voucherNo).toMatch(/^JE-/);
    const accrualLines = await linesOf(accrue.entryId);
    expect(accrualLines.map((l) => [l.code, l.debit, l.credit]).sort()).toEqual([
      ['2211', '0.000000', '11300.000000'],
      ['6602', '11300.000000', '0.000000'],
    ]);
    const [accrualEntry] = await db.select().from(schema.journalEntry).where(eq(schema.journalEntry.id, accrue.entryId));
    expect(accrualEntry).toMatchObject({
      voucherDate: '2026-12-31', sourceType: 'PAYROLL_ACCRUAL', sourceId: record.id, sourceNo: 'E100',
    });
    const auditRows = await db.select().from(schema.auditEvent)
      .where(and(eq(schema.auditEvent.tenantId, tenantId), eq(schema.auditEvent.action, 'payroll.accrue')));
    expect(auditRows.some((e) => e.resourceId === record.id)).toBe(true);

    const listed = await service.list('payroll-records', tenantId, { page: 1, size: 50, legalEntityId: null });
    const item = listed.items.find((r) => r.id === record.id);
    expect(item).toMatchObject({
      status: 'DRAFT', accrued: true, accrualVoucherNo: accrue.voucherNo, accrualEntryId: accrue.entryId,
      paymentVoucherNo: null, paymentEntryId: null,
    });

    // 重复计提被拒；已计提后仅可改备注
    const duplicateAccrue = await errorOf(service.accruePayroll(tenantId, actorId, record.id, {}, {}));
    expect(duplicateAccrue.status).toBe(409);
    const lockedUpdate = await errorOf(service.update('payroll-records', tenantId, actorId, record.id, { baseSalary: '20000' }, {}));
    expect(lockedUpdate.status).toBe(400);
    const remarkUpdate = await service.update('payroll-records', tenantId, actorId, record.id, { remark: '已核对' }, {});
    expect(remarkUpdate.remark).toBe('已核对');

    const pay = await service.payPayroll(tenantId, actorId, record.id, { paidDate: '2027-01-05', voucherDate: '2027-01-05' }, {});
    expect(pay).toMatchObject({ grossPay: '11300.000000', netPay: '10200.000000' });
    expect(pay.record).toMatchObject({ status: 'PAID', paidDate: '2027-01-05' });
    const paymentLines = await linesOf(pay.entryId);
    expect(paymentLines.map((l) => [l.code, l.debit, l.credit]).sort()).toEqual([
      ['1002', '0.000000', '10200.000000'],
      ['2211', '11300.000000', '0.000000'],
      ['2221', '0.000000', '300.000000'],
      ['2241', '0.000000', '800.000000'],
    ]);
    const [paymentEntry] = await db.select().from(schema.journalEntry).where(eq(schema.journalEntry.id, pay.entryId));
    expect(paymentEntry).toMatchObject({
      voucherDate: '2027-01-05', sourceType: 'PAYROLL_PAYMENT', sourceId: record.id,
    });

    const duplicatePay = await errorOf(service.payPayroll(tenantId, actorId, record.id, {}, {}));
    expect(duplicatePay.status).toBe(409);
    const paidUpdate = await errorOf(service.update('payroll-records', tenantId, actorId, record.id, { allowance: '1' }, {}));
    expect(paidUpdate.status).toBe(400);
    const paidRemark = await service.update('payroll-records', tenantId, actorId, record.id, { remark: '已发放' }, {});
    expect(paidRemark.remark).toBe('已发放');

    const after = await service.list('payroll-records', tenantId, { page: 1, size: 50, legalEntityId: null });
    expect(after.items.find((r) => r.id === record.id)).toMatchObject({
      status: 'PAID', paidDate: '2027-01-05', accrued: true,
      accrualVoucherNo: accrue.voucherNo, paymentVoucherNo: pay.voucherNo,
    });
  });

  it('未计提不得发放，通用创建/更新不能把状态直接改成已发放，期间格式非法被拒', async () => {
    const record = await newPayroll('E200');
    const notAccrued = await errorOf(service.payPayroll(tenantId, actorId, record.id, {}, {}));
    expect(notAccrued.status).toBe(400);
    expect(notAccrued.getResponse?.()).toMatchObject({ code: 'VALIDATION_FAILED' });

    const badStatus = await errorOf(service.update('payroll-records', tenantId, actorId, record.id, { status: 'PAID' }, {}));
    expect(badStatus.status).toBe(400);
    const createPaid = await errorOf(newPayroll('E201', { status: 'PAID' }));
    expect(createPaid.status).toBe(400);

    const badPeriod = await errorOf(newPayroll('E202', { period: '2026-13' }));
    expect(badPeriod.status).toBe(400);
    const shortPeriod = await errorOf(service.update('payroll-records', tenantId, actorId, record.id, { period: '2026-1' }, {}));
    expect(shortPeriod.status).toBe(400);
    const okRemark = await service.update('payroll-records', tenantId, actorId, record.id, { remark: '待核对' }, {});
    expect(okRemark.remark).toBe('待核对');
  });

  it('应发非正、实发为负、实发与公式不一致时拒绝计提', async () => {
    const zero = await newPayroll('E300', {
      baseSalary: '0', allowance: '0', overtimePay: '0', deduction: '0', socialInsurance: '0', tax: '0', netPay: '0',
    });
    const grossError = await errorOf(service.accruePayroll(tenantId, actorId, zero.id, {}, {}));
    expect(grossError.status).toBe(400);

    const negative = await newPayroll('E301', {
      baseSalary: '100', allowance: '0', overtimePay: '0', deduction: '0', socialInsurance: '200', tax: '0', netPay: '0',
    });
    const negativeError = await errorOf(service.accruePayroll(tenantId, actorId, negative.id, {}, {}));
    expect(negativeError.status).toBe(400);

    const mismatch = await newPayroll('E302', {
      baseSalary: '5000', allowance: '0', overtimePay: '0', deduction: '0', socialInsurance: '200', tax: '100', netPay: '5000',
    });
    const mismatchError = await errorOf(service.accruePayroll(tenantId, actorId, mismatch.id, {}, {}));
    expect(mismatchError.status).toBe(400);
    expect(mismatchError.getResponse?.()).toMatchObject({ message: expect.stringContaining('4700.000000') });

    // 修正实发金额后可正常计提
    await service.update('payroll-records', tenantId, actorId, mismatch.id, { netPay: '4700' }, {});
    const fixed = await service.accruePayroll(tenantId, actorId, mismatch.id, {}, {});
    expect(fixed).toMatchObject({ grossPay: '5000.000000', netPay: '4700.000000' });
  });

  it('关账期间拒绝计提与发放，换到开放期间凭证日期可入账', async () => {
    await periods.changeStatus(tenantId, actorId, '2026-11', 'CLOSED', '十一月结账', {});
    const record = await newPayroll('E400', { period: '2026-11', netPay: '10200' });
    const closedAccrue = await errorOf(service.accruePayroll(tenantId, actorId, record.id, {}, {}));
    expect(closedAccrue.status).toBe(400);
    expect(closedAccrue.getResponse?.()).toMatchObject({ code: 'FINANCE_PERIOD_CLOSED' });

    const openAccrue = await service.accruePayroll(tenantId, actorId, record.id, { voucherDate: '2026-12-05' }, {});
    expect(openAccrue.voucherNo).toMatch(/^JE-/);
    const [entry] = await db.select().from(schema.journalEntry).where(eq(schema.journalEntry.id, openAccrue.entryId));
    expect(entry.voucherDate).toBe('2026-12-05');

    const closedPay = await errorOf(service.payPayroll(tenantId, actorId, record.id, { voucherDate: '2026-11-30' }, {}));
    expect(closedPay.status).toBe(400);
    const openPay = await service.payPayroll(tenantId, actorId, record.id, { paidDate: '2026-12-10', voucherDate: '2026-12-10' }, {});
    expect(openPay.record.status).toBe('PAID');
  });

  it('账套隔离与期间汇总统计准确', async () => {
    const a = await newPayroll('E500', { period: '2027-01' }, bookA);
    const b = await newPayroll('E501', { period: '2027-01', baseSalary: '6000', allowance: '0', overtimePay: '0', deduction: '0', socialInsurance: '500', tax: '50', netPay: '5450' }, bookB);

    // 用共享账套或不匹配账套操作跨账套工资单均 404
    const wrongNull = await errorOf(service.accruePayroll(tenantId, actorId, a.id, {}, {}, null));
    expect(wrongNull.status).toBe(404);
    const wrongBook = await errorOf(service.accruePayroll(tenantId, actorId, a.id, {}, {}, bookB));
    expect(wrongBook.status).toBe(404);

    const accrueA = await service.accruePayroll(tenantId, actorId, a.id, { voucherDate: '2027-01-31' }, {}, bookA);
    await service.payPayroll(tenantId, actorId, a.id, { paidDate: '2027-02-05', voucherDate: '2027-02-05' }, {}, bookA);
    expect(accrueA.voucherNo).toMatch(/^JE-/);

    const summaryA = await service.payrollSummary(tenantId, '2027-01', bookA);
    expect(summaryA).toEqual({
      period: '2027-01', count: 1, accruedCount: 1, paidCount: 1,
      grossTotal: '11300.000000', deductionTotal: '200.000000',
      socialInsuranceTotal: '800.000000', taxTotal: '300.000000',
      netTotal: '10200.000000', paidNetTotal: '10200.000000',
    });
    const summaryB = await service.payrollSummary(tenantId, '2027-01', bookB);
    expect(summaryB).toEqual({
      period: '2027-01', count: 1, accruedCount: 0, paidCount: 0,
      grossTotal: '6000.000000', deductionTotal: '0.000000',
      socialInsuranceTotal: '500.000000', taxTotal: '50.000000',
      netTotal: '5450.000000', paidNetTotal: '0.000000',
    });
    expect(b.status).toBe('DRAFT');

    const sharedSummary = await service.payrollSummary(tenantId, '2026-12', null);
    expect(sharedSummary.count).toBeGreaterThanOrEqual(3);
    expect(sharedSummary.paidCount).toBeGreaterThanOrEqual(1);
  });

  it('全部凭证借贷平衡', async () => {
    const trial = await ledger.trialBalance(tenantId);
    expect(trial.totalDebit).toBe(trial.totalCredit);
  });
});

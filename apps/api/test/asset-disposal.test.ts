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
import { AuditService } from '../src/modules/platform/audit.service';
import { AccountingPeriodService } from '../src/modules/finance/accounting-period.service';
import { ExtendedService } from '../src/modules/extended/extended.service';

const pg = new PGlite();
const db = drizzle(pg, { schema }) as unknown as Database;
const audit = new AuditService(db);
const periods = new AccountingPeriodService(db, audit);
const service = new ExtendedService(db, audit, null as never, null as never);
const actorId = randomUUID();
let tenantId = '';

const asset = (code: string, extra: Record<string, unknown> = {}) =>
  service.create('assets', tenantId, actorId, {
    assetCode: code,
    assetName: code,
    originalValue: '12000',
    usefulLifeMonths: 12,
    purchaseDate: '2026-01-15',
    status: 'IN_USE',
    ...extra,
  }, {});

const dispose = (id: string, input: { disposalDate: string; disposalAmount?: string; reason: string }) =>
  service.disposeAsset(tenantId, actorId, null, id, { disposalAmount: '0', ...input }, {});

async function entryLines(entryId: string) {
  return db
    .select({
      code: schema.ledgerAccount.accountCode,
      summary: schema.journalLine.summary,
      debit: schema.journalLine.debit,
      credit: schema.journalLine.credit,
    })
    .from(schema.journalLine)
    .innerJoin(schema.ledgerAccount, eq(schema.ledgerAccount.id, schema.journalLine.accountId))
    .where(and(eq(schema.journalLine.tenantId, tenantId), eq(schema.journalLine.entryId, entryId)));
}

/** 分录按「科目:借/贷金额」归一化，便于整体比对。 */
async function entryShape(entryId: string) {
  const rows = await entryLines(entryId);
  return rows
    .map((r) => `${r.code}:${new Decimal(r.debit).gt(0) ? `D${r.debit}` : `C${r.credit}`}`)
    .sort();
}

const item = async (id: string, period: string) => {
  const result = await service.assetDepreciation(tenantId, period);
  return result.items.find((row) => row.id === id)!;
};

beforeAll(async () => {
  await migrate(db as never, { migrationsFolder: path.resolve(__dirname, '../migrations') });
  const [t] = await db.insert(schema.tenant).values({ tenantCode: 'ASSETDISPOSE', tenantName: '资产处置租户' }).returning();
  tenantId = t.id;
});
afterAll(() => pg.close());

describe('资产处置与部门分摊', () => {
  it('折旧按使用部门拆行，未填部门归入未分配部门', async () => {
    const finance = await asset('ALLOC-FIN', { department: '财务部', originalValue: '12000' });
    const sales = await asset('ALLOC-SALES', { department: '销售部', originalValue: '6000' });
    const none = await asset('ALLOC-NONE', { originalValue: '2400' });
    expect([finance, sales, none].every((a) => a.id)).toBe(true);

    const result = await service.postAssetDepreciation(tenantId, actorId, null, '2026-03', {});
    // 2026-03 当月计提 1 个月：12000/12、6000/12、2400/12
    expect(result.totalAmount).toBe('1700.000000');
    expect(result.assetCount).toBe(3);
    const allocation = new Map(result.departments.map((d) => [d.department, `${d.assetCount}:${d.amount}`]));
    expect(allocation.get('财务部')).toBe('1:1000.000000');
    expect(allocation.get('销售部')).toBe('1:500.000000');
    expect(allocation.get('未分配部门')).toBe('1:200.000000');

    const rows = await entryLines(result.entryId);
    const expense = rows.filter((r) => r.code === '6602');
    expect(expense).toHaveLength(3);
    expect(expense.map((r) => r.summary).sort()).toEqual([
      '计提折旧—未分配部门（1 项）',
      '计提折旧—财务部（1 项）',
      '计提折旧—销售部（1 项）',
    ]);
    const debit = rows.reduce((sum, r) => sum.plus(r.debit), new Decimal(0));
    const credit = rows.reduce((sum, r) => sum.plus(r.credit), new Decimal(0));
    expect(debit.toFixed(6)).toBe('1700.000000');
    expect(credit.toFixed(6)).toBe('1700.000000');
  });

  it('处置：结转原值与累计折旧，差额计入营业外收入', async () => {
    const a = await asset('DISP-GAIN');
    await service.postAssetDepreciation(tenantId, actorId, null, '2026-04', {});
    const result = await dispose(a.id, { disposalDate: '2026-04-20', disposalAmount: '10000', reason: '出售' });
    expect(result).toMatchObject({
      originalValue: '12000.000000',
      accumulatedDepreciation: '3000.000000',
      netBookValue: '9000.000000',
      disposalAmount: '10000.000000',
      gainOrLoss: '1000.000000',
    });
    expect(result.voucherNo).toMatch(/^JE-/);
    expect(await entryShape(result.entryId)).toEqual([
      '1002:D10000.000000',
      '1601:C12000.000000',
      '1602:D3000.000000',
      '1603:C9000.000000',
      '1603:D9000.000000',
      '6301:C1000.000000',
    ]);
    expect(result.asset).toMatchObject({
      status: 'DISPOSED',
      disposalDate: '2026-04-20',
      disposalAmount: '10000.000000',
      disposalReason: '出售',
      disposalEntryId: result.entryId,
    });
  });

  it('处置当月未计提折旧时拒绝，避免该月费用漏记', async () => {
    const a = await asset('DISP-NOPOST');
    await expect(dispose(a.id, { disposalDate: '2026-05-20', reason: '未计提即处置' }))
      .rejects.toMatchObject({ status: 400 });
  });

  it('处置后折旧停在处置月，后续期间不再计提', async () => {
    const result = await service.assetDepreciation(tenantId, '2026-09');
    const disposed = result.items.find((row) => row.assetCode === 'DISP-GAIN')!;
    expect(disposed).toMatchObject({
      monthsUsed: 3,
      monthlyDepreciation: '0.000000',
      accumulatedDepreciation: '3000.000000',
      netValue: '9000.000000',
      disposalDate: '2026-04-20',
    });
  });

  it('无处置收入时净损失计入营业外支出', async () => {
    const a = await asset('DISP-LOSS', { originalValue: '1200', usefulLifeMonths: 12 });
    const result = await dispose(a.id, { disposalDate: '2026-04-20', reason: '报废' });
    // 3 个月累计折旧 300，净值 900，无收入 → 损失 900
    expect(result.netBookValue).toBe('900.000000');
    expect(result.gainOrLoss).toBe('-900.000000');
    expect(await entryShape(result.entryId)).toEqual([
      '1601:C1200.000000',
      '1602:D300.000000',
      '1603:C900.000000',
      '1603:D900.000000',
      '6711:D900.000000',
    ]);
  });

  it('不能重复处置，处置日期不能早于购置日期', async () => {
    const a = await asset('DISP-DUP');
    await dispose(a.id, { disposalDate: '2026-04-20', reason: '出售' });
    await expect(dispose(a.id, { disposalDate: '2026-05-20', reason: '再次出售' })).rejects.toMatchObject({ status: 409 });

    const b = await asset('DISP-EARLY');
    await expect(dispose(b.id, { disposalDate: '2025-12-31', reason: '早于购置' })).rejects.toMatchObject({ status: 400 });
  });

  it('处置月之后已生成折旧凭证时拒绝', async () => {
    const a = await asset('DISP-LATE');
    await service.postAssetDepreciation(tenantId, actorId, null, '2026-06', {});
    await expect(dispose(a.id, { disposalDate: '2026-05-20', reason: '回溯处置' })).rejects.toMatchObject({ status: 400 });
  });

  it('已关闭期间不能处置', async () => {
    const a = await asset('DISP-CLOSED');
    await service.postAssetDepreciation(tenantId, actorId, null, '2026-07', {});
    await periods.changeStatus(tenantId, actorId, '2026-07', 'CLOSED', '测试关账', {});
    await expect(dispose(a.id, { disposalDate: '2026-07-15', reason: '关闭期间处置' })).rejects.toMatchObject({ status: 400 });
  });

  it('通用更新不能绕过处置：直接置为已处置被拒，已处置资产只读', async () => {
    const a = await asset('DISP-GUARD');
    await expect(service.update('assets', tenantId, actorId, a.id, { status: 'DISPOSED' }, {}))
      .rejects.toMatchObject({ status: 400 });

    await service.postAssetDepreciation(tenantId, actorId, null, '2026-08', {});
    await dispose(a.id, { disposalDate: '2026-08-20', reason: '出售' });
    await expect(service.update('assets', tenantId, actorId, a.id, { originalValue: '20000' }, {}))
      .rejects.toMatchObject({ status: 400 });
    const updated = await service.update('assets', tenantId, actorId, a.id, { remark: '补充说明' }, {});
    expect(updated).toMatchObject({ remark: '补充说明', status: 'DISPOSED' });
  });

  it('未登记期间自动创建，处置凭证带来源标识', async () => {
    const a = await asset('DISP-SOURCE', { purchaseDate: '2027-02-15', originalValue: '12000' });
    await service.postAssetDepreciation(tenantId, actorId, null, '2027-03', {});
    const result = await dispose(a.id, { disposalDate: '2027-03-10', reason: '出售' });
    const [entry] = await db.select().from(schema.journalEntry)
      .where(and(eq(schema.journalEntry.tenantId, tenantId), eq(schema.journalEntry.id, result.entryId)));
    expect(entry).toMatchObject({ sourceType: 'ASSET_DISPOSAL', sourceNo: 'DISP-SOURCE', status: 'POSTED' });
    const [period] = await db.select().from(schema.accountingPeriod)
      .where(and(eq(schema.accountingPeriod.tenantId, tenantId), eq(schema.accountingPeriod.period, '2027-03')));
    expect(period.status).toBe('OPEN');
  });
});

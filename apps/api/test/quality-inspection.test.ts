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
let otherTenantId = '';
let warehouseId = '';
let rawId = '';
let finishedId = '';
let zeroId = '';
let batchId = '';
let serviceId = '';
let bookA = '';
let bookB = '';
let otherMaterialId = '';
let otherWarehouseId = '';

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

async function balanceQty(materialId: string) {
  const rows = await inventory.listBalances(tenantId, { page: 1, size: 100 });
  return rows.items.find((b) => b.materialId === materialId)?.qty ?? '0.000000';
}

async function newInspection(
  no: string,
  input: Record<string, unknown>,
  legalEntityId: string | null = null,
  tenant: string = tenantId,
) {
  return service.create('inspections', tenant, actorId, {
    inspectionNo: no,
    inspectionType: 'IQC',
    materialId: rawId,
    warehouseId,
    quantity: '100',
    qualifiedQty: '90',
    result: 'PASS',
    inspectedDate: '2026-12-05',
    ...input,
  }, {}, legalEntityId);
}

beforeAll(async () => {
  await migrate(db as never, { migrationsFolder: path.resolve(__dirname, '../migrations') });
  const [t] = await db.insert(schema.tenant).values({ tenantCode: 'QI-TEST', tenantName: '质检租户' }).returning();
  tenantId = t.id;
  const [other] = await db.insert(schema.tenant).values({ tenantCode: 'QI-OTHER', tenantName: '其他租户' }).returning();
  otherTenantId = other.id;
  const ins = async (values: Partial<typeof schema.material.$inferInsert> & { materialCode: string; materialName: string }) => {
    const [row] = await db.insert(schema.material).values({ tenantId, ...values }).returning();
    return row.id;
  };
  rawId = await ins({ materialCode: 'RM-Q', materialName: '原料Q', materialType: 'RAW', standardPrice: '12.5' });
  finishedId = await ins({ materialCode: 'FG-Q', materialName: '成品Q', materialType: 'FINISHED', standardPrice: '20' });
  zeroId = await ins({ materialCode: 'RM-Z', materialName: '零成本原料', materialType: 'RAW', standardPrice: '0' });
  batchId = await ins({ materialCode: 'RM-B', materialName: '批次原料', materialType: 'RAW', trackingType: 'BATCH', standardPrice: '5' });
  serviceId = await ins({ materialCode: 'SV-Q', materialName: '质检服务', materialType: 'SERVICE', standardPrice: '10' });
  const wh = await inventory.createWarehouse(tenantId, actorId, { warehouseCode: 'WH-Q', warehouseName: '质检仓' }, {});
  warehouseId = wh.id;
  const [ea] = await db.insert(schema.legalEntity).values({ tenantId, entityCode: 'QI-A', entityName: '质检甲法人', baseCurrency: 'CNY' }).returning();
  bookA = ea.id;
  const [eb] = await db.insert(schema.legalEntity).values({ tenantId, entityCode: 'QI-B', entityName: '质检乙法人', baseCurrency: 'CNY' }).returning();
  bookB = eb.id;
  // 其他租户的物料与仓库，用于租户隔离验证
  const [om] = await db.insert(schema.material).values({ tenantId: otherTenantId, materialCode: 'RM-O', materialName: '外租户原料', standardPrice: '3' }).returning();
  const [ow] = await db.insert(schema.warehouse).values({ tenantId: otherTenantId, warehouseCode: 'WH-O', warehouseName: '外租户仓' }).returning();
  otherMaterialId = om.id;
  otherWarehouseId = ow.id;
});
afterAll(() => pg.close());

describe('质量检验处置：联动库存与暂估应付', () => {
  it('合格检验按合格数量入库并生成暂估应付凭证，重复处置与后续编辑被拒', async () => {
    const insp = await newInspection('QI-1', { quantity: '100', qualifiedQty: '90', result: 'PASS' });
    const res = await service.disposeInspection(tenantId, actorId, insp.id, { dispositionDate: '2026-12-05' }, {}, null);
    expect(res).toMatchObject({
      qualifiedQty: '90.000000',
      rejectedQty: '10.000000',
      stockInQty: '90.000000',
      unitCost: '12.500000',
      inventoryAmount: '1125.000000',
    });
    expect(res.transactionId).toBeTruthy();
    expect(res.entryId).toBeTruthy();
    expect(res.voucherNo).toMatch(/^JE-/);
    expect(res.inspection).toMatchObject({ postedAt: expect.anything(), dispositionDate: '2026-12-05' });

    expect(await balanceQty(rawId)).toBe('90.000000');
    const [tx] = await db.select().from(schema.inventoryTransaction)
      .where(and(eq(schema.inventoryTransaction.tenantId, tenantId), eq(schema.inventoryTransaction.id, res.transactionId!)));
    expect(tx).toMatchObject({
      businessType: 'QUALITY_IN',
      direction: 'IN',
      quantity: '90.000000',
      unitCost: '12.500000',
      businessDate: '2026-12-05',
      sourceType: 'QUALITY_INSPECTION',
      sourceId: insp.id,
    });

    const lines = await linesOf(res.entryId!);
    expect(lines.map((l) => [l.code, l.debit, l.credit]).sort()).toEqual([
      ['1403', '1125.000000', '0.000000'],
      ['2202', '0.000000', '1125.000000'],
    ]);

    await expect(service.disposeInspection(tenantId, actorId, insp.id, {}, {}, null))
      .rejects.toMatchObject({ status: 409 });
    await expect(service.update('inspections', tenantId, actorId, insp.id, { result: 'FAIL' }, {}, null))
      .rejects.toMatchObject({ status: 400 });
    await expect(service.update('inspections', tenantId, actorId, insp.id, { qualifiedQty: '80' }, {}, null))
      .rejects.toMatchObject({ status: 400 });
    const remark = await service.update('inspections', tenantId, actorId, insp.id, { remark: '已复核' }, {}, null);
    expect(remark).toMatchObject({ remark: '已复核', postedAt: expect.anything() });
    const sameFullBody = await service.update('inspections', tenantId, actorId, insp.id, {
      inspectionNo: 'QI-1', inspectionType: 'IQC', materialId: rawId, warehouseId,
      quantity: '100', qualifiedQty: '90', result: 'PASS', inspectedDate: '2026-12-05', remark: '已复核2',
    }, {}, null);
    expect(sameFullBody).toMatchObject({ remark: '已复核2', postedAt: expect.anything() });
    await expect(service.update('inspections', tenantId, actorId, insp.id, { quantity: '99' }, {}, null))
      .rejects.toMatchObject({ status: 400 });
  });

  it('让步接收按标准成本入库产成品，零成本只入库不入账，试算平衡', async () => {
    const concession = await newInspection('QI-2', {
      materialId: finishedId, quantity: '10', qualifiedQty: '8', result: 'CONCESSION', inspectedDate: '2026-12-06',
    });
    const res = await service.disposeInspection(tenantId, actorId, concession.id, { dispositionDate: '2026-12-06' }, {}, null);
    expect(res).toMatchObject({ unitCost: '20.000000', inventoryAmount: '160.000000', rejectedQty: '2.000000' });
    const lines = await linesOf(res.entryId!);
    expect(lines.map((l) => [l.code, l.debit, l.credit]).sort()).toEqual([
      ['1405', '160.000000', '0.000000'],
      ['2202', '0.000000', '160.000000'],
    ]);
    expect(await balanceQty(finishedId)).toBe('8.000000');

    const zero = await newInspection('QI-3', {
      materialId: zeroId, quantity: '5', qualifiedQty: '5', result: 'PASS', inspectedDate: '2026-12-06',
    });
    const zeroRes = await service.disposeInspection(tenantId, actorId, zero.id, { dispositionDate: '2026-12-06' }, {}, null);
    expect(zeroRes).toMatchObject({ unitCost: '0.000000', inventoryAmount: '0.000000', voucherNo: '' });
    expect(zeroRes.transactionId).toBeTruthy();
    expect(zeroRes.entryId).toBeNull();
    expect(await balanceQty(zeroId)).toBe('5.000000');

    const trial = await ledger.trialBalance(tenantId, '2026-12', null);
    expect(trial.totalDebit).toBe(trial.totalCredit);
    expect(trial.items.find((r) => r.accountCode === '1403')?.balance).toBe('1125.000000');
    expect(trial.items.find((r) => r.accountCode === '1405')?.balance).toBe('160.000000');
    expect(trial.items.find((r) => r.accountCode === '2202')?.balance).toBe('-1285.000000');
  });

  it('判定约束、批次追溯与错误路径', async () => {
    const pending = await newInspection('QI-P1', { result: 'PENDING', qualifiedQty: '0' });
    await expect(service.disposeInspection(tenantId, actorId, pending.id, {}, {}, null))
      .rejects.toMatchObject({ status: 400 });

    const before = await balanceQty(rawId);
    const fail = await newInspection('QI-F1', { quantity: '20', qualifiedQty: '0', result: 'FAIL', inspectedDate: '2026-12-07' });
    const failRes = await service.disposeInspection(tenantId, actorId, fail.id, { dispositionDate: '2026-12-07' }, {}, null);
    expect(failRes).toMatchObject({ qualifiedQty: '0.000000', rejectedQty: '20.000000', inventoryAmount: '0.000000', voucherNo: '' });
    expect(failRes.transactionId).toBeNull();
    expect(failRes.entryId).toBeNull();
    expect(await balanceQty(rawId)).toBe(before);

    // 不合格不能填写合格数量；改为合格 0 后可处置
    const failBad = await newInspection('QI-F2', { quantity: '20', qualifiedQty: '5', result: 'FAIL', inspectedDate: '2026-12-07' });
    await expect(service.disposeInspection(tenantId, actorId, failBad.id, {}, {}, null))
      .rejects.toMatchObject({ status: 400 });
    await service.update('inspections', tenantId, actorId, failBad.id, { qualifiedQty: '0' }, {}, null);
    await expect(service.disposeInspection(tenantId, actorId, failBad.id, {}, {}, null)).resolves.toMatchObject({ rejectedQty: '20.000000' });

    // 合格/让步必须有合格数量
    const passZero = await newInspection('QI-PZ', { quantity: '10', qualifiedQty: '0', result: 'PASS' });
    await expect(service.disposeInspection(tenantId, actorId, passZero.id, {}, {}, null))
      .rejects.toMatchObject({ status: 400 });

    // 合格数量不得超过送检数量（创建与修改均校验）
    await expect(newInspection('QI-X1', { quantity: '10', qualifiedQty: '11', result: 'PASS' }))
      .rejects.toMatchObject({ status: 400 });
    await expect(service.update('inspections', tenantId, actorId, passZero.id, { qualifiedQty: '11' }, {}, null))
      .rejects.toMatchObject({ status: 400 });

    // 缺少物料 / 仓库；服务类物料
    const noRefs = await newInspection('QI-NR', { materialId: undefined, warehouseId: undefined, quantity: '10', qualifiedQty: '10', result: 'PASS' });
    expect(noRefs.materialId).toBeNull();
    await expect(service.disposeInspection(tenantId, actorId, noRefs.id, {}, {}, null))
      .rejects.toMatchObject({ status: 400 });
    await service.update('inspections', tenantId, actorId, noRefs.id, { materialId: rawId }, {}, null);
    await expect(service.disposeInspection(tenantId, actorId, noRefs.id, {}, {}, null))
      .rejects.toMatchObject({ status: 400 });
    await service.update('inspections', tenantId, actorId, noRefs.id, { warehouseId }, {}, null);
    await expect(service.disposeInspection(tenantId, actorId, noRefs.id, {}, {}, null)).resolves.toMatchObject({ stockInQty: '10.000000' });

    await expect(newInspection('QI-SV', { materialId: serviceId })).rejects.toMatchObject({ status: 400 });

    // 批次管理物料必须带批次号，入库后可按批次追溯来源质检单
    const batchInsp = await newInspection('QI-B1', {
      materialId: batchId, batchNo: '', quantity: '30', qualifiedQty: '25', result: 'CONCESSION', inspectedDate: '2026-12-08',
    });
    await expect(service.disposeInspection(tenantId, actorId, batchInsp.id, {}, {}, null))
      .rejects.toMatchObject({ status: 400 });
    await service.update('inspections', tenantId, actorId, batchInsp.id, { batchNo: 'QB-1' }, {}, null);
    const batchRes = await service.disposeInspection(tenantId, actorId, batchInsp.id, { dispositionDate: '2026-12-08' }, {}, null);
    expect(batchRes).toMatchObject({ stockInQty: '25.000000', rejectedQty: '5.000000', unitCost: '5.000000' });
    const trace = await inventory.traceBatch(tenantId, 'QB-1');
    const event = trace.events.find((e) => e.businessType === 'QUALITY_IN');
    expect(event).toMatchObject({ sourceType: 'QUALITY_INSPECTION', sourceNo: 'QI-B1', quantity: '25.000000' });
  });

  it('按账套与租户隔离，关闭期间同时拦截有成本与零成本质检入库', async () => {
    const inspA = await newInspection('QI-A1', { quantity: '10', qualifiedQty: '10', result: 'PASS', inspectedDate: '2026-12-08' }, bookA);
    await expect(service.disposeInspection(tenantId, actorId, inspA.id, {}, {}, bookB))
      .rejects.toMatchObject({ status: 404 });
    await expect(service.disposeInspection(tenantId, actorId, inspA.id, {}, {}, null))
      .rejects.toMatchObject({ status: 404 });
    const resA = await service.disposeInspection(tenantId, actorId, inspA.id, { dispositionDate: '2026-12-08' }, {}, bookA);
    expect(resA.inventoryAmount).toBe('125.000000');
    const trialA = await ledger.trialBalance(tenantId, '2026-12', bookA);
    expect(trialA.items.find((r) => r.accountCode === '1403')?.balance).toBe('125.000000');
    const trialB = await ledger.trialBalance(tenantId, '2026-12', bookB);
    expect(trialB.items.find((r) => r.accountCode === '1403')).toBeUndefined();
    const shared = await ledger.trialBalance(tenantId, '2026-12', null);
    expect(shared.items.find((r) => r.accountCode === '1403')?.balance).toBe('1375.000000');

    const otherInsp = await newInspection('QI-O1', {
      materialId: otherMaterialId, warehouseId: otherWarehouseId,
    }, null, otherTenantId);
    await expect(service.disposeInspection(tenantId, actorId, otherInsp.id, {}, {}, null))
      .rejects.toMatchObject({ status: 404 });
    await expect(service.disposeInspection(otherTenantId, actorId, otherInsp.id, {}, {}, null))
      .resolves.toMatchObject({ inventoryAmount: '270.000000' });

    await periods.changeStatus(tenantId, actorId, '2026-10', 'CLOSED', '月结关闭测试', {}, null);
    const closedPriced = await newInspection('QI-C1', { inspectedDate: '2026-10-15' });
    await expect(service.disposeInspection(tenantId, actorId, closedPriced.id, { dispositionDate: '2026-10-15' }, {}, null))
      .rejects.toMatchObject({ status: 400, response: { code: 'FINANCE_PERIOD_CLOSED' } });
    const closedZero = await newInspection('QI-C2', {
      materialId: zeroId, quantity: '5', qualifiedQty: '5', result: 'PASS', inspectedDate: '2026-10-15',
    });
    await expect(service.disposeInspection(tenantId, actorId, closedZero.id, { dispositionDate: '2026-10-15' }, {}, null))
      .rejects.toMatchObject({ status: 400, response: { code: 'FINANCE_PERIOD_CLOSED' } });
    const listed = await service.list('inspections', tenantId, { page: 1, size: 100, legalEntityId: null });
    const closedRow = listed.items.find((r) => r.inspectionNo === 'QI-C1') as Record<string, unknown>;
    expect(closedRow.postedAt).toBeNull();
    expect(closedRow.stockTxId).toBeNull();
  });
});

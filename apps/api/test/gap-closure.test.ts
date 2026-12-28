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
import { ConsolidationService } from '../src/modules/finance/consolidation.service';

const pg = new PGlite();
const db = drizzle(pg, { schema }) as unknown as Database;
const audit = new AuditService(db);
const inventory = new InventoryService(db, audit);
const service = new ExtendedService(db, audit, inventory);
const ledger = new LedgerService(db, audit);
const consolidation = new ConsolidationService(db, audit);
const actorId = randomUUID();
const reviewerId = randomUUID();

let tenantId = '';
let warehouseId = '';
let productId = '';
let rawId = '';
let coProductId = '';
let bookA = '';
let bookB = '';

async function entryShape(entryId: string) {
  const rows = await db
    .select({
      code: schema.ledgerAccount.accountCode,
      debit: schema.journalLine.debit,
      credit: schema.journalLine.credit,
    })
    .from(schema.journalLine)
    .innerJoin(schema.ledgerAccount, eq(schema.ledgerAccount.id, schema.journalLine.accountId))
    .where(and(eq(schema.journalLine.tenantId, tenantId), eq(schema.journalLine.entryId, entryId)));
  return rows
    .map((r) => `${r.code}:${Number(r.debit) > 0 ? `D${r.debit}` : `C${r.credit}`}`)
    .sort();
}

async function newOrder(no: string, quantity: string) {
  return service.create('production-orders', tenantId, actorId, {
    productionNo: no, productName: '成品G', bomCode: 'BOM-GAP', materialId: productId, warehouseId, quantity,
  }, {});
}

beforeAll(async () => {
  await migrate(db as never, { migrationsFolder: path.resolve(__dirname, '../migrations') });
  const [t] = await db.insert(schema.tenant).values({ tenantCode: 'GAPCLOSE', tenantName: '缺口补齐租户' }).returning();
  tenantId = t.id;
  const ins = async (values: Partial<typeof schema.material.$inferInsert> & { materialCode: string; materialName: string }) => {
    const [row] = await db.insert(schema.material).values({ tenantId, ...values }).returning();
    return row.id;
  };
  productId = await ins({ materialCode: 'GAP-FG', materialName: '成品G', materialType: 'FINISHED', trackingType: 'NONE' });
  rawId = await ins({ materialCode: 'GAP-RM', materialName: '原料G', materialType: 'RAW', trackingType: 'NONE', standardPrice: '10' });
  coProductId = await ins({ materialCode: 'GAP-CO', materialName: '联产品G', materialType: 'FINISHED', trackingType: 'NONE' });
  const wh = await inventory.createWarehouse(tenantId, actorId, { warehouseCode: 'WH-GAP', warehouseName: '缺口仓' }, {});
  warehouseId = wh.id;
  const bomRow = await service.create('boms', tenantId, actorId, {
    bomCode: 'BOM-GAP', productName: '成品G', version: 'V1', status: 'ACTIVE',
  }, {});
  await service.replaceBomLines(tenantId, actorId, bomRow.id, { lines: [{ materialId: rawId, quantity: '1' }] }, {});
  await inventory.createMovement(tenantId, actorId, {
    warehouseId, materialId: rawId, direction: 'IN', quantity: '1000', businessType: 'PURCHASE_IN', unitCost: '10',
  }, {});

  const [a] = await db.insert(schema.legalEntity).values({ tenantId, entityCode: 'GAP-A', entityName: '缺口甲法人', baseCurrency: 'CNY' }).returning();
  bookA = a.id;
  const [b] = await db.insert(schema.legalEntity).values({ tenantId, entityCode: 'GAP-B', entityName: '缺口乙法人', baseCurrency: 'CNY' }).returning();
  bookB = b.id;
  for (const book of [bookA, bookB]) {
    await ledger.listAccounts(tenantId, book);
    await ledger.createAccount(tenantId, actorId, { accountCode: '4001', accountName: '实收资本', accountType: 'EQUITY' }, {}, book);
  }
});
afterAll(() => pg.close());

describe('资产减值', () => {
  it('计提减值生成 6701/1604 凭证并减少折旧基数；超过账面价值被拒', async () => {
    const asset = await service.create('assets', tenantId, actorId, {
      assetCode: 'GAP-IMP-1', assetName: '减值设备', originalValue: '12000', usefulLifeMonths: 12,
      purchaseDate: '2026-01-15', status: 'IN_USE',
    }, {});
    const result = await service.impairAsset(tenantId, actorId, null, asset.id, {
      impairmentDate: '2026-03-01', amount: '2000', reason: '设备减值',
    }, {});
    expect(result.impairmentAmount).toBe('2000.000000');
    expect(result.voucherNo).toBeTruthy();
    expect(await entryShape(result.entryId)).toEqual(['1604:C2000.000000', '6701:D2000.000000']);

    const dep = await service.assetDepreciation(tenantId, '2026-03');
    const item = dep.items.find((row) => row.id === asset.id)!;
    expect(item.impairmentAmount).toBe('2000.000000');
    expect(item.depreciableBase).toBe('10000.000000');
    expect(item.netValue).toBe((Number(item.originalValue) - Number(item.accumulatedDepreciation) - 2000).toFixed(6));

    await expect(service.impairAsset(tenantId, actorId, null, asset.id, {
      impairmentDate: '2026-03-02', amount: '999999', reason: '超额',
    }, {})).rejects.toMatchObject({ status: 400 });
    await expect(service.impairAsset(tenantId, actorId, null, asset.id, {
      impairmentDate: '2025-12-01', amount: '1', reason: '早于购入',
    }, {})).rejects.toMatchObject({ status: 400 });
  });
});

describe('生产联产品、返工与成本差异', () => {
  it('联产品/副产品产出物维护、返工成本与差异分析', async () => {
    const order = await newOrder('MO-GAP-1', '10');
    await service.issueProductionOrder(tenantId, actorId, order.id, { quantity: '10', businessDate: '2026-01-05' }, {});
    const outputs = await service.replaceProductionOutputs(tenantId, actorId, order.id, {
      outputs: [
        { outputType: 'CO_PRODUCT', productName: '联产品G', materialId: coProductId, quantity: '2', allocatedCost: '200' },
        { outputType: 'BY_PRODUCT', productName: '副产品G', quantity: '1', allocatedCost: '50' },
      ],
    }, {});
    expect(outputs.outputs).toHaveLength(2);
    const listed = await service.listProductionOutputs(tenantId, order.id);
    expect(listed.items).toHaveLength(2);

    const rework = await service.recordProductionRework(tenantId, actorId, order.id, {
      quantity: '1', reason: '返工', cost: '30', businessDate: '2026-01-06',
    }, {});
    expect(rework.reworkCost).toBe('30.000000');
    expect(await entryShape(rework.entryId!)).toEqual(['2241:C30.000000', '5001:D30.000000']);

    const variance = await service.productionCostVariance(tenantId, order.id);
    expect(variance.standardMaterialCost).toBe('100.000000');
    expect(variance.actualMaterialCost).toBe('100.000000');
    expect(variance.reworkCost).toBe('30.000000');
    expect(variance.totalActualCost).toBe('130.000000');
    expect(variance.materialVariance).toBe('0.000000');
    expect(variance.unfavorable).toBe(false);

    // 分摊成本超过完工成本时完工被拒
    await service.replaceProductionOutputs(tenantId, actorId, order.id, {
      outputs: [{ outputType: 'CO_PRODUCT', productName: '联产品G', quantity: '2', allocatedCost: '9999' }],
    }, {});
    await expect(service.completeProductionOrder(tenantId, actorId, order.id, { quantity: '10', final: true, businessDate: '2026-01-31' }, {}))
      .rejects.toMatchObject({ status: 400 });

    await service.replaceProductionOutputs(tenantId, actorId, order.id, {
      outputs: [{ outputType: 'CO_PRODUCT', productName: '联产品G', materialId: coProductId, quantity: '2', allocatedCost: '100' }],
    }, {});
    const completed = await service.completeProductionOrder(tenantId, actorId, order.id, { quantity: '10', final: true, businessDate: '2026-01-31' }, {});
    expect(completed.completedCost).toBe('130.000000');
    expect(completed.outputCost).toBe('100.000000');
    expect(completed.mainCompletedCost).toBe('30.000000');
  });
});

describe('制造费用归集与分摊', () => {
  it('归集 5101/2241，分摊 5001/5101 并回写工单 overheadCost', async () => {
    const order = await newOrder('MO-GAP-2', '10');
    await service.issueProductionOrder(tenantId, actorId, order.id, { quantity: '10', businessDate: '2026-02-01' }, {});
    const created = await service.createManufacturingOverhead(tenantId, actorId, null, {
      period: '2026-02', description: '车间水电', amount: '500',
    }, {});
    expect(created.overhead.status).toBe('COLLECTED');
    expect(await entryShape(created.entryId)).toEqual(['2241:C500.000000', '5101:D500.000000']);

    const first = await service.allocateManufacturingOverhead(tenantId, actorId, created.overhead.id, {
      allocations: [{ productionOrderId: order.id, amount: '300' }],
    }, {});
    expect(first.allocatedAmount).toBe('300.000000');
    expect(first.overhead.status).toBe('COLLECTED');
    expect(await entryShape(first.entryId)).toEqual(['5001:D300.000000', '5101:C300.000000']);

    await expect(service.allocateManufacturingOverhead(tenantId, actorId, created.overhead.id, {
      allocations: [{ productionOrderId: order.id, amount: '300' }],
    }, {})).rejects.toMatchObject({ status: 400 });

    const second = await service.allocateManufacturingOverhead(tenantId, actorId, created.overhead.id, {
      allocations: [{ productionOrderId: order.id, amount: '200' }],
    }, {});
    expect(second.allocatedAmount).toBe('500.000000');
    expect(second.overhead.status).toBe('ALLOCATED');
    const [row] = await db.select().from(schema.productionOrder).where(eq(schema.productionOrder.id, order.id));
    expect(row.overheadCost).toBe('500.000000');

    const list = await service.listManufacturingOverheads(tenantId, '2026-02');
    expect(list.items.some((x) => x.id === created.overhead.id)).toBe(true);
  });
});

describe('制造费用按工时分摊', () => {
  async function inProgressOrder(no: string) {
    const order = await newOrder(no, '10');
    await service.issueProductionOrder(tenantId, actorId, order.id, { quantity: '10', businessDate: '2026-05-01' }, {});
    return order;
  }

  it('按报工工时比例分摊剩余金额，尾差计入最后一张工单并生成 5001/5101 凭证', async () => {
    const orderA = await inProgressOrder('MO-HOUR-A');
    const orderB = await inProgressOrder('MO-HOUR-B');
    const orderC = await inProgressOrder('MO-HOUR-C');
    await db.insert(schema.productionReport).values([
      { tenantId, productionOrderId: orderA.id, reportDate: '2026-05-10', quantity: '1', workHours: '6' },
      { tenantId, productionOrderId: orderB.id, reportDate: '2026-05-11', quantity: '1', workHours: '3' },
      { tenantId, productionOrderId: orderC.id, reportDate: '2026-05-12', quantity: '1', workHours: '1' },
      // 期间外与未开工工单的报工不计入
      { tenantId, productionOrderId: orderA.id, reportDate: '2026-04-30', quantity: '1', workHours: '100' },
      { tenantId, productionOrderId: orderC.id, reportDate: '2026-01-15', quantity: '1', workHours: '100' },
    ]);
    const planned = await newOrder('MO-HOUR-PLAN', '1');
    await db.insert(schema.productionReport).values({ tenantId, productionOrderId: planned.id, reportDate: '2026-05-15', quantity: '1', workHours: '50' });

    const pool = await service.createManufacturingOverhead(tenantId, actorId, null, {
      period: '2026-05', description: '按工时分摊池', amount: '1000',
    }, {});
    await service.allocateManufacturingOverhead(tenantId, actorId, pool.overhead.id, {
      allocations: [{ productionOrderId: orderA.id, amount: '200' }],
    }, {});

    const preview = await service.allocateManufacturingOverheadByHours(tenantId, actorId, pool.overhead.id, { dryRun: true }, {});
    expect(preview.dryRun).toBe(true);
    expect(preview.entryId).toBeNull();
    expect(preview.totalHours).toBe('10.000000');
    expect(preview.remaining).toBe('800.000000');
    expect(preview.allocations.map((x) => [x.productionNo, x.workHours, x.amount])).toEqual([
      ['MO-HOUR-A', '6.000000', '480.000000'],
      ['MO-HOUR-B', '3.000000', '240.000000'],
      ['MO-HOUR-C', '1.000000', '80.000000'],
    ]);
    const [before] = await db.select().from(schema.manufacturingOverhead).where(eq(schema.manufacturingOverhead.id, pool.overhead.id));
    expect(before.allocatedAmount).toBe('200.000000');
    const [orderBefore] = await db.select().from(schema.productionOrder).where(eq(schema.productionOrder.id, orderA.id));
    expect(orderBefore.overheadCost).toBe('200.000000');

    const result = await service.allocateManufacturingOverheadByHours(tenantId, actorId, pool.overhead.id, {}, {});
    expect(result.dryRun).toBe(false);
    expect(result.totalHours).toBe('10.000000');
    expect(result.allocatedAmount).toBe('1000.000000');
    expect(result.remaining).toBe('0.000000');
    expect(result.overhead.status).toBe('ALLOCATED');
    expect(await entryShape(result.entryId!)).toEqual(['5001:D800.000000', '5101:C800.000000']);
    const stored = (result.overhead.allocations ?? []) as { productionOrderId: string; amount: string }[];
    expect(stored).toHaveLength(4);
    expect(stored[0]).toEqual({ productionOrderId: orderA.id, amount: '200.000000' });
    const costs = await db.select({ id: schema.productionOrder.id, overheadCost: schema.productionOrder.overheadCost })
      .from(schema.productionOrder).where(eq(schema.productionOrder.tenantId, tenantId));
    const byId = new Map(costs.map((row) => [row.id, row.overheadCost]));
    expect(byId.get(orderA.id)).toBe('680.000000');
    expect(byId.get(orderB.id)).toBe('240.000000');
    expect(byId.get(orderC.id)).toBe('80.000000');
    expect(byId.get(planned.id)).toBe('0.000000');

    await expect(service.allocateManufacturingOverheadByHours(tenantId, actorId, pool.overhead.id, {}, {}))
      .rejects.toMatchObject({ status: 409 });
  });

  it('按工时等比例分摊出现尾差时由最后一张工单兜底，合计与凭证金额一致', async () => {
    const orders = [await inProgressOrder('MO-HOUR-E1'), await inProgressOrder('MO-HOUR-E2'), await inProgressOrder('MO-HOUR-E3')];
    await db.insert(schema.productionReport).values(orders.map((order) => ({
      tenantId, productionOrderId: order.id, reportDate: '2026-06-10', quantity: '1', workHours: '1',
    })));
    const pool = await service.createManufacturingOverhead(tenantId, actorId, null, {
      period: '2026-06', description: '尾差池', amount: '100',
    }, {});
    const result = await service.allocateManufacturingOverheadByHours(tenantId, actorId, pool.overhead.id, {}, {});
    expect(result.totalHours).toBe('3.000000');
    expect(result.allocations.map((x) => x.amount)).toEqual(['33.333333', '33.333333', '33.333334']);
    const sum = result.allocations.reduce((acc, row) => acc + Number(row.amount), 0);
    expect(sum).toBe(100);
    expect(await entryShape(result.entryId!)).toEqual(['5001:D100.000000', '5101:C100.000000']);
    expect(result.overhead.status).toBe('ALLOCATED');
  });

  it('无在产工单有效工时时拒绝分摊；按账套过滤工时', async () => {
    const noHours = await service.createManufacturingOverhead(tenantId, actorId, null, {
      period: '2026-07', description: '无工时池', amount: '50',
    }, {});
    await expect(service.allocateManufacturingOverheadByHours(tenantId, actorId, noHours.overhead.id, {}, {}))
      .rejects.toMatchObject({ status: 400 });
    const planned = await newOrder('MO-HOUR-P', '1');
    await db.insert(schema.productionReport).values({ tenantId, productionOrderId: planned.id, reportDate: '2026-07-05', quantity: '1', workHours: '8' });
    await expect(service.allocateManufacturingOverheadByHours(tenantId, actorId, noHours.overhead.id, {}, {}))
      .rejects.toMatchObject({ status: 400 });
    const [row] = await db.select().from(schema.manufacturingOverhead).where(eq(schema.manufacturingOverhead.id, noHours.overhead.id));
    expect(row.allocatedAmount).toBe('0.000000');

    // 账套 A 的池只分摊给账套 A 的在产工单，共享账套报工不参与
    const [bookOrder] = await db.insert(schema.productionOrder).values({
      tenantId, legalEntityId: bookA, productionNo: 'MO-HOUR-BOOK', productName: '账套A成品', quantity: '5', status: 'IN_PROGRESS',
    }).returning();
    await db.insert(schema.productionReport).values([
      { tenantId, legalEntityId: bookA, productionOrderId: bookOrder.id, reportDate: '2026-08-05', quantity: '1', workHours: '2' },
      { tenantId, productionOrderId: planned.id, reportDate: '2026-08-06', quantity: '1', workHours: '10' },
    ]);
    const bookPool = await service.createManufacturingOverhead(tenantId, actorId, bookA, {
      period: '2026-08', description: '账套A工时池', amount: '120',
    }, {});
    const bookResult = await service.allocateManufacturingOverheadByHours(tenantId, actorId, bookPool.overhead.id, {}, {}, bookA);
    expect(bookResult.totalHours).toBe('2.000000');
    expect(bookResult.allocations).toHaveLength(1);
    expect(bookResult.allocations[0]).toMatchObject({ productionOrderId: bookOrder.id, workHours: '2.000000', amount: '120.000000' });
    expect(await entryShape(bookResult.entryId!)).toEqual(['5001:D120.000000', '5101:C120.000000']);
  });
});

describe('合同变更、预算占用与项目结算', () => {
  it('合同变更回写合同金额并保留变更记录', async () => {
    const contract = await service.create('contracts', tenantId, actorId, {
      contractCode: 'GAP-CT-1', title: '缺口合同', amount: '1000', status: 'ACTIVE',
    }, {});
    const res = await service.addContractChange(tenantId, actorId, null, contract.id, {
      changeNo: 'CH-1', changeAmount: '200', description: '追加范围',
    }, {});
    expect((res.contract as Record<string, unknown>).amount).toBe('1200.000000');
    const list = await service.listContractChanges(tenantId, contract.id);
    expect(list.items).toHaveLength(1);
    await expect(service.addContractChange(tenantId, actorId, null, contract.id, {
      changeNo: 'CH-2', changeAmount: '-5000', description: '负超',
    }, {})).rejects.toMatchObject({ status: 400 });
  });

  it('预算占用不超过总额，释放后回退已用金额', async () => {
    const budget = await service.create('budgets', tenantId, actorId, {
      budgetCode: 'GAP-BG-1', budgetName: '缺口预算', fiscalYear: 2026, totalAmount: '1000', usedAmount: '0', status: 'ACTIVE',
    }, {});
    const occ = await service.occupyBudget(tenantId, actorId, null, budget.id, { amount: '600', description: '采购占用' }, {});
    expect((occ.budget as Record<string, unknown>).usedAmount).toBe('600.000000');
    await expect(service.occupyBudget(tenantId, actorId, null, budget.id, { amount: '500' }, {}))
      .rejects.toMatchObject({ status: 400 });
    const list = await service.listBudgetOccupations(tenantId, budget.id);
    expect(list.items).toHaveLength(1);
    const released = await service.releaseBudgetOccupation(tenantId, actorId, String(occ.occupation.id), {});
    expect((released.budget as Record<string, unknown>).usedAmount).toBe('0.000000');
    await expect(service.releaseBudgetOccupation(tenantId, actorId, String(occ.occupation.id), {}))
      .rejects.toMatchObject({ status: 409 });
  });

  it('项目结算按类别汇总成本并对比预算', async () => {
    const project = await service.create('projects', tenantId, actorId, {
      projectCode: 'GAP-PR-1', projectName: '缺口项目', budgetAmount: '1000', status: 'IN_PROGRESS',
    }, {});
    await service.create('project-costs', tenantId, actorId, { projectId: project.id, category: 'LABOR', amount: '300', costDate: '2026-01-10' }, {});
    await service.create('project-costs', tenantId, actorId, { projectId: project.id, category: 'MATERIAL', amount: '200', costDate: '2026-01-11' }, {});
    await service.create('project-tasks', tenantId, actorId, { projectId: project.id, taskName: '任务一', status: 'DONE', progress: 100 }, {});
    const result = await service.projectSettlement(tenantId, project.id);
    expect(result.totalCost).toBe('500.000000');
    expect(result.remaining).toBe('500.000000');
    expect(result.overBudget).toBe(false);
    expect(result.taskCount).toBe(1);
    expect(result.completedTaskCount).toBe(1);
    expect(result.categories).toContainEqual({ category: 'LABOR', amount: '300.000000' });
  });
});

describe('新增扩展实体 CRUD', () => {
  it('考勤、薪酬、招聘、会员、POS、SaaS 等实体可创建与查询', async () => {
    const entities = [
      'attendance-records', 'payroll-records', 'performance-reviews', 'recruitment-requests',
      'recruitment-candidates', 'retail-members', 'pos-orders', 'retail-daily-closings',
      'project-tasks', 'project-costs', 'saas-plans', 'saas-bills', 'industry-plugins',
    ];
    for (const entity of entities) {
      const result = await service.list(entity, tenantId, { page: 1, size: 1 });
      expect(result.total).toBeGreaterThanOrEqual(0);
    }
    const attendance = await service.create('attendance-records', tenantId, actorId, {
      employeeNo: 'GAP-E1', employeeName: '张三', workDate: '2026-01-05', status: 'PRESENT', workHours: '8',
    }, {});
    expect(attendance.employeeNo).toBe('GAP-E1');
    const plan = await service.create('saas-plans', tenantId, actorId, {
      planCode: 'GAP-PLAN-1', planName: '标准版', monthlyPrice: '99', userLimit: 10,
    }, {});
    expect(plan.planCode).toBe('GAP-PLAN-1');
  });
});

describe('合并现金流量表', () => {
  it('汇总各启用法人的经营、投资、筹资活动并核对期末现金', async () => {
    const accountsA = await ledger.listAccounts(tenantId, bookA);
    const accountsB = await ledger.listAccounts(tenantId, bookB);
    const aid = (code: string, list: { id: string; accountCode: string }[]) => list.find((a) => a.accountCode === code)!.id;
    const post = async (book: string, date: string, lines: { accountId: string; debit?: string; credit?: string }[], description: string) => {
      const draft = await ledger.createManualEntry(tenantId, actorId, book, { voucherDate: date, description, lines }, {});
      await ledger.postEntry(tenantId, reviewerId, draft.id, {}, book);
    };
    await post(bookA, '2026-02-01', [{ accountId: aid('1002', accountsA), debit: '1000' }, { accountId: aid('4001', accountsA), credit: '1000' }], '甲实收资本');
    await post(bookA, '2026-02-02', [{ accountId: aid('1002', accountsA), debit: '500' }, { accountId: aid('6001', accountsA), credit: '500' }], '甲销售收款');
    await post(bookB, '2026-02-03', [{ accountId: aid('1601', accountsB), debit: '300' }, { accountId: aid('1002', accountsB), credit: '300' }], '乙购置设备');

    const cf = await consolidation.cashFlow(tenantId, '2026-02');
    expect(cf.totalOperating).toBe('500.000000');
    expect(cf.totalInvesting).toBe('-300.000000');
    expect(cf.totalFinancing).toBe('1000.000000');
    expect(cf.netCashFlow).toBe('1200.000000');
    expect(cf.endingCash).toBe('1200.000000');
    expect(cf.reconciled).toBe(true);
    expect(cf.entities.find((e) => e.entityCode === 'GAP-A')!.netCashFlow).toBe('1500.000000');
    expect(cf.entities.find((e) => e.entityCode === 'GAP-B')!.netCashFlow).toBe('-300.000000');
  });
});

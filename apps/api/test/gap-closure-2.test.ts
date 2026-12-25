import 'reflect-metadata';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as schema from '../src/db/schema';
import type { Database } from '../src/db/client';
import { AuditService } from '../src/modules/platform/audit.service';
import { GapClosure2Service } from '../src/modules/gap-closure-2/gap-closure-2.service';
import { LedgerService } from '../src/modules/finance/ledger.service';
import { FinanceService } from '../src/modules/finance/finance.service';
import { withTenant } from '../src/db/tenant-tx';
import { postAutoJournal } from '../src/modules/finance/ledger-posting';

const pg = new PGlite();
const db = drizzle(pg, { schema }) as unknown as Database;
const audit = new AuditService(db);
const service = new GapClosure2Service(db, audit);
const ledger = new LedgerService(db, audit);
const finance = new FinanceService(db, audit);

const actorId = randomUUID();
const reviewerId = randomUUID();

let tenantId = '';
let materialId = '';
let customerId = '';
let warehouseId = '';
let cashAccountId = '';
let revenueAccountId = '';

beforeAll(async () => {
  await migrate(db as never, { migrationsFolder: path.resolve(__dirname, '../migrations') });
  const [t] = await db.insert(schema.tenant).values({ tenantCode: 'GAP2', tenantName: '缺口二租户' }).returning();
  tenantId = t.id;
  const [m] = await db.insert(schema.material).values({
    tenantId, materialCode: 'G2-M1', materialName: '缺口二物料', materialType: 'RAW', standardPrice: '10',
    leadTimeDays: 5, safetyStock: '2', minOrderQty: '10',
  }).returning();
  materialId = m.id;
  const [c] = await db.insert(schema.customer).values({ tenantId, customerCode: 'G2-C1', customerName: '缺口二客户' }).returning();
  customerId = c.id;
  const [w] = await db.insert(schema.warehouse).values({ tenantId, warehouseCode: 'G2-WH', warehouseName: '缺口二仓' }).returning();
  warehouseId = w.id;
  const accounts = await ledger.listAccounts(tenantId, null);
  cashAccountId = accounts.find((a) => a.accountCode === '1002')!.id;
  revenueAccountId = accounts.find((a) => a.accountCode === '6001')!.id;
});
afterAll(() => pg.close());

describe('P0-1 多币种核算与辅助核算', () => {
  it('外币凭证按汇率折算本位币，原币金额保留', async () => {
    await db.insert(schema.exchangeRate).values({ tenantId, currency: 'USD', rate: '7.2', effectiveDate: '2026-01-01' });
    const entry = await ledger.createManualEntry(tenantId, actorId, null, {
      voucherDate: '2026-01-10', description: '外币收入', currency: 'USD',
      lines: [
        { accountId: cashAccountId, debit: '100' },
        { accountId: revenueAccountId, credit: '100' },
      ],
    }, {});
    expect(entry.currency).toBe('USD');
    expect(entry.exchangeRate).toBe('7.20000000');
    expect(entry.totalDebit).toBe('720.000000');
    expect(entry.lines[0].debit).toBe('720.000000');
    expect(entry.lines[0].originalDebit).toBe('100.000000');
    await ledger.postEntry(tenantId, reviewerId, entry.id, {});
    const summary = await service.currencySummary(tenantId, '2026-01', null);
    expect(summary.items.find((i) => i.currency === 'USD')?.baseDebit).toBe('720.000000');

    await expect(ledger.createManualEntry(tenantId, actorId, null, {
      voucherDate: '2026-01-10', description: '无汇率', currency: 'EUR',
      lines: [{ accountId: cashAccountId, debit: '1' }, { accountId: revenueAccountId, credit: '1' }],
    }, {})).rejects.toMatchObject({ status: 400 });
  });

  it('辅助核算维度写入凭证行并按维度汇总', async () => {
    const dept = randomUUID();
    const entry = await ledger.createManualEntry(tenantId, actorId, null, {
      voucherDate: '2026-01-11', description: '部门费用',
      lines: [
        { accountId: cashAccountId, debit: '50', departmentId: dept },
        { accountId: revenueAccountId, credit: '50', departmentId: dept },
      ],
    }, {});
    expect(entry.lines[0].departmentId).toBe(dept);
    await ledger.postEntry(tenantId, reviewerId, entry.id, {});
    const result = await service.auxiliaryBalance(tenantId, 'department', '2026-01', null);
    expect(result.items.find((i) => i.dimensionId === dept)?.debit).toBe('50.000000');
  });
});

describe('P0-5 自动凭证审核模式', () => {
  it('REVIEW 模式自动凭证进入 DRAFT 待审核', async () => {
    expect((await service.getFinanceSettings(tenantId)).voucherReviewMode).toBe('IMMEDIATE');
    await service.updateFinanceSettings(tenantId, actorId, 'REVIEW', {});
    const entryId = await withTenant(db, tenantId, (tx) => postAutoJournal(tx, tenantId, null, {
      voucherDate: '2026-02-01', description: '自动凭证审核测试', sourceType: 'TEST',
      lines: [{ accountCode: '1002', debit: '10' }, { accountCode: '6001', credit: '10' }],
    }));
    const [row] = await db.select().from(schema.journalEntry).where(eq(schema.journalEntry.id, entryId));
    expect(row.status).toBe('DRAFT');
    await service.updateFinanceSettings(tenantId, actorId, 'IMMEDIATE', {});
  });
});

describe('P0-2 应收应付核销 / 预收预付', () => {
  let salesOrderId = '';

  beforeAll(async () => {
    const [o] = await db.insert(schema.salesOrder).values({
      tenantId, documentNo: 'G2-SO-1', customerId, businessDate: '2026-01-05', currency: 'CNY',
      status: 'APPROVED', totalAmount: '1000', taxAmount: '0',
    }).returning();
    salesOrderId = o.id;
  });

  it('部分核销后应收余额与状态更新，超额被拒，可撤销', async () => {
    const settlement = await service.createSettlement(tenantId, actorId, null, {
      direction: 'RECEIVABLE', settlementDate: '2026-01-20',
      lines: [{ sourceType: 'SALES_ORDER', sourceId: salesOrderId, amount: '400' }],
    }, {});
    expect(settlement.totalAmount).toBe('400.000000');
    const page = await finance.listReceivables(tenantId, null, { page: 1, size: 20 } as never);
    const row = page.items.find((i: any) => i.id === salesOrderId)!;
    expect(row.settledAmount).toBe('400.000000');
    expect(row.outstandingAmount).toBe('600.000000');
    expect(row.paymentStatus).toBe('PARTIAL');

    await expect(service.createSettlement(tenantId, actorId, null, {
      direction: 'RECEIVABLE', settlementDate: '2026-01-21',
      lines: [{ sourceType: 'SALES_ORDER', sourceId: salesOrderId, amount: '700' }],
    }, {})).rejects.toMatchObject({ status: 400 });

    const reversed = await service.reverseSettlement(tenantId, actorId, settlement.id, {});
    expect(reversed.status).toBe('REVERSED');
  });

  it('预收预付可登记并按余额核销', async () => {
    const advance = await service.createAdvance(tenantId, actorId, null, {
      direction: 'RECEIVE', counterpartyName: '客户A', amount: '500', advanceDate: '2026-01-03',
    }, {});
    expect(advance.remainingAmount).toBe('500.000000');
    const applied = await service.applyAdvance(tenantId, actorId, advance.id, '200', '2026-01-04', {});
    expect(applied.totalAmount).toBe('200.000000');
    const [adv] = await db.select().from(schema.financeAdvance).where(eq(schema.financeAdvance.id, advance.id));
    expect(adv.remainingAmount).toBe('300.000000');
  });
});

describe('P0-3 税务', () => {
  it('税码、含税未税换算与纳税申报生成', async () => {
    const code = await service.createTaxCode(tenantId, actorId, null, { code: 'VAT13', name: '增值税13%', rate: '0.13', effectiveFrom: '2026-01-01' }, {});
    expect(code.code).toBe('VAT13');
    const calc = service.calcTax('1130', '0.13', true);
    expect(calc.netAmount).toBe('1000.000000');
    expect(calc.taxAmount).toBe('130.000000');

    await db.insert(schema.invoice).values([
      { tenantId, invoiceNo: 'G2-INV-1', invoiceType: 'SALES', sourceOrderId: randomUUID(), sourceOrderNo: 'SO1', amount: '1000', taxAmount: '130', totalAmount: '1130', invoiceDate: '2026-01-15', status: 'ISSUED' },
      { tenantId, invoiceNo: 'G2-INV-2', invoiceType: 'PURCHASE', sourceOrderId: randomUUID(), sourceOrderNo: 'PO1', amount: '500', taxAmount: '50', totalAmount: '550', invoiceDate: '2026-01-16', status: 'ISSUED' },
    ]);
    const filing = await service.generateTaxFiling(tenantId, actorId, null, '2026-01', {});
    expect(filing.outputTax).toBe('130.000000');
    expect(filing.inputTax).toBe('50.000000');
    expect(filing.payableTax).toBe('80.000000');
    const filed = await service.fileTaxFiling(tenantId, actorId, filing.id, {});
    expect(filed.status).toBe('FILED');
  });
});

describe('P0-4 资金计划与付款批次', () => {
  it('资金计划与现金流预测', async () => {
    await service.createFundPlan(tenantId, actorId, null, { period: '2026-03', category: 'INFLOW', description: '销售回款', plannedAmount: '5000' }, {});
    await service.createFundPlan(tenantId, actorId, null, { period: '2026-03', category: 'OUTFLOW', description: '采购付款', plannedAmount: '2000' }, {});
    const forecast = await service.cashForecast(tenantId, null, '2026-03', 1);
    expect(forecast.items[0].plannedInflow).toBe('5000.000000');
    expect(forecast.items[0].plannedOutflow).toBe('2000.000000');
    expect(forecast.items[0].netFlow).toBe('3000.000000');
  });

  it('付款批次创建、提交、回执', async () => {
    const payments = await db.insert(schema.financePayment).values([
      { tenantId, paymentNo: 'G2-PAY-1', direction: 'PAYMENT', sourceType: 'PURCHASE_ORDER', sourceId: randomUUID(), sourceNo: 'PO-1', amount: '300', paymentDate: '2026-01-05', status: 'APPROVED' },
      { tenantId, paymentNo: 'G2-PAY-2', direction: 'PAYMENT', sourceType: 'PURCHASE_ORDER', sourceId: randomUUID(), sourceNo: 'PO-2', amount: '200', paymentDate: '2026-01-05', status: 'APPROVED' },
    ]).returning();
    const batch = await service.createPaymentBatch(tenantId, actorId, null, { batchDate: '2026-01-10', paymentIds: payments.map((p) => p.id) }, {});
    expect(batch.totalAmount).toBe('500.000000');
    expect(batch.paymentCount).toBe(2);
    expect((await service.submitPaymentBatch(tenantId, actorId, batch.id, {})).status).toBe('SUBMITTED');
    expect((await service.confirmPaymentBatch(tenantId, actorId, batch.id, { receiptNo: 'R-1' }, {})).status).toBe('PAID');
    const [p] = await db.select().from(schema.financePayment).where(eq(schema.financePayment.id, payments[0].id));
    expect(p.receiptNo).toBe('R-1');
  });
});

describe('P1-1 采购询价比价与供应商评价', () => {
  it('询价、报价、选中与供应商评分', async () => {
    const inquiry = await service.createInquiry(tenantId, actorId, null, { title: '询价测试', lines: [{ materialId, quantity: '100' }] }, {});
    const quote = await service.addQuote(tenantId, actorId, inquiry.id, { supplierId: randomUUID(), unitPrice: '9.5', leadTimeDays: 7 }, {});
    const selected = await service.selectQuote(tenantId, actorId, quote.id, {});
    expect(selected.selected).toBe(true);
    const evaluation = await service.createSupplierEvaluation(tenantId, actorId, null, {
      supplierId: randomUUID(), period: '2026-01', qualityScore: '90', deliveryScore: '80', serviceScore: '70',
    }, {});
    expect(evaluation.totalScore).toBe('82.00');
    expect(evaluation.grade).toBe('B');
  });
});

describe('P1-2 制造工艺路线与工序报工', () => {
  it('工作中心、产能日历、工艺路线与报工', async () => {
    const wc = await service.createWorkCenter(tenantId, actorId, null, { workCenterCode: 'G2-WC', workCenterName: '装配中心' }, {});
    const cal = await service.upsertWorkCenterCalendar(tenantId, wc.id, { calendarDate: '2026-01-20', capacityHours: '10' });
    expect(cal.capacityHours).toBe('10.000000');
    const routing = await service.createRouting(tenantId, actorId, null, { routingCode: 'G2-RT', routingName: '装配路线', materialId }, {});
    await service.addRoutingOperation(tenantId, routing.id, { sequence: 10, operationName: '装配', workCenterId: wc.id, runMinutesPerUnit: '2' });
    const detail = await service.getRouting(tenantId, routing.id);
    expect(detail.operations.length).toBe(1);

    const [po] = await db.insert(schema.productionOrder).values({ tenantId, productionNo: 'G2-MO-1', productName: '缺口二物料' }).returning();
    const report = await service.createProductionReport(tenantId, actorId, null, {
      productionOrderId: po.id, reportDate: '2026-01-20', quantity: '10', qualifiedQty: '9', workHours: '4',
    }, {});
    expect(report.qualifiedQty).toBe('9.000000');
  });
});

describe('P1-3 库位、序列号、价格与毛利审批', () => {
  it('库位与序列号台账', async () => {
    const location = await service.createWarehouseLocation(tenantId, actorId, null, { warehouseId, locationCode: 'A-01', locationName: 'A区1号' }, {});
    expect(location.locationCode).toBe('A-01');
    const serial = await service.createInventorySerial(tenantId, actorId, null, { warehouseId, materialId, serialNo: 'G2-SN-001', inboundDate: '2026-01-01' }, {});
    expect(serial.status).toBe('IN_STOCK');
    const updated = await service.updateInventorySerial(tenantId, actorId, serial.id, { status: 'OUT', outboundDate: '2026-01-10' }, {});
    expect(updated.status).toBe('OUT');
  });

  it('价格表取价、折扣政策与最低毛利审批', async () => {
    const list = await service.createPriceList(tenantId, actorId, null, { name: 'G2价表' }, {});
    await service.addPriceListItem(tenantId, list.id, { materialId, unitPrice: '8.5', minQty: '1' });
    const price = await service.lookupPrice(tenantId, materialId, customerId, '5');
    expect(price.unitPrice).toBe('8.500000');

    await service.createDiscountPolicy(tenantId, actorId, null, { name: 'G2折扣', discountRate: '0.05', minMarginRate: '0.2' }, {});
    const [order] = await db.insert(schema.salesOrder).values({ tenantId, documentNo: 'G2-SO-M', customerId, businessDate: '2026-01-06', totalAmount: '100' }).returning();
    await db.insert(schema.salesOrderLine).values({ tenantId, orderId: order.id, lineNo: 1, materialId, quantity: '10', unitPrice: '10', amount: '100' });
    const margin = await service.evaluateOrderMargin(tenantId, order.id);
    expect(margin.requiresMarginApproval).toBe(true);
    const approved = await service.approveOrderMargin(tenantId, actorId, order.id, {});
    expect(approved.requiresMarginApproval).toBe(false);
  });
});

describe('P1-4 资产 / HR / 项目 / 零售 / 门户 ASN', () => {
  it('资产调拨、盘点、维修记录', async () => {
    const assetId = randomUUID();
    await service.createAssetTransfer(tenantId, actorId, { assetId, transferDate: '2026-01-05', toDepartment: '生产部' }, {});
    await service.createAssetCount(tenantId, actorId, { assetId, countDate: '2026-01-06', result: 'FOUND' }, {});
    await service.createAssetRepair(tenantId, actorId, { assetId, repairDate: '2026-01-07', cost: '120' }, {});
    expect((await service.listAssetTransfers(tenantId, assetId)).length).toBe(1);
    expect((await service.listAssetRepairs(tenantId, assetId)).length).toBe(1);
  });

  it('排班、请假、项目里程碑/工时、零售促销与电商对账', async () => {
    await service.createShiftSchedule(tenantId, actorId, { employeeNo: 'E001', workDate: '2026-01-08', shiftCode: 'DAY' }, {});
    await service.createLeaveRequest(tenantId, actorId, { employeeNo: 'E001', startDate: '2026-01-09', endDate: '2026-01-10', days: '2' }, {});
    await service.createProjectMilestone(tenantId, actorId, { projectId: randomUUID(), milestoneName: '上线' }, {});
    await service.createProjectTimesheet(tenantId, actorId, { projectId: randomUUID(), employeeName: '张三', workDate: '2026-01-09', hours: '8' }, {});
    await service.createRetailPromotion(tenantId, actorId, { name: '开业促销', discountRate: '0.1' }, {});
    const recon = await service.createEcommerceReconciliation(tenantId, actorId, { period: '2026-01', channel: 'TMALL', salesAmount: '1000', platformFee: '50', settlementAmount: '900' }, {});
    expect(recon.difference).toBe('50.000000');
  });
});

describe('P2-1 API Token / SSO / 数据范围', () => {
  it('API Token 创建可解析、撤销后失效', async () => {
    const created = await service.createApiToken(tenantId, actorId, { userId: actorId, name: '测试Token' }, {});
    expect(created.token.startsWith('nxpat_')).toBe(true);
    const resolved = await service.resolveApiToken(created.token);
    expect(resolved?.id).toBe(created.id);
    await service.revokeApiToken(tenantId, actorId, created.id, {});
    expect(await service.resolveApiToken(created.token)).toBeNull();
  });

  it('SSO 配置与角色数据范围', async () => {
    const sso = await service.createSsoConfig(tenantId, actorId, { name: '企业微信', providerType: 'OIDC', issuer: 'https://example.com' }, {});
    expect(sso.enabled).toBe(false);
    const [role] = await db.insert(schema.role).values({ tenantId, roleCode: 'G2-ROLE', roleName: '范围角色' }).returning();
    const scope = await service.updateRoleScope(tenantId, actorId, role.id, { scopeType: 'CUSTOM', scopeConfig: { orgUnitIds: [randomUUID()] } }, {});
    expect(scope.scopeType).toBe('CUSTOM');
  });
});

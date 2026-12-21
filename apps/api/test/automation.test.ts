import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { and, eq, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { beforeAll, describe, expect, it } from 'vitest';
import { automationRuleCreateSchema, automationRuleUpdateSchema, reorderPolicyCreateSchema } from '@nexus/shared';
import * as schema from '../src/db/schema';
import type { Database } from '../src/db/client';
import { registerAutomationHandler } from '../src/common/automation-bus';
import { AuditService } from '../src/modules/platform/audit.service';
import { WorkflowService } from '../src/modules/workflow/workflow.service';
import { SalesOrderService } from '../src/modules/sales/sales-order.service';
import { PurchaseOrderService } from '../src/modules/purchase/purchase-order.service';
import { FinanceService } from '../src/modules/finance/finance.service';
import { AutomationService } from '../src/modules/automation/automation.service';
import { InventoryService } from '../src/modules/inventory/inventory.service';
import { FulfillmentService } from '../src/modules/fulfillment/fulfillment.service';
import { SchedulerService } from '../src/modules/scheduler/scheduler.service';
import { addMembers } from './members';

const db = drizzle(new PGlite(), { schema }) as unknown as Database;
const audit = new AuditService(db);
const workflow = new WorkflowService(db, audit);
const sales = new SalesOrderService(db, audit, workflow);
const finance = new FinanceService(db, audit);
const purchase = new PurchaseOrderService(db, audit, workflow);
const automation = new AutomationService(db, audit, finance, purchase);

let tenantAId = '';
let tenantBId = '';
const initiator = randomUUID();
const approver = randomUUID();
let customerId = '';
let materialId = '';
let supplierId = '';
let warehouseId = '';

async function waitFor(check: () => Promise<boolean> | boolean, timeoutMs = 3000): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (await check()) return;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error('waitFor timeout');
}

beforeAll(async () => {
  await db.execute(sql`set row_security = off`);
  await migrate(db as never, { migrationsFolder: path.resolve(__dirname, '../migrations') });
  const [tA] = await db.insert(schema.tenant).values({ tenantCode: 'AUA', tenantName: '自动化租户A' }).returning();
  const [tB] = await db.insert(schema.tenant).values({ tenantCode: 'AUB', tenantName: '自动化租户B' }).returning();
  tenantAId = tA.id;
  tenantBId = tB.id;
  await addMembers(db, tenantAId, [initiator, approver]);
  const [c] = await db.insert(schema.customer).values({ tenantId: tA.id, customerCode: 'AUC-1', customerName: '自动化客户' }).returning();
  customerId = c.id;
  const [m] = await db.insert(schema.material).values({
    tenantId: tA.id, materialCode: 'AUM-1', materialName: '自动化物料', standardPrice: '10', taxRate: '0.130000',
  }).returning();
  materialId = m.id;
  const [s] = await db.insert(schema.supplier).values({ tenantId: tA.id, supplierCode: 'AUS-1', supplierName: '自动化供应商' }).returning();
  supplierId = s.id;
  const [w] = await db.insert(schema.warehouse).values({ tenantId: tA.id, warehouseCode: 'AUW-1', warehouseName: '自动化仓' }).returning();
  warehouseId = w.id;

  // 销售订单审批流程（供审批联动测试）
  const def = await workflow.createDefinition(tenantAId, initiator, {
    definitionCode: 'AU-SO-FLOW',
    definitionName: '自动化测试-销售订单审批',
    businessType: 'SALES_ORDER',
    nodes: [{ key: 'mgr', name: '经理审批', type: 'APPROVAL', mode: 'ANY', assigneeIds: [approver] }] as never,
  }, {});
  await workflow.publishDefinition(tenantAId, initiator, def.id, {});
  // 事件总线接到自动化服务
  registerAutomationHandler((event) => automation.processEvent(event));
});

describe('业务自动化：规则引擎与再订货点补货', () => {
  it('新增和编辑都按六位小数精确校验金额区间，补货目标必须严格大于再订货点', () => {
    const lower = '99999999999999.000001';
    const upper = '99999999999999.000002';
    const conditions = { minAmount: upper, maxAmount: lower };
    expect(automationRuleCreateSchema.safeParse({
      name: '边界', triggerType: 'INVOICE_ISSUED', actionType: 'NOTIFY', conditions,
    }).success).toBe(false);
    expect(automationRuleUpdateSchema.safeParse({ conditions }).success).toBe(false);
    expect(automationRuleUpdateSchema.safeParse({ conditions: { minAmount: '5001', maxAmount: '5000.00' } }).success).toBe(false);
    expect(automationRuleUpdateSchema.safeParse({ conditions: { minAmount: '01.1', maxAmount: '1.100000' } }).success).toBe(true);
    expect(automationRuleUpdateSchema.safeParse({ conditions: { minAmount: '0', maxAmount: '' } }).success).toBe(true);
    const policy = { warehouseId, materialId, supplierId, minQty: lower };
    expect(reorderPolicyCreateSchema.safeParse({ ...policy, maxQty: upper }).success).toBe(true);
    expect(reorderPolicyCreateSchema.safeParse({ ...policy, maxQty: lower }).success).toBe(false);
  });

  it('规则 CRUD：重名冲突、自动开票仅订单触发、更新与删除', async () => {
    const invalid = automationRuleCreateSchema.safeParse({
      name: '非法开票规则', triggerType: 'INVOICE_ISSUED', actionType: 'AUTO_INVOICE',
    });
    expect(invalid.success).toBe(false);

    const rule = await automation.createRule(tenantAId, initiator, {
      name: '临时规则', triggerType: 'INVOICE_ISSUED', actionType: 'NOTIFY',
    }, {});
    await expect(automation.createRule(tenantAId, initiator, {
      name: '临时规则', triggerType: 'INVOICE_ISSUED', actionType: 'NOTIFY',
    }, {})).rejects.toMatchObject({ status: 409 });

    await expect(automation.updateRule(tenantAId, initiator, rule.id, { actionType: 'AUTO_INVOICE' }, {}))
      .rejects.toMatchObject({ status: 400 });
    const updated = await automation.updateRule(tenantAId, initiator, rule.id, { name: '临时规则二', enabled: false }, {});
    expect(updated).toMatchObject({ name: '临时规则二', enabled: false });
    expect((await automation.listRules(tenantAId)).items.some((r) => r.id === rule.id)).toBe(true);

    await automation.deleteRule(tenantAId, initiator, rule.id, {});
    await expect(automation.deleteRule(tenantAId, initiator, rule.id, {})).rejects.toMatchObject({ status: 404 });
    expect((await automation.listRules(tenantBId)).items).toHaveLength(0);
  });

  it('NOTIFY 规则：金额条件过滤、站内通知、同单据幂等去重与运行日志', async () => {
    await automation.createRule(tenantAId, initiator, {
      name: '订单批准通知', triggerType: 'SALES_ORDER_APPROVED', actionType: 'NOTIFY',
      conditions: { minAmount: '100', maxAmount: '1000' },
    }, {});
    const e1 = randomUUID();
    // 低于下限：不触发
    await automation.processEvent({
      tenantId: tenantAId, triggerType: 'SALES_ORDER_APPROVED', entityType: 'sales-order', entityId: e1,
      entityNo: 'SO-LOW', amount: '50', ownerId: initiator, link: '/sales/orders',
    });
    const rule = (await automation.listRules(tenantAId)).items.find((r) => r.name === '订单批准通知')!;
    expect((await automation.listRuns(tenantAId, { page: 1, size: 50 })).items.filter((r) => r.ruleId === rule.id)).toHaveLength(0);

    // 在区间内：触发通知
    await automation.processEvent({
      tenantId: tenantAId, triggerType: 'SALES_ORDER_APPROVED', entityType: 'sales-order', entityId: e1,
      entityNo: 'SO-OK', amount: '200', ownerId: initiator, link: '/sales/orders',
    });
    const notifications = await db
      .select()
      .from(schema.notification)
      .where(and(eq(schema.notification.tenantId, tenantAId), eq(schema.notification.userId, initiator), eq(schema.notification.type, 'AUTOMATION')));
    expect(notifications.length).toBe(1);
    expect(notifications[0].title).toContain('订单批准通知');
    const runs = await automation.listRuns(tenantAId, { page: 1, size: 50 });
    const run1 = runs.items.filter((r) => r.ruleId === rule.id);
    expect(run1).toHaveLength(1);
    expect(run1[0]).toMatchObject({ status: 'SUCCESS', entityNo: 'SO-OK', triggerType: 'SALES_ORDER_APPROVED', actionType: 'NOTIFY' });
    const refreshed = (await automation.listRules(tenantAId)).items.find((r) => r.id === rule.id)!;
    expect(refreshed.runCount).toBe(1);

    // 同单据重复事件：去重不重复通知
    await automation.processEvent({
      tenantId: tenantAId, triggerType: 'SALES_ORDER_APPROVED', entityType: 'sales-order', entityId: e1,
      entityNo: 'SO-OK', amount: '200', ownerId: initiator, link: '/sales/orders',
    });
    const notificationsAfter = await db
      .select()
      .from(schema.notification)
      .where(and(eq(schema.notification.tenantId, tenantAId), eq(schema.notification.userId, initiator), eq(schema.notification.type, 'AUTOMATION')));
    expect(notificationsAfter.length).toBe(1);
    expect((await automation.listRuns(tenantAId, { page: 1, size: 50 })).items.filter((r) => r.ruleId === rule.id)).toHaveLength(1);

    // 高于上限：不触发
    await automation.processEvent({
      tenantId: tenantAId, triggerType: 'SALES_ORDER_APPROVED', entityType: 'sales-order', entityId: randomUUID(),
      entityNo: 'SO-HIGH', amount: '2000', ownerId: initiator, link: '/sales/orders',
    });
    expect((await automation.listRuns(tenantAId, { page: 1, size: 50 })).items.filter((r) => r.ruleId === rule.id)).toHaveLength(1);
    // 停用后不再触发
    await automation.updateRule(tenantAId, initiator, rule.id, { enabled: false }, {});
    await automation.processEvent({
      tenantId: tenantAId, triggerType: 'SALES_ORDER_APPROVED', entityType: 'sales-order', entityId: randomUUID(),
      entityNo: 'SO-OFF', amount: '200', ownerId: initiator, link: '/sales/orders',
    });
    expect((await automation.listRuns(tenantAId, { page: 1, size: 50 })).items.filter((r) => r.ruleId === rule.id)).toHaveLength(1);
  });

  it('AUTO_INVOICE 规则：销售订单完成事件自动开票并去重', async () => {
    const [order] = await db.insert(schema.salesOrder).values({
      tenantId: tenantAId, documentNo: 'SO-AUTO-1', customerId, businessDate: '2026-12-19',
      status: 'APPROVED', totalAmount: '100.000000', taxAmount: '13.000000', createdBy: initiator,
    }).returning();
    const rule = await automation.createRule(tenantAId, initiator, {
      name: '完成自动开票', triggerType: 'SALES_ORDER_COMPLETED', actionType: 'AUTO_INVOICE',
    }, {});

    const completed = await sales.completeSalesOrder(tenantAId, approver, order.id, {});
    expect(completed.status).toBe('COMPLETED');
    await waitFor(async () => (await automation.listRuns(tenantAId, { page: 1, size: 50 }))
      .items.some((run) => run.ruleId === rule.id && run.entityId === order.id));
    const invoices = await db
      .select()
      .from(schema.invoice)
      .where(and(eq(schema.invoice.tenantId, tenantAId), eq(schema.invoice.sourceOrderId, order.id)));
    expect(invoices).toHaveLength(1);
    expect(invoices[0]).toMatchObject({ invoiceType: 'SALES', status: 'ISSUED', totalAmount: '113.000000' });
    expect(invoices[0].remark).toContain('自动化规则');
    const runs = (await automation.listRuns(tenantAId, { page: 1, size: 50 })).items.filter((r) => r.ruleId === rule.id);
    expect(runs).toHaveLength(1);
    expect(runs[0].status).toBe('SUCCESS');
    expect(runs[0].message).toContain('已自动开具发票');

    // 同单据重复事件：去重，不再开第二张发票
    await automation.processEvent({
      tenantId: tenantAId, triggerType: 'SALES_ORDER_COMPLETED', entityType: 'sales-order', entityId: order.id,
      entityNo: order.documentNo, amount: '100.000000', ownerId: initiator, link: '/sales/orders',
    });
    const again = await db
      .select()
      .from(schema.invoice)
      .where(and(eq(schema.invoice.tenantId, tenantAId), eq(schema.invoice.sourceOrderId, order.id)));
    expect(again).toHaveLength(1);
    expect((await automation.listRuns(tenantAId, { page: 1, size: 50 })).items.filter((r) => r.ruleId === rule.id)).toHaveLength(1);
  });

  it('再订货点补货：低于阈值自动生成采购草稿，在途采购存在时跳过', async () => {
    await db.insert(schema.inventoryBalance).values({
      tenantId: tenantAId, warehouseId, materialId, qty: '2.000000', reservedQty: '0',
    });
    const policy = await automation.createPolicy(tenantAId, initiator, {
      warehouseId, materialId, supplierId, minQty: '5', maxQty: '20',
    }, {});
    await expect(automation.createPolicy(tenantAId, initiator, {
      warehouseId, materialId, supplierId, minQty: '5', maxQty: '20',
    }, {})).rejects.toMatchObject({ status: 409 });

    const listed = await automation.listPolicies(tenantAId);
    expect(listed.items.find((p) => p.id === policy.id)).toMatchObject({ materialCode: 'AUM-1', supplierName: '自动化供应商' });

    const first = await automation.runReplenish(tenantAId, initiator, {});
    expect(first).toMatchObject({ checked: 1, triggered: 1, skipped: 0 });
    const drafts = await db
      .select()
      .from(schema.purchaseOrder)
      .where(and(eq(schema.purchaseOrder.tenantId, tenantAId), eq(schema.purchaseOrder.supplierId, supplierId), eq(schema.purchaseOrder.status, 'DRAFT')));
    expect(drafts).toHaveLength(1);
    expect(drafts[0].documentNo).toMatch(/^PO-/);
    expect(drafts[0].remark).toContain('自动补货');
    const lines = await db
      .select()
      .from(schema.purchaseOrderLine)
      .where(eq(schema.purchaseOrderLine.orderId, drafts[0].id));
    expect(lines[0]).toMatchObject({ materialId, quantity: '18.000000', unitPrice: '10.000000' });

    const replenishRuns = await db
      .select()
      .from(schema.automationRun)
      .where(and(eq(schema.automationRun.tenantId, tenantAId), eq(schema.automationRun.kind, 'REPLENISH')));
    expect(replenishRuns.length).toBe(1);
    expect(replenishRuns[0]).toMatchObject({ status: 'SUCCESS', actionType: 'CREATE_DRAFT_PO', entityNo: drafts[0].documentNo });

    // 已存在未完结采购单 → 跳过，避免重复补货
    const second = await automation.runReplenish(tenantAId, initiator, {});
    expect(second).toMatchObject({ checked: 1, triggered: 0, skipped: 1 });
    const [policyAfter] = await db.select().from(schema.reorderPolicy).where(eq(schema.reorderPolicy.id, policy.id));
    expect(policyAfter.lastTriggeredAt).not.toBeNull();

    // 停用策略后不再检查
    await automation.updatePolicy(tenantAId, initiator, policy.id, { enabled: false }, {});
    const third = await automation.runReplenish(tenantAId, initiator, {});
    expect(third.checked).toBe(0);
    await automation.deletePolicy(tenantAId, initiator, policy.id, {});
    expect((await automation.listPolicies(tenantAId)).items).toHaveLength(0);
  });

  it('调度按可用量等于再订货点补货，保留六位精度且再次检查不重复建单', async () => {
    const [mat] = await db.insert(schema.material).values({
      tenantId: tenantAId, materialCode: 'AUTO-RES', materialName: '预留物料', standardPrice: '10',
    }).returning();
    await db.insert(schema.inventoryBalance).values({
      tenantId: tenantAId, warehouseId, materialId: mat.id, qty: '11.000001', reservedQty: '2',
    });
    const policy = await automation.createPolicy(tenantAId, initiator, {
      warehouseId, materialId: mat.id, supplierId, minQty: '9.000001', maxQty: '20',
    }, {});
    const scheduler = new SchedulerService(db, workflow, undefined, automation);
    await scheduler.ensureJobs();
    const job = (await scheduler.listJobs()).items.find((j) => j.jobCode === 'AUTO_REPLENISH')!;
    expect(job.intervalSeconds).toBe(1800);
    const run = await scheduler.runJobById(job.id, 'SCHEDULED');
    expect(run).toMatchObject({ status: 'SUCCESS', result: { tenants: 2, checked: 1, triggered: 1, failed: 0 } });
    const logs = await automation.listRuns(tenantAId, { kind: 'REPLENISH', page: 1, size: 50 });
    const entry = logs.items.find((r) => r.ruleId === policy.id)!;
    expect(entry.message).toContain('10.999999');
    const draft = await purchase.getPurchaseOrder(tenantAId, entry.entityId!);
    expect(draft.lines[0].quantity).toBe('10.999999');
    expect(await automation.runReplenish(tenantAId, initiator)).toEqual({ checked: 1, triggered: 0, skipped: 1, failed: 0 });
    await automation.deletePolicy(tenantAId, initiator, policy.id, {});
  });

  it('补货异常与普通跳过分开统计，失败策略不影响同批次其他草稿', async () => {
    const [expensive, normal] = await db.insert(schema.material).values([
      { tenantId: tenantAId, materialCode: 'AUTO-HIGH', materialName: '高价物料', standardPrice: '99999999999999' },
      { tenantId: tenantAId, materialCode: 'AUTO-NORMAL', materialName: '普通物料', standardPrice: '20' },
    ]).returning();
    const create = (id: string) => automation.createPolicy(tenantAId, initiator, {
      warehouseId, materialId: id, supplierId, minQty: '0', maxQty: '2',
    }, {});
    const bad = await create(expensive.id);
    const good = await create(normal.id);
    const scheduler = new SchedulerService(db, workflow, undefined, automation);
    await scheduler.ensureJobs();
    const job = (await scheduler.listJobs()).items.find((j) => j.jobCode === 'AUTO_REPLENISH')!;
    const run = await scheduler.runJobById(job.id, 'SCHEDULED');
    expect(run).toMatchObject({ status: 'FAILED', result: { checked: 2, triggered: 1, skipped: 0, failed: 1 } });
    const logs = await automation.listRuns(tenantAId, { kind: 'REPLENISH', page: 1, size: 50 });
    expect(logs.items.find((r) => r.ruleId === bad.id)).toMatchObject({ status: 'FAILED', entityId: bad.id });
    expect(logs.items.find((r) => r.ruleId === good.id)).toMatchObject({ status: 'SUCCESS', entityType: 'purchase-order' });
    await automation.deletePolicy(tenantAId, initiator, bad.id, {});
    await automation.deletePolicy(tenantAId, initiator, good.id, {});
  });

  it('采购分批收货只在收齐时触发开票，付款和手工开票分别通知', async () => {
    const fulfillment = new FulfillmentService(db, audit, new InventoryService(db, audit));
    const businessDate = '2026-12-19';
    const po = await purchase.createPurchaseOrder(tenantAId, initiator, {
      supplierId, businessDate, lines: [{ materialId, quantity: '2', unitPrice: '15', taxRate: '0.13' }],
    }, null, {});
    await db.update(schema.purchaseOrder).set({ status: 'APPROVED' }).where(eq(schema.purchaseOrder.id, po.id));
    await automation.createRule(tenantAId, initiator, {
      name: '收齐自动开票', triggerType: 'PURCHASE_ORDER_COMPLETED', actionType: 'AUTO_INVOICE',
    }, {});
    for (const triggerType of ['PAYMENT_REGISTERED', 'INVOICE_ISSUED'] as const) {
      await automation.createRule(tenantAId, initiator, { name: triggerType, triggerType, actionType: 'NOTIFY' }, {});
    }
    const receive = () => fulfillment.receivePurchaseOrder(tenantAId, initiator, null, po.id, {
      warehouseId, receiptDate: businessDate, lines: [{ lineId: po.lines[0].id, quantity: '1' }],
    }, {});
    const invoices = () => db.select().from(schema.invoice).where(eq(schema.invoice.sourceOrderId, po.id));
    expect((await receive()).orderStatus).toBe('APPROVED');
    expect(await invoices()).toHaveLength(0);
    expect((await receive()).orderStatus).toBe('COMPLETED');
    await waitFor(async () => (await invoices()).length === 1);
    const [autoInvoice] = await invoices();
    expect(autoInvoice).toMatchObject({ invoiceType: 'PURCHASE', totalAmount: '33.900000' });
    const payment = await finance.createPayment(tenantAId, initiator, null, {
      direction: 'PAYMENT', sourceType: 'PURCHASE_ORDER', sourceId: po.id, amount: '30', paymentDate: businessDate,
    }, {});
    expect(payment.status).toBe('PENDING_APPROVAL');
    await finance.approvePayment(tenantAId, approver, payment.id, {}, {});
    await finance.voidInvoice(tenantAId, initiator, null, autoInvoice.id, {});
    const manual = await finance.createInvoice(tenantAId, initiator, null, {
      invoiceType: 'PURCHASE', sourceOrderId: po.id, invoiceDate: businessDate,
    }, {});
    const runs = async () => (await automation.listRuns(tenantAId, { page: 1, size: 50, kind: 'RULE' })).items;
    await waitFor(async () => {
      const list = await runs();
      return list.some((r) => r.entityId === manual.id) && list.some((r) => r.entityId === payment.id);
    });
    const items = await runs();
    expect(items.find((r) => r.entityId === payment.id)).toMatchObject({ status: 'SUCCESS', triggerType: 'PAYMENT_REGISTERED' });
    expect(items.find((r) => r.entityId === manual.id)).toMatchObject({ status: 'SUCCESS', triggerType: 'INVOICE_ISSUED' });
    expect(items.some((r) => r.entityId === autoInvoice.id)).toBe(false);
  });

  it('审批联动：销售订单审批通过 → 事件总线触发自动化规则', async () => {
    // 创建规则（订单批准 → 通知）
    await automation.createRule(tenantAId, initiator, {
      name: '审批通过通知', triggerType: 'SALES_ORDER_APPROVED', actionType: 'NOTIFY',
    }, {});
    const order = await sales.createSalesOrder(tenantAId, initiator, {
      customerId,
      businessDate: '2026-12-19',
      lines: [{ materialId, quantity: '2', unitPrice: '10', taxRate: '0' }],
    }, null, {});
    await sales.submitSalesOrder(tenantAId, initiator, order.id, {});
    const tasks = await workflow.listMyTasks(tenantAId, approver, { page: 1, size: 50 });
    const task = tasks.items.find((t) => t.instance.businessNo === order.documentNo);
    expect(task).toBeTruthy();
    const approved = await workflow.approveTask(tenantAId, approver, task!.id, {}, {});
    expect(approved.instance.status).toBe('APPROVED');

    // 事件总线的处理是异步 fire-and-forget，轮询等待运行日志落库
    await waitFor(async () => {
      const runs = await db
        .select()
        .from(schema.automationRun)
        .where(and(eq(schema.automationRun.tenantId, tenantAId), eq(schema.automationRun.triggerType, 'SALES_ORDER_APPROVED'), eq(schema.automationRun.entityNo, order.documentNo)));
      return runs.length > 0;
    });
    const run = (await db
      .select()
      .from(schema.automationRun)
      .where(and(eq(schema.automationRun.tenantId, tenantAId), eq(schema.automationRun.entityNo, order.documentNo))))[0];
    expect(run).toMatchObject({ kind: 'RULE', ruleName: '审批通过通知', status: 'SUCCESS', actionType: 'NOTIFY' });
    const notifications = await db
      .select()
      .from(schema.notification)
      .where(and(eq(schema.notification.tenantId, tenantAId), eq(schema.notification.userId, initiator), eq(schema.notification.type, 'AUTOMATION')));
    expect(notifications.some((n) => n.title.includes('审批通过通知'))).toBe(true);
  });
});

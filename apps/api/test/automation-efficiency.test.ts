import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { and, eq, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { beforeAll, describe, expect, it } from 'vitest';
import { automationRuleCreateSchema, automationRuleDryRunSchema } from '@nexus/shared';
import * as schema from '../src/db/schema';
import type { Database } from '../src/db/client';
import { AuditService } from '../src/modules/platform/audit.service';
import { WorkflowService } from '../src/modules/workflow/workflow.service';
import { SalesOrderService } from '../src/modules/sales/sales-order.service';
import { PurchaseOrderService } from '../src/modules/purchase/purchase-order.service';
import { FinanceService } from '../src/modules/finance/finance.service';
import { AutomationService } from '../src/modules/automation/automation.service';
import { addMembers } from './members';

const db = drizzle(new PGlite(), { schema }) as unknown as Database;
const audit = new AuditService(db);
const workflow = new WorkflowService(db, audit);
const sales = new SalesOrderService(db, audit, workflow);
const finance = new FinanceService(db, audit);
const purchase = new PurchaseOrderService(db, audit, workflow);
const automation = new AutomationService(db, audit, finance, purchase);

let tenantId = '';
let actorId = '';
let customerId = '';
let materialId = '';
let supplierId = '';
let warehouseId = '';
let orderId = '';

beforeAll(async () => {
  await db.execute(sql`set row_security = off`);
  await migrate(db as never, { migrationsFolder: path.resolve(__dirname, '../migrations') });
  const [t] = await db.insert(schema.tenant).values({ tenantCode: 'AUTO-EFF', tenantName: '自动化提效租户' }).returning();
  tenantId = t.id;
  actorId = randomUUID();
  await addMembers(db, tenantId, [actorId]);
  const [c] = await db.insert(schema.customer).values({ tenantId, customerCode: 'AE-C', customerName: '提效客户' }).returning();
  customerId = c.id;
  const [m] = await db.insert(schema.material).values({
    tenantId, materialCode: 'AE-M', materialName: '提效物料', standardPrice: '10', taxRate: '0.130000',
  }).returning();
  materialId = m.id;
  const [s] = await db.insert(schema.supplier).values({ tenantId, supplierCode: 'AE-S', supplierName: '提效供应商' }).returning();
  supplierId = s.id;
  const [w] = await db.insert(schema.warehouse).values({ tenantId, warehouseCode: 'AE-W', warehouseName: '提效仓' }).returning();
  warehouseId = w.id;
  const order = await sales.createDraft(db, tenantId, actorId, {
    customerId, businessDate: new Date().toISOString().slice(0, 10),
    lines: [{ materialId, quantity: '2', unitPrice: '100', taxRate: '0.130000' }],
  }, null, {});
  orderId = order.id;
});

describe('自动化提效：多条件、试运行、草稿与待办、死信重试', () => {
  it('严格校验扩展动作与触发约束', () => {
    expect(automationRuleCreateSchema.safeParse({
      name: '错配采购草稿', triggerType: 'SALES_ORDER_APPROVED', actionType: 'CREATE_DRAFT_PO',
    }).success).toBe(false);
    expect(automationRuleCreateSchema.safeParse({
      name: '错配发货草稿', triggerType: 'PURCHASE_ORDER_APPROVED', actionType: 'CREATE_DRAFT_DELIVERY',
    }).success).toBe(false);
    expect(automationRuleCreateSchema.safeParse({
      name: '未知字段', triggerType: 'SALES_ORDER_APPROVED', actionType: 'NOTIFY', conditions: { hack: '1' },
    }).success).toBe(false);
    expect(automationRuleCreateSchema.safeParse({
      name: '合法多条件', triggerType: 'SALES_ORDER_APPROVED', actionType: 'CREATE_TODO',
      conditions: { minAmount: '100', partyId: customerId, materialId, status: 'APPROVED', initiatorId: actorId },
      actionConfig: { userId: actorId, title: '复核大额订单' },
    }).success).toBe(true);
    expect(automationRuleDryRunSchema.safeParse({ triggerType: 'AI_TASK_SUCCEEDED', entityId: randomUUID() }).success).toBe(true);
  });

  it('试运行按多条件预览命中且不写运行日志', async () => {
    await automation.createRule(tenantId, actorId, {
      name: '命中规则', triggerType: 'SALES_ORDER_APPROVED', actionType: 'CREATE_TODO',
      conditions: { minAmount: '100', partyId: customerId, materialId },
      actionConfig: { userId: actorId },
    }, {});
    await automation.createRule(tenantId, actorId, {
      name: '排除规则', triggerType: 'SALES_ORDER_APPROVED', actionType: 'NOTIFY',
      conditions: { partyId: randomUUID() },
    }, {});
    const result = await automation.dryRun(tenantId, actorId, {
      triggerType: 'SALES_ORDER_APPROVED', entityId: orderId,
    }, {});
    expect(result.items.find(i => i.ruleName === '命中规则')?.matched).toBe(true);
    expect(result.items.find(i => i.ruleName === '排除规则')?.matched).toBe(false);
    const runs = await automation.listRuns(tenantId, { page: 1, size: 20 });
    expect(runs.total).toBe(0);
  });

  it('事件匹配后按角色/部门发待办，运行日志可按状态筛选并统计', async () => {
    const [roleRow] = await db.insert(schema.role).values({
      tenantId, roleCode: 'AUTO_REVIEWER', roleName: '复核员',
    }).returning();
    await db.insert(schema.userRole).values({ tenantId, userId: actorId, roleId: roleRow.id });
    const rule = await automation.createRule(tenantId, actorId, {
      name: '待办复核', triggerType: 'SALES_ORDER_APPROVED', actionType: 'CREATE_TODO',
      conditions: { partyId: customerId },
      actionConfig: { roleId: roleRow.id, title: '请复核订单' },
    }, {});
    await automation.processEvent({
      tenantId, triggerType: 'SALES_ORDER_APPROVED', entityType: 'sales-order',
      entityId: orderId, entityNo: 'SO-AE-1', amount: '200', ownerId: actorId,
    });
    const notes = await db.select().from(schema.notification)
      .where(and(eq(schema.notification.tenantId, tenantId), eq(schema.notification.type, 'AUTOMATION_TODO')));
    expect(notes.some(n => n.title === '请复核订单')).toBe(true);
    const runs = await automation.listRuns(tenantId, { page: 1, size: 20, status: 'SUCCESS', ruleId: rule.id });
    expect(runs.stats.SUCCESS).toBeGreaterThanOrEqual(1);
    expect(runs.items.every(i => i.status === 'SUCCESS' && i.ruleId === rule.id)).toBe(true);
  });

  it('动作失败写死信、告警管理员并可重试恢复', async () => {
    const [adminRole] = await db.insert(schema.role).values({
      tenantId, roleCode: 'ADMIN', roleName: '管理员',
    }).returning();
    await db.insert(schema.userRole).values({ tenantId, userId: actorId, roleId: adminRole.id });
    const [po] = await db.insert(schema.purchaseOrder).values({
      tenantId, documentNo: 'PO-AE-FAIL', supplierId, businessDate: new Date().toISOString().slice(0, 10),
      totalAmount: '200', status: 'APPROVED', createdBy: actorId,
    }).returning();
    const rule = await automation.createRule(tenantId, actorId, {
      name: '采购草稿供应商失效', triggerType: 'PURCHASE_ORDER_APPROVED', actionType: 'CREATE_DRAFT_PO',
      actionConfig: { supplierId: randomUUID() },
    }, {});
    await automation.processEvent({
      tenantId, triggerType: 'PURCHASE_ORDER_APPROVED', entityType: 'purchase-order',
      entityId: po.id, entityNo: po.documentNo, amount: '200', ownerId: actorId,
    });
    const letters = await automation.listDeadLetters(tenantId);
    expect(letters.items.some(i => i.ruleId === rule.id && i.status === 'OPEN')).toBe(true);
    const alerts = await db.select().from(schema.notification)
      .where(and(eq(schema.notification.tenantId, tenantId), eq(schema.notification.type, 'AUTOMATION_FAILURE')));
    expect(alerts.length).toBeGreaterThan(0);
    const failed = await automation.listRuns(tenantId, { page: 1, size: 20, status: 'FAILED' });
    expect(failed.items.length).toBeGreaterThan(0);
    const retried = await automation.retryRuns(tenantId, actorId, [failed.items[0].id], {});
    expect(retried.retried).toBe(1);
  });

  it('销售订单批准触发 CREATE_DRAFT_DELIVERY 生成发货单草稿（含仓库）', async () => {
    await automation.createRule(tenantId, actorId, {
      name: '自动发货草稿', triggerType: 'SALES_ORDER_APPROVED', actionType: 'CREATE_DRAFT_DELIVERY',
      actionConfig: { warehouseId },
    }, {});
    const order = await sales.createDraft(db, tenantId, actorId, {
      customerId, businessDate: new Date().toISOString().slice(0, 10),
      lines: [{ materialId, quantity: '1', unitPrice: '80', taxRate: '0.130000' }],
    }, null, {});
    await db.update(schema.salesOrder).set({ status: 'APPROVED' })
      .where(and(eq(schema.salesOrder.tenantId, tenantId), eq(schema.salesOrder.id, order.id)));
    await automation.processEvent({
      tenantId, triggerType: 'SALES_ORDER_APPROVED', entityType: 'sales-order',
      entityId: order.id, entityNo: order.documentNo, amount: '80', ownerId: actorId,
    });
    const deliveries = await db.select().from(schema.deliveryOrder)
      .where(and(eq(schema.deliveryOrder.tenantId, tenantId), eq(schema.deliveryOrder.salesOrderId, order.id)));
    expect(deliveries).toHaveLength(1);
    expect(deliveries[0].warehouseId).toBe(warehouseId);
  });
});

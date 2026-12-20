import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { and, eq, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { beforeAll, describe, expect, it } from 'vitest';
import type { Database } from '../src/db/client';
import * as schema from '../src/db/schema';
import { customer, material, tenant } from '../src/db/schema';
import { SalesOrderService } from '../src/modules/sales/sales-order.service';
import { parseOrderListSort } from '../src/common/pagination';
import { WorkflowService } from '../src/modules/workflow/workflow.service';

import { addMembers } from './members';
import { AuditService } from '../src/modules/platform/audit.service';
import { ChangeLogService } from '../src/modules/platform/change-log.service';

const memDb = drizzle(new PGlite(), { schema });
const db = memDb as unknown as Database;
const audit = new AuditService(db);
const workflowService = new WorkflowService(db, audit);
const changeLog = new ChangeLogService(db);
const salesService = new SalesOrderService(db, audit, workflowService, changeLog);

let tenantAId = '';
let tenantBId = '';
let customerId = '';
let materialId = '';
const approverId = randomUUID();
const actorId = randomUUID();

beforeAll(async () => {
  await memDb.execute(sql`set row_security = off`);
  await migrate(memDb, { migrationsFolder: path.resolve(__dirname, '../migrations') });
  const [tA] = await memDb.insert(tenant).values({ tenantCode: 'SOA', tenantName: '销售租户A' }).returning();
  const [tB] = await memDb.insert(tenant).values({ tenantCode: 'SOB', tenantName: '销售租户B' }).returning();
  tenantAId = tA.id;
  tenantBId = tB.id;
  await addMembers(db, tenantAId, [actorId, approverId]);
  const [c] = await memDb
    .insert(customer)
    .values({ tenantId: tA.id, customerCode: 'C1', customerName: '客户一' })
    .returning();
  customerId = c.id;
  const [m] = await memDb
    .insert(material)
    .values({ tenantId: tA.id, materialCode: 'M1', materialName: '产品一' })
    .returning();
  materialId = m.id;
});

describe('销售订单', () => {
  it('创建草稿：服务端重算金额与税额，生成 SO 编号', async () => {
    const order = await salesService.createSalesOrder(
      tenantAId,
      actorId,
      {
        customerId,
        businessDate: '2026-12-17',
        lines: [{ materialId, quantity: '2', unitPrice: '100', taxRate: '0.13' }],
      },
      null,
      {},
    );
    expect(order.status).toBe('DRAFT');
    expect(order.documentNo).toMatch(/^SO-\d{6}-\d{4}$/);
    expect(order.totalAmount).toBe('200.000000');
    expect(order.taxAmount).toBe('26.000000');
    expect(order.lines).toHaveLength(1);
    expect(order.lines[0].amount).toBe('200.000000');
  });

  it('未配置 SALES_ORDER 流程时提交被拒绝', async () => {
    const list = await salesService.listSalesOrders(tenantAId, { page: 1, size: 20 });
    const draft = list.items.find((o) => o.status === 'DRAFT')!;
    await expect(salesService.submitSalesOrder(tenantAId, actorId, draft.id, {})).rejects.toMatchObject({ status: 400 });
  });

  it('发布 SALES_ORDER 流程后提交 → 审批中 → 审批通过回写 APPROVED → 可完成', async () => {
    const def = await workflowService.createDefinition(
      tenantAId,
      actorId,
      {
        definitionCode: 'WF-SALES-ORDER',
        definitionName: '销售订单审批',
        businessType: 'SALES_ORDER',
        nodes: [{ key: 'mgr', name: '销售经理审批', type: 'APPROVAL', mode: 'ANY', assigneeIds: [approverId] }],
      } as never,
      {},
    );
    await workflowService.publishDefinition(tenantAId, actorId, def.id, {});

    const list = await salesService.listSalesOrders(tenantAId, { page: 1, size: 20 });
    const draft = list.items.find((o) => o.status === 'DRAFT')!;
    const submitted = await salesService.submitSalesOrder(tenantAId, actorId, draft.id, {});
    expect(submitted.status).toBe('PENDING_APPROVAL');
    expect(submitted.workflowInstanceId).toBeTruthy();

    const tasks = await workflowService.listMyTasks(tenantAId, approverId, { page: 1, size: 20 });
    const task = tasks.items.find((t) => t.instanceId === submitted.workflowInstanceId)!;
    await workflowService.approveTask(tenantAId, approverId, task.id, { comment: '同意' }, {});
    const approved = await salesService.getSalesOrder(tenantAId, draft.id);
    expect(approved.status).toBe('APPROVED');

    const completed = await salesService.completeSalesOrder(tenantAId, actorId, draft.id, {});
    expect(completed.status).toBe('COMPLETED');
  });

  it('驳回回写 REJECTED', async () => {
    const order = await salesService.createSalesOrder(
      tenantAId,
      actorId,
      { customerId, businessDate: '2026-12-17', lines: [{ materialId, quantity: '1', unitPrice: '50' }] },
      null,
      {},
    );
    const submitted = await salesService.submitSalesOrder(tenantAId, actorId, order.id, {});
    const tasks = await workflowService.listMyTasks(tenantAId, approverId, { page: 1, size: 20 });
    const task = tasks.items.find((t) => t.instanceId === submitted.workflowInstanceId)!;
    await workflowService.rejectTask(tenantAId, approverId, task.id, { comment: '价格不对' }, {});
    const rejected = await salesService.getSalesOrder(tenantAId, order.id);
    expect(rejected.status).toBe('REJECTED');
  });

  it('搜索客户、提交去重、撤回和旧审批隔离', async () => {
    const order = await salesService.createSalesOrder(tenantAId, actorId, { customerId, businessDate: '2026-12-17', lines: [{ materialId, quantity: '1.000001', unitPrice: '1.5' }] }, null, {});
    const results = await salesService.listSalesOrders(tenantAId, { page: 1, size: 10, keyword: '客户一' });
    expect(results.items.some(x => x.id === order.id)).toBe(true);
    const submitted = await salesService.submitSalesOrder(tenantAId, actorId, order.id, {});
    await expect(salesService.submitSalesOrder(tenantAId, actorId, order.id, {})).rejects.toMatchObject({ status: 400 });
    const task = (await workflowService.listMyTasks(tenantAId, approverId, { page: 1, size: 10 })).items.find(t => t.instanceId === submitted.workflowInstanceId)!;
    await workflowService.withdrawInstance(tenantAId, actorId, submitted.workflowInstanceId!, {}, {});
    const current = await salesService.submitSalesOrder(tenantAId, actorId, order.id, {});
    await expect(workflowService.approveTask(tenantAId, approverId, task.id, {}, {})).rejects.toThrow();
    expect((await salesService.getSalesOrder(tenantAId, order.id)).workflowInstanceId).toBe(current.workflowInstanceId);
    expect(current.workflowInstanceId).not.toBe(submitted.workflowInstanceId);
    const def = (await workflowService.listDefinitions(tenantAId, { page: 1, size: 10 })).items[0];
    await expect(workflowService.submitInstance(tenantAId, actorId, { definitionId: def.id, businessId: order.id, title: '无关申请' }, {})).rejects.toThrow();
  });

  it('编辑草稿保留编号、重算金额、更新版本并记录变更和审计', async () => {
    const order = await salesService.createSalesOrder(tenantAId, actorId, {
      customerId, businessDate: '2026-12-17', lines: [{ materialId, quantity: '1', unitPrice: '10' }],
    }, null, {});
    const updated = await salesService.updateDraft(tenantAId, actorId, order.id, {
      version: order.version, customerId, businessDate: '2026-12-20', currency: 'USD', remark: '调整草稿',
      lines: [
        { materialId, quantity: '2', unitPrice: '25.500001', taxRate: '0.13', remark: '调整明细' },
        { materialId, quantity: '0.000001', unitPrice: '0.5', taxRate: '0.5' },
      ],
    }, null, { requestId: 'sales-draft-edit' });
    expect(updated).toMatchObject({
      id: order.id, documentNo: order.documentNo, status: 'DRAFT', version: order.version + 1,
      businessDate: '2026-12-20', currency: 'USD', remark: '调整草稿',
      totalAmount: '51.000003', taxAmount: '6.630001', createdBy: actorId,
    });
    expect(updated.lines.map(line => line.lineNo)).toEqual([1, 2]);
    expect(updated.lines[0].remark).toBe('调整明细');
    expect(updated.lines.some(line => line.id === order.lines[0].id)).toBe(false);
    const changes = await changeLog.list(tenantAId, { entityType: 'sales-order', entityId: order.id });
    expect(changes.items.some(change => change.field === 'lines')).toBe(true);
    const events = await memDb.select().from(schema.auditEvent).where(and(
      eq(schema.auditEvent.resourceId, order.id), eq(schema.auditEvent.action, 'sales.order.update'),
    ));
    expect(events).toHaveLength(1);
    expect(events[0].requestId).toBe('sales-draft-edit');
  });

  it('旧版本、越租户、数据范围外与非法明细不能修改草稿', async () => {
    const order = await salesService.createSalesOrder(tenantAId, actorId, {
      customerId, businessDate: '2026-12-17', lines: [{ materialId, quantity: '1', unitPrice: '10' }],
    }, null, {});
    const input = { version: order.version, customerId, businessDate: '2026-12-20', lines: [{ materialId, quantity: '2', unitPrice: '10' }] };
    await expect(salesService.updateDraft(tenantAId, actorId, order.id, { ...input, version: order.version + 1 }, null, {})).rejects.toMatchObject({ status: 409 });
    await expect(salesService.updateDraft(tenantBId, actorId, order.id, input, null, {})).rejects.toMatchObject({ status: 404 });
    const outsiderId = randomUUID();
    const roleId = await addMembers(db, tenantAId, [outsiderId]);
    await memDb.update(schema.role).set({ scopeType: 'SELF' }).where(eq(schema.role.id, roleId!));
    await expect(salesService.updateDraft(tenantAId, outsiderId, order.id, input, null, {})).rejects.toMatchObject({ status: 404 });
    for (const lines of [[], [{ materialId: randomUUID(), quantity: '2', unitPrice: '10' }], [{ materialId, quantity: '0', unitPrice: '10' }]]) {
      await expect(salesService.updateDraft(tenantAId, actorId, order.id, { ...input, lines }, null, {})).rejects.toMatchObject({ status: 400 });
    }
    expect(await salesService.getSalesOrder(tenantAId, order.id)).toEqual(order);
    await salesService.updateDraft(tenantAId, actorId, order.id, input, null, {});
    await expect(salesService.updateDraft(tenantAId, actorId, order.id, input, null, {})).rejects.toMatchObject({ status: 409 });
  });

  it('已提交和已取消的销售订单不可编辑', async () => {
    for (const action of ['submit', 'cancel'] as const) {
      const order = await salesService.createSalesOrder(tenantAId, actorId, {
        customerId, businessDate: '2026-12-17', lines: [{ materialId, quantity: '1', unitPrice: '10' }],
      }, null, {});
      const changed = action === 'submit'
        ? await salesService.submitSalesOrder(tenantAId, actorId, order.id, {})
        : await salesService.cancelSalesOrder(tenantAId, actorId, order.id, {});
      await expect(salesService.updateDraft(tenantAId, actorId, order.id, {
        version: changed.version, customerId, businessDate: '2026-12-20', lines: [{ materialId, quantity: '2', unitPrice: '10' }],
      }, null, {})).rejects.toMatchObject({ status: 400 });
      expect(await salesService.getSalesOrder(tenantAId, order.id)).toEqual(changed);
    }
  });

  it('提交销售订单校验客户信用额度：超额拦截、回款释放占用', async () => {
    const [creditCustomer] = await memDb.insert(customer).values({
      tenantId: tenantAId, customerCode: 'C-CREDIT', customerName: '信用额度客户', creditLimit: '100.000000', currency: 'CNY',
    }).returning();
    const create = (quantity: string, currency = 'CNY') => salesService.createSalesOrder(tenantAId, actorId, {
      customerId: creditCustomer.id, businessDate: '2026-12-21', currency,
      lines: [{ materialId, quantity, unitPrice: '1', taxRate: '0' }],
    }, null, {});

    const first = await create('60');
    await salesService.submitSalesOrder(tenantAId, actorId, first.id, {});
    const blocked = await create('50');
    await expect(salesService.submitSalesOrder(tenantAId, actorId, blocked.id, {})).rejects.toMatchObject({
      status: 400, message: expect.stringContaining('客户信用额度不足'),
    });
    const exact = await create('40');
    await expect(salesService.submitSalesOrder(tenantAId, actorId, exact.id, {})).resolves.toMatchObject({ status: 'PENDING_APPROVAL' });
    await expect(salesService.submitSalesOrder(tenantAId, actorId, (await create('0.01')).id, {})).rejects.toMatchObject({ status: 400 });

    await memDb.insert(schema.financePayment).values({
      tenantId: tenantAId, paymentNo: 'PAY-CREDIT-001', direction: 'RECEIPT', sourceType: 'SALES_ORDER',
      sourceId: first.id, sourceNo: first.documentNo, amount: '60.000000', paymentDate: '2026-12-21',
    });
    const afterPayment = await create('60');
    await expect(salesService.submitSalesOrder(tenantAId, actorId, afterPayment.id, {})).resolves.toMatchObject({ status: 'PENDING_APPROVAL' });
    const usd = await create('1', 'USD');
    await expect(salesService.submitSalesOrder(tenantAId, actorId, usd.id, {})).rejects.toMatchObject({
      status: 400, message: expect.stringContaining('无法校验信用额度'),
    });
  });

  it('订单列表支持白名单字段排序，未知字段回退默认', async () => {
    const byAmount = await salesService.listSalesOrders(tenantAId, { page: 1, size: 100, sort: 'totalAmount', order: 'asc' });
    const amounts = byAmount.items.map((order) => Number(order.totalAmount));
    expect(amounts).toEqual([...amounts].sort((a, b) => a - b));
    const byDate = await salesService.listSalesOrders(tenantAId, { page: 1, size: 100, sort: 'businessDate', order: 'desc' });
    expect(byDate.items.length).toBeGreaterThan(1);
    expect(byDate.items[0].businessDate >= byDate.items[byDate.items.length - 1].businessDate).toBe(true);
    expect(parseOrderListSort({ sort: 'drop table', order: 'asc' })).toEqual({ sort: 'createdAt', order: 'asc' });
    expect(parseOrderListSort({})).toEqual({ sort: 'createdAt', order: 'desc' });
  });

  it('批量提交与批量取消逐条返回结果', async () => {
    const create = (price: string) => salesService.createSalesOrder(tenantAId, actorId, {
      customerId, businessDate: '2026-12-17', lines: [{ materialId, quantity: '1', unitPrice: price }],
    }, null, {});
    const first = await create('10');
    const second = await create('20');
    const missing = randomUUID();
    const submitted = await salesService.batchAction(tenantAId, actorId, { ids: [first.id, second.id, missing], action: 'submit' }, {});
    expect(submitted).toMatchObject({ total: 3, succeeded: 2, failed: 1 });
    expect(submitted.items.find((item) => item.id === first.id)).toMatchObject({ ok: true, status: 'PENDING_APPROVAL', documentNo: first.documentNo });
    expect(submitted.items.find((item) => item.id === missing)).toMatchObject({ ok: false });
    expect(submitted.items.find((item) => item.id === missing)?.message).toBeTruthy();
    expect((await salesService.getSalesOrder(tenantAId, first.id)).status).toBe('PENDING_APPROVAL');

    const third = await create('5');
    const fourth = await create('6');
    const cancelled = await salesService.batchAction(tenantAId, actorId, { ids: [third.id, fourth.id], action: 'cancel' }, {});
    expect(cancelled).toMatchObject({ total: 2, succeeded: 2, failed: 0 });
    expect((await salesService.getSalesOrder(tenantAId, third.id)).status).toBe('CANCELLED');
    expect((await salesService.getSalesOrder(tenantAId, fourth.id)).status).toBe('CANCELLED');
  });

  it('租户隔离：B 看不到 A 的销售订单', async () => {
    const listB = await salesService.listSalesOrders(tenantBId, { page: 1, size: 20 });
    expect(listB.total).toBe(0);
    const listA = await salesService.listSalesOrders(tenantAId, { page: 1, size: 20 });
    expect(listA.total).toBeGreaterThan(0);
    await expect(salesService.getSalesOrder(tenantBId, listA.items[0].id)).rejects.toMatchObject({ status: 404 });
  });
});

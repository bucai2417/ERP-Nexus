import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { and, eq, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { beforeAll, describe, expect, it } from 'vitest';
import type { Database } from '../src/db/client';
import * as schema from '../src/db/schema';
import { material, supplier, tenant } from '../src/db/schema';
import { PurchaseOrderService } from '../src/modules/purchase/purchase-order.service';
import { WorkflowService } from '../src/modules/workflow/workflow.service';

import { addMembers } from './members';
import { AuditService } from '../src/modules/platform/audit.service';
import { ChangeLogService } from '../src/modules/platform/change-log.service';

const memDb = drizzle(new PGlite(), { schema });
const db = memDb as unknown as Database;
const audit = new AuditService(db);
const workflowService = new WorkflowService(db, audit);
const changeLog = new ChangeLogService(db);
const purchaseService = new PurchaseOrderService(db, audit, workflowService, changeLog);

let tenantAId = '';
let tenantBId = '';
let supplierId = '';
let materialId = '';
const approverId = randomUUID();
const actorId = randomUUID();

beforeAll(async () => {
  await memDb.execute(sql`set row_security = off`);
  await migrate(memDb, { migrationsFolder: path.resolve(__dirname, '../migrations') });
  const [tA] = await memDb.insert(tenant).values({ tenantCode: 'POA', tenantName: '采购租户A' }).returning();
  const [tB] = await memDb.insert(tenant).values({ tenantCode: 'POB', tenantName: '采购租户B' }).returning();
  tenantAId = tA.id;
  tenantBId = tB.id;
  await addMembers(db, tenantAId, [actorId, approverId]);
  const [s] = await memDb
    .insert(supplier)
    .values({ tenantId: tA.id, supplierCode: 'S1', supplierName: '供应商一' })
    .returning();
  supplierId = s.id;
  const [m] = await memDb
    .insert(material)
    .values({ tenantId: tA.id, materialCode: 'M1', materialName: '物料一' })
    .returning();
  materialId = m.id;
});

describe('采购订单', () => {
  it('创建草稿：PO 编号 + 服务端金额重算', async () => {
    const order = await purchaseService.createPurchaseOrder(
      tenantAId,
      actorId,
      { supplierId, businessDate: '2026-12-17', lines: [{ materialId, quantity: '3', unitPrice: '20', taxRate: '0.13' }] },
      null,
      {},
    );
    expect(order.status).toBe('DRAFT');
    expect(order.documentNo).toMatch(/^PO-\d{6}-\d{4}$/);
    expect(order.totalAmount).toBe('60.000000');
    expect(order.taxAmount).toBe('7.800000');
    expect(order.supplierName).toBe('供应商一');
  });

  it('发布 PURCHASE_ORDER 流程后提交 → 审批通过 → APPROVED', async () => {
    const def = await workflowService.createDefinition(
      tenantAId,
      actorId,
      {
        definitionCode: 'WF-PURCHASE-ORDER',
        definitionName: '采购订单审批',
        businessType: 'PURCHASE_ORDER',
        nodes: [{ key: 'mgr', name: '采购经理审批', type: 'APPROVAL', mode: 'ANY', assigneeIds: [approverId] }],
      } as never,
      {},
    );
    await workflowService.publishDefinition(tenantAId, actorId, def.id, {});

    const list = await purchaseService.listPurchaseOrders(tenantAId, { page: 1, size: 20 });
    const draft = list.items.find((o) => o.status === 'DRAFT')!;
    const submitted = await purchaseService.submitPurchaseOrder(tenantAId, actorId, draft.id, {});
    expect(submitted.status).toBe('PENDING_APPROVAL');

    const tasks = await workflowService.listMyTasks(tenantAId, approverId, { page: 1, size: 20 });
    const task = tasks.items.find((t) => t.instanceId === submitted.workflowInstanceId)!;
    await workflowService.approveTask(tenantAId, approverId, task.id, { comment: '同意' }, {});
    const approved = await purchaseService.getPurchaseOrder(tenantAId, draft.id);
    expect(approved.status).toBe('APPROVED');
  });

  it('未配置采购流程时提交被拒绝', async () => {
    const [tC] = await memDb.insert(tenant).values({ tenantCode: 'POC', tenantName: '采购租户C' }).returning();
    const [sC] = await memDb.insert(supplier).values({ tenantId: tC.id, supplierCode: 'S1', supplierName: '供应商C' }).returning();
    const [mC] = await memDb.insert(material).values({ tenantId: tC.id, materialCode: 'M1', materialName: '物料C' }).returning();
    const order = await purchaseService.createPurchaseOrder(
      tC.id,
      actorId,
      { supplierId: sC.id, businessDate: '2026-12-17', lines: [{ materialId: mC.id, quantity: '1', unitPrice: '10' }] },
      null,
      {},
    );
    await expect(purchaseService.submitPurchaseOrder(tC.id, actorId, order.id, {})).rejects.toMatchObject({ status: 400 });
  });

  it('编辑采购草稿保留编号、重算金额、更新版本并记录变更和审计', async () => {
    const order = await purchaseService.createPurchaseOrder(tenantAId, actorId, {
      supplierId, businessDate: '2026-12-17', lines: [{ materialId, quantity: '1', unitPrice: '10' }],
    }, null, {});
    const updated = await purchaseService.updateDraft(tenantAId, actorId, order.id, {
      version: order.version, supplierId, businessDate: '2026-12-20', currency: 'USD', remark: '调整草稿',
      lines: [
        { materialId, quantity: '2', unitPrice: '25.500001', taxRate: '0.13', remark: '调整明细' },
        { materialId, quantity: '0.000001', unitPrice: '0.5', taxRate: '0.5' },
      ],
    }, null, { requestId: 'purchase-draft-edit' });
    expect(updated).toMatchObject({
      id: order.id, documentNo: order.documentNo, status: 'DRAFT', version: order.version + 1,
      businessDate: '2026-12-20', currency: 'USD', remark: '调整草稿',
      totalAmount: '51.000003', taxAmount: '6.630001', createdBy: actorId,
    });
    expect(updated.lines.map(line => line.lineNo)).toEqual([1, 2]);
    expect(updated.lines[0].remark).toBe('调整明细');
    expect(updated.lines.some(line => line.id === order.lines[0].id)).toBe(false);
    const changes = await changeLog.list(tenantAId, { entityType: 'purchase-order', entityId: order.id });
    expect(changes.items.some(change => change.field === 'lines')).toBe(true);
    const events = await memDb.select().from(schema.auditEvent).where(and(
      eq(schema.auditEvent.resourceId, order.id), eq(schema.auditEvent.action, 'purchase.order.update'),
    ));
    expect(events).toHaveLength(1);
    expect(events[0].requestId).toBe('purchase-draft-edit');
  });

  it('旧版本、越租户、数据范围外与非法明细不能修改采购草稿', async () => {
    const order = await purchaseService.createPurchaseOrder(tenantAId, actorId, {
      supplierId, businessDate: '2026-12-17', lines: [{ materialId, quantity: '1', unitPrice: '10' }],
    }, null, {});
    const input = { version: order.version, supplierId, businessDate: '2026-12-20', lines: [{ materialId, quantity: '2', unitPrice: '10' }] };
    await expect(purchaseService.updateDraft(tenantAId, actorId, order.id, { ...input, version: order.version + 1 }, null, {})).rejects.toMatchObject({ status: 409 });
    await expect(purchaseService.updateDraft(tenantBId, actorId, order.id, input, null, {})).rejects.toMatchObject({ status: 404 });
    const outsiderId = randomUUID();
    const roleId = await addMembers(db, tenantAId, [outsiderId]);
    await memDb.update(schema.role).set({ scopeType: 'SELF' }).where(eq(schema.role.id, roleId!));
    await expect(purchaseService.updateDraft(tenantAId, outsiderId, order.id, input, null, {})).rejects.toMatchObject({ status: 404 });
    for (const lines of [[], [{ materialId: randomUUID(), quantity: '2', unitPrice: '10' }], [{ materialId, quantity: '0', unitPrice: '10' }]]) {
      await expect(purchaseService.updateDraft(tenantAId, actorId, order.id, { ...input, lines }, null, {})).rejects.toMatchObject({ status: 400 });
    }
    expect(await purchaseService.getPurchaseOrder(tenantAId, order.id)).toEqual(order);
    await purchaseService.updateDraft(tenantAId, actorId, order.id, input, null, {});
    await expect(purchaseService.updateDraft(tenantAId, actorId, order.id, input, null, {})).rejects.toMatchObject({ status: 409 });
  });

  it('已提交和已取消的采购订单不可编辑', async () => {
    for (const action of ['submit', 'cancel'] as const) {
      const order = await purchaseService.createPurchaseOrder(tenantAId, actorId, {
        supplierId, businessDate: '2026-12-17', lines: [{ materialId, quantity: '1', unitPrice: '10' }],
      }, null, {});
      const changed = action === 'submit'
        ? await purchaseService.submitPurchaseOrder(tenantAId, actorId, order.id, {})
        : await purchaseService.cancelPurchaseOrder(tenantAId, actorId, order.id, {});
      await expect(purchaseService.updateDraft(tenantAId, actorId, order.id, {
        version: changed.version, supplierId, businessDate: '2026-12-20', lines: [{ materialId, quantity: '2', unitPrice: '10' }],
      }, null, {})).rejects.toMatchObject({ status: 400 });
      expect(await purchaseService.getPurchaseOrder(tenantAId, order.id)).toEqual(changed);
    }
  });

  it('订单列表支持白名单字段排序', async () => {
    const byAmount = await purchaseService.listPurchaseOrders(tenantAId, { page: 1, size: 100, sort: 'totalAmount', order: 'asc' });
    const amounts = byAmount.items.map((order) => Number(order.totalAmount));
    expect(amounts).toEqual([...amounts].sort((a, b) => a - b));
    const byDate = await purchaseService.listPurchaseOrders(tenantAId, { page: 1, size: 100, sort: 'businessDate', order: 'desc' });
    expect(byDate.items.length).toBeGreaterThan(1);
    expect(byDate.items[0].businessDate >= byDate.items[byDate.items.length - 1].businessDate).toBe(true);
  });

  it('批量提交与批量取消逐条返回结果', async () => {
    const create = (price: string) => purchaseService.createPurchaseOrder(tenantAId, actorId, {
      supplierId, businessDate: '2026-12-17', lines: [{ materialId, quantity: '1', unitPrice: price }],
    }, null, {});
    const first = await create('10');
    const second = await create('20');
    const missing = randomUUID();
    const submitted = await purchaseService.batchAction(tenantAId, actorId, { ids: [first.id, second.id, missing], action: 'submit' }, {});
    expect(submitted).toMatchObject({ total: 3, succeeded: 2, failed: 1 });
    expect(submitted.items.find((item) => item.id === first.id)).toMatchObject({ ok: true, status: 'PENDING_APPROVAL', documentNo: first.documentNo });
    expect(submitted.items.find((item) => item.id === missing)).toMatchObject({ ok: false });
    expect((await purchaseService.getPurchaseOrder(tenantAId, first.id)).status).toBe('PENDING_APPROVAL');

    const third = await create('5');
    const cancelled = await purchaseService.batchAction(tenantAId, actorId, { ids: [third.id], action: 'cancel' }, {});
    expect(cancelled).toMatchObject({ total: 1, succeeded: 1, failed: 0 });
    expect((await purchaseService.getPurchaseOrder(tenantAId, third.id)).status).toBe('CANCELLED');
  });

  it('租户隔离：B 看不到 A 的采购订单', async () => {
    expect((await purchaseService.listPurchaseOrders(tenantBId, { page: 1, size: 20 })).total).toBe(0);
    const listA = await purchaseService.listPurchaseOrders(tenantAId, { page: 1, size: 20 });
    expect(listA.total).toBeGreaterThan(0);
  });
});

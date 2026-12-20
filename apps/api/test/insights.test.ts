import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { beforeAll, describe, expect, it } from 'vitest';
import { PERMISSIONS, workflowBatchActionSchema } from '@nexus/shared';
import * as schema from '../src/db/schema';
import type { Database } from '../src/db/client';
import { AuditService } from '../src/modules/platform/audit.service';
import { WorkflowService } from '../src/modules/workflow/workflow.service';
import { BriefingService } from '../src/modules/insights/briefing.service';
import { SearchService } from '../src/modules/insights/search.service';
import { addMembers, grantRole } from './members';

const db = drizzle(new PGlite(), { schema }) as unknown as Database;
const audit = new AuditService(db);
const workflow = new WorkflowService(db, audit);
const briefing = new BriefingService(db);
const search = new SearchService(db);

let tenantAId = '';
let tenantBId = '';
const initiator = randomUUID();
const approver = randomUUID();
let customerId = '';
let materialId = '';
const today = new Date().toISOString().slice(0, 10);
const thisMonth = today.slice(0, 7);
const lastMonthDate = new Date(Date.UTC(Number(thisMonth.slice(0, 4)), Number(thisMonth.slice(5)) - 2, 15));
const lastMonth = lastMonthDate.toISOString().slice(0, 10);
const lastMonthKey = lastMonth.slice(0, 7);

const allPermissions = Object.values(PERMISSIONS);

beforeAll(async () => {
  await db.execute(sql`set row_security = off`);
  await migrate(db as never, { migrationsFolder: path.resolve(__dirname, '../migrations') });
  const [tA] = await db.insert(schema.tenant).values({ tenantCode: 'INS', tenantName: '洞察租户A' }).returning();
  const [tB] = await db.insert(schema.tenant).values({ tenantCode: 'INSB', tenantName: '洞察租户B' }).returning();
  tenantAId = tA.id;
  tenantBId = tB.id;
  await addMembers(db, tenantAId, [initiator, approver]);
  const [c] = await db.insert(schema.customer).values({ tenantId: tenantAId, customerCode: 'INS-C1', customerName: '洞察客户甲' }).returning();
  customerId = c.id;
  const [c2] = await db.insert(schema.customer).values({ tenantId: tenantAId, customerCode: 'INS-C2', customerName: '洞察客户乙' }).returning();
  const [m] = await db.insert(schema.material).values({ tenantId: tenantAId, materialCode: 'INS-M1', materialName: '洞察物料', standardPrice: '10' }).returning();
  materialId = m.id;
  // 上月 1000（单客户），本月 300（80% 来自客户甲）→ 销售环比 -70%、客户集中 80%
  await db.insert(schema.salesOrder).values([
    { tenantId: tenantAId, documentNo: 'SO-INS-PREV', customerId, businessDate: lastMonth, status: 'COMPLETED', totalAmount: '1000.000000', taxAmount: '0' },
    { tenantId: tenantAId, documentNo: 'SO-INS-CUR-1', customerId, businessDate: today, status: 'APPROVED', totalAmount: '240.000000', taxAmount: '0' },
    { tenantId: tenantAId, documentNo: 'SO-INS-CUR-2', customerId: c2.id, businessDate: today, status: 'APPROVED', totalAmount: '60.000000', taxAmount: '0' },
    { tenantId: tenantAId, documentNo: 'SO-INS-DRAFT', customerId, businessDate: today, status: 'DRAFT', totalAmount: '9999.000000', taxAmount: '0' },
  ]);
  await db.insert(schema.supplier).values({ tenantId: tenantAId, supplierCode: 'INS-S1', supplierName: '洞察供应商' });

  const def = await workflow.createDefinition(tenantAId, initiator, {
    definitionCode: 'INS-FLOW', definitionName: '洞察审批', businessType: 'GENERAL',
    nodes: [{ key: 'mgr', name: '经理审批', type: 'APPROVAL', mode: 'ANY', assigneeIds: [approver] }] as never,
  }, {});
  await workflow.publishDefinition(tenantAId, initiator, def.id, {});
});

describe('全局搜索', () => {
  const actor = (permissions: string[], orgUnitId: string | null = null) => ({ tenantId: tenantAId, userId: initiator, permissions, orgUnitId });

  it('按关键字跨实体检索并按权限裁剪；转义通配符', async () => {
    const full = await search.search(actor(allPermissions), 'INS');
    const kinds = full.groups.map((g) => g.kind);
    expect(kinds).toEqual(expect.arrayContaining(['sales-order', 'customer', 'material', 'supplier']));
    expect(full.groups.find((g) => g.kind === 'sales-order')!.items.map((i) => i.title)).toContain('SO-INS-CUR-1');
    const salesHit = full.groups.find((g) => g.kind === 'sales-order')!.items.find((i) => i.title === 'SO-INS-CUR-1')!;
    expect(salesHit.link).toBe(`/sales/orders?detail=${salesHit.id}`);
    expect(full.groups.find((g) => g.kind === 'customer')!.items).toHaveLength(2);

    const salesOnly = await search.search(actor([PERMISSIONS.SALES_ORDER_VIEW]), 'INS');
    expect(salesOnly.groups.map((g) => g.kind)).toEqual(['sales-order']);

    const byName = await search.search(actor([PERMISSIONS.MASTERDATA_CUSTOMER_VIEW]), '客户甲');
    expect(byName.groups[0].items[0]).toMatchObject({ title: 'INS-C1 洞察客户甲', link: '/masterdata' });

    const escaped = await search.search(actor(allPermissions), '%');
    expect(escaped.groups.every((g) => g.items.every((i) => !i.title.includes('%')))).toBe(true);

    expect((await search.search(actor(allPermissions), '   ')).total).toBe(0);
  });

  it('待我审批只在有审批权限且任务分配给本人时出现；跨租户不可见', async () => {
    const def = (await workflow.listDefinitions(tenantAId, { page: 1, size: 50, keyword: 'INS-FLOW' })).items[0];
    await workflow.submitInstance(tenantAId, initiator, { definitionId: def.id, title: '洞察-采购申请-001' });
    const mine = await search.search({ tenantId: tenantAId, userId: approver, permissions: [PERMISSIONS.WORKFLOW_TASK_APPROVE], orgUnitId: null }, '采购申请');
    expect(mine.groups[0].kind).toBe('task');
    expect(mine.groups[0].items[0].title).toBe('洞察-采购申请-001');
    const notMine = await search.search({ tenantId: tenantAId, userId: initiator, permissions: [PERMISSIONS.WORKFLOW_TASK_APPROVE], orgUnitId: null }, '采购申请');
    expect(notMine.groups).toHaveLength(0);
    const other = await search.search({ tenantId: tenantBId, userId: approver, permissions: allPermissions, orgUnitId: null }, 'INS');
    expect(other.groups).toHaveLength(0);
  });
});

describe('经营简报', () => {
  it('环比按有效订单计算，识别下滑与客户集中；草稿不计入', async () => {
    const result = await briefing.build({ tenantId: tenantAId, userId: initiator, permissions: allPermissions, legalEntityId: null });
    expect(result.period).toBe(thisMonth);
    const sales = result.metrics.find((m) => m.label.startsWith('本月销售额'))!;
    expect(sales).toMatchObject({ current: '300', previous: '1000', changeRate: '-70.0' });
    expect(result.risks.some((r) => r.title === '销售额环比下滑')).toBe(true);
    expect(result.risks.some((r) => r.title.startsWith('客户集中：洞察客户甲'))).toBe(true);
    expect(result.summary).toContain('本月（2026-12）经营简报；本月销售额（未税） 300 CNY');
    expect(result.summary).toContain('风险');
  });

  it('无权限的指标不出现；上期无数据时环比为空', async () => {
    const limited = await briefing.build({ tenantId: tenantAId, userId: initiator, permissions: [PERMISSIONS.PURCHASE_ORDER_VIEW], legalEntityId: null });
    expect(limited.metrics).toHaveLength(1);
    expect(limited.metrics[0]).toMatchObject({ label: '本月采购额（未税）', current: '0', previous: null, changeRate: null });
    expect(limited.risks).toHaveLength(0);
    const none = await briefing.build({ tenantId: tenantAId, userId: initiator, permissions: [], legalEntityId: null });
    expect(none.metrics).toHaveLength(0);
    expect(none.summary).toContain('没有可汇总');
  });

  it('每日简报任务只通知有报表权限的成员', async () => {
    await grantRole(db, tenantAId, [approver], [PERMISSIONS.REPORT_DASHBOARD_VIEW]);
    const result = await briefing.pushDailyBriefings();
    expect(result.notified).toBeGreaterThanOrEqual(1);
    const notes = await db.select().from(schema.notification).where(sql`${schema.notification.type} = 'BRIEFING'`);
    expect(notes.length).toBeGreaterThanOrEqual(1);
    expect(notes[0].title).toBe(`【经营简报】${thisMonth}`);
  });
});

describe('批量审批', () => {
  it('校验：至少一条、最多 50 条、必须是 uuid', () => {
    expect(workflowBatchActionSchema.safeParse({ taskIds: [] }).success).toBe(false);
    expect(workflowBatchActionSchema.safeParse({ taskIds: ['not-a-uuid'] }).success).toBe(false);
    expect(workflowBatchActionSchema.safeParse({ taskIds: Array.from({ length: 51 }, () => randomUUID()) }).success).toBe(false);
    expect(workflowBatchActionSchema.safeParse({ taskIds: [randomUUID()], comment: '同意' }).success).toBe(true);
  });

  it('成功与失败分别统计；已处理/无权的任务失败但不影响其他任务', async () => {
    const def = (await workflow.listDefinitions(tenantAId, { page: 1, size: 50, keyword: 'INS-FLOW' })).items[0];
    const a = await workflow.submitInstance(tenantAId, initiator, { definitionId: def.id, title: '批量-A' });
    const b = await workflow.submitInstance(tenantAId, initiator, { definitionId: def.id, title: '批量-B' });
    const [stranger] = await db.select().from(schema.workflowTask).where(sql`${schema.workflowTask.instanceId} = ${a.instance.id}`);
    const already = await workflow.approveTask(tenantAId, approver, stranger.id, {}, {});
    expect(already.instance.status).toBe('APPROVED');

    const pendingB = (await workflow.listMyTasks(tenantAId, approver, { page: 1, size: 50 })).items.find((t) => t.instance.title === '批量-B')!;
    const [pendingA] = await db.select().from(schema.workflowTask).where(sql`${schema.workflowTask.instanceId} = ${a.instance.id} and ${schema.workflowTask.status} = 'APPROVED'`);
    const bogus = randomUUID();

    const result = await workflow.batchApproveTasks(tenantAId, approver, [pendingA.id, pendingB.id, bogus, pendingB.id], '批量通过', {});
    expect(result).toMatchObject({ succeeded: 1, failed: 2 });
    expect(result.items).toHaveLength(3);
    expect(result.items.find((i) => i.taskId === pendingB.id)).toMatchObject({ ok: true, businessNo: null });
    expect(result.items.find((i) => i.taskId === bogus)!.message).toContain('不存在');
    expect(result.items.find((i) => i.taskId === pendingA.id)!.ok).toBe(false);

    // 提交第三单，由发起人尝试批量审批（不是处理人）→ 失败，任务保持待处理
    const c = await workflow.submitInstance(tenantAId, initiator, { definitionId: def.id, title: '批量-C' });
    const pendingC = (await workflow.listMyTasks(tenantAId, approver, { page: 1, size: 50 })).items.find((t) => t.instance.title === '批量-C')!;
    const wrongActor = await workflow.batchApproveTasks(tenantAId, initiator, [pendingC.id], undefined, {});
    expect(wrongActor.succeeded).toBe(0);
    expect(wrongActor.items[0].message).toBeTruthy();
    expect((await workflow.listMyTasks(tenantAId, approver, { page: 1, size: 50 })).items.find((t) => t.id === pendingC.id)!.status).toBe('PENDING');
  });
});

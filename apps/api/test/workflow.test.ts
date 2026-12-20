import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { beforeAll, describe, expect, it } from 'vitest';
import type { Database } from '../src/db/client';
import * as schema from '../src/db/schema';
import { tenant } from '../src/db/schema';
import { WorkflowService } from '../src/modules/workflow/workflow.service';

import { addMembers } from './members';
import { AuditService } from '../src/modules/platform/audit.service';

const memDb = drizzle(new PGlite(), { schema });
const db = memDb as unknown as Database;
const service = new WorkflowService(db, new AuditService(db));

let tenantAId = '';
let tenantBId = '';

const initiator = randomUUID();
const approver1 = randomUUID();
const approver2 = randomUUID();
const approver3 = randomUUID();

const twoStepNodes = [
  { key: 'mgr', name: '部门经理审批', type: 'APPROVAL' as const, mode: 'ANY' as const, assigneeIds: [approver1, approver2] },
  { key: 'fin', name: '财务审批', type: 'APPROVAL' as const, mode: 'ALL' as const, assigneeIds: [approver1, approver2] },
];

async function createActiveDefinition(tenantId: string, code: string, nodes: unknown[]) {
  const created = await service.createDefinition(
    tenantId,
    initiator,
    {
      definitionCode: code,
      definitionName: `${code} 审批流`,
      businessType: 'GENERAL',
      nodes: nodes as never,
    },
    {},
  );
  await service.publishDefinition(tenantId, initiator, created.id, {});
  return created;
}

beforeAll(async () => {
  await memDb.execute(sql`set row_security = off`);
  await migrate(memDb, { migrationsFolder: path.resolve(__dirname, '../migrations') });
  const [tA] = await memDb.insert(tenant).values({ tenantCode: 'WFA', tenantName: '工作流租户A' }).returning();
  const [tB] = await memDb.insert(tenant).values({ tenantCode: 'WFB', tenantName: '工作流租户B' }).returning();
  tenantAId = tA.id;
  tenantBId = tB.id;
  await addMembers(db, tenantAId, [initiator, approver1, approver2, approver3]);
});

describe('工作流引擎', () => {
  it('创建定义（草稿）→ 发布 → ACTIVE', async () => {
    const created = await service.createDefinition(
      tenantAId,
      initiator,
      { definitionCode: 'WF-BASIC', definitionName: '基础审批', businessType: 'GENERAL', nodes: twoStepNodes as never },
      {},
    );
    expect(created.status).toBe('DRAFT');
    const published = await service.publishDefinition(tenantAId, initiator, created.id, {});
    expect(published.status).toBe('ACTIVE');
    expect(published.version.status).toBe('PUBLISHED');
    const detail = await service.getDefinitionDetail(tenantAId, created.id);
    expect(detail.versions.filter((v) => v.status === 'PUBLISHED')).toHaveLength(1);
  });

  it('提交 → 或签节点：一人同意即流转；会签节点：全部同意才通过', async () => {
    const detail = await service.submitInstance(tenantAId, initiator, {
      definitionId: (await service.listDefinitions(tenantAId, { page: 1, size: 50, keyword: 'WF-BASIC' })).items[0].id,
      title: '差旅报销申请',
      variables: { amount: 5000 },
    });
    expect(detail.instance.status).toBe('RUNNING');
    expect(detail.instance.currentNodeKey).toBe('mgr');
    expect(detail.tasks).toHaveLength(2);
    expect(detail.tasks.every((t) => t.status === 'PENDING')).toBe(true);

    // 或签：approver1 同意 → 其余同节点任务取消，进入财务会签节点
    const task1 = detail.tasks.find((t) => t.assigneeId === approver1)!;
    const afterFirst = await service.approveTask(tenantAId, approver1, task1.id, { comment: '同意' }, {});
    expect(afterFirst.instance.status).toBe('RUNNING');
    expect(afterFirst.instance.currentNodeKey).toBe('fin');
    expect(afterFirst.tasks.find((t) => t.id === task1.id)!.status).toBe('APPROVED');
    const cancelled = afterFirst.tasks.filter((t) => t.nodeKey === 'mgr' && t.assigneeId === approver2);
    expect(cancelled.every((t) => t.status === 'CANCELLED')).toBe(true);

    // 会签：一人同意仍在审批中，第二人同意后整单通过
    const finTasks = afterFirst.tasks.filter((t) => t.nodeKey === 'fin' && t.status === 'PENDING');
    expect(finTasks).toHaveLength(2);
    const afterSecond = await service.approveTask(tenantAId, approver1, finTasks.find(t => t.assigneeId === approver1)!.id, {}, {});
    expect(afterSecond.instance.status).toBe('RUNNING');
    const afterThird = await service.approveTask(tenantAId, approver2, finTasks.find(t => t.assigneeId === approver2)!.id, {}, {});
    expect(afterThird.instance.status).toBe('APPROVED');
    expect(afterThird.instance.completedAt).toBeTruthy();
  });

  it('驳回 → 实例 REJECTED，其余待办取消', async () => {
    const def = (await service.listDefinitions(tenantAId, { page: 1, size: 50, keyword: 'WF-BASIC' })).items[0];
    const detail = await service.submitInstance(tenantAId, initiator, { definitionId: def.id, title: '驳回测试' });
    const task = detail.tasks[0];
    const rejected = await service.rejectTask(tenantAId, task.assigneeId, task.id, { comment: '金额不符' }, {});
    expect(rejected.instance.status).toBe('REJECTED');
    expect(rejected.tasks.filter((t) => t.status === 'PENDING')).toHaveLength(0);
    expect(rejected.tasks.find((t) => t.id === task.id)!.status).toBe('REJECTED');
  });

  it('发起人可撤回；非发起人不可撤回', async () => {
    const def = (await service.listDefinitions(tenantAId, { page: 1, size: 50, keyword: 'WF-BASIC' })).items[0];
    const detail = await service.submitInstance(tenantAId, initiator, { definitionId: def.id, title: '撤回测试' });
    await expect(service.withdrawInstance(tenantAId, approver1, detail.instance.id, {}, {})).rejects.toMatchObject({
      status: 403,
    });
    const withdrawn = await service.withdrawInstance(tenantAId, initiator, detail.instance.id, { comment: '不报了' }, {});
    expect(withdrawn.instance.status).toBe('WITHDRAWN');
    expect(withdrawn.tasks.filter((t) => t.status === 'PENDING')).toHaveLength(0);
  });

  it('条件路由：金额未达门槛跳过审批节点', async () => {
    const condNodes = [
      {
        key: 'big',
        name: '大额审批',
        type: 'APPROVAL',
        mode: 'ANY',
        assigneeIds: [approver3],
        condition: { field: 'amount', op: 'gte', value: 10000 },
      },
      { key: 'fin', name: '财务审批', type: 'APPROVAL', mode: 'ANY', assigneeIds: [approver2] },
    ];
    const def = await createActiveDefinition(tenantAId, 'WF-COND', condNodes);
    const small = await service.submitInstance(tenantAId, initiator, {
      definitionId: def.id,
      title: '小额报销',
      variables: { amount: 500 },
    });
    expect(small.instance.currentNodeKey).toBe('fin');
    expect(small.tasks).toHaveLength(1);

    const big = await service.submitInstance(tenantAId, initiator, {
      definitionId: def.id,
      title: '大额报销',
      variables: { amount: 20000 },
    });
    expect(big.instance.currentNodeKey).toBe('big');
    expect(big.tasks.some((t) => t.assigneeId === approver3)).toBe(true);
  });

  it('待我审批列表只显示本人的待办', async () => {
    const mine = await service.listMyTasks(tenantAId, approver2, { page: 1, size: 50 });
    expect(mine.items.every((t) => t.status === 'PENDING')).toBe(true);
    expect(mine.items.length).toBeGreaterThan(0);
    const other = await service.listMyTasks(tenantAId, randomUUID(), { page: 1, size: 50 });
    expect(other.total).toBe(0);
  });

  it('租户隔离：B 租户看不到 A 的定义与实例', async () => {
    const defs = await service.listDefinitions(tenantBId, { page: 1, size: 50 });
    expect(defs.total).toBe(0);
    const def = (await service.listDefinitions(tenantAId, { page: 1, size: 50, keyword: 'WF-BASIC' })).items[0];
    await expect(
      service.submitInstance(tenantBId, initiator, { definitionId: def.id, title: '越权提交' }),
    ).rejects.toMatchObject({ status: 404 });
  });
});

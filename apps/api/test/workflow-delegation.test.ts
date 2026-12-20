import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { beforeAll, describe, expect, it } from 'vitest';
import * as schema from '../src/db/schema';
import type { Database } from '../src/db/client';
import { AuditService } from '../src/modules/platform/audit.service';
import { WorkflowService } from '../src/modules/workflow/workflow.service';
import { addMembers } from './members';

const memDb = drizzle(new PGlite(), { schema });
const db = memDb as unknown as Database;
const service = new WorkflowService(db, new AuditService(db));

let tenantAId = '';
const initiator = randomUUID();
const delegator = randomUUID();
const delegate = randomUUID();
const outsider = randomUUID();
let definitionId = '';

beforeAll(async () => {
  await memDb.execute(sql`set row_security = off`);
  await migrate(memDb, { migrationsFolder: path.resolve(__dirname, '../migrations') });
  const [tA] = await memDb.insert(schema.tenant).values({ tenantCode: 'DLGA', tenantName: '委托租户A' }).returning();
  tenantAId = tA.id;
  await addMembers(db, tenantAId, [initiator, delegator, delegate, outsider]);
  const def = await service.createDefinition(
    tenantAId,
    initiator,
    {
      definitionCode: 'WF-DLG', definitionName: '委托审批流', businessType: 'GENERAL',
      nodes: [{ key: 'mgr', name: '经理审批', type: 'APPROVAL', mode: 'ANY', assigneeIds: [delegator] }] as never,
    },
    {},
  );
  await service.publishDefinition(tenantAId, initiator, def.id, {});
  definitionId = def.id;
});

function window(hoursFrom: number, hoursTo: number) {
  const now = Date.now();
  return { startAt: new Date(now + hoursFrom * 3600 * 1000).toISOString(), endAt: new Date(now + hoursTo * 3600 * 1000).toISOString() };
}

describe('工作流委托与代审', () => {
  it('创建委托后受托人可见并可代审，任务保持原处理人归属', async () => {
    const delegation = await service.createDelegation(tenantAId, delegator, { delegateId: delegate, ...window(-1, 24) }, {});
    expect(delegation.status).toBe('ACTIVE');
    expect(delegation.effective).toBe(true);

    const detail = await service.submitInstance(tenantAId, initiator, { definitionId, title: '委托测试单' });
    const task = detail.tasks[0];
    expect(task.assigneeId).toBe(delegator);

    const myTasks = await service.listMyTasks(tenantAId, delegate, { page: 1, size: 20 });
    const delegatedTask = myTasks.items.find((t) => t.id === task.id)!;
    expect(delegatedTask.delegatedFrom).toBe(delegator);
    expect(delegatedTask.delegatedFromName).toBe(delegator);
    expect((await service.getMySummary(tenantAId, delegate)).delegatedTaskCount).toBe(1);

    const visible = await service.getInstanceDetail(tenantAId, detail.instance.id, { userId: delegate, permissions: [] });
    expect(visible.instance.id).toBe(detail.instance.id);

    const after = await service.approveTask(tenantAId, delegate, task.id, { comment: '代审通过' }, {});
    expect(after.instance.status).toBe('APPROVED');
    expect(after.tasks.find((t) => t.id === task.id)!.assigneeId).toBe(delegator);
    expect(after.tasks.find((t) => t.id === task.id)!.status).toBe('APPROVED');
    expect(after.actions.some((a) => a.taskId === task.id && a.actorId === delegate)).toBe(true);

    const listed = await service.listDelegations(tenantAId, delegator);
    expect(listed.items.some((d) => d.id === delegation.id && d.delegateName === delegate)).toBe(true);
  });

  it('无有效委托时受托人不可见、不可审批', async () => {
    const detail = await service.submitInstance(tenantAId, initiator, { definitionId, title: '无委托测试单' });
    const task = detail.tasks[0];
    await expect(
      service.getInstanceDetail(tenantAId, detail.instance.id, { userId: outsider, permissions: [] }),
    ).rejects.toMatchObject({ status: 403 });
    await expect(service.approveTask(tenantAId, outsider, task.id, {}, {})).rejects.toMatchObject({ status: 403 });
    expect((await service.listMyTasks(tenantAId, outsider, { page: 1, size: 20 })).items.some((t) => t.id === task.id)).toBe(false);
  });

  it('委托创建校验：不能委托自己、受托人须为成员、时间重叠冲突', async () => {
    await expect(
      service.createDelegation(tenantAId, delegator, { delegateId: delegator, ...window(1, 5) }, {}),
    ).rejects.toMatchObject({ status: 400 });
    await expect(
      service.createDelegation(tenantAId, delegator, { delegateId: randomUUID(), ...window(1, 5) }, {}),
    ).rejects.toMatchObject({ status: 400 });
    await expect(
      service.createDelegation(tenantAId, delegator, { delegateId: outsider, startAt: new Date(Date.now() + 7200e3).toISOString(), endAt: new Date(Date.now() + 3600e3).toISOString() }, {}),
    ).rejects.toMatchObject({ status: 400 });
    await service.createDelegation(tenantAId, delegator, { delegateId: outsider, ...window(48, 60) }, {});
    await expect(
      service.createDelegation(tenantAId, delegator, { delegateId: delegate, ...window(50, 70) }, {}),
    ).rejects.toMatchObject({ status: 409 });
  });

  it('撤销委托后受托人失效；无关人员不可撤销', async () => {
    const delegation = await service.createDelegation(tenantAId, delegator, { delegateId: outsider, ...window(80, 90) }, {});
    await expect(service.revokeDelegation(tenantAId, delegate, delegation.id, {})).rejects.toMatchObject({ status: 404 });
    const revoked = await service.revokeDelegation(tenantAId, delegator, delegation.id, {});
    expect(revoked.status).toBe('REVOKED');
    expect(revoked.effective).toBe(false);
    await expect(service.revokeDelegation(tenantAId, delegator, delegation.id, {})).rejects.toMatchObject({ status: 400 });

    // 生效中的委托被撤销后，受托人不再看到/处理新任务
    const list = await service.listDelegations(tenantAId, delegate);
    const active = list.items.find((d) => d.effective && d.delegateId === delegate)!;
    await service.revokeDelegation(tenantAId, delegator, active.id, {});
    const detail = await service.submitInstance(tenantAId, initiator, { definitionId, title: '撤销后测试单' });
    const task = detail.tasks[0];
    expect((await service.listMyTasks(tenantAId, delegate, { page: 1, size: 20 })).items.some((t) => t.id === task.id)).toBe(false);
    await expect(service.approveTask(tenantAId, delegate, task.id, {}, {})).rejects.toMatchObject({ status: 403 });
  });
});

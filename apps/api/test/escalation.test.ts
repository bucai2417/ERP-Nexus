import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { and, eq, sql } from 'drizzle-orm';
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
const assigneeA = randomUUID();
const assigneeB = randomUUID();
const delegate = randomUUID();

async function makeDefinition(code: string, nodes: unknown[]) {
  const def = await service.createDefinition(
    tenantAId,
    initiator,
    { definitionCode: code, definitionName: `${code} 流程`, businessType: 'GENERAL', nodes: nodes as never },
    {},
  );
  await service.publishDefinition(tenantAId, initiator, def.id, {});
  return def.id;
}

async function backdate(taskId: string, hours: number) {
  await db
    .update(schema.workflowTask)
    .set({ createdAt: new Date(Date.now() - hours * 3600 * 1000) })
    .where(eq(schema.workflowTask.id, taskId));
}

beforeAll(async () => {
  await memDb.execute(sql`set row_security = off`);
  await migrate(memDb, { migrationsFolder: path.resolve(__dirname, '../migrations') });
  const [tA] = await memDb.insert(schema.tenant).values({ tenantCode: 'ESCA', tenantName: '转办租户A' }).returning();
  tenantAId = tA.id;
  await addMembers(db, tenantAId, [initiator, assigneeA, assigneeB, delegate]);
});

describe('审批超时自动转办', () => {
  it('或签节点超时自动转交给其他有权限成员，新处理人可审批，重复执行幂等', async () => {
    const defId = await makeDefinition('WF-ESC-ANY', [
      { key: 'mgr', name: '经理审批', type: 'APPROVAL', mode: 'ANY', assigneeIds: [assigneeA] },
    ]);
    const detail = await service.submitInstance(tenantAId, initiator, { definitionId: defId, title: '超时转办测试单' });
    const task = detail.tasks[0];
    expect(task.assigneeId).toBe(assigneeA);
    await backdate(task.id, 30);

    const first = await service.escalateOverdue(tenantAId, null, 24);
    expect(first.escalated).toBe(1);
    expect(first.reminded).toBe(0);

    const moved = await db.select().from(schema.workflowTask).where(eq(schema.workflowTask.id, task.id));
    expect(moved[0].assigneeId).not.toBe(assigneeA);
    expect([assigneeB, delegate]).toContain(moved[0].assigneeId);
    const newAssignee = moved[0].assigneeId;

    const notices = await db
      .select()
      .from(schema.notification)
      .where(and(eq(schema.notification.tenantId, tenantAId), eq(schema.notification.type, 'APPROVAL_ESCALATED')));
    expect(notices.some((n) => n.userId === newAssignee)).toBe(true);

    const actions = await db
      .select()
      .from(schema.workflowTaskAction)
      .where(and(eq(schema.workflowTaskAction.taskId, task.id), eq(schema.workflowTaskAction.action, 'TRANSFER')));
    expect(actions).toHaveLength(1);

    const again = await service.escalateOverdue(tenantAId, null, 24);
    expect(again.escalated).toBe(0);
    expect(again.skipped).toBeGreaterThanOrEqual(1);

    const after = await service.approveTask(tenantAId, newAssignee, task.id, { comment: '转办后通过' }, {});
    expect(after.instance.status).toBe('APPROVED');
  });

  it('存在生效委托时提醒受托人；会签节点不自动转办只提醒', async () => {
    const defId = await makeDefinition('WF-ESC-ALL', [
      { key: 'fin', name: '财务会签', type: 'APPROVAL', mode: 'ALL', assigneeIds: [assigneeA, assigneeB] },
    ]);
    const detail = await service.submitInstance(tenantAId, initiator, { definitionId: defId, title: '会签超时单' });
    for (const t of detail.tasks) await backdate(t.id, 30);

    const result = await service.escalateOverdue(tenantAId, null, 24);
    expect(result.escalated).toBe(0);
    expect(result.reminded).toBe(2);
    const updated = await db.select().from(schema.workflowTask).where(eq(schema.workflowTask.instanceId, detail.instance.id));
    for (const t of updated) {
      expect(t.assigneeId === assigneeA || t.assigneeId === assigneeB).toBe(true);
    }
    const reminders = await db
      .select()
      .from(schema.notification)
      .where(and(eq(schema.notification.tenantId, tenantAId), eq(schema.notification.type, 'APPROVAL_REMIND')));
    expect(reminders.length).toBeGreaterThanOrEqual(2);

    // 幂等：再次运行不再提醒
    const again = await service.escalateOverdue(tenantAId, null, 24);
    expect(again.reminded).toBe(0);
    expect(again.skipped).toBeGreaterThanOrEqual(2);
  });

  it('委托生效时提醒受托人而非转办', async () => {
    const defId = await makeDefinition('WF-ESC-DLG', [
      { key: 'mgr', name: '经理审批', type: 'APPROVAL', mode: 'ANY', assigneeIds: [assigneeA] },
    ]);
    const now = Date.now();
    await service.createDelegation(
      tenantAId,
      assigneeA,
      { delegateId: delegate, startAt: new Date(now - 3600e3).toISOString(), endAt: new Date(now + 24 * 3600e3).toISOString() },
      {},
    );
    const detail = await service.submitInstance(tenantAId, initiator, { definitionId: defId, title: '委托超时单' });
    const task = detail.tasks[0];
    await backdate(task.id, 30);

    const result = await service.escalateOverdue(tenantAId, null, 24);
    expect(result.reminded).toBeGreaterThanOrEqual(1);
    const after = await db.select().from(schema.workflowTask).where(eq(schema.workflowTask.id, task.id));
    expect(after[0].assigneeId).toBe(assigneeA);
    const notices = await db
      .select()
      .from(schema.notification)
      .where(and(eq(schema.notification.tenantId, tenantAId), eq(schema.notification.userId, delegate)));
    expect(notices.some((n) => n.title.includes('受托处理'))).toBe(true);
  });
});

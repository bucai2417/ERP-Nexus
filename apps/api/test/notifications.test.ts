import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { beforeAll, describe, expect, it } from 'vitest';
import { PERMISSIONS as P } from '@nexus/shared';
import * as schema from '../src/db/schema';
import type { Database } from '../src/db/client';
import { addMembers } from './members';
import { AuditService } from '../src/modules/platform/audit.service';
import { NotificationService } from '../src/modules/platform/notification.service';
import { WorkflowService } from '../src/modules/workflow/workflow.service';

const db = drizzle(new PGlite(), { schema }) as unknown as Database;
const audit = new AuditService(db);
const workflow = new WorkflowService(db, audit);
const notifications = new NotificationService(db);
const initiator = randomUUID();
const approver = randomUUID();
let tenantId = '';

beforeAll(async () => {
  await db.execute(sql`set row_security = off`);
  await migrate(db as never, { migrationsFolder: path.resolve(__dirname, '../migrations') });
  const [t] = await db.insert(schema.tenant).values({ tenantCode: 'NTF', tenantName: '通知租户' }).returning();
  tenantId = t.id;
  await addMembers(db, tenantId, [initiator, approver], [P.WORKFLOW_TASK_APPROVE]);
});

describe('通知中心：审批任务与结果', () => {
  it('派单通知审批人，未读计数、已读、审批结果通知发起人', async () => {
    const def = await workflow.createDefinition(tenantId, initiator, {
      definitionCode: 'WF-NOTIFY', definitionName: '通知测试流程', businessType: 'GENERAL',
      nodes: [{ key: 'mgr', name: '经理审批', type: 'APPROVAL', mode: 'ANY', assigneeIds: [approver] }],
    } as never, {});
    await workflow.publishDefinition(tenantId, initiator, def.id, {});
    const detail = await workflow.submitInstance(tenantId, initiator, { definitionId: def.id, title: '通知测试申请' }, {});

    const inbox = await notifications.list(tenantId, approver, { page: 1, size: 20 });
    expect(inbox.total).toBe(1);
    expect(inbox.items[0].type).toBe('APPROVAL_TASK');
    expect(inbox.items[0].title).toContain('待审批');
    expect((await notifications.unreadCount(tenantId, approver)).count).toBe(1);

    await notifications.markRead(tenantId, approver, inbox.items[0].id);
    expect((await notifications.unreadCount(tenantId, approver)).count).toBe(0);

    const task = (await workflow.listMyTasks(tenantId, approver, { page: 1, size: 20 })).items.find(
      (t) => t.instanceId === detail.instance.id,
    )!;
    await workflow.approveTask(tenantId, approver, task.id, {}, {});
    const initiatorInbox = await notifications.list(tenantId, initiator, { page: 1, size: 20 });
    expect(initiatorInbox.total).toBe(1);
    expect(initiatorInbox.items[0].type).toBe('APPROVAL_RESULT');
    expect(initiatorInbox.items[0].title).toContain('审批通过');

    await notifications.markAllRead(tenantId, initiator);
    expect((await notifications.unreadCount(tenantId, initiator)).count).toBe(0);
    expect((await notifications.list(tenantId, randomUUID(), { page: 1, size: 20 })).total).toBe(0);
  });
});

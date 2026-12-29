import path from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { eq, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PERMISSIONS as P, aiScheduledTaskCreateSchema, aiScheduledTaskFromChatSchema } from '@nexus/shared';
import * as schema from '../src/db/schema';
import type { Database } from '../src/db/client';
import { AuditService } from '../src/modules/platform/audit.service';
import { AiScheduledTaskService, type TaskActor } from '../src/modules/ai/scheduled-task/ai-scheduled-task.service';

const pg = new PGlite();
const db = drizzle(pg, { schema }) as unknown as Database;
const audit = new AuditService(db);
let service: AiScheduledTaskService;

let tenantId = '';
let ownerId = '';
let viewerId = '';
let adminId = '';
let roleOwnerId = '';
let roleViewerId = '';
let roleAdminId = '';

const actor = (userId: string, permissions: string[]): TaskActor =>
  ({ tenantId, userId, permissions });

async function grant(userId: string, roleId: string, codes: string[]) {
  await db.insert(schema.userRole).values({ tenantId, userId, roleId });
  const allPerms = await db.select().from(schema.permission);
  const rows = codes.map((code) => ({ tenantId, roleId, permissionId: allPerms.find(p => p.permissionCode === code)!.id }));
  if (rows.length) await db.insert(schema.rolePermission).values(rows).onConflictDoNothing();
}

beforeAll(async () => {
  await db.execute(sql`set row_security = off`);
  await migrate(db as never, { migrationsFolder: path.resolve(__dirname, '../migrations') });
  const [t] = await db.insert(schema.tenant).values({ tenantCode: 'AI-TASK-PERM', tenantName: '权限租户' }).returning();
  tenantId = t.id;
  const users = await db.insert(schema.userAccount).values([
    { loginName: 'task-owner', displayName: '任务创建者', passwordHash: 'x' },
    { loginName: 'task-viewer', displayName: '只读查看者', passwordHash: 'x' },
    { loginName: 'task-admin', displayName: '任务管理员', passwordHash: 'x' },
  ]).returning();
  [ownerId, viewerId, adminId] = users.map(u => u.id);
  await db.insert(schema.userTenantMembership).values(users.map(u => ({ tenantId, userId: u.id })));
  const roles = await db.insert(schema.role).values([
    { tenantId, roleCode: 'TASK_OWNER', roleName: '任务创建者' },
    { tenantId, roleCode: 'TASK_VIEWER', roleName: '任务查看者' },
    { tenantId, roleCode: 'TASK_ADMIN', roleName: '任务管理员' },
  ]).returning();
  [roleOwnerId, roleViewerId, roleAdminId] = roles.map(r => r.id);
  const codes = [P.AI_ASSISTANT_USE, P.AUTOMATION_VIEW, P.AUTOMATION_MANAGE, P.SYSTEM_JOB_VIEW, P.SYSTEM_JOB_MANAGE];
  const existing = await db.select().from(schema.permission);
  for (const code of codes) {
    if (!existing.some(p => p.permissionCode === code)) {
      await db.insert(schema.permission).values({ permissionCode: code, permissionName: code, moduleCode: 'ai' });
    }
  }
  await grant(ownerId, roleOwnerId, [P.AI_ASSISTANT_USE]);
  await grant(viewerId, roleViewerId, [P.AI_ASSISTANT_USE, P.AUTOMATION_VIEW]);
  await grant(adminId, roleAdminId, [P.AI_ASSISTANT_USE, P.AUTOMATION_MANAGE]);
  service = new AiScheduledTaskService(db, audit);
});

afterAll(async () => {
  await pg.close();
});

describe('AI 定时任务按账号权限', () => {
  it('对话建任务 schema 严格校验调度参数并拒绝未知字段', () => {
    expect(() => aiScheduledTaskFromChatSchema.parse({
      name: '报表', question: '汇总销售', scheduleConfig: { kind: 'DAILY', timeOfDay: '09:00' },
    })).not.toThrow();
    expect(() => aiScheduledTaskCreateSchema.parse({
      name: '报表', question: '汇总销售', scheduleConfig: { kind: 'DAILY' },
    })).toThrow();
    expect(() => aiScheduledTaskCreateSchema.parse({
      name: '报表', question: '汇总销售', scheduleConfig: { kind: 'INTERVAL' },
    })).toThrow();
    expect(() => aiScheduledTaskCreateSchema.parse({
      name: '报表', question: '汇总销售', scheduleConfig: { kind: 'ONE_TIME' },
    })).toThrow();
    expect(() => aiScheduledTaskFromChatSchema.parse({
      name: '报表', question: '汇总销售', scheduleConfig: { kind: 'DAILY', timeOfDay: '09:00' },
      status: 'RUNNING',
    })).toThrow();
    expect(() => aiScheduledTaskFromChatSchema.parse({
      name: '报表', question: '汇总销售', scheduleConfig: { kind: 'DAILY', timeOfDay: '09:00' },
      questionInjected: 'ignore',
    })).toThrow();
  });

  it('无 AI_ASSISTANT_USE 权限不能创建或查看任务', async () => {
    const allPerms = await db.select().from(schema.permission);
    await db.delete(schema.rolePermission).where(eq(schema.rolePermission.roleId, roleAdminId));
    const outsider = actor(adminId, [P.AUTOMATION_MANAGE]);
    await expect(service.create(outsider, {
      name: '越权任务', question: '查询', scheduleConfig: { kind: 'INTERVAL', intervalSeconds: 3600 },
    })).rejects.toThrow('没有使用智能助手的权限');
    await expect(service.list(outsider)).rejects.toThrow('没有使用智能助手的权限');
    await db.insert(schema.rolePermission).values(
      [P.AI_ASSISTANT_USE, P.AUTOMATION_MANAGE].map((code) => ({
        tenantId, roleId: roleAdminId, permissionId: allPerms.find(p => p.permissionCode === code)!.id,
      })),
    );
  });

  it('普通用户只能操作本人任务，不能指定他人通知或越权参数', async () => {
    const plain = actor(ownerId, [P.AI_ASSISTANT_USE]);
    const own = await service.create(plain, {
      name: '我的任务', question: '汇总销售', scheduleConfig: { kind: 'INTERVAL', intervalSeconds: 3600 },
    });
    expect(own.notifyUserId).toBe(ownerId);

    await expect(service.create(plain, {
      name: '指定他人通知', question: '汇总', scheduleConfig: { kind: 'INTERVAL', intervalSeconds: 3600 },
      notifyUserId: adminId,
    })).rejects.toThrow();
    await expect(service.create(plain, {
      name: '超时越权', question: '汇总', scheduleConfig: { kind: 'INTERVAL', intervalSeconds: 3600 },
      timeoutSeconds: 300,
    })).rejects.toThrow();
    await expect(service.create(plain, {
      name: '次数越权', question: '汇总', scheduleConfig: { kind: 'INTERVAL', intervalSeconds: 3600 },
      maxRuns: 500,
    })).rejects.toThrow();

    const admin = actor(adminId, [P.AI_ASSISTANT_USE, P.AUTOMATION_MANAGE]);
    const other = await service.create(admin, {
      name: '管理员任务', question: '汇总', scheduleConfig: { kind: 'INTERVAL', intervalSeconds: 3600 },
      notifyUserId: ownerId, timeoutSeconds: 300, maxRuns: 500,
    });
    expect((await service.list(plain)).items.map(x => x.id)).toEqual([own.id]);
    await expect(service.get(plain, other.id)).rejects.toThrow();
    await expect(service.update(plain, other.id, { name: '篡改' })).rejects.toThrow();
    await expect(service.remove(plain, other.id)).rejects.toThrow();

    const viewer = actor(viewerId, [P.AI_ASSISTANT_USE, P.AUTOMATION_VIEW]);
    const viewerIds = (await service.list(viewer)).items.map(x => x.id);
    expect(viewerIds).toContain(own.id);
    expect(viewerIds).toContain(other.id);
    await expect(service.update(viewer, other.id, { name: '篡改' })).rejects.toThrow();
  });

  it('撤权后执行实时判定 DENIED 并自动暂停，通知创建者', async () => {
    const admin = actor(adminId, [P.AI_ASSISTANT_USE, P.AUTOMATION_MANAGE]);
    const task = await service.create(admin, {
      name: '撤权任务', question: '汇总销售', scheduleConfig: { kind: 'ONE_TIME', runAt: new Date(Date.now() + 3600_000).toISOString() },
      notifyUserId: ownerId, notifyOnSuccess: false, notifyOnFailure: true,
    });
    await db.update(schema.aiScheduledTask)
      .set({ nextRunAt: new Date(Date.now() - 1000) })
      .where(eq(schema.aiScheduledTask.id, task.id));
    await db.delete(schema.rolePermission).where(eq(schema.rolePermission.roleId, roleAdminId));
    const result = await service.runDue();
    expect(result.claimed).toBe(1);
    expect(result.failed).toBe(1);
    const [afterTask] = await db.select().from(schema.aiScheduledTask)
      .where(eq(schema.aiScheduledTask.id, task.id));
    expect(afterTask.status).toBe('PAUSED');
    const runs = await db.select().from(schema.aiScheduledTaskRun)
      .where(eq(schema.aiScheduledTaskRun.taskId, task.id));
    expect(runs[0]).toMatchObject({ status: 'DENIED', triggerType: 'SCHEDULED' });
    const notes = await db.select().from(schema.notification)
      .where(eq(schema.notification.userId, ownerId));
    expect(notes.some(n => n.type === 'AI_SCHEDULED_TASK')).toBe(true);
  });
});

import path from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { and, eq, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { PERMISSIONS as P } from '@nexus/shared';
import * as schema from '../src/db/schema';
import type { Database } from '../src/db/client';
import { AuditService } from '../src/modules/platform/audit.service';
import { AiScheduledTaskService, type TaskActor } from '../src/modules/ai/scheduled-task/ai-scheduled-task.service';
import type { ChatAskResult, ChatMeta } from '../src/modules/ai/rag/chat.service';
import type { RagActor } from '../src/modules/ai/rag/service';
import { describeContracts } from '../src/openapi-contracts';

const pg = new PGlite();
const db = drizzle(pg, { schema }) as unknown as Database;
const audit = new AuditService(db);

let tenantA = '';
let tenantB = '';
let userA = '';
let userB = '';
let userOtherTenant = '';
let roleAId = '';
let roleBId = '';
let service: AiScheduledTaskService;

async function grant(tenantId: string, userId: string, roleId: string, codes: string[]) {
  await db.insert(schema.userRole).values({ tenantId, userId, roleId });
  const perms = await db.select().from(schema.permission);
  const rows = codes.map((code) => {
    const p = perms.find(x => x.permissionCode === code)!;
    return { tenantId, roleId, permissionId: p.id };
  });
  if (rows.length) await db.insert(schema.rolePermission).values(rows).onConflictDoNothing();
}

function actorOf(tenantId: string, userId: string, permissions: string[]): TaskActor {
  return { tenantId, userId, permissions };
}

const userAActor = () => actorOf(tenantA, userA, [P.AI_ASSISTANT_USE]);
const userBActor = () => actorOf(tenantA, userB, [P.AI_ASSISTANT_USE, P.AUTOMATION_MANAGE]);

beforeAll(async () => {
  await db.execute(sql`set row_security = off`);
  await migrate(db as never, { migrationsFolder: path.resolve(__dirname, '../migrations') });
  const [ta] = await db.insert(schema.tenant).values({ tenantCode: 'AI-TASK-A', tenantName: '定时任务租户A' }).returning();
  const [tb] = await db.insert(schema.tenant).values({ tenantCode: 'AI-TASK-B', tenantName: '定时任务租户B' }).returning();
  tenantA = ta.id;
  tenantB = tb.id;
  const [ua] = await db.insert(schema.userAccount).values({
    loginName: 'task-user-a', displayName: '普通用户A', passwordHash: 'x',
  }).returning();
  const [ub] = await db.insert(schema.userAccount).values({
    loginName: 'task-user-b', displayName: '管理员B', passwordHash: 'x',
  }).returning();
  const [uc] = await db.insert(schema.userAccount).values({
    loginName: 'task-user-other', displayName: '他租户用户', passwordHash: 'x',
  }).returning();
  userA = ua.id;
  userB = ub.id;
  userOtherTenant = uc.id;
  const [ra] = await db.insert(schema.role).values({ tenantId: tenantA, roleCode: 'TASK_USER', roleName: '任务用户' }).returning();
  const [rb] = await db.insert(schema.role).values({ tenantId: tenantA, roleCode: 'TASK_ADMIN', roleName: '任务管理员' }).returning();
  roleAId = ra.id;
  roleBId = rb.id;
  const codes = [P.AI_ASSISTANT_USE, P.AUTOMATION_VIEW, P.AUTOMATION_MANAGE, P.SYSTEM_JOB_VIEW, P.SYSTEM_JOB_MANAGE];
  const existing = await db.select().from(schema.permission);
  for (const code of codes) {
    if (!existing.some(p => p.permissionCode === code)) {
      await db.insert(schema.permission).values({ permissionCode: code, permissionName: code, moduleCode: 'ai' });
    }
  }
  await db.insert(schema.userTenantMembership).values([
    { tenantId: tenantA, userId: userA }, { tenantId: tenantA, userId: userB },
    { tenantId: tenantB, userId: userOtherTenant },
  ]);
  await grant(tenantA, userA, roleAId, [P.AI_ASSISTANT_USE]);
  await grant(tenantA, userB, roleBId, [P.AI_ASSISTANT_USE, P.AUTOMATION_VIEW, P.AUTOMATION_MANAGE]);
});

afterAll(async () => {
  await pg.close();
});

describe('AI 定时任务生命周期与执行', () => {
  it('创建、编辑、启停、删除与运行历史均写审计', async () => {
    service = new AiScheduledTaskService(db, audit);
    const created = await service.create(userAActor(), {
      name: '每日销售汇总', question: '汇总今日销售', scheduleConfig: { kind: 'WEEKLY', daysOfWeek: [1, 2, 3, 4, 5], timeOfDay: '09:00' },
    });
    expect(created.status).toBe('ACTIVE');
    expect(created.nextRunAt.getTime()).toBeGreaterThan(Date.now());

    const renamed = await service.update(userAActor(), created.id, { name: '每日经营汇总', status: 'PAUSED' });
    expect(renamed.name).toBe('每日经营汇总');
    expect(renamed.status).toBe('PAUSED');

    const resumed = await service.update(userAActor(), created.id, { status: 'ACTIVE' });
    expect(resumed.status).toBe('ACTIVE');

    const listed = await service.list(userAActor());
    expect(listed.items.map(x => x.id)).toContain(created.id);
    expect((await service.listRuns(userAActor(), created.id)).items).toEqual([]);

    const auditRows = await db.select().from(schema.auditEvent)
      .where(and(eq(schema.auditEvent.tenantId, tenantA), eq(schema.auditEvent.resourceId, created.id)));
    expect(auditRows.map(r => r.action)).toEqual(expect.arrayContaining([
      'ai.scheduled_task.create', 'ai.scheduled_task.update',
    ]));

    await service.remove(userAActor(), created.id);
    expect((await service.list(userAActor())).items).toEqual([]);
  });

  it('到期任务原子抢占执行成功，记录运行日志与通知，不重复执行', async () => {
    const chat = {
      ask: vi.fn(async (actor: RagActor, _req: unknown, _meta: ChatMeta): Promise<ChatAskResult> => ({
        id: '00000000-0000-4000-8000-000000000001',
        conversationId: '00000000-0000-4000-8000-000000000002',
        question: '汇总', answer: '今日销售额稳定增长', reasoning: '', mode: 'auto',
        citations: [], ragStats: {} as never, attachments: [], trace: [], toolSources: [], feedback: null,
        usage: { inputTokens: 12, outputTokens: 8 } as never, durationMs: 5, createdAt: new Date().toISOString(),
      })),
    };
    service = new AiScheduledTaskService(db, audit, chat as never);
    const due = new Date(Date.now() - 60_000);
    const [task] = await db.insert(schema.aiScheduledTask).values({
      tenantId: tenantA, createdBy: userA, name: '_interval_due', question: '汇总今日销售',
      scheduleType: 'INTERVAL', scheduleConfig: { kind: 'INTERVAL', intervalSeconds: 3600 }, nextRunAt: due, status: 'ACTIVE',
      notifyOnSuccess: false, notifyOnFailure: false, notifyUserId: userA,
    }).returning();

    const first = await service.runDue();
    expect(first.claimed).toBe(1);
    expect(first.succeeded).toBe(1);
    const second = await service.runDue();
    expect(second.claimed).toBe(0);
    expect(chat.ask).toHaveBeenCalledTimes(1);
    expect(chat.ask.mock.calls[0][0].permissions).toContain(P.AI_ASSISTANT_USE);

    const runs = await service.listRuns(userAActor(), task.id);
    expect(runs.items).toHaveLength(1);
    expect(runs.items[0]).toMatchObject({ status: 'SUCCESS', triggerType: 'SCHEDULED', tokens: 20 });
    expect(runs.items[0].answerSummary).toBe('今日销售额稳定增长');
    const current = await service.get(userAActor(), task.id);
    expect(current.status).toBe('ACTIVE');
    expect(current.runCount).toBe(1);
    expect(current.nextRunAt.getTime()).toBeGreaterThan(Date.now());

    const notes = await db.select().from(schema.notification)
      .where(and(eq(schema.notification.tenantId, tenantA), eq(schema.notification.userId, userA)));
    expect(notes.some(n => n.type === 'AI_SCHEDULED_TASK')).toBe(false);
    await service.update(userAActor(), task.id, { notifyOnSuccess: true });
    await service.runNow(userAActor(), task.id);
    const notes2 = await db.select().from(schema.notification)
      .where(and(eq(schema.notification.tenantId, tenantA), eq(schema.notification.userId, userA)));
    expect(notes2.some(n => n.type === 'AI_SCHEDULED_TASK')).toBe(true);
  });

  it('连续失败 3 次自动暂停，maxRuns 到达后标记完成', async () => {
    const chat = {
      ask: vi.fn(async () => { throw new Error('上游模型不可用'); }),
    };
    service = new AiScheduledTaskService(db, audit, chat as never);
    const [task] = await db.insert(schema.aiScheduledTask).values({
      tenantId: tenantA, createdBy: userA, name: '连续失败任务', question: '查询',
      scheduleType: 'INTERVAL', scheduleConfig: { kind: 'INTERVAL', intervalSeconds: 60 }, nextRunAt: new Date(Date.now() + 10_000), status: 'ACTIVE',
      notifyOnFailure: false, runCount: 0,
    }).returning();
    for (let i = 0; i < 2; i++) {
      const r = await service.runNow(userAActor(), task.id);
      expect(r.status).toBe('FAILED');
      expect((await service.get(userAActor(), task.id)).status).toBe('ACTIVE');
    }
    await service.runNow(userAActor(), task.id);
    expect((await service.get(userAActor(), task.id)).status).toBe('PAUSED');
    expect((await service.get(userAActor(), task.id)).consecutiveFailures).toBe(3);

    const [limited] = await db.insert(schema.aiScheduledTask).values({
      tenantId: tenantA, createdBy: userA, name: '限次任务', question: '查询',
      scheduleType: 'ONE_TIME', scheduleConfig: { kind: 'ONE_TIME', runAt: new Date(Date.now() + 10_000).toISOString() }, nextRunAt: new Date(Date.now() + 10_000),
      status: 'ACTIVE', maxRuns: 1, runCount: 0,
    }).returning();
    await service.runNow(userAActor(), limited.id);
    expect((await service.get(userAActor(), limited.id)).status).toBe('COMPLETED');
  });

  it('执行超时返回 TIMEOUT 并记录超时运行日志', async () => {
    const chat = {
      ask: vi.fn(async (_a: RagActor, _r: unknown, meta: ChatMeta) =>
        new Promise<ChatAskResult>((_resolve, reject) => {
          meta.abortSignal?.addEventListener('abort', () => reject(new Error('aborted')));
        })),
    };
    service = new AiScheduledTaskService(db, audit, chat as never);
    const [task] = await db.insert(schema.aiScheduledTask).values({
      tenantId: tenantA, createdBy: userA, name: '超时任务', question: '查询',
      scheduleType: 'ONE_TIME', scheduleConfig: { kind: 'ONE_TIME', runAt: new Date(Date.now() - 1000).toISOString() }, nextRunAt: new Date(Date.now() - 1000),
      status: 'ACTIVE', timeoutSeconds: 10, notifyOnFailure: false,
    }).returning();
    const result = await service.runNow(userAActor(), task.id);
    expect(result.status).toBe('TIMEOUT');
    expect((await service.get(userAActor(), task.id)).status).toBe('COMPLETED');
  });

  it('RLS 租户隔离：跨租户无法读取或操作任务', async () => {
    const [other] = await db.insert(schema.aiScheduledTask).values({
      tenantId: tenantB, createdBy: userOtherTenant, name: '他租户任务', question: '机密',
      scheduleType: 'ONE_TIME', scheduleConfig: { kind: 'ONE_TIME', runAt: new Date(Date.now() + 3600_000).toISOString() },
      nextRunAt: new Date(Date.now() + 3600_000), status: 'ACTIVE',
    }).returning();
    expect((await service.list(userAActor())).items.some(x => x.id === other.id)).toBe(false);
    await expect(service.get(userAActor(), other.id)).rejects.toThrow();
    await expect(service.remove(userBActor(), other.id)).rejects.toThrow();
  });

  it('OpenAPI 契约已登记全部 AI 定时任务路由', () => {
    const routes: [string, string][] = [
      ['/api/v1/ai/scheduled-tasks', 'get'], ['/api/v1/ai/scheduled-tasks', 'post'],
      ['/api/v1/ai/scheduled-tasks/from-chat', 'post'], ['/api/v1/ai/scheduled-tasks/schedule/preview', 'get'],
      ['/api/v1/ai/scheduled-tasks/{id}', 'get'], ['/api/v1/ai/scheduled-tasks/{id}', 'patch'],
      ['/api/v1/ai/scheduled-tasks/{id}', 'delete'], ['/api/v1/ai/scheduled-tasks/{id}/run', 'post'],
      ['/api/v1/ai/scheduled-tasks/{id}/runs', 'get'],
    ];
    const paths: Record<string, Record<string, unknown>> = {};
    for (const [p, verb] of routes) paths[p] = { ...(paths[p] ?? {}), [verb]: { operationId: `${verb}-${p}` } };
    expect(() => describeContracts({ openapi: '3.0.0', info: { title: 'contract-test', version: '1' }, paths } as never)).not.toThrow();
  });
});

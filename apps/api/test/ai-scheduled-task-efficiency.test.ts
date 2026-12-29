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
import { registerAutomationHandler } from '../src/common/automation-bus';
import { AutomationService } from '../src/modules/automation/automation.service';
import { FinanceService } from '../src/modules/finance/finance.service';
import { PurchaseOrderService } from '../src/modules/purchase/purchase-order.service';

const pg = new PGlite();
const db = drizzle(pg, { schema }) as unknown as Database;
const audit = new AuditService(db);
let tenantId = '';
let ownerId = '';
let adminId = '';
let roleOwnerId = '';
let roleAdminId = '';
let service: AiScheduledTaskService;

const owner = (): TaskActor => ({ tenantId, userId: ownerId, permissions: [P.AI_ASSISTANT_USE] });
const admin = (): TaskActor => ({ tenantId, userId: adminId, permissions: [P.AI_ASSISTANT_USE, P.AUTOMATION_MANAGE] });

async function grant(userId: string, roleId: string, codes: string[]) {
  await db.insert(schema.userRole).values({ tenantId, userId, roleId });
  const perms = await db.select().from(schema.permission);
  const rows = codes.map((code) => ({ tenantId, roleId, permissionId: perms.find(p => p.permissionCode === code)!.id }));
  if (rows.length) await db.insert(schema.rolePermission).values(rows).onConflictDoNothing();
}

const fakeChat = {
  ask: vi.fn(async (_actor: RagActor, _req: unknown, _meta: ChatMeta): Promise<ChatAskResult> => ({
    id: '00000000-0000-4000-8000-000000000011',
    conversationId: '00000000-0000-4000-8000-000000000012',
    question: '汇总', answer: '今日销售额增长 12%，需跟进 3 笔异常订单', reasoning: '', mode: 'auto',
    citations: [], ragStats: {} as never, attachments: [], trace: [], toolSources: [], feedback: null,
    usage: { inputTokens: 10, outputTokens: 20 } as never, durationMs: 5, createdAt: new Date().toISOString(),
  })),
};

beforeAll(async () => {
  await db.execute(sql`set row_security = off`);
  await migrate(db as never, { migrationsFolder: path.resolve(__dirname, '../migrations') });
  const [t] = await db.insert(schema.tenant).values({ tenantCode: 'AI-EFF', tenantName: 'AI提效租户' }).returning();
  tenantId = t.id;
  const users = await db.insert(schema.userAccount).values([
    { loginName: 'eff-owner', displayName: '任务创建者', passwordHash: 'x' },
    { loginName: 'eff-admin', displayName: '管理员', passwordHash: 'x' },
  ]).returning();
  ownerId = users[0].id;
  adminId = users[1].id;
  await db.insert(schema.userTenantMembership).values(users.map(u => ({ tenantId, userId: u.id })));
  const roles = await db.insert(schema.role).values([
    { tenantId, roleCode: 'EFF_OWNER', roleName: '创建者' },
    { tenantId, roleCode: 'ADMIN', roleName: '管理员' },
  ]).returning();
  roleOwnerId = roles[0].id;
  roleAdminId = roles[1].id;
  const codes = [P.AI_ASSISTANT_USE, P.AUTOMATION_VIEW, P.AUTOMATION_MANAGE];
  const existing = await db.select().from(schema.permission);
  for (const code of codes) {
    if (!existing.some(p => p.permissionCode === code)) {
      await db.insert(schema.permission).values({ permissionCode: code, permissionName: code, moduleCode: 'ai' });
    }
  }
  await grant(ownerId, roleOwnerId, [P.AI_ASSISTANT_USE]);
  await grant(adminId, roleAdminId, [P.AI_ASSISTANT_USE, P.AUTOMATION_MANAGE]);
  service = new AiScheduledTaskService(db, audit, fakeChat as never);
  const automation = new AutomationService(db, audit, new FinanceService(db, audit), new PurchaseOrderService(db, audit, {} as never));
  registerAutomationHandler((event) => automation.processEvent(event));
});

afterAll(async () => {
  await pg.close();
});

describe('AI 定时任务提效：模板、联动、批量、克隆与对话命令', () => {
  it('工作流模板可套用并生成定时任务', async () => {
    const templates = await service.listTemplates();
    expect(templates.items.length).toBeGreaterThanOrEqual(4);
    const created = await service.applyTemplate(owner(), {
      templateId: 'DAILY_SALES_BRIEFING',
      name: '我的每日简报',
    });
    expect(created.name).toBe('我的每日简报');
    expect(created.createTodoOnSuccess).toBe(true);
    expect(created.scheduleConfig.kind).toBe('DAILY');
  });

  it('成功执行生成待办并触发 AI_TASK_SUCCEEDED 自动化事件', async () => {
    const [rule] = await db.insert(schema.automationRule).values({
      tenantId, name: 'AI 任务完成后通知', triggerType: 'AI_TASK_SUCCEEDED',
      actionType: 'NOTIFY', createdBy: ownerId,
    }).returning();
    const created = await service.create(owner(), {
      name: '联动任务', question: '汇总销售',
      scheduleConfig: { kind: 'ONE_TIME', runAt: new Date(Date.now() + 3600_000).toISOString() },
      createTodoOnSuccess: true, emitEventOnSuccess: true,
    });
    const result = await service.runNow(owner(), created.id);
    expect(result.status).toBe('SUCCESS');
    const notes = await db.select().from(schema.notification)
      .where(and(eq(schema.notification.tenantId, tenantId), eq(schema.notification.userId, ownerId)));
    expect(notes.some(n => n.type === 'AI_SCHEDULED_TASK_TODO')).toBe(true);
    const autos = await db.select().from(schema.automationRun)
      .where(and(eq(schema.automationRun.tenantId, tenantId), eq(schema.automationRun.ruleId, rule.id)));
    expect(autos.length).toBeGreaterThan(0);
    const runs = await service.listRuns(owner(), created.id, { status: 'SUCCESS' });
    expect(runs.stats.SUCCESS).toBe(1);
    expect(runs.stats.totalTokens).toBe(30);
    const todo = await service.todoFromRun(owner(), { runId: runs.items[0].id });
    expect(todo.ok).toBe(true);
  });

  it('批量启停、克隆与对话式预览/执行按实时权限判定', async () => {
    const a = await service.create(owner(), {
      name: '批量A', question: '查询A',
      scheduleConfig: { kind: 'DAILY', timeOfDay: '09:00' },
    });
    const b = await service.create(owner(), {
      name: '批量B', question: '查询B',
      scheduleConfig: { kind: 'DAILY', timeOfDay: '10:00' },
    });
    const paused = await service.batch(owner(), { ids: [a.id, b.id], action: 'PAUSE' });
    expect(paused.affected).toBe(2);
    expect((await service.get(owner(), a.id)).status).toBe('PAUSED');
    const resumed = await service.batch(owner(), { ids: [a.id, b.id], action: 'RESUME' });
    expect(resumed.affected).toBe(2);
    const cloned = await service.clone(owner(), a.id, { name: '批量A副本' });
    expect(cloned.status).toBe('PAUSED');
    expect(cloned.scheduleConfig).toEqual(a.scheduleConfig);

    const preview = await service.command(owner(), { text: '暂停批量A' });
    expect(preview.executed).toBe(false);
    expect(preview.intent).toBe('PAUSE');
    expect(preview.targetTaskId).toBe(a.id);
    expect((await service.get(owner(), a.id)).status).toBe('ACTIVE');
    const executed = await service.command(owner(), { text: '暂停批量A', confirm: true });
    expect(executed.executed).toBe(true);
    expect((await service.get(owner(), a.id)).status).toBe('PAUSED');
    const timeChanged = await service.command(owner(), { text: '把批量A改成 11:30', confirm: true });
    expect(timeChanged.executed).toBe(true);
    expect((await service.get(owner(), a.id)).scheduleConfig.timeOfDay).toBe('11:30');

    const adminOwn = await service.create(admin(), {
      name: '管理员任务', question: '查询',
      scheduleConfig: { kind: 'DAILY', timeOfDay: '09:00' },
    });
    await expect(service.batch(owner(), { ids: [adminOwn.id], action: 'PAUSE' })).resolves.toMatchObject({ affected: 0 });
    expect((await service.get(admin(), adminOwn.id)).status).toBe('ACTIVE');
  });
});

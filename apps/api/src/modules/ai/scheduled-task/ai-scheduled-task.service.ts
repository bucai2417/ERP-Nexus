import { BadRequestException, ForbiddenException, Inject, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { and, asc, desc, eq, gte, inArray, lte, sql } from 'drizzle-orm';
import {
  ERROR_CODES, PERMISSIONS as P,
  type AiScheduledTaskBatchInput, type AiScheduledTaskCloneInput,
  type AiScheduledTaskCreateInput, type AiScheduledTaskTodoInput,
  type AiScheduledTaskUpdateInput, type AiWorkflowTemplateApplyInput,
} from '@nexus/shared';
import type { Database } from '../../../db/client';
import { aiScheduledTask, aiScheduledTaskRun, notification, tenant, userAccount } from '../../../db/schema';
import { withTenant } from '../../../db/tenant-tx';
import { resolveAccessSnapshot } from '../../identity/access';
import { AuditService } from '../../platform/audit.service';
import { pushNotification } from '../../platform/notification-sink';
import { emitAutomationEvent } from '../../../common/automation-bus';
import { DATABASE } from '../../platform/database.token';
import { t } from '../../../common/i18n';
import { isUniqueViolation } from '../../../common/zod';
import { chatRequestSchema, RagChatService, type ChatAskResult, type ChatMeta } from '../rag/chat.service';
import type { RagActor } from '../rag/service';
import { previewScheduledRuns, nextScheduledAt, type AiTaskScheduleConfig } from './schedule';
import { AI_WORKFLOW_TEMPLATES, templateOf } from './templates';

export interface TaskActor {
  tenantId: string;
  userId: string;
  permissions: string[];
  roles?: string[];
  orgUnitId?: string | null;
}

export interface TaskMeta {
  requestId?: string | null;
  clientIp?: string | null;
}

type TaskRow = typeof aiScheduledTask.$inferSelect;

function errorText(error: unknown): string {
  return (error instanceof Error ? error.message : String(error)).slice(0, 500);
}

@Injectable()
export class AiScheduledTaskService {
  constructor(
    @Inject(DATABASE) private readonly database: Database,
    private readonly audit: AuditService,
    @Optional() private readonly chat?: RagChatService,
  ) {}

  private canManageAll(actor: TaskActor): boolean {
    return actor.permissions.includes(P.AUTOMATION_MANAGE) || actor.permissions.includes(P.SYSTEM_JOB_MANAGE);
  }

  private canViewAll(actor: TaskActor): boolean {
    return this.canManageAll(actor)
      || actor.permissions.includes(P.AUTOMATION_VIEW)
      || actor.permissions.includes(P.SYSTEM_JOB_VIEW);
  }

  private async livePermissions(actor: TaskActor): Promise<{
    permissions: string[]; roles: string[]; orgUnitId: string | null; displayName: string;
  }> {
    return this.database.transaction(async (tx) => {
      await tx.execute(sql`select set_config('app.tenant_id', ${actor.tenantId}, true)`);
      const live = await resolveAccessSnapshot(tx as unknown as Database, actor.tenantId, actor.userId);
      if (!live.access) {
        throw new ForbiddenException({ code: ERROR_CODES.PERM_DENIED, message: t('err.not-signed-in-or-the-session-has-expired') });
      }
      return {
        permissions: live.access.permissions,
        roles: live.access.roles,
        orgUnitId: live.access.orgUnitId ?? null,
        displayName: live.access.displayName,
      };
    });
  }

  private async assertAccess(actor: TaskActor, task: TaskRow, action: 'view' | 'manage') {
    const live = await this.livePermissions(actor);
    if (!live.permissions.includes(P.AI_ASSISTANT_USE)) {
      throw new ForbiddenException({ code: ERROR_CODES.PERM_DENIED, message: t('err.no-permission-to-use-ai-assistant') });
    }
    const manageAll = live.permissions.includes(P.AUTOMATION_MANAGE) || live.permissions.includes(P.SYSTEM_JOB_MANAGE);
    if (task.createdBy !== actor.userId) {
      const allowed = action === 'view'
        ? manageAll || live.permissions.includes(P.AUTOMATION_VIEW) || live.permissions.includes(P.SYSTEM_JOB_VIEW)
        : manageAll;
      if (!allowed) {
        throw new ForbiddenException({ code: ERROR_CODES.PERM_DENIED, message: t('err.no-permission-to-manage-this-task') });
      }
    }
    return { live, manageAll };
  }

  private nextRun(config: AiTaskScheduleConfig, from = new Date()): Date {
    try {
      return nextScheduledAt(config, from);
    } catch (err) {
      throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message: errorText(err) });
    }
  }

  async preview(input: { scheduleConfig?: unknown; from?: Date }) {
    if (!input.scheduleConfig) return { items: [] };
    try {
      return { items: previewScheduledRuns(input.scheduleConfig, input.from ?? new Date(), 5) };
    } catch (err) {
      throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message: errorText(err) });
    }
  }

  async list(actor: TaskActor) {
    const live = await this.livePermissions(actor);
    if (!live.permissions.includes(P.AI_ASSISTANT_USE)) {
      throw new ForbiddenException({ code: ERROR_CODES.PERM_DENIED, message: t('err.no-permission-to-use-ai-assistant') });
    }
    const all = this.canViewAll({ ...actor, permissions: live.permissions });
    return withTenant(this.database, actor.tenantId, async (tx) => {
      const rows = await tx
        .select({
          task: aiScheduledTask,
          creatorName: userAccount.displayName,
        })
        .from(aiScheduledTask)
        .leftJoin(userAccount, eq(userAccount.id, aiScheduledTask.createdBy))
        .where(all
          ? eq(aiScheduledTask.tenantId, actor.tenantId)
          : and(eq(aiScheduledTask.tenantId, actor.tenantId), eq(aiScheduledTask.createdBy, actor.userId)))
        .orderBy(desc(aiScheduledTask.updatedAt), desc(aiScheduledTask.id))
        .limit(200);
      return { items: rows.map((r) => ({ ...r.task, creatorName: r.creatorName ?? null })) };
    });
  }

  async get(actor: TaskActor, id: string) {
    const task = await this.findTask(actor.tenantId, id);
    await this.assertAccess(actor, task, 'view');
    return task;
  }

  async listRuns(actor: TaskActor, taskId: string, query: {
    status?: string; triggerType?: string; from?: Date; to?: Date; limit?: number;
  } = {}) {
    const task = await this.findTask(actor.tenantId, taskId);
    await this.assertAccess(actor, task, 'view');
    const conditions = [
      eq(aiScheduledTaskRun.tenantId, actor.tenantId),
      eq(aiScheduledTaskRun.taskId, taskId),
    ];
    if (query.status) conditions.push(eq(aiScheduledTaskRun.status, query.status));
    if (query.triggerType) conditions.push(eq(aiScheduledTaskRun.triggerType, query.triggerType));
    if (query.from) conditions.push(gte(aiScheduledTaskRun.startedAt, query.from));
    if (query.to) conditions.push(lte(aiScheduledTaskRun.startedAt, query.to));
    return withTenant(this.database, actor.tenantId, async (tx) => {
      const items = await tx
        .select()
        .from(aiScheduledTaskRun)
        .where(and(...conditions))
        .orderBy(desc(aiScheduledTaskRun.startedAt), desc(aiScheduledTaskRun.id))
        .limit(Math.min(Math.max(query.limit ?? 50, 1), 200));
      const statsRows = await tx
        .select({ status: aiScheduledTaskRun.status, count: sql<number>`count(*)::int`, tokens: sql<number>`coalesce(sum(${aiScheduledTaskRun.tokens}), 0)::int` })
        .from(aiScheduledTaskRun)
        .where(and(eq(aiScheduledTaskRun.tenantId, actor.tenantId), eq(aiScheduledTaskRun.taskId, taskId)))
        .groupBy(aiScheduledTaskRun.status);
      const stats = { SUCCESS: 0, FAILED: 0, TIMEOUT: 0, DENIED: 0, totalTokens: 0 };
      for (const row of statsRows) {
        if (row.status in stats) stats[row.status as keyof typeof stats] = row.count;
        stats.totalTokens += Number(row.tokens ?? 0);
      }
      return { items, stats };
    });
  }

  async listTemplates() {
    return { items: AI_WORKFLOW_TEMPLATES };
  }

  async applyTemplate(actor: TaskActor, input: AiWorkflowTemplateApplyInput, meta: TaskMeta = {}) {
    const template = templateOf(input.templateId);
    return this.create(actor, {
      name: input.name?.trim() || template.name,
      question: template.question,
      scheduleConfig: input.scheduleConfig ?? template.scheduleConfig,
      ...(input.notifyUserId ? { notifyUserId: input.notifyUserId } : {}),
      createTodoOnSuccess: template.createTodoOnSuccess,
      emitEventOnSuccess: template.emitEventOnSuccess,
    }, meta);
  }

  async clone(actor: TaskActor, id: string, input: AiScheduledTaskCloneInput, meta: TaskMeta = {}) {
    const source = await this.findTask(actor.tenantId, id);
    await this.assertAccess(actor, source, 'view');
    return this.create(actor, {
      name: input.name,
      question: source.question,
      scheduleConfig: source.scheduleConfig,
      conversationId: source.conversationId,
      ragMode: (source.ragMode as 'off' | 'auto' | 'force' | null) ?? null,
      outputStyle: (source.outputStyle as 'concise' | 'standard' | 'detailed' | null) ?? null,
      kbIds: source.kbIds,
      notifyUserId: source.notifyUserId,
      notifyOnSuccess: source.notifyOnSuccess,
      notifyOnFailure: source.notifyOnFailure,
      createTodoOnSuccess: source.createTodoOnSuccess,
      emitEventOnSuccess: source.emitEventOnSuccess,
      timeoutSeconds: source.timeoutSeconds,
      maxRuns: source.maxRuns,
      status: 'PAUSED',
    }, meta);
  }

  async batch(actor: TaskActor, input: AiScheduledTaskBatchInput, meta: TaskMeta = {}) {
    const live = await this.livePermissions(actor);
    if (!live.permissions.includes(P.AI_ASSISTANT_USE)) {
      throw new ForbiddenException({ code: ERROR_CODES.PERM_DENIED, message: t('err.no-permission-to-use-ai-assistant') });
    }
    const manageAll = this.canManageAll({ ...actor, permissions: live.permissions });
    return withTenant(this.database, actor.tenantId, async (tx) => {
      const rows = await tx.select().from(aiScheduledTask)
        .where(and(eq(aiScheduledTask.tenantId, actor.tenantId), inArray(aiScheduledTask.id, input.ids)));
      let affected = 0;
      for (const task of rows) {
        if (task.createdBy !== actor.userId && !manageAll) continue;
        if (input.action === 'DELETE') {
          await tx.delete(aiScheduledTask)
            .where(and(eq(aiScheduledTask.tenantId, actor.tenantId), eq(aiScheduledTask.id, task.id)));
        } else {
          await tx.update(aiScheduledTask)
            .set({
              status: input.action === 'PAUSE' ? 'PAUSED' : 'ACTIVE',
              ...(input.action === 'RESUME' ? { consecutiveFailures: 0 } : {}),
              updatedAt: new Date(),
            })
            .where(and(eq(aiScheduledTask.tenantId, actor.tenantId), eq(aiScheduledTask.id, task.id)));
        }
        await this.audit.record(tx, {
          tenantId: actor.tenantId, userId: actor.userId, action: `ai.scheduled_task.batch_${input.action.toLowerCase()}`,
          resourceType: 'ai_scheduled_task', resourceId: task.id, payload: { name: task.name }, ...meta,
        });
        affected += 1;
      }
      return { affected };
    });
  }

  async todoFromRun(actor: TaskActor, input: AiScheduledTaskTodoInput, meta: TaskMeta = {}) {
    const live = await this.livePermissions(actor);
    if (!live.permissions.includes(P.AI_ASSISTANT_USE)) {
      throw new ForbiddenException({ code: ERROR_CODES.PERM_DENIED, message: t('err.no-permission-to-use-ai-assistant') });
    }
    const manageAll = this.canManageAll({ ...actor, permissions: live.permissions });
    const targetUserId = input.userId ?? actor.userId;
    if (targetUserId !== actor.userId && !manageAll) {
      throw new ForbiddenException({ code: ERROR_CODES.PERM_DENIED, message: t('err.no-permission-to-manage-this-task') });
    }
    return withTenant(this.database, actor.tenantId, async (tx) => {
      const [run] = await tx.select().from(aiScheduledTaskRun)
        .where(and(eq(aiScheduledTaskRun.tenantId, actor.tenantId), eq(aiScheduledTaskRun.id, input.runId)))
        .limit(1);
      if (!run) throw new NotFoundException({ code: ERROR_CODES.SYSTEM_NOT_FOUND, message: '运行记录不存在' });
      const [task] = await tx.select().from(aiScheduledTask)
        .where(and(eq(aiScheduledTask.tenantId, actor.tenantId), eq(aiScheduledTask.id, run.taskId)))
        .limit(1);
      if (!task || (task.createdBy !== actor.userId && !manageAll)) {
        throw new ForbiddenException({ code: ERROR_CODES.PERM_DENIED, message: t('err.no-permission-to-manage-this-task') });
      }
      const title = input.title?.trim() || `【AI 待办】${task.name}`;
      const content = input.content?.trim() || (run.answerSummary || '请查看 AI 定时任务运行结果').slice(0, 500);
      await pushNotification(tx, {
        tenantId: actor.tenantId, userId: targetUserId, type: 'AI_SCHEDULED_TASK_TODO',
        title, content, link: '/automation',
      });
      await this.audit.record(tx, {
        tenantId: actor.tenantId, userId: actor.userId, action: 'ai.scheduled_task.todo',
        resourceType: 'ai_scheduled_task_run', resourceId: run.id,
        payload: { taskId: task.id, title }, ...meta,
      });
      return { ok: true as const, title };
    });
  }

  /** 对话式管理：解析自然语言指令，返回待确认动作；confirm=true 时按实时权限执行。 */
  async command(actor: TaskActor, input: { text: string; confirm?: boolean }, meta: TaskMeta = {}) {
    const text = input.text.trim();
    const live = await this.livePermissions(actor);
    if (!live.permissions.includes(P.AI_ASSISTANT_USE)) {
      throw new ForbiddenException({ code: ERROR_CODES.PERM_DENIED, message: t('err.no-permission-to-use-ai-assistant') });
    }
    const manageAll = this.canManageAll({ ...actor, permissions: live.permissions });
    const tasks = (await this.list(actor)).items;
    const target = tasks.find(x => text.includes(x.name)) ?? (tasks.length === 1 ? tasks[0] : null);
    const pauseAll = /全部|所有/.test(text) && /暂停|停止/.test(text);
    const resumeAll = /全部|所有/.test(text) && /恢复|启用/.test(text);
    let intent: 'PAUSE' | 'RESUME' | 'UPDATE_TIME' | 'RUN' | 'UNKNOWN' = 'UNKNOWN';
    let timeOfDay: string | undefined;
    if (/暂停|停止/.test(text)) intent = 'PAUSE';
    else if (/恢复|启用/.test(text)) intent = 'RESUME';
    else if (/改成|改为|调整到|改到/.test(text) && /(点|:|：|\d{2})/.test(text)) {
      intent = 'UPDATE_TIME';
      const m = text.match(/(上午|下午|晚上|中午|早上|凌晨)?\s*(\d{1,2})\s*[点:：]\s*(\d{2})?/);
      if (m) {
        let hour = Number(m[2]);
        if (['下午', '晚上'].includes(m[1] ?? '') && hour < 12) hour += 12;
        timeOfDay = `${String(hour).padStart(2, '0')}:${m[3] ?? '00'}`;
      }
    } else if (/立即运行|马上运行|立刻执行|跑一次/.test(text)) intent = 'RUN';
    const preview = {
      intent, pauseAll, resumeAll,
      targetTaskId: target?.id ?? null,
      targetTaskName: target?.name ?? null,
      timeOfDay: timeOfDay ?? null,
      requiresConfirm: true,
      note: '仅预览，未修改任何任务；确认后才按当前账号权限执行',
    };
    if (!input.confirm) return { ...preview, executed: false };
    if (pauseAll || resumeAll) {
      const status = pauseAll ? 'PAUSED' : 'ACTIVE';
      const scope = manageAll ? tasks : tasks.filter(x => x.createdBy === actor.userId);
      const ids = scope.map(x => x.id);
      if (!ids.length) throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message: '没有可操作任务' });
      const summary = await this.batch(actor, { action: pauseAll ? 'PAUSE' : 'RESUME', ids }, meta);
      return { ...preview, executed: true, status, affected: summary.affected };
    }
    if (!target) throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message: '未找到匹配的任务，请写出任务名称' });
    if (intent === 'PAUSE' || intent === 'RESUME') {
      const updated = await this.update(actor, target.id, { status: intent === 'PAUSE' ? 'PAUSED' : 'ACTIVE' }, meta);
      return { ...preview, executed: true, status: updated.status };
    }
    if (intent === 'UPDATE_TIME' && timeOfDay) {
      const config = target.scheduleConfig;
      if (config.kind === 'ONE_TIME' || config.kind === 'INTERVAL') {
        throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message: '该任务频率不支持按每天时间调整' });
      }
      const updated = await this.update(actor, target.id, { scheduleConfig: { ...config, timeOfDay } }, meta);
      return { ...preview, executed: true, timeOfDay, nextRunAt: updated.nextRunAt.toISOString() };
    }
    if (intent === 'RUN') {
      const result = await this.runNow(actor, target.id, meta);
      return { ...preview, executed: true, status: result.status };
    }
    throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message: '未识别操作，支持暂停、恢复、修改执行时间或立即运行' });
  }

  async create(actor: TaskActor, input: AiScheduledTaskCreateInput, meta: TaskMeta = {}) {
    const live = await this.livePermissions(actor);
    if (!live.permissions.includes(P.AI_ASSISTANT_USE)) {
      throw new ForbiddenException({ code: ERROR_CODES.PERM_DENIED, message: t('err.no-permission-to-use-ai-assistant') });
    }
    const manageAll = this.canManageAll({ ...actor, permissions: live.permissions });
    const notifyUserId = input.notifyUserId ?? actor.userId;
    if (notifyUserId !== actor.userId && !manageAll) {
      throw new ForbiddenException({ code: ERROR_CODES.PERM_DENIED, message: t('err.no-permission-to-manage-this-task') });
    }
    if ((input.timeoutSeconds ?? 120) > 180 && !manageAll) {
      throw new ForbiddenException({ code: ERROR_CODES.PERM_DENIED, message: t('err.no-permission-to-manage-this-task') });
    }
    if ((input.maxRuns ?? 0) > 100 && !manageAll) {
      throw new ForbiddenException({ code: ERROR_CODES.PERM_DENIED, message: t('err.no-permission-to-manage-this-task') });
    }
    const nextRunAt = this.nextRun(input.scheduleConfig);
    const status = input.enabled === false ? 'PAUSED' : (input.status ?? 'ACTIVE');
    return withTenant(this.database, actor.tenantId, async (tx) => {
      const [row] = await tx
        .insert(aiScheduledTask)
        .values({
          tenantId: actor.tenantId,
          createdBy: actor.userId,
          name: input.name,
          question: input.question,
          scheduleType: input.scheduleConfig.kind,
          scheduleConfig: input.scheduleConfig,
          nextRunAt,
          status,
          conversationId: input.conversationId ?? null,
          ragMode: input.ragMode ?? null,
          outputStyle: input.outputStyle ?? null,
          kbIds: input.kbIds ?? null,
          notifyUserId,
          notifyOnSuccess: input.notifyOnSuccess ?? true,
          notifyOnFailure: input.notifyOnFailure ?? true,
          createTodoOnSuccess: input.createTodoOnSuccess ?? false,
          emitEventOnSuccess: input.emitEventOnSuccess ?? false,
          timeoutSeconds: input.timeoutSeconds ?? 120,
          maxRuns: input.maxRuns ?? null,
        })
        .returning()
        .catch((err: unknown) => {
          if (isUniqueViolation(err)) {
            throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message: '同名定时任务已存在' });
          }
          throw err;
        });
      await this.audit.record(tx, {
        tenantId: actor.tenantId, userId: actor.userId, action: 'ai.scheduled_task.create',
        resourceType: 'ai_scheduled_task', resourceId: row.id,
        payload: { name: row.name, scheduleType: row.scheduleType, scheduleConfig: row.scheduleConfig, nextRunAt: row.nextRunAt.toISOString() },
        ...meta,
      });
      return row;
    });
  }

  async update(actor: TaskActor, id: string, input: AiScheduledTaskUpdateInput, meta: TaskMeta = {}) {
    const existing = await this.findTask(actor.tenantId, id);
    const { live, manageAll } = await this.assertAccess(actor, existing, 'manage');
    if (input.notifyUserId && input.notifyUserId !== actor.userId && !manageAll) {
      throw new ForbiddenException({ code: ERROR_CODES.PERM_DENIED, message: t('err.no-permission-to-manage-this-task') });
    }
    if (input.timeoutSeconds && input.timeoutSeconds > 180 && !manageAll) {
      throw new ForbiddenException({ code: ERROR_CODES.PERM_DENIED, message: t('err.no-permission-to-manage-this-task') });
    }
    if (input.maxRuns && input.maxRuns > 100 && !manageAll) {
      throw new ForbiddenException({ code: ERROR_CODES.PERM_DENIED, message: t('err.no-permission-to-manage-this-task') });
    }
    const scheduleConfig = input.scheduleConfig ?? existing.scheduleConfig;
    const scheduleChanged = input.scheduleConfig !== undefined;
    const nextRunAt = scheduleChanged
      ? this.nextRun(scheduleConfig)
      : existing.nextRunAt;
    const resumed = existing.status === 'PAUSED' && input.status === 'ACTIVE';
    return withTenant(this.database, actor.tenantId, async (tx) => {
      const [row] = await tx
        .update(aiScheduledTask)
        .set({
          ...(input.name !== undefined ? { name: input.name } : {}),
          ...(input.question !== undefined ? { question: input.question } : {}),
          scheduleType: scheduleConfig.kind, scheduleConfig, nextRunAt,
          ...(input.status !== undefined ? { status: input.status } : {}),
          ...(resumed ? { consecutiveFailures: 0 } : {}),
          ...(input.conversationId !== undefined ? { conversationId: input.conversationId } : {}),
          ...(input.ragMode !== undefined ? { ragMode: input.ragMode } : {}),
          ...(input.outputStyle !== undefined ? { outputStyle: input.outputStyle } : {}),
          ...(input.kbIds !== undefined ? { kbIds: input.kbIds } : {}),
          ...(input.notifyUserId !== undefined ? { notifyUserId: input.notifyUserId } : {}),
          ...(input.notifyOnSuccess !== undefined ? { notifyOnSuccess: input.notifyOnSuccess } : {}),
          ...(input.notifyOnFailure !== undefined ? { notifyOnFailure: input.notifyOnFailure } : {}),
          ...(input.createTodoOnSuccess !== undefined ? { createTodoOnSuccess: input.createTodoOnSuccess } : {}),
          ...(input.emitEventOnSuccess !== undefined ? { emitEventOnSuccess: input.emitEventOnSuccess } : {}),
          ...(input.timeoutSeconds !== undefined ? { timeoutSeconds: input.timeoutSeconds } : {}),
          ...(input.maxRuns !== undefined ? { maxRuns: input.maxRuns } : {}),
          updatedAt: new Date(),
        })
        .where(and(eq(aiScheduledTask.tenantId, actor.tenantId), eq(aiScheduledTask.id, id)))
        .returning()
        .catch((err: unknown) => {
          if (isUniqueViolation(err)) {
            throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message: '同名定时任务已存在' });
          }
          throw err;
        });
      await this.audit.record(tx, {
        tenantId: actor.tenantId, userId: actor.userId, action: 'ai.scheduled_task.update',
        resourceType: 'ai_scheduled_task', resourceId: id, payload: { name: row.name, status: row.status }, ...meta,
      });
      return row;
    });
  }

  async remove(actor: TaskActor, id: string, meta: TaskMeta = {}) {
    const task = await this.findTask(actor.tenantId, id);
    await this.assertAccess(actor, task, 'manage');
    return withTenant(this.database, actor.tenantId, async (tx) => {
      const [row] = await tx
        .delete(aiScheduledTask)
        .where(and(eq(aiScheduledTask.tenantId, actor.tenantId), eq(aiScheduledTask.id, id)))
        .returning();
      if (!row) throw new NotFoundException({ code: ERROR_CODES.SYSTEM_NOT_FOUND, message: '定时任务不存在' });
      await this.audit.record(tx, {
        tenantId: actor.tenantId, userId: actor.userId, action: 'ai.scheduled_task.delete',
        resourceType: 'ai_scheduled_task', resourceId: id, payload: { name: row.name }, ...meta,
      });
      return { ok: true as const };
    });
  }

  /** 调度器入口：按租户原子抢占到期任务，每租户每轮最多执行 1 条，总计最多 10 条。 */
  async runDue(): Promise<{ tenants: number; claimed: number; succeeded: number; failed: number }> {
    const tenants = await this.database.select({ id: tenant.id }).from(tenant).where(eq(tenant.status, 'ACTIVE'));
    let claimed = 0;
    let succeeded = 0;
    let failed = 0;
    for (const t of tenants) {
      if (claimed >= 10) break;
      const picked = await withTenant(this.database, t.id, async (tx) => {
        const [due] = await tx
          .select({ id: aiScheduledTask.id })
          .from(aiScheduledTask)
          .where(and(
            eq(aiScheduledTask.tenantId, t.id),
            eq(aiScheduledTask.status, 'ACTIVE'),
            lte(aiScheduledTask.nextRunAt, new Date()),
          ))
          .orderBy(asc(aiScheduledTask.nextRunAt))
          .limit(1);
        if (!due) return null;
        const [row] = await tx
          .update(aiScheduledTask)
          .set({ status: 'RUNNING', updatedAt: new Date() })
          .where(and(
            eq(aiScheduledTask.tenantId, t.id),
            eq(aiScheduledTask.id, due.id),
            eq(aiScheduledTask.status, 'ACTIVE'),
          ))
          .returning();
        return row ?? null;
      });
      if (!picked) continue;
      claimed += 1;
      const result = await this.executeTask(picked, 'SCHEDULED');
      if (result.status === 'SUCCESS') succeeded += 1;
      else failed += 1;
    }
    return { tenants: tenants.length, claimed, succeeded, failed };
  }

  async runNow(actor: TaskActor, id: string, meta: TaskMeta = {}) {
    const task = await this.findTask(actor.tenantId, id);
    const { manageAll } = await this.assertAccess(actor, task, 'manage');
    const running = await this.findTask(actor.tenantId, id);
    if (running.status === 'RUNNING') {
      throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message: '任务正在执行中' });
    }
    await withTenant(this.database, actor.tenantId, async (tx) => {
      await tx.update(aiScheduledTask)
        .set({ status: 'RUNNING', updatedAt: new Date() })
        .where(and(eq(aiScheduledTask.tenantId, actor.tenantId), eq(aiScheduledTask.id, id)));
      await this.audit.record(tx, {
        tenantId: actor.tenantId, userId: actor.userId, action: 'ai.scheduled_task.run',
        resourceType: 'ai_scheduled_task', resourceId: id, payload: { name: running.name, trigger: 'MANUAL' }, ...meta,
      });
    });
    return this.executeTask(running, 'MANUAL');
  }

  private async findTask(tenantId: string, id: string): Promise<TaskRow> {
    return withTenant(this.database, tenantId, async (tx) => {
      const [row] = await tx
        .select()
        .from(aiScheduledTask)
        .where(and(eq(aiScheduledTask.tenantId, tenantId), eq(aiScheduledTask.id, id)))
        .limit(1);
      if (!row) throw new NotFoundException({ code: ERROR_CODES.SYSTEM_NOT_FOUND, message: '定时任务不存在' });
      return row;
    });
  }

  private async executeTask(task: TaskRow, triggerType: 'SCHEDULED' | 'MANUAL') {
    const startedAt = new Date();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), task.timeoutSeconds * 1000);
    let status: 'SUCCESS' | 'FAILED' | 'TIMEOUT' | 'DENIED' = 'SUCCESS';
    let answerSummary: string | null = null;
    let error: string | null = null;
    let tokens: number | null = null;
    let conversationId: string | null = task.conversationId;
    let turnId: string | null = null;
    let livePermissions: string[] = [];
    try {
      const live = await this.livePermissions({ tenantId: task.tenantId, userId: task.createdBy, permissions: [] });
      livePermissions = live.permissions;
      if (!live.permissions.includes(P.AI_ASSISTANT_USE)) {
        status = 'DENIED';
        error = '任务创建者已失去智能助手使用权限';
      } else if (!this.chat) {
        status = 'FAILED';
        error = 'AI 对话服务不可用';
      } else {
        const actor: RagActor = {
          tenantId: task.tenantId,
          userId: task.createdBy,
          permissions: live.permissions,
          roles: live.roles,
          orgUnitId: live.orgUnitId,
        };
        const request = chatRequestSchema.parse({
          ...(task.conversationId ? { conversationId: task.conversationId } : {}),
          question: task.question,
          ...(task.ragMode ? { ragMode: task.ragMode } : {}),
          ...(task.outputStyle ? { outputStyle: task.outputStyle } : {}),
          ...(task.kbIds?.length ? { kbIds: task.kbIds } : {}),
        });
        const meta: ChatMeta = { requestId: `ai-task:${task.id}`, abortSignal: controller.signal };
        const result: ChatAskResult = await this.chat.ask(actor, request, meta, () => {}, `ai-task-${task.id}-${Date.now()}`);
        if ('status' in result && result.status === 'SUSPENDED') {
          status = 'FAILED';
          error = '任务执行需要人工确认，后台自动挂起';
        } else {
          const turn = result as Exclude<ChatAskResult, { status: 'SUSPENDED' }>;
          answerSummary = String(turn.answer ?? '').slice(0, 2000);
          tokens = Number(turn.usage?.inputTokens ?? 0) + Number(turn.usage?.outputTokens ?? 0);
          conversationId = turn.conversationId;
          turnId = turn.id;
        }
      }
    } catch (err) {
      if (controller.signal.aborted) {
        status = 'TIMEOUT';
        error = `任务执行超时（${task.timeoutSeconds} 秒）`;
      } else {
        status = 'FAILED';
        error = errorText(err);
      }
    } finally {
      clearTimeout(timer);
    }
    const finishedAt = new Date();
    const failures = status === 'SUCCESS' ? 0 : task.consecutiveFailures + 1;
    const autoPause = failures >= 3 || status === 'DENIED' || (task.maxRuns !== null && task.runCount + 1 >= task.maxRuns);
    let nextStatus: string = task.status === 'RUNNING' ? 'ACTIVE' : task.status;
    let nextRunAt = task.nextRunAt;
    try {
      if (task.scheduleConfig.kind !== 'ONE_TIME') {
        nextRunAt = nextScheduledAt(task.scheduleConfig, finishedAt);
      }
      if (status === 'DENIED' || failures >= 3) {
        nextStatus = 'PAUSED';
      } else if (task.scheduleType === 'ONE_TIME' || (task.maxRuns !== null && task.runCount + 1 >= task.maxRuns)) {
        nextStatus = 'COMPLETED';
      } else if (autoPause) {
        nextStatus = 'PAUSED';
      }
    } catch {
      nextStatus = 'PAUSED';
      error = error ? `${error}；cron 计算失败` : 'cron 计算失败';
      status = 'FAILED';
    }
    const targetUserId = task.notifyUserId ?? task.createdBy;
    let runId = '';
    await withTenant(this.database, task.tenantId, async (tx) => {
      const [runRow] = await tx.insert(aiScheduledTaskRun).values({
        tenantId: task.tenantId,
        taskId: task.id,
        triggerType,
        status,
        startedAt,
        finishedAt,
        durationMs: finishedAt.getTime() - startedAt.getTime(),
        answerSummary,
        error,
        tokens,
        conversationId,
        turnId,
      }).returning({ id: aiScheduledTaskRun.id });
      runId = runRow.id;
      await tx.update(aiScheduledTask).set({
        status: nextStatus,
        nextRunAt,
        lastRunAt: startedAt,
        runCount: task.runCount + 1,
        consecutiveFailures: failures,
        lastError: error,
        ...(conversationId ? { conversationId } : {}),
        updatedAt: finishedAt,
      }).where(and(eq(aiScheduledTask.tenantId, task.tenantId), eq(aiScheduledTask.id, task.id)));
      const shouldNotify = status === 'SUCCESS' ? task.notifyOnSuccess : task.notifyOnFailure;
      if (shouldNotify) {
        await pushNotification(tx, {
          tenantId: task.tenantId,
          userId: targetUserId,
          type: 'AI_SCHEDULED_TASK',
          title: `【AI 定时任务】${task.name}${status === 'SUCCESS' ? '执行完成' : '执行失败'}`,
          content: status === 'SUCCESS'
            ? (answerSummary || '任务已完成').slice(0, 500)
            : (error || '任务执行失败').slice(0, 500),
          link: '/automation',
        });
      }
      if (status === 'SUCCESS' && task.createTodoOnSuccess) {
        await tx.insert(notification).values({
          tenantId: task.tenantId, userId: targetUserId, type: 'AI_SCHEDULED_TASK_TODO',
          title: `【AI 待办】${task.name}`,
          content: (answerSummary || '请查看 AI 定时任务运行结果').slice(0, 500),
          link: '/automation',
        });
      }
    });
    if (status === 'SUCCESS' && task.emitEventOnSuccess) {
      await emitAutomationEvent({
        tenantId: task.tenantId,
        triggerType: 'AI_TASK_SUCCEEDED',
        entityType: 'ai_scheduled_task_run',
        entityId: runId,
        entityNo: task.name.slice(0, 80),
        amount: '0',
        ownerId: targetUserId,
        link: '/automation',
        detail: (answerSummary ?? '').slice(0, 400),
      })?.catch((err) => console.error('[ai-task] event emit failed:', err instanceof Error ? err.message : err));
    }
    return { taskId: task.id, status, nextStatus, nextRunAt: nextRunAt.toISOString(), answerSummary, error };
  }
}

import { BadRequestException, Inject, Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { ERROR_CODES } from '@nexus/shared';
import { and, desc, eq, gte, ilike, inArray, isNotNull, lte, ne, or, sql } from 'drizzle-orm';
import type { Database } from '../../db/client';
import {
  aiExternalAccess, aiScheduledTask, aiScheduledTaskRun, aiToolCall, apiToken, apiTokenUsageLog,
  automationDeadLetter, automationRun, auditEvent, dataBackup, notificationDispatch,
  opsAnomaly, opsRuntimeLog, outboxEvent, role, scheduledJob, scheduledJobRun, userAccount, userRole,
} from '../../db/schema';
import { tenant } from '../../db/schema';
import { withTenant } from '../../db/tenant-tx';
import { addRuntimeLogSink, getMetricsSnapshot, type RuntimeLogEntry } from '../../common/observability';
import { t } from '../../common/i18n';
import { DATABASE } from './database.token';
import { AuditService } from './audit.service';
import { pushNotification } from './notification-sink';

export interface OpsActor {
  tenantId: string;
  userId: string;
  permissions: string[];
}

export interface OpsQuery {
  page?: number;
  size?: number;
  keyword?: string;
  level?: string;
  category?: string;
  method?: string;
  route?: string;
  status?: string;
  userId?: string;
  requestId?: string;
  from?: string;
  to?: string;
  severity?: string;
  ruleCode?: string;
  acknowledged?: string;
  days?: number;
}

const RULE_LABELS: Record<string, string> = {
  HTTP_5XX: '服务端错误突增',
  HTTP_403: '权限拒绝集中出现',
  HTTP_401: '认证失败集中出现',
  SLOW_REQUEST: '慢请求',
  AUTH_FAILURE: '登录失败频繁',
  TOOL_FAILURE: '工具调用失败频繁',
  AI_RUN_FAILURE: 'AI 定时任务失败',
  SCHEDULED_JOB_FAILURE: '定时作业失败',
  AUTOMATION_DEAD_LETTER: '自动化死信堆积',
  OUTBOX_BACKLOG: 'Outbox 事件积压',
  NOTIFICATION_FAILURE: '通知投递失败',
};

function parseBound(raw?: string): Date | undefined {
  if (!raw) return undefined;
  const d = new Date(raw);
  return Number.isNaN(d.getTime()) ? undefined : d;
}

function clampInt(raw: unknown, fallback: number, min: number, max: number): number {
  const n = Number(raw);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.floor(n))) : fallback;
}

function safeStatusCode(raw?: string): number | undefined {
  if (!raw) return undefined;
  const n = Number(raw);
  return Number.isInteger(n) && n >= 100 && n <= 599 ? n : undefined;
}

function criticalCount(items: Array<{ severity: string }>): number {
  return items.filter(i => i.severity === 'critical').length;
}

@Injectable()
export class OpsService implements OnModuleInit, OnModuleDestroy {
  private removeLogSink: (() => void) | null = null;

  constructor(
    @Inject(DATABASE) private readonly database: Database,
    private readonly audit: AuditService,
  ) {}

  onModuleInit() {
    this.removeLogSink = addRuntimeLogSink(async (entries) => {
      await this.persistLogs(entries);
      await this.persistApiTokenUsage(entries);
    });
  }

  onModuleDestroy() {
    this.removeLogSink?.();
    this.removeLogSink = null;
  }

  private async persistApiTokenUsage(entries: RuntimeLogEntry[]): Promise<void> {
    const rows = entries
      .filter(e => e.tenantId && e.apiTokenId && /^[0-9a-f-]{36}$/i.test(e.apiTokenId))
      .slice(0, 200)
      .map(e => ({
        tenantId: e.tenantId!,
        tokenId: e.apiTokenId!,
        method: (e.method ?? '').slice(0, 10),
        route: (e.route ?? '').slice(0, 300),
        statusCode: e.statusCode ?? 0,
        durationMs: Math.round(e.durationMs ?? 0),
        requestId: (e.requestId ?? '').slice(0, 100) || null,
      }));
    if (!rows.length) return;
    const group = new Map<string, typeof rows>();
    for (const row of rows) {
      const list = group.get(row.tenantId) ?? [];
      list.push(row);
      group.set(row.tenantId, list);
    }
    for (const [tenantId, tenantRows] of group) {
      await withTenant(this.database, tenantId, async tx => {
        await tx.insert(apiTokenUsageLog).values(tenantRows);
      });
    }
  }

  async persistLogs(entries: RuntimeLogEntry[]): Promise<void> {
    const rows = entries
      .filter(e => e.tenantId && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(e.tenantId))
      .slice(0, 200)
      .map(e => ({
        tenantId: e.tenantId!,
        userId: e.userId ?? null,
        requestId: (e.requestId ?? '').slice(0, 64) || 'unknown',
        apiTokenId: e.apiTokenId && /^[0-9a-f-]{36}$/i.test(e.apiTokenId) ? e.apiTokenId : null,
        level: e.level ?? 'info',
        category: e.category ?? 'http',
        method: e.method?.slice(0, 12) ?? null,
        route: e.route?.slice(0, 300) ?? null,
        statusCode: e.statusCode ?? null,
        durationMs: e.durationMs ?? null,
        message: e.message?.slice(0, 500) ?? null,
        details: e.details ?? null,
      }));
    if (!rows.length) return;
    const group = new Map<string, typeof rows>();
    for (const row of rows) {
      const list = group.get(row.tenantId) ?? [];
      list.push(row);
      group.set(row.tenantId, list);
    }
    for (const [tenantId, tenantRows] of group) {
      await withTenant(this.database, tenantId, async tx => {
        await tx.insert(opsRuntimeLog).values(tenantRows);
      });
    }
  }

  private async scoped<T>(actor: OpsActor, fn: (tx: Database) => Promise<T>): Promise<T> {
    return withTenant(this.database, actor.tenantId, fn);
  }

  private async recordAnomaly(actor: OpsActor, input: {
    ruleCode: string; severity: 'critical' | 'warning' | 'info';
    title: string; detail?: string; userId?: string | null; requestId?: string | null;
    route?: string | null; statusCode?: number | null; metricValue?: number | null; threshold?: number | null;
  }) {
    await this.scoped(actor, async tx => {
      await tx.insert(opsAnomaly).values({
        tenantId: actor.tenantId,
        userId: input.userId ?? null,
        ruleCode: input.ruleCode,
        severity: input.severity,
        title: input.title,
        detail: input.detail?.slice(0, 500) ?? null,
        requestId: input.requestId?.slice(0, 64) ?? null,
        route: input.route?.slice(0, 300) ?? null,
        statusCode: input.statusCode ?? null,
        metricValue: input.metricValue ?? null,
        threshold: input.threshold ?? null,
      });
    });
  }

  async overview(actor: OpsActor) {
    const metrics = getMetricsSnapshot();
    const since = new Date(Date.now() - 24 * 3600_000);
    return this.scoped(actor, async tx => {
      const t = actor.tenantId;
      const [logStats] = await tx.select({
        total: sql<number>`count(*)::int`,
        errors: sql<number>`count(*) filter (where ${opsRuntimeLog.level} = 'error')::int`,
        warnings: sql<number>`count(*) filter (where ${opsRuntimeLog.level} = 'warn')::int`,
        avgDurationMs: sql<number>`coalesce(round(avg(${opsRuntimeLog.durationMs}))::int, 0)`,
        p95DurationMs: sql<number>`coalesce(percentile_cont(0.95) within group (order by ${opsRuntimeLog.durationMs})::int, 0)`,
      }).from(opsRuntimeLog).where(and(eq(opsRuntimeLog.tenantId, t), gte(opsRuntimeLog.occurredAt, since)));

      const [hourlyTraffic] = await tx.select({
        total: sql<number>`count(*)::int`,
        errors: sql<number>`count(*) filter (where ${opsRuntimeLog.statusCode} >= 500)::int`,
      }).from(opsRuntimeLog).where(and(eq(opsRuntimeLog.tenantId, t), gte(opsRuntimeLog.occurredAt, new Date(Date.now() - 3600_000))));

      const [anomalyStats] = await tx.select({
        open: sql<number>`count(*) filter (where not ${opsAnomaly.acknowledged})::int`,
        critical: sql<number>`count(*) filter (where not ${opsAnomaly.acknowledged} and ${opsAnomaly.severity} = 'critical')::int`,
        warning: sql<number>`count(*) filter (where not ${opsAnomaly.acknowledged} and ${opsAnomaly.severity} = 'warning')::int`,
      }).from(opsAnomaly).where(eq(opsAnomaly.tenantId, t));

      const [auditStats] = await tx.select({
        total24h: sql<number>`count(*)::int`,
        sensitive24h: sql<number>`count(*) filter (where ${auditEvent.action} like '%.delete%' or ${auditEvent.action} like '%.revoke%' or ${auditEvent.action} like '%.role%' or ${auditEvent.action} like '%.permission%')::int`,
      }).from(auditEvent).where(and(eq(auditEvent.tenantId, t), gte(auditEvent.occurredAt, since)));

      const [outboxStats] = await tx.select({
        pending: sql<number>`count(*) filter (where ${outboxEvent.status} = 'PENDING')::int`,
        failed: sql<number>`count(*) filter (where ${outboxEvent.status} = 'FAILED')::int`,
        dead: sql<number>`count(*) filter (where ${outboxEvent.status} = 'DEAD' or ${outboxEvent.deadAt} is not null)::int`,
      }).from(outboxEvent).where(eq(outboxEvent.tenantId, t));

      const [toolStats] = await tx.select({
        calls: sql<number>`count(*)::int`,
        failures: sql<number>`count(*) filter (where ${aiToolCall.status} <> 'ok')::int`,
        confirms: sql<number>`count(*) filter (where ${aiToolCall.status} = 'confirm_required')::int`,
      }).from(aiToolCall).where(and(eq(aiToolCall.tenantId, t), gte(aiToolCall.createdAt, since)));

      const [automationStats] = await tx.select({
        runs24h: sql<number>`count(*)::int`,
        failed24h: sql<number>`count(*) filter (where ${automationRun.status} <> 'SUCCESS')::int`,
      }).from(automationRun).where(and(eq(automationRun.tenantId, t), gte(automationRun.createdAt, since)));

      const [deadLetters] = await tx.select({ count: sql<number>`count(*)::int` })
        .from(automationDeadLetter)
        .where(and(eq(automationDeadLetter.tenantId, t), eq(automationDeadLetter.status, 'OPEN')));

      const [scheduledTaskStats] = await tx.select({
        active: sql<number>`count(*) filter (where ${aiScheduledTask.status} = 'ACTIVE')::int`,
        paused: sql<number>`count(*) filter (where ${aiScheduledTask.status} = 'PAUSED')::int`,
      }).from(aiScheduledTask).where(eq(aiScheduledTask.tenantId, t));

      const [aiTaskRunStats] = await tx.select({
        runs24h: sql<number>`count(*)::int`,
        failed24h: sql<number>`count(*) filter (where ${aiScheduledTaskRun.status} <> 'SUCCESS')::int`,
      }).from(aiScheduledTaskRun).where(and(eq(aiScheduledTaskRun.tenantId, t), gte(aiScheduledTaskRun.startedAt, since)));

      const [notificationStats] = await tx.select({
        failed: sql<number>`count(*) filter (where ${notificationDispatch.status} = 'FAILED')::int`,
        pending: sql<number>`count(*) filter (where ${notificationDispatch.status} = 'PENDING')::int`,
      }).from(notificationDispatch).where(eq(notificationDispatch.tenantId, t));

      const [backup] = await tx.select({
        id: dataBackup.id, fileName: dataBackup.fileName, size: dataBackup.size, createdAt: dataBackup.createdAt,
      }).from(dataBackup).where(eq(dataBackup.tenantId, t)).orderBy(desc(dataBackup.createdAt)).limit(1);

      const [activeTokens] = await tx.select({ count: sql<number>`count(*)::int` })
        .from(apiToken).where(and(eq(apiToken.tenantId, t), sql`${apiToken.revokedAt} is null`));

      const [externalEnabled] = await tx.select({ count: sql<number>`count(*)::int` })
        .from(aiExternalAccess).where(and(eq(aiExternalAccess.tenantId, t), eq(aiExternalAccess.enabled, true)));

      const [activeUsers] = await tx.select({ count: sql<number>`count(distinct ${opsRuntimeLog.userId})::int` })
        .from(opsRuntimeLog).where(and(eq(opsRuntimeLog.tenantId, t), gte(opsRuntimeLog.occurredAt, since)));

      const [jobStats] = await tx.select({
        enabled: sql<number>`count(*) filter (where ${scheduledJob.enabled})::int`,
        lastFailed: sql<number>`count(*) filter (where ${scheduledJob.lastStatus} <> 'SUCCESS' and ${scheduledJob.lastStatus} is not null)::int`,
      }).from(scheduledJob);

      const [jobRunStats] = await tx.select({ count: sql<number>`count(*)::int` })
        .from(scheduledJobRun).where(gte(scheduledJobRun.startedAt, since));

      return {
        runtime: {
          uptimeSeconds: metrics.uptimeSeconds,
          startedAt: metrics.startedAt,
          node: metrics.node,
          memory: metrics.memory,
          totalRequests: metrics.requests.total,
          processErrors: metrics.requests.errors,
          routeCount: metrics.requests.byRoute.length,
          tenantRequests24h: logStats?.total ?? 0,
          tenantErrors24h: logStats?.errors ?? 0,
          tenantWarnings24h: logStats?.warnings ?? 0,
          avgDurationMs: logStats?.avgDurationMs ?? 0,
          p95DurationMs: logStats?.p95DurationMs ?? 0,
          requestsLastHour: hourlyTraffic?.total ?? 0,
          errorsLastHour: hourlyTraffic?.errors ?? 0,
          activeUsers24h: activeUsers?.count ?? 0,
        },
        anomalies: { open: anomalyStats?.open ?? 0, critical: anomalyStats?.critical ?? 0, warning: anomalyStats?.warning ?? 0 },
        audit: { events24h: auditStats?.total24h ?? 0, sensitiveEvents24h: auditStats?.sensitive24h ?? 0 },
        calls: {
          toolCalls24h: toolStats?.calls ?? 0,
          toolFailures24h: toolStats?.failures ?? 0,
          confirmPending24h: toolStats?.confirms ?? 0,
          automationRuns24h: automationStats?.runs24h ?? 0,
          automationFailures24h: automationStats?.failed24h ?? 0,
          aiTaskRuns24h: aiTaskRunStats?.runs24h ?? 0,
          aiTaskFailures24h: aiTaskRunStats?.failed24h ?? 0,
        },
        queues: {
          outboxPending: outboxStats?.pending ?? 0,
          outboxFailed: outboxStats?.failed ?? 0,
          outboxDead: outboxStats?.dead ?? 0,
          automationDeadLetters: deadLetters?.count ?? 0,
          notificationPending: notificationStats?.pending ?? 0,
          notificationFailed: notificationStats?.failed ?? 0,
        },
        jobs: {
          enabled: jobStats?.enabled ?? 0,
          lastFailed: jobStats?.lastFailed ?? 0,
          runs24h: jobRunStats?.count ?? 0,
          activeAiTasks: scheduledTaskStats?.active ?? 0,
          pausedAiTasks: scheduledTaskStats?.paused ?? 0,
        },
        security: {
          activeApiTokens: activeTokens?.count ?? 0,
          externalAgentsEnabled: externalEnabled?.count ?? 0,
          lastBackupAt: backup?.createdAt ?? null,
          lastBackupFile: backup?.fileName ?? null,
        },
      };
    });
  }

  async logs(actor: OpsActor, query: OpsQuery) {
    const page = clampInt(query.page, 1, 1, 10000);
    const size = clampInt(query.size, 20, 1, 100);
    const from = parseBound(query.from);
    const to = parseBound(query.to);
    if ((query.from && !from) || (query.to && !to)) {
      throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message: t('err.ops.invalidRange') });
    }
    const status = safeStatusCode(query.status);
    return this.scoped(actor, async tx => {
      const where = and(
        eq(opsRuntimeLog.tenantId, actor.tenantId),
        query.level ? eq(opsRuntimeLog.level, query.level) : undefined,
        query.category ? eq(opsRuntimeLog.category, query.category) : undefined,
        query.method ? eq(opsRuntimeLog.method, query.method.toUpperCase()) : undefined,
        query.route ? ilike(opsRuntimeLog.route, `%${query.route.slice(0, 120)}%`) : undefined,
        status ? eq(opsRuntimeLog.statusCode, status) : undefined,
        query.userId ? eq(opsRuntimeLog.userId, query.userId) : undefined,
        query.requestId ? eq(opsRuntimeLog.requestId, query.requestId.slice(0, 64)) : undefined,
        query.keyword ? or(ilike(opsRuntimeLog.message, `%${query.keyword.slice(0, 120)}%`), ilike(opsRuntimeLog.route, `%${query.keyword.slice(0, 120)}%`)) : undefined,
        from ? gte(opsRuntimeLog.occurredAt, from) : undefined,
        to ? lte(opsRuntimeLog.occurredAt, to) : undefined,
      );
      const [count] = await tx.select({ n: sql<number>`count(*)::int` }).from(opsRuntimeLog).where(where);
      const items = await tx.select({
        id: opsRuntimeLog.id, userId: opsRuntimeLog.userId, userName: userAccount.displayName,
        requestId: opsRuntimeLog.requestId, level: opsRuntimeLog.level, category: opsRuntimeLog.category,
        method: opsRuntimeLog.method, route: opsRuntimeLog.route, statusCode: opsRuntimeLog.statusCode,
        durationMs: opsRuntimeLog.durationMs, message: opsRuntimeLog.message, occurredAt: opsRuntimeLog.occurredAt,
      }).from(opsRuntimeLog)
        .leftJoin(userAccount, eq(userAccount.id, opsRuntimeLog.userId))
        .where(where)
        .orderBy(desc(opsRuntimeLog.occurredAt), desc(opsRuntimeLog.id))
        .limit(size).offset((page - 1) * size);
      return { items, total: count?.n ?? 0, page, size };
    });
  }

  async calls(actor: OpsActor, query: OpsQuery) {
    const days = clampInt(query.days, 7, 1, 30);
    const since = new Date(Date.now() - days * 86400_000);
    return this.scoped(actor, async tx => {
      const t = actor.tenantId;
      const toolRows = await tx.select({
        name: aiToolCall.toolName,
        calls: sql<number>`count(*)::int`,
        failures: sql<number>`count(*) filter (where ${aiToolCall.status} not in ('ok','confirm_required'))::int`,
        confirms: sql<number>`count(*) filter (where ${aiToolCall.status} = 'confirm_required')::int`,
        avgDurationMs: sql<number>`coalesce(round(avg(${aiToolCall.durationMs}))::int, 0)`,
        mcpCalls: sql<number>`count(*) filter (where ${aiToolCall.channel} = 'mcp')::int`,
        scheduleCalls: sql<number>`count(*) filter (where ${aiToolCall.channel} = 'schedule')::int`,
      }).from(aiToolCall)
        .where(and(eq(aiToolCall.tenantId, t), gte(aiToolCall.createdAt, since)))
        .groupBy(aiToolCall.toolName)
        .orderBy(desc(sql`count(*)`)).limit(20);
      const channelRows = await tx.select({
        channel: aiToolCall.channel,
        calls: sql<number>`count(*)::int`,
        failures: sql<number>`count(*) filter (where ${aiToolCall.status} not in ('ok','confirm_required'))::int`,
      }).from(aiToolCall)
        .where(and(eq(aiToolCall.tenantId, t), gte(aiToolCall.createdAt, since)))
        .groupBy(aiToolCall.channel);
      const httpRows = await tx.select({
        route: opsRuntimeLog.route,
        method: opsRuntimeLog.method,
        calls: sql<number>`count(*)::int`,
        errors: sql<number>`count(*) filter (where ${opsRuntimeLog.statusCode} >= 400)::int`,
        serverErrors: sql<number>`count(*) filter (where ${opsRuntimeLog.statusCode} >= 500)::int`,
        avgDurationMs: sql<number>`coalesce(round(avg(${opsRuntimeLog.durationMs}))::int, 0)`,
        maxDurationMs: sql<number>`coalesce(max(${opsRuntimeLog.durationMs}), 0)::int`,
      }).from(opsRuntimeLog)
        .where(and(eq(opsRuntimeLog.tenantId, t), gte(opsRuntimeLog.occurredAt, since)))
        .groupBy(opsRuntimeLog.route, opsRuntimeLog.method)
        .orderBy(desc(sql`count(*)`)).limit(20);
      const automationRows = await tx.select({
        actionType: automationRun.actionType,
        calls: sql<number>`count(*)::int`,
        failures: sql<number>`count(*) filter (where ${automationRun.status} <> 'SUCCESS')::int`,
      }).from(automationRun)
        .where(and(eq(automationRun.tenantId, t), gte(automationRun.createdAt, since)))
        .groupBy(automationRun.actionType)
        .orderBy(desc(sql`count(*)`)).limit(15);
      const trendRows = await tx.select({
        day: sql<string>`to_char(${opsRuntimeLog.occurredAt} at time zone 'UTC', 'YYYY-MM-DD')`,
        calls: sql<number>`count(*)::int`,
        errors: sql<number>`count(*) filter (where ${opsRuntimeLog.statusCode} >= 400)::int`,
      }).from(opsRuntimeLog)
        .where(and(eq(opsRuntimeLog.tenantId, t), gte(opsRuntimeLog.occurredAt, since)))
        .groupBy(sql`1`).orderBy(sql`1`);
      return {
        days,
        byTool: toolRows.map(r => ({ ...r, failureRate: r.calls ? Number((r.failures / r.calls).toFixed(4)) : 0 })),
        byChannel: channelRows,
        byRoute: httpRows.map(r => ({ ...r, errorRate: r.calls ? Number((r.errors / r.calls).toFixed(4)) : 0 })),
        byAutomation: automationRows.map(r => ({ ...r, failureRate: r.calls ? Number((r.failures / r.calls).toFixed(4)) : 0 })),
        trend: trendRows,
      };
    });
  }

  async anomalies(actor: OpsActor, query: OpsQuery) {
    const page = clampInt(query.page, 1, 1, 10000);
    const size = clampInt(query.size, 20, 1, 100);
    return this.scoped(actor, async tx => {
      const where = and(
        eq(opsAnomaly.tenantId, actor.tenantId),
        query.severity ? eq(opsAnomaly.severity, query.severity) : undefined,
        query.ruleCode ? eq(opsAnomaly.ruleCode, query.ruleCode) : undefined,
        query.acknowledged === 'true' ? eq(opsAnomaly.acknowledged, true)
          : query.acknowledged === 'false' ? eq(opsAnomaly.acknowledged, false) : undefined,
        query.from ? gte(opsAnomaly.occurredAt, parseBound(query.from)!) : undefined,
      );
      const [count] = await tx.select({ n: sql<number>`count(*)::int` }).from(opsAnomaly).where(where);
      const items = await tx.select({
        id: opsAnomaly.id, ruleCode: opsAnomaly.ruleCode, severity: opsAnomaly.severity,
        title: opsAnomaly.title, detail: opsAnomaly.detail, userId: opsAnomaly.userId,
        userName: userAccount.displayName, requestId: opsAnomaly.requestId,
        route: opsAnomaly.route, statusCode: opsAnomaly.statusCode,
        metricValue: opsAnomaly.metricValue, threshold: opsAnomaly.threshold,
        acknowledged: opsAnomaly.acknowledged, acknowledgedAt: opsAnomaly.acknowledgedAt,
        occurredAt: opsAnomaly.occurredAt,
      }).from(opsAnomaly)
        .leftJoin(userAccount, eq(userAccount.id, opsAnomaly.userId))
        .where(where)
        .orderBy(desc(opsAnomaly.occurredAt), desc(opsAnomaly.id))
        .limit(size).offset((page - 1) * size);
      return { items, total: count?.n ?? 0, page, size, rules: RULE_LABELS };
    });
  }

  /** 扫描近 1 小时的运行日志与各子系统状态，生成去重后的异常行为记录。 */
  async scan(actor: OpsActor) {
    const windowStart = new Date(Date.now() - 3600_000);
    const created: string[] = [];
    await this.scoped(actor, async tx => {
      const t = actor.tenantId;
      const logs = await tx.select({
        requestId: opsRuntimeLog.requestId, userId: opsRuntimeLog.userId,
        method: opsRuntimeLog.method, route: opsRuntimeLog.route, statusCode: opsRuntimeLog.statusCode,
        durationMs: opsRuntimeLog.durationMs, message: opsRuntimeLog.message,
        occurredAt: opsRuntimeLog.occurredAt,
      }).from(opsRuntimeLog)
        .where(and(eq(opsRuntimeLog.tenantId, t), gte(opsRuntimeLog.occurredAt, windowStart)))
        .orderBy(desc(opsRuntimeLog.occurredAt)).limit(2000);

      const existing = await tx.select({ ruleCode: opsAnomaly.ruleCode, route: opsAnomaly.route })
        .from(opsAnomaly)
        .where(and(eq(opsAnomaly.tenantId, t), gte(opsAnomaly.occurredAt, windowStart)));
      const seen = new Set(existing.map(e => `${e.ruleCode}:${e.route ?? ''}`));

      const counts = { 500: 0, 403: 0, 401: 0, slow: 0, authFail: 0 };
      const slowThresholdMs = 3000;
      for (const log of logs) {
        const code = log.statusCode ?? 0;
        if (code >= 500) counts[500] += 1;
        if (code === 403) counts[403] += 1;
        if (code === 401) counts[401] += 1;
        if ((log.durationMs ?? 0) >= slowThresholdMs) counts.slow += 1;
        if (code === 401 && log.route?.includes('/auth/login')) counts.authFail += 1;
      }
      const candidates: Array<{ ruleCode: string; severity: 'critical' | 'warning' | 'info'; title: string; detail: string; threshold: number; metricValue: number; route?: string; statusCode?: number; userId?: string | null; requestId?: string | null }> = [];
      if (counts[500] >= 3) candidates.push({ ruleCode: 'HTTP_5XX', severity: 'critical', title: '服务端错误突增', detail: `近 1 小时出现 ${counts[500]} 次 5xx 响应`, threshold: 3, metricValue: counts[500], statusCode: 500 });
      if (counts[403] >= 5) candidates.push({ ruleCode: 'HTTP_403', severity: 'warning', title: '权限拒绝集中出现', detail: `近 1 小时出现 ${counts[403]} 次 403 响应`, threshold: 5, metricValue: counts[403], statusCode: 403 });
      if (counts.authFail >= 5) candidates.push({ ruleCode: 'AUTH_FAILURE', severity: 'warning', title: '登录失败频繁', detail: `近 1 小时登录失败 ${counts.authFail} 次，请检查是否存在撞库`, threshold: 5, metricValue: counts.authFail, route: '/api/v1/auth/login', statusCode: 401 });
      else if (counts[401] >= 20) candidates.push({ ruleCode: 'HTTP_401', severity: 'info', title: '认证失败集中出现', detail: `近 1 小时出现 ${counts[401]} 次 401 响应`, threshold: 20, metricValue: counts[401], statusCode: 401 });

      const slowest = logs.find(l => (l.durationMs ?? 0) >= slowThresholdMs);
      if (slowest) candidates.push({ ruleCode: 'SLOW_REQUEST', severity: 'warning', title: '慢请求', detail: `${slowest.method ?? ''} ${slowest.route ?? ''} 耗时 ${slowest.durationMs}ms`, threshold: slowThresholdMs, metricValue: slowest.durationMs ?? 0, route: slowest.route ?? undefined, requestId: slowest.requestId, userId: slowest.userId });

      const [toolFail] = await tx.select({ n: sql<number>`count(*)::int` }).from(aiToolCall)
        .where(and(eq(aiToolCall.tenantId, t), gte(aiToolCall.createdAt, windowStart), sql`${aiToolCall.status} not in ('ok','confirm_required')`));
      if ((toolFail?.n ?? 0) >= 3) candidates.push({ ruleCode: 'TOOL_FAILURE', severity: 'warning', title: '工具调用失败频繁', detail: `近 1 小时 ${toolFail?.n} 次工具调用失败`, threshold: 3, metricValue: toolFail?.n ?? 0 });

      const [aiTaskFail] = await tx.select({ n: sql<number>`count(*)::int` }).from(aiScheduledTaskRun)
        .where(and(eq(aiScheduledTaskRun.tenantId, t), gte(aiScheduledTaskRun.startedAt, windowStart), sql`${aiScheduledTaskRun.status} <> 'SUCCESS'`));
      if ((aiTaskFail?.n ?? 0) >= 2) candidates.push({ ruleCode: 'AI_RUN_FAILURE', severity: 'warning', title: 'AI 定时任务失败', detail: `近 1 小时 ${aiTaskFail?.n} 次 AI 定时任务失败`, threshold: 2, metricValue: aiTaskFail?.n ?? 0 });

      const [dead] = await tx.select({ n: sql<number>`count(*)::int` }).from(automationDeadLetter)
        .where(and(eq(automationDeadLetter.tenantId, t), eq(automationDeadLetter.status, 'OPEN')));
      if ((dead?.n ?? 0) >= 1) candidates.push({ ruleCode: 'AUTOMATION_DEAD_LETTER', severity: 'warning', title: '自动化死信堆积', detail: `${dead?.n} 条自动化死信待处理`, threshold: 1, metricValue: dead?.n ?? 0 });

      const [outbox] = await tx.select({ n: sql<number>`count(*)::int` }).from(outboxEvent)
        .where(and(eq(outboxEvent.tenantId, t), inArray(outboxEvent.status, ['FAILED', 'DEAD'])));
      if ((outbox?.n ?? 0) >= 5) candidates.push({ ruleCode: 'OUTBOX_BACKLOG', severity: 'critical', title: 'Outbox 事件积压', detail: `${outbox?.n} 条事件投递失败或进入死信`, threshold: 5, metricValue: outbox?.n ?? 0 });

      const [notifyFail] = await tx.select({ n: sql<number>`count(*)::int` }).from(notificationDispatch)
        .where(and(eq(notificationDispatch.tenantId, t), eq(notificationDispatch.status, 'FAILED')));
      if ((notifyFail?.n ?? 0) >= 3) candidates.push({ ruleCode: 'NOTIFICATION_FAILURE', severity: 'warning', title: '通知投递失败', detail: `${notifyFail?.n} 条通知投递失败`, threshold: 3, metricValue: notifyFail?.n ?? 0 });

      const [jobFail] = await tx.select({ n: sql<number>`count(*)::int` }).from(scheduledJob)
        .where(and(isNotNull(scheduledJob.lastStatus), ne(scheduledJob.lastStatus, 'SUCCESS')));
      if ((jobFail?.n ?? 0) >= 1) candidates.push({ ruleCode: 'SCHEDULED_JOB_FAILURE', severity: 'warning', title: '定时作业失败', detail: `${jobFail?.n} 个定时作业上次执行失败`, threshold: 1, metricValue: jobFail?.n ?? 0 });

      const admins = criticalCount(candidates)
        ? await tx.selectDistinct({ userId: userRole.userId })
            .from(userRole).innerJoin(role, eq(role.id, userRole.roleId))
            .where(and(eq(userRole.tenantId, t), eq(role.tenantId, t), eq(userRole.roleId, role.id), eq(role.roleCode, 'ADMIN')))
            .limit(20)
        : [];

      for (const c of candidates) {
        const key = `${c.ruleCode}:${c.route ?? ''}`;
        if (seen.has(key)) continue;
        seen.add(key);
        await tx.insert(opsAnomaly).values({
          tenantId: t, ruleCode: c.ruleCode, severity: c.severity, title: c.title,
          detail: c.detail.slice(0, 500), route: c.route ?? null, statusCode: c.statusCode ?? null,
          metricValue: c.metricValue, threshold: c.threshold,
          requestId: c.requestId?.slice(0, 64) ?? null, userId: c.userId ?? null,
        });
        created.push(c.ruleCode);
        if (c.severity === 'critical') {
          for (const admin of admins) {
            await pushNotification(tx, {
              tenantId: t, userId: admin.userId, type: 'SYSTEM',
              title: `【运维告警】${c.title}`, content: c.detail, link: '/settings?tab=ops',
            });
          }
        }
      }
    });
    return { created, count: created.length };
  }

  async trace(actor: OpsActor, requestId: string) {
    const rid = requestId.slice(0, 64);
    return this.scoped(actor, async tx => {
      const t = actor.tenantId;
      const logs = await tx.select().from(opsRuntimeLog)
        .where(and(eq(opsRuntimeLog.tenantId, t), eq(opsRuntimeLog.requestId, rid)))
        .orderBy(opsRuntimeLog.occurredAt).limit(100);
      const audits = await tx.select({
        id: auditEvent.id, action: auditEvent.action, resourceType: auditEvent.resourceType,
        resourceId: auditEvent.resourceId, payload: auditEvent.payload,
        userName: userAccount.displayName, occurredAt: auditEvent.occurredAt,
      }).from(auditEvent).leftJoin(userAccount, eq(userAccount.id, auditEvent.userId))
        .where(and(eq(auditEvent.tenantId, t), eq(auditEvent.requestId, rid)))
        .orderBy(auditEvent.occurredAt).limit(100);
      const toolCalls = await tx.select({
        id: aiToolCall.id, toolName: aiToolCall.toolName, status: aiToolCall.status,
        channel: aiToolCall.channel, durationMs: aiToolCall.durationMs, createdAt: aiToolCall.createdAt,
      }).from(aiToolCall).where(and(eq(aiToolCall.tenantId, t), sql`${aiToolCall.args}->>'requestId' = ${rid}`))
        .orderBy(aiToolCall.createdAt).limit(100);
      const anomalies = await tx.select({
        id: opsAnomaly.id, ruleCode: opsAnomaly.ruleCode, severity: opsAnomaly.severity,
        title: opsAnomaly.title, occurredAt: opsAnomaly.occurredAt,
      }).from(opsAnomaly).where(and(eq(opsAnomaly.tenantId, t), eq(opsAnomaly.requestId, rid))).limit(50);
      const timeline = [
        ...logs.map(l => ({ kind: 'log', at: l.occurredAt, data: l })),
        ...audits.map(a => ({ kind: 'audit', at: a.occurredAt, data: a })),
        ...toolCalls.map(c => ({ kind: 'tool', at: c.createdAt, data: c })),
        ...anomalies.map(a => ({ kind: 'anomaly', at: a.occurredAt, data: a })),
      ].sort((a, b) => new Date(a.at).getTime() - new Date(b.at).getTime());
      return { requestId: rid, logs, audits, toolCalls, anomalies, timeline };
    });
  }

  /** 定时巡检所有租户的异常行为与日志保留，不依赖任何用户会话。 */
  async scanAllTenants(): Promise<void> {
    const tenants = await this.database.select({ id: tenant.id }).from(tenant);
    for (const t of tenants) {
      await this.scan({ tenantId: t.id, userId: '', permissions: [] }).catch(() => undefined);
    }
  }

  async pruneOldLogs(days = 30): Promise<number> {
    const cutoff = new Date(Date.now() - Math.max(1, days) * 86400_000);
    const tenants = await this.database.select({ id: tenant.id }).from(tenant);
    let removed = 0;
    for (const t of tenants) {
      removed += await withTenant(this.database, t.id, async tx => {
        const deleted = await tx.delete(opsRuntimeLog)
          .where(and(eq(opsRuntimeLog.tenantId, t.id), lte(opsRuntimeLog.occurredAt, cutoff)))
          .returning({ id: opsRuntimeLog.id });
        return deleted.length;
      });
    }
    return removed;
  }

  async acknowledge(actor: OpsActor, id: string) {
    return this.scoped(actor, async tx => {
      const [row] = await tx.select().from(opsAnomaly)
        .where(and(eq(opsAnomaly.id, id), eq(opsAnomaly.tenantId, actor.tenantId))).limit(1);
      if (!row) return null;
      const [updated] = await tx.update(opsAnomaly).set({
        acknowledged: true, acknowledgedBy: actor.userId, acknowledgedAt: new Date(),
      }).where(and(eq(opsAnomaly.id, id), eq(opsAnomaly.tenantId, actor.tenantId))).returning();
      await this.audit.record(tx, {
        tenantId: actor.tenantId, userId: actor.userId,
        action: 'ops.anomaly.acknowledge', resourceType: 'ops_anomaly', resourceId: id,
        payload: { ruleCode: row.ruleCode },
      });
      return updated;
    });
  }
}

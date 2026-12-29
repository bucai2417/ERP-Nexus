import path from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { and, eq, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PERMISSIONS as P } from '@nexus/shared';
import * as schema from '../src/db/schema';
import type { Database } from '../src/db/client';
import { AuditService } from '../src/modules/platform/audit.service';
import { OpsService } from '../src/modules/platform/ops.service';
import { OpsController } from '../src/modules/platform/ops.controller';
import { setRuntimeLogSink } from '../src/common/observability';

const pg = new PGlite();
const db = drizzle(pg, { schema }) as unknown as Database;
const audit = new AuditService(db);
const ops = new OpsService(db, audit);
const controller = new OpsController(ops);

let tenantId = '';
let otherTenantId = '';
let userId = '';
let auditorId = '';
let tokenId = '';
const requestId = 'req-ops-trace-0001';

const viewerPerms = [P.SYSTEM_AUDIT_VIEW];
const adminPerms = [P.SYSTEM_AUDIT_VIEW, P.PLATFORM_TENANT_MANAGE];
const reqOf = (perms: string[] = adminPerms, uid = userId, tid = tenantId) => ({
  session: { tenantId: tid, userId: uid, permissions: perms, roles: [] },
  id: 'req-ops-http', ip: '127.0.0.1',
} as never);

beforeAll(async () => {
  await db.execute(sql`set row_security = off`);
  await migrate(db as never, { migrationsFolder: path.resolve(__dirname, '../migrations') });
  ops.onModuleInit();
  const [t1, t2] = await db.insert(schema.tenant).values([
    { tenantCode: 'OPS-1', tenantName: '运维租户' },
    { tenantCode: 'OPS-2', tenantName: '隔离租户' },
  ]).returning();
  tenantId = t1.id;
  otherTenantId = t2.id;
  const [u1, u2] = await db.insert(schema.userAccount).values([
    { loginName: 'ops-admin', displayName: '运维管理员', passwordHash: 'x' },
    { loginName: 'ops-auditor', displayName: '审计只读', passwordHash: 'x' },
  ]).returning();
  userId = u1.id;
  auditorId = u2.id;
  await db.insert(schema.userTenantMembership).values([
    { tenantId, userId: u1.id }, { tenantId, userId: u2.id },
  ]);
  const [role] = await db.insert(schema.role).values({ tenantId, roleCode: 'OPS_ADMIN', roleName: '运维管理员' }).returning();
  await db.insert(schema.userRole).values({ tenantId, userId, roleId: role.id });
  const perms = await db.select().from(schema.permission);
  const missing = [...new Set([...adminPerms, P.AI_ASSISTANT_USE])].filter(code => !perms.some(p => p.permissionCode === code));
  if (missing.length) {
    await db.insert(schema.permission).values(missing.map(code => ({ permissionCode: code, permissionName: code, moduleCode: 'system' })));
  }
  const allPerms = await db.select().from(schema.permission);
  await db.insert(schema.rolePermission).values(adminPerms.map(code => ({
    tenantId, roleId: role.id, permissionId: allPerms.find(p => p.permissionCode === code)!.id,
  }))).onConflictDoNothing();

  await ops.persistLogs([
    {
      tenantId, userId, requestId, level: 'error', category: 'http', method: 'GET',
      route: '/api/v1/sales/orders', statusCode: 500, durationMs: 4200, message: 'Internal error',
    },
    {
      tenantId, userId, requestId, level: 'warn', category: 'http', method: 'POST',
      route: '/api/v1/auth/login', statusCode: 401, durationMs: 120, message: 'Unauthorized',
    },
    {
      tenantId: otherTenantId, userId: auditorId, requestId, level: 'error', category: 'http',
      method: 'GET', route: '/api/v1/other', statusCode: 500, durationMs: 90, message: 'Other tenant',
    },
  ]);
  await db.insert(schema.aiToolCall).values({
    tenantId, userId, toolName: 'metric_sales', source: 'catalog', status: 'ok',
    durationMs: 45, channel: 'mcp', args: { requestId },
  });
  await db.insert(schema.opsAnomaly).values({
    tenantId, ruleCode: 'HTTP_5XX', severity: 'critical', title: '服务端错误突增',
    detail: '近 1 小时出现 3 次 5xx 响应', requestId, threshold: 3, metricValue: 3,
  });
  await db.insert(schema.opsAnomaly).values({
    tenantId: otherTenantId, ruleCode: 'HTTP_5XX', severity: 'critical', title: '其他租户异常',
  });
  const [token] = await db.insert(schema.apiToken).values({
    tenantId, userId, name: 'ops-token', tokenPrefix: 'nxpat_ops', tokenHash: 'x', scopes: adminPerms,
  }).returning();
  tokenId = token.id;
});

afterAll(async () => {
  ops.onModuleDestroy();
  await pg.close();
});

describe('管理员运维中心：运行日志、功能调用、异常行为与系统情况', () => {
  it('运行日志按租户隔离并支持级别/路由/关键字筛选', async () => {
    const all = await controller.logs(reqOf(), {});
    expect(all.total).toBe(2);
    expect(all.items.every(x => x.requestId === requestId)).toBe(true);
    expect(all.items.some(x => x.message === 'Other tenant')).toBe(false);
    const errors = await controller.logs(reqOf(), { level: 'error', keyword: 'sales' });
    expect(errors.total).toBe(1);
    expect(errors.items[0].statusCode).toBe(500);
    const byStatus = await controller.logs(reqOf(), { status: '401' });
    expect(byStatus.total).toBe(1);
  });

  it('系统总览聚合运行、调用、队列、作业与安全指标', async () => {
    const o = await controller.overview(reqOf());
    expect(o.runtime.tenantRequests24h).toBe(2);
    expect(o.runtime.tenantErrors24h).toBe(1);
    expect(o.runtime.avgDurationMs).toBeGreaterThan(0);
    expect(o.anomalies.open).toBe(1);
    expect(o.anomalies.critical).toBe(1);
    expect(o.calls.toolCalls24h).toBeGreaterThanOrEqual(1);
    expect(o.security.activeApiTokens).toBe(1);
  });

  it('功能调用统计按工具、渠道、路由与自动化动作聚合', async () => {
    const c = await controller.calls(reqOf(), { days: 7 });
    expect(c.days).toBe(7);
    expect(c.byTool).toContainEqual(expect.objectContaining({ name: 'metric_sales', calls: 1, mcpCalls: 1 }));
    expect(c.byChannel).toContainEqual(expect.objectContaining({ channel: 'mcp', calls: 1 }));
    expect(c.byRoute.some(r => r.route === '/api/v1/sales/orders' && r.serverErrors === 1)).toBe(true);
    expect(c.trend.length).toBeGreaterThanOrEqual(1);
  });

  it('异常扫描生成去重异常，审计只读不能扫描或确认', async () => {
    await expect(controller.scan(reqOf(viewerPerms))).rejects.toMatchObject({ response: { code: 'PERM_DENIED' } });
    await ops.persistLogs(Array.from({ length: 5 }, (_, i) => ({
      tenantId, userId, requestId: `req-auth-fail-${i}`, level: 'warn' as const, category: 'http' as const,
      method: 'POST', route: '/api/v1/auth/login', statusCode: 401, durationMs: 60, message: 'Unauthorized',
    })));
    const scan = await controller.scan(reqOf());
    expect(scan.created).toContain('SLOW_REQUEST');
    expect(scan.created).toContain('AUTH_FAILURE');
    const second = await controller.scan(reqOf());
    expect(second.count).toBe(0);
    const list = await controller.anomalies(reqOf(), { acknowledged: 'false' });
    expect(list.total).toBeGreaterThanOrEqual(3);
    expect(list.rules.HTTP_5XX).toBeTruthy();
    const [anomaly] = await db.select().from(schema.opsAnomaly)
      .where(and(eq(schema.opsAnomaly.tenantId, tenantId), eq(schema.opsAnomaly.ruleCode, 'SLOW_REQUEST')));
    await expect(controller.acknowledge(reqOf(viewerPerms), anomaly.id)).rejects.toMatchObject({ response: { code: 'PERM_DENIED' } });
    const acked = await controller.acknowledge(reqOf(), anomaly.id);
    expect(acked.acknowledged).toBe(true);
    const auditRows = await db.select().from(schema.auditEvent)
      .where(and(eq(schema.auditEvent.tenantId, tenantId), eq(schema.auditEvent.action, 'ops.anomaly.acknowledge')));
    expect(auditRows.length).toBe(1);
  });

  it('调用链按 requestId 串联日志、审计与工具调用且不跨租户', async () => {
    const trace = await controller.trace(reqOf(), requestId);
    expect(trace.logs.length).toBe(2);
    expect(trace.toolCalls.length).toBe(1);
    expect(trace.anomalies.length).toBeGreaterThanOrEqual(1);
    expect(trace.timeline.length).toBe(trace.logs.length + trace.toolCalls.length + trace.anomalies.length);
    const other = await controller.trace(reqOf(adminPerms, auditorId, otherTenantId), requestId);
    expect(other.logs.length).toBe(1);
    expect(other.toolCalls.length).toBe(0);
    expect(tokenId).toBeTruthy();
  });

  it('定时作业失败纳入异常扫描，严重异常站内通知管理员', async () => {
    setRuntimeLogSink(null);
    await db.insert(schema.scheduledJob).values({
      jobCode: 'OPS_FAIL_JOB', jobName: '失败作业', intervalSeconds: 600, lastStatus: 'FAILED',
    }).onConflictDoNothing();
    await db.insert(schema.outboxEvent).values(Array.from({ length: 5 }, (_, i) => ({
      tenantId, eventType: 'OPS_TEST', aggregateType: 'test', aggregateId: `ops-${i}`,
      payload: {}, status: 'FAILED',
    })));
    const [adminRole] = await db.insert(schema.role).values({
      tenantId, roleCode: 'ADMIN', roleName: '系统管理员', isSystem: true,
    }).onConflictDoNothing().returning();
    const role = adminRole ?? (await db.select().from(schema.role)
      .where(and(eq(schema.role.tenantId, tenantId), eq(schema.role.roleCode, 'ADMIN'))))[0];
    await db.insert(schema.userRole).values({ tenantId, userId, roleId: role.id }).onConflictDoNothing();
    const scan = await controller.scan(reqOf());
    expect(scan.created).toContain('SCHEDULED_JOB_FAILURE');
    expect(scan.created).toContain('OUTBOX_BACKLOG');
    const notifications = await db.select().from(schema.notification)
      .where(and(eq(schema.notification.tenantId, tenantId), eq(schema.notification.userId, userId)));
    expect(notifications.some(n => n.title.includes('运维告警'))).toBe(true);
  });
});

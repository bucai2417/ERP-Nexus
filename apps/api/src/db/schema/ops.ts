import { pgTable, index, varchar, uuid, timestamp, jsonb, integer, boolean } from 'drizzle-orm/pg-core';
import { v7 as uuidv7 } from 'uuid';
import { tenant } from './tenant';

/** 结构化运行日志（HTTP 请求与关键异常），按租户隔离并支持按 requestId 串联调用链。 */
export const opsRuntimeLog = pgTable(
  'ops_runtime_log',
  {
    id: uuid('id').primaryKey().$defaultFn(() => uuidv7()),
    tenantId: uuid('tenant_id').notNull(),
    userId: uuid('user_id'),
    requestId: varchar('request_id', { length: 64 }).notNull(),
    level: varchar('level', { length: 12 }).notNull().default('info'),
    category: varchar('category', { length: 24 }).notNull().default('http'),
    method: varchar('method', { length: 12 }),
    route: varchar('route', { length: 300 }),
    statusCode: integer('status_code'),
    durationMs: integer('duration_ms'),
    message: varchar('message', { length: 500 }),
    details: jsonb('details').$type<Record<string, unknown>>(),
    occurredAt: timestamp('occurred_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('idx_ops_runtime_log_tenant_time').on(t.tenantId, t.occurredAt),
    index('idx_ops_runtime_log_request').on(t.tenantId, t.requestId),
    index('idx_ops_runtime_log_route').on(t.tenantId, t.route, t.occurredAt),
  ],
);

/** 运维异常行为记录：由定时扫描或请求钩子生成的风险/故障事件，可确认处理。 */
export const opsAnomaly = pgTable(
  'ops_anomaly',
  {
    id: uuid('id').primaryKey().$defaultFn(() => uuidv7()),
    tenantId: uuid('tenant_id').notNull(),
    userId: uuid('user_id'),
    ruleCode: varchar('rule_code', { length: 60 }).notNull(),
    severity: varchar('severity', { length: 12 }).notNull().default('warning'),
    title: varchar('title', { length: 200 }).notNull(),
    detail: varchar('detail', { length: 500 }),
    requestId: varchar('request_id', { length: 64 }),
    route: varchar('route', { length: 300 }),
    statusCode: integer('status_code'),
    metricValue: integer('metric_value'),
    threshold: integer('threshold'),
    acknowledged: boolean('acknowledged').notNull().default(false),
    acknowledgedBy: uuid('acknowledged_by'),
    acknowledgedAt: timestamp('acknowledged_at', { withTimezone: true }),
    occurredAt: timestamp('occurred_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('idx_ops_anomaly_tenant_time').on(t.tenantId, t.occurredAt),
    index('idx_ops_anomaly_state').on(t.tenantId, t.acknowledged, t.severity, t.occurredAt),
  ],
);

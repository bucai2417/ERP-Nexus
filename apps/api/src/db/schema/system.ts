import { pgTable, index, uniqueIndex, primaryKey, varchar, uuid, timestamp, jsonb, integer } from 'drizzle-orm/pg-core';
import { v7 as uuidv7 } from 'uuid';

export const auditEvent = pgTable(
  'audit_event',
  {
    id: uuid('id').primaryKey().$defaultFn(() => uuidv7()),
    tenantId: uuid('tenant_id').notNull(),
    userId: uuid('user_id'),
    action: varchar('action', { length: 100 }).notNull(),
    resourceType: varchar('resource_type', { length: 100 }).notNull(),
    resourceId: varchar('resource_id', { length: 100 }),
    payload: jsonb('payload').$type<Record<string, unknown>>(),
    requestId: varchar('request_id', { length: 64 }),
    clientIp: varchar('client_ip', { length: 64 }),
    occurredAt: timestamp('occurred_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('idx_audit_tenant_time').on(t.tenantId, t.occurredAt)],
);

export const outboxEvent = pgTable(
  'outbox_event',
  {
    id: uuid('id').primaryKey().$defaultFn(() => uuidv7()),
    tenantId: uuid('tenant_id').notNull(),
    eventType: varchar('event_type', { length: 100 }).notNull(),
    aggregateType: varchar('aggregate_type', { length: 100 }).notNull(),
    aggregateId: varchar('aggregate_id', { length: 100 }).notNull(),
    payload: jsonb('payload').$type<Record<string, unknown>>().notNull(),
    status: varchar('status', { length: 30 }).notNull().default('PENDING'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    publishedAt: timestamp('published_at', { withTimezone: true }),
  },
  (t) => [index('idx_outbox_status').on(t.status, t.createdAt)],
);

export const documentSequence = pgTable(
  'document_sequence',
  {
    tenantId: uuid('tenant_id').notNull(),
    scope: varchar('scope', { length: 100 }).notNull(),
    periodKey: varchar('period_key', { length: 20 }).notNull(),
    nextVal: integer('next_val').notNull().default(1),
  },
  (t) => [primaryKey({ columns: [t.tenantId, t.scope, t.periodKey] })],
);

export const idempotencyKey = pgTable(
  'idempotency_key',
  {
    id: uuid('id').primaryKey().$defaultFn(() => uuidv7()),
    tenantId: uuid('tenant_id').notNull(),
    key: varchar('key', { length: 100 }).notNull(),
    requestHash: varchar('request_hash', { length: 128 }).notNull(),
    responseStatus: integer('response_status'),
    responseBody: jsonb('response_body'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  },
  (t) => [uniqueIndex('uk_idempotency').on(t.tenantId, t.key)],
);

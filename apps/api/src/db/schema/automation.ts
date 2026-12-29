import { pgTable, uniqueIndex, index, varchar, uuid, timestamp, boolean, integer, numeric, jsonb } from 'drizzle-orm/pg-core';
import { v7 as uuidv7 } from 'uuid';
import { tenant } from './tenant';
import { warehouse } from './inventory';
import { material, supplier } from './masterdata';

export const automationRule = pgTable(
  'automation_rule',
  {
    id: uuid('id').primaryKey().$defaultFn(() => uuidv7()),
    tenantId: uuid('tenant_id').notNull().references(() => tenant.id),
    name: varchar('name', { length: 100 }).notNull(),
    triggerType: varchar('trigger_type', { length: 40 }).notNull(),
    conditions: jsonb('conditions').$type<Record<string, unknown>>(),
    actionType: varchar('action_type', { length: 40 }).notNull(),
    actionConfig: jsonb('action_config').$type<Record<string, unknown>>(),
    enabled: boolean('enabled').notNull().default(true),
    runCount: integer('run_count').notNull().default(0),
    lastRunAt: timestamp('last_run_at', { withTimezone: true }),
    createdBy: uuid('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('uk_automation_rule_name').on(t.tenantId, t.name)],
);

export const automationRun = pgTable(
  'automation_run',
  {
    id: uuid('id').primaryKey().$defaultFn(() => uuidv7()),
    tenantId: uuid('tenant_id').notNull().references(() => tenant.id),
    ruleId: uuid('rule_id'),
    ruleName: varchar('rule_name', { length: 100 }).notNull(),
    kind: varchar('kind', { length: 20 }).notNull().default('RULE'),
    triggerType: varchar('trigger_type', { length: 40 }),
    entityType: varchar('entity_type', { length: 40 }),
    entityId: uuid('entity_id'),
    entityNo: varchar('entity_no', { length: 80 }),
    actionType: varchar('action_type', { length: 40 }).notNull(),
    status: varchar('status', { length: 20 }).notNull().default('SUCCESS'),
    message: varchar('message', { length: 500 }),
    retryCount: integer('retry_count').notNull().default(0),
    attemptNo: integer('attempt_no').notNull().default(1),
    eventPayload: jsonb('event_payload').$type<Record<string, unknown>>(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('idx_automation_run_time').on(t.tenantId, t.createdAt),
    index('idx_automation_run_status').on(t.tenantId, t.status, t.createdAt),
    index('idx_automation_run_rule').on(t.tenantId, t.ruleId, t.createdAt),
  ],
);

export const automationDeadLetter = pgTable(
  'automation_dead_letter',
  {
    id: uuid('id').primaryKey().$defaultFn(() => uuidv7()),
    tenantId: uuid('tenant_id').notNull().references(() => tenant.id),
    ruleId: uuid('rule_id'),
    ruleName: varchar('rule_name', { length: 100 }).notNull(),
    runId: uuid('run_id'),
    triggerType: varchar('trigger_type', { length: 40 }),
    entityType: varchar('entity_type', { length: 40 }),
    entityId: uuid('entity_id'),
    entityNo: varchar('entity_no', { length: 80 }),
    actionType: varchar('action_type', { length: 40 }).notNull(),
    eventPayload: jsonb('event_payload').$type<Record<string, unknown>>(),
    error: varchar('error', { length: 500 }),
    attempts: integer('attempts').notNull().default(1),
    status: varchar('status', { length: 20 }).notNull().default('OPEN'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('idx_automation_dead_letter_tenant').on(t.tenantId, t.status, t.createdAt)],
);

export const reorderPolicy = pgTable(
  'reorder_policy',
  {
    id: uuid('id').primaryKey().$defaultFn(() => uuidv7()),
    tenantId: uuid('tenant_id').notNull().references(() => tenant.id),
    warehouseId: uuid('warehouse_id').notNull().references(() => warehouse.id),
    materialId: uuid('material_id').notNull().references(() => material.id),
    supplierId: uuid('supplier_id').notNull().references(() => supplier.id),
    minQty: numeric('min_qty', { precision: 20, scale: 6 }).notNull(),
    maxQty: numeric('max_qty', { precision: 20, scale: 6 }).notNull(),
    enabled: boolean('enabled').notNull().default(true),
    lastTriggeredAt: timestamp('last_triggered_at', { withTimezone: true }),
    createdBy: uuid('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('uk_reorder_policy').on(t.tenantId, t.warehouseId, t.materialId)],
);

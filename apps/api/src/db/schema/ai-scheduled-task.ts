import { pgTable, index, uniqueIndex, varchar, uuid, timestamp, boolean, integer, jsonb } from 'drizzle-orm/pg-core';
import type { AiTaskScheduleConfig } from '@nexus/shared';
import { v7 as uuidv7 } from 'uuid';
import { tenant } from './tenant';

export const aiScheduledTask = pgTable(
  'ai_scheduled_task',
  {
    id: uuid('id').primaryKey().$defaultFn(() => uuidv7()),
    tenantId: uuid('tenant_id').notNull().references(() => tenant.id),
    createdBy: uuid('created_by').notNull(),
    name: varchar('name', { length: 100 }).notNull(),
    question: varchar('question', { length: 2000 }).notNull(),
    scheduleType: varchar('schedule_type', { length: 20 }).notNull(),
    scheduleConfig: jsonb('schedule_config').$type<AiTaskScheduleConfig>().notNull(),
    nextRunAt: timestamp('next_run_at', { withTimezone: true }).notNull(),
    lastRunAt: timestamp('last_run_at', { withTimezone: true }),
    status: varchar('status', { length: 20 }).notNull().default('ACTIVE'),
    consecutiveFailures: integer('consecutive_failures').notNull().default(0),
    conversationId: uuid('conversation_id'),
    ragMode: varchar('rag_mode', { length: 20 }),
    outputStyle: varchar('output_style', { length: 20 }),
    kbIds: jsonb('kb_ids').$type<string[]>(),
    notifyUserId: uuid('notify_user_id'),
    notifyOnSuccess: boolean('notify_on_success').notNull().default(true),
    notifyOnFailure: boolean('notify_on_failure').notNull().default(true),
    createTodoOnSuccess: boolean('create_todo_on_success').notNull().default(false),
    emitEventOnSuccess: boolean('emit_event_on_success').notNull().default(false),
    timeoutSeconds: integer('timeout_seconds').notNull().default(120),
    maxRuns: integer('max_runs'),
    runCount: integer('run_count').notNull().default(0),
    lastError: varchar('last_error', { length: 500 }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('uk_ai_scheduled_task_name').on(t.tenantId, t.createdBy, t.name),
    index('idx_ai_scheduled_task_due').on(t.tenantId, t.status, t.nextRunAt),
  ],
);

export const aiScheduledTaskRun = pgTable(
  'ai_scheduled_task_run',
  {
    id: uuid('id').primaryKey().$defaultFn(() => uuidv7()),
    tenantId: uuid('tenant_id').notNull().references(() => tenant.id),
    taskId: uuid('task_id').notNull().references(() => aiScheduledTask.id, { onDelete: 'cascade' }),
    triggerType: varchar('trigger_type', { length: 20 }).notNull().default('SCHEDULED'),
    status: varchar('status', { length: 20 }).notNull().default('SUCCESS'),
    startedAt: timestamp('started_at', { withTimezone: true }).notNull().defaultNow(),
    finishedAt: timestamp('finished_at', { withTimezone: true }),
    durationMs: integer('duration_ms'),
    answerSummary: varchar('answer_summary', { length: 2000 }),
    error: varchar('error', { length: 500 }),
    tokens: integer('tokens'),
    conversationId: uuid('conversation_id'),
    turnId: uuid('turn_id'),
  },
  (t) => [
    index('idx_ai_scheduled_task_run_time').on(t.tenantId, t.taskId, t.startedAt),
    index('idx_ai_scheduled_task_run_status').on(t.tenantId, t.status, t.startedAt),
  ],
);

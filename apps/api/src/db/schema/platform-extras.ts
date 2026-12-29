import { pgTable, index, uniqueIndex, varchar, uuid, timestamp, jsonb, boolean, integer, text } from 'drizzle-orm/pg-core';
import { v7 as uuidv7 } from 'uuid';
import { tenant } from './tenant';

export const fieldChangeLog = pgTable(
  'field_change_log',
  {
    id: uuid('id').primaryKey().$defaultFn(() => uuidv7()),
    tenantId: uuid('tenant_id').notNull().references(() => tenant.id),
    entityType: varchar('entity_type', { length: 40 }).notNull(),
    entityId: uuid('entity_id').notNull(),
    entityNo: varchar('entity_no', { length: 80 }),
    field: varchar('field', { length: 100 }).notNull(),
    fieldLabel: varchar('field_label', { length: 100 }),
    oldValue: text('old_value'),
    newValue: text('new_value'),
    changedBy: uuid('changed_by'),
    changedAt: timestamp('changed_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('idx_field_change_entity').on(t.tenantId, t.entityType, t.entityId, t.changedAt)],
);

export const printTemplate = pgTable(
  'print_template',
  {
    id: uuid('id').primaryKey().$defaultFn(() => uuidv7()),
    tenantId: uuid('tenant_id').notNull().references(() => tenant.id),
    entityType: varchar('entity_type', { length: 40 }).notNull(),
    name: varchar('name', { length: 100 }).notNull(),
    config: jsonb('config').$type<Record<string, unknown>>().notNull(),
    createdBy: uuid('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('uk_print_template_name').on(t.tenantId, t.entityType, t.name)],
);

export const printRecord = pgTable(
  'print_record',
  {
    id: uuid('id').primaryKey().$defaultFn(() => uuidv7()),
    tenantId: uuid('tenant_id').notNull().references(() => tenant.id),
    templateId: uuid('template_id'),
    templateName: varchar('template_name', { length: 100 }),
    entityType: varchar('entity_type', { length: 40 }).notNull(),
    entityId: uuid('entity_id').notNull(),
    entityNo: varchar('entity_no', { length: 80 }),
    printedBy: uuid('printed_by'),
    printedAt: timestamp('printed_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('idx_print_record_entity').on(t.tenantId, t.entityType, t.entityId, t.printedAt)],
);

export const fileAttachment = pgTable(
  'file_attachment',
  {
    id: uuid('id').primaryKey().$defaultFn(() => uuidv7()),
    tenantId: uuid('tenant_id').notNull().references(() => tenant.id),
    entityType: varchar('entity_type', { length: 40 }).notNull(),
    entityId: uuid('entity_id').notNull(),
    fileName: varchar('file_name', { length: 200 }).notNull(),
    mimeType: varchar('mime_type', { length: 100 }).notNull().default('application/octet-stream'),
    size: integer('size').notNull(),
    storageKey: varchar('storage_key', { length: 100 }).notNull(),
    uploadedBy: uuid('uploaded_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('idx_file_attachment_entity').on(t.tenantId, t.entityType, t.entityId),
    index('idx_file_attachment_tenant_recent').on(t.tenantId, t.createdAt, t.id),
    index('idx_file_attachment_entity_recent').on(t.tenantId, t.entityType, t.entityId, t.createdAt),
  ],
);

export const fileBlob = pgTable(
  'file_blob',
  {
    sha256: varchar('sha256', { length: 64 }).notNull(),
    tenantId: uuid('tenant_id').notNull().references(() => tenant.id),
    size: integer('size').notNull(),
    mimeType: varchar('mime_type', { length: 100 }).notNull(),
    storageKey: varchar('storage_key', { length: 200 }).notNull(),
    refCount: integer('ref_count').notNull().default(1),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('file_blob_tenant_sha256_pk').on(t.tenantId, t.sha256)],
);

/** 全局作业注册表（系统级，不区分租户）。 */
export const scheduledJob = pgTable(
  'scheduled_job',
  {
    id: uuid('id').primaryKey().$defaultFn(() => uuidv7()),
    jobCode: varchar('job_code', { length: 60 }).notNull(),
    jobName: varchar('job_name', { length: 100 }).notNull(),
    description: varchar('description', { length: 500 }),
    intervalSeconds: integer('interval_seconds').notNull().default(600),
    enabled: boolean('enabled').notNull().default(true),
    lastRunAt: timestamp('last_run_at', { withTimezone: true }),
    lastStatus: varchar('last_status', { length: 20 }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('uk_scheduled_job_code').on(t.jobCode)],
);

export const scheduledJobRun = pgTable(
  'scheduled_job_run',
  {
    id: uuid('id').primaryKey().$defaultFn(() => uuidv7()),
    jobCode: varchar('job_code', { length: 60 }).notNull(),
    triggerType: varchar('trigger_type', { length: 20 }).notNull().default('MANUAL'),
    status: varchar('status', { length: 20 }).notNull().default('SUCCESS'),
    startedAt: timestamp('started_at', { withTimezone: true }).notNull().defaultNow(),
    finishedAt: timestamp('finished_at', { withTimezone: true }),
    durationMs: integer('duration_ms'),
    message: varchar('message', { length: 500 }),
    triggeredBy: uuid('triggered_by'),
    result: jsonb('result').$type<Record<string, unknown>>(),
  },
  (t) => [index('idx_scheduled_job_run_job').on(t.jobCode, t.startedAt)],
);

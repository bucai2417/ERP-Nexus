import { pgTable, index, uniqueIndex, varchar, uuid, timestamp, boolean, integer, jsonb, text } from 'drizzle-orm/pg-core';
import { v7 as uuidv7 } from 'uuid';
import { tenant } from './tenant';

export const dataBackup = pgTable(
  'data_backup',
  {
    id: uuid('id').primaryKey().$defaultFn(() => uuidv7()),
    tenantId: uuid('tenant_id').notNull().references(() => tenant.id),
    fileName: varchar('file_name', { length: 200 }).notNull(),
    size: integer('size').notNull().default(0),
    note: varchar('note', { length: 300 }),
    tableCounts: jsonb('table_counts').$type<Record<string, number>>(),
    createdBy: uuid('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('idx_data_backup_tenant').on(t.tenantId, t.createdAt)],
);

export const backupPolicy = pgTable(
  'backup_policy',
  {
    tenantId: uuid('tenant_id').primaryKey().references(() => tenant.id),
    enabled: boolean('enabled').notNull().default(false),
    intervalHours: integer('interval_hours').notNull().default(24),
    keepCount: integer('keep_count').notNull().default(14),
    lastRunAt: timestamp('last_run_at', { withTimezone: true }),
    lastStatus: varchar('last_status', { length: 20 }),
    lastError: varchar('last_error', { length: 300 }),
    updatedBy: uuid('updated_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
);

export const integrationConfig = pgTable(
  'integration_config',
  {
    id: uuid('id').primaryKey().$defaultFn(() => uuidv7()),
    tenantId: uuid('tenant_id').notNull().references(() => tenant.id),
    provider: varchar('provider', { length: 40 }).notNull(),
    config: jsonb('config').$type<Record<string, unknown>>().notNull().default({}),
    secretsEncrypted: text('secrets_encrypted'),
    enabled: boolean('enabled').notNull().default(false),
    lastTestAt: timestamp('last_test_at', { withTimezone: true }),
    lastTestStatus: varchar('last_test_status', { length: 300 }),
    updatedBy: uuid('updated_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('uk_integration_provider').on(t.tenantId, t.provider)],
);

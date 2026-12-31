import { pgTable, uniqueIndex, index, varchar, uuid, timestamp, boolean, integer, text } from 'drizzle-orm/pg-core';
import { v7 as uuidv7 } from 'uuid';
import { tenant } from './tenant';

export const dataSource = pgTable(
  'data_source',
  {
    id: uuid('id').primaryKey().$defaultFn(() => uuidv7()),
    tenantId: uuid('tenant_id').notNull().references(() => tenant.id),
    code: varchar('code', { length: 50 }).notNull(),
    name: varchar('name', { length: 100 }).notNull(),
    sourceType: varchar('source_type', { length: 20 }).notNull().default('REST_JSON'),
    url: varchar('url', { length: 500 }).notNull(),
    authType: varchar('auth_type', { length: 20 }).notNull().default('NONE'),
    authToken: varchar('auth_token', { length: 500 }),
    authTokenEncrypted: varchar('auth_token_encrypted', { length: 1200 }),
    targetKind: varchar('target_kind', { length: 20 }).notNull().default('customers'),
    enabled: boolean('enabled').notNull().default(true),
    remark: text('remark'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('uk_data_source_code').on(t.tenantId, t.code)],
);

export const dataSourceRun = pgTable(
  'data_source_run',
  {
    id: uuid('id').primaryKey().$defaultFn(() => uuidv7()),
    tenantId: uuid('tenant_id').notNull().references(() => tenant.id),
    dataSourceId: uuid('data_source_id').notNull().references(() => dataSource.id),
    status: varchar('status', { length: 20 }).notNull().default('SUCCESS'),
    fetched: integer('fetched').notNull().default(0),
    imported: integer('imported').notNull().default(0),
    failed: integer('failed').notNull().default(0),
    message: varchar('message', { length: 500 }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('idx_data_source_run').on(t.tenantId, t.dataSourceId, t.createdAt)],
);

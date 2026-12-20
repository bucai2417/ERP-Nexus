import { pgTable, uniqueIndex, varchar, uuid, timestamp, boolean, integer, jsonb } from 'drizzle-orm/pg-core';
import { v7 as uuidv7 } from 'uuid';
import { tenant } from './tenant';

export const customFieldDefinition = pgTable(
  'custom_field_definition',
  {
    id: uuid('id').primaryKey().$defaultFn(() => uuidv7()),
    tenantId: uuid('tenant_id').notNull().references(() => tenant.id),
    objectType: varchar('object_type', { length: 30 }).notNull(),
    fieldCode: varchar('field_code', { length: 30 }).notNull(),
    fieldName: varchar('field_name', { length: 50 }).notNull(),
    fieldType: varchar('field_type', { length: 20 }).notNull().default('TEXT'),
    required: boolean('required').notNull().default(false),
    options: jsonb('options').$type<string[]>(),
    sortOrder: integer('sort_order').notNull().default(0),
    enabled: boolean('enabled').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('uk_custom_field_code').on(t.tenantId, t.objectType, t.fieldCode)],
);

export const customFieldValue = pgTable(
  'custom_field_value',
  {
    id: uuid('id').primaryKey().$defaultFn(() => uuidv7()),
    tenantId: uuid('tenant_id').notNull().references(() => tenant.id),
    objectType: varchar('object_type', { length: 30 }).notNull(),
    objectId: uuid('object_id').notNull(),
    values: jsonb('values').$type<Record<string, unknown>>().notNull().default({}),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('uk_custom_field_value').on(t.tenantId, t.objectType, t.objectId)],
);

export const reportSubscription = pgTable(
  'report_subscription',
  {
    id: uuid('id').primaryKey().$defaultFn(() => uuidv7()),
    tenantId: uuid('tenant_id').notNull().references(() => tenant.id),
    name: varchar('name', { length: 100 }).notNull(),
    reportType: varchar('report_type', { length: 30 }).notNull(),
    intervalMinutes: integer('interval_minutes').notNull().default(1440),
    enabled: boolean('enabled').notNull().default(true),
    lastRunAt: timestamp('last_run_at', { withTimezone: true }),
    createdBy: uuid('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('uk_report_subscription_name').on(t.tenantId, t.name)],
);

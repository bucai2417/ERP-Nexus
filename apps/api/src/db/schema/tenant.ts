import { pgTable, uniqueIndex, varchar, uuid, timestamp } from 'drizzle-orm/pg-core';
import { v7 as uuidv7 } from 'uuid';

export const tenant = pgTable(
  'tenant',
  {
    id: uuid('id').primaryKey().$defaultFn(() => uuidv7()),
    tenantCode: varchar('tenant_code', { length: 50 }).notNull(),
    tenantName: varchar('tenant_name', { length: 200 }).notNull(),
    deploymentMode: varchar('deployment_mode', { length: 30 }).notNull().default('SAAS'),
    status: varchar('status', { length: 30 }).notNull().default('ACTIVE'),
    defaultLocale: varchar('default_locale', { length: 20 }).notNull().default('zh-CN'),
    defaultCurrency: varchar('default_currency', { length: 3 }).notNull().default('CNY'),
    timezone: varchar('timezone', { length: 64 }).notNull().default('Asia/Shanghai'),
    voucherReviewMode: varchar('voucher_review_mode', { length: 20 }).notNull().default('IMMEDIATE'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('uk_tenant_code').on(t.tenantCode)],
);

export const legalEntity = pgTable(
  'legal_entity',
  {
    id: uuid('id').primaryKey().$defaultFn(() => uuidv7()),
    tenantId: uuid('tenant_id').notNull().references(() => tenant.id),
    entityCode: varchar('entity_code', { length: 50 }).notNull(),
    entityName: varchar('entity_name', { length: 200 }).notNull(),
    baseCurrency: varchar('base_currency', { length: 3 }).notNull().default('CNY'),
    countryCode: varchar('country_code', { length: 2 }).notNull().default('CN'),
    status: varchar('status', { length: 30 }).notNull().default('ACTIVE'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('uk_legal_entity_code').on(t.tenantId, t.entityCode)],
);

export const orgUnit = pgTable(
  'org_unit',
  {
    id: uuid('id').primaryKey().$defaultFn(() => uuidv7()),
    tenantId: uuid('tenant_id').notNull().references(() => tenant.id),
    parentId: uuid('parent_id'),
    legalEntityId: uuid('legal_entity_id').references(() => legalEntity.id),
    orgCode: varchar('org_code', { length: 50 }).notNull(),
    orgName: varchar('org_name', { length: 200 }).notNull(),
    orgType: varchar('org_type', { length: 30 }).notNull().default('DEPARTMENT'),
    status: varchar('status', { length: 30 }).notNull().default('ACTIVE'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('uk_org_unit_code').on(t.tenantId, t.orgCode)],
);

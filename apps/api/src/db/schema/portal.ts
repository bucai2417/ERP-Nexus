import { pgTable, uniqueIndex, index, varchar, uuid, timestamp, text } from 'drizzle-orm/pg-core';
import { v7 as uuidv7 } from 'uuid';
import { tenant } from './tenant';

export const portalToken = pgTable(
  'portal_token',
  {
    id: uuid('id').primaryKey().$defaultFn(() => uuidv7()),
    tenantId: uuid('tenant_id').notNull().references(() => tenant.id),
    partyType: varchar('party_type', { length: 20 }).notNull(),
    partyId: uuid('party_id').notNull(),
    token: varchar('token', { length: 64 }).notNull(),
    status: varchar('status', { length: 20 }).notNull().default('ACTIVE'),
    expiresAt: timestamp('expires_at', { withTimezone: true }),
    remark: text('remark'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('uk_portal_token_token').on(t.token),
    index('idx_portal_token_party').on(t.tenantId, t.partyType, t.partyId),
  ],
);

export const portalRecord = pgTable(
  'portal_record',
  {
    id: uuid('id').primaryKey().$defaultFn(() => uuidv7()),
    tenantId: uuid('tenant_id').notNull().references(() => tenant.id),
    partyType: varchar('party_type', { length: 20 }).notNull(),
    partyId: uuid('party_id').notNull(),
    action: varchar('action', { length: 30 }).notNull(),
    orderType: varchar('order_type', { length: 30 }),
    orderId: uuid('order_id'),
    orderNo: varchar('order_no', { length: 50 }),
    remark: varchar('remark', { length: 500 }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('idx_portal_record_party').on(t.tenantId, t.partyId, t.action)],
);

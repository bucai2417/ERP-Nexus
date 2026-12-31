import { pgTable, uniqueIndex, index, varchar, uuid, timestamp, boolean, integer } from 'drizzle-orm/pg-core';
import { v7 as uuidv7 } from 'uuid';
import { tenant } from './tenant';

export const notificationChannel = pgTable(
  'notification_channel',
  {
    id: uuid('id').primaryKey().$defaultFn(() => uuidv7()),
    tenantId: uuid('tenant_id').notNull().references(() => tenant.id),
    channelType: varchar('channel_type', { length: 20 }).notNull().default('WECOM'),
    webhookUrl: varchar('webhook_url', { length: 500 }).notNull(),
    secret: varchar('secret', { length: 200 }),
    secretEncrypted: varchar('secret_encrypted', { length: 1200 }),
    smtpHost: varchar('smtp_host', { length: 200 }),
    smtpPort: integer('smtp_port'),
    smtpUser: varchar('smtp_user', { length: 200 }),
    smtpSecretEncrypted: varchar('smtp_secret_encrypted', { length: 1200 }),
    smtpFrom: varchar('smtp_from', { length: 200 }),
    smtpSecure: boolean('smtp_secure').notNull().default(false),
    enabled: boolean('enabled').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('uk_notification_channel').on(t.tenantId)],
);

export const notificationDispatch = pgTable(
  'notification_dispatch',
  {
    id: uuid('id').primaryKey().$defaultFn(() => uuidv7()),
    tenantId: uuid('tenant_id').notNull().references(() => tenant.id),
    notificationId: uuid('notification_id'),
    title: varchar('title', { length: 200 }).notNull(),
    content: varchar('content', { length: 500 }),
    link: varchar('link', { length: 200 }),
    recipientEmail: varchar('recipient_email', { length: 200 }),
    status: varchar('status', { length: 20 }).notNull().default('PENDING'),
    attempts: integer('attempts').notNull().default(0),
    lastError: varchar('last_error', { length: 500 }),
    nextRetryAt: timestamp('next_retry_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    sentAt: timestamp('sent_at', { withTimezone: true }),
  },
  (t) => [
    index('idx_notification_dispatch_status').on(t.tenantId, t.status, t.createdAt),
    index('idx_notification_dispatch_recipient').on(t.tenantId, t.status, t.recipientEmail),
  ],
);

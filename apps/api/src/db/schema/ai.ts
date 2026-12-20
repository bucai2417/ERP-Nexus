import { index, integer, jsonb, pgTable, text, timestamp, uniqueIndex, uuid, varchar } from 'drizzle-orm/pg-core';
import { v7 as uuidv7 } from 'uuid';
import { tenant } from './tenant';
import { userAccount } from './identity';
import type { AgentDraft, AgentMetric } from '@nexus/shared';

const owner = () => ({
  id: uuid('id').primaryKey().$defaultFn(() => uuidv7()),
  tenantId: uuid('tenant_id').notNull().references(() => tenant.id),
  userId: uuid('user_id').notNull().references(() => userAccount.id),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const aiConversation = pgTable('ai_conversation', {
  ...owner(),
  title: varchar('title', { length: 100 }).notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, t => [index('idx_ai_recent').on(t.tenantId, t.userId, t.updatedAt)]);

export const aiQueryLog = pgTable('ai_query_log', {
  ...owner(),
  conversationId: uuid('conversation_id').notNull().references(() => aiConversation.id),
  question: text('question').notNull(),
  answer: text('answer').notNull(),
  mode: varchar('mode', { length: 32 }).notNull(),
  metrics: jsonb('metrics').$type<AgentMetric[]>().notNull(),
  permissions: jsonb('permissions').$type<string[]>().notNull(),
  durationMs: integer('duration_ms').notNull(),
}, t => [index('idx_ai_turn').on(t.tenantId, t.userId, t.conversationId, t.createdAt)]);

export const aiProposal = pgTable('ai_proposal', {
  ...owner(),
  queryId: uuid('query_id').notNull().references(() => aiQueryLog.id),
  draft: jsonb('draft').$type<AgentDraft>().notNull(),
  status: varchar('status', { length: 24 }).notNull().default('PENDING'),
  documentNo: varchar('document_no', { length: 50 }),
  decidedAt: timestamp('decided_at', { withTimezone: true }),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
}, t => [uniqueIndex('uk_ai_proposal_turn').on(t.tenantId, t.queryId)]);

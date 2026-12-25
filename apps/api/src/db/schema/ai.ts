import { boolean, index, integer, jsonb, pgTable, text, timestamp, uniqueIndex, uuid, varchar } from 'drizzle-orm/pg-core';
import { v7 as uuidv7 } from 'uuid';
import { tenant } from './tenant';
import { userAccount } from './identity';
import type { AgentDraft, AgentMetric } from '@nexus/shared';

export interface AgentTraceEntry {
  tool: string;
  source: 'explicit' | 'openapi';
  args?: Record<string, unknown>;
  status: 'ok' | 'denied' | 'error' | 'confirm_required';
  durationMs: number;
  permissions?: string[];
  summary?: string;
  confirmKey?: string;
}

export interface AgentUsage {
  inputTokens: number;
  outputTokens: number;
}

export interface AgentPendingConfirm {
  runId: string;
  tool: string;
  confirmKey: string;
  args: Record<string, unknown>;
  description: string;
}

const owner = () => ({
  id: uuid('id').primaryKey().$defaultFn(() => uuidv7()),
  tenantId: uuid('tenant_id').notNull().references(() => tenant.id),
  userId: uuid('user_id').notNull().references(() => userAccount.id),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const aiConversation = pgTable('ai_conversation', {
  ...owner(),
  title: varchar('title', { length: 100 }).notNull(),
  settings: jsonb('settings').$type<Record<string, unknown>>().notNull().default({}),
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
  trace: jsonb('trace').$type<AgentTraceEntry[]>().notNull().default([]),
  usage: jsonb('usage').$type<AgentUsage>().notNull().default({ inputTokens: 0, outputTokens: 0 }),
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

const tenantAudit = () => ({
  updatedBy: uuid('updated_by').references(() => userAccount.id),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const aiProviderConfig = pgTable('ai_provider_config', {
  id: uuid('id').primaryKey().$defaultFn(() => uuidv7()),
  tenantId: uuid('tenant_id').notNull().references(() => tenant.id),
  baseUrl: varchar('base_url', { length: 500 }).notNull(),
  model: varchar('model', { length: 200 }).notNull(),
  secretsEncrypted: text('secrets_encrypted'),
  temperature: varchar('temperature', { length: 20 }).notNull().default('0'),
  maxTokens: integer('max_tokens').notNull().default(1500),
  enabled: boolean('enabled').notNull().default(true),
  lastTestAt: timestamp('last_test_at', { withTimezone: true }),
  lastTestStatus: varchar('last_test_status', { length: 200 }),
  ...tenantAudit(),
}, t => [uniqueIndex('uk_ai_provider_tenant').on(t.tenantId)]);

export const aiAgentConfig = pgTable('ai_agent_config', {
  id: uuid('id').primaryKey().$defaultFn(() => uuidv7()),
  tenantId: uuid('tenant_id').notNull().references(() => tenant.id),
  systemPrompt: text('system_prompt'),
  maxSteps: integer('max_steps').notNull().default(6),
  dailyTokenLimit: integer('daily_token_limit').notNull().default(200000),
  autoApproveDanger: boolean('auto_approve_danger').notNull().default(false),
  ...tenantAudit(),
}, t => [uniqueIndex('uk_ai_agent_config_tenant').on(t.tenantId)]);

export const aiToolPolicy = pgTable('ai_tool_policy', {
  id: uuid('id').primaryKey().$defaultFn(() => uuidv7()),
  tenantId: uuid('tenant_id').notNull().references(() => tenant.id),
  toolName: varchar('tool_name', { length: 200 }).notNull(),
  enabled: boolean('enabled').notNull().default(true),
  requireConfirm: boolean('require_confirm').notNull().default(false),
  ...tenantAudit(),
}, t => [uniqueIndex('uk_ai_tool_policy_tenant_name').on(t.tenantId, t.toolName)]);

export const aiUsageDaily = pgTable('ai_usage_daily', {
  ...owner(),
  usageDate: varchar('usage_date', { length: 10 }).notNull(),
  inputTokens: integer('input_tokens').notNull().default(0),
  outputTokens: integer('output_tokens').notNull().default(0),
  requestCount: integer('request_count').notNull().default(0),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, t => [uniqueIndex('uk_ai_usage_daily_actor_day').on(t.tenantId, t.userId, t.usageDate)]);

export const aiUserPreference = pgTable('ai_user_preference', {
  ...owner(),
  model: varchar('model', { length: 200 }),
  maxSteps: integer('max_steps'),
  streaming: boolean('streaming').notNull().default(true),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, t => [uniqueIndex('uk_ai_user_preference_actor').on(t.tenantId, t.userId)]);

export const aiRunCheckpoint = pgTable('ai_run_checkpoint', {
  ...owner(),
  conversationId: uuid('conversation_id').references(() => aiConversation.id),
  status: varchar('status', { length: 24 }).notNull().default('SUSPENDED'),
  messages: jsonb('messages').$type<unknown[]>().notNull().default([]),
  pendingConfirm: jsonb('pending_confirm').$type<AgentPendingConfirm | null>(),
  usage: jsonb('usage').$type<AgentUsage>().notNull().default({ inputTokens: 0, outputTokens: 0 }),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
}, t => [index('idx_ai_checkpoint_owner').on(t.tenantId, t.userId, t.status, t.expiresAt)]);

export const aiRunEvent = pgTable('ai_run_event', {
  ...owner(),
  runId: uuid('run_id').notNull(),
  seq: integer('seq').notNull(),
  event: varchar('event', { length: 40 }).notNull(),
  data: jsonb('data').$type<Record<string, unknown>>().notNull().default({}),
}, t => [
  uniqueIndex('uk_ai_run_event_seq').on(t.tenantId, t.runId, t.seq),
  index('idx_ai_run_event_owner').on(t.tenantId, t.userId, t.runId, t.seq),
]);

export const aiToolCall = pgTable('ai_tool_call', {
  ...owner(),
  conversationId: uuid('conversation_id').references(() => aiConversation.id),
  queryId: uuid('query_id').references(() => aiQueryLog.id),
  runId: uuid('run_id'),
  toolName: varchar('tool_name', { length: 200 }).notNull(),
  source: varchar('source', { length: 16 }).notNull(),
  args: jsonb('args').$type<Record<string, unknown>>().notNull().default({}),
  result: jsonb('result'),
  status: varchar('status', { length: 24 }).notNull(),
  durationMs: integer('duration_ms').notNull().default(0),
}, t => [index('idx_ai_tool_call_owner').on(t.tenantId, t.userId, t.createdAt)]);

export const aiKnowledgeDoc = pgTable('ai_knowledge_doc', {
  ...owner(),
  createdBy: uuid('created_by').notNull().references(() => userAccount.id),
  title: varchar('title', { length: 200 }).notNull(),
  category: varchar('category', { length: 60 }).notNull().default('general'),
  content: text('content').notNull(),
  enabled: boolean('enabled').notNull().default(true),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, t => [index('idx_ai_knowledge_doc_tenant').on(t.tenantId, t.enabled, t.updatedAt)]);

export const aiKnowledgeChunk = pgTable('ai_knowledge_chunk', {
  ...owner(),
  docId: uuid('doc_id').notNull().references(() => aiKnowledgeDoc.id, { onDelete: 'cascade' }),
  chunkIndex: integer('chunk_index').notNull(),
  content: text('content').notNull(),
  tokens: integer('tokens').notNull().default(0),
}, t => [
  uniqueIndex('uk_ai_knowledge_chunk').on(t.tenantId, t.docId, t.chunkIndex),
  index('idx_ai_knowledge_chunk_doc').on(t.tenantId, t.docId),
]);

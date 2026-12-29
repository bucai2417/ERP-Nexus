import { sql } from 'drizzle-orm';
import { bigint, boolean, index, integer, jsonb, numeric, pgTable, text, timestamp, uniqueIndex, uuid, varchar } from 'drizzle-orm/pg-core';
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

export interface ChatFeedback {
  rating: 'up' | 'down';
  reason: string | null;
  comment: string | null;
}

/** 工具结果来源引用：回答中的 [T1] 对应第 1 条来源。 */
export interface ToolSourceRef {
  id: string;
  tool: string;
  title: string;
  endpoint: string | null;
  args: Record<string, unknown>;
  recordCount: number | null;
  excerpt: string;
}

const owner = () => ({
  id: uuid('id').primaryKey().$defaultFn(() => uuidv7()),
  tenantId: uuid('tenant_id').notNull().references(() => tenant.id),
  userId: uuid('user_id').notNull().references(() => userAccount.id),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export interface RagCitation {
  chunkId: string;
  docId: string;
  title: string;
  category: string;
  chunkIndex: number;
  heading: string | null;
  score: number;
  excerpt: string;
  spaceId?: string;
  kind?: string;
  sourceUrl?: string | null;
  sourceName?: string | null;
  docVersion?: number;
}

export interface RagStats {
  mode: 'off' | 'auto' | 'force';
  hits: number;
  insufficient: boolean;
  compacted: boolean;
  providerId?: string;
  model?: string;
  contextUsed?: number;
  contextWindow?: number;
  attachments?: number;
  citedSources?: number;
  invalidCitations?: number;
  grounded?: boolean;
  uncited?: boolean;
  modelError?: string;
}

export type ChatAttachmentKind = 'image' | 'video' | 'audio' | 'document' | 'text' | 'file';

/** 随问答轮次持久化的附件快照（不含存储键与解析全文）。 */
export interface ChatAttachmentSnapshot {
  id: string;
  fileName: string;
  mimeType: string;
  kind: ChatAttachmentKind;
  size: number;
  parsed: boolean;
  warnings: string[];
}

/** 返回给前端的附件元数据，url 指向需鉴权的下载/预览端点。 */
export interface ChatAttachmentMeta extends ChatAttachmentSnapshot {
  url: string;
}

export const aiConversation = pgTable('ai_conversation', {
  ...owner(),
  title: varchar('title', { length: 100 }).notNull(),
  settings: jsonb('settings').$type<Record<string, unknown>>().notNull().default({}),
  contextSummary: text('context_summary'),
  compactedCount: integer('compacted_count').notNull().default(0),
  pinned: boolean('pinned').notNull().default(false),
  model: varchar('model', { length: 200 }),
  ragMode: varchar('rag_mode', { length: 16 }).notNull().default('auto'),
  kbIds: jsonb('kb_ids').$type<string[]>().notNull().default(sql`'[]'::jsonb`),
  outputStyle: varchar('output_style', { length: 24 }).notNull().default('concise'),
  archived: boolean('archived').notNull().default(false),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, t => [index('idx_ai_recent').on(t.tenantId, t.userId, t.updatedAt)]);

export const aiQueryLog = pgTable('ai_query_log', {
  ...owner(),
  conversationId: uuid('conversation_id').notNull().references(() => aiConversation.id),
  question: text('question').notNull(),
  answer: text('answer').notNull(),
  reasoning: text('reasoning'),
  mode: varchar('mode', { length: 32 }).notNull(),
  metrics: jsonb('metrics').$type<AgentMetric[]>().notNull(),
  permissions: jsonb('permissions').$type<string[]>().notNull(),
  trace: jsonb('trace').$type<AgentTraceEntry[]>().notNull().default([]),
  usage: jsonb('usage').$type<AgentUsage>().notNull().default({ inputTokens: 0, outputTokens: 0 }),
  citations: jsonb('citations').$type<RagCitation[]>().notNull().default(sql`'[]'::jsonb`),
  ragStats: jsonb('rag_stats').$type<RagStats>().notNull().default(sql`'{}'::jsonb`),
  attachments: jsonb('attachments').$type<ChatAttachmentSnapshot[]>().notNull().default(sql`'[]'::jsonb`),
  toolSources: jsonb('tool_sources').$type<ToolSourceRef[]>().notNull().default(sql`'[]'::jsonb`),
  durationMs: integer('duration_ms').notNull(),
}, t => [index('idx_ai_turn').on(t.tenantId, t.userId, t.conversationId, t.createdAt)]);

export const aiChatAttachment = pgTable('ai_chat_attachment', {
  ...owner(),
  fileName: varchar('file_name', { length: 260 }).notNull(),
  mimeType: varchar('mime_type', { length: 120 }).notNull(),
  kind: varchar('kind', { length: 16 }).$type<ChatAttachmentKind>().notNull(),
  size: integer('size').notNull(),
  storageKey: varchar('storage_key', { length: 260 }).notNull(),
  sha256: varchar('sha256', { length: 64 }).notNull(),
  extractedText: text('extracted_text'),
  pageCount: integer('page_count'),
  warnings: jsonb('warnings').$type<string[]>().notNull().default(sql`'[]'::jsonb`),
}, t => [
  uniqueIndex('uk_ai_chat_attachment_storage').on(t.storageKey),
  index('idx_ai_chat_attachment_owner').on(t.tenantId, t.userId, t.createdAt),
]);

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
  promptOverrides: jsonb('prompt_overrides').$type<Record<string, string>>().notNull().default({}),
  maxSteps: integer('max_steps').notNull().default(6),
  dailyTokenLimit: integer('daily_token_limit').notNull().default(200000),
  defaultRagMode: varchar('default_rag_mode', { length: 16 }).notNull().default('auto'),
  defaultOutputStyle: varchar('default_output_style', { length: 24 }).notNull().default('concise'),
  defaultStreaming: boolean('default_streaming').notNull().default(true),
  defaultMaxRetries: integer('default_max_retries').notNull().default(2),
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
  providerId: uuid('provider_id'),
  ragMode: varchar('rag_mode', { length: 16 }).notNull().default('auto'),
  outputStyle: varchar('output_style', { length: 24 }).notNull().default('concise'),
  kbIds: jsonb('kb_ids').$type<string[]>().notNull().default(sql`'[]'::jsonb`),
  maxSteps: integer('max_steps'),
  streaming: boolean('streaming').notNull().default(true),
  maxRetries: integer('max_retries').notNull().default(2),
  autoApproveDanger: boolean('auto_approve_danger').notNull().default(false),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, t => [uniqueIndex('uk_ai_user_preference_actor').on(t.tenantId, t.userId)]);

export const aiRunCheckpoint = pgTable('ai_run_checkpoint', {
  ...owner(),
  conversationId: uuid('conversation_id').references(() => aiConversation.id),
  status: varchar('status', { length: 24 }).notNull().default('SUSPENDED'),
  messages: jsonb('messages').$type<unknown[]>().notNull().default([]),
  pendingConfirm: jsonb('pending_confirm').$type<AgentPendingConfirm | null>(),
  context: jsonb('context').$type<Record<string, unknown>>().notNull().default({}),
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
  channel: varchar('channel', { length: 16 }).notNull().default('web'),
  apiTokenId: uuid('api_token_id'),
}, t => [
  index('idx_ai_tool_call_owner').on(t.tenantId, t.userId, t.createdAt),
  index('idx_ai_tool_call_channel').on(t.tenantId, t.channel, t.createdAt),
]);

export const aiExternalAccess = pgTable('ai_external_access', {
  ...owner(),
  enabled: boolean('enabled').notNull().default(false),
  toolNames: jsonb('tool_names').$type<string[]>().notNull().default(sql`'[]'::jsonb`),
  requireConfirmForAll: boolean('require_confirm_for_all').notNull().default(false),
  rateLimitPerMinute: integer('rate_limit_per_minute').notNull().default(30),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, t => [uniqueIndex('uk_ai_external_access_actor').on(t.tenantId, t.userId)]);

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

export const aiModelProvider = pgTable('ai_model_provider', {
  id: uuid('id').primaryKey().$defaultFn(() => uuidv7()),
  tenantId: uuid('tenant_id').notNull().references(() => tenant.id),
  name: varchar('name', { length: 120 }).notNull(),
  baseUrl: varchar('base_url', { length: 500 }).notNull(),
  model: varchar('model', { length: 200 }).notNull(),
  apiKeyEncrypted: text('api_key_encrypted'),
  contextWindow: integer('context_window').notNull().default(32768),
  temperature: varchar('temperature', { length: 20 }).notNull().default('0'),
  maxTokens: integer('max_tokens').notNull().default(2048),
  isDefault: boolean('is_default').notNull().default(false),
  enabled: boolean('enabled').notNull().default(true),
  lastTestAt: timestamp('last_test_at', { withTimezone: true }),
  lastTestStatus: varchar('last_test_status', { length: 200 }),
  modelsSyncedAt: timestamp('models_synced_at', { withTimezone: true }),
  modelsSyncStatus: varchar('models_sync_status', { length: 200 }),
  createdBy: uuid('created_by').references(() => userAccount.id),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, t => [uniqueIndex('uk_ai_model_provider_tenant_name').on(t.tenantId, t.name)]);

export const aiModel = pgTable('ai_model', {
  id: uuid('id').primaryKey().$defaultFn(() => uuidv7()),
  tenantId: uuid('tenant_id').notNull().references(() => tenant.id, { onDelete: 'cascade' }),
  providerId: uuid('provider_id').notNull().references(() => aiModelProvider.id, { onDelete: 'cascade' }),
  modelId: varchar('model_id', { length: 200 }).notNull(),
  displayName: varchar('display_name', { length: 200 }),
  source: varchar('source', { length: 16 }).notNull().default('manual'),
  enabled: boolean('enabled').notNull().default(false),
  isDefault: boolean('is_default').notNull().default(false),
  contextWindow: integer('context_window'),
  inputPrice: numeric('input_price', { precision: 12, scale: 4 }).notNull().default('0'),
  outputPrice: numeric('output_price', { precision: 12, scale: 4 }).notNull().default('0'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, t => [
  uniqueIndex('uk_ai_model_provider_model').on(t.tenantId, t.providerId, t.modelId),
  index('idx_ai_model_tenant').on(t.tenantId, t.enabled),
]);

export const aiFeedback = pgTable('ai_feedback', {
  ...owner(),
  queryId: uuid('query_id').notNull().references(() => aiQueryLog.id, { onDelete: 'cascade' }),
  rating: varchar('rating', { length: 8 }).notNull(),
  reason: varchar('reason', { length: 32 }),
  comment: varchar('comment', { length: 1000 }),
  status: varchar('status', { length: 16 }).notNull().default('OPEN'),
  note: varchar('note', { length: 1000 }),
  handledBy: uuid('handled_by').references(() => userAccount.id),
  handledAt: timestamp('handled_at', { withTimezone: true }),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, t => [
  uniqueIndex('uk_ai_feedback_turn_user').on(t.tenantId, t.queryId, t.userId),
  index('idx_ai_feedback_tenant').on(t.tenantId, t.status, t.createdAt),
]);

export const aiModelUsageDaily = pgTable('ai_model_usage_daily', {
  id: uuid('id').primaryKey().$defaultFn(() => uuidv7()),
  tenantId: uuid('tenant_id').notNull().references(() => tenant.id),
  userId: uuid('user_id').notNull().references(() => userAccount.id),
  usageDate: varchar('usage_date', { length: 10 }).notNull(),
  providerKey: varchar('provider_key', { length: 80 }).notNull(),
  providerId: uuid('provider_id'),
  providerName: varchar('provider_name', { length: 120 }).notNull().default(''),
  model: varchar('model', { length: 200 }).notNull(),
  inputTokens: integer('input_tokens').notNull().default(0),
  outputTokens: integer('output_tokens').notNull().default(0),
  requestCount: integer('request_count').notNull().default(0),
  costMicros: bigint('cost_micros', { mode: 'number' }).notNull().default(0),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, t => [
  uniqueIndex('uk_ai_model_usage_actor_day').on(t.tenantId, t.userId, t.usageDate, t.providerKey, t.model),
  index('idx_ai_model_usage_tenant').on(t.tenantId, t.usageDate),
]);

export const aiPromptLibrary = pgTable('ai_prompt_library', {
  id: uuid('id').primaryKey().$defaultFn(() => uuidv7()),
  tenantId: uuid('tenant_id').notNull().references(() => tenant.id),
  title: varchar('title', { length: 120 }).notNull(),
  description: varchar('description', { length: 500 }),
  content: text('content').notNull(),
  kind: varchar('kind', { length: 16 }).notNull().default('prompt'),
  tags: jsonb('tags').$type<string[]>().notNull().default(sql`'[]'::jsonb`),
  enabled: boolean('enabled').notNull().default(true),
  usageCount: integer('usage_count').notNull().default(0),
  createdBy: uuid('created_by').notNull().references(() => userAccount.id),
  updatedBy: uuid('updated_by').references(() => userAccount.id),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, t => [index('idx_ai_prompt_library_tenant').on(t.tenantId, t.enabled, t.updatedAt)]);

export const aiConversationShare = pgTable('ai_conversation_share', {
  ...owner(),
  conversationId: uuid('conversation_id').notNull().references(() => aiConversation.id, { onDelete: 'cascade' }),
  token: varchar('token', { length: 80 }).notNull(),
  expiresAt: timestamp('expires_at', { withTimezone: true }),
  revokedAt: timestamp('revoked_at', { withTimezone: true }),
  viewCount: integer('view_count').notNull().default(0),
  lastViewedAt: timestamp('last_viewed_at', { withTimezone: true }),
}, t => [
  uniqueIndex('uk_ai_share_token').on(t.token),
  index('idx_ai_share_conv').on(t.tenantId, t.conversationId),
  index('idx_ai_share_owner').on(t.tenantId, t.userId),
]);

export const aiEmbeddingProvider = pgTable('ai_embedding_provider', {
  id: uuid('id').primaryKey().$defaultFn(() => uuidv7()),
  tenantId: uuid('tenant_id').notNull().references(() => tenant.id),
  name: varchar('name', { length: 120 }).notNull(),
  providerType: varchar('provider_type', { length: 16 }).notNull().default('openai'),
  baseUrl: varchar('base_url', { length: 500 }).notNull(),
  model: varchar('model', { length: 200 }).notNull(),
  apiKeyEncrypted: text('api_key_encrypted'),
  dim: integer('dim').notNull().default(384),
  isDefault: boolean('is_default').notNull().default(false),
  enabled: boolean('enabled').notNull().default(true),
  lastTestAt: timestamp('last_test_at', { withTimezone: true }),
  lastTestStatus: varchar('last_test_status', { length: 200 }),
  createdBy: uuid('created_by').references(() => userAccount.id),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, t => [uniqueIndex('uk_ai_embedding_provider_tenant_name').on(t.tenantId, t.name)]);

export const aiKbSpace = pgTable('ai_kb_space', {
  id: uuid('id').primaryKey().$defaultFn(() => uuidv7()),
  tenantId: uuid('tenant_id').notNull().references(() => tenant.id),
  name: varchar('name', { length: 120 }).notNull(),
  description: text('description'),
  embeddingProvider: varchar('embedding_provider', { length: 40 }).notNull().default('builtin'),
  embeddingProviderId: uuid('embedding_provider_id'),
  embeddingModel: varchar('embedding_model', { length: 200 }).notNull().default('local_hash'),
  embeddingFingerprint: varchar('embedding_fingerprint', { length: 80 }).notNull().default('local_hash:03fdb6f3'),
  embeddingDim: integer('embedding_dim').notNull().default(384),
  chunkSize: integer('chunk_size').notNull().default(700),
  chunkOverlap: integer('chunk_overlap').notNull().default(80),
  acl: jsonb('acl').$type<string[]>().notNull().default(sql`'[]'::jsonb`),
  enabled: boolean('enabled').notNull().default(true),
  createdBy: uuid('created_by').notNull().references(() => userAccount.id),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, t => [uniqueIndex('uk_ai_kb_space_tenant_name').on(t.tenantId, t.name)]);

export const aiKbDocument = pgTable('ai_kb_document', {
  ...owner(),
  spaceId: uuid('space_id').notNull().references(() => aiKbSpace.id, { onDelete: 'cascade' }),
  title: varchar('title', { length: 200 }).notNull(),
  category: varchar('category', { length: 60 }).notNull().default('general'),
  kind: varchar('kind', { length: 16 }).notNull().default('doc'),
  tags: jsonb('tags').$type<string[]>().notNull().default(sql`'[]'::jsonb`),
  externalId: varchar('external_id', { length: 200 }),
  sourceType: varchar('source_type', { length: 24 }).notNull().default('text'),
  sourceName: varchar('source_name', { length: 260 }),
  sourceUrl: varchar('source_url', { length: 1000 }),
  fileSize: integer('file_size').notNull().default(0),
  fileStorageKey: varchar('file_storage_key', { length: 260 }),
  fileMime: varchar('file_mime', { length: 120 }),
  contentHash: varchar('content_hash', { length: 64 }).notNull(),
  content: text('content').notNull(),
  status: varchar('status', { length: 24 }).notNull().default('READY'),
  chunkCount: integer('chunk_count').notNull().default(0),
  activeVersion: integer('active_version').notNull().default(1),
  indexVersion: integer('index_version').notNull().default(1),
  syncIntervalMinutes: integer('sync_interval_minutes').notNull().default(0),
  lastSyncedAt: timestamp('last_synced_at', { withTimezone: true }),
  nextSyncAt: timestamp('next_sync_at', { withTimezone: true }),
  lastSyncStatus: varchar('last_sync_status', { length: 24 }),
  lastSyncError: varchar('last_sync_error', { length: 500 }),
  acl: jsonb('acl').$type<string[]>().notNull().default(sql`'[]'::jsonb`),
  enabled: boolean('enabled').notNull().default(true),
  effectiveFrom: timestamp('effective_from', { withTimezone: true }),
  effectiveTo: timestamp('effective_to', { withTimezone: true }),
  metadata: jsonb('metadata').$type<Record<string, unknown>>().notNull().default(sql`'{}'::jsonb`),
  createdBy: uuid('created_by').notNull().references(() => userAccount.id),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, t => [
  index('idx_ai_kb_document_space').on(t.tenantId, t.spaceId, t.enabled, t.updatedAt),
  index('idx_ai_kb_document_sync').on(t.tenantId, t.nextSyncAt),
]);

export const aiKbDocumentVersion = pgTable('ai_kb_document_version', {
  id: uuid('id').primaryKey().$defaultFn(() => uuidv7()),
  tenantId: uuid('tenant_id').notNull().references(() => tenant.id),
  docId: uuid('doc_id').notNull().references(() => aiKbDocument.id, { onDelete: 'cascade' }),
  userId: uuid('user_id').notNull().references(() => userAccount.id),
  version: integer('version').notNull(),
  title: varchar('title', { length: 200 }).notNull(),
  category: varchar('category', { length: 60 }).notNull().default('general'),
  content: text('content').notNull(),
  sourceType: varchar('source_type', { length: 24 }).notNull().default('text'),
  sourceName: varchar('source_name', { length: 260 }),
  sourceUrl: varchar('source_url', { length: 1000 }),
  fileSize: integer('file_size').notNull().default(0),
  acl: jsonb('acl').$type<string[]>().notNull().default(sql`'[]'::jsonb`),
  metadata: jsonb('metadata').$type<Record<string, unknown>>().notNull().default(sql`'{}'::jsonb`),
  note: varchar('note', { length: 200 }),
  createdBy: uuid('created_by').notNull().references(() => userAccount.id),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, t => [
  uniqueIndex('uk_ai_kb_document_version').on(t.tenantId, t.docId, t.version),
  index('idx_ai_kb_document_version_doc').on(t.tenantId, t.docId),
]);

export const aiKbChunk = pgTable('ai_kb_chunk', {
  ...owner(),
  spaceId: uuid('space_id').notNull().references(() => aiKbSpace.id, { onDelete: 'cascade' }),
  docId: uuid('doc_id').notNull().references(() => aiKbDocument.id, { onDelete: 'cascade' }),
  version: integer('version').notNull().default(1),
  chunkIndex: integer('chunk_index').notNull(),
  heading: varchar('heading', { length: 200 }),
  content: text('content').notNull(),
  tokens: integer('tokens').notNull().default(0),
  embedding: jsonb('embedding').$type<number[]>().notNull().default(sql`'[]'::jsonb`),
  embeddingModel: varchar('embedding_model', { length: 80 }).notNull().default('local_hash:03fdb6f3'),
}, t => [
  uniqueIndex('uk_ai_kb_chunk_version').on(t.tenantId, t.docId, t.version, t.chunkIndex),
  index('idx_ai_kb_chunk_doc').on(t.tenantId, t.docId, t.version),
]);

export const aiKbSyncLog = pgTable('ai_kb_sync_log', {
  id: uuid('id').primaryKey().$defaultFn(() => uuidv7()),
  tenantId: uuid('tenant_id').notNull().references(() => tenant.id),
  spaceId: uuid('space_id').notNull().references(() => aiKbSpace.id, { onDelete: 'cascade' }),
  docId: uuid('doc_id'),
  action: varchar('action', { length: 40 }).notNull(),
  status: varchar('status', { length: 24 }).notNull(),
  detail: jsonb('detail').$type<Record<string, unknown>>().notNull().default(sql`'{}'::jsonb`),
  createdBy: uuid('created_by').references(() => userAccount.id),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, t => [index('idx_ai_kb_sync_log_tenant').on(t.tenantId, t.createdAt)]);

export const aiKbConnector = pgTable('ai_kb_connector', {
  id: uuid('id').primaryKey().$defaultFn(() => uuidv7()),
  tenantId: uuid('tenant_id').notNull().references(() => tenant.id),
  name: varchar('name', { length: 120 }).notNull(),
  provider: varchar('provider', { length: 32 }).notNull().default('feishu'),
  spaceId: uuid('space_id').notNull().references(() => aiKbSpace.id, { onDelete: 'cascade' }),
  appId: varchar('app_id', { length: 120 }).notNull(),
  appSecretEncrypted: text('app_secret_encrypted').notNull(),
  wikiSpaceId: varchar('wiki_space_id', { length: 200 }),
  rootNodeToken: varchar('root_node_token', { length: 200 }),
  category: varchar('category', { length: 60 }).notNull().default('general'),
  tags: jsonb('tags').$type<string[]>().notNull().default(sql`'[]'::jsonb`),
  acl: jsonb('acl').$type<string[]>().notNull().default(sql`'[]'::jsonb`),
  syncIntervalMinutes: integer('sync_interval_minutes').notNull().default(360),
  maxDocuments: integer('max_documents').notNull().default(200),
  enabled: boolean('enabled').notNull().default(true),
  lastSyncedAt: timestamp('last_synced_at', { withTimezone: true }),
  nextSyncAt: timestamp('next_sync_at', { withTimezone: true }),
  lastSyncStatus: varchar('last_sync_status', { length: 24 }),
  lastSyncError: varchar('last_sync_error', { length: 500 }),
  lastTestAt: timestamp('last_test_at', { withTimezone: true }),
  lastTestStatus: varchar('last_test_status', { length: 200 }),
  createdBy: uuid('created_by').notNull().references(() => userAccount.id),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, t => [
  uniqueIndex('uk_ai_kb_connector_tenant_name').on(t.tenantId, t.name),
  index('idx_ai_kb_connector_sync').on(t.tenantId, t.enabled, t.nextSyncAt),
]);

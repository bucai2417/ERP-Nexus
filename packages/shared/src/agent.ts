import { z } from 'zod';

export const agentQuestionSchema = z.object({
  conversationId: z.string().uuid().optional(),
  runId: z.string().uuid().optional(),
  question: z.string().trim().min(1).max(1000),
  useModel: z.boolean().default(false),
}).strict();
export type AgentQuestion = z.infer<typeof agentQuestionSchema>;

export const aiProviderConfigSchema = z.object({
  baseUrl: z.string().trim().max(500).optional(),
  model: z.string().trim().max(200).optional(),
  apiKey: z.string().max(500).optional(),
  temperature: z.string().trim().regex(/^(?:0(?:\.\d{1,2})?|1(?:\.0{1,2})?)$/).optional(),
  maxTokens: z.number().int().min(100).max(16000).optional(),
  enabled: z.boolean().optional(),
}).strict();
export type AiProviderConfigInput = z.infer<typeof aiProviderConfigSchema>;

export const aiAgentConfigSchema = z.object({
  systemPrompt: z.string().trim().max(4000).nullable().optional(),
  // 0 表示不限制推理步数（仅受单轮时长、防循环重复与单轮工具调用安全上限约束）
  maxSteps: z.number().int().min(0).max(200).optional(),
  dailyTokenLimit: z.number().int().min(1000).max(5000000).optional(),
  defaultRagMode: z.enum(['off', 'auto', 'force']).optional(),
  defaultOutputStyle: z.enum(['concise', 'standard', 'detailed']).optional(),
  defaultStreaming: z.boolean().optional(),
  defaultMaxRetries: z.number().int().min(0).max(5).optional(),
}).strict();
export type AiAgentConfigInput = z.infer<typeof aiAgentConfigSchema>;

export const aiToolPolicySchema = z.object({
  toolName: z.string().trim().min(1).max(200),
  enabled: z.boolean().optional(),
  requireConfirm: z.boolean().optional(),
}).strict();
export type AiToolPolicyInput = z.infer<typeof aiToolPolicySchema>;

export const aiToolPolicyBatchSchema = z.object({
  toolNames: z.array(z.string().trim().min(1).max(200)).min(1).max(200),
  enabled: z.boolean().optional(),
  requireConfirm: z.boolean().optional(),
}).strict().refine(
  value => value.enabled !== undefined || value.requireConfirm !== undefined,
  { message: 'enabled or requireConfirm is required' },
);
export type AiToolPolicyBatchInput = z.infer<typeof aiToolPolicyBatchSchema>;

export const aiToolPolicyResetSchema = z.object({
  toolNames: z.array(z.string().trim().min(1).max(200)).max(200).optional(),
}).strict();
export type AiToolPolicyResetInput = z.infer<typeof aiToolPolicyResetSchema>;

export const aiPromptKeys = ['assistant.system', 'assistant.knowledge', 'assistant.agent'] as const;
export const aiPromptSchema = z.object({
  key: z.enum(aiPromptKeys),
  value: z.string().trim().min(1).max(8000).nullable(),
}).strict();
export type AiPromptInput = z.infer<typeof aiPromptSchema>;

export const aiUserPreferenceSchema = z.object({
  model: z.string().trim().max(200).nullable().optional(),
  maxSteps: z.number().int().min(0).max(200).nullable().optional(),
  streaming: z.boolean().optional(),
  maxRetries: z.number().int().min(0).max(5).optional(),
  autoApproveDanger: z.boolean().optional(),
}).strict();
export type AiUserPreferenceInput = z.infer<typeof aiUserPreferenceSchema>;

export const aiExternalAccessSchema = z.object({
  enabled: z.boolean().optional(),
  toolNames: z.array(z.string().trim().min(1).max(200)).max(300).optional(),
  requireConfirmForAll: z.boolean().optional(),
  rateLimitPerMinute: z.number().int().min(1).max(120).optional(),
}).strict();
export type AiExternalAccessInput = z.infer<typeof aiExternalAccessSchema>;

export const aiSelfApiTokenSchema = z.object({
  name: z.string().trim().min(1).max(100),
  scopes: z.array(z.string().trim().min(1).max(100)).max(100).nullable().optional(),
  /** 0 或 null 表示永不过期；正整数表示有效天数；ISO 字符串表示精确到期时间。 */
  expiresAt: z.union([z.literal(0), z.string().datetime(), z.number().int().min(1).max(90), z.null()]).optional(),
  legalEntityId: z.string().uuid().nullable().optional(),
  /** 0 表示不限速；1-100000 表示每分钟最大调用次数。 */
  rateLimitPerMinute: z.number().int().min(0).max(100000).optional(),
  /** 0 表示不限量；1-10000000 表示每日最大调用次数。 */
  dailyQuota: z.number().int().min(0).max(10000000).optional(),
}).strict();
export type AiSelfApiTokenInput = z.infer<typeof aiSelfApiTokenSchema>;

export const mcpToolCallArgsSchema = z.object({
  name: z.string().trim().min(1).max(200),
  arguments: z.record(z.string(), z.unknown()).default({}),
  confirmKey: z.string().regex(/^[a-f0-9]{64}$/).optional(),
}).strict();
export type McpToolCallArgs = z.infer<typeof mcpToolCallArgsSchema>;

export const aiFeedbackReasons = ['inaccurate', 'missing_citation', 'outdated', 'format', 'other'] as const;
export type AiFeedbackReason = typeof aiFeedbackReasons[number];
export const aiChatFeedbackSchema = z.object({
  rating: z.enum(['up', 'down']).nullable(),
  reason: z.enum(aiFeedbackReasons).nullable().optional(),
  comment: z.string().trim().max(1000).nullable().optional(),
}).strict();
export type AiChatFeedbackInput = z.infer<typeof aiChatFeedbackSchema>;

export const aiFeedbackUpdateSchema = z.object({
  status: z.enum(['OPEN', 'RESOLVED']),
  note: z.string().trim().max(1000).nullable().optional(),
}).strict();
export type AiFeedbackUpdateInput = z.infer<typeof aiFeedbackUpdateSchema>;

export const aiPromptLibraryKinds = ['prompt', 'question'] as const;
export type AiPromptLibraryKind = typeof aiPromptLibraryKinds[number];
export const aiPromptLibraryCreateSchema = z.object({
  title: z.string().trim().min(1).max(120),
  description: z.string().trim().max(500).optional(),
  content: z.string().trim().min(2).max(8000),
  kind: z.enum(aiPromptLibraryKinds).default('prompt'),
  tags: z.array(z.string().trim().min(1).max(30)).max(10).optional(),
  enabled: z.boolean().optional(),
}).strict();
export type AiPromptLibraryCreateInput = z.infer<typeof aiPromptLibraryCreateSchema>;
export const aiPromptLibraryUpdateSchema = aiPromptLibraryCreateSchema.partial().strict();
export type AiPromptLibraryUpdateInput = z.infer<typeof aiPromptLibraryUpdateSchema>;
export const aiPromptLibraryImportSchema = z.object({
  items: z.array(aiPromptLibraryCreateSchema).min(1).max(100),
}).strict();
export type AiPromptLibraryImportInput = z.infer<typeof aiPromptLibraryImportSchema>;

export const aiConversationShareSchema = z.object({
  expiresInDays: z.number().int().min(0).max(365).nullable().optional(),
}).strict();
export type AiConversationShareInput = z.infer<typeof aiConversationShareSchema>;

export const aiCompareSchema = z.object({
  question: z.string().trim().min(1).max(2000),
  models: z.array(z.object({
    providerId: z.string().uuid(),
    model: z.string().trim().min(1).max(200),
  })).min(2).max(3),
  ragMode: z.enum(['off', 'auto', 'force']).optional(),
  kbIds: z.array(z.string().uuid()).max(20).optional(),
  outputStyle: z.enum(['concise', 'standard', 'detailed']).optional(),
}).strict();
export type AiCompareInput = z.infer<typeof aiCompareSchema>;

export const aiRunResumeSchema = z.object({
  decision: z.enum(['approve', 'reject']),
  confirmKey: z.string().min(1).max(128),
}).strict();
export type AiRunResume = z.infer<typeof aiRunResumeSchema>;

export const agentTools = ['tasks', 'sales', 'purchase', 'stock', 'catalog', 'forecast', 'briefing', 'risks', 'knowledge', 'draft'] as const;
export type AgentTool = typeof agentTools[number];
export interface AgentMetric {
  tool: AgentTool;
  label: string;
  source: string;
  href: string;
  rows: { label: string; value: string }[];
  note: string;
}
export interface AgentDraft {
  type: 'sales' | 'purchase';
  partyId: string;
  partyName: string;
  partyCode: string;
  materialId: string;
  materialName: string;
  materialCode: string;
  unit: string;
  quantity: string;
  unitPrice: string;
  priceSource: 'standard' | 'manual';
  taxRate: string;
  amount: string;
  tax: string;
  currency: string;
  businessDate: string;
  legalEntityId: string | null;
}
export interface AgentProposal {
  id: string;
  draft: AgentDraft;
  status: 'PENDING' | 'CANCELLED' | 'CONFIRMED' | 'EXPIRED';
  expiresAt: string;
  documentNo: string | null;
}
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
export interface AgentPendingConfirm {
  runId: string;
  tool: string;
  confirmKey: string;
  args: Record<string, unknown>;
  description: string;
}
export interface AgentTurn {
  id: string;
  conversationId: string;
  question: string;
  answer: string;
  createdAt: string;
  mode: string;
  metrics: AgentMetric[];
  proposal: AgentProposal | null;
  trace?: AgentTraceEntry[];
  usage?: { inputTokens: number; outputTokens: number };
}
export interface AgentConversation { id: string; title: string; updatedAt: string }
export interface AgentCapabilities { modelAvailable: boolean; tools: AgentTool[]; canConfirm: boolean }

export const workflowBatchActionSchema = z.object({
  taskIds: z.array(z.string().uuid()).min(1, '请选择至少一条任务').max(50, '单次最多处理 50 条'),
  comment: z.string().trim().max(500).optional(),
}).strict();
export type WorkflowBatchActionInput = z.infer<typeof workflowBatchActionSchema>;
export interface WorkflowBatchItem {
  taskId: string;
  ok: boolean;
  businessNo: string | null;
  message: string | null;
}

export type BriefingSeverity = 'CRITICAL' | 'WARNING' | 'INFO';
export interface BriefingPoint {
  severity: BriefingSeverity;
  title: string;
  detail: string;
  link: string;
}
export interface BriefingMetric {
  label: string;
  current: string;
  previous: string | null;
  changeRate: string | null;
  unit: string;
}
export interface BusinessBriefing {
  generatedAt: string;
  period: string;
  metrics: BriefingMetric[];
  highlights: BriefingPoint[];
  risks: BriefingPoint[];
  todos: BriefingPoint[];
  summary: string;
}
export interface OrderMetric {
  count: number;
  drafts: number;
  pending: number;
  approved: number;
  amounts: { month: string; currency: string; total: string }[];
  month: string;
}

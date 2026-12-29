import { randomUUID } from 'node:crypto';
import { BadRequestException, ConflictException, ForbiddenException, HttpException, Inject, Injectable, NotFoundException, Optional, ServiceUnavailableException } from '@nestjs/common';
import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import { ChatOpenAI } from '@langchain/openai';
import { AIMessage, AIMessageChunk, HumanMessage, ToolMessage, type BaseMessage } from '@langchain/core/messages';
import { z } from 'zod';
import { PERMISSIONS as P, type AiCompareInput, type AiRunResume } from '@nexus/shared';
import type { Database } from '../../../db/client';
import {
  aiAgentConfig, aiConversation, aiFeedback, aiQueryLog, aiRunCheckpoint, aiRunEvent, aiToolPolicy, aiUserPreference,
  type AgentPendingConfirm, type AgentTraceEntry, type AgentUsage, type ChatAttachmentMeta, type ChatAttachmentSnapshot,
  type ChatFeedback, type RagCitation, type RagStats, type ToolSourceRef,
} from '../../../db/schema';
import { withTenant } from '../../../db/tenant-tx';
import { t } from '../../../common/i18n';
import { AuditService } from '../../platform/audit.service';
import { DATABASE } from '../../platform/database.token';
import { isSessionLegalEntityAllowed, resolveAccessibleLegalEntities, resolvePermissions } from '../../identity/access';
import { scrub } from '../agent-model';
import { compactMessages } from '../context-window';
import { MODEL_TIMEOUTS, describeModelFailure } from '../model-errors';
import {
  checkDailyQuota, createGuardState, detectLoop, detectRepeatedFailure, recordTokenUsage, resetFailures,
} from '../guard';
import { detectInjection, wrapUntrusted } from '../prompt-security';
import {
  buildAssistantSystemPrompt, buildKnowledgePrompt, normalizePromptOverrides, type PromptOverrides,
} from '../prompt-templates';
import { AiToolCatalog } from '../ai-tool-catalog';
import type { Principal } from '../metrics';
import { reviveMessages } from '../run-checkpoint';
import {
  summarizeToolResult, tenantContext, ToolDeniedError, type ToolContext, type ToolPolicy, type ToolRegistry, type ToolSpec,
} from '../tool-spec';
import { RagKnowledgeService, type RagActor } from './service';
import { ModelRegistryService, type ModelActor, type ResolvedModel } from './model-registry.service';
import {
  buildContextMessages, compactTurns, contextStats, estimateTokens, KEEP_RECENT_TURNS, windowForModel, type ChatTurnRecord,
} from './chat-memory';
import {
  ChatAttachmentService, MAX_CHAT_ATTACHMENTS, removeStoredFiles, toAttachmentMeta, type LoadedChatAttachment,
} from './chat-attachment.service';
import { readChatFile } from './chat-file-store';

export const ragModeSchema = z.enum(['off', 'auto', 'force']);
export const outputStyleSchema = z.enum(['concise', 'standard', 'detailed']);
export const chatRequestSchema = z.object({
  conversationId: z.string().uuid().optional(),
  question: z.string().trim().min(1).max(2000),
  providerId: z.string().uuid().nullable().optional(),
  model: z.string().trim().max(200).nullable().optional(),
  ragMode: ragModeSchema.optional(),
  outputStyle: outputStyleSchema.optional(),
  kbIds: z.array(z.string().uuid()).max(20).optional(),
  attachmentIds: z.array(z.string().uuid()).max(MAX_CHAT_ATTACHMENTS).optional(),
  editTurnId: z.string().uuid().optional(),
  regenerateTurnId: z.string().uuid().optional(),
}).strict();
export type ChatRequest = z.infer<typeof chatRequestSchema>;

export const conversationPatchSchema = z.object({
  title: z.string().trim().min(1).max(100).optional(),
  pinned: z.boolean().optional(),
  archived: z.boolean().optional(),
  model: z.string().trim().max(200).nullable().optional(),
  providerId: z.string().uuid().nullable().optional(),
  ragMode: ragModeSchema.optional(),
  outputStyle: outputStyleSchema.optional(),
  kbIds: z.array(z.string().uuid()).max(20).optional(),
}).strict();

export const chatPreferenceSchema = z.object({
  providerId: z.string().uuid().nullable().optional(),
  model: z.string().trim().max(200).nullable().optional(),
  ragMode: ragModeSchema.optional(),
  outputStyle: outputStyleSchema.optional(),
  kbIds: z.array(z.string().uuid()).max(20).optional(),
  maxSteps: z.number().int().min(0).max(200).nullable().optional(),
  streaming: z.boolean().optional(),
  maxRetries: z.number().int().min(0).max(5).optional(),
  autoApproveDanger: z.boolean().optional(),
}).strict();

export interface ChatMeta {
  requestId?: string; clientIp?: string; abortSignal?: AbortSignal; cookie?: string; locale?: string; bearerToken?: string;
}
export interface ChatEvent { event: string; data: Record<string, unknown> }

export interface ChatTurn {
  id: string;
  conversationId: string;
  question: string;
  answer: string;
  reasoning: string;
  mode: string;
  citations: RagCitation[];
  ragStats: RagStats;
  attachments: ChatAttachmentMeta[];
  trace: AgentTraceEntry[];
  toolSources: ToolSourceRef[];
  feedback: ChatFeedback | null;
  usage: AgentUsage;
  durationMs: number;
  createdAt: string;
}

export interface ChatSuspended {
  status: 'SUSPENDED';
  runId: string;
  pendingConfirm: AgentPendingConfirm;
  answer: string;
}
export type ChatAskResult = ChatTurn | ChatSuspended;

interface ChatCheckpointContext {
  question: string;
  citations: RagCitation[];
  ragStats: RagStats;
  attachments: ChatAttachmentSnapshot[];
  outputStyle: string;
  ragMode: string;
  kbIds: string[];
  model: string | null;
  providerId: string | null;
  trace: AgentTraceEntry[];
  toolSources?: ToolSourceRef[];
  reasoning?: string;
  startedAt: number;
  conversationId: string;
}

interface ActiveRun {
  runId: string;
  tenantId: string;
  userId: string;
  conversationId: string | null;
  question: string;
  startedAt: number;
  finishedAt: number | null;
  status: 'RUNNING' | 'SUSPENDED' | 'COMPLETED' | 'ERROR';
  controller: AbortController;
  seq: number;
  buffer: ChatEvent[];
  listeners: Set<ActiveRunListener>;
}

interface ActiveRunListener {
  send: (event: ChatEvent) => void;
  done: () => void;
}

const missing = () => new NotFoundException(t('ai.answer.notFound'));
const noEvidence = () => t('ai.chat.noEvidence');

class PartialStreamError extends Error {
  constructor(readonly cause: unknown, readonly partial: string, readonly called = false, readonly reasoning = '') {
    super('partial stream failure');
    this.name = 'PartialStreamError';
  }
}

interface ToolLoopOutcome {
  status: 'COMPLETED' | 'SUSPENDED';
  answer: string;
  messages: BaseMessage[];
  usage: AgentUsage;
  modelCalled: boolean;
  stopped: boolean;
  pendingConfirm: AgentPendingConfirm | null;
  reasoning: string;
  toolSources: ToolSourceRef[];
}

interface ToolLoopInput {
  llm: ChatOpenAI;
  actor: Principal;
  messages: BaseMessage[];
  specs: ToolSpec[];
  specByName: Map<string, ToolSpec>;
  registry?: ToolRegistry;
  policy: ToolPolicy;
  autoApproveDanger: boolean;
  toolCtx: ToolContext;
  maxSteps: number;
  budget: AbortSignal;
  abortSignal?: AbortSignal;
  trace: AgentTraceEntry[];
  toolSources: ToolSourceRef[];
  runId: string;
  emit: (event: string, data: Record<string, unknown>) => Promise<void>;
  initialUsage?: AgentUsage;
  onSuspend: (pending: AgentPendingConfirm, messages: BaseMessage[], usage: AgentUsage, reasoning: string) => Promise<void>;
}

/** 将配置的推理步数规范化为护栏参数：0 表示不限制（仅受硬上限约束）。 */
function stepGuard(configured: number | null | undefined) {
  const steps = Math.min(Math.max(configured ?? 0, 0), 200);
  return { steps, maxRounds: steps > 0 ? steps + 1 : 200, limited: steps > 0 };
}

function modelDimension(model: ResolvedModel) {
  return {
    providerId: model.providerId, providerName: model.name, model: model.model,
    inputPrice: model.inputPrice, outputPrice: model.outputPrice,
  };
}

/** 清洗模型生成的会话标题：去掉引号/编号/换行并限制长度。 */
export function cleanGeneratedTitle(raw: string): string {
  const firstLine = (raw ?? '').split(/\r?\n/).map(line => line.trim()).find(Boolean) ?? '';
  return firstLine
    .replace(/^(?:标题|title)\s*[:：]\s*/i, '')
    .replace(/^["'“”‘’《》【】\[\]()（）#*\s]+|["'“”‘’《》【】\[\]()（）#*\s]+$/g, '')
    .replace(/\s+/g, ' ')
    .slice(0, 30)
    .trim();
}

/** 用模型为会话生成简短标题；失败时返回 null 由调用方回退为首条问题截断。 */
async function generateTitleFor(model: ResolvedModel, question: string, answer: string): Promise<{ title: string; usage: AgentUsage } | null> {
  try {
    const llm = new ChatOpenAI({
      apiKey: model.apiKey, model: model.model, temperature: 0.2, maxTokens: 48, maxRetries: 0,
      timeout: MODEL_TIMEOUTS.summaryMs, configuration: { baseURL: model.endpoint },
    });
    const prompt = [
      '请为下面这段对话生成一个简洁的标题，要求：不超过 20 个字，只输出标题本身，不要引号、编号或解释。',
      '',
      `用户问题：${scrub(question).slice(0, 300)}`,
      `助手回答：${scrub(answer).slice(0, 400)}`,
    ].join('\n');
    const result = await llm.invoke([new HumanMessage({ content: prompt })], {
      signal: AbortSignal.timeout(MODEL_TIMEOUTS.summaryMs),
    });
    const title = cleanGeneratedTitle(contentText(result.content));
    if (!title) return null;
    const usage = usageOf((result as { usage_metadata?: Record<string, unknown> }).usage_metadata);
    return { title, usage };
  } catch {
    return null;
  }
}

const subtractUsage = (a: AgentUsage, b: AgentUsage): AgentUsage => ({
  inputTokens: Math.max(0, a.inputTokens - b.inputTokens),
  outputTokens: Math.max(0, a.outputTokens - b.outputTokens),
});

const OUTPUT_STYLE_LIMITS: Record<string, number> = { concise: 1200, standard: 3000, detailed: 8000 };

function outputLimits(style: string, base: number) {
  const cap = OUTPUT_STYLE_LIMITS[style] ?? 3000;
  const configured = Number.isFinite(base) && base > 0 ? base : 2048;
  return Math.min(16000, cap, Math.max(256, configured));
}

function styleHint(style: string) {
  if (style === 'detailed') return '输出风格：详细。分点给出依据、步骤与注意事项，必要时给出表格。';
  if (style === 'standard') return '输出风格：标准。先给结论，再给关键依据与必要步骤。';
  return '输出风格：精简。先给结论，条理清晰，避免冗长复述。';
}

export function buildRagSystemPrompt(options: {
  basePrompt: string | null;
  style: string;
  ragMode: string;
  evidence: string;
  insufficient: boolean;
  injection: boolean;
  attachmentEvidence?: string;
  attachmentNotes?: string;
  promptOverrides?: PromptOverrides | null;
  includeTools?: boolean;
}) {
  const {
    basePrompt, style, evidence, injection, attachmentEvidence, attachmentNotes, promptOverrides, includeTools,
  } = options;
  const system = buildAssistantSystemPrompt({
    overrides: promptOverrides,
    legacyPrompt: basePrompt,
    injectionDetected: injection,
    includeTools,
  });
  const knowledge = evidence ? wrapUntrusted(evidence, 12000) : '（本轮未检索到相关内部资料）';
  const attachmentParts: string[] = [];
  if (attachmentEvidence) {
    attachmentParts.push(`<user_attachments>\n${wrapUntrusted(attachmentEvidence, 14000)}\n</user_attachments>`);
  }
  if (attachmentNotes) {
    attachmentParts.push(`附件说明：\n${wrapUntrusted(attachmentNotes, 4000)}`);
  }
  const knowledgeBlock = buildKnowledgePrompt({
    overrides: promptOverrides,
    knowledge,
    attachmentNotes: attachmentParts.join('\n'),
    styleHint: styleHint(style),
  });
  return [system, knowledgeBlock].filter(Boolean).join('\n\n');
}

const VISION_MODEL_PATTERN = /gpt-4o|gpt-4\.1|gpt-4-turbo|gpt-4-vision|o1|o3|claude|gemini|vision|qwen.*(?:vl|vision)|llava|pixtral|glm-4v|internvl|minicpm-v/i;

export interface CitationVerification {
  cited: number[];
  invalid: number[];
  citedSources: number;
  invalidCitations: number;
  uncited: boolean;
  grounded: boolean;
}

/** 校验回答中的 [n] 引用：必须落在实际检索到的资料编号范围内；未引用任何来源视为未落地。 */
export function verifyCitations(answer: string, citations: RagCitation[], attachmentCount = 0): CitationVerification {
  const text = (answer ?? '').replace(/```[\s\S]*?```/g, ' ').replace(/`[^`]*`/g, ' ');
  const citedSet = new Set<number>();
  const invalidSet = new Set<number>();
  const pattern = /\[(\d{1,2})\]/g;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(text))) {
    const n = Number(match[1]);
    if (n <= 0) continue;
    if (n <= citations.length) citedSet.add(n);
    else invalidSet.add(n);
  }
  const attachmentCited = attachmentCount > 0 && /(?:\(|\（|\[)附件\s*\d+/.test(text);
  const cited = [...citedSet].sort((a, b) => a - b);
  const invalid = [...invalidSet].sort((a, b) => a - b);
  const uncited = citations.length > 0 && cited.length === 0 && !attachmentCited;
  const grounded = invalid.length === 0 && !uncited;
  return {
    cited, invalid, citedSources: cited.length, invalidCitations: invalid.length, uncited, grounded,
  };
}

export function modelSupportsVision(modelName?: string | null): boolean {
  return VISION_MODEL_PATTERN.test(modelName ?? '');
}

export function buildAttachmentContext(loaded: LoadedChatAttachment[], visionEnabled: boolean) {
  const evidenceParts: string[] = [];
  const notes: string[] = [];
  loaded.forEach((item, index) => {
    const label = `[附件${index + 1}]`;
    const { fileName, mimeType, kind, size, warnings } = item.snapshot;
    if (item.extractedText) {
      evidenceParts.push(`${label} 《${fileName}》（${mimeType}，${size} 字节）\n${item.extractedText.slice(0, 8000)}`);
      return;
    }
    if (kind === 'image') {
      notes.push(visionEnabled
        ? `${label} 《${fileName}》为图片，已随本轮消息以图像形式提供，可直接查看并引用。`
        : `${label} 《${fileName}》为图片，当前模型不支持视觉输入，无法查看图片内容；除非用户在文字中说明，否则不得臆测图片内容。`);
    } else if (kind === 'video' || kind === 'audio') {
      notes.push(`${label} 《${fileName}》为${kind === 'video' ? '视频' : '音频'}文件，无法解析其内容，只能依据文件名与用户文字说明作答，不得臆测。`);
    } else {
      notes.push(`${label} 《${fileName}》未能提取文本${warnings.length ? `（${warnings.join('；')}）` : ''}，不得臆测其内容。`);
    }
  });
  return { evidence: evidenceParts.join('\n\n'), notes: notes.join('\n') };
}

function attachmentLocalDigest(loaded: LoadedChatAttachment[]): string {
  const parts: string[] = [];
  loaded.forEach((item, index) => {
    if (item.extractedText) {
      parts.push(`[附件${index + 1}] 《${item.snapshot.fileName}》\n${item.extractedText.slice(0, 300)}`);
    }
  });
  return parts.slice(0, 3).join('\n\n');
}

function contentText(content: unknown): string {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content.map(part => typeof part === 'string' ? part : (part && typeof part === 'object' && 'text' in part ? String((part as { text: unknown }).text) : '')).join('');
  }
  return '';
}

function mergeReasoning(previous: string, next: string): string {
  const a = (previous ?? '').trim();
  const b = (next ?? '').trim();
  if (!a) return b;
  if (!b) return a;
  return `${a}\n\n${b}`;
}

/** 从流式分片中提取模型返回的 reasoning_content / thinking（兼容 OpenAI 兼容字段与内容块两种形式）。 */
function extractReasoningChunk(chunk: unknown): string {
  if (!chunk || typeof chunk !== 'object') return '';
  const record = chunk as {
    additional_kwargs?: Record<string, unknown>;
    response_metadata?: Record<string, unknown>;
    reasoning_content?: unknown;
    content?: unknown;
  };
  const candidates: unknown[] = [
    record.additional_kwargs?.reasoning_content,
    record.additional_kwargs?.reasoning,
    record.additional_kwargs?.thinking,
    record.reasoning_content,
    record.response_metadata?.reasoning_content,
  ];
  for (const candidate of candidates) {
    if (typeof candidate === 'string' && candidate) return candidate;
  }
  if (Array.isArray(record.content)) {
    return record.content.map((part) => {
      if (!part || typeof part !== 'object') return '';
      const block = part as { type?: unknown; reasoning?: unknown; thinking?: unknown; text?: unknown };
      if (block.type !== 'reasoning' && block.type !== 'thinking' && block.type !== 'reasoning_content') return '';
      if (typeof block.reasoning === 'string') return block.reasoning;
      if (typeof block.thinking === 'string') return block.thinking;
      if (typeof block.text === 'string') return block.text;
      return '';
    }).join('');
  }
  return '';
}

const THINK_OPEN_TAGS = ['<think>', '<thinking>'];
const THINK_CLOSE_TAGS = ['</think>', '</thinking>'];

/** 将回答正文里内联的 think 标签流式拆分为思考过程与正式回答，避免标签泄漏到回答。 */
class ThinkTagSplitter {
  private stage: 'start' | 'think' | 'answer' = 'start';
  private pending = '';

  private matchOpen(text: string): { tag: string } | 'partial' | null {
    for (const tag of THINK_OPEN_TAGS) {
      if (text.startsWith(tag)) return { tag };
    }
    return THINK_OPEN_TAGS.some(tag => tag.startsWith(text)) ? 'partial' : null;
  }

  push(text: string): { thinking: string; answer: string } {
    let thinking = '';
    let answer = '';
    let rest = text;
    if (this.stage === 'start') {
      this.pending += rest;
      const buffered = this.pending;
      const match = this.matchOpen(buffered);
      if (match === 'partial') return { thinking, answer };
      this.pending = '';
      if (match) {
        this.stage = 'think';
        rest = buffered.slice(match.tag.length);
      } else {
        this.stage = 'answer';
        return { thinking, answer: buffered };
      }
    }
    if (this.stage === 'think') {
      rest = this.pending + rest;
      this.pending = '';
      let earliest = -1;
      let closeTag = '';
      for (const tag of THINK_CLOSE_TAGS) {
        const index = rest.indexOf(tag);
        if (index >= 0 && (earliest < 0 || index < earliest)) {
          earliest = index;
          closeTag = tag;
        }
      }
      if (earliest >= 0) {
        thinking += rest.slice(0, earliest);
        this.stage = 'answer';
        answer += rest.slice(earliest + closeTag.length);
        return { thinking, answer };
      }
      const maxClose = Math.max(...THINK_CLOSE_TAGS.map(tag => tag.length));
      let keep = 0;
      for (let len = Math.min(maxClose - 1, rest.length); len > 0; len--) {
        const suffix = rest.slice(rest.length - len);
        if (THINK_CLOSE_TAGS.some(tag => tag.startsWith(suffix))) {
          keep = len;
          break;
        }
      }
      if (keep > 0) {
        thinking += rest.slice(0, rest.length - keep);
        this.pending = rest.slice(rest.length - keep);
      } else {
        thinking += rest;
      }
      return { thinking, answer };
    }
    answer += rest;
    return { thinking, answer };
  }

  flush(): { thinking: string; answer: string } {
    const buffered = this.pending;
    this.pending = '';
    if (!buffered) return { thinking: '', answer: '' };
    if (this.stage === 'think') return { thinking: buffered, answer: '' };
    return { thinking: '', answer: buffered };
  }
}

function usageOf(meta: Record<string, unknown> | undefined): AgentUsage {
  const input = Number(meta?.input_tokens ?? meta?.inputTokens ?? meta?.prompt_tokens ?? meta?.promptTokens ?? 0);
  const output = Number(meta?.output_tokens ?? meta?.outputTokens ?? meta?.completion_tokens ?? meta?.completionTokens ?? 0);
  return { inputTokens: Number.isFinite(input) ? input : 0, outputTokens: Number.isFinite(output) ? output : 0 };
}

function conversationProviderId(settings: unknown): string | null {
  const value = (settings as { providerId?: unknown } | null)?.providerId;
  return typeof value === 'string' && value ? value : null;
}

@Injectable()
export class RagChatService {
  private readonly runs = new Map<string, ActiveRun>();

  constructor(
    @Inject(DATABASE) private readonly db: Database,
    private readonly audit: AuditService,
    private readonly rag: RagKnowledgeService,
    private readonly models: ModelRegistryService,
    private readonly attachments: ChatAttachmentService,
    @Optional() private readonly toolCatalog?: AiToolCatalog,
  ) {}

  private scoped<T>(actor: RagActor, fn: (tx: Database) => Promise<T>) {
    return withTenant(this.db, actor.tenantId, async tx => {
      await tx.execute(sql`select set_config('app.user_id', ${actor.userId}, true)`);
      const live = await resolvePermissions(tx, actor.tenantId, actor.userId);
      const books = await resolveAccessibleLegalEntities(tx, actor.tenantId, actor.userId);
      if (!live || !isSessionLegalEntityAllowed(books, (actor as { legalEntityId?: string | null }).legalEntityId ?? null)) {
        throw new ForbiddenException(t('ai.answer.membershipChanged'));
      }
      if (!actor.permissions.every(code => live.permissions.includes(code))) {
        throw new ForbiddenException(t('ai.answer.authChanged'));
      }
      if (!actor.permissions.includes(P.AI_ASSISTANT_USE)) {
        throw new ForbiddenException(t('ai.answer.noToolPermission'));
      }
      const effectiveActor: RagActor = {
        ...actor, roles: live.roles, orgUnitId: live.orgUnitId ?? actor.orgUnitId,
      };
      return fn(tx);
    });
  }

  private async tenantAgentConfig(tx: Database, tenantId: string, userId: string) {
    const [agent] = await tx.select({
      systemPrompt: aiAgentConfig.systemPrompt,
      dailyTokenLimit: aiAgentConfig.dailyTokenLimit,
      maxSteps: aiAgentConfig.maxSteps,
      promptOverrides: aiAgentConfig.promptOverrides,
      defaultRagMode: aiAgentConfig.defaultRagMode,
      defaultOutputStyle: aiAgentConfig.defaultOutputStyle,
      defaultStreaming: aiAgentConfig.defaultStreaming,
      defaultMaxRetries: aiAgentConfig.defaultMaxRetries,
    }).from(aiAgentConfig).where(eq(aiAgentConfig.tenantId, tenantId)).limit(1);
    const [preference] = await tx.select({ autoApproveDanger: aiUserPreference.autoApproveDanger })
      .from(aiUserPreference)
      .where(and(eq(aiUserPreference.tenantId, tenantId), eq(aiUserPreference.userId, userId))).limit(1);
    const policies = await tx.select().from(aiToolPolicy).where(eq(aiToolPolicy.tenantId, tenantId));
    const defaultRagMode: 'off' | 'auto' | 'force' = agent?.defaultRagMode === 'off' || agent?.defaultRagMode === 'force'
      ? agent.defaultRagMode : 'auto';
    const defaultOutputStyle: 'concise' | 'standard' | 'detailed' = agent?.defaultOutputStyle === 'standard'
      || agent?.defaultOutputStyle === 'detailed' ? agent.defaultOutputStyle : 'concise';
    return {
      systemPrompt: agent?.systemPrompt ?? null,
      dailyTokenLimit: agent?.dailyTokenLimit ?? 200000,
      maxSteps: agent?.maxSteps ?? 0,
      autoApproveDanger: preference?.autoApproveDanger ?? false,
      promptOverrides: normalizePromptOverrides(agent?.promptOverrides),
      policy: Object.fromEntries(policies.map(p => [p.toolName, { enabled: p.enabled, requireConfirm: p.requireConfirm }])) as ToolPolicy,
      defaultRagMode,
      defaultOutputStyle,
      defaultStreaming: agent?.defaultStreaming ?? true,
      defaultMaxRetries: agent?.defaultMaxRetries ?? 2,
    };
  }

  private async userChatDefaults(tx: Database, tenantId: string, userId: string) {
    const [agent] = await tx.select({
      ragMode: aiAgentConfig.defaultRagMode,
      outputStyle: aiAgentConfig.defaultOutputStyle,
      streaming: aiAgentConfig.defaultStreaming,
      maxRetries: aiAgentConfig.defaultMaxRetries,
    }).from(aiAgentConfig).where(eq(aiAgentConfig.tenantId, tenantId)).limit(1);
    const [row] = await tx.select().from(aiUserPreference)
      .where(and(eq(aiUserPreference.tenantId, tenantId), eq(aiUserPreference.userId, userId))).limit(1);
    const ragMode = row?.ragMode ?? agent?.ragMode;
    const outputStyle = row?.outputStyle ?? agent?.outputStyle;
    return {
      row,
      providerId: row?.providerId ?? null,
      model: row?.model ?? null,
      ragMode: (ragMode === 'off' || ragMode === 'force' ? ragMode : 'auto') as 'off' | 'auto' | 'force',
      outputStyle: (outputStyle === 'standard' || outputStyle === 'detailed' ? outputStyle : 'concise') as 'concise' | 'standard' | 'detailed',
      kbIds: row?.kbIds ?? [],
      maxSteps: row?.maxSteps ?? null,
      streaming: row?.streaming ?? agent?.streaming ?? true,
      maxRetries: row?.maxRetries ?? agent?.maxRetries ?? 2,
      autoApproveDanger: row?.autoApproveDanger ?? false,
    };
  }

  async modelCatalog(actor: ModelActor) {
    const list = await this.models.list(actor);
    const items = list.items
      .filter(provider => provider.enabled)
      .flatMap(provider => provider.models
        .filter(model => model.enabled)
        .map(model => ({
          id: model.id, providerId: provider.id, name: provider.name, model: model.modelId,
          displayName: model.displayName, contextWindow: model.contextWindow ?? provider.contextWindow,
          isDefault: model.isDefault, hasKey: provider.hasKey,
          inputPrice: model.inputPrice, outputPrice: model.outputPrice,
        })));
    items.sort((a, b) => Number(b.isDefault) - Number(a.isDefault)
      || a.name.localeCompare(b.name) || a.model.localeCompare(b.model));
    return { items, envFallback: list.envFallback, modelUseAllowed: actor.permissions.includes(P.AI_MODEL_USE) };
  }

  async preferences(actor: ModelActor) {
    return this.scoped(actor as RagActor, async tx => {
      const pref = await this.userChatDefaults(tx, actor.tenantId, actor.userId);
      return {
        providerId: pref.providerId,
        model: pref.model,
        ragMode: pref.ragMode,
        outputStyle: pref.outputStyle,
        kbIds: pref.kbIds,
        maxSteps: pref.maxSteps,
        streaming: pref.streaming,
        maxRetries: pref.maxRetries,
        autoApproveDanger: pref.autoApproveDanger,
      };
    });
  }

  async updatePreferences(actor: ModelActor, input: z.infer<typeof chatPreferenceSchema>) {
    return this.scoped(actor as RagActor, async tx => {
      const current = await this.userChatDefaults(tx, actor.tenantId, actor.userId);
      const existing = current.row;
      const values = {
        providerId: input.providerId === undefined ? current.providerId : input.providerId,
        model: input.model === undefined ? current.model : input.model,
        ragMode: input.ragMode ?? current.ragMode,
        outputStyle: input.outputStyle ?? current.outputStyle,
        kbIds: input.kbIds ?? current.kbIds,
        maxSteps: input.maxSteps === undefined ? current.maxSteps : input.maxSteps,
        streaming: input.streaming ?? current.streaming,
        maxRetries: input.maxRetries ?? current.maxRetries,
        autoApproveDanger: input.autoApproveDanger ?? current.autoApproveDanger,
        updatedAt: new Date(),
      };
      const [row] = existing
        ? await tx.update(aiUserPreference).set(values).where(eq(aiUserPreference.id, existing.id)).returning()
        : await tx.insert(aiUserPreference).values({ tenantId: actor.tenantId, userId: actor.userId, ...values }).returning();
      return {
        providerId: row!.providerId, model: row!.model, ragMode: row!.ragMode,
        outputStyle: row!.outputStyle, kbIds: row!.kbIds, maxSteps: row!.maxSteps, streaming: row!.streaming,
        maxRetries: row!.maxRetries, autoApproveDanger: row!.autoApproveDanger,
      };
    });
  }

  async conversations(actor: RagActor, params: { keyword?: string; archived?: boolean; page?: number; size?: number }) {
    return this.scoped(actor, async tx => {
      const page = Math.max(1, params.page ?? 1);
      const size = Math.min(100, Math.max(1, params.size ?? 50));
      const where = and(
        eq(aiConversation.tenantId, actor.tenantId), eq(aiConversation.userId, actor.userId),
        eq(aiConversation.archived, params.archived ?? false),
      );
      const rows = await tx.select().from(aiConversation).where(where)
        .orderBy(desc(aiConversation.pinned), desc(aiConversation.updatedAt), desc(aiConversation.id))
        .limit(size).offset((page - 1) * size);
      const totalRow = await tx.select({ n: sql<number>`count(*)::int` }).from(aiConversation).where(where);
      const kw = params.keyword?.trim().toLowerCase();
      const filtered = kw ? rows.filter(r => r.title.toLowerCase().includes(kw)) : rows;
      return {
        items: filtered.map(c => ({
          id: c.id, title: c.title, pinned: c.pinned, archived: c.archived,
          model: c.model, providerId: conversationProviderId(c.settings),
          ragMode: c.ragMode, outputStyle: c.outputStyle, kbIds: c.kbIds,
          compactedCount: c.compactedCount, hasSummary: Boolean(c.contextSummary),
          updatedAt: c.updatedAt.toISOString(), createdAt: c.createdAt.toISOString(),
        })),
        total: kw ? filtered.length : totalRow[0]?.n ?? 0, page, size,
      };
    });
  }

  async createConversation(actor: RagActor, input?: { title?: string; model?: string | null; providerId?: string | null; ragMode?: string; outputStyle?: string; kbIds?: string[] }) {
    return this.scoped(actor, async tx => {
      const pref = await this.userChatDefaults(tx, actor.tenantId, actor.userId);
      const [row] = await tx.insert(aiConversation).values({
        tenantId: actor.tenantId, userId: actor.userId,
        title: input?.title?.trim().slice(0, 100) || t('ai.answer.consultTitle'),
        model: input?.model ?? null, ragMode: input?.ragMode ?? pref.ragMode,
        outputStyle: input?.outputStyle ?? pref.outputStyle, kbIds: input?.kbIds ?? pref.kbIds,
        settings: input?.providerId ? { providerId: input.providerId } : {},
      }).returning();
      return {
        id: row.id, title: row.title, pinned: row.pinned, archived: row.archived,
        model: row.model, providerId: conversationProviderId(row.settings),
        ragMode: row.ragMode, outputStyle: row.outputStyle, kbIds: row.kbIds,
        updatedAt: row.updatedAt.toISOString(), createdAt: row.createdAt.toISOString(),
      };
    });
  }

  async patchConversation(actor: RagActor, id: string, input: z.infer<typeof conversationPatchSchema>) {
    return this.scoped(actor, async tx => {
      const [existing] = await tx.select().from(aiConversation)
        .where(and(eq(aiConversation.tenantId, actor.tenantId), eq(aiConversation.userId, actor.userId), eq(aiConversation.id, id))).limit(1);
      if (!existing) throw missing();
      const settings = { ...(existing.settings ?? {}) };
      if (input.providerId !== undefined) {
        if (input.providerId) settings.providerId = input.providerId; else delete settings.providerId;
      }
      const [updated] = await tx.update(aiConversation).set({
        title: input.title?.trim().slice(0, 100) ?? existing.title,
        pinned: input.pinned ?? existing.pinned, archived: input.archived ?? existing.archived,
        // 切换模型提供方时旧 model 属于原提供方，必须清空由下一次对话重新指定
        model: input.model !== undefined ? input.model : input.providerId !== undefined ? null : existing.model,
        ragMode: input.ragMode ?? existing.ragMode,
        outputStyle: input.outputStyle ?? existing.outputStyle,
        kbIds: input.kbIds ?? existing.kbIds, settings, updatedAt: new Date(),
      }).where(eq(aiConversation.id, id)).returning();
      return {
        id: updated.id, title: updated.title, pinned: updated.pinned, archived: updated.archived,
        model: updated.model, providerId: conversationProviderId(updated.settings),
        ragMode: updated.ragMode, outputStyle: updated.outputStyle, kbIds: updated.kbIds,
        updatedAt: updated.updatedAt.toISOString(),
      };
    });
  }

  async deleteConversation(actor: RagActor, id: string) {
    const removedKeys = await this.scoped(actor, async tx => {
      const [existing] = await tx.select().from(aiConversation)
        .where(and(eq(aiConversation.tenantId, actor.tenantId), eq(aiConversation.userId, actor.userId), eq(aiConversation.id, id))).limit(1);
      if (!existing) throw missing();
      const logs = await tx.select({ attachments: aiQueryLog.attachments }).from(aiQueryLog).where(and(
        eq(aiQueryLog.tenantId, actor.tenantId), eq(aiQueryLog.userId, actor.userId), eq(aiQueryLog.conversationId, id),
      ));
      const attachmentIds = logs.flatMap(log => (log.attachments ?? []).map(item => item.id));
      const keys = await this.attachments.purgeInTx(tx, actor.tenantId, actor.userId, attachmentIds);
      await tx.delete(aiQueryLog).where(and(
        eq(aiQueryLog.tenantId, actor.tenantId), eq(aiQueryLog.userId, actor.userId), eq(aiQueryLog.conversationId, id),
      ));
      await tx.delete(aiConversation)
        .where(and(eq(aiConversation.tenantId, actor.tenantId), eq(aiConversation.userId, actor.userId), eq(aiConversation.id, id)));
      await this.audit.record(tx, {
        tenantId: actor.tenantId, userId: actor.userId, action: 'ai.chat.delete',
        resourceType: 'ai_conversation', resourceId: id,
        payload: { title: existing.title, attachments: new Set(attachmentIds).size },
      });
      return keys;
    });
    removeStoredFiles(removedKeys);
    return { ok: true };
  }

  async clearConversation(actor: RagActor, id: string) {
    const removedKeys = await this.scoped(actor, async tx => {
      const [existing] = await tx.select().from(aiConversation)
        .where(and(eq(aiConversation.tenantId, actor.tenantId), eq(aiConversation.userId, actor.userId), eq(aiConversation.id, id))).limit(1);
      if (!existing) throw missing();
      const logs = await tx.select({ attachments: aiQueryLog.attachments }).from(aiQueryLog).where(and(
        eq(aiQueryLog.tenantId, actor.tenantId), eq(aiQueryLog.userId, actor.userId), eq(aiQueryLog.conversationId, id),
      ));
      const attachmentIds = logs.flatMap(log => (log.attachments ?? []).map(item => item.id));
      const keys = await this.attachments.purgeInTx(tx, actor.tenantId, actor.userId, attachmentIds);
      await tx.delete(aiQueryLog).where(and(
        eq(aiQueryLog.tenantId, actor.tenantId), eq(aiQueryLog.userId, actor.userId), eq(aiQueryLog.conversationId, id),
      ));
      await tx.update(aiConversation).set({ contextSummary: null, compactedCount: 0, updatedAt: new Date() })
        .where(eq(aiConversation.id, id));
      return keys;
    });
    removeStoredFiles(removedKeys);
    return { ok: true };
  }

  async history(actor: RagActor, id: string, limit = 100) {
    return this.scoped(actor, async tx => {
      const [conv] = await tx.select().from(aiConversation)
        .where(and(eq(aiConversation.tenantId, actor.tenantId), eq(aiConversation.userId, actor.userId), eq(aiConversation.id, id))).limit(1);
      if (!conv) throw missing();
      const rows = await tx.select().from(aiQueryLog)
        .where(and(eq(aiQueryLog.tenantId, actor.tenantId), eq(aiQueryLog.userId, actor.userId), eq(aiQueryLog.conversationId, id)))
        .orderBy(aiQueryLog.createdAt, aiQueryLog.id).limit(Math.min(200, Math.max(1, limit)));
      const ids = rows.map(row => row.id);
      const feedbackRows = ids.length
        ? await tx.select().from(aiFeedback).where(and(
            eq(aiFeedback.tenantId, actor.tenantId), eq(aiFeedback.userId, actor.userId),
            inArray(aiFeedback.queryId, ids),
          ))
        : [];
      const feedbackMap = new Map<string, ChatFeedback>(feedbackRows.map(row => [row.queryId, {
        rating: row.rating === 'down' ? 'down' : 'up', reason: row.reason, comment: row.comment,
      }]));
      const compactedCount = Math.min(Math.max(conv.compactedCount, 0), rows.length);
      return {
        conversation: {
          id: conv.id, title: conv.title, pinned: conv.pinned, archived: conv.archived,
          model: conv.model, providerId: conversationProviderId(conv.settings),
          ragMode: conv.ragMode, outputStyle: conv.outputStyle, kbIds: conv.kbIds,
          compactedCount, hasSummary: Boolean(conv.contextSummary),
          updatedAt: conv.updatedAt.toISOString(),
        },
        items: rows.map((row, index) => ({
          ...this.publicTurn(row, feedbackMap.get(row.id) ?? null),
          compacted: index < compactedCount,
        })),
      };
    });
  }

  private publicTurn(row: typeof aiQueryLog.$inferSelect, feedback: ChatFeedback | null = null): ChatTurn {
    return {
      id: row.id, conversationId: row.conversationId, question: row.question, answer: row.answer,
      reasoning: row.reasoning ?? '',
      mode: row.mode, citations: row.citations ?? [], ragStats: row.ragStats ?? {},
      attachments: (row.attachments ?? []).map(toAttachmentMeta),
      trace: row.trace ?? [],
      toolSources: row.toolSources ?? [],
      feedback,
      usage: row.usage ?? { inputTokens: 0, outputTokens: 0 }, durationMs: row.durationMs,
      createdAt: row.createdAt.toISOString(),
    };
  }

  async compactConversation(actor: RagActor, id: string, meta: ChatMeta = {}) {
    const conv = await this.scoped(actor, async tx => {
      const [row] = await tx.select().from(aiConversation)
        .where(and(eq(aiConversation.tenantId, actor.tenantId), eq(aiConversation.userId, actor.userId), eq(aiConversation.id, id))).limit(1);
      if (!row) throw missing();
      return row;
    });
    const turns = await this.loadTurns(actor, id);
    const model = await this.resolveModel(actor, conv);
    const summarizedCount = conv.contextSummary ? Math.min(Math.max(conv.compactedCount, 0), turns.length) : 0;
    const pendingTurns = turns.slice(summarizedCount);
    const result = await compactTurns(pendingTurns, conv.contextSummary, model, meta.abortSignal);
    const nextCompactedCount = summarizedCount + result.compactedTurns;
    await this.scoped(actor, async tx => {
      await tx.update(aiConversation).set({
        contextSummary: result.summary || null,
        compactedCount: nextCompactedCount,
        updatedAt: new Date(),
      }).where(eq(aiConversation.id, id));
      await this.audit.record(tx, {
        tenantId: actor.tenantId, userId: actor.userId, ...meta, action: 'ai.chat.compact',
        resourceType: 'ai_conversation', resourceId: id,
        payload: { compactedTurns: result.compactedTurns, savedTokens: result.savedTokens, usedModel: result.usedModel },
      });
    });
    if (model && (result.usage.inputTokens || result.usage.outputTokens)) {
      await recordTokenUsage(
        this.db, actor.tenantId, actor.userId, result.usage.inputTokens, result.usage.outputTokens,
        modelDimension(model),
      );
    }
    return {
      compactedTurns: result.compactedTurns, savedTokens: result.savedTokens,
      usedModel: result.usedModel, keptTurns: result.keptTurns.length,
      summary: result.summary.slice(0, 600),
    };
  }

  private async loadTurns(actor: RagActor, conversationId: string): Promise<ChatTurnRecord[]> {
    return this.scoped(actor, async tx => {
      const rows = await tx.select().from(aiQueryLog)
        .where(and(eq(aiQueryLog.tenantId, actor.tenantId), eq(aiQueryLog.userId, actor.userId), eq(aiQueryLog.conversationId, conversationId)))
        .orderBy(aiQueryLog.createdAt, aiQueryLog.id).limit(200);
      return rows.map(r => ({
        id: r.id,
        question: r.attachments?.length
          ? `${r.question}\n[用户上传附件：${r.attachments.map(item => item.fileName).join('、')}]`
          : r.question,
        answer: r.answer, createdAt: r.createdAt.toISOString(),
      }));
    });
  }

  private async resolveModel(actor: RagActor, conv: typeof aiConversation.$inferSelect, request?: { providerId?: string | null; model?: string | null }) {
    const settings = (conv.settings ?? {}) as { providerId?: string };
    const requested = request?.providerId || request?.model
      ? { providerId: request.providerId ?? null, model: request.model ?? null }
      : (conv.model || settings.providerId)
        ? { providerId: settings.providerId ?? null, model: conv.model ?? null }
        : undefined;
    return this.models.resolve(actor as ModelActor, requested);
  }

  async exportMarkdown(actor: RagActor, id: string) {
    const data = await this.history(actor, id, 200);
    const lines = [`# ${data.conversation.title}`, '', `> 导出时间：${new Date().toISOString()}`, ''];
    data.items.forEach((turn, index) => {
      lines.push(`## 第 ${index + 1} 轮`, '', `**用户：** ${turn.question}`, '');
      if (turn.attachments.length) {
        lines.push(`**附件：** ${turn.attachments.map(a => `${a.fileName}（${a.kind}，${a.size} B）`).join('、')}`, '');
      }
      if (turn.reasoning) {
        lines.push('**思考过程：**', '', ...turn.reasoning.split('\n').map(line => `> ${line}`), '');
      }
      lines.push(turn.answer, '');
      if (turn.citations.length) {
        lines.push('**参考来源：**', '');
        turn.citations.forEach((c, i) => {
          const kindLabel = c.kind === 'qa' ? '问答' : c.kind === 'file' ? '文件' : c.kind === 'url' ? '网页' : '文档';
          const origin = c.sourceUrl ? ` · ${c.sourceUrl}` : c.sourceName ? ` · ${c.sourceName}` : '';
          lines.push(`${i + 1}. [${kindLabel}] 《${c.title}》${c.heading ? ` / ${c.heading}` : ''}（片段 ${c.chunkIndex + 1}${origin}）`);
        });
        lines.push('');
      }
      if (turn.toolSources.length) {
        lines.push('**数据来源：**', '');
        for (const source of turn.toolSources) {
          const meta = [
            source.endpoint ? `接口 ${source.endpoint}` : '',
            source.recordCount !== null ? `${source.recordCount} 条记录` : '',
          ].filter(Boolean).join(' · ');
          lines.push(`- [${source.id}] ${source.title}${meta ? `（${meta}）` : ''}`);
        }
        lines.push('');
      }
    });
    return { fileName: `${data.conversation.title.replace(/[\\/:*?"<>|]/g, '_') || 'conversation'}.md`, markdown: lines.join('\n') };
  }

  /** 手动或自动为会话生成简短标题（基于最近一轮问答）；模型不可用时回退为首条问题截断。 */
  async autoTitle(actor: RagActor, id: string, meta: ChatMeta = {}) {
    const conv = await this.scoped(actor, async tx => {
      const [row] = await tx.select().from(aiConversation)
        .where(and(eq(aiConversation.tenantId, actor.tenantId), eq(aiConversation.userId, actor.userId), eq(aiConversation.id, id))).limit(1);
      if (!row) throw missing();
      return row;
    });
    const turns = await this.loadTurns(actor, id);
    if (!turns.length) throw new BadRequestException(t('ai.chat.autoTitleEmpty'));
    const first = turns[0];
    const model = await this.resolveModel(actor, conv);
    let title = first.question.trim().slice(0, 30) || t('ai.answer.consultTitle');
    let generated = false;
    if (model) {
      const result = await generateTitleFor(model, first.question, first.answer);
      if (result) {
        title = result.title;
        generated = true;
        if (result.usage.inputTokens || result.usage.outputTokens) {
          await recordTokenUsage(
            this.db, actor.tenantId, actor.userId, result.usage.inputTokens, result.usage.outputTokens,
            modelDimension(model),
          );
        }
      }
    }
    await this.scoped(actor, async tx => {
      await tx.update(aiConversation).set({ title, updatedAt: new Date() })
        .where(and(eq(aiConversation.tenantId, actor.tenantId), eq(aiConversation.userId, actor.userId), eq(aiConversation.id, id)));
      await this.audit.record(tx, {
        tenantId: actor.tenantId, userId: actor.userId, ...meta, action: 'ai.chat.autoTitle',
        resourceType: 'ai_conversation', resourceId: id, payload: { title, generated },
      });
    });
    return { id, title, generated };
  }

  /** 多模型并排对比：共享一次知识库检索与系统提示词，并行调用 2–3 个指定已启用模型，不写入会话历史。 */
  async compare(actor: RagActor, input: AiCompareInput, meta: ChatMeta = {}) {
    if (!actor.permissions.includes(P.AI_MODEL_USE)) {
      throw new ForbiddenException(t('ai.model.noModelPermission'));
    }
    const question = scrub(input.question).slice(0, 2000);
    if (!question) throw new BadRequestException(t('ai.chat.emptyQuestion'));
    const targets = await Promise.all(input.models.map(item =>
      this.models.resolveExact(actor as ModelActor, item.providerId, item.model)));
    const effectiveActor = await this.effectiveActor(actor);
    const agentConfig = await this.scoped(actor, tx => this.tenantAgentConfig(tx, actor.tenantId, actor.userId));
    const ragMode = input.ragMode ?? agentConfig.defaultRagMode;
    const outputStyle = input.outputStyle ?? agentConfig.defaultOutputStyle;
    const kbIds = input.kbIds ?? [];
    const quota = await checkDailyQuota(this.db, actor.tenantId, actor.userId, agentConfig.dailyTokenLimit);
    if (!quota.allowed) {
      throw new HttpException({
        code: 'AI_DAILY_QUOTA_EXCEEDED',
        message: t('ai.chat.quotaExceeded', { limit: quota.limit }),
      }, 429);
    }
    let hits: RagCitation[] = [];
    let evidence = '';
    let insufficient = ragMode !== 'off';
    if (ragMode !== 'off') {
      const result = await this.rag.search(effectiveActor, question, {
        spaceIds: kbIds.length ? kbIds : undefined, limit: 6,
      });
      hits = result.hits.map(h => ({
        chunkId: h.chunkId, docId: h.docId, title: h.title, category: h.category,
        chunkIndex: h.chunkIndex, heading: h.heading, score: h.score, excerpt: h.excerpt,
        spaceId: h.spaceId, kind: h.kind, sourceUrl: h.sourceUrl ?? null,
        sourceName: h.sourceName ?? null, docVersion: h.docVersion,
      }));
      evidence = RagKnowledgeService.contextFromHits(result.hits);
      insufficient = result.insufficient;
    }
    const injectionDetected = detectInjection(question);
    const started = Date.now();
    type CompareResult = {
      providerId: string; providerName: string; model: string; displayName: string;
      answer: string; reasoning: string; usage: AgentUsage; durationMs: number;
      citedSources: number; invalidCitations: number; grounded: boolean; error: string | null;
    };
    const results: CompareResult[] = await Promise.all(targets.map(async (target): Promise<CompareResult> => {
      const modelStarted = Date.now();
      const base: CompareResult = {
        providerId: target.providerId ?? '', providerName: target.name, model: target.model,
        displayName: target.displayName ?? target.model,
        answer: '', reasoning: '', usage: { inputTokens: 0, outputTokens: 0 }, durationMs: 0,
        citedSources: 0, invalidCitations: 0, grounded: false, error: null,
      };
      try {
        const systemPrompt = buildRagSystemPrompt({
          basePrompt: agentConfig.systemPrompt, style: outputStyle, ragMode, evidence,
          insufficient, injection: injectionDetected, promptOverrides: agentConfig.promptOverrides,
          includeTools: false,
        });
        const messages = buildContextMessages(systemPrompt, null, [], question);
        const llm = new ChatOpenAI({
          apiKey: target.apiKey, model: target.model, temperature: target.temperature,
          maxTokens: outputLimits(outputStyle, target.maxTokens), maxRetries: 0,
          timeout: MODEL_TIMEOUTS.chatMs, configuration: { baseURL: target.endpoint },
        });
        const response = await llm.invoke(messages, { signal: AbortSignal.timeout(MODEL_TIMEOUTS.chatMs) });
        const answer = scrub(contentText(response.content).trim()).slice(0, 16000);
        const usage = usageOf((response as { usage_metadata?: Record<string, unknown> }).usage_metadata);
        const verified = verifyCitations(answer, hits, 0);
        return {
          ...base, answer, reasoning: extractReasoningChunk(response),
          usage, durationMs: Date.now() - modelStarted,
          citedSources: verified.citedSources, invalidCitations: verified.invalidCitations,
          grounded: verified.grounded,
        };
      } catch (error) {
        const failure = describeModelFailure(error, MODEL_TIMEOUTS.chatMs);
        return { ...base, durationMs: Date.now() - modelStarted, error: failure.message };
      }
    }));
    for (let index = 0; index < targets.length; index++) {
      const target = targets[index];
      const usage = results[index]?.usage;
      if (!usage || results[index]?.error) continue;
      if (!usage.inputTokens && !usage.outputTokens) continue;
      await recordTokenUsage(
        this.db, actor.tenantId, actor.userId, usage.inputTokens, usage.outputTokens, modelDimension(target),
      );
    }
    await this.scoped(actor, async tx => {
      await this.audit.record(tx, {
        tenantId: actor.tenantId, userId: actor.userId, ...meta, action: 'ai.chat.compare',
        resourceType: 'ai_model', resourceId: null,
        payload: {
          models: input.models.length, ragMode, outputStyle, durationMs: Date.now() - started,
          failures: results.filter(item => item.error).length,
        },
      });
    });
    return { question, ragMode, outputStyle, citations: hits, insufficient, results };
  }

  /**
   * 统一助手：自动检索知识库 + 受控工具调用 + 敏感操作人工确认。
   * 事件：context / compact / citations / tool_call / tool_result / reset / confirm / suspended /
   * delta / usage / end / warning / error。
   */
  async ask(
    actor: RagActor, request: ChatRequest, meta: ChatMeta,
    onEvent: (event: ChatEvent) => void | Promise<void>, runId: string,
  ): Promise<ChatAskResult> {
    const started = Date.now();
    const counter = { seq: 0 };
    let chain: Promise<void> = Promise.resolve();
    const emit = (event: string, data: Record<string, unknown>) => {
      chain = chain.then(async () => {
        counter.seq += 1;
        const payload = { ...data, runId, seq: counter.seq };
        // 增量文本不落库，断线重放依赖 citations/context/usage/end（end 携带完整回答；思考过程随 end 的 turn 持久化）
        if (event !== 'delta' && event !== 'thinking') await this.persistEvent(actor, runId, counter.seq, event, payload);
        await onEvent({ event, data: payload });
      });
      return chain;
    };

    const question = scrub(request.question).slice(0, 2000);
    if (!question) throw new BadRequestException(t('ai.chat.emptyQuestion'));
    const loadedAttachments = request.attachmentIds?.length
      ? await this.attachments.loadForActor(actor, request.attachmentIds)
      : [];
    const attachmentSnapshots = loadedAttachments.map(item => item.snapshot);

    const conv = await this.ensureConversation(actor, request);
    const effectiveActor = await this.effectiveActor(actor);
    const pref = await this.preferences(actor as ModelActor);
    const ragMode = request.ragMode ?? (conv.ragMode as 'off' | 'auto' | 'force') ?? pref.ragMode ?? 'auto';
    const outputStyle = request.outputStyle ?? conv.outputStyle ?? pref.outputStyle ?? 'concise';
    const kbIds = request.kbIds ?? conv.kbIds ?? pref.kbIds ?? [];
    const model = await this.resolveModel(actor, conv, request);
    const agentConfig = await this.scoped(actor, tx => this.tenantAgentConfig(tx, actor.tenantId, actor.userId));
    if (model) {
      const quota = await checkDailyQuota(this.db, actor.tenantId, actor.userId, agentConfig.dailyTokenLimit);
      if (!quota.allowed) {
        throw new HttpException({
          code: 'AI_DAILY_QUOTA_EXCEEDED',
          message: t('ai.chat.quotaExceeded', { limit: quota.limit }),
        }, 429);
      }
    }

    if (request.editTurnId || request.regenerateTurnId) {
      const truncated = await this.truncateFrom(
        actor, conv.id, request.editTurnId ?? request.regenerateTurnId!, request.attachmentIds ?? [],
      );
      conv.contextSummary = truncated.contextSummary;
      conv.compactedCount = truncated.compactedCount;
    }

    const turns = await this.loadTurns(actor, conv.id);
    let summary = conv.contextSummary;
    const basePrompt = agentConfig.systemPrompt;
    const contextWindow = model?.contextWindow ?? windowForModel(model?.model ?? conv.model);
    const summarizedCount = summary ? Math.min(Math.max(conv.compactedCount, 0), turns.length) : 0;
    const pendingTurns = turns.slice(summarizedCount);
    const preMessages = buildContextMessages('', summary, pendingTurns, question);
    const preStats = contextStats(preMessages, summary, model?.model ?? null, contextWindow);
    let compacted = false;
    let activeTurns = pendingTurns;
    if (preStats.shouldCompact && pendingTurns.length > KEEP_RECENT_TURNS) {
      const older = pendingTurns.slice(0, pendingTurns.length - KEEP_RECENT_TURNS);
      // 仅少量轮次时改用本地摘要，避免为少量内容反复调用模型反而增加 token 消耗
      const compactModel = older.length >= 4 ? model : null;
      const compactedResult = await compactTurns(older, summary, compactModel, meta.abortSignal, 0);
      summary = compactedResult.summary || null;
      compacted = compactedResult.compactedTurns > 0;
      if (compacted) {
        activeTurns = pendingTurns.slice(-KEEP_RECENT_TURNS);
        await this.scoped(actor, async tx => {
          await tx.update(aiConversation).set({
            contextSummary: summary, compactedCount: summarizedCount + compactedResult.compactedTurns,
          }).where(eq(aiConversation.id, conv.id));
        });
        if (model && (compactedResult.usage.inputTokens || compactedResult.usage.outputTokens)) {
          await recordTokenUsage(
            this.db, actor.tenantId, actor.userId,
            compactedResult.usage.inputTokens, compactedResult.usage.outputTokens, modelDimension(model),
          );
        }
        await emit('compact', {
          compactedTurns: compactedResult.compactedTurns, savedTokens: compactedResult.savedTokens,
          usedModel: compactedResult.usedModel, summaryPreview: summary?.slice(0, 200) ?? '',
        });
      }
    }

    let hits: RagCitation[] = [];
    let insufficient = ragMode !== 'off';
    let evidence = '';
    if (ragMode !== 'off') {
      const result = await this.rag.search(effectiveActor, question, {
        spaceIds: kbIds.length ? kbIds : undefined, limit: 6,
      });
      hits = result.hits.map(h => ({
        chunkId: h.chunkId, docId: h.docId, title: h.title, category: h.category,
        chunkIndex: h.chunkIndex, heading: h.heading, score: h.score, excerpt: h.excerpt,
        spaceId: h.spaceId, kind: h.kind, sourceUrl: h.sourceUrl ?? null,
        sourceName: h.sourceName ?? null, docVersion: h.docVersion,
      }));
      evidence = RagKnowledgeService.contextFromHits(result.hits);
      insufficient = result.insufficient;
      await emit('citations', { items: hits, insufficient, coverage: result.coverage, candidates: result.candidates });
    } else {
      await emit('citations', { items: [], insufficient: false, coverage: 0, candidates: 0 });
    }
    const injectionDetected = detectInjection(question);
    const visionEnabled = modelSupportsVision(model?.model);
    const attachmentContext = buildAttachmentContext(loadedAttachments, visionEnabled);
    const hasAttachmentEvidence = Boolean(attachmentContext.evidence);
    const effectiveInsufficient = insufficient && !hasAttachmentEvidence;
    const ragStats: RagStats = {
      mode: ragMode, hits: hits.length, insufficient, compacted,
      providerId: model?.providerId ?? undefined, model: model?.model ?? undefined,
      contextUsed: preStats.usedTokens, contextWindow, attachments: attachmentSnapshots.length,
    };
    await emit('context', {
      conversationId: conv.id, question, ragMode, outputStyle, model: model?.model ?? null,
      provider: model ? { id: model.providerId, name: model.name, source: model.source } : null,
      context: { usedTokens: preStats.usedTokens, maxTokens: contextWindow, ratio: preStats.ratio },
      attachments: attachmentSnapshots.map(toAttachmentMeta),
    });

    const principal: Principal = {
      tenantId: actor.tenantId, userId: actor.userId, permissions: actor.permissions,
      legalEntityId: (actor as { legalEntityId?: string | null }).legalEntityId ?? null,
    };
    const trace: AgentTraceEntry[] = [];
    const toolSources: ToolSourceRef[] = [];
    const toolCtx = tenantContext(this.db, this.audit, principal, {
      requestId: meta.requestId, clientIp: meta.clientIp, trace,
      cookie: meta.cookie ?? '', locale: meta.locale, bearerToken: meta.bearerToken,
      conversationId: conv.id, runId,
    });
    const registry = this.toolCatalog?.toolRegistry;
    if (registry && this.toolCatalog) toolCtx.transport = this.toolCatalog.transportClient;
    const policy = agentConfig.policy;
    const specs = registry ? registry.list(principal, policy) : [];
    const specByName = new Map<string, ToolSpec>(specs.map(spec => [spec.name, spec]));

    let answer = '';
    let reasoning = '';
    let usage: AgentUsage = { inputTokens: 0, outputTokens: 0 };
    let mode = 'RAG';
    let modelCalled = false;
    let messages: BaseMessage[] = [];
    const localDigest = (prefix: string) =>
      `${prefix}\n\n${hits.slice(0, 4).map((h, i) => `[${i + 1}] 《${h.title}》${h.heading ? ` / ${h.heading}` : ''}\n${h.excerpt.slice(0, 260)}`).join('\n\n')}`;
    const localWithAttachments = (prefix: string, fallbackNoEvidence = false) => {
      const parts: string[] = [];
      if (hits.length && !insufficient) parts.push(localDigest(prefix));
      const attachmentDigest = attachmentLocalDigest(loadedAttachments);
      if (attachmentDigest) parts.push(`${t('ai.chat.attach.localPrefix')}\n\n${attachmentDigest}`);
      if (parts.length) return parts.join('\n\n');
      return fallbackNoEvidence ? t('ai.chat.modelDown') : noEvidence();
    };

    if (!model) {
      mode = 'LOCAL';
      answer = localWithAttachments(t('ai.chat.localPrefix'));
      await emit('delta', { text: answer });
    } else {
      const systemPrompt = buildRagSystemPrompt({
        basePrompt, style: outputStyle, ragMode, evidence, insufficient: effectiveInsufficient, injection: injectionDetected,
        attachmentEvidence: attachmentContext.evidence, attachmentNotes: attachmentContext.notes,
        promptOverrides: agentConfig.promptOverrides, includeTools: specs.length > 0,
      });
      messages = buildContextMessages(systemPrompt, summary, activeTurns, question);
      const imageParts: Array<{ type: 'image_url'; image_url: { url: string } }> = [];
      if (visionEnabled) {
        for (const item of loadedAttachments) {
          if (imageParts.length >= 3) break;
          if (item.snapshot.kind !== 'image' || item.snapshot.size > 5 * 1024 * 1024) continue;
          const buffer = readChatFile(item.storageKey);
          if (buffer) {
            imageParts.push({
              type: 'image_url',
              image_url: { url: `data:${item.snapshot.mimeType};base64,${buffer.toString('base64')}` },
            });
          }
        }
      }
      if (imageParts.length && messages.length) {
        messages[messages.length - 1] = new HumanMessage({
          content: [{ type: 'text', text: question }, ...imageParts],
        });
      }
      const llm = new ChatOpenAI({
        apiKey: model.apiKey, model: model.model, temperature: model.temperature,
        maxTokens: outputLimits(outputStyle, model.maxTokens), maxRetries: 0, timeout: MODEL_TIMEOUTS.chatMs,
        configuration: { baseURL: model.endpoint },
      });
      const budget = meta.abortSignal
        ? AbortSignal.any([meta.abortSignal, AbortSignal.timeout(MODEL_TIMEOUTS.chatBudgetMs)])
        : AbortSignal.timeout(MODEL_TIMEOUTS.chatBudgetMs);
      const checkpointContext: ChatCheckpointContext = {
        question, citations: hits, ragStats, attachments: attachmentSnapshots,
        outputStyle, ragMode, kbIds, model: model.model, providerId: model.providerId,
        trace, toolSources, startedAt: started, conversationId: conv.id,
      };
      const { steps: maxSteps } = stepGuard(pref.maxSteps ?? agentConfig.maxSteps);
      try {
        const outcome = await this.runToolLoop({
          llm, actor: principal, messages, specs, specByName, registry, policy,
          autoApproveDanger: agentConfig.autoApproveDanger, toolCtx, maxSteps, budget,
          abortSignal: meta.abortSignal, trace, toolSources, runId, emit,
          onSuspend: (pending, nextMessages, nextUsage, nextReasoning) => this.saveCheckpoint(
            actor, runId, conv.id, pending, nextMessages, nextUsage, { ...checkpointContext, trace, reasoning: nextReasoning },
          ),
        });
        reasoning = mergeReasoning(reasoning, outcome.reasoning);
        if (outcome.status === 'SUSPENDED' && outcome.pendingConfirm) {
          if (outcome.modelCalled) {
            await recordTokenUsage(
              this.db, actor.tenantId, actor.userId, outcome.usage.inputTokens, outcome.usage.outputTokens,
              modelDimension(model),
            );
          }
          await chain;
          return { status: 'SUSPENDED', runId, pendingConfirm: outcome.pendingConfirm, answer: outcome.answer };
        }
        answer = outcome.answer;
        usage = outcome.usage;
        modelCalled = outcome.modelCalled;
        if (outcome.stopped) {
          mode = 'STOPPED';
          if (!answer) answer = t('ai.chat.cancelled');
        }
      } catch (error) {
        if (meta.abortSignal?.aborted) {
          mode = 'STOPPED';
          answer = t('ai.chat.cancelled');
        } else if (error instanceof PartialStreamError) {
          reasoning = error.reasoning || reasoning;
          const failure = describeModelFailure(error.cause, MODEL_TIMEOUTS.chatMs);
          ragStats.modelError = failure.message;
          await emit('warning', { code: failure.code, message: failure.message, retryable: failure.retryable });
          modelCalled = error.called;
          const partial = scrub(error.partial).trim();
          if (partial) {
            mode = 'RAG_PARTIAL';
            answer = partial;
          } else {
            mode = 'FALLBACK';
            answer = localWithAttachments(t('ai.chat.fallbackPrefix'), true);
            await emit('delta', { text: answer });
          }
        } else {
          throw error;
        }
      }
      answer = scrub(answer).trim();
      if (mode === 'STOPPED' && !answer) answer = t('ai.chat.cancelled');
    }

    if (mode !== 'REVIEW' && answer) {
      const verified = verifyCitations(answer, hits, attachmentSnapshots.length);
      ragStats.citedSources = verified.citedSources;
      ragStats.invalidCitations = verified.invalidCitations;
      ragStats.grounded = verified.grounded;
      ragStats.uncited = verified.uncited;
    }

    if (usage.inputTokens === 0 && usage.outputTokens === 0 && model && modelCalled) {
      const inputTokens = messages.length
        ? messagesTokens(messages, summary, question)
        : estimateTokens(evidence) + estimateTokens(question);
      usage = { inputTokens, outputTokens: estimateTokens(answer) };
    }
    await emit('usage', { ...usage, durationMs: Date.now() - started });

    let title = turns.length === 0 ? question.slice(0, 30) : conv.title;
    let titleUsage: AgentUsage | null = null;
    if (turns.length === 0 && model && modelCalled && answer && mode !== 'STOPPED') {
      const generated = await generateTitleFor(model, question, answer);
      if (generated) {
        title = generated.title;
        titleUsage = generated.usage;
      }
    }
    const turn = await this.persistTurn(actor, conv.id, question, answer, mode, hits, ragStats, usage, Date.now() - started, meta, {
      title: turns.length === 0 ? title : undefined,
      model: model?.model ?? conv.model, ragMode, outputStyle, kbIds,
      providerId: model?.providerId ?? ((conv.settings as { providerId?: string } | null)?.providerId ?? null),
      attachments: attachmentSnapshots, trace, toolSources, reasoning,
    });
    if (modelCalled) {
      await recordTokenUsage(
        this.db, actor.tenantId, actor.userId, usage.inputTokens, usage.outputTokens,
        model ? modelDimension(model) : undefined,
      );
    }
    if (model && titleUsage && (titleUsage.inputTokens || titleUsage.outputTokens)) {
      await recordTokenUsage(
        this.db, actor.tenantId, actor.userId, titleUsage.inputTokens, titleUsage.outputTokens,
        modelDimension(model),
      );
    }
    await emit('end', { turn, conversationId: conv.id, title });
    await chain;
    return turn;
  }

  private enrichConfirmTrace(
    trace: AgentTraceEntry[], spec: ToolSpec, args: Record<string, unknown>, durationMs: number, key: string,
  ) {
    const recorded = [...trace].reverse().find(item => item.tool === spec.name && item.status === 'confirm_required');
    if (recorded) {
      recorded.args = args;
      recorded.confirmKey = key;
      recorded.durationMs = durationMs;
    } else {
      trace.push({
        tool: spec.name, source: spec.source, args, status: 'confirm_required',
        durationMs, permissions: spec.requiredPermissions, confirmKey: key,
      });
    }
  }

  private async runToolLoop(input: ToolLoopInput): Promise<ToolLoopOutcome> {
    const {
      llm, actor, messages, specs, specByName, registry, policy, autoApproveDanger, toolCtx,
      maxSteps, budget, abortSignal, trace, toolSources, runId, emit, onSuspend,
    } = input;
    const tools = registry && specs.length ? registry.asLangChainTools(actor, toolCtx, policy, autoApproveDanger) : [];
    const bound = tools.length ? llm.bindTools(tools) : llm;
    const guard = createGuardState();
    let usage: AgentUsage = input.initialUsage ? { ...input.initialUsage } : { inputTokens: 0, outputTokens: 0 };
    let modelCalled = false;
    let reasoning = '';
    const { maxRounds, limited } = stepGuard(maxSteps);
    const recordSource = (spec: ToolSpec, args: Record<string, unknown>, content: string): ToolSourceRef => {
      const id = `T${toolSources.length + 1}`;
      const summary = summarizeToolResult(content);
      let safeArgs: Record<string, unknown> = {};
      try { safeArgs = JSON.parse(JSON.stringify(args)) as Record<string, unknown>; } catch { safeArgs = {}; }
      const source: ToolSourceRef = {
        id, tool: spec.name, title: spec.title || spec.name,
        endpoint: spec.endpoint ?? spec.href ?? null,
        args: safeArgs, recordCount: summary.recordCount, excerpt: summary.excerpt,
      };
      toolSources.push(source);
      return source;
    };
    const withSourcePrefix = (source: ToolSourceRef, content: string) =>
      `[来源 ${source.id}：${source.title}${source.endpoint ? ` · ${source.endpoint}` : ''}]\n${content}`;

    for (let step = 0; step < maxRounds; step++) {
      const finalRound = limited && step === maxSteps;
      const invoker = finalRound ? llm : bound;
      let roundText = '';
      let roundReasoning = '';
      const splitter = new ThinkTagSplitter();
      const pushReasoning = async (fragment: string) => {
        if (!fragment) return;
        roundReasoning += fragment;
        const safe = scrub(fragment);
        if (safe) await emit('thinking', { text: safe });
      };
      const pushAnswer = async (fragment: string) => {
        if (!fragment) return;
        roundText += fragment;
        const safe = scrub(fragment);
        if (safe) await emit('delta', { text: safe });
      };
      let roundUsage: AgentUsage = { inputTokens: 0, outputTokens: 0 };
      let chunkAcc: AIMessageChunk | null = null;
      let stopped = false;
      let startedThisRound = false;
      try {
        const stream = await invoker.stream(messages, { signal: budget });
        startedThisRound = true;
        modelCalled = true;
        for await (const chunk of stream) {
          if (abortSignal?.aborted) {
            stopped = true;
            break;
          }
          const reasoningDelta = extractReasoningChunk(chunk);
          if (reasoningDelta) await pushReasoning(reasoningDelta);
          const text = contentText(chunk.content);
          if (text) {
            const parts = splitter.push(text);
            if (parts.thinking) await pushReasoning(parts.thinking);
            if (parts.answer) await pushAnswer(parts.answer);
          }
          const aiChunk = chunk as AIMessageChunk;
          chunkAcc = chunkAcc ? chunkAcc.concat(aiChunk) : aiChunk;
          const metaUsage = chunk as unknown as {
            usage_metadata?: Record<string, unknown>;
            response_metadata?: { tokenUsage?: Record<string, unknown> };
          };
          const u = usageOf(metaUsage.usage_metadata ?? metaUsage.response_metadata?.tokenUsage);
          if (u.inputTokens || u.outputTokens) {
            roundUsage = {
              inputTokens: Math.max(roundUsage.inputTokens, u.inputTokens),
              outputTokens: Math.max(roundUsage.outputTokens, u.outputTokens),
            };
          }
        }
      } catch (error) {
        if (abortSignal?.aborted) {
          stopped = true;
        } else {
          throw new PartialStreamError(error, roundText, modelCalled || startedThisRound, mergeReasoning(reasoning, roundReasoning));
        }
      }
      const tail = splitter.flush();
      if (tail.thinking) await pushReasoning(tail.thinking);
      if (tail.answer) await pushAnswer(tail.answer);
      reasoning = mergeReasoning(reasoning, roundReasoning);
      usage = {
        inputTokens: usage.inputTokens + roundUsage.inputTokens,
        outputTokens: usage.outputTokens + roundUsage.outputTokens,
      };
      await emit('usage', { ...usage });
      if (stopped) {
        return {
          status: 'COMPLETED', answer: roundText, messages, usage, modelCalled,
          stopped: true, pendingConfirm: null, reasoning, toolSources,
        };
      }
      if (chunkAcc?.invalid_tool_calls?.length) throw new Error('模型返回了无效的工具调用');
      const rawCalls = finalRound
        ? []
        : ((chunkAcc?.tool_calls ?? []) as Array<{ name: string; args: Record<string, unknown>; id?: string }>);
      if (!rawCalls.length) {
        const content = scrub(roundText.trim()).slice(0, 16000);
        return {
          status: 'COMPLETED', answer: content, messages, usage, modelCalled,
          stopped: false, pendingConfirm: null, reasoning, toolSources,
        };
      }
      if (rawCalls.length > 16) throw new Error('单轮工具调用数量过多');
      const calls = rawCalls.map(call => ({
        name: call.name,
        args: (call.args ?? {}) as Record<string, unknown>,
        id: call.id || randomUUID(),
      }));
      messages.push(new AIMessage({
        content: roundText,
        tool_calls: calls.map(call => ({ name: call.name, args: call.args, id: call.id, type: 'tool_call' as const })),
      }));
      await emit('reset', { reason: 'tool_call' });
      for (let index = 0; index < calls.length; index++) {
        const call = calls[index];
        const spec = specByName.get(call.name);
        if (!spec || !registry) {
          if (detectRepeatedFailure(guard, call.name)) throw new ToolDeniedError(`非授权工具：${call.name}`);
          messages.push(new ToolMessage({
            tool_call_id: call.id,
            content: `工具 ${call.name} 不存在或无可用权限，请改用已提供的工具，或直接回答。`,
          }));
          await emit('tool_result', { tool: call.name, source: 'explicit', durationMs: 0, error: true });
          continue;
        }
        const signature = `${call.name}:${JSON.stringify(call.args, Object.keys(call.args).sort())}`;
        if (detectLoop(guard, signature)) throw new Error(`检测到重复调用工具 ${call.name}，已终止`);
        const startedTool = Date.now();
        await emit('tool_call', { tool: call.name, source: spec.source, args: call.args });
        let outcome: Awaited<ReturnType<ToolRegistry['call']>>;
        try {
          outcome = await registry.call(spec, call.args, toolCtx, policy, autoApproveDanger);
        } catch (error) {
          const detail = scrub(error instanceof Error ? error.message : String(error));
          if (detectRepeatedFailure(guard, call.name)) throw new Error(`工具 ${call.name} 连续失败，已终止重试：${detail}`);
          messages.push(new ToolMessage({
            tool_call_id: call.id,
            content: `工具执行出错：${detail}。请根据错误信息修正参数或改用其他工具。`,
          }));
          await emit('tool_result', { tool: call.name, source: spec.source, durationMs: Date.now() - startedTool, error: true });
          continue;
        }
        if (outcome.confirmRequired) {
          const pendingConfirm: AgentPendingConfirm = {
            runId, tool: call.name, confirmKey: outcome.confirmRequired.key,
            args: call.args, description: outcome.confirmRequired.description,
          };
          this.enrichConfirmTrace(trace, spec, call.args, Date.now() - startedTool, pendingConfirm.confirmKey);
          for (let rest = index + 1; rest < calls.length; rest++) {
            messages.push(new ToolMessage({
              tool_call_id: calls[rest].id,
              content: '因同批次存在待人工确认的工具调用，本调用未执行；请在确认结果返回后按需重新调用。',
            }));
          }
          await onSuspend(pendingConfirm, messages, usage, reasoning);
          await emit('confirm', { ...pendingConfirm });
          await emit('suspended', { runId, pendingConfirm, answer: outcome.content });
          return {
            status: 'SUSPENDED', answer: outcome.content, messages, usage, modelCalled,
            stopped: false, pendingConfirm, reasoning, toolSources,
          };
        }
        resetFailures(guard, call.name);
        const source = recordSource(spec, call.args, outcome.content);
        messages.push(new ToolMessage({ tool_call_id: call.id, content: withSourcePrefix(source, outcome.content) }));
        await emit('tool_result', {
          tool: call.name, source: spec.source, durationMs: Date.now() - startedTool, toolSource: source,
        });
      }
      const compacted = compactMessages(messages);
      messages.splice(0, messages.length, ...compacted);
    }
    throw new Error('超出 Agent 步数上限');
  }

  private async saveCheckpoint(
    actor: RagActor, runId: string, conversationId: string | null,
    pending: AgentPendingConfirm, messages: BaseMessage[], usage: AgentUsage, context: ChatCheckpointContext,
  ) {
    const values = {
      status: 'SUSPENDED',
      messages: messages as unknown[],
      pendingConfirm: pending,
      context: context as unknown as Record<string, unknown>,
      usage,
      expiresAt: new Date(Date.now() + 900000),
    };
    await this.scoped(actor, async tx => {
      await tx.insert(aiRunCheckpoint).values({
        id: runId, tenantId: actor.tenantId, userId: actor.userId, conversationId, ...values,
      }).onConflictDoUpdate({ target: aiRunCheckpoint.id, set: values });
    });
  }

  async resumeRun(
    actor: RagActor, runId: string, input: AiRunResume, meta: ChatMeta = {},
  ): Promise<{ status: 'COMPLETED'; runId: string; turn: ChatTurn } | { status: 'SUSPENDED'; runId: string; pendingConfirm: AgentPendingConfirm; answer: string }> {
    if (input.decision === 'approve' && !actor.permissions.includes(P.AI_PROPOSAL_CONFIRM)) {
      throw new ForbiddenException(t('ai.chat.confirmDenied'));
    }
    const checkpoint = await this.scoped(actor, async tx => {
      const [row] = await tx.select().from(aiRunCheckpoint)
        .where(and(eq(aiRunCheckpoint.tenantId, actor.tenantId), eq(aiRunCheckpoint.userId, actor.userId), eq(aiRunCheckpoint.id, runId)))
        .limit(1);
      if (!row || row.expiresAt.getTime() <= Date.now()) throw missing();
      if (row.status !== 'SUSPENDED') throw new ConflictException(t('ai.answer.proposalExpired'));
      if (!row.pendingConfirm || row.pendingConfirm.confirmKey !== input.confirmKey) throw new ConflictException(t('ai.answer.proposalExpired'));
      const [claimed] = await tx.update(aiRunCheckpoint)
        .set({ status: input.decision === 'approve' ? 'APPROVED' : 'REJECTED' })
        .where(and(eq(aiRunCheckpoint.id, runId), eq(aiRunCheckpoint.status, 'SUSPENDED')))
        .returning();
      if (!claimed) throw new ConflictException(t('ai.answer.proposalExpired'));
      return row;
    });
    const registry = this.toolCatalog?.toolRegistry;
    if (!registry) throw new ConflictException(t('ai.answer.proposalExpired'));
    const pending = checkpoint.pendingConfirm!;
    const context = (checkpoint.context ?? {}) as Partial<ChatCheckpointContext>;
    const conversationId = checkpoint.conversationId ?? context.conversationId ?? null;
    const conv = conversationId
      ? await this.scoped(actor, async tx => {
          const [row] = await tx.select().from(aiConversation)
            .where(and(eq(aiConversation.tenantId, actor.tenantId), eq(aiConversation.userId, actor.userId), eq(aiConversation.id, conversationId))).limit(1);
          return row ?? null;
        })
      : null;
    const requested = { providerId: context.providerId ?? null, model: context.model ?? null };
    const model = conv
      ? await this.resolveModel(actor, conv, requested)
      : await this.models.resolve(actor as ModelActor, requested);
    if (!model) throw new ServiceUnavailableException(t('ai.answer.modelDisabled'));
    const agentConfig = await this.scoped(actor, tx => this.tenantAgentConfig(tx, actor.tenantId, actor.userId));
    const trace: AgentTraceEntry[] = [...(context.trace ?? [])];
    const toolSources: ToolSourceRef[] = [...(context.toolSources ?? [])];
    const principal: Principal = {
      tenantId: actor.tenantId, userId: actor.userId, permissions: actor.permissions,
      legalEntityId: (actor as { legalEntityId?: string | null }).legalEntityId ?? null,
    };
    const toolCtx = tenantContext(this.db, this.audit, principal, {
      requestId: meta.requestId, clientIp: meta.clientIp, trace,
      confirmedKeys: new Set(input.decision === 'approve' ? [input.confirmKey] : []),
      cookie: meta.cookie ?? '', locale: meta.locale, bearerToken: meta.bearerToken,
      conversationId, runId,
    });
    toolCtx.transport = this.toolCatalog!.transportClient;
    const policy = agentConfig.policy;
    const specs = registry.list(principal, policy);
    const specByName = new Map<string, ToolSpec>(specs.map(spec => [spec.name, spec]));
    const messages = await reviveMessages(checkpoint.messages as unknown[]);
    const spec = specByName.get(pending.tool);
    let callId: string | undefined;
    for (let index = messages.length - 1; index >= 0; index--) {
      const message = messages[index];
      if (message instanceof AIMessage) {
        const hit = (message.tool_calls ?? []).find(call => call.name === pending.tool && call.id);
        if (hit?.id) { callId = hit.id; break; }
      }
    }
    const toolCallId = callId ?? randomUUID();
    if (input.decision === 'approve') {
      if (!spec) {
        messages.push(new ToolMessage({
          tool_call_id: toolCallId,
          content: '该工具已不可用或当前账号权限已变更，操作未执行，请向用户说明。',
        }));
        trace.push({
          tool: pending.tool, source: 'explicit', args: pending.args, status: 'denied',
          durationMs: 0, summary: '工具不可用或权限不足',
        });
      } else {
        const startedTool = Date.now();
        try {
          const outcome = await registry.call(spec, pending.args, toolCtx, policy, agentConfig.autoApproveDanger);
          if (outcome.confirmRequired) {
            const nextPending: AgentPendingConfirm = {
              runId, tool: pending.tool, confirmKey: outcome.confirmRequired.key,
              args: pending.args, description: outcome.confirmRequired.description,
            };
            this.enrichConfirmTrace(trace, spec, pending.args, Date.now() - startedTool, nextPending.confirmKey);
            await this.saveCheckpoint(actor, runId, conversationId, nextPending, messages,
              checkpoint.usage ?? { inputTokens: 0, outputTokens: 0 },
              { ...(context as ChatCheckpointContext), trace, toolSources, conversationId: conversationId ?? '' });
            return { status: 'SUSPENDED', runId, pendingConfirm: nextPending, answer: outcome.content };
          }
          const summary = summarizeToolResult(outcome.content);
          let safeArgs: Record<string, unknown> = {};
          try { safeArgs = JSON.parse(JSON.stringify(pending.args)) as Record<string, unknown>; } catch { safeArgs = {}; }
          const source: ToolSourceRef = {
            id: `T${toolSources.length + 1}`, tool: spec.name, title: spec.title || spec.name,
            endpoint: spec.endpoint ?? spec.href ?? null, args: safeArgs,
            recordCount: summary.recordCount, excerpt: summary.excerpt,
          };
          toolSources.push(source);
          messages.push(new ToolMessage({
            tool_call_id: toolCallId,
            content: `[来源 ${source.id}：${source.title}${source.endpoint ? ` · ${source.endpoint}` : ''}]\n${outcome.content}`,
          }));
        } catch (error) {
          const detail = scrub(error instanceof Error ? error.message : String(error));
          messages.push(new ToolMessage({
            tool_call_id: toolCallId,
            content: `工具执行出错：${detail}。请向用户说明失败原因，不要声称操作已成功。`,
          }));
        }
      }
    } else {
      messages.push(new ToolMessage({
        tool_call_id: toolCallId,
        content: '人工拒绝执行该工具，请基于现有只读数据给出说明，不要声称该操作已执行。',
      }));
      trace.push({
        tool: pending.tool, source: spec?.source ?? 'explicit', args: pending.args, status: 'denied',
        durationMs: 0, permissions: spec?.requiredPermissions, summary: '人工拒绝',
      });
    }

    const citations = context.citations ?? [];
    const ragStats: RagStats = { ...(context.ragStats ?? { mode: 'auto', hits: 0, insufficient: false, compacted: false }) };
    const attachmentSnapshots = context.attachments ?? [];
    const outputStyle = context.outputStyle ?? 'concise';
    const ragMode = context.ragMode ?? 'auto';
    const kbIds = context.kbIds ?? [];
    const question = context.question ?? '';
    const started = context.startedAt ?? Date.now();
    const initialUsage: AgentUsage = checkpoint.usage ?? { inputTokens: 0, outputTokens: 0 };
    const llm = new ChatOpenAI({
      apiKey: model.apiKey, model: model.model, temperature: model.temperature,
      maxTokens: outputLimits(outputStyle, model.maxTokens), maxRetries: 0, timeout: MODEL_TIMEOUTS.chatMs,
      configuration: { baseURL: model.endpoint },
    });
    const budget = meta.abortSignal
      ? AbortSignal.any([meta.abortSignal, AbortSignal.timeout(MODEL_TIMEOUTS.chatBudgetMs)])
      : AbortSignal.timeout(MODEL_TIMEOUTS.chatBudgetMs);
    const { steps: maxSteps } = stepGuard(agentConfig.maxSteps);
    let reasoning = context.reasoning ?? '';
    const checkpointContext: ChatCheckpointContext = {
      question, citations, ragStats, attachments: attachmentSnapshots,
      outputStyle, ragMode, kbIds, model: model.model, providerId: model.providerId,
      trace, toolSources, reasoning, startedAt: started, conversationId: conversationId ?? '',
    };
    let usage: AgentUsage = { ...initialUsage };
    let modelCalled = false;
    let mode = 'RAG';
    let answer = '';
    try {
      const result = await this.runToolLoop({
        llm, actor: principal, messages, specs, specByName, registry, policy,
        autoApproveDanger: agentConfig.autoApproveDanger, toolCtx, maxSteps, budget,
        abortSignal: meta.abortSignal, trace, toolSources, runId, emit: async () => {}, initialUsage,
        onSuspend: (nextPending, nextMessages, nextUsage, nextReasoning) => this.saveCheckpoint(
          actor, runId, conversationId, nextPending, nextMessages, nextUsage,
          { ...checkpointContext, trace, reasoning: mergeReasoning(reasoning, nextReasoning) },
        ),
      });
      reasoning = mergeReasoning(reasoning, result.reasoning);
      if (result.status === 'SUSPENDED' && result.pendingConfirm) {
        const delta = subtractUsage(result.usage, initialUsage);
        if (result.modelCalled && (delta.inputTokens || delta.outputTokens)) {
          await recordTokenUsage(
            this.db, actor.tenantId, actor.userId, delta.inputTokens, delta.outputTokens, modelDimension(model),
          );
        }
        return { status: 'SUSPENDED', runId, pendingConfirm: result.pendingConfirm, answer: result.answer };
      }
      answer = result.answer;
      usage = result.usage;
      modelCalled = result.modelCalled;
      if (result.stopped) {
        mode = 'STOPPED';
        if (!answer) answer = t('ai.chat.cancelled');
      }
    } catch (error) {
      if (!(error instanceof PartialStreamError)) throw error;
      reasoning = error.reasoning || reasoning;
      const failure = describeModelFailure(error.cause, MODEL_TIMEOUTS.chatMs);
      ragStats.modelError = failure.message;
      const partial = scrub(error.partial).trim();
      if (partial) {
        mode = 'RAG_PARTIAL';
        answer = partial;
      } else {
        mode = 'FALLBACK';
        answer = citations.length
          ? `${t('ai.chat.fallbackPrefix')}\n\n${citations.slice(0, 4).map((h, i) => `[${i + 1}] 《${h.title}》${h.heading ? ` / ${h.heading}` : ''}\n${h.excerpt.slice(0, 260)}`).join('\n\n')}`
          : t('ai.chat.modelDown');
      }
      modelCalled = error.called;
      if (modelCalled) {
        usage = {
          inputTokens: initialUsage.inputTokens + estimateTokens(question),
          outputTokens: initialUsage.outputTokens + estimateTokens(answer),
        };
      }
    }
    if (mode !== 'REVIEW' && answer) {
      const verified = verifyCitations(answer, citations, attachmentSnapshots.length);
      ragStats.citedSources = verified.citedSources;
      ragStats.invalidCitations = verified.invalidCitations;
      ragStats.grounded = verified.grounded;
      ragStats.uncited = verified.uncited;
    }
    if (usage.inputTokens === 0 && usage.outputTokens === 0 && modelCalled) {
      usage = { inputTokens: estimateTokens(question), outputTokens: estimateTokens(answer) };
    }
    const delta = subtractUsage(usage, initialUsage);
    if (modelCalled && (delta.inputTokens || delta.outputTokens)) {
      await recordTokenUsage(
        this.db, actor.tenantId, actor.userId, delta.inputTokens, delta.outputTokens, modelDimension(model),
      );
    }
    const turn = await this.persistTurn(actor, conversationId ?? undefined, question, answer, mode, citations, ragStats, usage, Date.now() - started, meta, {
      model: model.model, ragMode, outputStyle, kbIds, providerId: model.providerId,
      attachments: attachmentSnapshots, trace, toolSources, reasoning,
    });
    return { status: 'COMPLETED', runId, turn };
  }

  private async effectiveActor(actor: RagActor): Promise<RagActor> {
    return this.scoped(actor, async tx => {
      const live = await resolvePermissions(tx, actor.tenantId, actor.userId);
      return {
        ...actor,
        roles: live?.roles ?? actor.roles ?? [],
        orgUnitId: live?.orgUnitId ?? actor.orgUnitId ?? null,
      };
    });
  }

  private async ensureConversation(actor: RagActor, request: ChatRequest) {
    if (request.conversationId) {
      const [conv] = await this.scoped(actor, tx => tx.select().from(aiConversation)
        .where(and(eq(aiConversation.tenantId, actor.tenantId), eq(aiConversation.userId, actor.userId), eq(aiConversation.id, request.conversationId!))).limit(1));
      if (!conv) throw missing();
      return conv;
    }
    const pref = await this.preferences(actor as ModelActor);
    return this.scoped(actor, async tx => {
      const [row] = await tx.insert(aiConversation).values({
        tenantId: actor.tenantId, userId: actor.userId,
        title: request.question.trim().slice(0, 30) || t('ai.answer.consultTitle'),
        ragMode: request.ragMode ?? pref.ragMode ?? 'auto',
        outputStyle: request.outputStyle ?? pref.outputStyle ?? 'concise',
        kbIds: request.kbIds ?? pref.kbIds ?? [],
        model: request.model ?? pref.model ?? null,
        settings: request.providerId ?? pref.providerId ? { providerId: request.providerId ?? pref.providerId } : {},
      }).returning();
      return row;
    });
  }

  private async truncateFrom(actor: RagActor, conversationId: string, turnId: string, keepAttachmentIds: string[] = []) {
    const outcome = await this.scoped(actor, async tx => {
      const [target] = await tx.select().from(aiQueryLog)
        .where(and(eq(aiQueryLog.tenantId, actor.tenantId), eq(aiQueryLog.userId, actor.userId), eq(aiQueryLog.conversationId, conversationId), eq(aiQueryLog.id, turnId))).limit(1);
      if (!target) throw missing();
      const [conv] = await tx.select({
        contextSummary: aiConversation.contextSummary, compactedCount: aiConversation.compactedCount,
      }).from(aiConversation).where(and(
        eq(aiConversation.tenantId, actor.tenantId), eq(aiConversation.userId, actor.userId), eq(aiConversation.id, conversationId),
      )).limit(1);
      const deleted = await tx.delete(aiQueryLog).where(and(
        eq(aiQueryLog.tenantId, actor.tenantId), eq(aiQueryLog.userId, actor.userId),
        eq(aiQueryLog.conversationId, conversationId),
        sql`(${aiQueryLog.createdAt}, ${aiQueryLog.id}) >= (${target.createdAt}, ${target.id})`,
      )).returning({ attachments: aiQueryLog.attachments });
      const keep = new Set(keepAttachmentIds);
      const attachmentIds = deleted
        .flatMap(row => (row.attachments ?? []).map(item => item.id))
        .filter(id => !keep.has(id));
      const removedKeys = await this.attachments.purgeInTx(tx, actor.tenantId, actor.userId, attachmentIds);
      const [leftRow] = await tx.select({ count: sql<number>`count(*)::int` }).from(aiQueryLog)
        .where(and(
          eq(aiQueryLog.tenantId, actor.tenantId), eq(aiQueryLog.userId, actor.userId),
          eq(aiQueryLog.conversationId, conversationId),
        ));
      let contextSummary = conv?.contextSummary ?? null;
      let compactedCount = conv?.compactedCount ?? 0;
      if (Number(leftRow?.count ?? 0) < compactedCount) {
        contextSummary = null;
        compactedCount = 0;
        await tx.update(aiConversation).set({ contextSummary: null, compactedCount: 0 })
          .where(eq(aiConversation.id, conversationId));
      }
      return { removedKeys, contextSummary, compactedCount };
    });
    removeStoredFiles(outcome.removedKeys);
    return { contextSummary: outcome.contextSummary, compactedCount: outcome.compactedCount };
  }

  private async persistTurn(
    actor: RagActor, conversationId: string | undefined, question: string, answer: string, mode: string,
    citations: RagCitation[], ragStats: RagStats, usage: AgentUsage, durationMs: number, meta: ChatMeta,
    extra?: {
      title?: string; model?: string | null; ragMode?: string; outputStyle?: string; kbIds?: string[]; providerId?: string | null;
      attachments?: ChatAttachmentSnapshot[]; trace?: AgentTraceEntry[]; reasoning?: string;
      toolSources?: ToolSourceRef[];
    },
  ) {
    return this.scoped(actor, async tx => {
      let cid = conversationId;
      if (!cid) {
        const [created] = await tx.insert(aiConversation).values({
          tenantId: actor.tenantId, userId: actor.userId, title: extra?.title || question.slice(0, 30),
          ragMode: extra?.ragMode ?? 'auto', outputStyle: extra?.outputStyle ?? 'concise',
          kbIds: extra?.kbIds ?? [], model: extra?.model ?? null,
        }).returning();
        cid = created.id;
      } else {
        const settings = extra?.providerId ? { providerId: extra.providerId } : undefined;
        const [updated] = await tx.update(aiConversation).set({
          updatedAt: new Date(),
          ...(extra?.title ? { title: extra.title } : {}),
          ...(extra?.model !== undefined ? { model: extra.model } : {}),
          ...(extra?.ragMode ? { ragMode: extra.ragMode } : {}),
          ...(extra?.outputStyle ? { outputStyle: extra.outputStyle } : {}),
          ...(extra?.kbIds ? { kbIds: extra.kbIds } : {}),
          ...(settings ? { settings } : {}),
        }).where(and(eq(aiConversation.tenantId, actor.tenantId), eq(aiConversation.userId, actor.userId), eq(aiConversation.id, cid))).returning();
        if (!updated) throw missing();
      }
      const [turn] = await tx.insert(aiQueryLog).values({
        tenantId: actor.tenantId, userId: actor.userId, conversationId: cid, question, answer,
        reasoning: extra?.reasoning?.trim() ? scrub(extra.reasoning.trim()).slice(0, 32000) : null,
        mode, metrics: [], permissions: [], trace: extra?.trace ?? [], citations, ragStats, usage, durationMs,
        attachments: extra?.attachments ?? [], toolSources: extra?.toolSources ?? [],
      }).returning();
      await this.audit.record(tx, {
        tenantId: actor.tenantId, userId: actor.userId, ...meta, action: 'ai.chat.ask',
        resourceType: 'ai_query_log', resourceId: turn.id,
        payload: { mode, citations: citations.length, ragMode: ragStats.mode, insufficient: ragStats.insufficient, durationMs, usage },
      });
      return this.publicTurn(turn);
    });
  }

  private async persistEvent(actor: RagActor, runId: string, seq: number, event: string, data: Record<string, unknown>) {
    await this.scoped(actor, tx => tx.insert(aiRunEvent).values({
      tenantId: actor.tenantId, userId: actor.userId, runId, seq, event, data,
    }).onConflictDoNothing());
  }

  private pruneRuns() {
    const cutoff = Date.now() - 10 * 60 * 1000;
    for (const [runId, run] of this.runs) {
      if (run.finishedAt !== null && run.finishedAt < cutoff) this.runs.delete(runId);
    }
  }

  private publishRun(run: ActiveRun, event: ChatEvent): ChatEvent {
    const data = { ...event.data };
    if (typeof data.seq !== 'number') {
      run.seq += 1;
      data.seq = run.seq;
    } else {
      run.seq = Math.max(run.seq, Number(data.seq));
    }
    if (data.runId === undefined) data.runId = run.runId;
    if (event.event === 'context' && typeof data.conversationId === 'string') run.conversationId = data.conversationId;
    if (event.event === 'end') {
      const turn = data.turn as { conversationId?: unknown } | undefined;
      if (turn && typeof turn.conversationId === 'string') run.conversationId = turn.conversationId;
    }
    const record: ChatEvent = { event: event.event, data };
    run.buffer.push(record);
    if (run.buffer.length > 4000) run.buffer.splice(0, run.buffer.length - 4000);
    for (const listener of [...run.listeners]) {
      try {
        listener.send(record);
      } catch {
        // 单个订阅连接异常不影响后台生成与其他订阅
      }
    }
    return record;
  }

  private async executeRun(actor: RagActor, request: ChatRequest, meta: ChatMeta, run: ActiveRun) {
    try {
      const result = await this.ask(
        actor, request, { ...meta, abortSignal: run.controller.signal },
        event => { this.publishRun(run, event); }, run.runId,
      );
      if ('status' in result && result.status === 'SUSPENDED') run.status = 'SUSPENDED';
      else if (run.status === 'RUNNING') run.status = 'COMPLETED';
    } catch (error) {
      if (run.status === 'RUNNING') run.status = 'ERROR';
      if (!run.controller.signal.aborted) {
        const record = this.publishRun(run, {
          event: 'error', data: { ...describeModelFailure(error), runId: run.runId },
        });
        try {
          await this.persistEvent(actor, run.runId, Number(record.data.seq), 'error', record.data);
        } catch {
          // 错误事件补写失败时仍已广播给当前订阅者
        }
      }
    } finally {
      run.finishedAt = Date.now();
      for (const listener of [...run.listeners]) {
        try {
          listener.done();
        } catch {
          // 忽略已关闭监听器
        }
      }
      run.listeners.clear();
    }
  }

  /** 启动后台会话运行：与客户端连接解耦，多个会话可并行生成并各自重放/重连。 */
  async startRun(actor: RagActor, request: ChatRequest, meta: ChatMeta = {}): Promise<{ runId: string }> {
    this.pruneRuns();
    const question = request.question.trim();
    if (!question) throw new BadRequestException(t('ai.chat.emptyQuestion'));
    const conversationId = request.conversationId ?? null;
    if (conversationId) {
      for (const existing of this.runs.values()) {
        if (existing.tenantId !== actor.tenantId || existing.userId !== actor.userId) continue;
        if (existing.status === 'RUNNING' && existing.conversationId === conversationId) {
          throw new ConflictException(t('ai.chat.runInProgress'));
        }
      }
    }
    const runId = randomUUID();
    const run: ActiveRun = {
      runId, tenantId: actor.tenantId, userId: actor.userId, conversationId,
      question: question.slice(0, 200), startedAt: Date.now(), finishedAt: null,
      status: 'RUNNING', controller: new AbortController(), seq: 0, buffer: [], listeners: new Set(),
    };
    this.runs.set(runId, run);
    void this.executeRun(actor, request, meta, run);
    return { runId };
  }

  /**
   * 订阅运行事件：优先从内存缓冲回放并持续推送；运行已不在内存时从持久化事件回放。
   * clientSignal 仅表示订阅连接断开，不取消后台运行（停止需显式调用 stopRun）。
   */
  async attachRun(
    actor: RagActor, runId: string, afterSeq: number,
    send: (event: string, data: Record<string, unknown>) => void,
    clientSignal?: AbortSignal,
  ): Promise<void> {
    const run = this.runs.get(runId);
    if (run && (run.tenantId !== actor.tenantId || run.userId !== actor.userId)) throw missing();
    if (run) {
      let lastSent = afterSeq;
      const deliver = (record: ChatEvent) => {
        const seq = Number(record.data.seq ?? 0);
        if (seq <= lastSent) return;
        lastSent = seq;
        send(record.event, record.data);
      };
      for (const item of [...run.buffer]) deliver(item);
      if (run.finishedAt !== null || clientSignal?.aborted) return;
      await new Promise<void>((resolve) => {
        let settled = false;
        const finish = () => {
          if (settled) return;
          settled = true;
          run.listeners.delete(listener);
          clientSignal?.removeEventListener('abort', onAbort);
          resolve();
        };
        const listener: ActiveRunListener = { send: (record) => deliver(record), done: finish };
        const onAbort = () => finish();
        run.listeners.add(listener);
        clientSignal?.addEventListener('abort', onAbort, { once: true });
        if (run.finishedAt !== null) finish();
      });
      return;
    }
    const replay = await this.runEvents(actor, runId, afterSeq);
    for (const item of replay.items) send(item.event, item.data);
    const terminal = replay.items.some(item => item.event === 'end' || item.event === 'suspended' || item.event === 'error');
    if (!terminal) send('end', { status: 'REPLAYED', runId });
  }

  async activeRuns(actor: RagActor) {
    return this.scoped(actor, async () => {
      const items = [...this.runs.values()]
        .filter(run => run.tenantId === actor.tenantId && run.userId === actor.userId && run.status === 'RUNNING')
        .sort((a, b) => a.startedAt - b.startedAt)
        .map(run => ({
          runId: run.runId, conversationId: run.conversationId,
          startedAt: new Date(run.startedAt).toISOString(), question: run.question,
        }));
      return { items };
    });
  }

  async stopRun(actor: RagActor, runId: string) {
    return this.scoped(actor, async () => {
      const run = this.runs.get(runId);
      if (!run || run.tenantId !== actor.tenantId || run.userId !== actor.userId) throw missing();
      if (run.status === 'RUNNING') run.controller.abort();
      return { ok: true, runId };
    });
  }

  async runEvents(actor: RagActor, runId: string, afterSeq = 0) {
    return this.scoped(actor, async tx => {
      const items = await tx.select().from(aiRunEvent).where(and(
        eq(aiRunEvent.tenantId, actor.tenantId), eq(aiRunEvent.userId, actor.userId),
        eq(aiRunEvent.runId, runId), sql`${aiRunEvent.seq} > ${afterSeq}`,
      )).orderBy(aiRunEvent.seq).limit(300);
      return { runId, items: items.map(e => ({ seq: e.seq, event: e.event, data: e.data })) };
    });
  }

  async visibleSpaces(actor: RagActor) {
    return this.rag.spaces(actor);
  }
}

function messagesTokens(messages: BaseMessage[], summary: string | null, question: string): number {
  return messages.reduce((sum, m) => sum + estimateTokens(String(m.content)), 0)
    + (summary ? estimateTokens(summary) : 0) + estimateTokens(question);
}

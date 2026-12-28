import { randomUUID } from 'node:crypto';
import { ChatOpenAI } from '@langchain/openai';
import { AIMessage, HumanMessage, SystemMessage, ToolMessage, type BaseMessage } from '@langchain/core/messages';
import { scrub } from './agent-model';
import { MODEL_TIMEOUTS } from './model-errors';
import { compactMessages } from './context-window';
import { checkDailyQuota, createGuardState, detectLoop, detectRepeatedFailure, recordTokenUsage, resetFailures } from './guard';
import { sanitizeQuestion, wrapUntrusted } from './prompt-security';
import { buildAssistantSystemPrompt } from './prompt-templates';
import type { EffectiveAiConfig } from './config.service';
import type { Database } from '../../db/client';
import type { AgentTraceEntry, AgentUsage, AgentPendingConfirm } from '../../db/schema/ai';
import type { Principal } from './metrics';
import { tenantContext, type ToolPolicy, ToolDeniedError, type ToolSpec } from './tool-spec';
import type { AiToolCatalog } from './ai-tool-catalog';
import type { AuditService } from '../platform/audit.service';

export interface RunEvent {
  event: string;
  data: Record<string, unknown>;
}

const asRecord = (value: object): Record<string, unknown> => value as Record<string, unknown>;

export interface ReActInput {
  db: Database;
  audit: AuditService;
  catalog: AiToolCatalog;
  actor: Principal;
  question: string;
  effective: EffectiveAiConfig;
  conversationId?: string | null;
  policy?: ToolPolicy;
  confirmedKeys?: Set<string>;
  priorMessages?: BaseMessage[];
  history?: { question: string; answer: string }[];
  resume?: { decision: 'approve' | 'reject'; pending: AgentPendingConfirm };
  cookie?: string;
  locale?: string;
  meta?: { requestId?: string; clientIp?: string };
  onEvent?: (event: RunEvent) => void;
  abortSignal?: AbortSignal;
}

export interface ReActResult {
  status: 'COMPLETED' | 'SUSPENDED';
  answer: string;
  trace: AgentTraceEntry[];
  usage: AgentUsage;
  messages: BaseMessage[];
  pendingConfirm: AgentPendingConfirm | null;
  runId: string;
}

function tokenUsage(usage: Record<string, unknown> | undefined): AgentUsage {
  return {
    inputTokens: Number(usage?.input_tokens ?? 0),
    outputTokens: Number(usage?.output_tokens ?? 0),
  };
}

export async function runReactAgent(input: ReActInput): Promise<ReActResult> {
  const {
    db, audit, catalog, actor, effective, meta = {}, onEvent = () => {},
  } = input;
  const emit = (event: string, data: Record<string, unknown>) => onEvent({ event, data });
  const quota = await checkDailyQuota(db, actor.tenantId, actor.userId, effective.dailyTokenLimit);
  if (!quota.allowed) throw new Error(`今日 AI 用量已达上限（${quota.limit} tokens）`);

  const { text: question, injectionDetected } = sanitizeQuestion(input.question);
  const runId = randomUUID();
  const trace: AgentTraceEntry[] = [];
  const usage: AgentUsage = { inputTokens: 0, outputTokens: 0 };
  const ctx = tenantContext(db, audit, actor, {
    ...meta,
    confirmedKeys: input.confirmedKeys,
    trace,
    cookie: input.cookie ?? '',
    locale: input.locale,
    conversationId: input.conversationId ?? null,
    runId,
  });
  ctx.transport = catalog.transportClient;

  const tools = catalog.toolRegistry.asLangChainTools(actor, ctx, effective.policy, effective.autoApproveDanger);
  const specByName = new Map<string, ToolSpec>(catalog.toolRegistry.list(actor, effective.policy).map(s => [s.name, s]));
  const model = new ChatOpenAI({
    apiKey: effective.apiKey,
    model: effective.model,
    temperature: effective.temperature,
    maxTokens: effective.maxTokens,
    maxRetries: 0,
    timeout: MODEL_TIMEOUTS.agentMs,
    configuration: { baseURL: effective.endpoint },
  });
  const bound = tools.length ? model.bindTools(tools) : model;
  const system = buildAssistantSystemPrompt({
    overrides: effective.promptOverrides,
    legacyPrompt: effective.systemPrompt,
    injectionDetected,
    includeTools: tools.length > 0,
  });
  const messages: BaseMessage[] = input.priorMessages?.length
    ? [...input.priorMessages]
    : [
        new SystemMessage(system),
        ...(input.history ?? []).flatMap(item => [
          new HumanMessage(wrapUntrusted(scrub(item.question).slice(0, 500), 500)),
          new AIMessage(scrub(item.answer).slice(0, 1000)),
        ]),
        new HumanMessage(wrapUntrusted(question, 1000)),
      ];
  const budget = input.abortSignal
    ? AbortSignal.any([input.abortSignal, AbortSignal.timeout(MODEL_TIMEOUTS.agentBudgetMs)])
    : AbortSignal.timeout(MODEL_TIMEOUTS.agentBudgetMs);
  const guard = createGuardState();
  // 0 表示不限制推理步数：仅保留硬上限与防循环/超时护栏
  const configuredSteps = Math.min(Math.max(effective.maxSteps ?? 0, 0), 200);
  const maxRounds = configuredSteps > 0 ? Math.min(configuredSteps, 200) + 1 : 200;

  if (input.resume) {
    const { decision, pending: pendingConfirm } = input.resume;
    let callId: string | undefined;
    for (let index = messages.length - 1; index >= 0; index--) {
      const message = messages[index];
      if (message instanceof AIMessage) {
        const hit = (message.tool_calls ?? []).find(call => call.name === pendingConfirm.tool && call.id);
        if (hit?.id) { callId = hit.id; break; }
      }
    }
    const toolCallId = callId ?? randomUUID();
    if (decision === 'approve') {
      const spec = specByName.get(pendingConfirm.tool);
      if (!spec) throw new ToolDeniedError(`非授权工具：${pendingConfirm.tool}`);
      const startedAt = Date.now();
      emit('tool_call', { tool: pendingConfirm.tool, source: spec.source, args: pendingConfirm.args });
      const outcome = await catalog.toolRegistry.call(spec, pendingConfirm.args, ctx, effective.policy, effective.autoApproveDanger);
      if (outcome.confirmRequired) {
        const nextPending: AgentPendingConfirm = {
          runId, tool: pendingConfirm.tool, confirmKey: outcome.confirmRequired.key,
          args: pendingConfirm.args, description: outcome.confirmRequired.description,
        };
        emit('confirm', asRecord(nextPending));
        return { status: 'SUSPENDED', answer: outcome.content, trace, usage, messages, pendingConfirm: nextPending, runId };
      }
      messages.push(new ToolMessage({ tool_call_id: toolCallId, content: outcome.content }));
      emit('tool_result', { tool: pendingConfirm.tool, source: spec.source, durationMs: Date.now() - startedAt });
    } else {
      messages.push(new ToolMessage({ tool_call_id: toolCallId, content: '人工拒绝执行该工具，请基于现有只读数据给出说明。' }));
    }
  }

  for (let step = 0; step < maxRounds; step++) {
    const finalRound = configuredSteps > 0 && step === configuredSteps;
    const invoker = finalRound ? model : bound;
    let result = await invoker.invoke(messages, { signal: budget }) as AIMessage;
    let delta = tokenUsage(result.usage_metadata as Record<string, unknown> | undefined);
    if ((!result.content || (typeof result.content === 'string' && !result.content.trim())) && !(result.tool_calls ?? []).length) {
      result = await invoker.invoke(messages, { signal: budget }) as AIMessage;
      const retryDelta = tokenUsage(result.usage_metadata as Record<string, unknown> | undefined);
      delta = {
        inputTokens: delta.inputTokens + retryDelta.inputTokens,
        outputTokens: delta.outputTokens + retryDelta.outputTokens,
      };
    }
    usage.inputTokens += delta.inputTokens;
    usage.outputTokens += delta.outputTokens;
    emit('usage', asRecord(usage));
    if (result.invalid_tool_calls?.length) throw new Error('模型返回了无效的工具调用');
    const calls = finalRound ? [] : (result.tool_calls ?? []);
    if (!calls.length) {
      const content = typeof result.content === 'string' ? scrub(result.content.trim()).slice(0, 16000) : '';
      if (!content) throw new Error('模型返回空回答，请重试');
      await recordTokenUsage(db, actor.tenantId, actor.userId, usage.inputTokens, usage.outputTokens, {
        model: effective.model,
      });
      emit('content', { answer: content });
      emit('end', { status: 'COMPLETED', usage });
      return { status: 'COMPLETED', answer: content, trace, usage, messages, pendingConfirm: null, runId };
    }
    if (calls.length > 16) throw new Error('单轮工具调用数量过多');
    messages.push(result);
    for (const call of calls) {
      const spec = specByName.get(call.name);
      if (!spec || !call.id) {
        if (detectRepeatedFailure(guard, call.name)) throw new ToolDeniedError(`非授权工具：${call.name}`);
        messages.push(new ToolMessage({
          tool_call_id: call.id ?? randomUUID(),
          content: `工具 ${call.name} 不存在或无可用权限，请改用已提供的工具，或直接回答。`,
        }));
        emit('tool_result', { tool: call.name, source: 'explicit', durationMs: 0, error: true });
        continue;
      }
      const signature = `${call.name}:${JSON.stringify(call.args, Object.keys(call.args).sort())}`;
      if (detectLoop(guard, signature)) throw new Error(`检测到重复调用工具 ${call.name}，已终止`);
      const started = Date.now();
      emit('tool_call', { tool: call.name, source: spec.source, args: call.args });
      let outcome: Awaited<ReturnType<typeof catalog.toolRegistry.call>>;
      try {
        outcome = await catalog.toolRegistry.call(spec, call.args, ctx, effective.policy, effective.autoApproveDanger);
      } catch (error) {
        const detail = scrub(error instanceof Error ? error.message : String(error));
        if (detectRepeatedFailure(guard, call.name)) throw new Error(`工具 ${call.name} 连续失败，已终止重试：${detail}`);
        // 参数/权限等错误回传给模型，让其修正参数或改用其他工具，而不是直接中断整轮
        messages.push(new ToolMessage({ tool_call_id: call.id, content: `工具执行出错：${detail}。请根据错误信息修正参数或改用其他工具。` }));
        emit('tool_result', { tool: call.name, source: spec.source, durationMs: Date.now() - started, error: true });
        continue;
      }
      if (outcome.confirmRequired) {
        const pendingConfirm: AgentPendingConfirm = {
          runId, tool: call.name, confirmKey: outcome.confirmRequired.key,
          args: call.args, description: outcome.confirmRequired.description,
        };
        const recorded = [...trace].reverse().find(item => item.tool === call.name && item.status === 'confirm_required');
        if (recorded) {
          recorded.args = call.args;
          recorded.confirmKey = pendingConfirm.confirmKey;
          recorded.durationMs = Date.now() - started;
        } else {
          trace.push({ tool: call.name, source: spec.source, args: call.args, status: 'confirm_required',
            durationMs: Date.now() - started, permissions: spec.requiredPermissions, confirmKey: pendingConfirm.confirmKey });
        }
        emit('confirm', asRecord(pendingConfirm));
        return { status: 'SUSPENDED', answer: outcome.content, trace, usage, messages, pendingConfirm, runId };
      }
      resetFailures(guard, call.name);
      messages.push(new ToolMessage({ tool_call_id: call.id, content: outcome.content }));
      emit('tool_result', { tool: call.name, source: spec.source, durationMs: Date.now() - started });
    }
    const compacted = compactMessages(messages);
    messages.splice(0, messages.length, ...compacted);
  }
  throw new Error('超出 Agent 步数上限');
}

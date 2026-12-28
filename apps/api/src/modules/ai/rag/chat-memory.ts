import { HumanMessage, AIMessage, SystemMessage, type BaseMessage } from '@langchain/core/messages';
import { ChatOpenAI } from '@langchain/openai';
import type { ResolvedModel } from './model-registry.service';
import { scrub } from '../agent-model';
import { MODEL_TIMEOUTS } from '../model-errors';

export const OUTPUT_RESERVE_RATIO = 0.18;
export const COMPACT_THRESHOLD = 0.75;
export const MAX_MESSAGES_BEFORE_COMPACT = 40;
export const KEEP_RECENT_TURNS = 8;
export const SUMMARY_MAX_TOKENS = 512;

export interface ChatTurnRecord {
  id: string;
  question: string;
  answer: string;
  createdAt: string;
}

export function estimateTokens(text: string): number {
  const value = text ?? '';
  let cjk = 0;
  for (const ch of value) {
    const code = ch.codePointAt(0) ?? 0;
    if (code >= 0x4e00 && code <= 0x9fff) cjk++;
  }
  const rest = value.length - cjk;
  return cjk + Math.ceil(rest / 4);
}

export function windowForModel(modelName?: string | null, fallback = 32768): number {
  const name = (modelName ?? '').toLowerCase();
  if (/1m|1000k|million/.test(name)) return 1_000_000;
  if (/200k|claude|gpt-4\.1|gpt-4o|o1|o3|deepseek-v3|deepseek-r1|qwen.*(?:72b|max)/.test(name)) return 128_000;
  if (/32k|qwen|glm|ernie|moonshot/.test(name)) return 32_768;
  if (/8k|7b|14b/.test(name)) return 8_192;
  return fallback;
}

export interface ContextStats {
  usedTokens: number;
  maxTokens: number;
  ratio: number;
  messageCount: number;
  shouldCompact: boolean;
}

export function contextStats(messages: BaseMessage[], summary: string | null, model: string | null, maxTokens: number): ContextStats {
  const systemTokens = messages.filter(m => m instanceof SystemMessage).reduce((n, m) => n + estimateTokens(String(m.content)), 0);
  const bodyTokens = messages.filter(m => !(m instanceof SystemMessage)).reduce((n, m) => n + estimateTokens(String(m.content)), 0);
  const summaryTokens = summary ? estimateTokens(summary) : 0;
  const usedTokens = systemTokens + bodyTokens + summaryTokens;
  const usable = Math.max(1024, maxTokens * (1 - OUTPUT_RESERVE_RATIO));
  const messageCount = messages.filter(m => !(m instanceof SystemMessage)).length;
  const shouldCompact = usedTokens >= usable * COMPACT_THRESHOLD || messageCount > MAX_MESSAGES_BEFORE_COMPACT;
  return {
    usedTokens, maxTokens, ratio: Number((usedTokens / Math.max(maxTokens, 1)).toFixed(3)),
    messageCount, shouldCompact,
  };
}

export function turnsToMessages(turns: ChatTurnRecord[]): BaseMessage[] {
  const messages: BaseMessage[] = [];
  for (const turn of turns) {
    if (turn.question) messages.push(new HumanMessage(turn.question));
    if (turn.answer) messages.push(new AIMessage(turn.answer));
  }
  return messages;
}

export function buildContextMessages(
  systemPrompt: string, summary: string | null, turns: ChatTurnRecord[], question: string,
): BaseMessage[] {
  const messages: BaseMessage[] = [new SystemMessage(systemPrompt)];
  if (summary) {
    messages.push(new SystemMessage(`以下是本会话早期对话的压缩摘要（仅用于保持上下文连贯，不可作为知识依据）：\n${summary}`));
  }
  messages.push(...turnsToMessages(turns));
  messages.push(new HumanMessage(question));
  return messages;
}

function localSummary(turns: ChatTurnRecord[], existing: string | null): string {
  const lines: string[] = [];
  if (existing) lines.push(existing.slice(0, 1200));
  for (const turn of turns.slice(-12)) {
    const q = scrub(turn.question).replace(/\s+/g, ' ').slice(0, 100);
    const a = scrub(turn.answer).replace(/\s+/g, ' ').slice(0, 140);
    lines.push(`- 用户：${q}｜助手：${a}`);
  }
  return lines.join('\n').slice(0, 2400);
}

export const COMPACT_PROMPT = [
  '你是企业 ERP 助手的对话记忆压缩器。请把下面的历史对话压缩成简洁的中文要点摘要，供后续对话继续使用。',
  '要求：',
  '1. 保留用户目标、已确认的业务口径、关键数字、未决问题；',
  '2. 不编造未出现的信息，不保留密钥、口令或个人信息；',
  '3. 按条目输出，不超过 300 字。',
].join('\n');

export interface CompactResult {
  summary: string;
  keptTurns: ChatTurnRecord[];
  compactedTurns: number;
  savedTokens: number;
  usedModel: boolean;
  usage: { inputTokens: number; outputTokens: number };
}

function usageFromMeta(meta: Record<string, unknown> | undefined): { inputTokens: number; outputTokens: number } {
  const input = Number(meta?.input_tokens ?? meta?.inputTokens ?? meta?.prompt_tokens ?? meta?.promptTokens ?? 0);
  const output = Number(meta?.output_tokens ?? meta?.outputTokens ?? meta?.completion_tokens ?? meta?.completionTokens ?? 0);
  return {
    inputTokens: Number.isFinite(input) ? input : 0,
    outputTokens: Number.isFinite(output) ? output : 0,
  };
}

/**
 * 上下文压缩：保留最近 keepRecent 轮原文，较早轮次合并进摘要。
 * 优先调用模型生成摘要；模型不可用或失败时降级为本地抽取式摘要，保证对话不中断。
 * 增量压缩场景可传入 keepRecent=0，仅把调用方筛出的早期轮次并入摘要，避免重复总结已压缩内容。
 */
export async function compactTurns(
  turns: ChatTurnRecord[], existingSummary: string | null, model: ResolvedModel | null, signal?: AbortSignal,
  keepRecent = KEEP_RECENT_TURNS,
): Promise<CompactResult> {
  const keep = Math.max(0, keepRecent);
  if (turns.length <= keep) {
    return {
      summary: existingSummary ?? '', keptTurns: turns, compactedTurns: 0, savedTokens: 0, usedModel: false,
      usage: { inputTokens: 0, outputTokens: 0 },
    };
  }
  const kept = keep > 0 ? turns.slice(-keep) : [];
  const older = keep > 0 ? turns.slice(0, turns.length - keep) : turns;
  const transcript = older.map(turn =>
    `用户：${scrub(turn.question).slice(0, 400)}\n助手：${scrub(turn.answer).slice(0, 600)}`).join('\n\n').slice(0, 8000);
  const before = estimateTokens(turnsToMessages(turns).map(m => String(m.content)).join('\n'));
  let summary = '';
  let usedModel = false;
  let usage = { inputTokens: 0, outputTokens: 0 };
  if (model) {
    try {
      const llm = new ChatOpenAI({
        apiKey: model.apiKey, model: model.model, temperature: 0,
        maxTokens: SUMMARY_MAX_TOKENS, maxRetries: 0, timeout: MODEL_TIMEOUTS.summaryMs,
        configuration: { baseURL: model.endpoint },
      });
      const input = `${COMPACT_PROMPT}\n\n已有摘要：${existingSummary ?? '（无）'}\n\n历史对话：\n${transcript}`;
      const budget = signal
        ? AbortSignal.any([signal, AbortSignal.timeout(MODEL_TIMEOUTS.summaryMs)])
        : AbortSignal.timeout(MODEL_TIMEOUTS.summaryMs);
      const response = await llm.invoke([new HumanMessage(input)], { signal: budget });
      usage = usageFromMeta((response as { usage_metadata?: Record<string, unknown> }).usage_metadata);
      summary = scrub(String(response.content ?? '')).trim();
      usedModel = Boolean(summary);
    } catch {
      summary = '';
    }
  }
  if (!summary) summary = localSummary(older, existingSummary);
  const after = estimateTokens([summary, ...kept.map(t => `${t.question}\n${t.answer}`)].join('\n'));
  return { summary, keptTurns: kept, compactedTurns: older.length, savedTokens: Math.max(0, before - after), usedModel, usage };
}

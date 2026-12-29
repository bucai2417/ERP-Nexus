import { createHash } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { DynamicStructuredTool } from '@langchain/core/tools';
import { ZodError, type z } from 'zod';
import type { Database } from '../../db/client';
import { aiToolCall } from '../../db/schema';
import { withTenant } from '../../db/tenant-tx';
import { AuditService } from '../platform/audit.service';
import { scrub } from './agent-model';
import { has, type Principal } from './metrics';

export type ToolRisk = 'safe' | 'write' | 'danger';
export type ToolSource = 'explicit' | 'openapi';

export interface ToolSpec {
  name: string;
  title: string;
  description: string;
  argsSchema: z.ZodTypeAny;
  requiredPermissions: string[];
  requiredAnyPermissions?: string[];
  risk: ToolRisk;
  tags: string[];
  source: ToolSource;
  needsConfirm: boolean;
  timeoutMs: number;
  maxRows?: number;
  href?: string;
  endpoint?: string;
  handler: (ctx: ToolContext, args: Record<string, unknown>) => Promise<unknown>;
}

export interface ToolContext extends Principal {
  requestId?: string;
  clientIp?: string;
  confirmedKeys: Set<string>;
  audit: AuditService;
  trace: unknown[];
  conversationId?: string | null;
  runId?: string | null;
  runInTenant: <T>(fn: (tx: Database) => Promise<T>) => Promise<T>;
  transport?: import('./tool-transport').AgentToolTransport;
  cookie?: string;
  locale?: string;
  /** 无浏览器会话（定时任务 / 外部 Agent）时用于内部只读查询的 API Token。 */
  bearerToken?: string;
  /** 调用来源：web / schedule / mcp，用于审计与统计。 */
  channel?: 'web' | 'schedule' | 'mcp';
  apiTokenId?: string | null;
}

export interface ToolPolicy {
  [toolName: string]: { enabled: boolean; requireConfirm: boolean };
}

/** 递归按键名排序，避免嵌套对象因序列化顺序不同导致确认键不一致。 */
function canonicalize(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (value && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    return Object.fromEntries(Object.keys(record).sort().map(key => [key, canonicalize(record[key])]));
  }
  return value;
}

export function confirmKey(tool: string, args: Record<string, unknown>): string {
  return createHash('sha256').update(`${tool}:${JSON.stringify(canonicalize(args))}`).digest('hex');
}

/** 工具权限判定：requiredPermissions 全部满足，requiredAnyPermissions 至少满足一个。 */
export function toolAccessible(actor: Principal, spec: Pick<ToolSpec, 'requiredPermissions' | 'requiredAnyPermissions'>): boolean {
  if (!has(actor, spec.requiredPermissions)) return false;
  const any = spec.requiredAnyPermissions ?? [];
  return any.length === 0 || any.some(code => actor.permissions.includes(code));
}

export class ToolDeniedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ToolDeniedError';
  }
}

export function describeSchemaError(tool: string, error: unknown): string {
  if (error instanceof ZodError) {
    const fields = error.issues.map(i => `${i.path.join('.') || '参数'}: ${i.message}`).join('；');
    return `工具 ${tool} 参数不正确：${fields}。请按参数定义修正后重试。`;
  }
  return `工具 ${tool} 调用失败：${scrub(error instanceof Error ? error.message : String(error))}`;
}

export class ToolRegistry {
  private readonly specs = new Map<string, ToolSpec>();

  register(spec: ToolSpec) {
    this.specs.set(spec.name, spec);
  }

  get(name: string) {
    return this.specs.get(name);
  }

  list(actor: Principal, policy: ToolPolicy = {}): ToolSpec[] {
    return [...this.specs.values()].filter(spec => {
      if (policy[spec.name]?.enabled === false) return false;
      return toolAccessible(actor, spec);
    });
  }

  needsConfirmation(spec: ToolSpec, policy: ToolPolicy = {}, autoApproveDanger = false): boolean {
    if (autoApproveDanger) return false;
    if (policy[spec.name]?.requireConfirm) return true;
    return spec.needsConfirm || spec.risk === 'danger';
  }

  async call(
    spec: ToolSpec,
    rawArgs: Record<string, unknown>,
    ctx: ToolContext,
    policy: ToolPolicy = {},
    autoApproveDanger = false,
  ): Promise<{ content: string; confirmRequired?: { key: string; description: string } }> {
    const started = Date.now();
    const key = confirmKey(spec.name, rawArgs);
    const needsConfirm = this.needsConfirmation(spec, policy, autoApproveDanger);
    let parsed: Record<string, unknown>;
    try {
      parsed = spec.argsSchema.parse(rawArgs) as Record<string, unknown>;
    } catch (error) {
      const message = describeSchemaError(spec.name, error);
      await this.recordCall(ctx, spec, rawArgs, 'error', Date.now() - started, message);
      throw new ToolDeniedError(message);
    }
    if (!toolAccessible(ctx, spec) || policy[spec.name]?.enabled === false) {
      await this.recordCall(ctx, spec, parsed, 'denied', Date.now() - started, '权限不足');
      throw new ToolDeniedError(`工具 ${spec.name} 无执行权限或已被租户策略禁用`);
    }
    if (needsConfirm && !ctx.confirmedKeys.has(key)) {
      await this.recordCall(ctx, spec, parsed, 'confirm_required', Date.now() - started, '等待人工确认');
      return {
        content: `工具 ${spec.name} 需要人工确认后才能执行（确认键 ${key.slice(0, 12)}）。`,
        confirmRequired: { key, description: spec.title || spec.description },
      };
    }
    try {
      const result = await Promise.race([
        spec.handler(ctx, parsed),
        new Promise<never>((_, reject) => setTimeout(() => reject(new Error('工具执行超时')), spec.timeoutMs)),
      ]);
      const text = scrub(typeof result === 'string' ? result : JSON.stringify(result ?? null)).slice(0, 8192);
      await this.recordCall(ctx, spec, parsed, 'ok', Date.now() - started, text.slice(0, 500));
      return { content: text };
    } catch (error) {
      const message = describeSchemaError(spec.name, error);
      await this.recordCall(ctx, spec, parsed, 'error', Date.now() - started, message);
      throw new ToolDeniedError(message);
    }
  }

  private async recordCall(
    ctx: ToolContext, spec: ToolSpec, args: Record<string, unknown>,
    status: string, durationMs: number, summary: string,
  ) {
    const safeArgs = scrub(JSON.stringify(args)).slice(0, 1000);
    ctx.trace.push({ tool: spec.name, source: spec.source, status, durationMs, permissions: spec.requiredPermissions, summary });
    try {
      await ctx.runInTenant(async tx => {
        await ctx.audit.record(tx, {
          tenantId: ctx.tenantId, userId: ctx.userId, action: 'ai.tool.call', resourceType: 'ai_tool', resourceId: spec.name,
          requestId: ctx.requestId, clientIp: ctx.clientIp,
          payload: { source: spec.source, risk: spec.risk, status, durationMs, args: safeArgs, channel: ctx.channel ?? 'web', apiTokenId: ctx.apiTokenId ?? null },
        });
        await tx.insert(aiToolCall).values({
          tenantId: ctx.tenantId, userId: ctx.userId,
          conversationId: ctx.conversationId ?? null, runId: ctx.runId ?? null,
          toolName: spec.name, source: spec.source, args: normalizeArgs(args),
          result: { summary: scrub(summary).slice(0, 500) },
          status, durationMs,
          channel: ctx.channel ?? 'web',
          apiTokenId: ctx.apiTokenId ?? null,
        });
      });
    } catch {
      // 审计失败不得中断工具返回，但已写入内存轨迹
    }
  }

  asLangChainTools(actor: Principal, ctx: ToolContext, policy: ToolPolicy = {}, autoApproveDanger = false) {
    return this.list(actor, policy).map(spec => new DynamicStructuredTool({
      name: spec.name,
      description: spec.description.slice(0, 400),
      schema: spec.argsSchema,
      func: async (args: Record<string, unknown>) => {
        try {
          const result = await this.call(spec, args, ctx, policy, autoApproveDanger);
          if (result.confirmRequired) return JSON.stringify({ confirmRequired: result.confirmRequired, message: result.content });
          return result.content;
        } catch (error) {
          return describeSchemaError(spec.name, error);
        }
      },
    }));
  }
}

export function tenantContext(
  db: Database, audit: AuditService, actor: Principal,
  extras: {
    requestId?: string; clientIp?: string; confirmedKeys?: Set<string>; trace?: unknown[];
    cookie?: string; locale?: string; transport?: import('./tool-transport').AgentToolTransport;
    conversationId?: string | null; runId?: string | null; bearerToken?: string;
    channel?: 'web' | 'schedule' | 'mcp'; apiTokenId?: string | null;
  },
): ToolContext {
  return {
    ...actor,
    requestId: extras.requestId,
    clientIp: extras.clientIp,
    confirmedKeys: extras.confirmedKeys ?? new Set(),
    audit,
    trace: extras.trace ?? [],
    conversationId: extras.conversationId ?? null,
    runId: extras.runId ?? null,
    cookie: extras.cookie ?? '',
    locale: extras.locale,
    bearerToken: extras.bearerToken,
    channel: extras.channel,
    apiTokenId: extras.apiTokenId,
    transport: extras.transport,
    runInTenant: fn => withTenant(db, actor.tenantId, async tx => {
      await tx.execute(sql`select set_config('app.user_id', ${actor.userId}, true)`);
      return fn(tx);
    }),
  };
}

/** 统计工具返回结果中的记录数并截取摘要，用于来源引用展示。 */
export function summarizeToolResult(content: string): { recordCount: number | null; excerpt: string } {
  const raw = content.replace(/<\/?untrusted_data>/g, '').trim();
  let recordCount: number | null = null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (Array.isArray(parsed)) recordCount = parsed.length;
    else if (parsed && typeof parsed === 'object') {
      const record = parsed as Record<string, unknown>;
      for (const key of ['items', 'hits', 'rows', 'results', 'data']) {
        if (Array.isArray(record[key])) {
          recordCount = (record[key] as unknown[]).length;
          break;
        }
      }
      if (recordCount === null && typeof record.total === 'number' && Number.isFinite(record.total)) {
        recordCount = record.total;
      }
    }
  } catch {
    recordCount = null;
  }
  return { recordCount, excerpt: scrub(raw).replace(/\s+/g, ' ').slice(0, 400) };
}

function normalizeArgs(args: Record<string, unknown>): Record<string, unknown> {
  try {
    return JSON.parse(JSON.stringify(args)) as Record<string, unknown>;
  } catch {
    return {};
  }
}

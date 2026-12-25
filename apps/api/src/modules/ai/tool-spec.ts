import { createHash } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { DynamicStructuredTool } from '@langchain/core/tools';
import { ZodError, type z } from 'zod';
import type { Database } from '../../db/client';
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
  risk: ToolRisk;
  tags: string[];
  source: ToolSource;
  needsConfirm: boolean;
  timeoutMs: number;
  maxRows?: number;
  href?: string;
  handler: (ctx: ToolContext, args: Record<string, unknown>) => Promise<unknown>;
}

export interface ToolContext extends Principal {
  requestId?: string;
  clientIp?: string;
  confirmedKeys: Set<string>;
  audit: AuditService;
  trace: unknown[];
  runInTenant: <T>(fn: (tx: Database) => Promise<T>) => Promise<T>;
  transport?: import('./tool-transport').AgentToolTransport;
  cookie?: string;
  locale?: string;
}

export interface ToolPolicy {
  [toolName: string]: { enabled: boolean; requireConfirm: boolean };
}

export function confirmKey(tool: string, args: Record<string, unknown>): string {
  const canonical = JSON.stringify(args, Object.keys(args).sort());
  return createHash('sha256').update(`${tool}:${canonical}`).digest('hex');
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
      return has(actor, spec.requiredPermissions);
    });
  }

  needsConfirmation(spec: ToolSpec, policy: ToolPolicy = {}, autoApproveDanger = false): boolean {
    if (policy[spec.name]?.requireConfirm) return true;
    return spec.needsConfirm || (spec.risk === 'danger' && !autoApproveDanger);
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
    if (!has(ctx, spec.requiredPermissions) || policy[spec.name]?.enabled === false) {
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
          payload: { source: spec.source, risk: spec.risk, status, durationMs, args: safeArgs },
        });
      });
    } catch {
      // 审计失败不得中断工具返回，但已写入内存轨迹
    }
  }

  asLangChainTools(actor: Principal, ctx: ToolContext, policy: ToolPolicy = {}, autoApproveDanger = false) {
    return this.list(actor, policy).map(spec => new DynamicStructuredTool({
      name: spec.name,
      description: spec.description.slice(0, 1000),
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
  extras: { requestId?: string; clientIp?: string; confirmedKeys?: Set<string>; trace?: unknown[]; cookie?: string; locale?: string; transport?: import('./tool-transport').AgentToolTransport },
): ToolContext {
  return {
    ...actor,
    requestId: extras.requestId,
    clientIp: extras.clientIp,
    confirmedKeys: extras.confirmedKeys ?? new Set(),
    audit,
    trace: extras.trace ?? [],
    cookie: extras.cookie ?? '',
    locale: extras.locale,
    transport: extras.transport,
    runInTenant: fn => withTenant(db, actor.tenantId, async tx => {
      await tx.execute(sql`select set_config('app.user_id', ${actor.userId}, true)`);
      return fn(tx);
    }),
  };
}

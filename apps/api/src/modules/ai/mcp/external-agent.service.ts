import { BadRequestException, ForbiddenException, Inject, Injectable, NotFoundException, UnauthorizedException } from '@nestjs/common';
import { createHash, randomBytes } from 'node:crypto';
import { and, desc, eq, sql } from 'drizzle-orm';
import { PERMISSIONS as P, mcpToolCallArgsSchema } from '@nexus/shared';
import type { Database } from '../../../db/client';
import { aiExternalAccess, apiToken } from '../../../db/schema';
import { withTenant } from '../../../db/tenant-tx';
import { isSessionLegalEntityAllowed, resolveAccessSnapshot } from '../../identity/access';
import { AuditService } from '../../platform/audit.service';
import { DATABASE } from '../../platform/database.token';
import { AiToolCatalog } from '../ai-tool-catalog';
import { confirmKey, tenantContext, ToolDeniedError, type ToolPolicy } from '../tool-spec';
import type { AiExternalAccessInput, AiSelfApiTokenInput } from '@nexus/shared';

export interface ExternalActor {
  tenantId: string;
  userId: string;
  permissions: string[];
  roles: string[];
  orgUnitId?: string | null;
  legalEntityId: string | null;
  bearerToken?: string;
  apiTokenId?: string | null;
  requestId?: string;
  clientIp?: string;
}

interface ExternalConfig {
  enabled: boolean;
  toolNames: string[];
  requireConfirmForAll: boolean;
  rateLimitPerMinute: number;
}

const buckets = new Map<string, number[]>();

function checkRate(key: string, limit: number): boolean {
  const now = Date.now();
  const recent = (buckets.get(key) ?? []).filter(ts => now - ts < 60_000);
  if (recent.length >= limit) {
    buckets.set(key, recent);
    return false;
  }
  recent.push(now);
  buckets.set(key, recent);
  if (buckets.size > 5000) {
    for (const [k, v] of buckets) if (v.every(ts => now - ts >= 60_000)) buckets.delete(k);
  }
  return true;
}

@Injectable()
export class ExternalAgentService {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    private readonly audit: AuditService,
    private readonly catalog: AiToolCatalog,
  ) {}

  /** 每次请求实时解析账号权限，并与会话中已按 token scopes 裁剪的权限取交集，绝不提权。 */
  private async effectivePermissions(actor: ExternalActor): Promise<string[]> {
    const live = await withTenant(this.db, actor.tenantId, tx =>
      resolveAccessSnapshot(tx, actor.tenantId, actor.userId),
    );
    if (!live.access || !isSessionLegalEntityAllowed(live.books, actor.legalEntityId)) {
      throw new UnauthorizedException({ code: 'PERM_DENIED', message: '账号成员状态或账套授权已变更' });
    }
    const granted = new Set(actor.permissions);
    return live.access.permissions.filter(p => granted.has(p));
  }

  private async principal(actor: ExternalActor) {
    const permissions = await this.effectivePermissions(actor);
    if (!permissions.includes(P.AI_ASSISTANT_USE)) {
      throw new ForbiddenException({ code: 'PERM_DENIED', message: '账号未开通智能助手权限' });
    }
    return {
      tenantId: actor.tenantId,
      userId: actor.userId,
      permissions,
      roles: actor.roles,
      orgUnitId: actor.orgUnitId ?? null,
      legalEntityId: actor.legalEntityId ?? null,
    };
  }

  private async loadConfig(tenantId: string, userId: string): Promise<ExternalConfig> {
    const [row] = await this.db.select().from(aiExternalAccess)
      .where(and(eq(aiExternalAccess.tenantId, tenantId), eq(aiExternalAccess.userId, userId))).limit(1);
    return {
      enabled: row?.enabled ?? false,
      toolNames: row?.toolNames ?? [],
      requireConfirmForAll: row?.requireConfirmForAll ?? false,
      rateLimitPerMinute: row?.rateLimitPerMinute ?? 30,
    };
  }

  /** 用户可见且可授权的全部工具（严格限于账号实时权限）。 */
  private allowedSpecs(principal: ExternalActor) {
    return this.catalog.toolRegistry.list(principal, {}).filter(spec => spec.risk !== 'danger');
  }

  /** 租户策略 ∩ 用户收缩白名单 ∩ 外部接入强制确认，返回最终可调用的工具与策略。 */
  private async effectivePolicy(principal: ExternalActor, config: ExternalConfig, requestedPermissions?: string[]) {
    const settings = await this.catalog.catalog(principal).catch(() => null);
    const tenantPolicy: ToolPolicy = {};
    for (const tool of settings?.tools ?? []) {
      tenantPolicy[tool.name] = { enabled: tool.enabled, requireConfirm: tool.requireConfirm };
    }
    const effectivePrincipal = requestedPermissions ? { ...principal, permissions: requestedPermissions } : principal;
    const allowedNames = new Set(this.allowedSpecs(effectivePrincipal).map(s => s.name));
    const whitelist = config.toolNames.length ? new Set(config.toolNames.filter(name => allowedNames.has(name))) : allowedNames;
    const policy: ToolPolicy = {};
    for (const name of whitelist) {
      policy[name] = {
        enabled: tenantPolicy[name]?.enabled !== false,
        requireConfirm: Boolean(config.requireConfirmForAll || tenantPolicy[name]?.requireConfirm),
      };
    }
    return { policy, specs: this.catalog.toolRegistry.list(effectivePrincipal, policy).filter(spec => whitelist.has(spec.name)) };
  }

  async getConfig(actor: ExternalActor) {
    const principal = await this.principal(actor);
    const config = await this.loadConfig(actor.tenantId, actor.userId);
    const { specs, policy } = await this.effectivePolicy(principal, config);
    const available = this.allowedSpecs(principal).map(spec => ({
      name: spec.name,
      title: spec.title,
      risk: spec.risk,
      tags: spec.tags,
      requiredPermissions: spec.requiredPermissions,
      requireConfirm: policy[spec.name]?.requireConfirm ?? false,
    }));
    return {
      enabled: config.enabled,
      toolNames: config.toolNames,
      requireConfirmForAll: config.requireConfirmForAll,
      rateLimitPerMinute: config.rateLimitPerMinute,
      availableTools: available,
      exposedTools: specs.map(s => s.name),
      blockedTools: available.filter(t => !policy[t.name]?.enabled).map(t => ({
        name: t.name,
        reason: '租户策略已禁用该工具',
      })),
      legalEntityId: actor.legalEntityId ?? null,
      legalEntityIds: (await withTenant(this.db, actor.tenantId, tx =>
        resolveAccessSnapshot(tx, actor.tenantId, actor.userId),
      )).books?.ids ?? [],
      grantablePermissions: principal.permissions,
      mcpEndpoint: '/api/v1/ai/mcp',
      protocolVersion: '2025-03-26',
    };
  }

  async updateConfig(actor: ExternalActor, input: AiExternalAccessInput) {
    const principal = await this.principal(actor);
    if (input.toolNames !== undefined) {
      const allowed = new Set(this.allowedSpecs(principal).map(s => s.name));
      const unknown = input.toolNames.filter(name => !allowed.has(name));
      if (unknown.length) {
        throw new BadRequestException({ code: 'VALIDATION_FAILED', message: `包含超出账号权限或未知的工具：${unknown.join(', ')}` });
      }
    }
    return withTenant(this.db, actor.tenantId, async tx => {
      const [existing] = await tx.select().from(aiExternalAccess)
        .where(and(eq(aiExternalAccess.tenantId, actor.tenantId), eq(aiExternalAccess.userId, actor.userId))).limit(1);
      const values = {
        enabled: input.enabled ?? existing?.enabled ?? false,
        toolNames: input.toolNames ?? existing?.toolNames ?? [],
        requireConfirmForAll: input.requireConfirmForAll ?? existing?.requireConfirmForAll ?? false,
        rateLimitPerMinute: input.rateLimitPerMinute ?? existing?.rateLimitPerMinute ?? 30,
        updatedAt: new Date(),
      };
      const [row] = existing
        ? await tx.update(aiExternalAccess).set(values).where(eq(aiExternalAccess.id, existing.id)).returning()
        : await tx.insert(aiExternalAccess).values({ tenantId: actor.tenantId, userId: actor.userId, ...values }).returning();
      await this.audit.record(tx, {
        tenantId: actor.tenantId, userId: actor.userId,
        action: 'ai.external_access.update', resourceType: 'ai_external_access', resourceId: row!.id,
        payload: { enabled: values.enabled, toolCount: values.toolNames.length, requireConfirmForAll: values.requireConfirmForAll, rateLimitPerMinute: values.rateLimitPerMinute },
        requestId: actor.requestId, clientIp: actor.clientIp,
      });
      return row;
    }).then(() => this.getConfig(actor));
  }

  async listTools(actor: ExternalActor) {
    const principal = await this.principal(actor);
    const config = await this.loadConfig(actor.tenantId, actor.userId);
    if (!config.enabled) throw new ForbiddenException({ code: 'PERM_DENIED', message: '未开启外部 Agent 接入' });
    const { specs, policy } = await this.effectivePolicy(principal, config, actor.permissions);
    return specs.map(spec => ({
      name: spec.name,
      description: spec.description.slice(0, 400),
      inputSchema: jsonSchemaOf(spec.argsSchema),
      annotations: {
        title: spec.title,
        readOnlyHint: spec.risk === 'safe',
        destructiveHint: spec.risk === 'danger',
        openWorldHint: false,
      },
      _meta: {
        risk: spec.risk,
        requiredPermissions: spec.requiredPermissions,
        needsConfirm: policy[spec.name]?.requireConfirm || spec.needsConfirm || spec.risk === 'write',
      },
    }));
  }

  async callTool(actor: ExternalActor, name: string, rawArgs: Record<string, unknown>) {
    if (!actor.bearerToken) throw new UnauthorizedException({ code: 'AUTH_SESSION_EXPIRED', message: '外部 Agent 须使用 API Token 鉴权' });
    const principal = await this.principal(actor);
    const config = await this.loadConfig(actor.tenantId, actor.userId);
    if (!config.enabled) throw new ForbiddenException({ code: 'PERM_DENIED', message: '未开启外部 Agent 接入' });
    if (!checkRate(`${actor.tenantId}:${actor.userId}`, config.rateLimitPerMinute)) {
      throw new ForbiddenException({ code: 'RATE_LIMITED', message: '外部工具调用频率超限，请稍后重试' });
    }
    const parsed = mcpToolCallArgsSchema.parse({ name, arguments: rawArgs });
    const { confirmKey: provided, arguments: args } = parsed;
    const { specs, policy } = await this.effectivePolicy(principal, config, actor.permissions);
    const spec = specs.find(s => s.name === parsed.name);
    if (!spec) throw new ToolDeniedError(`工具 ${parsed.name} 未授权或不存在`);
    const ctx = tenantContext(this.db, this.audit, { ...principal, permissions: actor.permissions }, {
      requestId: actor.requestId,
      clientIp: actor.clientIp,
      confirmedKeys: new Set(provided ? [provided] : []),
      channel: 'mcp',
      apiTokenId: actor.apiTokenId ?? null,
      bearerToken: actor.bearerToken,
      locale: 'zh-CN',
    });
    ctx.transport = this.catalog.transportClient;
    const result = await this.catalog.toolRegistry.call(spec, args, ctx, policy, false);
    return {
      content: [{ type: 'text', text: result.content }],
      isError: false,
      ...(result.confirmRequired ? { _meta: { confirmRequired: result.confirmRequired, tool: spec.name, arguments: args, confirmKey: confirmKey(spec.name, args) } } : {}),
    };
  }

  async listSelfTokens(actor: ExternalActor) {
    return this.db.select({
      id: apiToken.id, name: apiToken.name, tokenPrefix: apiToken.tokenPrefix,
      scopes: apiToken.scopes, legalEntityId: apiToken.legalEntityId,
      rateLimitPerMinute: apiToken.rateLimitPerMinute, dailyQuota: apiToken.dailyQuota, callCount: apiToken.callCount,
      expiresAt: apiToken.expiresAt, neverExpires: sql<boolean>`${apiToken.expiresAt} is null`,
      revokedAt: apiToken.revokedAt, lastUsedAt: apiToken.lastUsedAt, createdAt: apiToken.createdAt,
    }).from(apiToken)
      .where(and(eq(apiToken.tenantId, actor.tenantId), eq(apiToken.userId, actor.userId)))
      .orderBy(desc(apiToken.createdAt));
  }

  async createSelfToken(actor: ExternalActor, input: AiSelfApiTokenInput) {
    const principal = await this.principal(actor);
    const allowed = new Set(principal.permissions);
    const scopes = input.scopes?.length ? input.scopes : null;
    if (scopes && scopes.some(s => !allowed.has(s))) {
      throw new BadRequestException({ code: 'VALIDATION_FAILED', message: 'Token 权限范围不得超出账号权限' });
    }
    const neverExpires = input.expiresAt === 0 || input.expiresAt === null;
    let expiresAt: Date | null = null;
    if (typeof input.expiresAt === 'string') {
      expiresAt = new Date(input.expiresAt);
      if (expiresAt.getTime() < Date.now() + 60_000 || expiresAt.getTime() > Date.now() + 90 * 86400_000) {
        throw new BadRequestException({ code: 'VALIDATION_FAILED', message: 'Token 有效期须在 1 分钟至 90 天之间' });
      }
    } else if (typeof input.expiresAt === 'number' && input.expiresAt > 0) {
      expiresAt = new Date(Date.now() + input.expiresAt * 86400_000);
    }
    if (input.legalEntityId) {
      const live = await withTenant(this.db, actor.tenantId, tx =>
        resolveAccessSnapshot(tx, actor.tenantId, actor.userId),
      );
      if (!isSessionLegalEntityAllowed(live.books, input.legalEntityId)) {
        throw new BadRequestException({ code: 'VALIDATION_FAILED', message: '所选账套不在当前账号授权范围内' });
      }
    }
    const token = `nxpat_${randomBytes(24).toString('hex')}`;
    const tokenHash = createHash('sha256').update(token).digest('hex');
    return withTenant(this.db, actor.tenantId, async tx => {
      const [row] = await tx.insert(apiToken).values({
        tenantId: actor.tenantId, userId: actor.userId, name: input.name,
        tokenPrefix: token.slice(0, 16), tokenHash, scopes,
        legalEntityId: input.legalEntityId ?? null,
        rateLimitPerMinute: input.rateLimitPerMinute ?? null,
        dailyQuota: input.dailyQuota ?? null,
        expiresAt, createdBy: actor.userId,
      }).returning();
      await this.audit.record(tx, {
        tenantId: actor.tenantId, userId: actor.userId,
        action: 'ai.external_access.token_create', resourceType: 'api_token', resourceId: row.id,
        payload: { name: input.name, scopes, legalEntityId: row.legalEntityId, neverExpires, expiresAt: expiresAt?.toISOString() ?? null, rateLimitPerMinute: row.rateLimitPerMinute, dailyQuota: row.dailyQuota },
        requestId: actor.requestId, clientIp: actor.clientIp,
      });
      return { id: row.id, name: row.name, tokenPrefix: row.tokenPrefix, scopes: row.scopes, legalEntityId: row.legalEntityId, expiresAt: row.expiresAt, neverExpires, rateLimitPerMinute: row.rateLimitPerMinute, dailyQuota: row.dailyQuota, token };
    });
  }

  async revokeSelfToken(actor: ExternalActor, id: string) {
    return withTenant(this.db, actor.tenantId, async tx => {
      const [row] = await tx.update(apiToken).set({ revokedAt: new Date() })
        .where(and(eq(apiToken.tenantId, actor.tenantId), eq(apiToken.userId, actor.userId), eq(apiToken.id, id)))
        .returning();
      if (!row) throw new NotFoundException({ code: 'SYSTEM_NOT_FOUND', message: 'API Token 不存在' });
      await this.audit.record(tx, {
        tenantId: actor.tenantId, userId: actor.userId,
        action: 'ai.external_access.token_revoke', resourceType: 'api_token', resourceId: id,
        payload: { name: row.name }, requestId: actor.requestId, clientIp: actor.clientIp,
      });
      return { id: row.id, revokedAt: row.revokedAt };
    });
  }
}

function jsonSchemaOf(schema: unknown): Record<string, unknown> {
  try {
    const fn = (require('zod-to-json-schema') as { zodToJsonSchema?: (s: unknown) => unknown }).zodToJsonSchema;
    if (fn) return (fn(schema) as Record<string, unknown>) ?? { type: 'object' };
  } catch {
    // 参数 schema 转换失败时保持宽松对象，调用侧仍由 ToolRegistry 严格校验
  }
  return { type: 'object' };
}

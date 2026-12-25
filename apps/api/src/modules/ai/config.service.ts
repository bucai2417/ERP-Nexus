import { BadRequestException, ForbiddenException, Inject, Injectable, ServiceUnavailableException } from '@nestjs/common';
import { and, eq } from 'drizzle-orm';
import type {
  AiAgentConfigInput, AiProviderConfigInput, AiToolPolicyInput, AiUserPreferenceInput,
} from '@nexus/shared';
import type { Database } from '../../db/client';
import {
  aiAgentConfig, aiProviderConfig, aiToolPolicy, aiUserPreference,
} from '../../db/schema';
import { withTenant } from '../../db/tenant-tx';
import { config } from '../../config';
import { t } from '../../common/i18n';
import { decryptSecrets, encryptSecrets } from '../../common/secret-box';
import { AuditService } from '../platform/audit.service';
import { DATABASE } from '../platform/database.token';
import { scrub } from './agent-model';

export interface EffectiveAiConfig {
  endpoint: string;
  model: string;
  apiKey: string;
  temperature: number;
  maxTokens: number;
  maxSteps: number;
  dailyTokenLimit: number;
  autoApproveDanger: boolean;
  systemPrompt: string | null;
  policy: Record<string, { enabled: boolean; requireConfirm: boolean }>;
  streaming: boolean;
}

export function assertSafeEndpoint(endpoint: string | undefined, tenants: string[], tenantId: string) {
  if (!endpoint || !tenants.includes(tenantId) || !URL.canParse(endpoint)) return false;
  const url = new URL(endpoint);
  return !url.username && !url.password && !url.search && !url.hash
    && (url.protocol === 'https:' || (url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)));
}

@Injectable()
export class AiConfigService {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    private readonly audit: AuditService,
  ) {}

  private async load(tenantId: string) {
    return withTenant(this.db, tenantId, async tx => {
      const [provider] = await tx.select().from(aiProviderConfig).where(eq(aiProviderConfig.tenantId, tenantId)).limit(1);
      const [agent] = await tx.select().from(aiAgentConfig).where(eq(aiAgentConfig.tenantId, tenantId)).limit(1);
      const policies = await tx.select().from(aiToolPolicy).where(eq(aiToolPolicy.tenantId, tenantId));
      return { provider, agent, policies };
    });
  }

  async effective(tenantId: string, userId: string, permissions: string[]): Promise<EffectiveAiConfig> {
    const { provider, agent, policies } = await this.load(tenantId);
    const preference = await withTenant(this.db, tenantId, async tx => {
      const [row] = await tx.select().from(aiUserPreference)
        .where(and(eq(aiUserPreference.tenantId, tenantId), eq(aiUserPreference.userId, userId))).limit(1);
      return row;
    });
    const secrets = decryptSecrets(provider?.secretsEncrypted);
    const endpoint = provider?.baseUrl || config.ai.endpoint || '';
    if (!permissions.includes('ai:model:use') || !assertSafeEndpoint(endpoint, config.ai.tenants, tenantId)) {
      throw new ServiceUnavailableException(t('ai.answer.modelDisabled'));
    }
    const apiKey = secrets.apiKey || config.ai.key || '';
    if (!apiKey) throw new ServiceUnavailableException(t('ai.answer.modelDisabled'));
    return {
      endpoint,
      model: preference?.model || provider?.model || config.ai.model || '',
      apiKey,
      temperature: Number(provider?.temperature ?? '0'),
      maxTokens: provider?.maxTokens ?? 1500,
      maxSteps: preference?.maxSteps ?? agent?.maxSteps ?? 6,
      dailyTokenLimit: agent?.dailyTokenLimit ?? 200000,
      autoApproveDanger: agent?.autoApproveDanger ?? false,
      systemPrompt: agent?.systemPrompt ?? null,
      policy: Object.fromEntries(policies.map(p => [p.toolName, { enabled: p.enabled, requireConfirm: p.requireConfirm }])),
      streaming: preference?.streaming ?? true,
    };
  }

  async view(tenantId: string) {
    const { provider, agent, policies } = await this.load(tenantId);
    const secrets = decryptSecrets(provider?.secretsEncrypted);
    const effectiveEndpoint = provider?.baseUrl || config.ai.endpoint || '';
    const effectiveModel = provider?.model || config.ai.model || '';
    const effectiveKey = secrets.apiKey || config.ai.key || '';
    const tenantWhitelisted = config.ai.tenants.includes(tenantId);
    const endpointAllowed = assertSafeEndpoint(effectiveEndpoint, config.ai.tenants, tenantId);
    return {
      provider: {
        baseUrl: provider?.baseUrl ?? config.ai.endpoint ?? '',
        model: provider?.model ?? config.ai.model ?? '',
        temperature: provider?.temperature ?? '0',
        maxTokens: provider?.maxTokens ?? 1500,
        enabled: provider?.enabled ?? Boolean(provider),
        configuredSecrets: secrets.apiKey ? ['apiKey'] : [],
        hasSecrets: Boolean(secrets.apiKey),
        lastTestAt: provider?.lastTestAt?.toISOString() ?? null,
        lastTestStatus: provider?.lastTestStatus ?? null,
        envFallback: !provider && Boolean(effectiveEndpoint && config.ai.model && config.ai.key),
      },
      agent: {
        systemPrompt: agent?.systemPrompt ?? null,
        maxSteps: agent?.maxSteps ?? 6,
        dailyTokenLimit: agent?.dailyTokenLimit ?? 200000,
        autoApproveDanger: agent?.autoApproveDanger ?? false,
      },
      policies: policies.map(p => ({
        toolName: p.toolName, enabled: p.enabled, requireConfirm: p.requireConfirm,
      })),
      tenantWhitelisted,
      modelReady: Boolean(tenantWhitelisted && endpointAllowed && effectiveEndpoint && effectiveModel && effectiveKey),
      blockers: [
        !tenantWhitelisted ? 'NEXUS_AI_TENANTS' : null,
        !effectiveEndpoint ? 'NEXUS_AI_BASE_URL' : null,
        !effectiveModel ? 'NEXUS_AI_MODEL' : null,
        !effectiveKey ? 'NEXUS_AI_KEY' : null,
        effectiveEndpoint && config.ai.tenants.includes(tenantId) && !endpointAllowed ? 'ENDPOINT_URL' : null,
      ].filter((x): x is string => Boolean(x)),
    };
  }

  async updateProvider(tenantId: string, userId: string, input: AiProviderConfigInput, meta: { requestId?: string; clientIp?: string }) {
    return withTenant(this.db, tenantId, async tx => {
      const [existing] = await tx.select().from(aiProviderConfig).where(eq(aiProviderConfig.tenantId, tenantId)).limit(1);
      const baseUrl = input.baseUrl ?? existing?.baseUrl ?? config.ai.endpoint ?? '';
      const model = input.model ?? existing?.model ?? config.ai.model ?? '';
      if (!baseUrl || !model) throw new BadRequestException('AI 服务地址和模型不能为空');
      if (!assertSafeEndpoint(baseUrl, config.ai.tenants, tenantId)) {
        throw new ForbiddenException('AI 服务地址不在允许范围或租户未启用');
      }
      const secrets = decryptSecrets(existing?.secretsEncrypted);
      if (input.apiKey) secrets.apiKey = input.apiKey;
      const nextSecret = Object.keys(secrets).length ? encryptSecrets(secrets) : null;
      const values = {
        baseUrl, model, secretsEncrypted: nextSecret,
        temperature: input.temperature ?? existing?.temperature ?? '0',
        maxTokens: input.maxTokens ?? existing?.maxTokens ?? 1500,
        enabled: input.enabled ?? existing?.enabled ?? true,
        updatedBy: userId, updatedAt: new Date(),
      };
      const [row] = existing
        ? await tx.update(aiProviderConfig).set(values).where(eq(aiProviderConfig.id, existing.id)).returning()
        : await tx.insert(aiProviderConfig).values({ tenantId, ...values }).returning();
      await this.audit.record(tx, {
        tenantId, userId, ...meta, action: 'ai.config.update', resourceType: 'ai_provider_config', resourceId: row!.id,
        payload: { section: 'provider', baseUrl, model, enabled: values.enabled, secretKeys: Object.keys(secrets) },
      });
      return { ok: true, hasSecrets: Boolean(secrets.apiKey), configuredSecrets: secrets.apiKey ? ['apiKey'] : [] };
    });
  }

  async updateAgent(tenantId: string, userId: string, input: AiAgentConfigInput, meta: { requestId?: string; clientIp?: string }) {
    return withTenant(this.db, tenantId, async tx => {
      const [existing] = await tx.select().from(aiAgentConfig).where(eq(aiAgentConfig.tenantId, tenantId)).limit(1);
      const values = {
        systemPrompt: input.systemPrompt === undefined ? existing?.systemPrompt ?? null : input.systemPrompt,
        maxSteps: input.maxSteps ?? existing?.maxSteps ?? 6,
        dailyTokenLimit: input.dailyTokenLimit ?? existing?.dailyTokenLimit ?? 200000,
        autoApproveDanger: input.autoApproveDanger ?? existing?.autoApproveDanger ?? false,
        updatedBy: userId, updatedAt: new Date(),
      };
      const [row] = existing
        ? await tx.update(aiAgentConfig).set(values).where(eq(aiAgentConfig.id, existing.id)).returning()
        : await tx.insert(aiAgentConfig).values({ tenantId, ...values }).returning();
      await this.audit.record(tx, {
        tenantId, userId, ...meta, action: 'ai.config.update', resourceType: 'ai_agent_config', resourceId: row!.id,
        payload: { section: 'agent', ...values, updatedBy: undefined },
      });
      return { ok: true };
    });
  }

  async updatePolicy(tenantId: string, userId: string, input: AiToolPolicyInput, meta: { requestId?: string; clientIp?: string }) {
    return withTenant(this.db, tenantId, async tx => {
      const [existing] = await tx.select().from(aiToolPolicy)
        .where(and(eq(aiToolPolicy.tenantId, tenantId), eq(aiToolPolicy.toolName, input.toolName))).limit(1);
      const values = {
        enabled: input.enabled ?? existing?.enabled ?? true,
        requireConfirm: input.requireConfirm ?? existing?.requireConfirm ?? false,
        updatedBy: userId, updatedAt: new Date(),
      };
      const [row] = existing
        ? await tx.update(aiToolPolicy).set(values).where(eq(aiToolPolicy.id, existing.id)).returning()
        : await tx.insert(aiToolPolicy).values({ tenantId, toolName: input.toolName, ...values }).returning();
      await this.audit.record(tx, {
        tenantId, userId, ...meta, action: 'ai.config.update', resourceType: 'ai_tool_policy', resourceId: row!.id,
        payload: { section: 'policy', toolName: input.toolName, ...values, updatedBy: undefined },
      });
      return { ok: true };
    });
  }

  async preferences(tenantId: string, userId: string) {
    return withTenant(this.db, tenantId, async tx => {
      const [row] = await tx.select().from(aiUserPreference)
        .where(and(eq(aiUserPreference.tenantId, tenantId), eq(aiUserPreference.userId, userId))).limit(1);
      return { model: row?.model ?? null, maxSteps: row?.maxSteps ?? null, streaming: row?.streaming ?? true };
    });
  }

  async updatePreferences(tenantId: string, userId: string, input: AiUserPreferenceInput) {
    return withTenant(this.db, tenantId, async tx => {
      const [existing] = await tx.select().from(aiUserPreference)
        .where(and(eq(aiUserPreference.tenantId, tenantId), eq(aiUserPreference.userId, userId))).limit(1);
      const values = {
        model: input.model === undefined ? existing?.model ?? null : input.model,
        maxSteps: input.maxSteps === undefined ? existing?.maxSteps ?? null : input.maxSteps,
        streaming: input.streaming ?? existing?.streaming ?? true,
        updatedAt: new Date(),
      };
      const [row] = existing
        ? await tx.update(aiUserPreference).set(values).where(eq(aiUserPreference.id, existing.id)).returning()
        : await tx.insert(aiUserPreference).values({ tenantId, userId, ...values }).returning();
      return { model: row!.model, maxSteps: row!.maxSteps, streaming: row!.streaming };
    });
  }

  async testProvider(tenantId: string, userId: string, meta: { requestId?: string; clientIp?: string }) {
    const { provider } = await this.load(tenantId);
    const secrets = decryptSecrets(provider?.secretsEncrypted);
    const endpoint = provider?.baseUrl || config.ai.endpoint;
    const apiKey = secrets.apiKey || config.ai.key;
    const model = provider?.model || config.ai.model;
    if (!endpoint || !apiKey || !model || !assertSafeEndpoint(endpoint, config.ai.tenants, tenantId)) {
      throw new ServiceUnavailableException(t('ai.answer.modelDisabled'));
    }
    let status = 'OK';
    try {
      const response = await fetch(`${endpoint.replace(/\/$/, '')}/chat/completions`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${apiKey}` },
        body: JSON.stringify({ model, messages: [{ role: 'user', content: 'ping' }], max_tokens: 1 }),
        signal: AbortSignal.timeout(8000),
      });
      if (!response.ok) status = `HTTP ${response.status}`;
    } catch (error) {
      status = scrub(error instanceof Error ? error.message : 'connection failed').slice(0, 180);
    }
    return withTenant(this.db, tenantId, async tx => {
      const [existing] = await tx.select().from(aiProviderConfig).where(eq(aiProviderConfig.tenantId, tenantId)).limit(1);
      if (existing) {
        await tx.update(aiProviderConfig).set({ lastTestAt: new Date(), lastTestStatus: status })
          .where(eq(aiProviderConfig.id, existing.id));
      }
      await this.audit.record(tx, {
        tenantId, userId, ...meta, action: 'ai.config.test', resourceType: 'ai_provider_config',
        resourceId: existing?.id ?? null, payload: { status },
      });
      return { ok: status === 'OK', status };
    });
  }
}

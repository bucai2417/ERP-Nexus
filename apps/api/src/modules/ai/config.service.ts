import { BadRequestException, ForbiddenException, Inject, Injectable, ServiceUnavailableException } from '@nestjs/common';
import { and, eq, gte, inArray } from 'drizzle-orm';
import type {
  AiAgentConfigInput, AiPromptInput, AiProviderConfigInput, AiToolPolicyBatchInput,
  AiToolPolicyInput, AiToolPolicyResetInput, AiUserPreferenceInput,
} from '@nexus/shared';
import { aiPromptKeys } from '@nexus/shared';
import type { Database } from '../../db/client';
import {
  aiAgentConfig, aiModel, aiModelProvider, aiModelUsageDaily, aiProviderConfig, aiToolPolicy, aiUsageDaily, aiUserPreference, userAccount,
} from '../../db/schema';
import { withTenant } from '../../db/tenant-tx';
import { config } from '../../config';
import { t } from '../../common/i18n';
import { decryptSecrets, encryptSecrets } from '../../common/secret-box';
import { AuditService } from '../platform/audit.service';
import { DATABASE } from '../platform/database.token';
import { scrub } from './agent-model';
import {
  assertSafeEndpoint, modelEndpointProblem, normalizeModelBaseUrl,
} from './endpoint-policy';
import { MODEL_TIMEOUTS, describeModelFailure } from './model-errors';
import {
  DEFAULT_PROMPTS, MAX_PROMPT_LENGTH, PROMPT_PLACEHOLDERS, SAFETY_FOOTER, normalizePromptOverrides,
  type PromptOverrides,
} from './prompt-templates';

export { assertSafeEndpoint, modelEndpointProblem, normalizeModelBaseUrl } from './endpoint-policy';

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
  promptOverrides: PromptOverrides;
  policy: Record<string, { enabled: boolean; requireConfirm: boolean }>;
  streaming: boolean;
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
    if (!permissions.includes('ai:model:use') || !assertSafeEndpoint(endpoint)) {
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
      maxSteps: preference?.maxSteps ?? agent?.maxSteps ?? 0,
      dailyTokenLimit: agent?.dailyTokenLimit ?? 200000,
      autoApproveDanger: preference?.autoApproveDanger ?? false,
      systemPrompt: agent?.systemPrompt ?? null,
      promptOverrides: normalizePromptOverrides(agent?.promptOverrides),
      policy: Object.fromEntries(policies.map(p => [p.toolName, { enabled: p.enabled, requireConfirm: p.requireConfirm }])),
      streaming: preference?.streaming ?? true,
    };
  }

  /** 读取 Agent 护栏、工具策略与个人偏好（不要求外部模型已配置），用于模型管理中台解析后的配置合并。 */
  async runtimeSettings(tenantId: string, userId: string) {
    return withTenant(this.db, tenantId, async tx => {
      const [agent] = await tx.select().from(aiAgentConfig).where(eq(aiAgentConfig.tenantId, tenantId)).limit(1);
      const [preference] = await tx.select().from(aiUserPreference)
        .where(and(eq(aiUserPreference.tenantId, tenantId), eq(aiUserPreference.userId, userId))).limit(1);
      const policies = await tx.select().from(aiToolPolicy).where(eq(aiToolPolicy.tenantId, tenantId));
      return {
        systemPrompt: agent?.systemPrompt ?? null,
        promptOverrides: normalizePromptOverrides(agent?.promptOverrides),
        maxSteps: preference?.maxSteps ?? agent?.maxSteps ?? 0,
        dailyTokenLimit: agent?.dailyTokenLimit ?? 200000,
        autoApproveDanger: preference?.autoApproveDanger ?? false,
        streaming: preference?.streaming ?? true,
        policy: Object.fromEntries(policies.map(p => [p.toolName, { enabled: p.enabled, requireConfirm: p.requireConfirm }])),
      };
    });
  }

  /** 模型管理中台（渠道 + 启用模型 + 密钥 + 安全端点）的可用性摘要。 */
  private async catalogStatus(tenantId: string): Promise<{ ready: boolean; providers: number; models: number; defaultModel: string | null }> {
    return withTenant(this.db, tenantId, async tx => {
      const providers = await tx.select().from(aiModelProvider)
        .where(and(eq(aiModelProvider.tenantId, tenantId), eq(aiModelProvider.enabled, true)));
      const usable = providers.filter(p => assertSafeEndpoint(p.baseUrl)
        && Boolean(decryptSecrets(p.apiKeyEncrypted).apiKey || (p.baseUrl === config.ai.endpoint ? config.ai.key : '')));
      if (!usable.length) return { ready: false, providers: 0, models: 0, defaultModel: null };
      const usableIds = new Set(usable.map(p => p.id));
      const rows = await tx.select().from(aiModel)
        .where(and(eq(aiModel.tenantId, tenantId), eq(aiModel.enabled, true)))
        .orderBy(aiModel.createdAt, aiModel.modelId);
      const models = rows.filter(m => usableIds.has(m.providerId));
      if (!models.length) return { ready: false, providers: 0, models: 0, defaultModel: null };
      const defaultRow = models.find(m => m.isDefault)
        ?? models.find(m => {
          const provider = usable.find(p => p.id === m.providerId);
          return Boolean(provider?.isDefault && provider.model === m.modelId);
        })
        ?? models[0];
      return {
        ready: true,
        providers: new Set(models.map(m => m.providerId)).size,
        models: models.length,
        defaultModel: defaultRow.modelId,
      };
    });
  }

  async view(tenantId: string) {
    const { provider, agent, policies } = await this.load(tenantId);
    const catalog = await this.catalogStatus(tenantId);
    const secrets = decryptSecrets(provider?.secretsEncrypted);
    const effectiveEndpoint = provider?.baseUrl || config.ai.endpoint || '';
    const effectiveModel = provider?.model || config.ai.model || '';
    const effectiveKey = secrets.apiKey || config.ai.key || '';
    const endpointAllowed = assertSafeEndpoint(effectiveEndpoint);
    const legacyReady = Boolean(endpointAllowed && effectiveEndpoint && effectiveModel && effectiveKey);
    const modelReady = legacyReady || catalog.ready;
    const overrides = normalizePromptOverrides(agent?.promptOverrides);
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
        maxSteps: agent?.maxSteps ?? 0,
        dailyTokenLimit: agent?.dailyTokenLimit ?? 200000,
        defaultRagMode: agent?.defaultRagMode ?? 'auto',
        defaultOutputStyle: agent?.defaultOutputStyle ?? 'concise',
        defaultStreaming: agent?.defaultStreaming ?? true,
        defaultMaxRetries: agent?.defaultMaxRetries ?? 2,
      },
      prompts: aiPromptKeys.map(key => ({
        key,
        placeholders: PROMPT_PLACEHOLDERS[key],
        defaultValue: DEFAULT_PROMPTS[key],
        value: overrides[key] ?? DEFAULT_PROMPTS[key],
        customized: Boolean(overrides[key]),
      })),
      safetyFooter: SAFETY_FOOTER,
      policies: policies.map(p => ({
        toolName: p.toolName, enabled: p.enabled, requireConfirm: p.requireConfirm,
      })),
      catalog,
      modelReady,
      blockers: modelReady ? [] : ['MODEL_CATALOG'],
    };
  }

  async updateProvider(tenantId: string, userId: string, input: AiProviderConfigInput, meta: { requestId?: string; clientIp?: string }) {
    return withTenant(this.db, tenantId, async tx => {
      const [existing] = await tx.select().from(aiProviderConfig).where(eq(aiProviderConfig.tenantId, tenantId)).limit(1);
      const baseUrl = normalizeModelBaseUrl(input.baseUrl ?? existing?.baseUrl ?? config.ai.endpoint ?? '');
      const model = input.model ?? existing?.model ?? config.ai.model ?? '';
      if (!baseUrl || !model) throw new BadRequestException('AI 服务地址和模型不能为空');
      const problem = modelEndpointProblem(baseUrl);
      if (problem === 'protocol') throw new ForbiddenException(t('ai.model.endpointProtocolBlocked'));
      if (problem) throw new BadRequestException(t('ai.model.endpointInvalid'));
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
        maxSteps: input.maxSteps ?? existing?.maxSteps ?? 0,
        dailyTokenLimit: input.dailyTokenLimit ?? existing?.dailyTokenLimit ?? 200000,
        defaultRagMode: input.defaultRagMode ?? existing?.defaultRagMode ?? 'auto',
        defaultOutputStyle: input.defaultOutputStyle ?? existing?.defaultOutputStyle ?? 'concise',
        defaultStreaming: input.defaultStreaming ?? existing?.defaultStreaming ?? true,
        defaultMaxRetries: input.defaultMaxRetries ?? existing?.defaultMaxRetries ?? 2,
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

  async updatePrompt(tenantId: string, userId: string, input: AiPromptInput, meta: { requestId?: string; clientIp?: string }) {
    if (input.value !== null && input.value.length > MAX_PROMPT_LENGTH) {
      throw new BadRequestException(t('ai.config.promptTooLong', { max: MAX_PROMPT_LENGTH }));
    }
    return withTenant(this.db, tenantId, async tx => {
      const [existing] = await tx.select().from(aiAgentConfig).where(eq(aiAgentConfig.tenantId, tenantId)).limit(1);
      const current = normalizePromptOverrides(existing?.promptOverrides);
      const next: Record<string, string> = { ...current };
      const trimmed = input.value?.trim() ?? '';
      if (!trimmed || trimmed === DEFAULT_PROMPTS[input.key]) delete next[input.key];
      else next[input.key] = trimmed;
      const values = {
        promptOverrides: next,
        updatedBy: userId, updatedAt: new Date(),
      };
      const [row] = existing
        ? await tx.update(aiAgentConfig).set(values).where(eq(aiAgentConfig.id, existing.id)).returning()
        : await tx.insert(aiAgentConfig).values({ tenantId, ...values }).returning();
      const customized = Boolean(next[input.key]);
      await this.audit.record(tx, {
        tenantId, userId, ...meta, action: 'ai.config.update', resourceType: 'ai_agent_config', resourceId: row!.id,
        payload: { section: 'prompt', key: input.key, customized, length: trimmed.length },
      });
      return {
        ok: true, key: input.key,
        value: customized ? next[input.key] : DEFAULT_PROMPTS[input.key],
        customized,
      };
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

  async updatePolicies(tenantId: string, userId: string, input: AiToolPolicyBatchInput, meta: { requestId?: string; clientIp?: string }) {
    const names = [...new Set(input.toolNames)];
    return withTenant(this.db, tenantId, async tx => {
      const existingRows = await tx.select().from(aiToolPolicy)
        .where(and(eq(aiToolPolicy.tenantId, tenantId), inArray(aiToolPolicy.toolName, names)));
      const existingMap = new Map(existingRows.map(row => [row.toolName, row]));
      const now = new Date();
      for (const toolName of names) {
        const current = existingMap.get(toolName);
        const values = {
          enabled: input.enabled ?? current?.enabled ?? true,
          requireConfirm: input.requireConfirm ?? current?.requireConfirm ?? false,
          updatedBy: userId, updatedAt: now,
        };
        if (current) await tx.update(aiToolPolicy).set(values).where(eq(aiToolPolicy.id, current.id));
        else await tx.insert(aiToolPolicy).values({ tenantId, toolName, ...values });
      }
      await this.audit.record(tx, {
        tenantId, userId, ...meta, action: 'ai.config.update', resourceType: 'ai_tool_policy', resourceId: null,
        payload: {
          section: 'policy-batch', toolNames: names, enabled: input.enabled, requireConfirm: input.requireConfirm,
        },
      });
      return { ok: true, updated: names.length };
    });
  }

  async resetPolicies(tenantId: string, userId: string, input: AiToolPolicyResetInput, meta: { requestId?: string; clientIp?: string }) {
    const names = input.toolNames?.length ? [...new Set(input.toolNames)] : null;
    return withTenant(this.db, tenantId, async tx => {
      const conds = [eq(aiToolPolicy.tenantId, tenantId)];
      if (names) conds.push(inArray(aiToolPolicy.toolName, names));
      const deleted = await tx.delete(aiToolPolicy).where(and(...conds)).returning();
      await this.audit.record(tx, {
        tenantId, userId, ...meta, action: 'ai.config.update', resourceType: 'ai_tool_policy', resourceId: null,
        payload: { section: 'policy-reset', toolNames: names ?? 'all', count: deleted.length },
      });
      return { ok: true, reset: deleted.length };
    });
  }

  /** AI 用量统计：管理员看全租户，普通用户仅看本人；按日与按用户聚合，配额沿用租户每日 token 上限。 */
  async usage(tenantId: string, userId: string, permissions: string[], daysRaw?: string | number, filterUserIdRaw?: string) {
    const parsed = Number(daysRaw);
    const days = Number.isFinite(parsed) && parsed > 0 ? Math.min(Math.max(Math.floor(parsed), 1), 90) : 7;
    const canManage = permissions.includes('ai:config:manage');
    const filterUserId = canManage && typeof filterUserIdRaw === 'string'
      && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(filterUserIdRaw)
      ? filterUserIdRaw : null;
    const now = new Date();
    const today = now.toISOString().slice(0, 10);
    const dates: string[] = [];
    for (let i = days - 1; i >= 0; i -= 1) {
      dates.push(new Date(now.getTime() - i * 86400000).toISOString().slice(0, 10));
    }
    const fromDate = dates[0];
    return withTenant(this.db, tenantId, async tx => {
      const conds: any[] = [eq(aiUsageDaily.tenantId, tenantId), gte(aiUsageDaily.usageDate, fromDate)];
      if (!canManage) conds.push(eq(aiUsageDaily.userId, userId));
      else if (filterUserId) conds.push(eq(aiUsageDaily.userId, filterUserId));
      const rows = await tx.select().from(aiUsageDaily).where(and(...conds));
      const [agent] = await tx.select({ dailyTokenLimit: aiAgentConfig.dailyTokenLimit }).from(aiAgentConfig)
        .where(eq(aiAgentConfig.tenantId, tenantId)).limit(1);
      const dailyTokenLimit = agent?.dailyTokenLimit ?? 200000;
      const dayMap = new Map(dates.map((date) => [date, { date, inputTokens: 0, outputTokens: 0, totalTokens: 0, requests: 0 }]));
      const userMap = new Map<string, { userId: string; inputTokens: number; outputTokens: number; totalTokens: number; requests: number; todayTokens: number }>();
      let inputTokens = 0;
      let outputTokens = 0;
      let requests = 0;
      for (const row of rows) {
        const rowTotal = row.inputTokens + row.outputTokens;
        const day = dayMap.get(row.usageDate);
        if (day) {
          day.inputTokens += row.inputTokens;
          day.outputTokens += row.outputTokens;
          day.totalTokens += rowTotal;
          day.requests += row.requestCount;
        }
        inputTokens += row.inputTokens;
        outputTokens += row.outputTokens;
        requests += row.requestCount;
        const entry = userMap.get(row.userId)
          ?? { userId: row.userId, inputTokens: 0, outputTokens: 0, totalTokens: 0, requests: 0, todayTokens: 0 };
        entry.inputTokens += row.inputTokens;
        entry.outputTokens += row.outputTokens;
        entry.totalTokens += rowTotal;
        entry.requests += row.requestCount;
        if (row.usageDate === today) entry.todayTokens += rowTotal;
        userMap.set(row.userId, entry);
      }
      const userIds = [...userMap.keys()];
      const accounts = userIds.length
        ? await tx.select({ id: userAccount.id, loginName: userAccount.loginName, displayName: userAccount.displayName })
          .from(userAccount).where(inArray(userAccount.id, userIds))
        : [];
      const accountMap = new Map(accounts.map((account) => [account.id, account]));
      const byUser = [...userMap.values()]
        .map((entry) => ({
          ...entry,
          loginName: accountMap.get(entry.userId)?.loginName ?? '',
          displayName: accountMap.get(entry.userId)?.displayName ?? '',
        }))
        .sort((a, b) => b.totalTokens - a.totalTokens || b.requests - a.requests || a.userId.localeCompare(b.userId));
      const byDate = dates.map((date) => dayMap.get(date)!);
      const modelConds: any[] = [eq(aiModelUsageDaily.tenantId, tenantId), gte(aiModelUsageDaily.usageDate, fromDate)];
      if (!canManage) modelConds.push(eq(aiModelUsageDaily.userId, userId));
      else if (filterUserId) modelConds.push(eq(aiModelUsageDaily.userId, filterUserId));
      const modelRows = await tx.select().from(aiModelUsageDaily).where(and(...modelConds));
      const modelMap = new Map<string, {
        providerId: string | null; providerName: string; model: string;
        inputTokens: number; outputTokens: number; totalTokens: number; requests: number; costMicros: number;
      }>();
      let costMicros = 0;
      for (const row of modelRows) {
        const key = `${row.providerKey}::${row.model}`;
        const entry = modelMap.get(key) ?? {
          providerId: row.providerId,
          providerName: row.providerName || (row.providerId ? '' : 'env'),
          model: row.model,
          inputTokens: 0, outputTokens: 0, totalTokens: 0, requests: 0, costMicros: 0,
        };
        entry.inputTokens += row.inputTokens;
        entry.outputTokens += row.outputTokens;
        entry.totalTokens += row.inputTokens + row.outputTokens;
        entry.requests += row.requestCount;
        entry.costMicros += row.costMicros;
        if (row.providerName && !entry.providerName) entry.providerName = row.providerName;
        modelMap.set(key, entry);
        costMicros += row.costMicros;
      }
      const byModel = [...modelMap.values()]
        .sort((a, b) => b.totalTokens - a.totalTokens || b.costMicros - a.costMicros || a.model.localeCompare(b.model));
      const todayTokens = byDate[byDate.length - 1]?.totalTokens ?? 0;
      const ratio = dailyTokenLimit > 0 ? todayTokens / dailyTokenLimit : 0;
      const level = todayTokens >= dailyTokenLimit ? 'exceeded'
        : ratio >= 0.95 ? 'critical' : ratio >= 0.8 ? 'warning' : 'ok';
      let users: { userId: string; loginName: string; displayName: string }[] = [];
      if (canManage) {
        const userRows = await tx.selectDistinct({ userId: aiUsageDaily.userId }).from(aiUsageDaily)
          .where(and(eq(aiUsageDaily.tenantId, tenantId), gte(aiUsageDaily.usageDate, fromDate)));
        const ids = userRows.map(row => row.userId);
        const userAccounts = ids.length
          ? await tx.select({ id: userAccount.id, loginName: userAccount.loginName, displayName: userAccount.displayName })
            .from(userAccount).where(inArray(userAccount.id, ids))
          : [];
        const userAccountMap = new Map(userAccounts.map(account => [account.id, account]));
        users = ids.map(id => ({
          userId: id,
          loginName: userAccountMap.get(id)?.loginName ?? '',
          displayName: userAccountMap.get(id)?.displayName ?? '',
        })).sort((a, b) => (a.displayName || a.loginName).localeCompare(b.displayName || b.loginName)
          || a.userId.localeCompare(b.userId));
      }
      return {
        scope: canManage ? 'tenant' : 'self',
        days,
        dailyTokenLimit,
        filterUserId,
        users,
        totals: { inputTokens, outputTokens, totalTokens: inputTokens + outputTokens, requests },
        today: byDate[byDate.length - 1],
        byDate,
        byUser,
        byModel,
        costMicros,
        quota: {
          limit: dailyTokenLimit,
          used: todayTokens,
          remaining: Math.max(0, dailyTokenLimit - todayTokens),
          ratio: Number(ratio.toFixed(4)),
          level,
        },
      };
    });
  }

  async preferences(tenantId: string, userId: string) {
    return withTenant(this.db, tenantId, async tx => {
      const [row] = await tx.select().from(aiUserPreference)
        .where(and(eq(aiUserPreference.tenantId, tenantId), eq(aiUserPreference.userId, userId))).limit(1);
      return {
        model: row?.model ?? null,
        maxSteps: row?.maxSteps ?? null,
        streaming: row?.streaming ?? true,
        autoApproveDanger: row?.autoApproveDanger ?? false,
      };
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
        autoApproveDanger: input.autoApproveDanger ?? existing?.autoApproveDanger ?? false,
        updatedAt: new Date(),
      };
      const [row] = existing
        ? await tx.update(aiUserPreference).set(values).where(eq(aiUserPreference.id, existing.id)).returning()
        : await tx.insert(aiUserPreference).values({ tenantId, userId, ...values }).returning();
      return {
        model: row!.model,
        maxSteps: row!.maxSteps,
        streaming: row!.streaming,
        autoApproveDanger: row!.autoApproveDanger,
      };
    });
  }

  async testProvider(tenantId: string, userId: string, meta: { requestId?: string; clientIp?: string }) {
    const { provider } = await this.load(tenantId);
    const secrets = decryptSecrets(provider?.secretsEncrypted);
    const endpoint = provider?.baseUrl || config.ai.endpoint;
    const apiKey = secrets.apiKey || config.ai.key;
    const model = provider?.model || config.ai.model;
    if (!endpoint || !apiKey || !model || !assertSafeEndpoint(endpoint)) {
      throw new ServiceUnavailableException(t('ai.answer.modelDisabled'));
    }
    let status = 'OK';
    try {
      const response = await fetch(`${endpoint.replace(/\/$/, '')}/chat/completions`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${apiKey}` },
        body: JSON.stringify({ model, messages: [{ role: 'user', content: 'ping' }], max_tokens: 16 }),
        signal: AbortSignal.timeout(MODEL_TIMEOUTS.testMs),
      });
      if (!response.ok) status = `HTTP ${response.status}`;
    } catch (error) {
      status = scrub(describeModelFailure(error, MODEL_TIMEOUTS.testMs).message).slice(0, 180);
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

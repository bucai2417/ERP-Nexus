import { BadRequestException, ForbiddenException, Inject, Injectable, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { and, eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { PERMISSIONS as P } from '@nexus/shared';
import type { Database } from '../../../db/client';
import { aiModel, aiModelProvider, aiProviderConfig, aiUserPreference } from '../../../db/schema';
import { withTenant } from '../../../db/tenant-tx';
import { config } from '../../../config';
import { t } from '../../../common/i18n';
import { decryptSecrets, encryptSecrets } from '../../../common/secret-box';
import { AuditService } from '../../platform/audit.service';
import { DATABASE } from '../../platform/database.token';
import { scrub } from '../agent-model';
import {
  assertSafeEndpoint, modelEndpointProblem, normalizeModelBaseUrl,
} from '../config.service';
import { MODEL_TIMEOUTS, describeModelFailure } from '../model-errors';

export const modelProviderSchema = z.object({
  name: z.string().trim().min(1).max(120),
  baseUrl: z.string().trim().min(1).max(500),
  model: z.string().trim().min(1).max(200).optional(),
  apiKey: z.string().max(500).optional(),
  contextWindow: z.number().int().min(2048).max(2000000).optional(),
  temperature: z.string().trim().regex(/^(?:0(?:\.\d{1,2})?|1(?:\.0{1,2})?)$/).optional(),
  maxTokens: z.number().int().min(100).max(16000).optional(),
  isDefault: z.boolean().optional(),
  enabled: z.boolean().optional(),
}).strict();

export const modelProviderUpdateSchema = modelProviderSchema.partial().strict();

export const modelTestSchema = z.object({
  model: z.string().trim().min(1).max(200).optional(),
}).strict();

export const modelPricePattern = /^\d{1,8}(?:\.\d{1,4})?$/;

export const modelCreateSchema = z.object({
  modelId: z.string().trim().min(1).max(200),
  displayName: z.string().trim().min(1).max(200).optional(),
  enabled: z.boolean().optional(),
  isDefault: z.boolean().optional(),
  contextWindow: z.number().int().min(2048).max(2000000).optional(),
  inputPrice: z.string().trim().regex(modelPricePattern).optional(),
  outputPrice: z.string().trim().regex(modelPricePattern).optional(),
}).strict();

export const modelUpdateSchema = z.object({
  enabled: z.boolean().optional(),
  isDefault: z.boolean().optional(),
  displayName: z.string().trim().min(1).max(200).nullable().optional(),
  contextWindow: z.number().int().min(2048).max(2000000).nullable().optional(),
  inputPrice: z.string().trim().regex(modelPricePattern).nullable().optional(),
  outputPrice: z.string().trim().regex(modelPricePattern).nullable().optional(),
}).strict();

export interface ResolvedModel {
  source: 'conversation' | 'preference' | 'tenant' | 'env';
  providerId: string | null;
  name: string;
  displayName: string | null;
  endpoint: string;
  model: string;
  apiKey: string;
  temperature: number;
  maxTokens: number;
  contextWindow: number;
  inputPrice: string;
  outputPrice: string;
}

export interface ModelActor {
  tenantId: string;
  userId: string;
  permissions: string[];
}

type ProviderRow = typeof aiModelProvider.$inferSelect;
type ModelRow = typeof aiModel.$inferSelect;

function modelItem(row: ModelRow) {
  return {
    id: row.id,
    modelId: row.modelId,
    displayName: row.displayName,
    source: row.source,
    enabled: row.enabled,
    isDefault: row.isDefault,
    contextWindow: row.contextWindow,
    inputPrice: row.inputPrice ?? '0',
    outputPrice: row.outputPrice ?? '0',
  };
}

function extractModelIds(payload: unknown): string[] {
  const candidate = payload as { data?: unknown; models?: unknown } | unknown[] | null;
  const list = Array.isArray(candidate)
    ? candidate
    : candidate && Array.isArray(candidate.data)
      ? candidate.data
      : candidate && Array.isArray(candidate.models)
        ? candidate.models
        : [];
  const ids = new Set<string>();
  for (const item of list.slice(0, 1000)) {
    const raw = typeof item === 'string'
      ? item
      : item && typeof item === 'object'
        ? ((item as { id?: unknown }).id ?? (item as { name?: unknown }).name ?? (item as { model?: unknown }).model)
        : undefined;
    if (typeof raw !== 'string') continue;
    const value = raw.trim();
    if (!value || value.length > 200 || Array.from(value).some(ch => ch.charCodeAt(0) < 32)) continue;
    ids.add(value);
    if (ids.size >= 500) break;
  }
  return [...ids].sort((a, b) => a.localeCompare(b));
}

@Injectable()
export class ModelRegistryService {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    private readonly audit: AuditService,
  ) {}

  private scoped<T>(actor: ModelActor, fn: (tx: Database) => Promise<T>) {
    return withTenant(this.db, actor.tenantId, async tx => {
      await tx.execute(sql`select set_config('app.user_id', ${actor.userId}, true)`);
      return fn(tx);
    });
  }

  private assertManager(actor: ModelActor) {
    if (!actor.permissions.includes(P.AI_CONFIG_MANAGE)) throw new ForbiddenException(t('ai.answer.noToolPermission'));
  }

  private assertEndpoint(baseUrl: string) {
    const problem = modelEndpointProblem(baseUrl);
    if (!problem) return;
    if (problem === 'protocol') throw new ForbiddenException(t('ai.model.endpointProtocolBlocked'));
    throw new BadRequestException(t('ai.model.endpointInvalid'));
  }

  private async clearDefaults(tx: Database, tenantId: string) {
    await tx.update(aiModel).set({ isDefault: false }).where(eq(aiModel.tenantId, tenantId));
    await tx.update(aiModelProvider).set({ isDefault: false }).where(eq(aiModelProvider.tenantId, tenantId));
  }

  private async makeDefault(tx: Database, tenantId: string, providerId: string, model: ModelRow) {
    await this.clearDefaults(tx, tenantId);
    await tx.update(aiModel)
      .set({ isDefault: true, enabled: true, updatedAt: new Date() })
      .where(eq(aiModel.id, model.id));
    await tx.update(aiModelProvider)
      .set({ isDefault: true, model: model.modelId, updatedAt: new Date() })
      .where(eq(aiModelProvider.id, providerId));
  }

  private async findProvider(tx: Database, tenantId: string, id: string) {
    const [row] = await tx.select().from(aiModelProvider)
      .where(and(eq(aiModelProvider.tenantId, tenantId), eq(aiModelProvider.id, id))).limit(1);
    if (!row) throw new NotFoundException(t('ai.model.notFound'));
    return row;
  }

  async list(actor: ModelActor) {
    return this.scoped(actor, async tx => {
      const rows = await tx.select().from(aiModelProvider)
        .where(eq(aiModelProvider.tenantId, actor.tenantId)).orderBy(aiModelProvider.name);
      const modelRows = await tx.select().from(aiModel)
        .where(eq(aiModel.tenantId, actor.tenantId)).orderBy(aiModel.createdAt, aiModel.modelId);
      const byProvider = new Map<string, ModelRow[]>();
      for (const row of modelRows) {
        const bucket = byProvider.get(row.providerId) ?? [];
        bucket.push(row);
        byProvider.set(row.providerId, bucket);
      }
      const envConfigured = Boolean(config.ai.endpoint && config.ai.model && config.ai.key);
      const canSeeKeys = actor.permissions.includes(P.AI_CONFIG_MANAGE);
      return {
        items: rows.map(r => ({
          id: r.id, name: r.name, baseUrl: r.baseUrl, model: r.model,
          contextWindow: r.contextWindow, temperature: r.temperature, maxTokens: r.maxTokens,
          isDefault: r.isDefault, enabled: r.enabled, hasKey: Boolean(r.apiKeyEncrypted),
          ...(canSeeKeys ? { configuredSecrets: r.apiKeyEncrypted ? ['apiKey'] : [] } : {}),
          models: (byProvider.get(r.id) ?? []).map(modelItem),
          modelsSyncedAt: r.modelsSyncedAt?.toISOString() ?? null,
          modelsSyncStatus: r.modelsSyncStatus,
          lastTestAt: r.lastTestAt?.toISOString() ?? null, lastTestStatus: r.lastTestStatus,
        })),
        envFallback: envConfigured ? { name: 'env', model: config.ai.model, endpoint: config.ai.endpoint } : null,
      };
    });
  }

  async create(actor: ModelActor, input: z.infer<typeof modelProviderSchema>) {
    this.assertManager(actor);
    const baseUrl = normalizeModelBaseUrl(input.baseUrl);
    this.assertEndpoint(baseUrl);
    const initialModel = input.model?.trim() ?? '';
    const makeDefault = Boolean(input.isDefault && initialModel);
    return this.scoped(actor, async tx => {
      const [dup] = await tx.select({ id: aiModelProvider.id }).from(aiModelProvider)
        .where(and(eq(aiModelProvider.tenantId, actor.tenantId), eq(aiModelProvider.name, input.name))).limit(1);
      if (dup) throw new BadRequestException(t('ai.model.nameExists'));
      if (makeDefault) await this.clearDefaults(tx, actor.tenantId);
      const [row] = await tx.insert(aiModelProvider).values({
        tenantId: actor.tenantId, name: input.name, baseUrl, model: initialModel,
        apiKeyEncrypted: input.apiKey ? encryptSecrets({ apiKey: input.apiKey }) : null,
        contextWindow: input.contextWindow ?? 32768, temperature: input.temperature ?? '0',
        maxTokens: input.maxTokens ?? 2048, isDefault: makeDefault,
        enabled: input.enabled ?? true, createdBy: actor.userId,
      }).returning();
      if (initialModel) {
        await tx.insert(aiModel).values({
          tenantId: actor.tenantId, providerId: row!.id, modelId: initialModel,
          source: 'manual', enabled: true, isDefault: makeDefault,
        });
      }
      await this.audit.record(tx, {
        tenantId: actor.tenantId, userId: actor.userId, action: 'ai.model.create',
        resourceType: 'ai_model_provider', resourceId: row!.id,
        payload: { name: input.name, baseUrl, model: initialModel || null, secretKeys: input.apiKey ? ['apiKey'] : [] },
      });
      return { id: row!.id, name: row!.name };
    });
  }

  async update(actor: ModelActor, id: string, input: z.infer<typeof modelProviderUpdateSchema>) {
    this.assertManager(actor);
    return this.scoped(actor, async tx => {
      const existing = await this.findProvider(tx, actor.tenantId, id);
      const baseUrl = normalizeModelBaseUrl(input.baseUrl ?? existing.baseUrl);
      this.assertEndpoint(baseUrl);
      const secrets = decryptSecrets(existing.apiKeyEncrypted);
      if (input.apiKey) secrets.apiKey = input.apiKey;
      const nextModel = input.model?.trim() || existing.model;
      if (input.model && nextModel) {
        const [rowForModel] = await tx.select().from(aiModel)
          .where(and(eq(aiModel.tenantId, actor.tenantId), eq(aiModel.providerId, id), eq(aiModel.modelId, nextModel))).limit(1);
        if (!rowForModel) {
          await tx.insert(aiModel).values({
            tenantId: actor.tenantId, providerId: id, modelId: nextModel,
            source: 'manual', enabled: true, isDefault: false,
          });
        }
      }
      const shouldDefault = input.isDefault ?? existing.isDefault;
      const [row] = await tx.update(aiModelProvider).set({
        name: input.name ?? existing.name, baseUrl, model: nextModel,
        apiKeyEncrypted: Object.keys(secrets).length ? encryptSecrets(secrets) : existing.apiKeyEncrypted,
        contextWindow: input.contextWindow ?? existing.contextWindow,
        temperature: input.temperature ?? existing.temperature,
        maxTokens: input.maxTokens ?? existing.maxTokens,
        isDefault: shouldDefault,
        enabled: input.enabled ?? existing.enabled, updatedAt: new Date(),
      }).where(eq(aiModelProvider.id, id)).returning();
      if (shouldDefault && nextModel) {
        const [target] = await tx.select().from(aiModel)
          .where(and(eq(aiModel.tenantId, actor.tenantId), eq(aiModel.providerId, id), eq(aiModel.modelId, nextModel))).limit(1);
        if (target) await this.makeDefault(tx, actor.tenantId, id, target);
      } else if (input.isDefault === false) {
        await tx.update(aiModel).set({ isDefault: false })
          .where(and(eq(aiModel.tenantId, actor.tenantId), eq(aiModel.providerId, id)));
      }
      await this.audit.record(tx, {
        tenantId: actor.tenantId, userId: actor.userId, action: 'ai.model.update',
        resourceType: 'ai_model_provider', resourceId: id,
        payload: { name: row!.name, model: row!.model, enabled: row!.enabled, secretKeys: input.apiKey ? ['apiKey'] : [] },
      });
      return { id: row!.id, name: row!.name };
    });
  }

  async remove(actor: ModelActor, id: string) {
    this.assertManager(actor);
    return this.scoped(actor, async tx => {
      const [deleted] = await tx.delete(aiModelProvider)
        .where(and(eq(aiModelProvider.tenantId, actor.tenantId), eq(aiModelProvider.id, id))).returning();
      if (!deleted) throw new NotFoundException(t('ai.model.notFound'));
      await this.audit.record(tx, {
        tenantId: actor.tenantId, userId: actor.userId, action: 'ai.model.delete',
        resourceType: 'ai_model_provider', resourceId: id, payload: { name: deleted.name },
      });
      return { ok: true };
    });
  }

  async test(actor: ModelActor, id: string, input?: z.infer<typeof modelTestSchema>) {
    this.assertManager(actor);
    const target = await this.scoped(actor, async tx => {
      const provider = await this.findProvider(tx, actor.tenantId, id);
      const rows = await tx.select().from(aiModel)
        .where(and(eq(aiModel.tenantId, actor.tenantId), eq(aiModel.providerId, id)))
        .orderBy(aiModel.createdAt, aiModel.modelId);
      let modelId: string;
      if (input?.model) {
        const hit = rows.find(r => r.modelId === input.model);
        if (!hit) throw new BadRequestException(t('ai.model.itemNotFound'));
        modelId = hit.modelId;
      } else {
        modelId = rows.find(r => r.isDefault)?.modelId ?? rows.find(r => r.enabled)?.modelId ?? rows[0]?.modelId ?? provider.model ?? '';
      }
      if (!modelId) throw new BadRequestException(t('ai.model.noModel'));
      return { provider, modelId };
    });
    const { provider, modelId } = target;
    const secrets = decryptSecrets(provider.apiKeyEncrypted);
    const apiKey = secrets.apiKey || (provider.baseUrl === config.ai.endpoint ? config.ai.key : '');
    if (!apiKey || !assertSafeEndpoint(provider.baseUrl)) {
      throw new ServiceUnavailableException(t('ai.answer.modelDisabled'));
    }
    let status = 'OK';
    try {
      const response = await fetch(`${provider.baseUrl.replace(/\/+$/, '')}/chat/completions`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${apiKey}` },
        body: JSON.stringify({ model: modelId, messages: [{ role: 'user', content: 'ping' }], max_tokens: 16 }),
        signal: AbortSignal.timeout(MODEL_TIMEOUTS.testMs),
        redirect: 'error',
      });
      if (!response.ok) status = `HTTP ${response.status}`;
    } catch (error) {
      status = scrub(describeModelFailure(error, MODEL_TIMEOUTS.testMs).message).slice(0, 180);
    }
    return this.scoped(actor, async tx => {
      await tx.update(aiModelProvider).set({ lastTestAt: new Date(), lastTestStatus: status })
        .where(eq(aiModelProvider.id, id));
      await this.audit.record(tx, {
        tenantId: actor.tenantId, userId: actor.userId, action: 'ai.model.test',
        resourceType: 'ai_model_provider', resourceId: id, payload: { status, model: modelId },
      });
      return { ok: status === 'OK', status, model: modelId };
    });
  }

  async discover(actor: ModelActor, id: string) {
    this.assertManager(actor);
    const provider = await this.scoped(actor, tx => this.findProvider(tx, actor.tenantId, id));
    const secrets = decryptSecrets(provider.apiKeyEncrypted);
    const apiKey = secrets.apiKey || (provider.baseUrl === config.ai.endpoint ? config.ai.key : '');
    if (!apiKey || !assertSafeEndpoint(provider.baseUrl)) {
      throw new ServiceUnavailableException(t('ai.answer.modelDisabled'));
    }
    let status = 'OK';
    let remote: string[] = [];
    try {
      const response = await fetch(`${provider.baseUrl.replace(/\/+$/, '')}/models`, {
        method: 'GET',
        headers: { accept: 'application/json', authorization: `Bearer ${apiKey}` },
        signal: AbortSignal.timeout(MODEL_TIMEOUTS.discoverMs),
        redirect: 'error',
      });
      if (!response.ok) {
        status = `HTTP ${response.status}`;
      } else {
        const text = (await response.text()).slice(0, 262144);
        remote = extractModelIds(JSON.parse(text) as unknown);
      }
    } catch (error) {
      status = scrub(describeModelFailure(error, MODEL_TIMEOUTS.discoverMs).message).slice(0, 180);
    }
    return this.scoped(actor, async tx => {
      await this.findProvider(tx, actor.tenantId, id);
      const existing = await tx.select().from(aiModel)
        .where(and(eq(aiModel.tenantId, actor.tenantId), eq(aiModel.providerId, id)));
      const known = new Set(existing.map(m => m.modelId));
      let added = 0;
      if (status === 'OK') {
        for (const modelId of remote) {
          if (known.has(modelId)) continue;
          known.add(modelId);
          await tx.insert(aiModel).values({
            tenantId: actor.tenantId, providerId: id, modelId,
            source: 'discovered', enabled: false, isDefault: false,
          });
          added += 1;
        }
      }
      const syncedAt = new Date();
      await tx.update(aiModelProvider)
        .set({ modelsSyncedAt: syncedAt, modelsSyncStatus: status.slice(0, 200), updatedAt: syncedAt })
        .where(eq(aiModelProvider.id, id));
      await this.audit.record(tx, {
        tenantId: actor.tenantId, userId: actor.userId, action: 'ai.model.discover',
        resourceType: 'ai_model_provider', resourceId: id,
        payload: { ok: status === 'OK', status, discovered: remote.length, added },
      });
      return {
        ok: status === 'OK', status, discovered: remote.length, added,
        total: existing.length + added, syncedAt: syncedAt.toISOString(),
      };
    });
  }

  async addModel(actor: ModelActor, providerId: string, input: z.infer<typeof modelCreateSchema>) {
    this.assertManager(actor);
    return this.scoped(actor, async tx => {
      await this.findProvider(tx, actor.tenantId, providerId);
      const [dup] = await tx.select({ id: aiModel.id }).from(aiModel)
        .where(and(eq(aiModel.tenantId, actor.tenantId), eq(aiModel.providerId, providerId), eq(aiModel.modelId, input.modelId))).limit(1);
      if (dup) throw new BadRequestException(t('ai.model.exists'));
      const wantDefault = input.isDefault === true;
      const [row] = await tx.insert(aiModel).values({
        tenantId: actor.tenantId, providerId, modelId: input.modelId,
        displayName: input.displayName ?? null, source: 'manual',
        enabled: wantDefault ? true : (input.enabled ?? true), isDefault: false,
        contextWindow: input.contextWindow ?? null,
        inputPrice: input.inputPrice ?? '0', outputPrice: input.outputPrice ?? '0',
      }).returning();
      if (wantDefault) await this.makeDefault(tx, actor.tenantId, providerId, row!);
      await this.audit.record(tx, {
        tenantId: actor.tenantId, userId: actor.userId, action: 'ai.model.item.create',
        resourceType: 'ai_model_provider', resourceId: providerId,
        payload: { modelId: input.modelId, enabled: wantDefault ? true : (input.enabled ?? true), isDefault: wantDefault },
      });
      const [fresh] = await tx.select().from(aiModel).where(eq(aiModel.id, row!.id));
      return modelItem(fresh!);
    });
  }

  async updateModel(actor: ModelActor, providerId: string, modelRowId: string, input: z.infer<typeof modelUpdateSchema>) {
    this.assertManager(actor);
    return this.scoped(actor, async tx => {
      const provider = await this.findProvider(tx, actor.tenantId, providerId);
      const [row] = await tx.select().from(aiModel)
        .where(and(eq(aiModel.tenantId, actor.tenantId), eq(aiModel.providerId, providerId), eq(aiModel.id, modelRowId))).limit(1);
      if (!row) throw new NotFoundException(t('ai.model.itemNotFound'));
      const clearDefault = input.isDefault === false || (input.enabled === false && row.isDefault);
      const makeDefault = input.isDefault === true;
      await tx.update(aiModel).set({
        enabled: makeDefault ? true : (input.enabled ?? row.enabled),
        displayName: input.displayName === undefined ? row.displayName : input.displayName,
        contextWindow: input.contextWindow === undefined ? row.contextWindow : input.contextWindow,
        inputPrice: input.inputPrice === undefined ? row.inputPrice : (input.inputPrice ?? '0'),
        outputPrice: input.outputPrice === undefined ? row.outputPrice : (input.outputPrice ?? '0'),
        isDefault: makeDefault ? true : clearDefault ? false : row.isDefault,
        updatedAt: new Date(),
      }).where(eq(aiModel.id, row.id));
      if (makeDefault) {
        await this.makeDefault(tx, actor.tenantId, providerId, row);
      } else if (clearDefault && row.isDefault && provider.isDefault && provider.model === row.modelId) {
        await tx.update(aiModelProvider).set({ isDefault: false, updatedAt: new Date() })
          .where(eq(aiModelProvider.id, providerId));
      }
      await this.audit.record(tx, {
        tenantId: actor.tenantId, userId: actor.userId, action: 'ai.model.item.update',
        resourceType: 'ai_model_provider', resourceId: providerId,
        payload: {
          modelId: row.modelId, enabled: makeDefault ? true : (input.enabled ?? row.enabled),
          isDefault: makeDefault ? true : clearDefault ? false : row.isDefault, fields: Object.keys(input),
        },
      });
      const [fresh] = await tx.select().from(aiModel).where(eq(aiModel.id, row.id));
      return modelItem(fresh!);
    });
  }

  async removeModel(actor: ModelActor, providerId: string, modelRowId: string) {
    this.assertManager(actor);
    return this.scoped(actor, async tx => {
      const provider = await this.findProvider(tx, actor.tenantId, providerId);
      const [row] = await tx.select().from(aiModel)
        .where(and(eq(aiModel.tenantId, actor.tenantId), eq(aiModel.providerId, providerId), eq(aiModel.id, modelRowId))).limit(1);
      if (!row) throw new NotFoundException(t('ai.model.itemNotFound'));
      await tx.delete(aiModel).where(eq(aiModel.id, row.id));
      const remaining = await tx.select().from(aiModel)
        .where(and(eq(aiModel.tenantId, actor.tenantId), eq(aiModel.providerId, providerId)))
        .orderBy(aiModel.createdAt, aiModel.modelId);
      const nextModel = remaining.find(m => m.isDefault)?.modelId
        ?? remaining.find(m => m.enabled)?.modelId ?? remaining[0]?.modelId ?? '';
      await tx.update(aiModelProvider).set({
        ...(row.isDefault ? { isDefault: false } : {}),
        ...(provider.model === row.modelId ? { model: nextModel } : {}),
        updatedAt: new Date(),
      }).where(eq(aiModelProvider.id, providerId));
      await this.audit.record(tx, {
        tenantId: actor.tenantId, userId: actor.userId, action: 'ai.model.item.delete',
        resourceType: 'ai_model_provider', resourceId: providerId, payload: { modelId: row.modelId },
      });
      return { ok: true };
    });
  }

  /**
   * 解析本轮可用模型：会话指定 > 用户偏好 > 租户默认模型 > 环境变量。
   * 只会选中渠道内已启用且渠道已启用的模型；被停用/删除的模型自动回退。
   * 返回 null 表示当前租户未启用任何外部模型（调用方应降级为纯本地检索模式）。
   */
  async resolve(actor: ModelActor, requested?: { providerId?: string | null; model?: string | null }): Promise<ResolvedModel | null> {
    if (!actor.permissions.includes(P.AI_MODEL_USE)) return null;
    return this.scoped(actor, async tx => {
      const providers = await tx.select().from(aiModelProvider)
        .where(and(eq(aiModelProvider.tenantId, actor.tenantId), eq(aiModelProvider.enabled, true)));
      const usable = providers.filter(r => assertSafeEndpoint(r.baseUrl));
      const modelRows = await tx.select().from(aiModel)
        .where(and(eq(aiModel.tenantId, actor.tenantId), eq(aiModel.enabled, true)))
        .orderBy(aiModel.createdAt, aiModel.modelId);
      type Candidate = { provider: ProviderRow; model: ModelRow; apiKey: string };
      const candidates: Candidate[] = [];
      for (const provider of usable) {
        const secrets = decryptSecrets(provider.apiKeyEncrypted);
        const apiKey = secrets.apiKey || (provider.baseUrl === config.ai.endpoint ? config.ai.key : '');
        if (!apiKey) continue;
        for (const model of modelRows) {
          if (model.providerId === provider.id) candidates.push({ provider, model, apiKey });
        }
      }
      const [pref] = await tx.select().from(aiUserPreference)
        .where(and(eq(aiUserPreference.tenantId, actor.tenantId), eq(aiUserPreference.userId, actor.userId))).limit(1);
      const forProvider = (providerId: string, preferredModel?: string | null) => {
        const list = candidates.filter(c => c.provider.id === providerId);
        if (!list.length) return undefined;
        return (preferredModel ? list.find(c => c.model.modelId === preferredModel) : undefined)
          ?? list.find(c => c.model.isDefault) ?? list[0];
      };
      const pick = (source: ResolvedModel['source'], c: Candidate): ResolvedModel => ({
        source, providerId: c.provider.id, name: c.provider.name, displayName: c.model.displayName,
        endpoint: c.provider.baseUrl,
        model: c.model.modelId, apiKey: c.apiKey, temperature: Number(c.provider.temperature),
        maxTokens: c.provider.maxTokens, contextWindow: c.model.contextWindow ?? c.provider.contextWindow,
        inputPrice: c.model.inputPrice ?? '0', outputPrice: c.model.outputPrice ?? '0',
      });
      if (requested?.providerId) {
        const provider = usable.find(r => r.id === requested.providerId);
        if (!provider) throw new BadRequestException(t('ai.model.notFound'));
        const candidate = forProvider(requested.providerId, requested.model);
        if (candidate) return pick('conversation', candidate);
      }
      if (requested?.model) {
        const candidate = candidates.find(c => c.model.modelId === requested.model)
          ?? (() => {
            const list = candidates.filter(c => c.provider.name === requested.model);
            return list.find(c => c.model.isDefault) ?? list[0];
          })();
        if (candidate) return pick('conversation', candidate);
      }
      if (pref?.providerId || pref?.model) {
        let candidate: Candidate | undefined;
        if (pref.providerId && pref.model) {
          // 偏好同时指定渠道与模型时必须精确命中；被停用/删除则回退租户默认，避免把同渠道其他模型误标为偏好
          candidate = candidates.find(c => c.provider.id === pref.providerId && c.model.modelId === pref.model);
        } else if (pref.providerId) {
          candidate = forProvider(pref.providerId);
        } else if (pref.model) {
          candidate = candidates.find(c => c.model.modelId === pref.model)
            ?? (() => {
              const list = candidates.filter(c => c.provider.name === pref.model);
              return list.find(c => c.model.isDefault) ?? list[0];
            })();
        }
        if (candidate) return pick('preference', candidate);
      }
      const tenantDefault = candidates.find(c => c.model.isDefault)
        ?? candidates.find(c => c.provider.isDefault && c.provider.model === c.model.modelId)
        ?? candidates.find(c => c.provider.isDefault)
        ?? candidates[0];
      if (tenantDefault) return pick('tenant', tenantDefault);
      const endpoint = config.ai.endpoint || '';
      const apiKey = config.ai.key || '';
      const model = config.ai.model || '';
      if (endpoint && apiKey && model && assertSafeEndpoint(endpoint)) {
        const [legacy] = await tx.select().from(aiProviderConfig)
          .where(eq(aiProviderConfig.tenantId, actor.tenantId)).limit(1);
        const legacySecrets = decryptSecrets(legacy?.secretsEncrypted);
        return {
          source: 'env', providerId: null, name: 'env', displayName: null, endpoint: legacy?.baseUrl || endpoint,
          model, apiKey: legacySecrets.apiKey || apiKey,
          temperature: Number(legacy?.temperature ?? '0'), maxTokens: legacy?.maxTokens ?? 2048,
          contextWindow: 32768, inputPrice: '0', outputPrice: '0',
        };
      }
      return null;
    });
  }

  /** 精确解析指定渠道下的指定已启用模型（用于多模型对比），不可用时抛出业务错误。 */
  async resolveExact(actor: ModelActor, providerId: string, modelId: string): Promise<ResolvedModel> {
    if (!actor.permissions.includes(P.AI_MODEL_USE)) {
      throw new ForbiddenException(t('ai.model.noModelPermission'));
    }
    const resolved = await this.scoped(actor, async tx => {
      const [provider] = await tx.select().from(aiModelProvider)
        .where(and(
          eq(aiModelProvider.tenantId, actor.tenantId),
          eq(aiModelProvider.id, providerId),
          eq(aiModelProvider.enabled, true),
        )).limit(1);
      if (!provider || !assertSafeEndpoint(provider.baseUrl)) return null;
      const [model] = await tx.select().from(aiModel)
        .where(and(
          eq(aiModel.tenantId, actor.tenantId),
          eq(aiModel.providerId, providerId),
          eq(aiModel.modelId, modelId),
          eq(aiModel.enabled, true),
        )).limit(1);
      if (!model) return null;
      const secrets = decryptSecrets(provider.apiKeyEncrypted);
      const apiKey = secrets.apiKey || (provider.baseUrl === config.ai.endpoint ? config.ai.key : '');
      if (!apiKey) return null;
      return {
        source: 'conversation' as const, providerId: provider.id, name: provider.name,
        displayName: model.displayName, endpoint: provider.baseUrl, model: model.modelId,
        apiKey, temperature: Number(provider.temperature), maxTokens: provider.maxTokens,
        contextWindow: model.contextWindow ?? provider.contextWindow,
        inputPrice: model.inputPrice ?? '0', outputPrice: model.outputPrice ?? '0',
      };
    });
    if (!resolved) throw new BadRequestException(t('ai.chat.compareModelUnavailable'));
    return resolved;
  }
}

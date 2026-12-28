import { BadRequestException, ForbiddenException, Inject, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { and, eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { PERMISSIONS as P } from '@nexus/shared';
import type { Database } from '../../../db/client';
import { aiEmbeddingProvider, aiKbSpace } from '../../../db/schema';
import { withTenant } from '../../../db/tenant-tx';
import { config } from '../../../config';
import { t } from '../../../common/i18n';
import { decryptSecrets, encryptSecrets } from '../../../common/secret-box';
import { AuditService } from '../../platform/audit.service';
import { DATABASE } from '../../platform/database.token';
import { scrub } from '../agent-model';
import { assertSafeEndpoint, modelEndpointProblem, normalizeModelBaseUrl } from '../config.service';
import { MODEL_TIMEOUTS, describeModelFailure } from '../model-errors';
import {
  BUILTIN_DIM, BUILTIN_FINGERPRINT, BUILTIN_MODEL, fingerprint, localEmbed, normalizeVector,
} from './embedding';
import {
  LOCAL_EMBEDDING_MODELS, LocalEmbeddingRuntime, isSafeLocalModelId, localModelEmbeddingFingerprint,
} from './local-embedding';

const LOCAL_BASE_URL = 'local://sentence-transformers';
const LOCAL_MODEL_CATALOG = new Map(LOCAL_EMBEDDING_MODELS.map(model => [model.id, model]));

export const embeddingProviderSchema = z.object({
  name: z.string().trim().min(1).max(120),
  providerType: z.enum(['openai', 'local']).default('openai'),
  baseUrl: z.string().trim().max(500).optional(),
  model: z.string().trim().min(1).max(200),
  apiKey: z.string().max(500).optional(),
  dim: z.number().int().min(8).max(4096).optional(),
  isDefault: z.boolean().optional(),
  enabled: z.boolean().optional(),
}).strict();

export const embeddingProviderUpdateSchema = embeddingProviderSchema.partial().strict();

export interface EmbeddingConfig {
  kind: 'builtin' | 'openai' | 'local';
  providerId: string | null;
  name: string;
  model: string;
  dim: number;
  fingerprint: string;
  baseUrl?: string;
  apiKey?: string;
}

export interface EmbeddingActor {
  tenantId: string;
  userId: string;
  permissions: string[];
}

export function openAiEmbeddingFingerprint(providerId: string, model: string, dim: number): string {
  return `openai:${fingerprint(`${providerId}:${model}:${dim}`)}:${dim}`;
}

export function builtinEmbeddingConfig(): EmbeddingConfig {
  return {
    kind: 'builtin', providerId: null, name: 'builtin', model: BUILTIN_MODEL,
    dim: BUILTIN_DIM, fingerprint: BUILTIN_FINGERPRINT,
  };
}

@Injectable()
export class EmbeddingProviderService {
  private readonly local: LocalEmbeddingRuntime;

  constructor(
    @Inject(DATABASE) private readonly db: Database,
    private readonly audit: AuditService,
    @Optional() localRuntime?: LocalEmbeddingRuntime,
  ) {
    this.local = localRuntime ?? new LocalEmbeddingRuntime();
  }

  private scoped<T>(actor: EmbeddingActor, fn: (tx: Database) => Promise<T>) {
    return withTenant(this.db, actor.tenantId, async tx => {
      await tx.execute(sql`select set_config('app.user_id', ${actor.userId}, true)`);
      return fn(tx);
    });
  }

  private assertManager(actor: EmbeddingActor) {
    if (!actor.permissions.includes(P.AI_CONFIG_MANAGE)) {
      throw new ForbiddenException(t('ai.answer.noToolPermission'));
    }
  }

  private assertEndpoint(baseUrl: string) {
    const problem = modelEndpointProblem(baseUrl);
    if (!problem) return;
    if (problem === 'protocol') throw new ForbiddenException(t('ai.model.endpointProtocolBlocked'));
    throw new BadRequestException(t('ai.model.endpointInvalid'));
  }

  async list(actor: EmbeddingActor) {
    this.assertManager(actor);
    return this.scoped(actor, async tx => {
      const rows = await tx.select().from(aiEmbeddingProvider)
        .where(eq(aiEmbeddingProvider.tenantId, actor.tenantId)).orderBy(aiEmbeddingProvider.name);
      return {
        builtin: { model: BUILTIN_MODEL, dim: BUILTIN_DIM, fingerprint: BUILTIN_FINGERPRINT },
        items: rows.map(r => ({
          id: r.id, name: r.name, providerType: r.providerType, baseUrl: r.baseUrl, model: r.model, dim: r.dim,
          isDefault: r.isDefault, enabled: r.enabled, hasKey: Boolean(r.apiKeyEncrypted),
          configuredSecrets: r.apiKeyEncrypted ? ['apiKey'] : [],
          lastTestAt: r.lastTestAt?.toISOString() ?? null, lastTestStatus: r.lastTestStatus,
        })),
      };
    });
  }

  private assertLocalModel(model: string) {
    if (!isSafeLocalModelId(model)) throw new BadRequestException(t('ai.embedding.localModelInvalid'));
    const catalog = LOCAL_MODEL_CATALOG.get(model);
    if (!catalog) throw new BadRequestException(t('ai.embedding.localModelUnsupported'));
    return catalog;
  }

  async create(actor: EmbeddingActor, input: z.infer<typeof embeddingProviderSchema>) {
    this.assertManager(actor);
    const providerType = input.providerType ?? 'openai';
    let baseUrl: string;
    let dim = input.dim;
    if (providerType === 'local') {
      const catalog = this.assertLocalModel(input.model);
      baseUrl = LOCAL_BASE_URL;
      dim = input.dim ?? catalog.dim;
    } else {
      if (!input.baseUrl) throw new BadRequestException(t('ai.embedding.baseUrlRequired'));
      baseUrl = normalizeModelBaseUrl(input.baseUrl);
      if (!baseUrl) throw new BadRequestException(t('ai.embedding.baseUrlRequired'));
      this.assertEndpoint(baseUrl);
    }
    const hasKey = providerType === 'openai' && Boolean(input.apiKey);
    return this.scoped(actor, async tx => {
      const [dup] = await tx.select({ id: aiEmbeddingProvider.id }).from(aiEmbeddingProvider)
        .where(and(eq(aiEmbeddingProvider.tenantId, actor.tenantId), eq(aiEmbeddingProvider.name, input.name))).limit(1);
      if (dup) throw new BadRequestException(t('ai.embedding.nameExists'));
      if (input.isDefault) {
        await tx.update(aiEmbeddingProvider).set({ isDefault: false })
          .where(eq(aiEmbeddingProvider.tenantId, actor.tenantId));
      }
      const [row] = await tx.insert(aiEmbeddingProvider).values({
        tenantId: actor.tenantId, name: input.name, providerType, baseUrl, model: input.model,
        apiKeyEncrypted: hasKey ? encryptSecrets({ apiKey: input.apiKey! }) : null,
        dim: dim ?? 384, isDefault: input.isDefault ?? false, enabled: input.enabled ?? true,
        createdBy: actor.userId,
      }).returning();
      await this.audit.record(tx, {
        tenantId: actor.tenantId, userId: actor.userId, action: 'ai.embedding.create',
        resourceType: 'ai_embedding_provider', resourceId: row!.id,
        payload: {
          name: input.name, providerType, baseUrl, model: input.model,
          secretKeys: hasKey ? ['apiKey'] : [],
        },
      });
      return { id: row!.id, name: row!.name };
    });
  }

  async update(actor: EmbeddingActor, id: string, input: z.infer<typeof embeddingProviderUpdateSchema>) {
    this.assertManager(actor);
    return this.scoped(actor, async tx => {
      const [existing] = await tx.select().from(aiEmbeddingProvider)
        .where(and(eq(aiEmbeddingProvider.tenantId, actor.tenantId), eq(aiEmbeddingProvider.id, id))).limit(1);
      if (!existing) throw new NotFoundException(t('ai.answer.notFound'));
      const providerType = input.providerType ?? existing.providerType;
      const model = input.model ?? existing.model;
      let baseUrl = input.baseUrl ?? existing.baseUrl;
      let dim = input.dim ?? existing.dim;
      let apiKeyEncrypted: string | null;
      if (providerType === 'local') {
        const catalog = this.assertLocalModel(model);
        baseUrl = LOCAL_BASE_URL;
        apiKeyEncrypted = null;
        if (!input.dim && (existing.providerType !== 'local' || input.model !== undefined)) dim = catalog.dim;
      } else {
        baseUrl = providerType !== existing.providerType
          ? normalizeModelBaseUrl(input.baseUrl ?? '')
          : normalizeModelBaseUrl(input.baseUrl ?? existing.baseUrl);
        if (providerType !== existing.providerType) dim = input.dim ?? existing.dim;
        if (!baseUrl) throw new BadRequestException(t('ai.embedding.baseUrlRequired'));
        this.assertEndpoint(baseUrl);
        apiKeyEncrypted = existing.providerType === 'local' ? null : existing.apiKeyEncrypted;
        if (input.apiKey) {
          const secrets = decryptSecrets(existing.apiKeyEncrypted);
          secrets.apiKey = input.apiKey;
          apiKeyEncrypted = encryptSecrets(secrets);
        }
      }
      const hasNewKey = providerType === 'openai' && Boolean(input.apiKey);
      if (input.isDefault) {
        await tx.update(aiEmbeddingProvider).set({ isDefault: false })
          .where(eq(aiEmbeddingProvider.tenantId, actor.tenantId));
      }
      const [row] = await tx.update(aiEmbeddingProvider).set({
        name: input.name ?? existing.name, providerType, baseUrl, model,
        apiKeyEncrypted,
        dim, isDefault: input.isDefault ?? existing.isDefault,
        enabled: input.enabled ?? existing.enabled, updatedAt: new Date(),
      }).where(eq(aiEmbeddingProvider.id, id)).returning();
      await this.audit.record(tx, {
        tenantId: actor.tenantId, userId: actor.userId, action: 'ai.embedding.update',
        resourceType: 'ai_embedding_provider', resourceId: id,
        payload: {
          name: row!.name, providerType: row!.providerType, model: row!.model, dim: row!.dim,
          enabled: row!.enabled, secretKeys: hasNewKey ? ['apiKey'] : [],
        },
      });
      return { id: row!.id, name: row!.name };
    });
  }

  async remove(actor: EmbeddingActor, id: string) {
    this.assertManager(actor);
    return this.scoped(actor, async tx => {
      const [space] = await tx.select({ id: aiKbSpace.id }).from(aiKbSpace)
        .where(and(eq(aiKbSpace.tenantId, actor.tenantId), eq(aiKbSpace.embeddingProviderId, id))).limit(1);
      if (space) throw new BadRequestException(t('ai.embedding.inUse'));
      const [deleted] = await tx.delete(aiEmbeddingProvider)
        .where(and(eq(aiEmbeddingProvider.tenantId, actor.tenantId), eq(aiEmbeddingProvider.id, id))).returning();
      if (!deleted) throw new NotFoundException(t('ai.answer.notFound'));
      await this.audit.record(tx, {
        tenantId: actor.tenantId, userId: actor.userId, action: 'ai.embedding.delete',
        resourceType: 'ai_embedding_provider', resourceId: id, payload: { name: deleted.name },
      });
      return { ok: true };
    });
  }

  async test(actor: EmbeddingActor, id: string) {
    this.assertManager(actor);
    const row = await this.scoped(actor, async tx => {
      const [found] = await tx.select().from(aiEmbeddingProvider)
        .where(and(eq(aiEmbeddingProvider.tenantId, actor.tenantId), eq(aiEmbeddingProvider.id, id))).limit(1);
      if (!found) throw new NotFoundException(t('ai.answer.notFound'));
      return found;
    });
    let status = 'OK';
    let detectedDim: number | null = null;
    if (row.providerType === 'local') {
      if (!isSafeLocalModelId(row.model)) {
        status = t('ai.embedding.localModelInvalid');
      } else if (!this.local.cachedModels().has(row.model)) {
        status = t('ai.embedding.localModelMissing');
      } else {
        try {
          const result = await this.local.embed(row.model, ['ping']);
          if (result.dim >= 8 && result.dim <= 4096) detectedDim = result.dim;
          else status = t('ai.embedding.badResponse');
        } catch (error) {
          status = scrub(error instanceof Error ? error.message : 'local embedding failed').slice(0, 180);
        }
      }
    } else {
      const secrets = decryptSecrets(row.apiKeyEncrypted);
      const apiKey = secrets.apiKey || (row.baseUrl === config.ai.endpoint ? config.ai.key : '');
      if (!apiKey || !assertSafeEndpoint(row.baseUrl)) {
        throw new BadRequestException(t('ai.embedding.keyRequired'));
      }
      try {
        const response = await fetch(`${row.baseUrl.replace(/\/$/, '')}/embeddings`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', authorization: `Bearer ${apiKey}` },
          body: JSON.stringify({ model: row.model, input: ['ping'] }),
          signal: AbortSignal.timeout(MODEL_TIMEOUTS.testMs),
        });
        if (!response.ok) {
          status = `HTTP ${response.status}`;
        } else {
          const json = await response.json() as { data?: { embedding?: unknown }[] };
          const vector = json.data?.[0]?.embedding;
          if (Array.isArray(vector) && vector.length >= 8 && vector.length <= 4096 && vector.every(v => typeof v === 'number')) {
            detectedDim = vector.length;
          } else {
            status = '响应缺少有效的 embedding 向量';
          }
        }
      } catch (error) {
        status = scrub(describeModelFailure(error, MODEL_TIMEOUTS.testMs).message).slice(0, 180);
      }
    }
    return this.scoped(actor, async tx => {
      await tx.update(aiEmbeddingProvider).set({
        lastTestAt: new Date(), lastTestStatus: status,
        ...(detectedDim ? { dim: detectedDim } : {}), updatedAt: new Date(),
      }).where(eq(aiEmbeddingProvider.id, id));
      await this.audit.record(tx, {
        tenantId: actor.tenantId, userId: actor.userId, action: 'ai.embedding.test',
        resourceType: 'ai_embedding_provider', resourceId: id,
        payload: { status, dim: detectedDim, providerType: row.providerType },
      });
      return { ok: status === 'OK', status, dim: detectedDim };
    });
  }

  /** 解析空间当前生效的向量模型配置；strict 模式下不可用直接报错，否则返回 null（检索时退化为纯关键词）。 */
  async resolveForSpace(actor: EmbeddingActor, space: typeof aiKbSpace.$inferSelect, strict = false): Promise<EmbeddingConfig | null> {
    const remote = space.embeddingProvider === 'openai' || space.embeddingProvider === 'local';
    if (!remote || !space.embeddingProviderId) return builtinEmbeddingConfig();
    const row = await this.scoped(actor, async tx => {
      const [found] = await tx.select().from(aiEmbeddingProvider)
        .where(and(eq(aiEmbeddingProvider.tenantId, actor.tenantId), eq(aiEmbeddingProvider.id, space.embeddingProviderId!))).limit(1);
      return found ?? null;
    });
    const fail = (reason: string): null => {
      if (strict) throw new BadRequestException(reason);
      return null;
    };
    if (!row || !row.enabled) return fail(t('ai.embedding.unavailable'));
    if (row.providerType === 'local') {
      if (!isSafeLocalModelId(row.model)) return fail(t('ai.embedding.localModelInvalid'));
      if (!this.local.cachedModels().has(row.model)) return fail(t('ai.embedding.localModelMissing'));
      return {
        kind: 'local', providerId: row.id, name: row.name, model: row.model, dim: row.dim,
        fingerprint: localModelEmbeddingFingerprint(row.id, row.model, row.dim),
      };
    }
    const problem = modelEndpointProblem(row.baseUrl);
    if (problem) {
      return fail(problem === 'protocol'
        ? t('ai.model.endpointProtocolBlocked')
        : t('ai.model.endpointInvalid'));
    }
    const secrets = decryptSecrets(row.apiKeyEncrypted);
    const apiKey = secrets.apiKey || (row.baseUrl === config.ai.endpoint ? config.ai.key : '');
    if (!apiKey) return fail(t('ai.embedding.keyRequired'));
    return {
      kind: 'openai', providerId: row.id, name: row.name, model: row.model, dim: row.dim,
      fingerprint: openAiEmbeddingFingerprint(row.id, row.model, row.dim),
      baseUrl: row.baseUrl, apiKey,
    };
  }

  async embed(configValue: EmbeddingConfig, texts: string[]): Promise<number[][]> {
    if (!texts.length) return [];
    if (configValue.kind === 'builtin') {
      return texts.map(text => localEmbed(text, BUILTIN_DIM));
    }
    if (configValue.kind === 'local') {
      let result: { dim: number; vectors: number[][] };
      try {
        result = await this.local.embed(configValue.model, texts);
      } catch (error) {
        throw new Error(scrub(error instanceof Error ? error.message : 'local embedding failed'));
      }
      if (result.vectors.some(vector => vector.length !== configValue.dim)) {
        const actual = result.vectors[0]?.length ?? 0;
        throw new Error(t('ai.embedding.dimMismatch', { expected: configValue.dim, actual }));
      }
      return result.vectors;
    }
    if (!configValue.baseUrl || !configValue.apiKey) throw new Error(t('ai.embedding.keyRequired'));
    const vectors: number[][] = [];
    for (let start = 0; start < texts.length; start += 32) {
      const batch = texts.slice(start, start + 32);
      let response: Response;
      try {
        response = await fetch(`${configValue.baseUrl.replace(/\/$/, '')}/embeddings`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', authorization: `Bearer ${configValue.apiKey}` },
          body: JSON.stringify({ model: configValue.model, input: batch }),
          signal: AbortSignal.timeout(MODEL_TIMEOUTS.embeddingMs),
        });
      } catch (error) {
        throw new Error(scrub(error instanceof Error ? error.message : 'embedding request failed'));
      }
      if (!response.ok) throw new Error(`embedding HTTP ${response.status}`);
      const json = await response.json() as { data?: { index?: number; embedding?: unknown }[] };
      const data = [...(json.data ?? [])].sort((a, b) => (a.index ?? 0) - (b.index ?? 0));
      if (data.length !== batch.length) throw new Error(t('ai.embedding.badResponse'));
      for (const item of data) {
        if (!Array.isArray(item.embedding) || !item.embedding.every(v => typeof v === 'number')) {
          throw new Error(t('ai.embedding.badResponse'));
        }
        if (item.embedding.length !== configValue.dim) {
          throw new Error(t('ai.embedding.dimMismatch', { expected: configValue.dim, actual: item.embedding.length }));
        }
        vectors.push(normalizeVector(item.embedding as number[]));
      }
    }
    return vectors;
  }

  /** 本地向量模型目录与运行环境状态。 */
  async localModels(actor: EmbeddingActor, force = false) {
    this.assertManager(actor);
    return this.local.listModels(force);
  }

  /** 下载预置本地向量模型（后台任务，仅允许平台目录内的模型 ID）。 */
  async downloadLocalModel(actor: EmbeddingActor, modelId: string) {
    this.assertManager(actor);
    const id = modelId.trim();
    this.assertLocalModel(id);
    let state;
    try {
      state = await this.local.download(id);
    } catch (error) {
      throw new BadRequestException(scrub(error instanceof Error ? error.message : String(error)).slice(0, 200));
    }
    await this.scoped(actor, async tx => {
      await this.audit.record(tx, {
        tenantId: actor.tenantId, userId: actor.userId, action: 'ai.embedding.local.download',
        resourceType: 'ai_embedding_provider', resourceId: null,
        payload: { model: id, status: state.status },
      });
    });
    return state;
  }
}

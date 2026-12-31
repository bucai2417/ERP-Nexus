import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { and, eq } from 'drizzle-orm';
import {
  ERROR_CODES,
  INTEGRATION_PROVIDERS,
  INTEGRATION_PROVIDER_META,
  type IntegrationProvider,
  type IntegrationUpdateInput,
} from '@nexus/shared';
import { decryptSecrets, encryptSecrets } from '../../common/secret-box';
import { safeOutboundFetch } from '../../common/safe-outbound';
import type { Database } from '../../db/client';
import { integrationConfig } from '../../db/schema';
import { withTenant } from '../../db/tenant-tx';
import { AuditService } from '../platform/audit.service';
import { DATABASE } from '../platform/database.token';
import { t } from '../../common/i18n';

export interface IntegrationRequestMeta {
  requestId?: string | null;
  clientIp?: string | null;
}

function assertProvider(provider: string): asserts provider is IntegrationProvider {
  if (!(INTEGRATION_PROVIDERS as readonly string[]).includes(provider)) {
    throw new NotFoundException({ code: ERROR_CODES.SYSTEM_NOT_FOUND, message: t('err.unsupported-integration-provider') });
  }
}

@Injectable()
export class IntegrationService {
  constructor(
    @Inject(DATABASE) private readonly database: Database,
    private readonly audit: AuditService,
  ) {}

  async list(tenantId: string) {
    return withTenant(this.database, tenantId, async (tx) => {
      const rows = await tx.select().from(integrationConfig).where(eq(integrationConfig.tenantId, tenantId));
      const byProvider = new Map(rows.map((r) => [r.provider, r]));
      const items = INTEGRATION_PROVIDERS.map((provider) => {
        const meta = INTEGRATION_PROVIDER_META[provider];
        const row = byProvider.get(provider);
        const secrets = decryptSecrets(row?.secretsEncrypted ?? null);
        const secretFieldKeys = meta.fields.filter((f) => f.secret).map((f) => f.key);
        return {
          provider,
          name: meta.name,
          description: meta.description,
          fields: meta.fields,
          config: (row?.config ?? {}) as Record<string, unknown>,
          enabled: row?.enabled ?? false,
          hasSecrets: secretFieldKeys.some((k) => Boolean(secrets[k])),
          configuredSecrets: secretFieldKeys.filter((k) => Boolean(secrets[k])),
          lastTestAt: row?.lastTestAt ?? null,
          lastTestStatus: row?.lastTestStatus ?? null,
          updatedAt: row?.updatedAt ?? null,
        };
      });
      return { items };
    });
  }

  async update(tenantId: string, actorId: string, provider: string, input: IntegrationUpdateInput, meta: IntegrationRequestMeta) {
    assertProvider(provider);
    const metaDef = INTEGRATION_PROVIDER_META[provider];
    return withTenant(this.database, tenantId, async (tx) => {
      const [existing] = await tx
        .select()
        .from(integrationConfig)
        .where(and(eq(integrationConfig.tenantId, tenantId), eq(integrationConfig.provider, provider)))
        .limit(1);
      const secretFieldKeys = new Set(metaDef.fields.filter((f) => f.secret).map((f) => f.key));

      const nextConfig = { ...((existing?.config ?? {}) as Record<string, unknown>) };
      for (const [k, v] of Object.entries(input.config ?? {})) {
        if (secretFieldKeys.has(k)) continue;
        if (v === null || v === undefined || v === '') delete nextConfig[k];
        else nextConfig[k] = typeof v === 'string' ? v.trim() : v;
      }

      const nextSecrets = { ...decryptSecrets(existing?.secretsEncrypted ?? null) };
      for (const [k, v] of Object.entries(input.secrets ?? {})) {
        if (!secretFieldKeys.has(k)) continue;
        if (!v) delete nextSecrets[k];
        else nextSecrets[k] = v;
      }
      const secretsEncrypted = Object.keys(nextSecrets).length > 0 ? encryptSecrets(nextSecrets) : null;
      const enabled = input.enabled ?? existing?.enabled ?? false;

      let row: typeof integrationConfig.$inferSelect;
      if (existing) {
        [row] = await tx
          .update(integrationConfig)
          .set({ config: nextConfig, secretsEncrypted, enabled, updatedBy: actorId, updatedAt: new Date() })
          .where(eq(integrationConfig.id, existing.id))
          .returning();
      } else {
        [row] = await tx
          .insert(integrationConfig)
          .values({ tenantId, provider, config: nextConfig, secretsEncrypted, enabled, updatedBy: actorId })
          .returning();
      }
      await this.audit.record(tx, {
        tenantId,
        userId: actorId,
        action: 'integration.update',
        resourceType: 'integration_config',
        resourceId: row!.id,
        payload: { provider, enabled, configKeys: Object.keys(nextConfig), secretKeys: Object.keys(nextSecrets) },
        ...meta,
      });
      return this.view(row!, provider);
    });
  }

  async test(tenantId: string, actorId: string, provider: string, meta: IntegrationRequestMeta) {
    assertProvider(provider);
    const metaDef = INTEGRATION_PROVIDER_META[provider];
    return withTenant(this.database, tenantId, async (tx) => {
      const [row] = await tx
        .select()
        .from(integrationConfig)
        .where(and(eq(integrationConfig.tenantId, tenantId), eq(integrationConfig.provider, provider)))
        .limit(1);
      const config = (row?.config ?? {}) as Record<string, unknown>;
      const secrets = decryptSecrets(row?.secretsEncrypted ?? null);
      const baseUrl = typeof config.baseUrl === 'string' ? config.baseUrl.trim() : '';
      const missingSecrets = metaDef.fields.filter((f) => f.secret && !secrets[f.key]).map((f) => f.label);

      let ok = false;
      let message: string;
      if (!baseUrl || !/^https?:\/\//i.test(baseUrl)) {
        message = '未配置接口根地址（baseUrl）';
      } else if (missingSecrets.length > 0) {
        message = `未配置密钥字段：${missingSecrets.join('、')}`;
      } else {
        try {
          const headers: Record<string, string> = {};
          if (secrets.apiKey) headers.Authorization = `Bearer ${secrets.apiKey}`;
          else if (secrets.secretKey) headers.Authorization = `Bearer ${secrets.secretKey}`;
          else if (secrets.appSecret) headers['X-App-Secret'] = secrets.appSecret;
          if (config.appId) headers['X-App-Id'] = String(config.appId);
          if (secrets.corpSecret) headers['X-Corp-Secret'] = secrets.corpSecret;
          const res = await safeOutboundFetch(baseUrl, { method: 'GET', headers, signal: AbortSignal.timeout(5000) });
          ok = res.ok;
          message = res.ok ? `连接成功（HTTP ${res.status}）` : `服务响应 HTTP ${res.status}`;
        } catch (err) {
          message = `连接失败：${(err instanceof Error ? err.message : String(err)).slice(0, 200)}`;
        }
      }
      const status = message.slice(0, 300);
      if (row) {
        await tx
          .update(integrationConfig)
          .set({ lastTestAt: new Date(), lastTestStatus: status, updatedAt: new Date() })
          .where(eq(integrationConfig.id, row.id));
      }
      await this.audit.record(tx, {
        tenantId,
        userId: actorId,
        action: 'integration.test',
        resourceType: 'integration_config',
        resourceId: row?.id ?? provider,
        payload: { provider, ok, message: status },
        ...meta,
      });
      return { ok, message: status, testedAt: new Date().toISOString() };
    });
  }

  async reset(tenantId: string, actorId: string, provider: string, meta: IntegrationRequestMeta) {
    assertProvider(provider);
    return withTenant(this.database, tenantId, async (tx) => {
      const [row] = await tx
        .delete(integrationConfig)
        .where(and(eq(integrationConfig.tenantId, tenantId), eq(integrationConfig.provider, provider)))
        .returning();
      await this.audit.record(tx, {
        tenantId,
        userId: actorId,
        action: 'integration.reset',
        resourceType: 'integration_config',
        resourceId: row?.id ?? provider,
        payload: { provider },
        ...meta,
      });
      return { ok: true as const };
    });
  }

  /** 运行时读取（适配层使用，解密后仅供服务端内部调用，不经 API 回显）。 */
  async getRuntimeConfig(tenantId: string, provider: IntegrationProvider) {
    return withTenant(this.database, tenantId, async (tx) => {
      const [row] = await tx
        .select()
        .from(integrationConfig)
        .where(and(eq(integrationConfig.tenantId, tenantId), eq(integrationConfig.provider, provider)))
        .limit(1);
      if (!row || !row.enabled) return null;
      return { config: (row.config ?? {}) as Record<string, unknown>, secrets: decryptSecrets(row.secretsEncrypted) };
    });
  }

  private view(row: typeof integrationConfig.$inferSelect, provider: IntegrationProvider) {
    const metaDef = INTEGRATION_PROVIDER_META[provider];
    const secrets = decryptSecrets(row.secretsEncrypted);
    const secretFieldKeys = metaDef.fields.filter((f) => f.secret).map((f) => f.key);
    return {
      provider,
      name: metaDef.name,
      description: metaDef.description,
      fields: metaDef.fields,
      config: (row.config ?? {}) as Record<string, unknown>,
      enabled: row.enabled,
      hasSecrets: secretFieldKeys.some((k) => Boolean(secrets[k])),
      configuredSecrets: secretFieldKeys.filter((k) => Boolean(secrets[k])),
      lastTestAt: row.lastTestAt,
      lastTestStatus: row.lastTestStatus,
      updatedAt: row.updatedAt,
    };
  }
}

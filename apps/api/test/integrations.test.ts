import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { and, eq, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import * as schema from '../src/db/schema';
import type { Database } from '../src/db/client';
import { AuditService } from '../src/modules/platform/audit.service';
import { IntegrationService } from '../src/modules/integrations/integration.service';

process.env.NEXUS_SECRET_KEY = 'nexus-test-secret-key-0123456789';

const db = drizzle(new PGlite(), { schema }) as unknown as Database;
const audit = new AuditService(db);
const integrations = new IntegrationService(db, audit);

let tenantAId = '';
let tenantBId = '';
const actorId = randomUUID();

beforeAll(async () => {
  await db.execute(sql`set row_security = off`);
  await migrate(db as never, { migrationsFolder: path.resolve(__dirname, '../migrations') });
  const [tA] = await db.insert(schema.tenant).values({ tenantCode: 'IGA', tenantName: '集成租户A' }).returning();
  const [tB] = await db.insert(schema.tenant).values({ tenantCode: 'IGB', tenantName: '集成租户B' }).returning();
  tenantAId = tA.id;
  tenantBId = tB.id;
});

describe('第三方凭据接入框架', () => {
  it('配置与凭据：密钥加密存储且不回显；留空保持不变、空串清除', async () => {
    const initial = await integrations.list(tenantAId);
    expect(initial.items).toHaveLength(4);
    expect(initial.items.find((i) => i.provider === 'BANK_API')).toMatchObject({ enabled: false, hasSecrets: false, configuredSecrets: [] });

    const updated = await integrations.update(tenantAId, actorId, 'BANK_API', {
      enabled: true,
      config: { baseUrl: 'https://bank.example.com/api', appId: 'APP-001', secretKey: 'should-not-land-in-config' },
      secrets: { secretKey: 'super-secret-value' },
    }, {});
    expect(updated).toMatchObject({ enabled: true, hasSecrets: true, configuredSecrets: ['secretKey'] });
    expect(updated.config).toMatchObject({ baseUrl: 'https://bank.example.com/api', appId: 'APP-001' });
    expect(updated.config.secretKey).toBeUndefined();
    // 响应中不出现明文密钥
    expect(JSON.stringify(updated)).not.toContain('super-secret-value');
    expect(JSON.stringify(await integrations.list(tenantAId))).not.toContain('super-secret-value');

    // 数据库落盘为密文
    const [row] = await db
      .select()
      .from(schema.integrationConfig)
      .where(and(eq(schema.integrationConfig.tenantId, tenantAId), eq(schema.integrationConfig.provider, 'BANK_API')));
    expect(row.secretsEncrypted).toBeTruthy();
    expect(row.secretsEncrypted).not.toContain('super-secret-value');
    expect(row.secretsEncrypted?.startsWith('v1.')).toBe(true);

    // 不传 secrets → 保留
    const kept = await integrations.update(tenantAId, actorId, 'BANK_API', { config: { appId: 'APP-002' } }, {});
    expect(kept.configuredSecrets).toEqual(['secretKey']);
    expect(kept.config.appId).toBe('APP-002');

    // 空串 → 清除
    const cleared = await integrations.update(tenantAId, actorId, 'BANK_API', { secrets: { secretKey: '' } }, {});
    expect(cleared.hasSecrets).toBe(false);
    expect(cleared.configuredSecrets).toEqual([]);

    // 运行时读取（内部适配层）可解密
    await integrations.update(tenantAId, actorId, 'BANK_API', { secrets: { secretKey: 'runtime-secret' } }, {});
    const runtime = await integrations.getRuntimeConfig(tenantAId, 'BANK_API');
    expect(runtime?.secrets.secretKey).toBe('runtime-secret');
    expect(await integrations.getRuntimeConfig(tenantBId, 'BANK_API')).toBeNull();

    // 不支持提供方
    await expect(integrations.update(tenantAId, actorId, 'UNKNOWN_PROVIDER', {}, {})).rejects.toMatchObject({ status: 404 });
    // 租户隔离
    expect((await integrations.list(tenantBId)).items.every((i) => i.enabled === false && i.hasSecrets === false)).toBe(true);
  });

  it('测试连接：未配置 / 成功 / 失败三种结果并记录状态与审计', async () => {
    const nothing = await integrations.test(tenantAId, actorId, 'E_SIGN', {});
    expect(nothing.ok).toBe(false);
    expect(nothing.message).toContain('baseUrl');

    await integrations.update(tenantAId, actorId, 'E_SIGN', {
      config: { baseUrl: 'https://esign.example.com/api', appId: 'ES-1' },
      secrets: { appSecret: 'es-secret' },
    }, {});
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, status: 200 }));
    const ok = await integrations.test(tenantAId, actorId, 'E_SIGN', {});
    expect(ok.ok).toBe(true);
    expect(ok.message).toContain('连接成功');

    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('network down')));
    const failed = await integrations.test(tenantAId, actorId, 'E_SIGN', {});
    expect(failed.ok).toBe(false);
    expect(failed.message).toContain('network down');

    const listed = await integrations.list(tenantAId);
    const row = listed.items.find((i) => i.provider === 'E_SIGN')!;
    expect(row.lastTestAt).toBeTruthy();
    expect(row.lastTestStatus).toContain('network down');
    const events = await db.select().from(schema.auditEvent).where(eq(schema.auditEvent.action, 'integration.test'));
    expect(events.length).toBe(3);
    vi.unstubAllGlobals();
  });

  it('重置：删除配置与凭据恢复默认态', async () => {
    await integrations.reset(tenantAId, actorId, 'BANK_API', {});
    const listed = await integrations.list(tenantAId);
    const row = listed.items.find((i) => i.provider === 'BANK_API')!;
    expect(row).toMatchObject({ enabled: false, hasSecrets: false, configuredSecrets: [] });
    expect(row.config).toEqual({});
  });
});

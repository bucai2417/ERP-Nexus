import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PERMISSIONS as P } from '@nexus/shared';
import * as schema from '../src/db/schema';
import type { Database } from '../src/db/client';
import { config } from '../src/config';
import { addMembers } from './members';
import { AuditService } from '../src/modules/platform/audit.service';
import { AiConfigService, assertSafeEndpoint } from '../src/modules/ai/config.service';

const pg = new PGlite();
const memory = drizzle(pg, { schema });
const db = memory as unknown as Database;
const audit = new AuditService(db);
const service = new AiConfigService(db, audit);
const owner = { userId: randomUUID(), tenantId: randomUUID(), legalEntityId: null, permissions: Object.values(P) };
const other = { ...owner, userId: randomUUID(), tenantId: randomUUID() };
const limited = { ...owner, userId: randomUUID(), permissions: [P.AI_ASSISTANT_USE] };

beforeAll(async () => {
  await migrate(memory, { migrationsFolder: path.resolve(__dirname, '../migrations') });
  for (const actor of [owner, other]) {
    await db.insert(schema.tenant).values({ id: actor.tenantId, tenantName: '配置验收', tenantCode: actor.tenantId });
    await addMembers(db, actor.tenantId, [actor.userId], actor.permissions);
  }
  config.ai.tenants = [owner.tenantId, other.tenantId];
  config.ai.endpoint = 'http://127.0.0.1:9999/v1';
  config.ai.key = 'env-key';
  config.ai.model = 'env-model';
}, 30000);
afterAll(() => pg.close());

describe('AI 分层配置', () => {
  it('租户隔离、密钥加密落库且接口永不回显密钥，审计仅记字段名', async () => {
    await service.updateProvider(owner.tenantId, owner.userId, {
      baseUrl: 'http://127.0.0.1:9999/v1', model: 'gpt-test', apiKey: 'sk-should-never-leak', maxTokens: 800,
    }, {});
    const view = await service.view(owner.tenantId);
    expect(view.provider.baseUrl).toBe('http://127.0.0.1:9999/v1');
    expect(view.provider.model).toBe('gpt-test');
    expect(view.provider.configuredSecrets).toEqual(['apiKey']);
    expect(JSON.stringify(view)).not.toContain('sk-should-never-leak');
    const [row] = await db.select().from(schema.aiProviderConfig);
    expect(row.secretsEncrypted).toMatch(/^v1\./);
    expect(row.secretsEncrypted).not.toContain('sk-should-never-leak');
    const events = await db.select().from(schema.auditEvent);
    const update = events.find(e => e.action === 'ai.config.update');
    expect(update?.payload).toMatchObject({ secretKeys: ['apiKey'] });
    expect(JSON.stringify(update?.payload)).not.toContain('sk-should-never-leak');

    const otherView = await service.view(other.tenantId);
    expect(otherView.provider.baseUrl).toBe('http://127.0.0.1:9999/v1');
    expect(otherView.provider.hasSecrets).toBe(false);
    expect(await service.view(owner.tenantId)).not.toEqual(otherView);
  });

  it('环境变量回退、分层覆盖与模型权限双重校验', async () => {
    await service.updateAgent(owner.tenantId, owner.userId, {
      maxSteps: 8, dailyTokenLimit: 50000, systemPrompt: '自定义提示词', autoApproveDanger: false,
    }, {});
    await service.updatePreferences(owner.tenantId, owner.userId, { model: 'preferred-model', maxSteps: 4, streaming: false });
    expect(config.ai.tenants).toContain(owner.tenantId);
    expect(assertSafeEndpoint('http://127.0.0.1:9999/v1', config.ai.tenants, owner.tenantId)).toBe(true);
    const effective = await service.effective(owner.tenantId, owner.userId, [P.AI_ASSISTANT_USE, P.AI_MODEL_USE]);
    expect(effective.model).toBe('preferred-model');
    expect(effective.maxSteps).toBe(4);
    expect(effective.dailyTokenLimit).toBe(50000);
    expect(effective.systemPrompt).toBe('自定义提示词');
    expect(effective.apiKey).toBe('sk-should-never-leak');
    expect(effective.streaming).toBe(false);
    expect(effective.endpoint).toBe('http://127.0.0.1:9999/v1');
    await expect(service.effective(owner.tenantId, owner.userId, [P.AI_ASSISTANT_USE])).rejects.toMatchObject({ status: 503 });
    await expect(service.effective(randomUUID(), owner.userId, [P.AI_ASSISTANT_USE, P.AI_MODEL_USE])).rejects.toMatchObject({ status: 503 });
  });

  it('工具策略与端点白名单拦截内外网非法地址', async () => {
    await service.updatePolicy(owner.tenantId, owner.userId, { toolName: 'get_sales_orders', enabled: false, requireConfirm: true }, {});
    const view = await service.view(owner.tenantId);
    expect(view.policies).toEqual([{ toolName: 'get_sales_orders', enabled: false, requireConfirm: true }]);
    expect(assertSafeEndpoint('http://127.0.0.1:9999/v1', [owner.tenantId], owner.tenantId)).toBe(true);
    expect(assertSafeEndpoint('http://169.254.169.254/latest', [owner.tenantId], owner.tenantId)).toBe(false);
    expect(assertSafeEndpoint('https://evil.example/v1?x=1', [owner.tenantId], owner.tenantId)).toBe(false);
    expect(assertSafeEndpoint('https://api.example.com/v1', [owner.tenantId], owner.tenantId)).toBe(true);
    await expect(service.updateProvider(owner.tenantId, owner.userId, { baseUrl: 'http://192.168.1.1/v1' }, {}))
      .rejects.toMatchObject({ status: 403 });
  });

  it('0056 权限迁移补齐 AI 配置与模型权限，并授予 ADMIN 角色', async () => {
    const codes = ['ai:assistant:use', 'ai:config:manage', 'ai:model:use'];
    const rows = await db.select().from(schema.permission);
    for (const code of codes) expect(rows.some(r => r.permissionCode === code)).toBe(true);
    const adminRoles = await db.select().from(schema.role);
    expect(adminRoles.length).toBeGreaterThan(0);
    const grants = await db.select().from(schema.rolePermission);
    for (const role of adminRoles.filter(r => r.roleCode === 'ADMIN')) {
      for (const code of codes) {
        const perm = rows.find(r => r.permissionCode === code)!;
        expect(grants.some(g => g.roleId === role.id && g.permissionId === perm.id)).toBe(true);
      }
    }
    const view = await service.view(owner.tenantId);
    expect(view.modelReady).toBe(true);
    expect(view.blockers).toEqual([]);
  });
});

import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PERMISSIONS as P, aiAgentConfigSchema, aiUserPreferenceSchema } from '@nexus/shared';
import * as schema from '../src/db/schema';
import type { Database } from '../src/db/client';
import { config } from '../src/config';
import { addMembers } from './members';
import { AuditService } from '../src/modules/platform/audit.service';
import { AiConfigService, assertSafeEndpoint, modelEndpointProblem, normalizeModelBaseUrl } from '../src/modules/ai/config.service';
import { ModelRegistryService } from '../src/modules/ai/rag/model-registry.service';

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
      maxSteps: 8, dailyTokenLimit: 50000, systemPrompt: '自定义提示词',
    }, {});
    await service.updatePreferences(owner.tenantId, owner.userId, {
      model: 'preferred-model', maxSteps: 4, streaming: false, autoApproveDanger: true,
    });
    const ownerView = await service.view(owner.tenantId);
    expect('autoApproveDanger' in ownerView.agent).toBe(false);
    expect(JSON.stringify(ownerView)).not.toContain('autoApproveDanger');
    expect(await service.preferences(owner.tenantId, owner.userId)).toMatchObject({
      model: 'preferred-model', maxSteps: 4, streaming: false, autoApproveDanger: true,
    });
    expect((await service.preferences(owner.tenantId, other.userId)).autoApproveDanger).toBe(false);
    expect(assertSafeEndpoint('http://127.0.0.1:9999/v1')).toBe(true);
    const effective = await service.effective(owner.tenantId, owner.userId, [P.AI_ASSISTANT_USE, P.AI_MODEL_USE]);
    expect(effective.model).toBe('preferred-model');
    expect(effective.maxSteps).toBe(4);
    expect(effective.dailyTokenLimit).toBe(50000);
    expect(effective.systemPrompt).toBe('自定义提示词');
    expect(effective.apiKey).toBe('sk-should-never-leak');
    expect(effective.streaming).toBe(false);
    expect(effective.autoApproveDanger).toBe(true);
    expect(effective.endpoint).toBe('http://127.0.0.1:9999/v1');
    expect(aiAgentConfigSchema.safeParse({ autoApproveDanger: true }).success).toBe(false);
    expect(aiUserPreferenceSchema.safeParse({ autoApproveDanger: true }).success).toBe(true);
    await expect(service.effective(owner.tenantId, owner.userId, [P.AI_ASSISTANT_USE])).rejects.toMatchObject({ status: 503 });
  });

  it('租户默认对话偏好落库并可在 /ai/config 中查看与更新', async () => {
    const tenantId = randomUUID();
    const userId = randomUUID();
    await db.insert(schema.tenant).values({ id: tenantId, tenantName: '默认偏好校验', tenantCode: tenantId });
    await addMembers(db, tenantId, [userId], Object.values(P));
    const before = await service.view(tenantId);
    expect(before.agent).toMatchObject({
      defaultRagMode: 'auto', defaultOutputStyle: 'concise', defaultStreaming: true, defaultMaxRetries: 2,
    });
    await service.updateAgent(tenantId, userId, {
      defaultRagMode: 'force', defaultOutputStyle: 'detailed', defaultStreaming: false, defaultMaxRetries: 0,
    }, {});
    expect((await service.view(tenantId)).agent).toMatchObject({
      defaultRagMode: 'force', defaultOutputStyle: 'detailed', defaultStreaming: false, defaultMaxRetries: 0,
    });
    await service.updateAgent(tenantId, userId, { defaultStreaming: true, defaultRagMode: 'auto' }, {});
    expect((await service.view(tenantId)).agent).toMatchObject({
      defaultRagMode: 'auto', defaultOutputStyle: 'detailed', defaultStreaming: true, defaultMaxRetries: 0,
    });
    expect((await service.view(other.tenantId)).agent.defaultOutputStyle).toBe('concise');
  });

  it('工具策略与端点校验拦截非法地址', async () => {
    await service.updatePolicy(owner.tenantId, owner.userId, { toolName: 'get_sales_orders', enabled: false, requireConfirm: true }, {});
    const view = await service.view(owner.tenantId);
    expect(view.policies).toEqual([{ toolName: 'get_sales_orders', enabled: false, requireConfirm: true }]);
    expect(assertSafeEndpoint('http://127.0.0.1:9999/v1')).toBe(true);
    expect(assertSafeEndpoint('http://169.254.169.254/latest')).toBe(false);
    expect(assertSafeEndpoint('https://evil.example/v1?x=1')).toBe(false);
    expect(assertSafeEndpoint('https://api.example.com/v1')).toBe(true);
    await expect(service.updateProvider(owner.tenantId, owner.userId, { baseUrl: 'http://192.168.1.1/v1' }, {}))
      .rejects.toMatchObject({ status: 403 });
  });

  it('工具策略批量更新与单条/全部重置，写入审计且不影响其他租户', async () => {
    const tenantId = randomUUID();
    const userId = randomUUID();
    await db.insert(schema.tenant).values({ id: tenantId, tenantName: '策略批量校验', tenantCode: tenantId });
    await addMembers(db, tenantId, [userId], Object.values(P));
    await service.updatePolicies(tenantId, userId, {
      toolNames: ['tool_a', 'tool_b', 'tool_a'], enabled: false, requireConfirm: true,
    }, { requestId: 'req-batch', clientIp: '127.0.0.1' });
    expect((await service.view(tenantId)).policies).toEqual([
      { toolName: 'tool_a', enabled: false, requireConfirm: true },
      { toolName: 'tool_b', enabled: false, requireConfirm: true },
    ]);
    await service.updatePolicies(tenantId, userId, { toolNames: ['tool_b'], enabled: true }, {});
    expect((await service.view(tenantId)).policies).toEqual([
      { toolName: 'tool_a', enabled: false, requireConfirm: true },
      { toolName: 'tool_b', enabled: true, requireConfirm: true },
    ]);
    expect(await service.resetPolicies(tenantId, userId, { toolNames: ['tool_a'] }, {}))
      .toEqual({ ok: true, reset: 1 });
    expect((await service.view(tenantId)).policies).toEqual([
      { toolName: 'tool_b', enabled: true, requireConfirm: true },
    ]);
    expect(await service.resetPolicies(tenantId, userId, {}, {})).toEqual({ ok: true, reset: 1 });
    expect((await service.view(tenantId)).policies).toEqual([]);
    expect((await service.view(owner.tenantId)).policies).toEqual([
      { toolName: 'get_sales_orders', enabled: false, requireConfirm: true },
    ]);
    const events = await db.select().from(schema.auditEvent);
    expect(events.some(e => e.tenantId === tenantId && e.payload?.section === 'policy-batch')).toBe(true);
    expect(events.some(e => e.tenantId === tenantId && e.payload?.section === 'policy-reset')).toBe(true);
  });

  it('端点策略：仅允许 https 与本机回环 http，并细分拒绝原因', async () => {
    expect(assertSafeEndpoint('https://api.example.com/v1')).toBe(true);
    expect(modelEndpointProblem('http://192.168.1.1/v1')).toBe('protocol');
    expect(modelEndpointProblem('https://evil.example/v1?x=1')).toBe('query');
    expect(modelEndpointProblem('https://user:pw@api.example.com/v1')).toBe('query');
    expect(modelEndpointProblem('not a url')).toBe('url');
    expect(modelEndpointProblem('')).toBe('empty');
    expect(modelEndpointProblem('http://localhost:11434/v1')).toBeNull();
    expect(normalizeModelBaseUrl('api.example.com/v1/chat/completions/')).toBe('https://api.example.com/v1');
    expect(normalizeModelBaseUrl('localhost:11434/v1/models')).toBe('http://localhost:11434/v1');
    expect(normalizeModelBaseUrl('https://api.example.com/v1/')).toBe('https://api.example.com/v1');
    await expect(service.updateProvider(owner.tenantId, owner.userId, { baseUrl: 'https://evil.example/v1?x=1' }, {}))
      .rejects.toMatchObject({ status: 400 });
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

  it('模型管理中台就绪时 /ai/config 报告 catalog 状态并解除阻塞', async () => {
    const saved = { ...config.ai };
    config.ai = { ...saved, endpoint: '', key: '', model: '' };
    try {
      const tenantId = randomUUID();
      const userId = randomUUID();
      await db.insert(schema.tenant).values({ id: tenantId, tenantName: '中台就绪校验', tenantCode: tenantId });
      await addMembers(db, tenantId, [userId], Object.values(P));
      const before = await service.view(tenantId);
      expect(before.modelReady).toBe(false);
      expect(before).not.toHaveProperty('tenantWhitelisted');
      expect(before.catalog).toEqual({ ready: false, providers: 0, models: 0, defaultModel: null });
      expect(before.blockers).toEqual(['MODEL_CATALOG']);

      const registry = new ModelRegistryService(db, audit);
      const actor = { userId, tenantId, legalEntityId: null, permissions: Object.values(P) };
      const provider = await registry.create(actor, {
        name: '就绪校验渠道', baseUrl: 'http://127.0.0.1:9999/v1', apiKey: 'sk-catalog-ready',
      });
      const noModel = await service.view(tenantId);
      expect(noModel.catalog).toEqual({ ready: false, providers: 0, models: 0, defaultModel: null });
      expect(JSON.stringify(noModel)).not.toContain('sk-catalog-ready');

      await registry.addModel(actor, provider.id, { modelId: 'disabled-model', enabled: false });
      expect((await service.view(tenantId)).catalog.ready).toBe(false);
      await registry.addModel(actor, provider.id, { modelId: 'catalog-model', enabled: true, isDefault: true });
      const after = await service.view(tenantId);
      expect(after.catalog).toEqual({ ready: true, providers: 1, models: 1, defaultModel: 'catalog-model' });
      expect(after.modelReady).toBe(true);
      expect(after.blockers).toEqual([]);

      await registry.update(actor, provider.id, { enabled: false });
      expect((await service.view(tenantId)).catalog).toEqual({ ready: false, providers: 0, models: 0, defaultModel: null });
      expect((await service.view(tenantId)).modelReady).toBe(false);
    } finally {
      config.ai = saved;
    }
  });

  it('AI 用量统计：管理员看全租户、普通用户仅看本人，按日补零并限制天数范围', async () => {
    const today = new Date().toISOString().slice(0, 10);
    const dayOf = (offset: number) => new Date(Date.now() - offset * 86400000).toISOString().slice(0, 10);
    const staffId = randomUUID();
    await addMembers(db, owner.tenantId, [staffId], [P.AI_ASSISTANT_USE]);
    await service.updateAgent(owner.tenantId, owner.userId, { dailyTokenLimit: 120000 }, {});
    await db.insert(schema.aiUsageDaily).values([
      { tenantId: owner.tenantId, userId: owner.userId, usageDate: today, inputTokens: 100, outputTokens: 50, requestCount: 2 },
      { tenantId: owner.tenantId, userId: owner.userId, usageDate: dayOf(1), inputTokens: 10, outputTokens: 5, requestCount: 1 },
      { tenantId: owner.tenantId, userId: owner.userId, usageDate: dayOf(10), inputTokens: 500, outputTokens: 500, requestCount: 1 },
      { tenantId: owner.tenantId, userId: staffId, usageDate: today, inputTokens: 300, outputTokens: 200, requestCount: 3 },
      { tenantId: owner.tenantId, userId: staffId, usageDate: dayOf(2), inputTokens: 40, outputTokens: 10, requestCount: 1 },
      { tenantId: other.tenantId, userId: other.userId, usageDate: today, inputTokens: 999, outputTokens: 999, requestCount: 9 },
    ]);

    const admin = await service.usage(owner.tenantId, owner.userId, owner.permissions, '7');
    expect(admin.scope).toBe('tenant');
    expect(admin.days).toBe(7);
    expect(admin.dailyTokenLimit).toBe(120000);
    expect(admin.totals).toEqual({ inputTokens: 450, outputTokens: 265, totalTokens: 715, requests: 7 });
    expect(admin.today).toEqual({ date: today, inputTokens: 400, outputTokens: 250, totalTokens: 650, requests: 5 });
    expect(admin.filterUserId).toBeNull();
    expect(admin.users.map(u => u.userId).sort()).toEqual([owner.userId, staffId].sort());
    expect(admin.byDate).toHaveLength(7);
    expect(admin.byDate[0]).toEqual({ date: dayOf(6), inputTokens: 0, outputTokens: 0, totalTokens: 0, requests: 0 });
    expect(admin.byDate[6]).toEqual(admin.today);
    expect(admin.byDate[3]).toEqual({ date: dayOf(3), inputTokens: 0, outputTokens: 0, totalTokens: 0, requests: 0 });
    expect(admin.byUser).toEqual([
      { userId: staffId, loginName: staffId, displayName: staffId, inputTokens: 340, outputTokens: 210, totalTokens: 550, requests: 4, todayTokens: 500 },
      { userId: owner.userId, loginName: owner.userId, displayName: owner.userId, inputTokens: 110, outputTokens: 55, totalTokens: 165, requests: 3, todayTokens: 150 },
    ]);

    const self = await service.usage(owner.tenantId, staffId, [P.AI_ASSISTANT_USE], '7');
    expect(self.scope).toBe('self');
    expect(self.totals).toEqual({ inputTokens: 340, outputTokens: 210, totalTokens: 550, requests: 4 });
    expect(self.today).toEqual({ date: today, inputTokens: 300, outputTokens: 200, totalTokens: 500, requests: 3 });
    expect(self.byUser).toHaveLength(1);
    expect(self.byUser[0]).toMatchObject({ userId: staffId, todayTokens: 500 });

    const one = await service.usage(owner.tenantId, owner.userId, owner.permissions, '1');
    expect(one.days).toBe(1);
    expect(one.byDate).toEqual([admin.today]);
    expect(one.totals).toEqual({ inputTokens: 400, outputTokens: 250, totalTokens: 650, requests: 5 });

    const capped = await service.usage(owner.tenantId, owner.userId, owner.permissions, '365');
    expect(capped.days).toBe(90);
    expect(capped.byDate).toHaveLength(90);
    expect(capped.totals).toEqual({ inputTokens: 950, outputTokens: 765, totalTokens: 1715, requests: 8 });

    expect((await service.usage(owner.tenantId, owner.userId, owner.permissions, 'abc')).days).toBe(7);
    expect((await service.usage(owner.tenantId, owner.userId, owner.permissions, '0')).days).toBe(7);
    expect((await service.usage(owner.tenantId, owner.userId, owner.permissions)).byDate).toHaveLength(7);

    const isolated = await service.usage(other.tenantId, other.userId, other.permissions, '7');
    expect(isolated.totals).toEqual({ inputTokens: 999, outputTokens: 999, totalTokens: 1998, requests: 9 });
    expect(isolated.byUser.map((u) => u.userId)).toEqual([other.userId]);
    expect(isolated.dailyTokenLimit).toBe(200000);
  });

  it('用量统计支持管理员按用户筛选，普通用户忽略非法或越权筛选', async () => {
    const today = new Date().toISOString().slice(0, 10);
    const staffId = randomUUID();
    await addMembers(db, owner.tenantId, [staffId], [P.AI_ASSISTANT_USE]);
    await db.insert(schema.aiUsageDaily).values([
      { tenantId: owner.tenantId, userId: staffId, usageDate: today, inputTokens: 40, outputTokens: 20, requestCount: 2 },
    ]);
    await db.insert(schema.aiModelUsageDaily).values([
      {
        tenantId: owner.tenantId, userId: owner.userId, usageDate: today,
        providerKey: 'tenant-a', providerName: '渠道 A', model: 'gpt-a',
        inputTokens: 20, outputTokens: 10, requestCount: 1, costMicros: 30,
      },
      {
        tenantId: owner.tenantId, userId: staffId, usageDate: today,
        providerKey: 'tenant-b', providerName: '渠道 B', model: 'gpt-b',
        inputTokens: 40, outputTokens: 20, requestCount: 2, costMicros: 60,
      },
    ]);
    const filtered = await service.usage(owner.tenantId, owner.userId, owner.permissions, '7', staffId);
    expect(filtered.scope).toBe('tenant');
    expect(filtered.filterUserId).toBe(staffId);
    expect(filtered.totals).toEqual({ inputTokens: 40, outputTokens: 20, totalTokens: 60, requests: 2 });
    expect(filtered.byUser.map(u => u.userId)).toEqual([staffId]);
    expect(filtered.byModel.map(m => m.model)).toEqual(['gpt-b']);
    expect(filtered.costMicros).toBe(60);
    expect(filtered.users.map(u => u.userId)).toContain(owner.userId);
    expect(filtered.users.map(u => u.userId)).toContain(staffId);

    const bad = await service.usage(owner.tenantId, owner.userId, owner.permissions, '7', 'not-a-uuid');
    expect(bad.filterUserId).toBeNull();
    expect(bad.byUser.map(u => u.userId)).toContain(owner.userId);

    const ignored = await service.usage(owner.tenantId, staffId, [P.AI_ASSISTANT_USE], '7', owner.userId);
    expect(ignored.scope).toBe('self');
    expect(ignored.filterUserId).toBeNull();
    expect(ignored.users).toEqual([]);
    expect(ignored.byUser.map(u => u.userId)).toEqual([staffId]);
  });
});

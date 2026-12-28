import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PERMISSIONS as P } from '@nexus/shared';
import { config } from '../src/config';
import * as schema from '../src/db/schema';
import type { Database } from '../src/db/client';
import { addMembers } from './members';
import { AuditService } from '../src/modules/platform/audit.service';
import { RagKnowledgeService } from '../src/modules/ai/rag/service';
import { ModelRegistryService } from '../src/modules/ai/rag/model-registry.service';
import { RagChatService } from '../src/modules/ai/rag/chat.service';
import { ChatAttachmentService } from '../src/modules/ai/rag/chat-attachment.service';

const pg = new PGlite();
const memory = drizzle(pg, { schema });
const db = memory as unknown as Database;
const audit = new AuditService(db);
const rag = new RagKnowledgeService(db, audit);
const models = new ModelRegistryService(db, audit);
const attachments = new ChatAttachmentService(db, audit);
const chat = new RagChatService(db, audit, rag, models, attachments);

const tenantA = randomUUID();
const tenantB = randomUUID();
const admin = { userId: randomUUID(), tenantId: tenantA, legalEntityId: null, permissions: Object.values(P) };
const modelUser = { userId: randomUUID(), tenantId: tenantA, legalEntityId: null, permissions: [P.AI_ASSISTANT_USE, P.AI_MODEL_USE] };
const member = { userId: randomUUID(), tenantId: tenantA, legalEntityId: null, permissions: [P.AI_ASSISTANT_USE] };
const otherAdmin = { userId: randomUUID(), tenantId: tenantB, legalEntityId: null, permissions: Object.values(P) };

const initialAiConfig = { ...config.ai };

beforeAll(async () => {
  await migrate(memory, { migrationsFolder: path.resolve(__dirname, '../migrations') });
  for (const [id, name] of [[tenantA, '模型中台租户A'], [tenantB, '模型中台租户B']] as const) {
    await db.insert(schema.tenant).values({ id, tenantName: name, tenantCode: id });
  }
  await addMembers(db, tenantA, [admin.userId], admin.permissions);
  await addMembers(db, tenantA, [modelUser.userId], [P.AI_ASSISTANT_USE, P.AI_MODEL_USE]);
  await addMembers(db, tenantA, [member.userId], [P.AI_ASSISTANT_USE]);
  await addMembers(db, tenantB, [otherAdmin.userId], otherAdmin.permissions);
  config.ai = { endpoint: '', key: '', model: '' };
}, 30000);

afterAll(async () => {
  config.ai = initialAiConfig;
  await pg.close();
});

describe('AI 模型中台：渠道多模型、获取模型与默认模型', () => {
  it('获取模型、手动添加、启用与默认模型闭环及租户权限隔离', async () => {
    const seen: { url: string; auth: string | undefined; body?: string }[] = [];
    const badId = 'bad' + String.fromCharCode(1) + 'id';
    const server = createServer(async (req, res) => {
      let body = '';
      for await (const chunk of req) body += chunk;
      seen.push({ url: req.url ?? '', auth: req.headers.authorization, body });
      if ((req.url ?? '').endsWith('/models')) {
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({
          object: 'list',
          data: [
            { id: 'gpt-4o-mini', object: 'model' },
            { id: 'gpt-4o', object: 'model' },
            { id: 'deepseek-chat', object: 'model' },
            { id: 'gpt-4o-mini', object: 'model' },
            { id: '   ' },
            { id: badId },
          ],
        }));
        return;
      }
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({
        id: 'chatcmpl-catalog', object: 'chat.completion',
        choices: [{ index: 0, message: { role: 'assistant', content: 'pong' } }],
      }));
    });
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
    const addr = server.address();
    if (!addr || typeof addr === 'string') throw new Error('本机测试服务未启动');
    const baseUrl = `http://127.0.0.1:${addr.port}/v1`;
    try {
      // 不填初始模型也能创建渠道，需先获取或添加模型
      const created = await models.create(admin, { name: '模型中台主渠道', baseUrl, apiKey: 'sk-catalog-secret', maxTokens: 512 });
      await expect(models.test(admin, created.id)).rejects.toMatchObject({ status: 400 });
      const emptyList = await models.list(admin);
      expect(emptyList.items.find(i => i.id === created.id)?.models).toEqual([]);

      const discovered = await models.discover(admin, created.id);
      expect(discovered).toMatchObject({ ok: true, status: 'OK', discovered: 3, added: 3, total: 3 });
      expect(seen.some(r => r.url === '/v1/models' && r.auth === 'Bearer sk-catalog-secret')).toBe(true);

      // 渠道发现的模型默认关闭，需管理员选择启用后才对用户可见
      let listed = await models.list(admin);
      let provider = listed.items.find(i => i.id === created.id)!;
      expect(provider.models.map(m => m.modelId).sort()).toEqual(['deepseek-chat', 'gpt-4o', 'gpt-4o-mini']);
      expect(provider.models.every(m => m.source === 'discovered' && !m.enabled && !m.isDefault)).toBe(true);
      expect(provider.modelsSyncedAt).toBeTruthy();
      expect(provider.modelsSyncStatus).toBe('OK');
      expect(JSON.stringify(listed)).not.toContain('sk-catalog-secret');
      const discoverAudit = (await db.select().from(schema.auditEvent))
        .find(e => e.action === 'ai.model.discover' && e.resourceId === created.id);
      expect(discoverAudit?.payload).toMatchObject({ ok: true, discovered: 3, added: 3 });
      expect(JSON.stringify(discoverAudit?.payload)).not.toContain('sk-catalog-secret');

      // 重复获取幂等，不重复插入
      const again = await models.discover(admin, created.id);
      expect(again).toMatchObject({ ok: true, discovered: 3, added: 0, total: 3 });

      // 手动添加与重复拦截
      const manual = await models.addModel(admin, created.id, {
        modelId: 'local-override', displayName: '本地覆盖模型', enabled: true, contextWindow: 65536,
      });
      expect(manual).toMatchObject({
        modelId: 'local-override', displayName: '本地覆盖模型', source: 'manual',
        enabled: true, isDefault: false, contextWindow: 65536,
      });
      await expect(models.addModel(admin, created.id, { modelId: 'local-override' })).rejects.toMatchObject({ status: 400 });

      // 用户目录仅包含已启用模型，并标注当前账号是否可调用外部模型
      let catalog = await chat.modelCatalog(member);
      expect(catalog.modelUseAllowed).toBe(false);
      expect(catalog.items.map(i => i.model)).toEqual(['local-override']);
      expect(catalog.items[0]).toMatchObject({
        providerId: created.id, name: '模型中台主渠道', model: 'local-override', isDefault: false, hasKey: true,
      });
      expect(JSON.stringify(catalog)).not.toContain('sk-catalog-secret');

      // 启用模型与设置默认模型：全局唯一默认并同步渠道默认字段
      const rows = provider.models;
      const gpt4o = rows.find(m => m.modelId === 'gpt-4o')!;
      const deepseek = rows.find(m => m.modelId === 'deepseek-chat')!;
      await models.updateModel(admin, created.id, gpt4o.id, { enabled: true });
      const asDefault = await models.updateModel(admin, created.id, deepseek.id, { isDefault: true });
      expect(asDefault).toMatchObject({ modelId: 'deepseek-chat', enabled: true, isDefault: true });
      listed = await models.list(admin);
      provider = listed.items.find(i => i.id === created.id)!;
      expect(provider.isDefault).toBe(true);
      expect(provider.model).toBe('deepseek-chat');
      expect(provider.models.filter(m => m.isDefault)).toHaveLength(1);
      expect(provider.models.filter(m => m.enabled).map(m => m.modelId).sort())
        .toEqual(['deepseek-chat', 'gpt-4o', 'local-override']);

      catalog = await chat.modelCatalog(member);
      expect(catalog.items[0]).toMatchObject({ model: 'deepseek-chat', isDefault: true });
      expect(catalog.items.some(i => i.model === 'gpt-4o-mini')).toBe(false);

      // 解析优先级：会话指定 > 个人偏好 > 租户默认；禁用或未启用的模型自动回退
      expect(await models.resolve(admin)).toMatchObject({ source: 'tenant', model: 'deepseek-chat', providerId: created.id });
      expect(await models.resolve(admin, { providerId: created.id, model: 'gpt-4o' }))
        .toMatchObject({ source: 'conversation', model: 'gpt-4o' });
      expect((await models.resolve(admin, { providerId: created.id, model: 'gpt-4o-mini' }))?.model).toBe('deepseek-chat');
      expect((await models.resolve(admin, { providerId: created.id, model: 'not-exist' }))?.model).toBe('deepseek-chat');
      expect((await models.resolve(admin, { model: 'local-override' }))?.model).toBe('local-override');
      expect(await models.resolve(member)).toBeNull();
      expect((await chat.modelCatalog(modelUser)).modelUseAllowed).toBe(true);
      expect((await chat.modelCatalog(admin)).modelUseAllowed).toBe(true);
      await chat.updatePreferences(modelUser, { providerId: created.id, model: 'gpt-4o' });
      expect(await models.resolve(modelUser)).toMatchObject({ source: 'preference', model: 'gpt-4o' });
      await models.updateModel(admin, created.id, gpt4o.id, { enabled: false });
      expect(await models.resolve(modelUser)).toMatchObject({ source: 'tenant', model: 'deepseek-chat' });
      await chat.updatePreferences(modelUser, { providerId: null, model: null });

      // 单模型测试使用指定模型；未知模型 400；默认测试使用默认模型
      seen.length = 0;
      const testedDefault = await models.test(admin, created.id);
      expect(testedDefault).toMatchObject({ ok: true, status: 'OK', model: 'deepseek-chat' });
      const testedMini = await models.test(admin, created.id, { model: 'gpt-4o-mini' });
      expect(testedMini).toMatchObject({ ok: true, model: 'gpt-4o-mini' });
      expect(JSON.parse(seen[0].body ?? '{}')).toMatchObject({ model: 'deepseek-chat' });
      expect(JSON.parse(seen[1].body ?? '{}')).toMatchObject({ model: 'gpt-4o-mini' });
      await expect(models.test(admin, created.id, { model: 'unknown-model' })).rejects.toMatchObject({ status: 400 });

      // 取消默认后按首个启用模型回退；移除默认模型同步清理默认标记
      await models.updateModel(admin, created.id, deepseek.id, { isDefault: false });
      expect((await models.list(admin)).items.find(i => i.id === created.id)?.isDefault).toBe(false);
      expect(await models.resolve(admin)).toMatchObject({ source: 'tenant', model: 'deepseek-chat' });
      await models.updateModel(admin, created.id, deepseek.id, { isDefault: true });
      await expect(models.removeModel(admin, created.id, deepseek.id)).resolves.toEqual({ ok: true });
      listed = await models.list(admin);
      provider = listed.items.find(i => i.id === created.id)!;
      expect(provider.models.some(m => m.modelId === 'deepseek-chat')).toBe(false);
      expect(provider.isDefault).toBe(false);
      expect(provider.model).toBe('local-override');

      // 租户与权限隔离：非管理员不可管理，跨租户不可见
      await expect(models.discover(member, created.id)).rejects.toMatchObject({ status: 403 });
      await expect(models.addModel(member, created.id, { modelId: 'x' })).rejects.toMatchObject({ status: 403 });
      await expect(models.updateModel(member, created.id, manual.id, { enabled: false })).rejects.toMatchObject({ status: 403 });
      await expect(models.removeModel(member, created.id, manual.id)).rejects.toMatchObject({ status: 403 });
      await expect(models.test(member, created.id)).rejects.toMatchObject({ status: 403 });
      await expect(models.discover(otherAdmin, created.id)).rejects.toMatchObject({ status: 404 });
      expect((await models.list(otherAdmin)).items.some(i => i.id === created.id)).toBe(false);
      expect(await models.resolve(otherAdmin)).toBeNull();

      // 编辑单模型（显示名与上下文窗口覆盖），随后删除渠道级联移除模型
      const renamed = await models.updateModel(admin, created.id, manual.id, { displayName: '覆盖模型', contextWindow: 131072 });
      expect(renamed).toMatchObject({ displayName: '覆盖模型', contextWindow: 131072 });
      expect(await models.remove(admin, created.id)).toEqual({ ok: true });
      expect(await db.select().from(schema.aiModel).where(eq(schema.aiModel.providerId, created.id))).toHaveLength(0);
    } finally {
      server.closeAllConnections();
      server.close();
    }
  }, 30000);

  it('获取模型失败处理、无密钥拒绝与越权/缺失资源校验', async () => {
    const server = createServer((_req, res) => {
      res.writeHead(500, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: 'upstream failure' }));
    });
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
    const addr = server.address();
    if (!addr || typeof addr === 'string') throw new Error('本机测试服务未启动');
    try {
      const failing = await models.create(admin, {
        name: '模型中台失败渠道', baseUrl: `http://127.0.0.1:${addr.port}/v1`, apiKey: 'sk-fail-secret',
      });
      const result = await models.discover(admin, failing.id);
      expect(result).toMatchObject({ ok: false, status: 'HTTP 500', discovered: 0, added: 0, total: 0 });
      const listed = await models.list(admin);
      expect(listed.items.find(i => i.id === failing.id)?.modelsSyncStatus).toBe('HTTP 500');
      await expect(models.updateModel(admin, failing.id, randomUUID(), { enabled: true })).rejects.toMatchObject({ status: 404 });
      await expect(models.removeModel(admin, failing.id, randomUUID())).rejects.toMatchObject({ status: 404 });
      await expect(models.update(admin, randomUUID(), { maxTokens: 600 })).rejects.toMatchObject({ status: 404 });
      await models.remove(admin, failing.id);

      const noKey = await models.create(admin, {
        name: '模型中台无密钥渠道', baseUrl: `http://127.0.0.1:${addr.port}/v1`, model: 'manual-model',
      });
      await expect(models.discover(admin, noKey.id)).rejects.toMatchObject({ status: 503 });
      await models.remove(admin, noKey.id);
    } finally {
      server.closeAllConnections();
      server.close();
    }
  }, 30000);

  it('端点安全校验与中转站地址规范化', async () => {
    const server = createServer((req, res) => {
      if ((req.url ?? '').endsWith('/models')) {
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ data: [{ id: 'normalized-model' }] }));
        return;
      }
      res.writeHead(404);
      res.end();
    });
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
    const addr = server.address();
    if (!addr || typeof addr === 'string') throw new Error('本机测试服务未启动');
    try {
      const created = await models.create(admin, {
        name: '规范化渠道', baseUrl: `http://127.0.0.1:${addr.port}/v1/chat/completions/`, apiKey: 'sk-norm',
      });
      const listed = await models.list(admin);
      expect(listed.items.find(i => i.id === created.id)?.baseUrl).toBe(`http://127.0.0.1:${addr.port}/v1`);
      const found = await models.discover(admin, created.id);
      expect(found).toMatchObject({ ok: true, discovered: 1, added: 1 });
      await models.remove(admin, created.id);

      // 协议与查询串分别返回 403 / 400
      await expect(models.create(admin, { name: '协议拦截', baseUrl: 'http://192.168.1.1/v1' }))
        .rejects.toMatchObject({ status: 403, message: expect.stringContaining('https://') });
      await expect(models.create(admin, { name: '查询串拦截', baseUrl: 'https://api.example.com/v1?x=1' }))
        .rejects.toMatchObject({ status: 400 });
    } finally {
      server.closeAllConnections();
      server.close();
    }
  }, 30000);
});

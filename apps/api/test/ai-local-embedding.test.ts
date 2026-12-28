import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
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
import { EmbeddingProviderService, openAiEmbeddingFingerprint } from '../src/modules/ai/rag/embedding-provider.service';
import { RagKnowledgeService } from '../src/modules/ai/rag/service';
import { VectorStore } from '../src/modules/ai/rag/vector-store';
import {
  LOCAL_EMBEDDING_MODELS, LocalEmbeddingRuntime, isSafeLocalModelId, localModelEmbeddingFingerprint,
} from '../src/modules/ai/rag/local-embedding';
import { localEmbed } from '../src/modules/ai/rag/embedding';
import { buildExplicitTools } from '../src/modules/ai/explicit-tools';
import { tenantContext, ToolRegistry } from '../src/modules/ai/tool-spec';
import { describeContracts } from '../src/openapi-contracts';

const pg = new PGlite();
const memory = drizzle(pg, { schema });
const db = memory as unknown as Database;
const audit = new AuditService(db);

const cachedModels = new Set<string>(['BAAI/bge-small-zh-v1.5']);
let failDownload = false;
const embedCalls: { model: string; count: number }[] = [];

const fakeRuntime = {
  cachedModels: () => new Set(cachedModels),
  embed: async (model: string, texts: string[]) => {
    embedCalls.push({ model, count: texts.length });
    const dim = model === 'BAAI/bge-small-zh-v1.5' ? 512 : 768;
    return { dim, vectors: texts.map(text => localEmbed(text, dim)) };
  },
  listModels: async () => ({
    runtime: {
      status: 'READY', python: 'python', pythonDetected: true, version: '6.2.0', torch: '2.14.1',
      scriptPath: 'local-embed.py', modelsDir: '/tmp/local-models', mirror: 'https://hf-mirror.com', error: null,
    },
    models: LOCAL_EMBEDDING_MODELS.map(model => ({ ...model, cached: cachedModels.has(model.id), download: null })),
    cachedIds: [...cachedModels],
  }),
  download: async (modelId: string) => {
    if (failDownload) throw new Error('download failed for sk-secret1234567890');
    cachedModels.add(modelId);
    return { model: modelId, status: 'READY' as const, startedAt: new Date().toISOString() };
  },
};

const embeddings = new EmbeddingProviderService(db, audit, fakeRuntime as unknown as LocalEmbeddingRuntime);
const vectorStore = new VectorStore(db);
const rag = new RagKnowledgeService(db, audit, embeddings, vectorStore);

const tenantA = randomUUID();
const tenantB = randomUUID();
const admin = { userId: randomUUID(), tenantId: tenantA, permissions: Object.values(P) };
const member = { userId: randomUUID(), tenantId: tenantA, permissions: [P.AI_ASSISTANT_USE] };
const otherAdmin = { userId: randomUUID(), tenantId: tenantB, permissions: Object.values(P) };

const initialAiConfig = { ...config.ai };
let localProviderId = '';
let localSpaceId = '';
let localDocId = '';

beforeAll(async () => {
  await migrate(memory, { migrationsFolder: path.resolve(__dirname, '../migrations') });
  for (const [id, name] of [[tenantA, '本地向量租户A'], [tenantB, '本地向量租户B']] as const) {
    await db.insert(schema.tenant).values({ id, tenantName: name, tenantCode: id });
  }
  await addMembers(db, tenantA, [admin.userId], admin.permissions);
  await addMembers(db, tenantA, [member.userId], member.permissions);
  await addMembers(db, tenantB, [otherAdmin.userId], otherAdmin.permissions);
  config.ai = { endpoint: '', key: '', model: '' };
}, 30000);

afterAll(async () => {
  config.ai = initialAiConfig;
  await pg.close();
});

describe('本地向量模型运行时安全边界', () => {
  it('模型 ID 白名单、指纹隔离与缓存扫描', async () => {
    expect(isSafeLocalModelId('BAAI/bge-small-zh-v1.5')).toBe(true);
    expect(isSafeLocalModelId('sentence-transformers/all-MiniLM-L6-v2')).toBe(true);
    expect(isSafeLocalModelId('../etc/passwd')).toBe(false);
    expect(isSafeLocalModelId('BAAI/../../secret')).toBe(false);
    expect(isSafeLocalModelId('a/b/c')).toBe(false);
    expect(isSafeLocalModelId('-bad/model')).toBe(false);
    expect(isSafeLocalModelId('BAAI/model name')).toBe(false);
    expect(isSafeLocalModelId('')).toBe(false);

    const localFp = localModelEmbeddingFingerprint('p1', 'BAAI/bge-small-zh-v1.5', 512);
    expect(localFp).toMatch(/^local:[0-9a-f]{8}:512$/);
    expect(localFp).not.toBe(openAiEmbeddingFingerprint('p1', 'BAAI/bge-small-zh-v1.5', 512));

    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-local-models-'));
    const savedModelsDir = process.env.NEXUS_LOCAL_EMBED_MODELS_DIR;
    const savedMirror = process.env.NEXUS_LOCAL_EMBED_MIRROR;
    const savedPython = process.env.NEXUS_LOCAL_EMBED_PYTHON;
    let runtime: LocalEmbeddingRuntime | null = null;
    try {
      fs.mkdirSync(path.join(dir, 'models--BAAI--bge-small-zh-v1.5', 'snapshots', 'rev1'), { recursive: true });
      fs.writeFileSync(path.join(dir, 'models--BAAI--bge-small-zh-v1.5', 'snapshots', 'rev1', 'config.json'), '{}');
      fs.mkdirSync(path.join(dir, 'models--BAAI--bge-base-zh-v1.5', 'snapshots', 'rev2'), { recursive: true });
      fs.mkdirSync(path.join(dir, 'models--custom--model', 'snapshots', 'r1'), { recursive: true });
      fs.writeFileSync(path.join(dir, 'models--custom--model', 'snapshots', 'r1', 'config.json'), '{}');

      process.env.NEXUS_LOCAL_EMBED_MODELS_DIR = dir;
      runtime = new LocalEmbeddingRuntime();
      expect(runtime.modelsDir()).toBe(path.resolve(dir));
      const cached = runtime.cachedModels();
      expect(cached.has('BAAI/bge-small-zh-v1.5')).toBe(true);
      expect(cached.has('custom/model')).toBe(true);
      expect(cached.has('BAAI/bge-base-zh-v1.5')).toBe(false);

      expect(runtime.mirror()).toBe('https://hf-mirror.com');
      process.env.NEXUS_LOCAL_EMBED_MIRROR = 'http://insecure.example.com';
      expect(runtime.mirror()).toBe('https://hf-mirror.com');
      process.env.NEXUS_LOCAL_EMBED_MIRROR = 'https://mirror.example.com/';
      expect(runtime.mirror()).toBe('https://mirror.example.com');

      await expect(runtime.embed('../evil', ['x'])).rejects.toThrow();
      await expect(runtime.download('../evil')).rejects.toThrow();

      process.env.NEXUS_LOCAL_EMBED_PYTHON = path.join(dir, 'missing-python.exe');
      const info = await runtime.probe(true);
      expect(info.status).toBe('PYTHON_MISSING');
      expect(info.pythonDetected).toBe(false);
      expect(info.error).toBeTruthy();
      expect(info.scriptPath.endsWith('local-embed.py')).toBe(true);
    } finally {
      runtime?.onModuleDestroy();
      if (savedModelsDir === undefined) delete process.env.NEXUS_LOCAL_EMBED_MODELS_DIR;
      else process.env.NEXUS_LOCAL_EMBED_MODELS_DIR = savedModelsDir;
      if (savedMirror === undefined) delete process.env.NEXUS_LOCAL_EMBED_MIRROR;
      else process.env.NEXUS_LOCAL_EMBED_MIRROR = savedMirror;
      if (savedPython === undefined) delete process.env.NEXUS_LOCAL_EMBED_PYTHON;
      else process.env.NEXUS_LOCAL_EMBED_PYTHON = savedPython;
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('本地向量模型配置与隔离', () => {
  it('创建/目录/下载/测试：模型白名单、无密钥落库、错误脱敏与审计', async () => {
    await expect(embeddings.create(admin, {
      name: '非法模型ID', providerType: 'local', model: '../evil',
    })).rejects.toMatchObject({ status: 400 });
    await expect(embeddings.create(admin, {
      name: '未支持模型', providerType: 'local', model: 'evil/model',
    })).rejects.toMatchObject({ status: 400 });
    await expect(embeddings.create(member, {
      name: '无权限', providerType: 'local', model: 'BAAI/bge-small-zh-v1.5',
    })).rejects.toMatchObject({ status: 403 });

    const created = await embeddings.create(admin, {
      name: '本地 BGE 向量', providerType: 'local', model: 'BAAI/bge-small-zh-v1.5',
      apiKey: 'sk-local-should-not-store',
    });
    localProviderId = created.id;
    const list = await embeddings.list(admin);
    const item = list.items.find(i => i.id === localProviderId);
    expect(item).toMatchObject({
      providerType: 'local', baseUrl: 'local://sentence-transformers', model: 'BAAI/bge-small-zh-v1.5',
      dim: 512, hasKey: false, configuredSecrets: [],
    });
    expect(JSON.stringify(list)).not.toContain('sk-local-should-not-store');
    const stored = await loadProviderRow(localProviderId);
    expect(stored?.apiKeyEncrypted).toBeNull();
    expect(stored?.baseUrl).toBe('local://sentence-transformers');
    const createAudit = (await db.select().from(schema.auditEvent))
      .find(e => e.action === 'ai.embedding.create' && e.resourceId === localProviderId);
    expect(createAudit?.payload).toMatchObject({ providerType: 'local', secretKeys: [] });
    expect(JSON.stringify(createAudit?.payload)).not.toContain('sk-local-should-not-store');
    expect(await embeddings.list(otherAdmin)).toEqual({
      builtin: { model: 'local_hash', dim: 384, fingerprint: expect.any(String) }, items: [],
    });

    await expect(embeddings.localModels(member)).rejects.toMatchObject({ status: 403 });
    const catalog = await embeddings.localModels(admin);
    expect(catalog.runtime.status).toBe('READY');
    expect(catalog.runtime.version).toBe('6.2.0');
    expect(catalog.models.find(m => m.id === 'BAAI/bge-small-zh-v1.5')?.cached).toBe(true);
    expect(catalog.models.find(m => m.id === 'BAAI/bge-base-zh-v1.5')?.cached).toBe(false);
    expect(catalog.cachedIds).toContain('BAAI/bge-small-zh-v1.5');

    const downloaded = await embeddings.downloadLocalModel(admin, 'BAAI/bge-base-zh-v1.5');
    expect(downloaded.status).toBe('READY');
    expect(cachedModels.has('BAAI/bge-base-zh-v1.5')).toBe(true);
    const downloadAudit = (await db.select().from(schema.auditEvent))
      .find(e => e.action === 'ai.embedding.local.download');
    expect(downloadAudit?.payload).toMatchObject({ model: 'BAAI/bge-base-zh-v1.5', status: 'READY' });
    await expect(embeddings.downloadLocalModel(admin, 'evil/model')).rejects.toMatchObject({ status: 400 });
    failDownload = true;
    try {
      let message = '';
      try {
        await embeddings.downloadLocalModel(admin, 'BAAI/bge-small-zh-v1.5');
      } catch (error) {
        message = (error as Error).message;
      }
      expect(message).toContain('download failed');
      expect(message).not.toContain('sk-secret1234567890');
    } finally {
      failDownload = false;
    }

    const tested = await embeddings.test(admin, localProviderId);
    expect(tested).toEqual({ ok: true, status: 'OK', dim: 512 });
    expect(embedCalls.some(c => c.model === 'BAAI/bge-small-zh-v1.5')).toBe(true);
    expect((await embeddings.list(admin)).items.find(i => i.id === localProviderId)?.lastTestStatus).toBe('OK');

    cachedModels.delete('BAAI/bge-small-zh-v1.5');
    try {
      const missing = await embeddings.test(admin, localProviderId);
      expect(missing.ok).toBe(false);
      expect(missing.status).toBeTruthy();
    } finally {
      cachedModels.add('BAAI/bge-small-zh-v1.5');
    }

    const vectors = await embeddings.embed({
      kind: 'local', providerId: localProviderId, name: '本地 BGE 向量',
      model: 'BAAI/bge-small-zh-v1.5', dim: 512, fingerprint: localModelEmbeddingFingerprint(localProviderId, 'BAAI/bge-small-zh-v1.5', 512),
    }, ['差旅报销']);
    expect(vectors[0]).toHaveLength(512);
    await expect(embeddings.embed({
      kind: 'local', providerId: localProviderId, name: '维度错误',
      model: 'BAAI/bge-small-zh-v1.5', dim: 768, fingerprint: 'local:00000000:768',
    }, ['差旅报销'])).rejects.toThrow(/512/);
  });
});

describe('本地向量空间与显式工具', () => {
  it('空间绑定本地模型、检索元数据、切换模型重建索引与切换类型清理密钥', async () => {
    cachedModels.add('BAAI/bge-base-zh-v1.5');
    const space = await rag.createSpace(admin, {
      name: '本地向量知识库', description: '本地模型空间', acl: [], enabled: true,
      embeddingProviderId: localProviderId,
    });
    localSpaceId = space.id;
    const spaceView = (await rag.spaces(admin)).find(s => s.id === localSpaceId)!;
    expect(spaceView).toMatchObject({
      embeddingProvider: 'local', embeddingProviderId: localProviderId,
      embeddingModel: 'BAAI/bge-small-zh-v1.5', embeddingDim: 512, reindexRequired: false,
    });
    expect(spaceView.embeddingFingerprint).toMatch(/^local:[0-9a-f]{8}:512$/);

    const doc = await rag.createDocument(admin, {
      spaceId: localSpaceId, title: '本地模型差旅制度', category: 'finance',
      content: '差旅报销需附发票与审批单，住宿标准每晚上限五百元。',
      tags: ['报销'], sourceType: 'text', acl: [], enabled: true,
    });
    localDocId = doc.id;
    const detail = await rag.documentDetail(admin, localDocId);
    expect(detail.chunks[0].embeddingModel).toMatch(/^local:[0-9a-f]{8}:512$/);
    expect(embedCalls.some(c => c.model === 'BAAI/bge-small-zh-v1.5' && c.count > 0)).toBe(true);

    const hit = await rag.search(member, '差旅报销需附发票与审批单', { spaceIds: [localSpaceId] });
    expect(hit.insufficient).toBe(false);
    expect(hit.hits[0]).toMatchObject({
      docId: localDocId, spaceId: localSpaceId, kind: 'doc', sourceUrl: null, sourceName: null, docVersion: 1,
    });
    expect(hit.hits[0].vector).toBeGreaterThan(0.1);

    const updatedDoc = await rag.updateDocument(admin, localDocId, {
      content: '差旅报销需附电子发票与审批单，住宿标准每晚上限六百元。',
    });
    expect(updatedDoc.version).toBe(2);
    const updatedHit = await rag.search(member, '差旅报销 电子发票 审批单', { spaceIds: [localSpaceId] });
    expect(updatedHit.hits[0]).toMatchObject({ docId: localDocId, docVersion: 2 });
    expect(updatedHit.hits[0].excerpt).toContain('电子发票');

    // 切换本地模型 → 维度与指纹变化 → 需重建索引
    const switched = await embeddings.update(admin, localProviderId, { model: 'BAAI/bge-base-zh-v1.5' });
    expect(switched.id).toBe(localProviderId);
    const staleSpace = (await rag.spaces(admin)).find(s => s.id === localSpaceId)!;
    expect(staleSpace).toMatchObject({
      embeddingModel: 'BAAI/bge-base-zh-v1.5', embeddingDim: 768, reindexRequired: true,
    });
    expect(staleSpace.embeddingFingerprint).toMatch(/^local:[0-9a-f]{8}:768$/);
    expect((await rag.search(member, '差旅报销 电子发票', { spaceIds: [localSpaceId] })).hits).toHaveLength(0);
    const reindexed = await rag.reindexSpace(admin, localSpaceId);
    expect(reindexed.documents).toBe(1);
    expect((await rag.spaces(admin)).find(s => s.id === localSpaceId)?.reindexRequired).toBe(false);
    const reindexedHit = await rag.search(member, '差旅报销 电子发票', { spaceIds: [localSpaceId] });
    expect(reindexedHit.hits.length).toBeGreaterThan(0);
    expect((await rag.documentDetail(admin, localDocId)).chunks[0].embeddingModel).toMatch(/^local:[0-9a-f]{8}:768$/);
    expect(await embeddings.test(admin, localProviderId)).toEqual({ ok: true, status: 'OK', dim: 768 });

    // 切换为 OpenAI 兼容类型：必须显式提供安全端点，密钥加密不回显
    await expect(embeddings.update(admin, localProviderId, { providerType: 'openai' }))
      .rejects.toMatchObject({ status: 400 });
    await expect(embeddings.update(admin, localProviderId, {
      providerType: 'openai', baseUrl: 'http://192.168.1.10/v1',
    })).rejects.toMatchObject({ status: 403 });
    const secretKey = '{{SECRET_local2openai}}';
    await embeddings.update(admin, localProviderId, {
      providerType: 'openai', baseUrl: 'http://127.0.0.1:9/v1', apiKey: secretKey,
    });
    const afterSwitch = await loadProviderRow(localProviderId);
    expect(afterSwitch?.providerType).toBe('openai');
    expect(afterSwitch?.apiKeyEncrypted).toMatch(/^v1\./);
    expect(afterSwitch?.apiKeyEncrypted).not.toContain(secretKey);
    const openAiList = await embeddings.list(admin);
    expect(openAiList.items.find(i => i.id === localProviderId)).toMatchObject({ providerType: 'openai', hasKey: true });
    expect(JSON.stringify(openAiList)).not.toContain(secretKey);
    const updateAudits = (await db.select().from(schema.auditEvent))
      .filter(e => e.action === 'ai.embedding.update' && e.resourceId === localProviderId);
    expect(updateAudits[updateAudits.length - 1]?.payload).toMatchObject({ providerType: 'openai', secretKeys: ['apiKey'] });
    expect(JSON.stringify(updateAudits[updateAudits.length - 1]?.payload)).not.toContain(secretKey);

    // 切回本地类型：清空密钥与端点，维度回到目录默认值
    await embeddings.update(admin, localProviderId, {
      providerType: 'local', model: 'BAAI/bge-small-zh-v1.5',
    });
    const backToLocal = await loadProviderRow(localProviderId);
    expect(backToLocal).toMatchObject({
      providerType: 'local', baseUrl: 'local://sentence-transformers', model: 'BAAI/bge-small-zh-v1.5', dim: 512,
    });
    expect(backToLocal?.apiKeyEncrypted).toBeNull();
    const lastAudit = (await db.select().from(schema.auditEvent))
      .filter(e => e.action === 'ai.embedding.update' && e.resourceId === localProviderId).pop();
    expect(lastAudit?.payload).toMatchObject({ providerType: 'local', secretKeys: [] });

    // 被空间引用时不可删除
    await expect(embeddings.remove(admin, localProviderId)).rejects.toMatchObject({ status: 400 });
    await expect(embeddings.update(otherAdmin, localProviderId, { name: '越权' })).rejects.toMatchObject({ status: 404 });
    await rag.reindexSpace(admin, localSpaceId);
  }, 30000);

  it('显式工具 rag_knowledge_search 复用新 RAG 权限与引用元数据', async () => {
    const restricted = await rag.createSpace(admin, { name: '财务机密空间', acl: ['role:finance'], enabled: true });
    await rag.createDocument(admin, {
      spaceId: restricted.id, title: '财务机密差旅补充', category: 'finance',
      content: '差旅报销机密补充：超标住宿需董事长书面批准。', tags: [], sourceType: 'text', acl: [], enabled: true,
    });
    const spec = buildExplicitTools(db, { knowledge: true, rag }).find(s => s.name === 'rag_knowledge_search')!;
    expect(spec.requiredPermissions).toEqual([P.AI_ASSISTANT_USE]);

    const ctx = tenantContext(db, audit, {
      tenantId: tenantA, userId: member.userId, permissions: [P.AI_ASSISTANT_USE],
    }, {});
    const result = await new ToolRegistry().call(spec, { question: '差旅报销 电子发票' }, ctx);
    expect(result.confirmRequired).toBeUndefined();
    expect(result.content.startsWith('<untrusted_data>')).toBe(true);
    const payload = JSON.parse(result.content.replace(/^<untrusted_data>/, '').replace(/<\/untrusted_data>$/, '')) as {
      insufficient: boolean;
      hits: { docId: string; title: string; kind: string; sourceUrl: string | null; sourceName: string | null; docVersion: number; content: string }[];
    };
    expect(payload.insufficient).toBe(false);
    const hit = payload.hits.find(h => h.title === '本地模型差旅制度');
    expect(hit).toMatchObject({ kind: 'doc', sourceUrl: null, sourceName: null, docVersion: 2 });
    expect(hit?.content).toContain('电子发票');
    expect(JSON.stringify(payload)).not.toContain('财务机密差旅补充');

    const outsiderCtx = tenantContext(db, audit, {
      tenantId: tenantA, userId: otherAdmin.userId, permissions: [P.AI_ASSISTANT_USE],
    }, {});
    await expect(new ToolRegistry().call(spec, { question: '差旅报销' }, outsiderCtx))
      .rejects.toThrow(/成员/);
  });

  it('本地向量模型路由登记 OpenAPI 契约', () => {
    const paths: Record<string, Record<string, unknown>> = {
      '/api/v1/ai/embeddings/local/models': { get: { operationId: 'get-local-models' } },
      '/api/v1/ai/embeddings/local/models/download': { post: { operationId: 'post-local-download' } },
    };
    const doc = describeContracts({ openapi: '3.0.0', info: { title: 'contract-test', version: '1' }, paths } as never);
    const catalog = doc.paths['/api/v1/ai/embeddings/local/models'] as unknown as {
      get: { parameters?: { name: string }[]; responses?: Record<string, unknown> };
    };
    expect(catalog.get.parameters?.some(p => p.name === 'refresh')).toBe(true);
    expect(catalog.get.responses).toBeTruthy();
    const download = doc.paths['/api/v1/ai/embeddings/local/models/download'] as unknown as {
      post: { requestBody?: unknown; responses?: Record<string, unknown> };
    };
    expect(download.post.requestBody).toBeTruthy();
    expect(download.post.responses).toBeTruthy();
  });
});

async function loadProviderRow(id: string) {
  const [row] = await db.select().from(schema.aiEmbeddingProvider).where(eq(schema.aiEmbeddingProvider.id, id));
  return row ?? null;
}

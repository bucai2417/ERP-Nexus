import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PERMISSIONS as P } from '@nexus/shared';
import * as schema from '../src/db/schema';
import type { Database } from '../src/db/client';
import { addMembers } from './members';
import { AuditService } from '../src/modules/platform/audit.service';
import { RagKnowledgeService } from '../src/modules/ai/rag/service';
import { KbConnectorService } from '../src/modules/ai/rag/connector.service';
import { feishuBaseUrl } from '../src/modules/ai/rag/feishu-client';
import { describeContracts } from '../src/openapi-contracts';

const pg = new PGlite();
const memory = drizzle(pg, { schema });
const db = memory as unknown as Database;
const audit = new AuditService(db);
const rag = new RagKnowledgeService(db, audit);
const connectors = new KbConnectorService(db, audit, rag);

const tenantA = randomUUID();
const tenantB = randomUUID();
const admin = { userId: randomUUID(), tenantId: tenantA, legalEntityId: null, permissions: Object.values(P) };
const member = { userId: randomUUID(), tenantId: tenantA, legalEntityId: null, permissions: [P.AI_ASSISTANT_USE] };
const otherAdmin = { userId: randomUUID(), tenantId: tenantB, legalEntityId: null, permissions: Object.values(P) };

const APP_SECRET = 'sec_test_secret';
let feishuPort = 0;
let savedBase: string | undefined;
let savedAllowLocal: string | undefined;
const docContents: Record<string, string> = {};

const feishuServer = createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', 'http://127.0.0.1');
  const send = (body: unknown) => {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify(body));
  };
  if (req.method === 'POST' && url.pathname === '/open-apis/auth/v3/tenant_access_token/internal') {
    let raw = '';
    for await (const chunk of req) raw += chunk;
    const body = JSON.parse(raw || '{}') as { app_id?: string; app_secret?: string };
    if (body.app_id === 'cli_test' && body.app_secret === APP_SECRET) {
      send({ code: 0, tenant_access_token: 't-feishu-test', expire: 7200 });
    } else {
      send({ code: 10003, msg: 'invalid app credentials' });
    }
    return;
  }
  if (req.headers.authorization !== 'Bearer t-feishu-test') {
    send({ code: 99991663, msg: 'invalid access token' });
    return;
  }
  if (req.method === 'GET' && url.pathname === '/open-apis/wiki/v2/spaces') {
    send({
      code: 0,
      data: {
        items: [
          { space_id: 'sp1', name: '研发空间', description: '研发制度与规范' },
          { space_id: 'sp2', name: '运营空间', description: '运营手册' },
        ],
        has_more: false, page_token: '',
      },
    });
    return;
  }
  const nodesMatch = url.pathname.match(/^\/open-apis\/wiki\/v2\/spaces\/([^/]+)\/nodes$/);
  if (req.method === 'GET' && nodesMatch) {
    const spaceId = decodeURIComponent(nodesMatch[1]);
    const parent = url.searchParams.get('parent_node_token');
    let items: Record<string, unknown>[] = [];
    if (spaceId === 'sp1' && !parent) {
      items = [
        { node_token: 'nodeA', obj_type: 'docx', obj_token: 'docA', title: '研发规范', parent_node_token: '', has_child: true, space_id: 'sp1' },
        { node_token: 'nodeSheet', obj_type: 'sheet', obj_token: 'sheetA', title: '排期表', parent_node_token: '', has_child: false, space_id: 'sp1' },
      ];
    } else if (spaceId === 'sp1' && parent === 'nodeA') {
      items = [
        { node_token: 'nodeB', obj_type: 'docx', obj_token: 'docB', title: '发布流程', parent_node_token: 'nodeA', has_child: false, space_id: 'sp1' },
      ];
    } else if (spaceId === 'sp1' && parent === 'root1') {
      items = [
        { node_token: 'nodeC', obj_type: 'docx', obj_token: 'docC', title: '根文档子节点', parent_node_token: 'root1', has_child: false, space_id: 'sp1' },
      ];
    }
    send({ code: 0, data: { items, has_more: false, page_token: '' } });
    return;
  }
  if (req.method === 'GET' && url.pathname === '/open-apis/wiki/v2/spaces/get_node') {
    const token = url.searchParams.get('token');
    if (token === 'root1') {
      send({
        code: 0,
        data: {
          node: {
            node_token: 'root1', obj_type: 'docx', obj_token: 'docRoot', title: '研发总纲',
            parent_node_token: '', has_child: true, space_id: 'sp1',
          },
        },
      });
    } else {
      send({ code: 131006, msg: 'node not found' });
    }
    return;
  }
  const docMatch = url.pathname.match(/^\/open-apis\/docx\/v1\/documents\/([^/]+)\/raw_content$/);
  if (req.method === 'GET' && docMatch) {
    const documentId = decodeURIComponent(docMatch[1]);
    const content = docContents[documentId];
    if (content === undefined) {
      send({ code: 1770002, msg: 'document not found' });
      return;
    }
    send({ code: 0, data: { content } });
    return;
  }
  res.writeHead(404, { 'content-type': 'application/json' });
  res.end(JSON.stringify({ code: 404, msg: 'not found' }));
});

function listen(server: Server): Promise<number> {
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      if (!addr || typeof addr === 'string') reject(new Error('测试服务未启动'));
      else resolve(addr.port);
    });
  });
}

let spaceId = '';
let space2Id = '';
let connectorId = '';
let rootConnectorId = '';

beforeAll(async () => {
  await migrate(memory, { migrationsFolder: path.resolve(__dirname, '../migrations') });
  for (const [id, name] of [[tenantA, '连接器租户A'], [tenantB, '连接器租户B']] as const) {
    await db.insert(schema.tenant).values({ id, tenantName: name, tenantCode: id });
  }
  await addMembers(db, tenantA, [admin.userId], admin.permissions);
  await addMembers(db, tenantA, [member.userId], member.permissions);
  await addMembers(db, tenantB, [otherAdmin.userId], otherAdmin.permissions);
  docContents.docA = '研发规范：所有接口必须进行参数校验、权限校验与审计记录，禁止越权访问。';
  docContents.docB = '发布流程：上线前需完成代码评审、自动化测试与灰度验证。';
  docContents.docRoot = '研发总纲：遵循安全开发生命周期，落实最小权限与纵深防御。';
  docContents.docC = '子节点说明：根节点下的补充规范，包含变更评审要求。';
  savedBase = process.env.NEXUS_FEISHU_API_BASE;
  savedAllowLocal = process.env.NEXUS_FEISHU_ALLOW_LOCAL;
  feishuPort = await listen(feishuServer);
  process.env.NEXUS_FEISHU_API_BASE = `http://127.0.0.1:${feishuPort}`;
  process.env.NEXUS_FEISHU_ALLOW_LOCAL = '1';
  const pub = await rag.createSpace(admin, { name: '飞书同步库', acl: [], enabled: true });
  spaceId = pub.id;
  const second = await rag.createSpace(admin, { name: '飞书根节点库', acl: [], enabled: true });
  space2Id = second.id;
}, 30000);

afterAll(async () => {
  if (savedBase === undefined) delete process.env.NEXUS_FEISHU_API_BASE;
  else process.env.NEXUS_FEISHU_API_BASE = savedBase;
  if (savedAllowLocal === undefined) delete process.env.NEXUS_FEISHU_ALLOW_LOCAL;
  else process.env.NEXUS_FEISHU_ALLOW_LOCAL = savedAllowLocal;
  feishuServer.closeAllConnections();
  feishuServer.close();
  await pg.close();
});

describe('外部知识库连接器：飞书知识库同步', () => {
  it('飞书地址限制：仅 HTTPS 或显式开启的本机回环地址', () => {
    process.env.NEXUS_FEISHU_API_BASE = 'http://127.0.0.1:9999';
    delete process.env.NEXUS_FEISHU_ALLOW_LOCAL;
    expect(() => feishuBaseUrl()).toThrow();
    process.env.NEXUS_FEISHU_ALLOW_LOCAL = '1';
    expect(feishuBaseUrl()).toBe('http://127.0.0.1:9999');
    process.env.NEXUS_FEISHU_API_BASE = 'http://evil.example.com';
    expect(() => feishuBaseUrl()).toThrow();
    process.env.NEXUS_FEISHU_API_BASE = 'https://open.feishu.cn/v1?redirect=http://127.0.0.1';
    expect(feishuBaseUrl()).toBe('https://open.feishu.cn');
    process.env.NEXUS_FEISHU_API_BASE = `http://127.0.0.1:${feishuPort}`;
  });

  it('连接器 CRUD：权限校验、名称唯一、密钥加密不回显、审计仅记录键名', async () => {
    await expect(connectors.create(member, {
      name: '无权限', spaceId, appId: 'cli_test', appSecret: APP_SECRET,
    })).rejects.toMatchObject({ status: 403 });

    const created = await connectors.create(admin, {
      name: '研发飞书库', spaceId, appId: 'cli_test', appSecret: APP_SECRET,
      wikiSpaceId: 'sp1', category: '研发', tags: ['飞书', '规范'], acl: [],
      syncIntervalMinutes: 60, maxDocuments: 50, enabled: true,
    });
    connectorId = created.id;
    expect(created).toMatchObject({
      name: '研发飞书库', provider: 'feishu', spaceId, appId: 'cli_test',
      hasSecret: true, configuredSecrets: ['appSecret'], wikiSpaceId: 'sp1',
      category: '研发', tags: ['飞书', '规范'], syncIntervalMinutes: 60, maxDocuments: 50, enabled: true,
      documentCount: 0, lastSyncStatus: null,
    });
    expect(JSON.stringify(created)).not.toContain(APP_SECRET);

    const [stored] = await db.select().from(schema.aiKbConnector).where(eq(schema.aiKbConnector.id, created.id));
    expect(stored.appSecretEncrypted.startsWith('v1.')).toBe(true);
    expect(stored.appSecretEncrypted).not.toContain(APP_SECRET);

    await expect(connectors.create(admin, {
      name: '研发飞书库', spaceId, appId: 'cli_test', appSecret: APP_SECRET,
    })).rejects.toMatchObject({ status: 400 });

    const listed = await connectors.list(admin);
    expect(listed).toHaveLength(1);
    expect(JSON.stringify(listed)).not.toContain(APP_SECRET);
    await expect(connectors.list(member)).rejects.toMatchObject({ status: 403 });
    expect(await connectors.list(otherAdmin)).toHaveLength(0);
    await expect(connectors.test(otherAdmin, created.id)).rejects.toMatchObject({ status: 404 });

    const updated = await connectors.update(admin, created.id, {
      name: '研发飞书库（改）', syncIntervalMinutes: 30, rootNodeToken: null,
    });
    expect(updated.name).toBe('研发飞书库（改）');
    expect(updated.hasSecret).toBe(true);
    expect(updated.syncIntervalMinutes).toBe(30);
    expect(updated.nextSyncAt).not.toBeNull();

    const createAudit = (await db.select().from(schema.auditEvent).where(eq(schema.auditEvent.tenantId, tenantA)))
      .find(row => row.action === 'ai.rag.connector.create');
    expect(createAudit?.payload).toMatchObject({ secretKeys: ['appSecret'] });
    expect(JSON.stringify(createAudit?.payload)).not.toContain(APP_SECRET);
  });

  it('测试连接：成功返回知识空间，失败经脱敏返回且不泄露密钥', async () => {
    const ok = await connectors.test(admin, connectorId);
    expect(ok.ok).toBe(true);
    expect(ok.spaces).toBe(2);
    expect(ok.status).toContain('研发空间');

    const bad = await connectors.create(admin, {
      name: '错误凭据连接器', spaceId, appId: 'cli_bad', appSecret: 'wrong_secret_value',
    });
    const failed = await connectors.test(admin, bad.id);
    expect(failed.ok).toBe(false);
    expect(failed.status).not.toContain('wrong_secret_value');
    expect(failed.status).toContain('invalid app credentials');
    const rows = await connectors.list(admin);
    expect(rows.find(r => r.id === bad.id)?.lastTestStatus).toBe(failed.status);
    expect(JSON.stringify(rows)).not.toContain('wrong_secret_value');
    await connectors.remove(admin, bad.id);
  });

  it('在线浏览：读取知识空间、逐层浏览节点、权限与租户隔离、错误脱敏', async () => {
    await expect(connectors.discover(member, connectorId, {})).rejects.toMatchObject({ status: 403 });
    await expect(connectors.discover(otherAdmin, connectorId, {})).rejects.toMatchObject({ status: 404 });

    const root = await connectors.discover(admin, connectorId, {});
    expect(root.spaces.map(s => s.spaceId)).toEqual(['sp1', 'sp2']);
    expect(root.spaces[0]).toMatchObject({ spaceId: 'sp1', name: '研发空间', description: '研发制度与规范' });
    expect(root.wikiSpaceId).toBe('sp1');
    expect(root.hasMore).toBe(false);
    expect(root.nodes.map(n => n.nodeToken)).toEqual(['nodeA', 'nodeSheet']);
    expect(root.nodes[0]).toMatchObject({
      nodeToken: 'nodeA', objType: 'docx', objToken: 'docA', title: '研发规范', hasChild: true,
    });

    const children = await connectors.discover(admin, connectorId, { wikiSpaceId: 'sp1', parentNodeToken: 'nodeA' });
    expect(children.spaces).toEqual([]);
    expect(children.wikiSpaceId).toBe('sp1');
    expect(children.nodes).toHaveLength(1);
    expect(children.nodes[0]).toMatchObject({
      nodeToken: 'nodeB', title: '发布流程', parentNodeToken: 'nodeA', hasChild: false,
    });

    const otherSpace = await connectors.discover(admin, connectorId, { wikiSpaceId: 'sp2' });
    expect(otherSpace.wikiSpaceId).toBe('sp2');
    expect(otherSpace.nodes).toEqual([]);

    await expect(connectors.discover(admin, connectorId, { wikiSpaceId: 'missing_space' }))
      .rejects.toMatchObject({ status: 400, message: expect.stringContaining('知识空间') });

    const noSpace = await connectors.create(admin, {
      name: '无空间浏览', spaceId, appId: 'cli_test', appSecret: APP_SECRET,
      syncIntervalMinutes: 0, enabled: false,
    });
    try {
      await expect(connectors.discover(admin, noSpace.id, { parentNodeToken: 'nodeA' }))
        .rejects.toMatchObject({ status: 400, message: expect.stringContaining('知识空间') });
      const auto = await connectors.discover(admin, noSpace.id, {});
      expect(auto.wikiSpaceId).toBeNull();
      expect(auto.nodes).toEqual([]);
      expect(auto.spaces).toHaveLength(2);
    } finally {
      await connectors.remove(admin, noSpace.id);
    }

    const bad = await connectors.create(admin, {
      name: '错误凭据浏览', spaceId, appId: 'cli_bad', appSecret: 'wrong_secret_value',
      syncIntervalMinutes: 0, enabled: false,
    });
    try {
      let caught: unknown;
      try {
        await connectors.discover(admin, bad.id, {});
      } catch (err) {
        caught = err;
      }
      expect(caught).toMatchObject({ status: 400 });
      expect((caught as Error).message).toContain('invalid app credentials');
      expect((caught as Error).message).not.toContain('wrong_secret_value');
    } finally {
      await connectors.remove(admin, bad.id);
    }
  });

  it('同步飞书知识空间：遍历子节点、跳过非文档、增量更新与重复内容跳过', async () => {
    const first = await connectors.sync(admin, connectorId);
    expect(first).toMatchObject({
      connectorId, status: 'SYNCED', created: 2, updated: 0, unchanged: 0, skipped: 1, failed: 0,
      spaces: 1, nodes: 2,
    });
    expect(first.error).toBeUndefined();

    const docs = (await rag.documents(admin, { spaceId, page: 1, size: 20 })).items;
    expect(docs).toHaveLength(2);
    expect(docs.map(d => d.title).sort()).toEqual(['发布流程', '研发规范']);
    const docA = docs.find(d => d.title === '研发规范')!;
    const docB = docs.find(d => d.title === '发布流程')!;
    expect(docA.externalId).toBe(`feishu:${connectorId}:nodeA`);
    expect(docA.sourceName).toBe('飞书知识库 · 研发空间');
    expect(docA.category).toBe('研发');
    expect(docA.tags).toEqual(['飞书', '规范']);
    const detailB = await rag.documentDetail(admin, docB.id);
    const [docBRow] = await db.select().from(schema.aiKbDocument).where(eq(schema.aiKbDocument.id, docB.id));
    expect(docBRow.metadata).toMatchObject({ connectorId, provider: 'feishu', nodeToken: 'nodeB', objType: 'docx' });
    expect(detailB.chunkCount).toBeGreaterThan(0);

    const hits = await rag.search(member, '研发规范 参数校验 权限校验');
    expect(hits.hits.some(h => h.docId === docA.id)).toBe(true);

    const afterList = await connectors.list(admin);
    expect(afterList.find(r => r.id === connectorId)).toMatchObject({
      documentCount: 2, lastSyncStatus: 'SYNCED', lastSyncError: null,
    });

    const second = await connectors.sync(admin, connectorId);
    expect(second).toMatchObject({ status: 'SYNCED', created: 0, updated: 0, unchanged: 2, skipped: 1, failed: 0, nodes: 2 });

    docContents.docB = '发布流程：上线前需完成代码评审、自动化测试、灰度验证与回滚演练。';
    const third = await connectors.sync(admin, connectorId);
    expect(third).toMatchObject({ status: 'SYNCED', created: 0, updated: 1, unchanged: 1, skipped: 1, failed: 0 });
    const detailB2 = await rag.documentDetail(admin, docB.id);
    expect(detailB2.activeVersion).toBe(2);
    expect(detailB2.chunks.every(c => c.version === 2)).toBe(true);
    expect((await rag.search(member, '灰度验证 回滚演练')).hits.some(h => h.docId === docB.id)).toBe(true);

    docContents.docB = docContents.docA;
    const fourth = await connectors.sync(admin, connectorId);
    expect(fourth).toMatchObject({ status: 'SYNCED', created: 0, updated: 0, unchanged: 1, skipped: 2, failed: 0 });
    docContents.docB = '发布流程：上线前需完成代码评审、自动化测试与灰度验证。';

    const logs = await rag.syncLog(admin, 50, spaceId);
    expect(logs.some(l => l.action === 'connector_sync')).toBe(true);
    const auditRows = await db.select().from(schema.auditEvent).where(eq(schema.auditEvent.tenantId, tenantA));
    expect(auditRows.some(r => r.action === 'ai.rag.connector.sync')).toBe(true);
    expect(JSON.stringify(auditRows)).not.toContain(APP_SECRET);
  });

  it('根节点定向同步、指定空间不存在与定时调度扫描到期连接器', async () => {
    const rootConnector = await connectors.create(admin, {
      name: '根节点同步', spaceId: space2Id, appId: 'cli_test', appSecret: APP_SECRET,
      wikiSpaceId: 'sp1', rootNodeToken: 'root1', maxDocuments: 10, syncIntervalMinutes: 120, enabled: true,
    });
    rootConnectorId = rootConnector.id;
    const synced = await connectors.sync(admin, rootConnectorId);
    expect(synced).toMatchObject({ status: 'SYNCED', created: 2, updated: 0, unchanged: 0, skipped: 0, failed: 0, nodes: 2 });
    const docs = (await rag.documents(admin, { spaceId: space2Id, page: 1, size: 20 })).items;
    expect(docs.map(d => d.title).sort()).toEqual(['根文档子节点', '研发总纲']);

    // 指定不存在的飞书知识空间 → 同步失败并记录错误
    await connectors.update(admin, rootConnectorId, { wikiSpaceId: 'missing_space' });
    const failed = await connectors.sync(admin, rootConnectorId);
    expect(failed.status).toBe('FAILED');
    expect(failed.error).toContain('知识空间');
    const afterFail = (await connectors.list(admin)).find(r => r.id === rootConnectorId);
    expect(afterFail?.lastSyncStatus).toBe('FAILED');
    expect(afterFail?.lastSyncError).toContain('知识空间');

    // 恢复配置并置为到期，由调度入口批量同步
    await connectors.update(admin, rootConnectorId, { wikiSpaceId: 'sp1' });
    await db.update(schema.aiKbConnector)
      .set({ nextSyncAt: new Date(Date.now() - 60000) })
      .where(eq(schema.aiKbConnector.id, rootConnectorId));
    const due = await connectors.syncDue();
    expect(due).toMatchObject({ tenants: 2, checked: 1, updated: 0, unchanged: 1, failed: 0 });
    const again = await connectors.syncDue();
    expect(again.checked).toBe(0);

    const auditRows = await db.select().from(schema.auditEvent).where(eq(schema.auditEvent.tenantId, tenantA));
    expect(auditRows.some(r => r.action === 'ai.rag.connector.sync')).toBe(true);
  });

  it('文档来源筛选：区分外部同步与本地维护文档', async () => {
    const externalDocs = await rag.documents(admin, { spaceId, source: 'external', page: 1, size: 20 });
    expect(externalDocs.total).toBe(2);
    expect(externalDocs.items.every(d => Boolean(d.externalId))).toBe(true);

    const filterSpace = await rag.createSpace(admin, { name: '来源筛选库', acl: [], enabled: true });
    await rag.createDocument(admin, {
      spaceId: filterSpace.id, title: '本地制度', category: '研发', kind: 'doc',
      content: '本地维护的制度文档：包含考勤、报销与请假流程说明。',
      tags: [], sourceType: 'text', acl: [], enabled: true,
    });
    await rag.createDocument(admin, {
      spaceId: filterSpace.id, title: '外部标记文档', category: '研发', kind: 'doc',
      content: '带外部编号的文档：用于验证来源筛选能够区分外部同步内容。',
      externalId: 'manual:ext:1', tags: [], sourceType: 'text', acl: [], enabled: true,
    });

    const external = await rag.documents(admin, { spaceId: filterSpace.id, source: 'external', page: 1, size: 20 });
    expect(external.total).toBe(1);
    expect(external.items[0]?.title).toBe('外部标记文档');
    const local = await rag.documents(admin, { spaceId: filterSpace.id, source: 'local', page: 1, size: 20 });
    expect(local.total).toBe(1);
    expect(local.items[0]?.title).toBe('本地制度');
    const all = await rag.documents(admin, { spaceId: filterSpace.id, page: 1, size: 20 });
    expect(all.total).toBe(2);
  });

  it('删除连接器保留已同步文档，且连接器路由已登记契约', async () => {
    await expect(connectors.remove(member, connectorId)).rejects.toMatchObject({ status: 403 });
    await expect(connectors.remove(otherAdmin, connectorId)).rejects.toMatchObject({ status: 404 });
    const removed = await connectors.remove(admin, connectorId);
    expect(removed).toEqual({ ok: true });
    expect((await connectors.list(admin)).some(r => r.id === connectorId)).toBe(false);
    const docs = (await rag.documents(admin, { spaceId, page: 1, size: 20 })).items;
    expect(docs).toHaveLength(2);

    const doc = describeContracts({
      openapi: '3.0.0', info: { title: 'contract-connector', version: '1' },
      paths: {
        '/api/v1/ai/rag/connectors': { get: { operationId: 'list' }, post: { operationId: 'create' } },
        '/api/v1/ai/rag/connectors/{id}': { patch: { operationId: 'update' }, delete: { operationId: 'remove' } },
        '/api/v1/ai/rag/connectors/{id}/test': { post: { operationId: 'test' } },
        '/api/v1/ai/rag/connectors/{id}/sync': { post: { operationId: 'sync' } },
        '/api/v1/ai/rag/connectors/{id}/discover': { post: { operationId: 'discover' } },
      },
    } as never);
    expect(Object.keys(doc.paths)).toHaveLength(5);
    expect(doc.paths['/api/v1/ai/rag/connectors/{id}/sync'].post?.requestBody).toBeUndefined();
    expect(doc.paths['/api/v1/ai/rag/connectors/{id}/discover'].post?.requestBody).toBeTruthy();
    expect(doc.paths['/api/v1/ai/rag/connectors'].post?.requestBody).toBeTruthy();
  });
});

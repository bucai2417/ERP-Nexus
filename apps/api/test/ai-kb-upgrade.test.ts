import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { randomUUID } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import { PGlite } from '@electric-sql/pglite';
import { vector } from '@electric-sql/pglite/vector';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PERMISSIONS as P } from '@nexus/shared';
import { config } from '../src/config';
import * as schema from '../src/db/schema';
import type { Database } from '../src/db/client';
import { withTenant } from '../src/db/tenant-tx';
import { addMembers } from './members';
import { AuditService } from '../src/modules/platform/audit.service';
import { RagKnowledgeService } from '../src/modules/ai/rag/service';
import { EmbeddingProviderService } from '../src/modules/ai/rag/embedding-provider.service';
import { VectorStore } from '../src/modules/ai/rag/vector-store';
import { localEmbed } from '../src/modules/ai/rag/embedding';
import { parseDocument } from '../src/modules/ai/rag/parsers';
import { fetchUrlDocument } from '../src/modules/ai/rag/url-fetch';
import { describeContracts } from '../src/openapi-contracts';

const pg = new PGlite({ extensions: { vector } });
const memory = drizzle(pg, { schema });
const db = memory as unknown as Database;
const audit = new AuditService(db);
const embeddings = new EmbeddingProviderService(db, audit);
const vectorStore = new VectorStore(db);
const rag = new RagKnowledgeService(db, audit, embeddings, vectorStore);

const tenantA = randomUUID();
const tenantB = randomUUID();
const admin = { userId: randomUUID(), tenantId: tenantA, legalEntityId: null, permissions: Object.values(P) };
const member = { userId: randomUUID(), tenantId: tenantA, legalEntityId: null, permissions: [P.AI_ASSISTANT_USE] };
const otherAdmin = { userId: randomUUID(), tenantId: tenantB, legalEntityId: null, permissions: Object.values(P) };

const initialAiConfig = { ...config.ai };
let kbDir = '';
let savedAllowPrivate: string | undefined;
let embedPort = 0;
let pagePort = 0;
let pageHtml = '<html><head><title>报销政策页面</title></head><body><h1>差旅报销政策</h1>'
  + '<p>差旅报销需附发票与审批单，住宿标准每晚上限五百元。</p></body></html>';
let pageFail = false;
let embedRequests = 0;

const embedServer = createServer(async (req, res) => {
  let body = '';
  for await (const chunk of req) body += chunk;
  embedRequests += 1;
  const parsed = JSON.parse(body || '{}') as { input?: string[] };
  const inputs = Array.isArray(parsed.input) ? parsed.input : [String(parsed.input ?? '')];
  const data = inputs.map((text, index) => ({ index, embedding: localEmbed(text, 384) }));
  res.writeHead(200, { 'content-type': 'application/json' });
  res.end(JSON.stringify({ data }));
});

const pageServer = createServer((req, res) => {
  if (pageFail) {
    res.writeHead(500, { 'content-type': 'text/plain' });
    res.end('server error');
    return;
  }
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
  res.end(pageHtml);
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

function storedZip(entries: Record<string, string>): Buffer {
  const parts: Buffer[] = [];
  for (const [name, content] of Object.entries(entries)) {
    const nameBuf = Buffer.from(name, 'utf8');
    const data = Buffer.from(content, 'utf8');
    const header = Buffer.alloc(30);
    header.writeUInt32LE(0x04034b50, 0);
    header.writeUInt16LE(20, 4);
    header.writeUInt16LE(0, 8);
    header.writeUInt32LE(data.length, 18);
    header.writeUInt32LE(data.length, 22);
    header.writeUInt16LE(nameBuf.length, 26);
    header.writeUInt16LE(0, 28);
    parts.push(header, nameBuf, data);
  }
  return Buffer.concat(parts);
}

function buildFlatePdf(text: string): Buffer {
  const content = `BT /F1 12 Tf (${text}) Tj ET`;
  const compressed = zlib.deflateSync(Buffer.from(content, 'latin1'));
  const head = Buffer.from(`%PDF-1.4\n1 0 obj\n<< /Length ${compressed.length} /Filter /FlateDecode >>\nstream\n`, 'latin1');
  const tail = Buffer.from('\nendstream\nendobj\n', 'latin1');
  return Buffer.concat([head, compressed, tail]);
}

function buildDocx(bodyText: string): Buffer {
  return storedZip({
    'word/document.xml': '<?xml version="1.0" encoding="UTF-8"?><w:document><w:body>'
      + `<w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>报销管理制度</w:t></w:r></w:p>`
      + `<w:p><w:r><w:t>${bodyText}</w:t></w:r></w:p>`
      + '<w:tbl><w:tr><w:tc><w:p><w:r><w:t>项目</w:t></w:r></w:p></w:tc>'
      + '<w:tc><w:p><w:r><w:t>标准</w:t></w:r></w:p></w:tc></w:tr></w:tbl>'
      + '</w:body></w:document>',
  });
}

const docxV1 = buildDocx('差旅报销需在出差结束后十个工作日内提交审批。');
const docxV2 = buildDocx('差旅报销需在出差结束后五个工作日内提交审批，并附电子发票。');

let pubSpaceId = '';
let restrictedSpaceId = '';
let remoteSpaceId = '';
let providerId = '';
let qaDocId = '';
let fileDocId = '';
let urlDocId = '';
let vectorSpaceId = '';
let vectorDocId = '';
let csvDocId = '';

beforeAll(async () => {
  await migrate(memory, { migrationsFolder: path.resolve(__dirname, '../migrations') });
  for (const [id, name] of [[tenantA, '知识库升级租户A'], [tenantB, '知识库升级租户B']] as const) {
    await db.insert(schema.tenant).values({ id, tenantName: name, tenantCode: id });
  }
  await addMembers(db, tenantA, [admin.userId], admin.permissions);
  await addMembers(db, tenantA, [member.userId], member.permissions);
  await addMembers(db, tenantB, [otherAdmin.userId], otherAdmin.permissions);
  config.ai = { endpoint: '', key: '', model: '' };
  kbDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-kb-test-'));
  process.env.NEXUS_KB_FILE_DIR = kbDir;
  savedAllowPrivate = process.env.NEXUS_KB_URL_ALLOW_PRIVATE;
  delete process.env.NEXUS_KB_URL_ALLOW_PRIVATE;
  embedPort = await listen(embedServer);
  pagePort = await listen(pageServer);
}, 30000);

afterAll(async () => {
  config.ai = initialAiConfig;
  if (savedAllowPrivate === undefined) delete process.env.NEXUS_KB_URL_ALLOW_PRIVATE;
  else process.env.NEXUS_KB_URL_ALLOW_PRIVATE = savedAllowPrivate;
  delete process.env.NEXUS_KB_FILE_DIR;
  if (kbDir) fs.rmSync(kbDir, { recursive: true, force: true });
  embedServer.closeAllConnections();
  embedServer.close();
  pageServer.closeAllConnections();
  pageServer.close();
  await pg.close();
});

describe('知识库升级：解析器与向量存储', () => {
  it('解析 DOCX / XLSX / PPTX / 压缩 PDF / HTML，并拒绝旧版格式与图片', () => {
    const docx = parseDocument(docxV1, '报销管理制度.docx');
    expect(docx.text).toContain('# 报销管理制度');
    expect(docx.text).toContain('差旅报销需在出差结束后十个工作日内提交审批。');
    expect(docx.text).toContain('项目 | 标准');

    const xlsx = parseDocument(storedZip({
      'xl/workbook.xml': '<workbook><sheets><sheet name="费用标准" sheetId="1" r:id="rId1"/></sheets></workbook>',
      'xl/_rels/workbook.xml.rels': '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>',
      'xl/sharedStrings.xml': '<sst><si><t>住宿标准</t></si><si><t>一线城市</t></si></sst>',
      'xl/worksheets/sheet1.xml': '<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c></row>'
        + '<row r="2"><c r="A2"><v>500</v></c></row></sheetData></worksheet>',
    }), '费用标准.xlsx');
    expect(xlsx.text).toContain('### 费用标准');
    expect(xlsx.text).toContain('住宿标准 | 一线城市');
    expect(xlsx.text).toContain('500');

    const pptx = parseDocument(storedZip({
      'ppt/slides/slide1.xml': '<p:sld><p:cSld><a:t>年度汇报</a:t><a:t>销售增长目标</a:t></p:cSld></p:sld>',
    }), '汇报.pptx');
    expect(pptx.text).toContain('### 幻灯片 1');
    expect(pptx.text).toContain('年度汇报 销售增长目标');

    const pdf = parseDocument(buildFlatePdf('Travel policy requires invoice and approval'), 'policy.pdf');
    expect(pdf.text).toContain('Travel policy requires invoice and approval');

    const html = parseDocument('<html><head><title>制度</title></head><body><h1>差旅制度</h1><ul><li>需附发票</li></ul>'
      + '<table><tr><td>项目</td><td>标准</td></tr></table></body></html>', 'policy.html');
    expect(html.text).toContain('# 差旅制度');
    expect(html.text).toContain('- 需附发票');
    expect(html.text).toContain('项目 | 标准');

    expect(() => parseDocument(Buffer.from('legacy'), 'old.doc')).toThrow(/旧版 Office/);
    expect(() => parseDocument(Buffer.from('xls'), 'old.xls')).toThrow(/旧版 Office/);
    expect(() => parseDocument(Buffer.from('img'), 'photo.png')).toThrow(/OCR/);
  });

  it('URL 抓取 SSRF 防护：协议、凭据、回环与元数据地址拦截', async () => {
    await expect(fetchUrlDocument('file:///etc/passwd')).rejects.toThrow(/http/);
    await expect(fetchUrlDocument('http://user:pass@127.0.0.1/')).rejects.toThrow(/凭据/);
    await expect(fetchUrlDocument(`http://127.0.0.1:${pagePort}/`)).rejects.toThrow(/内网/);
    await expect(fetchUrlDocument('http://[::1]/')).rejects.toThrow(/内网/);
    process.env.NEXUS_KB_URL_ALLOW_PRIVATE = '1';
    try {
      await expect(fetchUrlDocument('http://169.254.169.254/latest/meta-data')).rejects.toThrow(/内网/);
    } finally {
      delete process.env.NEXUS_KB_URL_ALLOW_PRIVATE;
    }
  });
});

describe('向量模型管理与空间绑定', () => {
  it('向量模型 CRUD、密钥加密不回显、端点限制与连通性测试', async () => {
    await expect(embeddings.create(admin, {
      name: '非法端点', baseUrl: 'http://192.168.1.10/v1', model: 'x', apiKey: 'k',
    })).rejects.toMatchObject({ status: 403 });
    await expect(embeddings.create(admin, {
      name: '查询参数端点', baseUrl: `http://127.0.0.1:${embedPort}/v1?x=1`, model: 'x', apiKey: 'k',
    })).rejects.toMatchObject({ status: 400 });
    await expect(embeddings.create(member, {
      name: '无权限', baseUrl: `http://127.0.0.1:${embedPort}/v1`, model: 'bge-small',
    })).rejects.toMatchObject({ status: 403 });

    const created = await embeddings.create(admin, {
      name: '本地向量模型', baseUrl: `http://127.0.0.1:${embedPort}/v1`, model: 'bge-small',
      apiKey: 'sk-embed-secret', dim: 384,
    });
    providerId = created.id;
    await expect(embeddings.create(admin, {
      name: '本地向量模型', baseUrl: `http://127.0.0.1:${embedPort}/v1`, model: 'bge-small',
    })).rejects.toMatchObject({ status: 400 });

    const list = await embeddings.list(admin);
    expect(list.builtin).toMatchObject({ model: 'local_hash', dim: 384 });
    expect(list.items.find(i => i.id === providerId)).toMatchObject({
      name: '本地向量模型', model: 'bge-small', dim: 384, hasKey: true, configuredSecrets: ['apiKey'],
    });
    expect(JSON.stringify(list)).not.toContain('sk-embed-secret');
    await expect(embeddings.list(member)).rejects.toMatchObject({ status: 403 });
    expect(await embeddings.list(otherAdmin)).toEqual({
      builtin: { model: 'local_hash', dim: 384, fingerprint: expect.any(String) }, items: [],
    });

    const stored = await withTenant(db, tenantA, async tx => {
      const rows = await tx.select().from(schema.aiEmbeddingProvider);
      return rows.find(r => r.id === providerId);
    });
    expect(stored?.apiKeyEncrypted).toMatch(/^v1\./);
    expect(stored?.apiKeyEncrypted).not.toContain('sk-embed-secret');

    const auditEvents = await db.select().from(schema.auditEvent);
    const createAudit = auditEvents.find(e => e.action === 'ai.embedding.create' && e.resourceId === providerId);
    expect(createAudit?.payload).toMatchObject({ secretKeys: ['apiKey'], model: 'bge-small' });
    expect(JSON.stringify(createAudit?.payload)).not.toContain('sk-embed-secret');

    const tested = await embeddings.test(admin, providerId);
    expect(tested).toEqual({ ok: true, status: 'OK', dim: 384 });
    const afterTest = await embeddings.list(admin);
    expect(afterTest.items.find(i => i.id === providerId)?.lastTestStatus).toBe('OK');
    expect(embedRequests).toBeGreaterThan(0);

    const dead = await embeddings.create(admin, {
      name: '不可达模型', baseUrl: 'http://127.0.0.1:9/v1', model: 'none', apiKey: 'k', dim: 384,
    });
    const deadTest = await embeddings.test(admin, dead.id);
    expect(deadTest.ok).toBe(false);
    expect(deadTest.status).toBeTruthy();
    expect(await embeddings.remove(admin, dead.id)).toEqual({ ok: true });
    await expect(embeddings.update(otherAdmin, providerId, { name: '越权' })).rejects.toMatchObject({ status: 404 });
  });

  it('空间绑定远端向量模型、维度校验、检索与重建索引', async () => {
    const pub = await rag.createSpace(admin, { name: '公共知识库', description: '全员可见', acl: [], enabled: true });
    const restricted = await rag.createSpace(admin, { name: '财务知识库', acl: ['role:finance'], enabled: true });
    pubSpaceId = pub.id;
    restrictedSpaceId = restricted.id;

    const remote = await rag.createSpace(admin, {
      name: '向量知识库', acl: [], enabled: true, embeddingProviderId: providerId,
    });
    remoteSpaceId = remote.id;
    const spaceList = await rag.spaces(admin);
    const remoteSpace = spaceList.find(s => s.id === remoteSpaceId)!;
    expect(remoteSpace).toMatchObject({
      embeddingProvider: 'openai', embeddingProviderId: providerId, embeddingModel: 'bge-small',
      embeddingDim: 384, reindexRequired: false,
    });
    expect(remoteSpace.embeddingFingerprint).toMatch(/^openai:[0-9a-f]{8}:384$/);

    // 维度不匹配时创建文档被拒绝
    await embeddings.update(admin, providerId, { dim: 512 });
    await expect(rag.createDocument(admin, {
      spaceId: remoteSpaceId, title: '维度校验', category: 'finance', content: '差旅报销需附发票与审批单，住宿标准每晚上限五百元。',
      tags: [], sourceType: 'text', acl: [], enabled: true,
    })).rejects.toMatchObject({ status: 400 });
    await embeddings.update(admin, providerId, { dim: 384 });

    const created = await rag.createDocument(admin, {
      spaceId: remoteSpaceId, title: '差旅报销制度', category: 'finance',
      content: '差旅报销需附发票与审批单，住宿标准每晚上限五百元。', tags: ['报销'], sourceType: 'text', acl: [], enabled: true,
    });
    const detail = await rag.documentDetail(admin, created.id);
    expect(detail.chunks[0].embeddingModel).toMatch(/^openai:[0-9a-f]{8}:384$/);
    expect(embedRequests).toBeGreaterThan(0);

    const hit = await rag.search(member, '差旅报销 发票 审批单', { spaceIds: [remoteSpaceId] });
    expect(hit.insufficient).toBe(false);
    expect(hit.hits[0].docId).toBe(created.id);
    expect(hit.hits[0].vector).toBeGreaterThan(0);

    // 被空间引用时不可删除
    await expect(embeddings.remove(admin, providerId)).rejects.toMatchObject({ status: 400 });

    // 切换回内置模型 → 需要重建索引；重建前检索不命中，重建后恢复
    const switched = await rag.updateSpace(admin, remoteSpaceId, { embeddingProviderId: null });
    expect(switched.reindexRequired).toBe(true);
    const afterSwitch = (await rag.spaces(admin)).find(s => s.id === remoteSpaceId)!;
    expect(afterSwitch).toMatchObject({ embeddingProvider: 'builtin', reindexRequired: true });
    expect((await rag.search(member, '差旅报销 发票 审批单', { spaceIds: [remoteSpaceId] })).hits).toHaveLength(0);
    const reindexed = await rag.reindexSpace(admin, remoteSpaceId);
    expect(reindexed.documents).toBe(1);
    expect(reindexed.chunks).toBeGreaterThan(0);
    expect((await rag.spaces(admin)).find(s => s.id === remoteSpaceId)?.reindexRequired).toBe(false);
    expect((await rag.search(member, '差旅报销 发票 审批单', { spaceIds: [remoteSpaceId] })).hits.length).toBeGreaterThan(0);

    expect(await embeddings.remove(admin, providerId)).toEqual({ ok: true });
    expect((await embeddings.list(admin)).items.some(i => i.id === providerId)).toBe(false);
  }, 30000);
});

describe('多形态知识、版本、文件与批量操作', () => {
  it('问答型文档：创建、检索、更新版本、版本详情与恢复', async () => {
    const qa = await rag.createDocument(admin, {
      spaceId: pubSpaceId, title: '报销常见问题', category: 'finance', kind: 'qa',
      qa: [{
        question: '差旅住宿标准是多少？', answer: '一线城市每晚不超过五百元。',
        variants: ['住宿费标准', '出差住宿多少钱'],
      }],
      tags: ['报销', '差旅'], externalId: 'FAQ-001', sourceType: 'text', acl: [], enabled: true,
    });
    qaDocId = qa.id;
    expect(qa.chunks).toBeGreaterThan(0);
    await expect(rag.createDocument(admin, {
      spaceId: pubSpaceId, title: '重复外部编号', category: 'finance', kind: 'qa',
      qa: [{ question: '另一个问题？', answer: '另一个回答。' }], externalId: 'FAQ-001', tags: [], sourceType: 'text', acl: [], enabled: true,
    })).rejects.toMatchObject({ status: 400 });

    const found = await rag.search(member, '差旅住宿标准');
    expect(found.insufficient).toBe(false);
    expect(found.hits[0].docId).toBe(qaDocId);

    const list = await rag.documents(admin, { spaceId: pubSpaceId, kind: 'qa', tag: '报销', category: 'finance', page: 1, size: 20 });
    expect(list.items[0]).toMatchObject({ id: qaDocId, kind: 'qa', qaCount: 1, externalId: 'FAQ-001' });
    expect(list.items[0].tags).toEqual(['报销', '差旅']);

    const detail = await rag.documentDetail(member, qaDocId);
    expect(detail.qa?.[0]).toMatchObject({ question: '差旅住宿标准是多少？', answer: '一线城市每晚不超过五百元。' });

    const updated = await rag.updateDocument(admin, qaDocId, {
      qa: [{ question: '差旅住宿标准是多少？', answer: '一线城市每晚不超过六百元。' }],
    });
    expect(updated.version).toBe(2);
    const versions = await rag.documentVersions(admin, qaDocId);
    expect(versions.map(v => v.version)).toEqual([2, 1]);
    expect(versions[0].active).toBe(true);
    const v1 = await rag.documentVersionDetail(admin, qaDocId, 1);
    expect(v1.content).toContain('五百元');
    expect(v1.active).toBe(false);
    const restored = await rag.restoreVersion(admin, qaDocId, 1);
    expect(restored.version).toBe(3);
    const restoredDetail = await rag.documentDetail(admin, qaDocId);
    expect(restoredDetail.qa?.[0].answer).toBe('一线城市每晚不超过五百元。');
    expect(restoredDetail.chunks.some(c => c.content.includes('五百元'))).toBe(true);
    expect((await rag.documentVersions(admin, qaDocId)).length).toBe(3);
    await expect(rag.documentVersionDetail(admin, qaDocId, 99)).rejects.toMatchObject({ status: 404 });
  }, 30000);

  it('文件型文档：上传解析、下载、替换原文件与版本递增', async () => {
    const uploaded = await rag.uploadDocument(admin, {
      spaceId: pubSpaceId, fileName: '报销管理制度.docx', category: 'finance', tags: ['制度'], buffer: docxV1,
    });
    fileDocId = uploaded.id;
    expect(uploaded).toMatchObject({ kind: 'file', version: 1, pageCount: null, warnings: [] });
    expect(uploaded.chunks).toBeGreaterThan(0);

    const detail = await rag.documentDetail(admin, fileDocId);
    expect(detail).toMatchObject({
      kind: 'file', sourceType: 'docx', sourceName: '报销管理制度.docx', hasFile: true,
      fileMime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    });
    expect(detail.content).toContain('# 报销管理制度');

    const downloaded = await rag.downloadDocumentFile(member, fileDocId);
    expect(downloaded.fileName).toBe('报销管理制度.docx');
    expect(Buffer.from(downloaded.contentBase64, 'base64').equals(docxV1)).toBe(true);

    const replaced = await rag.replaceDocumentFile(admin, fileDocId, { fileName: '报销管理制度-2026.docx', buffer: docxV2 });
    expect(replaced.version).toBe(2);
    expect(replaced.chunks).toBeGreaterThan(0);
    const same = await rag.replaceDocumentFile(admin, fileDocId, { fileName: '报销管理制度-2026.docx', buffer: docxV2 });
    expect(same.version).toBe(2);
    const versions = await rag.documentVersions(admin, fileDocId);
    expect(versions.map(v => v.version)).toEqual([2, 1]);
    expect((await rag.search(member, '电子发票 五个工作日')).hits.some(h => h.docId === fileDocId)).toBe(true);

    await expect(rag.uploadDocument(admin, {
      spaceId: pubSpaceId, fileName: '旧格式.doc', buffer: Buffer.from('legacy doc content'),
    })).rejects.toMatchObject({ status: 400 });
    await expect(rag.uploadDocument(admin, {
      spaceId: pubSpaceId, fileName: '图片.png', buffer: Buffer.from('png'),
    })).rejects.toMatchObject({ status: 400 });
    await expect(rag.replaceDocumentFile(admin, qaDocId, { fileName: '替换.docx', buffer: docxV1 }))
      .rejects.toMatchObject({ status: 400 });
    await expect(rag.downloadDocumentFile(admin, qaDocId)).rejects.toMatchObject({ status: 404 });
  }, 30000);

  it('JSON / CSV 批量导入 upsert 与批量操作', async () => {
    const jsonItems = [
      { externalId: 'POL-001', title: '采购比价制度', content: '采购订单金额超过五万元需至少三家供应商比价并留存记录。', tags: ['采购'], category: 'purchase' },
      { title: '仓储盘点制度', content: '每月末对全部仓库进行循环盘点，差异需在三个工作日内查明原因。', category: 'inventory' },
    ];
    const imported = await rag.importDocuments(admin, {
      spaceId: pubSpaceId, format: 'json', text: JSON.stringify(jsonItems),
    });
    expect(imported).toMatchObject({ created: 2, updated: 0, skipped: 0, total: 2 });
    expect(imported.ids).toHaveLength(2);

    const reimported = await rag.importDocuments(admin, {
      spaceId: pubSpaceId, format: 'auto', items: [
        { externalId: 'POL-001', title: '采购比价制度', content: '采购订单金额超过三万元需至少三家供应商比价并留存记录。', tags: ['采购'], category: 'purchase' },
        jsonItems[1],
      ],
    });
    expect(reimported).toMatchObject({ created: 0, updated: 1, skipped: 1, total: 2 });

    const csv = '问题,回答,相似问法,标签,分类\n出差报销需要什么材料,需要发票和审批单,报销材料|报销单据,报销,finance\n';
    const csvResult = await rag.importDocuments(admin, { spaceId: pubSpaceId, format: 'csv', text: csv });
    expect(csvResult).toMatchObject({ created: 1, updated: 0, skipped: 0 });
    csvDocId = csvResult.ids[0];
    const csvDetail = await rag.documentDetail(admin, csvDocId);
    expect(csvDetail.kind).toBe('qa');
    expect(csvDetail.qa?.[0].question).toBe('出差报销需要什么材料');
    expect((await rag.search(member, '出差报销需要什么材料')).hits[0].docId).toBe(csvDocId);

    await expect(rag.importDocuments(admin, {
      spaceId: pubSpaceId, format: 'csv', text: '标题,内容\n短,太短\n',
    })).rejects.toMatchObject({ status: 400 });
    await expect(rag.importDocuments(admin, { spaceId: pubSpaceId, format: 'json', text: '[]' }))
      .rejects.toMatchObject({ status: 400 });

    // 批量标签、启停、移动、重建索引与删除
    expect(await rag.batchDocuments(admin, { action: 'tags', ids: [qaDocId], tags: ['重点'], tagAction: 'add' })).toEqual({ affected: 1 });
    expect((await rag.documentDetail(admin, qaDocId)).tags).toEqual(expect.arrayContaining(['报销', '重点']));
    expect(await rag.batchDocuments(admin, { action: 'tags', ids: [qaDocId], tags: ['重点'], tagAction: 'remove' })).toEqual({ affected: 1 });
    expect((await rag.documentDetail(admin, qaDocId)).tags).not.toContain('重点');

    expect(await rag.batchDocuments(admin, { action: 'disable', ids: [csvDocId] })).toEqual({ affected: 1 });
    expect((await rag.documentDetail(admin, csvDocId)).enabled).toBe(false);
    expect((await rag.search(member, '出差报销需要什么材料')).hits.some(h => h.docId === csvDocId)).toBe(false);
    expect(await rag.batchDocuments(admin, { action: 'enable', ids: [csvDocId] })).toEqual({ affected: 1 });
    expect((await rag.search(member, '出差报销需要什么材料')).hits[0].docId).toBe(csvDocId);

    expect(await rag.batchDocuments(admin, { action: 'move', ids: [csvDocId], spaceId: restrictedSpaceId })).toEqual({ affected: 1 });
    expect((await rag.documentDetail(admin, csvDocId)).spaceId).toBe(restrictedSpaceId);
    expect((await rag.search(member, '出差报销需要什么材料')).hits.some(h => h.docId === csvDocId)).toBe(false);

    expect(await rag.batchDocuments(admin, { action: 'reindex', ids: [csvDocId] })).toEqual({ affected: 1 });
    expect(await rag.batchDocuments(admin, { action: 'delete', ids: [csvDocId] })).toEqual({ affected: 1 });
    await expect(rag.documentDetail(admin, csvDocId)).rejects.toMatchObject({ status: 404 });
  }, 30000);
});

describe('URL 知识同步', () => {
  it('URL 文档创建、未变更/变更同步、失败记录与到期批量同步', async () => {
    const url = `http://127.0.0.1:${pagePort}/policy`;
    await expect(rag.createUrlDocument(admin, { spaceId: pubSpaceId, sourceUrl: url }))
      .rejects.toMatchObject({ status: 400 });

    process.env.NEXUS_KB_URL_ALLOW_PRIVATE = '1';
    try {
      const created = await rag.createUrlDocument(admin, {
        spaceId: pubSpaceId, sourceUrl: url, tags: ['外部'], syncIntervalMinutes: 60,
      });
      urlDocId = created.id;
      expect(created.kind).toBe('url');
      const detail = await rag.documentDetail(admin, urlDocId);
      expect(detail).toMatchObject({
        kind: 'url', title: '报销政策页面', sourceUrl: url, sourceType: 'html',
        syncIntervalMinutes: 60, lastSyncStatus: 'SYNCED', hasFile: false,
      });
      expect(detail.nextSyncAt).toBeTruthy();
      expect((await rag.search(member, '住宿标准 五百元')).hits.some(h => h.docId === urlDocId)).toBe(true);

      const unchanged = await rag.syncDocument(admin, urlDocId);
      expect(unchanged).toMatchObject({ changed: false, status: 'UNCHANGED' });

      pageHtml = '<html><head><title>报销政策页面</title></head><body><h1>差旅报销政策（2026 修订）</h1>'
        + '<p>差旅报销需附电子发票与审批单，住宿标准每晚上限六百元，超标需总经理特批。</p></body></html>';
      const changed = await rag.syncDocument(admin, urlDocId);
      expect(changed).toMatchObject({ changed: true, status: 'SYNCED', version: 2 });
      const afterSync = await rag.documentDetail(admin, urlDocId);
      expect(afterSync.content).toContain('六百元');
      expect(afterSync.activeVersion).toBe(2);
      expect((await rag.search(member, '超标需总经理特批')).hits.some(h => h.docId === urlDocId)).toBe(true);
      expect((await rag.documentVersions(admin, urlDocId)).map(v => v.version)).toEqual([2, 1]);

      // 到期自动同步：把 nextSyncAt 调到过去后由调度入口统一扫描
      await withTenant(db, tenantA, async tx => {
        await tx.update(schema.aiKbDocument).set({ nextSyncAt: new Date(Date.now() - 60000) })
          .where(sql`${schema.aiKbDocument.id} = ${urlDocId}`);
      });
      pageHtml = pageHtml.replace('六百元', '七百元');
      const due = await rag.syncDueUrls();
      expect(due.tenants).toBeGreaterThanOrEqual(2);
      expect(due.checked).toBe(1);
      expect(due.updated).toBe(1);
      expect(due.failed).toBe(0);
      expect((await rag.documentDetail(admin, urlDocId)).content).toContain('七百元');
      expect((await rag.syncDueUrls()).checked).toBe(0);

      // 抓取失败：记录 FAILED 状态与脱敏错误信息，不覆盖现有内容
      await withTenant(db, tenantA, async tx => {
        await tx.update(schema.aiKbDocument).set({ nextSyncAt: new Date(Date.now() - 60000) })
          .where(sql`${schema.aiKbDocument.id} = ${urlDocId}`);
      });
      pageFail = true;
      const failed = await rag.syncDocument(admin, urlDocId);
      expect(failed.status).toBe('FAILED');
      expect(failed.changed).toBe(false);
      expect(failed.error).toContain('HTTP 500');
      const failedDetail = await rag.documentDetail(admin, urlDocId);
      expect(failedDetail.lastSyncStatus).toBe('FAILED');
      expect(failedDetail.lastSyncError).toContain('HTTP 500');
      expect(failedDetail.content).toContain('七百元');

      await withTenant(db, tenantA, async tx => {
        await tx.update(schema.aiKbDocument).set({ nextSyncAt: new Date(Date.now() - 60000) })
          .where(sql`${schema.aiKbDocument.id} = ${urlDocId}`);
      });
      const dueFailed = await rag.syncDueUrls();
      expect(dueFailed.failed).toBe(1);

      const log = await rag.syncLog(admin, 50, pubSpaceId);
      expect(log.some(entry => entry.action === 'url_create')).toBe(true);
      expect(log.some(entry => entry.action === 'sync' && entry.status === 'FAILED')).toBe(true);
      expect(log.every(entry => entry.spaceId === pubSpaceId)).toBe(true);
    } finally {
      pageFail = false;
      delete process.env.NEXUS_KB_URL_ALLOW_PRIVATE;
    }
  }, 30000);

  it('无来源 URL 的文档同步被拒绝', async () => {
    await expect(rag.syncDocument(admin, qaDocId)).rejects.toMatchObject({ status: 400 });
  });
});

describe('pgvector 向量库路径', () => {
  it('启用 pgvector 时向量写入 ai_kb_vector，清空 JSONB 向量后仍可向量检索', async () => {
    await vectorStore.ensure();
    expect(vectorStore.isReady()).toBe(true);

    const space = await rag.createSpace(admin, { name: '向量检索空间', acl: [], enabled: true });
    vectorSpaceId = space.id;
    const created = await rag.createDocument(admin, {
      spaceId: vectorSpaceId, title: '差旅报销要点', category: 'finance',
      content: '差旅报销需附发票与审批单。', tags: [], sourceType: 'text', acl: [], enabled: true,
    });
    vectorDocId = created.id;

    const vectorRows = await withTenant(db, tenantA, async tx => {
      const result = await tx.execute(sql`select count(*)::int as n from ai_kb_vector where tenant_id = ${tenantA}`) as unknown as {
        rows?: { n: number }[];
      };
      return Number(result.rows?.[0]?.n ?? 0);
    });
    expect(vectorRows).toBeGreaterThan(0);

    const before = await rag.search(member, '差旅报销需附发票与审批单', { spaceIds: [vectorSpaceId], mode: 'vector' });
    expect(before.hits.length).toBeGreaterThan(0);
    expect(before.hits[0].docId).toBe(vectorDocId);
    expect(before.hits[0].vector).toBeGreaterThan(0.12);

    // 清空 JSONB 向量列，仅保留 pgvector 表中的向量，验证检索走 SQL 相似度
    await withTenant(db, tenantA, async tx => {
      await tx.execute(sql`update ai_kb_chunk set embedding = '[]'::jsonb where tenant_id = ${tenantA}`);
    });
    const after = await rag.search(member, '差旅报销需附发票与审批单', { spaceIds: [vectorSpaceId], mode: 'vector' });
    expect(after.hits.length).toBeGreaterThan(0);
    expect(after.hits[0].docId).toBe(vectorDocId);
    expect(after.hits[0].vector).toBeGreaterThan(0.12);

    const keyword = await rag.search(member, '差旅报销 发票 审批单', { spaceIds: [vectorSpaceId], mode: 'keyword' });
    expect(keyword.hits[0].docId).toBe(vectorDocId);
    expect(keyword.hits[0].bm25).toBeGreaterThan(0);
  }, 30000);
});

describe('OpenAPI 契约', () => {
  it('新增向量模型与知识库路由全部登记契约', () => {
    const routes: [string, string][] = [
      ['/api/v1/ai/embeddings', 'get'], ['/api/v1/ai/embeddings', 'post'],
      ['/api/v1/ai/embeddings/{id}', 'patch'], ['/api/v1/ai/embeddings/{id}', 'delete'],
      ['/api/v1/ai/embeddings/{id}/test', 'post'],
      ['/api/v1/ai/rag/spaces/{id}/reindex', 'post'],
      ['/api/v1/ai/rag/documents/url', 'post'], ['/api/v1/ai/rag/documents/import', 'post'],
      ['/api/v1/ai/rag/documents/batch', 'post'],
      ['/api/v1/ai/rag/documents/{id}/reindex', 'post'], ['/api/v1/ai/rag/documents/{id}/sync', 'post'],
      ['/api/v1/ai/rag/documents/{id}/file', 'get'], ['/api/v1/ai/rag/documents/{id}/file', 'post'],
      ['/api/v1/ai/rag/documents/{id}/versions', 'get'],
      ['/api/v1/ai/rag/documents/{id}/versions/{version}', 'get'],
      ['/api/v1/ai/rag/documents/{id}/versions/{version}/restore', 'post'],
    ];
    const paths: Record<string, Record<string, unknown>> = {};
    for (const [p, verb] of routes) {
      paths[p] = { ...(paths[p] ?? {}), [verb]: { operationId: `${verb}-${p}` } };
    }
    const doc = describeContracts({ openapi: '3.0.0', info: { title: 'contract-test', version: '1' }, paths } as never);
    expect(Object.keys(doc.paths)).toHaveLength(13);
    const versionPath = doc.paths['/api/v1/ai/rag/documents/{id}/versions/{version}'] as unknown as {
      get: { parameters: { name: string; schema: { format?: string } }[] };
    };
    const versionParam = versionPath.get.parameters.find(p => p.name === 'version');
    expect(versionParam?.schema.format).toBeUndefined();
  });
});

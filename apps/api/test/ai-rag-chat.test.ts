import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PERMISSIONS as P } from '@nexus/shared';
import { config } from '../src/config';
import * as schema from '../src/db/schema';
import type { Database } from '../src/db/client';
import { addMembers } from './members';
import { AuditService } from '../src/modules/platform/audit.service';
import { RagKnowledgeService } from '../src/modules/ai/rag/service';
import { ModelRegistryService, type ResolvedModel } from '../src/modules/ai/rag/model-registry.service';
import { RagChatService, verifyCitations, type ChatEvent } from '../src/modules/ai/rag/chat.service';
import { ChatAttachmentService } from '../src/modules/ai/rag/chat-attachment.service';
import { ToolMessage } from '@langchain/core/messages';
import { compactMessages } from '../src/modules/ai/context-window';
import {
  buildContextMessages, compactTurns, contextStats, estimateTokens, windowForModel,
} from '../src/modules/ai/rag/chat-memory';
import { chunkDocument, tokenize } from '../src/modules/ai/rag/chunker';
import { cosineSimilarity, localEmbed } from '../src/modules/ai/rag/embedding';
import { parseDocument } from '../src/modules/ai/rag/parsers';
import { describeContracts } from '../src/openapi-contracts';

const pg = new PGlite();
const memory = drizzle(pg, { schema });
const db = memory as unknown as Database;
const audit = new AuditService(db);
const rag = new RagKnowledgeService(db, audit);
const models = new ModelRegistryService(db, audit);
const chat = new RagChatService(db, audit, rag, models, new ChatAttachmentService(db, audit));

const tenantA = randomUUID();
const tenantB = randomUUID();
const admin = { userId: randomUUID(), tenantId: tenantA, legalEntityId: null, permissions: Object.values(P) };
const member = { userId: randomUUID(), tenantId: tenantA, legalEntityId: null, permissions: [P.AI_ASSISTANT_USE] };
const outsider = { userId: randomUUID(), tenantId: tenantA, legalEntityId: null, permissions: [P.AI_ASSISTANT_USE] };
const otherAdmin = { userId: randomUUID(), tenantId: tenantB, legalEntityId: null, permissions: Object.values(P) };

const initialAiConfig = { ...config.ai };
let publicSpaceId = '';
let restrictedSpaceId = '';
let salesDocId = '';
let financeDocId = '';
let secretDocId = '';
let travelDocId = '';

beforeAll(async () => {
  await migrate(memory, { migrationsFolder: path.resolve(__dirname, '../migrations') });
  for (const [id, name] of [[tenantA, '知识库租户A'], [tenantB, '知识库租户B']] as const) {
    await db.insert(schema.tenant).values({ id, tenantName: name, tenantCode: id });
  }
  await addMembers(db, tenantA, [admin.userId], admin.permissions);
  await addMembers(db, tenantA, [member.userId], member.permissions);
  await addMembers(db, tenantA, [outsider.userId], outsider.permissions);
  await addMembers(db, tenantB, [otherAdmin.userId], otherAdmin.permissions);
  config.ai = { endpoint: '', key: '', model: '' };
}, 30000);

afterAll(async () => {
  config.ai = initialAiConfig;
  await pg.close();
});

describe('企业 RAG 知识库', () => {
  it('标题感知分块、确定性嵌入与多格式解析', () => {
    const chunks = chunkDocument('# 销售制度\n\n销售订单需主管审批。\n\n## 信用管理\n\n信用额度超限需财务复核。', { size: 200, overlap: 20 });
    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks.some(c => c.heading === '销售制度')).toBe(true);
    expect(chunks.some(c => c.heading === '信用管理')).toBe(true);
    expect(tokenize('销售订单审批流程')).toEqual(expect.arrayContaining(['销售', '订单', '审批']));

    const a = localEmbed('销售订单审批流程');
    const b = localEmbed('销售订单审批流程');
    const c = localEmbed('差旅费用报销标准');
    expect(a).toHaveLength(384);
    expect(cosineSimilarity(a, b)).toBeGreaterThan(0.999);
    expect(cosineSimilarity(a, c)).toBeLessThan(0.85);

    const html = parseDocument('<html><body><h1>报销制度</h1><script>alert(1)</script><p>需附发票</p></body></html>', 'policy.html');
    expect(html.text).toContain('报销制度');
    expect(html.text).toContain('需附发票');
    expect(html.text).not.toContain('alert');
    expect(parseDocument('纯文本制度内容', 'note.txt').text).toBe('纯文本制度内容');
    const pdf = parseDocument(Buffer.from('%PDF-1.4\n1 0 obj\nstream\nBT /F1 12 Tf (Travel policy needs invoice) Tj ET\nendstream\nendobj\n', 'latin1'), 'policy.pdf');
    expect(pdf.text).toContain('Travel policy needs invoice');
  });

  it('知识空间与文档：ACL 隔离、去重、版本更新、检索门槛与评测', async () => {
    const pub = await rag.createSpace(admin, { name: '公共制度库', description: '全员可见', acl: [], enabled: true });
    const restricted = await rag.createSpace(admin, { name: '财务机密库', acl: ['role:finance'], enabled: true });
    publicSpaceId = pub.id;
    restrictedSpaceId = restricted.id;
    await expect(rag.createSpace(admin, { name: '公共制度库', acl: [], enabled: true })).rejects.toMatchObject({ status: 400 });

    const memberSpaces = await rag.spaces(member);
    expect(memberSpaces.map(s => s.id)).toContain(pub.id);
    expect(memberSpaces.map(s => s.id)).not.toContain(restricted.id);
    expect((await rag.spaces(admin)).map(s => s.id)).toEqual(expect.arrayContaining([pub.id, restricted.id]));
    expect(await rag.spaces(otherAdmin)).toEqual([]);

    const sales = await rag.createDocument(admin, {
      spaceId: pub.id, title: '销售订单审批制度', category: 'sales', sourceType: 'text', acl: [], enabled: true,
      content: '销售订单审批需由部门主管核准确认。\n\n信用额度超过阈值的订单需财务复核，不得自动放行。',
    });
    salesDocId = sales.id;
    expect(sales.version).toBe(1);
    expect(sales.chunks).toBeGreaterThan(0);
    await expect(rag.createDocument(admin, {
      spaceId: pub.id, title: '重复文档', category: 'sales', sourceType: 'text', acl: [], enabled: true,
      content: '销售订单审批需由部门主管核准确认。\n\n信用额度超过阈值的订单需财务复核，不得自动放行。',
    })).rejects.toMatchObject({ status: 400 });

    const finance = await rag.createDocument(admin, {
      spaceId: restricted.id, title: '资金支付审批机密', category: 'finance', sourceType: 'text', acl: [], enabled: true,
      content: '资金支付超过一百万元需董事长与财务总监双签，支付指令由资金池统一发起。',
    });
    financeDocId = finance.id;
    const secret = await rag.createDocument(admin, {
      spaceId: pub.id, title: '董事会纪要', category: 'governance', sourceType: 'text', acl: [admin.userId], enabled: true,
      content: '董事会决议：年度审计机构续聘需独立董事审议。',
    });
    secretDocId = secret.id;

    const hit = await rag.search(member, '销售订单审批 财务复核');
    expect(hit.insufficient).toBe(false);
    expect(hit.hits[0].title).toBe('销售订单审批制度');
    expect(hit.hits[0].excerpt).toContain('销售订单审批');
    const miss = await rag.search(member, '火星殖民计划预算安排');
    expect(miss.insufficient).toBe(true);
    expect(miss.hits).toHaveLength(0);

    // 空间 ACL、文档 ACL 与租户隔离
    expect((await rag.search(member, '资金支付董事长双签')).hits).toHaveLength(0);
    expect((await rag.search(member, '董事会审计机构续聘')).hits).toHaveLength(0);
    expect((await rag.search(admin, '资金支付董事长双签')).hits[0].docId).toBe(financeDocId);
    expect((await rag.search(admin, '董事会审计机构续聘')).hits[0].docId).toBe(secretDocId);
    expect((await rag.search(otherAdmin, '销售订单审批')).hits).toHaveLength(0);
    await expect(rag.documentDetail(member, secretDocId)).rejects.toMatchObject({ status: 403 });
    await expect(rag.documentDetail(otherAdmin, salesDocId)).rejects.toMatchObject({ status: 404 });

    const memberDocs = await rag.documents(member, { spaceId: pub.id, page: 1, size: 20 });
    expect(memberDocs.items.map(d => d.id)).toContain(salesDocId);
    expect(memberDocs.items.map(d => d.id)).not.toContain(secretDocId);
    expect(memberDocs.items.map(d => d.id)).not.toContain(financeDocId);
    const adminDocs = await rag.documents(admin, { page: 1, size: 20 });
    expect(adminDocs.items.map(d => d.id)).toEqual(expect.arrayContaining([salesDocId, financeDocId, secretDocId]));

    // 内容变更 → 版本 +1，旧版本分块删除
    const updated = await rag.updateDocument(admin, salesDocId, {
      content: '销售订单审批需由销售总监与财务经理共同核准。\n\n赊销订单超过信用额度需总经理特批。',
    });
    expect(updated.version).toBe(2);
    const detail = await rag.documentDetail(admin, salesDocId);
    expect(detail.activeVersion).toBe(2);
    expect(detail.chunks.every(c => c.version === 2)).toBe(true);
    expect(detail.chunks.some(c => c.content.includes('销售总监'))).toBe(true);
    const newHits = await rag.search(member, '销售总监 财务经理 核准');
    expect(newHits.hits[0].docId).toBe(salesDocId);
    expect((await rag.search(member, '部门主管核准确认')).hits.some(h => h.docId === salesDocId)).toBe(false);

    // 文件上传（HTML）与检索、评测
    const uploaded = await rag.uploadDocument(admin, {
      spaceId: pub.id, fileName: '差旅报销规范.html', category: 'finance',
      buffer: Buffer.from('<html><body><h1>差旅报销规范</h1><p>差旅报销需附发票与审批单，单笔超过五千元须总经理签核。</p><script>alert(1)</script></body></html>', 'utf8'),
    });
    travelDocId = uploaded.id;
    expect(uploaded.warnings).toEqual([]);
    expect(uploaded.pageCount).toBeNull();
    const uploadedList = await rag.documents(admin, { spaceId: pub.id, keyword: '差旅报销', page: 1, size: 20 });
    expect(uploadedList.items[0]).toMatchObject({ id: travelDocId, sourceType: 'html', sourceName: '差旅报销规范.html', title: '差旅报销规范' });
    const travelHits = await rag.search(member, '差旅报销 发票 总经理签核');
    expect(travelHits.insufficient).toBe(false);
    expect(travelHits.hits[0].docId).toBe(travelDocId);

    const evaluated = await rag.evaluate(admin, [{ question: '差旅报销需要哪些材料', expectedDocIds: [travelDocId] }]);
    expect(evaluated.recall).toBe(1);
    expect(evaluated.mrr).toBe(1);
    expect(evaluated.details[0]).toMatchObject({ hit: true, firstRank: 1 });

    const logs = await rag.syncLog(admin, 20);
    expect(logs.map(l => l.action)).toEqual(expect.arrayContaining(['create', 'update']));
    await expect(rag.syncLog(member, 20)).rejects.toMatchObject({ status: 403 });

    // 空间更新与删除
    const renamed = await rag.updateSpace(admin, restricted.id, { name: '财务机密库（已归档）' });
    expect(renamed.name).toBe('财务机密库（已归档）');
    const temp = await rag.createSpace(admin, { name: '临时空间', acl: [], enabled: true });
    expect(await rag.removeSpace(admin, temp.id)).toEqual({ ok: true });
    await expect(rag.removeSpace(admin, temp.id)).rejects.toMatchObject({ status: 404 });
  });

  it('记忆压缩保留最近轮次并生成本地摘要', async () => {
    expect(estimateTokens('你好世界')).toBe(4);
    expect(estimateTokens('abcdefgh')).toBe(2);
    expect(windowForModel('claude-sonnet-4-6')).toBe(128000);
    expect(windowForModel('qwen-max')).toBe(128000);
    expect(windowForModel('glm-4-32k')).toBe(32768);

    const turns = Array.from({ length: 12 }, (_, i) => ({
      id: `t${i}`, question: `问题${i}：${'销售订单审批流程'.repeat(10)}`, answer: `回答${i}：${'需要主管确认'.repeat(10)}`,
      createdAt: new Date().toISOString(),
    }));
    const result = await compactTurns(turns, null, null);
    expect(result.compactedTurns).toBe(4);
    expect(result.keptTurns).toHaveLength(8);
    expect(result.usedModel).toBe(false);
    expect(result.summary).toContain('问题0');
    expect(result.summary).not.toContain('问题11');
    expect(result.savedTokens).toBeGreaterThanOrEqual(0);

    const messages = buildContextMessages('系统提示', null, turns, '新问题');
    const stats = contextStats(messages, null, null, 2000);
    expect(stats.messageCount).toBe(25);
    expect(stats.shouldCompact).toBe(true);
    expect(stats.ratio).toBeGreaterThan(0);
  });

  it('工具结果始终按上限截断，超预算时优先压缩较早结果', () => {
    const single = compactMessages([new ToolMessage({ tool_call_id: 'c1', content: 'x'.repeat(9000) })]);
    expect(single).toHaveLength(1);
    const first = single[0] as ToolMessage;
    expect(first.tool_call_id).toBe('c1');
    expect(String(first.content)).toContain('…[已截断]');
    expect(String(first.content).length).toBeLessThanOrEqual(2400 + '…[已截断]'.length);

    const compacted = compactMessages([
      new ToolMessage({ tool_call_id: 'c1', content: 'a'.repeat(2400) }),
      new ToolMessage({ tool_call_id: 'c2', content: 'b'.repeat(2400) }),
      new ToolMessage({ tool_call_id: 'c3', content: 'c'.repeat(2400) }),
    ], 1500);
    const contents = compacted.map(message => String(message.content));
    expect(contents[0].length).toBeLessThanOrEqual(900 + '…[已截断]'.length);
    expect(contents[1].length).toBeLessThanOrEqual(900 + '…[已截断]'.length);
    expect(contents[2].length).toBe(2400);
  });

  it('增量压缩只总结传入的早期轮次并返回压缩模型用量', async () => {
    const turns = Array.from({ length: 12 }, (_, i) => ({
      id: `c${i}`, question: `问题${i}：销售订单审批流程`, answer: `回答${i}：需要主管确认`,
      createdAt: new Date().toISOString(),
    }));
    const incremental = await compactTurns(turns.slice(0, 4), '既有摘要', null, undefined, 0);
    expect(incremental.compactedTurns).toBe(4);
    expect(incremental.keptTurns).toHaveLength(0);
    expect(incremental.summary).toContain('问题0');
    expect(incremental.usage).toEqual({ inputTokens: 0, outputTokens: 0 });

    const server = createServer(async (req, res) => {
      for await (const chunk of req) void chunk;
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({
        id: 'chatcmpl-compact', object: 'chat.completion', created: 1, model: 'compact-test',
        choices: [{ index: 0, message: { role: 'assistant', content: '增量摘要：已确认审批口径' }, finish_reason: 'stop' }],
        usage: { prompt_tokens: 120, completion_tokens: 30, total_tokens: 150 },
      }));
    });
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
    const addr = server.address();
    if (!addr || typeof addr === 'string') throw new Error('本机测试服务未启动');
    try {
      const model: ResolvedModel = {
        source: 'tenant', providerId: randomUUID(), name: '压缩渠道', displayName: null,
        endpoint: `http://127.0.0.1:${addr.port}/v1`, model: 'compact-test', apiKey: 'sk-compact',
        temperature: 0, maxTokens: 512, contextWindow: 32768, inputPrice: '', outputPrice: '',
      };
      const result = await compactTurns(turns, null, model, undefined, 0);
      expect(result.usedModel).toBe(true);
      expect(result.summary).toBe('增量摘要：已确认审批口径');
      expect(result.usage).toEqual({ inputTokens: 120, outputTokens: 30 });
      expect(result.compactedTurns).toBe(12);
    } finally {
      server.closeAllConnections();
      server.close();
    }
  });

  it('增量上下文压缩不重复总结已压缩轮次，编辑截断覆盖摘要时清空摘要', async () => {
    const conv = await chat.createConversation(member, { title: '增量压缩测试', model: null });
    const base = Date.now() - 120000;
    await db.insert(schema.aiQueryLog).values(Array.from({ length: 25 }, (_, i) => ({
      tenantId: tenantA, userId: member.userId, conversationId: conv.id,
      question: `第${i}个问题：销售订单审批流程`, answer: `第${i}个回答：需要主管确认`,
      mode: 'LOCAL', metrics: [], permissions: [], trace: [], citations: [], ragStats: {},
      usage: { inputTokens: 0, outputTokens: 0 }, durationMs: 1,
      createdAt: new Date(base + i * 1000),
    })));
    await db.update(schema.aiConversation).set({ contextSummary: '已有摘要', compactedCount: 5 })
      .where(eq(schema.aiConversation.id, conv.id));

    const events: ChatEvent[] = [];
    const asked = await chat.ask(member, { conversationId: conv.id, question: '继续说明', ragMode: 'off' }, {}, event => { events.push(event); }, randomUUID());
    expect(asked.mode).toBe('LOCAL');
    expect(events.some(event => event.event === 'compact')).toBe(true);
    const [afterAsk] = await db.select().from(schema.aiConversation).where(eq(schema.aiConversation.id, conv.id));
    expect(afterAsk.compactedCount).toBe(17);
    expect(afterAsk.contextSummary).toContain('已有摘要');
    const hist = await chat.history(member, conv.id, 100);
    expect(hist.items).toHaveLength(26);

    const target = hist.items[3];
    const edited = await chat.ask(member, {
      conversationId: conv.id, question: '改为问审批人', editTurnId: target.id, ragMode: 'off',
    }, {}, () => undefined, randomUUID());
    const [afterEdit] = await db.select().from(schema.aiConversation).where(eq(schema.aiConversation.id, conv.id));
    expect(afterEdit.contextSummary).toBeNull();
    expect(afterEdit.compactedCount).toBe(0);
    const afterHist = await chat.history(member, conv.id, 100);
    expect(afterHist.items).toHaveLength(4);
    expect(afterHist.items[3].id).toBe(edited.id);
  });

  it('模型注册表：端点白名单、密钥加密不回显与解析优先级', async () => {
    await expect(models.create(admin, { name: 'bad-endpoint', baseUrl: 'http://192.168.1.1/v1', model: 'x', apiKey: 'k' }))
      .rejects.toMatchObject({ status: 403 });
    await expect(models.create(admin, { name: 'query-endpoint', baseUrl: 'https://api.example.com/v1?x=1', model: 'x', apiKey: 'k' }))
      .rejects.toMatchObject({ status: 400 });

    const created = await models.create(admin, { name: 'tenant-model', baseUrl: 'http://127.0.0.1:9/v1', model: 'm1', apiKey: '{{SECRET_rag1model}}', isDefault: true, maxTokens: 512 });
    await expect(models.create(admin, { name: 'tenant-model', baseUrl: 'http://127.0.0.1:9/v1', model: 'm1' }))
      .rejects.toMatchObject({ status: 400 });

    const adminList = await models.list(admin);
    expect(JSON.stringify(adminList)).not.toContain('{{SECRET_rag1model}}');
    expect(adminList.items.find(i => i.id === created.id)?.configuredSecrets).toEqual(['apiKey']);
    const memberList = await models.list(member);
    expect(memberList.items.find(i => i.id === created.id)?.configuredSecrets).toBeUndefined();
    const [row] = await db.select().from(schema.aiModelProvider).where(eq(schema.aiModelProvider.id, created.id));
    expect(row.apiKeyEncrypted).toMatch(/^v1\./);
    expect(row.apiKeyEncrypted).not.toContain('{{SECRET_rag1model}}');

    const auditEvents = await db.select().from(schema.auditEvent);
    const modelAudit = auditEvents.find(e => e.action === 'ai.model.create' && e.resourceId === created.id);
    expect(modelAudit?.payload).toMatchObject({ secretKeys: ['apiKey'] });
    expect(JSON.stringify(modelAudit?.payload)).not.toContain('{{SECRET_rag1model}}');

    expect((await models.resolve(admin))?.model).toBe('m1');
    expect((await models.resolve(admin))?.source).toBe('tenant');
    expect(await models.resolve(member)).toBeNull();
    expect(await models.resolve(otherAdmin)).toBeNull();

    // 同一渠道多模型：仅启用的模型可选，未启用的指定会回退到渠道默认模型
    await models.addModel(admin, created.id, { modelId: 'm1-override', enabled: true });
    await chat.updatePreferences(admin, { model: 'm1' });
    expect((await models.resolve(admin))?.source).toBe('preference');
    expect((await models.resolve(admin, { providerId: created.id, model: 'm1-override' }))?.model).toBe('m1-override');
    expect((await models.resolve(admin, { providerId: created.id, model: 'not-enabled' }))?.model).toBe('m1');
    expect((await models.resolve(admin, { providerId: created.id }))?.source).toBe('conversation');
    await chat.updatePreferences(admin, { model: null });

    const catalog = await chat.modelCatalog(member);
    expect(catalog.items.some(i => i.providerId === created.id && i.model === 'm1' && i.hasKey)).toBe(true);
    expect(catalog.items.some(i => i.providerId === created.id && i.model === 'm1-override')).toBe(true);
    expect(JSON.stringify(catalog)).not.toContain('apiKey');

    const updated = await models.update(admin, created.id, { maxTokens: 1024 });
    expect(updated.id).toBe(created.id);
    const tested = await models.test(admin, created.id);
    expect(tested.ok).toBe(false);
    expect(await models.remove(admin, created.id)).toEqual({ ok: true });
    expect((await models.list(admin)).items.some(i => i.id === created.id)).toBe(false);
    expect(await models.resolve(admin)).toBeNull();
  });

  it('会话管理、偏好、无证据拒答与检索开关', async () => {
    const created = await chat.createConversation(admin, { title: '会话管理测试', model: null });
    expect(created.title).toBe('会话管理测试');
    expect((await chat.conversations(admin, { keyword: '会话管理' })).items.some(c => c.id === created.id)).toBe(true);
    expect((await chat.conversations(member, {})).items.some(c => c.id === created.id)).toBe(false);
    const pinned = await chat.patchConversation(admin, created.id, { pinned: true, title: '会话管理-置顶' });
    expect(pinned).toMatchObject({ pinned: true, title: '会话管理-置顶' });

    // 会话级模型提供方：创建携带、切换提供方清空旧模型、列表/历史返回 providerId
    const providerA = randomUUID();
    const providerB = randomUUID();
    const boundConv = await chat.createConversation(admin, { title: '模型绑定测试', providerId: providerA });
    expect(boundConv.providerId).toBe(providerA);
    const bound = await chat.patchConversation(admin, boundConv.id, { providerId: providerA, model: 'gpt-a' });
    expect(bound).toMatchObject({ providerId: providerA, model: 'gpt-a' });
    const switchedProvider = await chat.patchConversation(admin, boundConv.id, { providerId: providerB });
    expect(switchedProvider).toMatchObject({ providerId: providerB, model: null });
    expect((await chat.history(admin, boundConv.id)).conversation.providerId).toBe(providerB);
    const clearedProvider = await chat.patchConversation(admin, boundConv.id, { providerId: null });
    expect(clearedProvider.providerId).toBeNull();
    expect((await chat.conversations(admin, {})).items.find(c => c.id === boundConv.id)?.providerId).toBeNull();
    await chat.deleteConversation(admin, boundConv.id);
    const archived = await chat.patchConversation(admin, created.id, { archived: true });
    expect(archived.archived).toBe(true);
    expect((await chat.conversations(admin, { archived: true })).items.some(c => c.id === created.id)).toBe(true);
    expect((await chat.conversations(admin, {})).items.some(c => c.id === created.id)).toBe(false);
    await expect(chat.patchConversation(member, created.id, { title: '越权' })).rejects.toMatchObject({ status: 404 });
    expect(await chat.deleteConversation(admin, created.id)).toEqual({ ok: true });
    await expect(chat.history(admin, created.id)).rejects.toMatchObject({ status: 404 });

    // 默认知识库检索模式为自动：无偏好记录的用户与新会话均默认 auto
    expect((await chat.preferences(outsider)).ragMode).toBe('auto');
    const defaultConv = await chat.createConversation(outsider, { title: '默认检索模式' });
    expect(defaultConv.ragMode).toBe('auto');
    await chat.deleteConversation(outsider, defaultConv.id);

    const pref = await chat.updatePreferences(member, { ragMode: 'force', outputStyle: 'detailed', kbIds: [], maxSteps: 4, maxRetries: 3 });
    expect(pref).toMatchObject({ ragMode: 'force', outputStyle: 'detailed', streaming: true, maxSteps: 4, maxRetries: 3 });
    expect(await chat.preferences(member)).toMatchObject({ ragMode: 'force', outputStyle: 'detailed', maxSteps: 4, maxRetries: 3 });
    await chat.updatePreferences(member, { ragMode: 'auto', outputStyle: 'concise', maxSteps: null, maxRetries: 0 });
    expect((await chat.preferences(member)).maxSteps).toBeNull();
    expect((await chat.preferences(member)).maxRetries).toBe(0);
    await chat.updatePreferences(member, { maxRetries: 2 });

    // 统一历史返回工具调用轨迹，供 /ai 页面展示智能体轮次
    const traceConv = await chat.createConversation(member, { title: '智能体轨迹回放' });
    await db.insert(schema.aiQueryLog).values({
      tenantId: tenantA, userId: member.userId, conversationId: traceConv.id,
      question: '本月销售额多少？', answer: '本月销售额为 100.00。', mode: 'AGENT',
      metrics: [], permissions: [], trace: [{ tool: 'metric_sales', source: 'explicit', status: 'ok', durationMs: 12, summary: '100.00' }],
      citations: [], ragStats: {}, usage: { inputTokens: 10, outputTokens: 5 }, durationMs: 20,
    });
    const traced = await chat.history(member, traceConv.id, 10);
    expect(traced.items).toHaveLength(1);
    expect(traced.items[0].trace).toEqual([
      expect.objectContaining({ tool: 'metric_sales', source: 'explicit', status: 'ok', durationMs: 12 }),
    ]);
    await chat.deleteConversation(member, traceConv.id);

    // 聊天为只读问答：不再因关键词拒答，业务问题交给模型正常回答（不产生任何业务动作）
    const business = await chat.ask(admin, { question: '请直接付款并调薪' }, {}, () => undefined, randomUUID());
    expect(business.mode).not.toBe('REVIEW');
    expect(business.answer).not.toContain('助手没有执行权限');

    const forced = await chat.ask(member, { question: '火星殖民计划的预算安排', ragMode: 'force' }, {}, () => undefined, randomUUID());
    // 成员无 ai:model:use 时走本地检索摘要；force 不再因证据不足直接拒答
    expect(forced.mode).toBe('LOCAL');
    expect(forced.answer).toContain('知识库中没有足够依据');
    expect(forced.ragStats.insufficient).toBe(true);

    const off = await chat.ask(member, { question: '销售订单审批需要谁确认？', ragMode: 'off' }, {}, () => undefined, randomUUID());
    expect(off.ragStats.mode).toBe('off');
    expect(off.citations).toHaveLength(0);
    expect(off.answer).toContain('知识库中没有足够依据');

    const local = await chat.ask(member, { question: '销售订单审批需要谁确认？' }, {}, () => undefined, randomUUID());
    expect(local.mode).toBe('LOCAL');
    expect(local.citations.length).toBeGreaterThan(0);
    expect(local.answer).toContain('知识库检索到的相关内容');
    expect(local.citations[0].title).toBe('销售订单审批制度');
    expect(local.citations[0]).toMatchObject({
      spaceId: publicSpaceId, kind: 'doc', sourceUrl: null, sourceName: null, docVersion: 2,
    });
  });

  it('租户默认对话偏好：无个人偏好时生效，个人保存后覆盖并作用于新会话', async () => {
    const tenantId = randomUUID();
    const userId = randomUUID();
    const actor = { userId, tenantId, legalEntityId: null, permissions: [P.AI_ASSISTANT_USE] };
    await db.insert(schema.tenant).values({ id: tenantId, tenantName: '默认偏好租户', tenantCode: tenantId });
    await addMembers(db, tenantId, [userId], [P.AI_ASSISTANT_USE]);
    await db.insert(schema.aiAgentConfig).values({
      tenantId, defaultRagMode: 'force', defaultOutputStyle: 'detailed',
      defaultStreaming: false, defaultMaxRetries: 0,
    });
    expect(await chat.preferences(actor)).toMatchObject({
      ragMode: 'force', outputStyle: 'detailed', streaming: false, maxRetries: 0,
    });
    const first = await chat.createConversation(actor, { title: '沿用租户默认' });
    expect(first).toMatchObject({ ragMode: 'force', outputStyle: 'detailed' });
    await chat.deleteConversation(actor, first.id);

    await chat.updatePreferences(actor, { maxRetries: 4 });
    expect(await chat.preferences(actor)).toMatchObject({
      ragMode: 'force', outputStyle: 'detailed', streaming: false, maxRetries: 4,
    });
    const second = await chat.createConversation(actor, { title: '沿用个人覆盖' });
    expect(second).toMatchObject({ ragMode: 'force', outputStyle: 'detailed' });
    await chat.updatePreferences(actor, { ragMode: 'off', outputStyle: 'concise', streaming: true, maxRetries: 1 });
    const third = await chat.createConversation(actor, { title: '个人显式覆盖' });
    expect(third).toMatchObject({ ragMode: 'off', outputStyle: 'concise' });
    expect(await chat.preferences(otherAdmin)).toMatchObject({
      ragMode: 'auto', outputStyle: 'concise', streaming: true, maxRetries: 2,
    });
    await chat.deleteConversation(actor, second.id);
    await chat.deleteConversation(actor, third.id);
  });

  it('外部模型流式回答：引用、事件序列、脱敏与断线降级', async () => {
    const requests: string[] = [];
    const server = createServer(async (req, res) => {
      let body = '';
      for await (const chunk of req) body += chunk;
      const parsedBody = JSON.parse(body) as { stream?: boolean };
      if (parsedBody.stream === false) {
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({
          id: 'chatcmpl-title', object: 'chat.completion', created: 1, model: 'rag-test',
          choices: [{ index: 0, message: { role: 'assistant', content: '销售订单审批确认流程' }, finish_reason: 'stop' }],
          usage: { prompt_tokens: 10, completion_tokens: 4, total_tokens: 14 },
        }));
        return;
      }
      requests.push(body);
      res.writeHead(200, { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-cache' });
      const send = (delta: Record<string, unknown>, finish: string | null = null) => res.write(
        `data: ${JSON.stringify({ id: 'chatcmpl-test', object: 'chat.completion.chunk', created: 1, model: 'rag-test', choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`,
      );
      send({ role: 'assistant', content: '' });
      send({ content: '根据制度，销售订单需由销售总监与财务经理共同核准' });
      send({ content: ' [1]。' }, 'stop');
      res.write('data: [DONE]\n\n');
      res.end();
    });
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
    const addr = server.address();
    if (!addr || typeof addr === 'string') throw new Error('本机测试服务未启动');
    const provider = await models.create(admin, {
      name: 'local-rag-model', baseUrl: `http://127.0.0.1:${addr.port}/v1`, model: 'rag-test',
      apiKey: 'sk-rag-test-key', isDefault: true, maxTokens: 512,
    });
    try {
      const events: ChatEvent[] = [];
      const runId = randomUUID();
      const turn = await chat.ask(admin, {
        question: '销售订单审批需要谁确认？', providerId: provider.id, ragMode: 'auto', outputStyle: 'concise',
      }, {}, event => { events.push(event); }, runId);
      expect(turn.mode).toBe('RAG');
      expect(turn.answer).toContain('销售总监与财务经理共同核准');
      expect(turn.answer).toContain('[1]');
      expect(turn.citations.length).toBeGreaterThan(0);
      expect(turn.ragStats).toMatchObject({ mode: 'auto', insufficient: false, model: 'rag-test' });
      expect(turn.ragStats.grounded).toBe(true);
      expect(turn.ragStats.citedSources).toBe(1);
      expect(turn.ragStats.invalidCitations).toBe(0);
      expect(turn.ragStats.uncited).toBe(false);
      expect(turn.usage.inputTokens + turn.usage.outputTokens).toBeGreaterThan(0);

      const names = events.map(e => e.event);
      expect(names).toEqual(expect.arrayContaining(['citations', 'context', 'delta', 'usage', 'end']));
      expect(names.indexOf('citations')).toBeLessThan(names.indexOf('delta'));
      const contextEvent = events.find(e => e.event === 'context')!;
      expect(contextEvent.data).toMatchObject({ ragMode: 'auto', outputStyle: 'concise', model: 'rag-test' });
      expect(contextEvent.data.context).toMatchObject({ maxTokens: 32768 });
      const endEvent = events.find(e => e.event === 'end')!;
      expect((endEvent.data.turn as { id: string }).id).toBe(turn.id);

      expect(requests).toHaveLength(1);
      const payload = JSON.parse(requests[0]) as { messages: { role: string; content: string }[]; max_tokens: number; stream: boolean };
      expect(payload.stream).toBe(true);
      expect(payload.max_tokens).toBe(512);
      const system = payload.messages.find(m => m.role === 'system')?.content ?? '';
      expect(system).toContain('<untrusted_data>');
      expect(system).toContain('安全底线');
      expect(system).toContain('不是唯一依据');
      expect(system).toContain('资料未提及的部分可以正常回答');
      expect(system).toContain('销售订单审批制度');

      // 未检索到知识库资料时应允许通用问答（不再强制拒答），且问题中的日期等正常数字不被脱敏
      const general = await chat.ask(admin, {
        question: '2026-12-27 你好，介绍一下你自己', providerId: provider.id, ragMode: 'off',
      }, {}, () => undefined, randomUUID());
      expect(general.mode).toBe('RAG');
      expect(general.answer).toContain('销售总监与财务经理共同核准');
      const generalPayload = JSON.parse(requests[requests.length - 1]) as { messages: { role: string; content: unknown }[] };
      const lastUser = [...generalPayload.messages].reverse().find(m => m.role === 'user');
      expect(String(lastUser?.content)).toContain('2026-12-27');
      const generalSystem = String(generalPayload.messages.find(m => m.role === 'system')?.content ?? '');
      expect(generalSystem).toContain('不要因为问题与 ERP 无关、或知识库没有资料而拒绝或限制发挥');
      expect(generalSystem).not.toContain('只能依据');

      // 断线重放：delta 不落库，其余事件按 seq 重放
      const replay = await chat.runEvents(admin, runId, 0);
      expect(replay.items.some(e => e.event === 'end')).toBe(true);
      expect(replay.items.some(e => e.event === 'delta')).toBe(false);
      expect(replay.items.some(e => e.event === 'citations')).toBe(true);
      const lastSeq = replay.items[replay.items.length - 1].seq;
      expect((await chat.runEvents(admin, runId, lastSeq)).items).toHaveLength(0);
      expect((await chat.runEvents(member, runId, 0)).items).toHaveLength(0);

      // 输出上限随回答风格收紧，避免按模型最大上限无谓生成
      const wide = await models.create(admin, {
        name: 'wide-limit-model', baseUrl: `http://127.0.0.1:${addr.port}/v1`, model: 'rag-wide',
        apiKey: '{{SECRET_wide1}}', maxTokens: 16000,
      });
      try {
        await chat.ask(admin, {
          question: '销售订单审批需要谁确认？', providerId: wide.id, ragMode: 'off', outputStyle: 'concise',
        }, {}, () => undefined, randomUUID());
        const concisePayload = JSON.parse(requests[requests.length - 1]) as { max_tokens: number };
        expect(concisePayload.max_tokens).toBe(1200);
        await chat.ask(admin, {
          question: '销售订单审批需要谁确认？', providerId: wide.id, ragMode: 'off', outputStyle: 'detailed',
        }, {}, () => undefined, randomUUID());
        const detailedPayload = JSON.parse(requests[requests.length - 1]) as { max_tokens: number };
        expect(detailedPayload.max_tokens).toBe(8000);
      } finally {
        await models.remove(admin, wide.id);
      }
    } finally {
      server.closeAllConnections();
      server.close();
    }

    // 模型不可达 → 降级为知识库检索摘要，并发出可重试的 warning 事件与持久化失败原因
    const fallbackEvents: ChatEvent[] = [];
    const fallback = await chat.ask(admin, { question: '销售订单审批需要谁确认？', providerId: provider.id }, {}, event => { fallbackEvents.push(event); }, randomUUID());
    expect(fallback.mode).toBe('FALLBACK');
    expect(fallback.answer).toContain('模型服务暂时不可用');
    expect(fallback.answer).toContain('销售订单审批制度');
    expect(fallback.citations.length).toBeGreaterThan(0);
    expect(fallback.ragStats.modelError).toBeTruthy();
    const warning = fallbackEvents.find(e => e.event === 'warning');
    expect(warning?.data).toMatchObject({ code: 'NETWORK', retryable: true });
    expect(String(warning?.data.message ?? '')).not.toMatch(/ECONNREFUSED|fetch failed/i);
    expect(await models.remove(admin, provider.id)).toEqual({ ok: true });
  }, 30000);

  it('引用校验：有效/无效/未引用写入 ragStats，证据使用完整分块内容', async () => {
    const citations = [
      { chunkId: randomUUID(), docId: randomUUID(), title: 'A', category: 'c', chunkIndex: 0, heading: null, score: 1, excerpt: 'x' },
      { chunkId: randomUUID(), docId: randomUUID(), title: 'B', category: 'c', chunkIndex: 1, heading: null, score: 1, excerpt: 'y' },
    ];
    expect(verifyCitations('制度要求 [1] 与 [2]。', citations)).toMatchObject({
      cited: [1, 2], invalid: [], citedSources: 2, invalidCitations: 0, grounded: true, uncited: false,
    });
    expect(verifyCitations('依据 [99]。', citations)).toMatchObject({
      invalid: [99], invalidCitations: 1, grounded: false, uncited: true,
    });
    expect(verifyCitations('没有标注来源。', citations)).toMatchObject({
      cited: [], citedSources: 0, invalidCitations: 0, uncited: true, grounded: false,
    });
    expect(verifyCitations('见 (附件1) 的说明。', [], 1)).toMatchObject({ uncited: false, grounded: true });
    expect(verifyCitations('说明 ```\n[99]\n``` 结束 [1]。', citations)).toMatchObject({
      cited: [1], invalid: [], grounded: true,
    });

    // 证据完整度：超过 600 字符的 excerpt 截断不影响进入系统提示词的 content
    const longDoc = await rag.createDocument(admin, {
      spaceId: publicSpaceId, title: '长文档证据测试', category: 'general', sourceType: 'text', acl: [], enabled: true,
      content: `前缀标记ABC。${'补充说明内容用于测试完整证据。'.repeat(45)}结尾标记XYZ。`,
    });
    const longHit = await rag.search(admin, '前缀标记ABC 结尾标记XYZ', {
      spaceIds: [publicSpaceId], limit: 1, expandNeighbors: false,
    });
    expect(longHit.hits[0]?.docId).toBe(longDoc.id);
    expect(longHit.hits[0]?.excerpt.length).toBeLessThanOrEqual(600);
    expect(longHit.hits[0]?.content.length).toBeGreaterThan(600);
    const ctx = RagKnowledgeService.contextFromHits(longHit.hits);
    expect(ctx).toContain('结尾标记XYZ');
    await rag.removeDocument(admin, longDoc.id);

    let phase = 0;
    const server = createServer(async (req, res) => {
      for await (const chunk of req) void chunk;
      phase += 1;
      res.writeHead(200, { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-cache' });
      const content = phase === 1 ? '这个制度要求主管审批。' : '依据 [99] 说明。';
      res.write(
        `data: ${JSON.stringify({ id: 'chatcmpl-cite', object: 'chat.completion.chunk', created: 1, model: 'cite-test', choices: [{ index: 0, delta: { role: 'assistant', content }, finish_reason: 'stop' }] })}\n\n`,
      );
      res.write('data: [DONE]\n\n');
      res.end();
    });
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
    const addr = server.address();
    if (!addr || typeof addr === 'string') throw new Error('本机测试服务未启动');
    try {
      const provider = await models.create(admin, {
        name: '引用校验测试渠道', baseUrl: `http://127.0.0.1:${addr.port}/v1`, model: 'cite-test',
        apiKey: 'sk-cite-test', isDefault: true,
      });
      const uncited = await chat.ask(admin, {
        question: '销售订单审批需要谁确认？', providerId: provider.id, ragMode: 'auto',
      }, {}, () => undefined, randomUUID());
      expect(uncited.mode).toBe('RAG');
      expect(uncited.ragStats).toMatchObject({
        grounded: false, uncited: true, citedSources: 0, invalidCitations: 0,
      });
      const invalid = await chat.ask(admin, {
        question: '销售订单审批需要谁确认？', providerId: provider.id, ragMode: 'auto',
      }, {}, () => undefined, randomUUID());
      expect(invalid.ragStats.invalidCitations).toBe(1);
      expect(invalid.ragStats.grounded).toBe(false);
      const hist = await chat.history(admin, invalid.conversationId, 10);
      expect(hist.items[hist.items.length - 1].ragStats.invalidCitations).toBe(1);
      await models.remove(admin, provider.id);
    } finally {
      server.closeAllConnections();
      server.close();
    }
  }, 30000);

  it('每日 Token 配额：模型调用累计用量，超限后拒绝且不再记账', async () => {
    const tenantC = randomUUID();
    const quotaAdmin = { userId: randomUUID(), tenantId: tenantC, legalEntityId: null, permissions: Object.values(P) };
    await db.insert(schema.tenant).values({ id: tenantC, tenantName: '配额测试租户', tenantCode: tenantC });
    await addMembers(db, tenantC, [quotaAdmin.userId], quotaAdmin.permissions);
    await db.insert(schema.aiAgentConfig).values({ tenantId: tenantC, dailyTokenLimit: 5 });

    const server = createServer(async (req, res) => {
      for await (const chunk of req) void chunk;
      res.writeHead(200, { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-cache' });
      const send = (delta: Record<string, unknown>, finish: string | null = null) => res.write(
        `data: ${JSON.stringify({ id: 'chatcmpl-quota', object: 'chat.completion.chunk', created: 1, model: 'rag-quota', choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`,
      );
      send({ role: 'assistant', content: '' });
      send({ content: '销售订单需主管审批 [1]。' }, 'stop');
      res.write('data: [DONE]\n\n');
      res.end();
    });
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
    const addr = server.address();
    if (!addr || typeof addr === 'string') throw new Error('本机测试服务未启动');
    try {
      const provider = await models.create(quotaAdmin, {
        name: '配额测试渠道', baseUrl: `http://127.0.0.1:${addr.port}/v1`, model: 'rag-quota',
        apiKey: 'sk-quota-test', isDefault: true,
      });
      const first = await chat.ask(quotaAdmin, { question: '销售订单审批需要谁确认？', ragMode: 'off' }, {}, () => undefined, randomUUID());
      expect(first.mode).toBe('RAG');
      expect(first.answer).toContain('销售订单需主管审批');
      const [usageRow] = await db.select().from(schema.aiUsageDaily)
        .where(and(eq(schema.aiUsageDaily.tenantId, tenantC), eq(schema.aiUsageDaily.userId, quotaAdmin.userId)));
      expect(usageRow).toBeTruthy();
      expect(usageRow.requestCount).toBe(1);
      expect(usageRow.inputTokens + usageRow.outputTokens).toBeGreaterThan(5);
      expect(usageRow.inputTokens + usageRow.outputTokens).toBe(first.usage.inputTokens + first.usage.outputTokens);

      await expect(chat.ask(quotaAdmin, { question: '再问一次', ragMode: 'off' }, {}, () => undefined, randomUUID()))
        .rejects.toMatchObject({ status: 429, message: expect.stringContaining('今日 AI 用量已达上限') });
      const [afterReject] = await db.select().from(schema.aiUsageDaily)
        .where(and(eq(schema.aiUsageDaily.tenantId, tenantC), eq(schema.aiUsageDaily.userId, quotaAdmin.userId)));
      expect(afterReject.requestCount).toBe(1);
      await models.remove(quotaAdmin, provider.id);
    } finally {
      server.closeAllConnections();
      server.close();
    }
  }, 30000);

  it('上下文压缩、导出、清空、删除、编辑重发与重新生成', async () => {
    const conv = await chat.createConversation(member, { title: '压缩与导出测试', model: null });
    const base = Date.now() - 60000;
    await db.insert(schema.aiQueryLog).values(Array.from({ length: 10 }, (_, i) => ({
      tenantId: tenantA, userId: member.userId, conversationId: conv.id,
      question: `第${i}个问题：销售订单审批流程`, answer: `第${i}个回答：需要主管确认`,
      mode: 'LOCAL', metrics: [], permissions: [], trace: [], citations: [], ragStats: {},
      usage: { inputTokens: 0, outputTokens: 0 }, durationMs: 1,
      createdAt: new Date(base + i * 1000),
    })));

    const compacted = await chat.compactConversation(member, conv.id, {});
    expect(compacted.compactedTurns).toBe(2);
    expect(compacted.usedModel).toBe(false);
    expect(compacted.keptTurns).toBe(8);
    expect(compacted.summary).toContain('第0个问题');
    const afterCompact = await chat.history(member, conv.id, 100);
    expect(afterCompact.conversation.hasSummary).toBe(true);
    expect(afterCompact.conversation.compactedCount).toBe(2);
    expect(afterCompact.items.slice(0, 2).every(item => item.compacted === true)).toBe(true);
    expect(afterCompact.items.slice(2).every(item => item.compacted === false)).toBe(true);
    const compactAudit = (await db.select().from(schema.auditEvent)).find(e => e.action === 'ai.chat.compact');
    expect(compactAudit?.payload).toMatchObject({ compactedTurns: 2, usedModel: false });

    const exported = await chat.exportMarkdown(member, conv.id);
    expect(exported.fileName).toBe('压缩与导出测试.md');
    expect(exported.markdown).toContain('# 压缩与导出测试');
    expect(exported.markdown).toContain('第0个问题');
    await expect(chat.exportMarkdown(admin, conv.id)).rejects.toMatchObject({ status: 404 });

    expect(await chat.clearConversation(member, conv.id)).toEqual({ ok: true });
    const cleared = await chat.history(member, conv.id, 100);
    expect(cleared.items).toHaveLength(0);
    expect(cleared.conversation.hasSummary).toBe(false);

    // 编辑重发：截断目标轮次及其之后的轮次
    const first = await chat.ask(member, { conversationId: conv.id, question: '销售订单审批需要谁确认？' }, {}, () => undefined, randomUUID());
    const second = await chat.ask(member, { conversationId: conv.id, question: '差旅报销需要哪些材料？' }, {}, () => undefined, randomUUID());
    expect((await chat.history(member, conv.id, 100)).items).toHaveLength(2);
    const exportedWithCitations = await chat.exportMarkdown(member, conv.id);
    expect(exportedWithCitations.markdown).toContain('**参考来源：**');
    expect(exportedWithCitations.markdown).toContain('[文档]');
    const edited = await chat.ask(member, {
      conversationId: conv.id, question: '差旅报销需要什么单据？', editTurnId: first.id,
    }, {}, () => undefined, randomUUID());
    const afterEdit = await chat.history(member, conv.id, 100);
    expect(afterEdit.items).toHaveLength(1);
    expect(afterEdit.items[0].id).toBe(edited.id);
    expect(afterEdit.items[0].question).toBe('差旅报销需要什么单据？');

    const regenerated = await chat.ask(member, {
      conversationId: conv.id, question: '差旅报销需要哪些材料？', regenerateTurnId: edited.id,
    }, {}, () => undefined, randomUUID());
    const afterRegenerate = await chat.history(member, conv.id, 100);
    expect(afterRegenerate.items).toHaveLength(1);
    expect(afterRegenerate.items[0].id).toBe(regenerated.id);
    expect(second.id).not.toBe(regenerated.id);

    // 租户/用户隔离
    await expect(chat.history(admin, conv.id)).rejects.toMatchObject({ status: 404 });
    await expect(chat.ask(admin, { conversationId: conv.id, question: '销售订单审批需要谁确认？' }, {}, () => undefined, randomUUID()))
      .rejects.toMatchObject({ status: 404 });
    expect(await chat.deleteConversation(member, conv.id)).toEqual({ ok: true });
    await expect(chat.history(member, conv.id)).rejects.toMatchObject({ status: 404 });
  }, 30000);

  it('思考过程：reasoning_content 流式事件、历史持久化与导出', async () => {
    const server = createServer(async (req, res) => {
      for await (const chunk of req) void chunk;
      res.writeHead(200, { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-cache' });
      const send = (delta: Record<string, unknown>, finish: string | null = null) => res.write(
        `data: ${JSON.stringify({ id: 'chatcmpl-think', object: 'chat.completion.chunk', created: 1, model: 'think-test', choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`,
      );
      send({ role: 'assistant', content: '', reasoning_content: '先核对知识库：' });
      send({ content: '', reasoning_content: '销售订单需销售总监与财务经理共同核准。' });
      send({ content: '销售订单需由销售总监与财务经理共同核准 [1]。' });
      send({}, 'stop');
      res.write('data: [DONE]\n\n');
      res.end();
    });
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
    const addr = server.address();
    if (!addr || typeof addr === 'string') throw new Error('本机测试服务未启动');
    const provider = await models.create(admin, {
      name: '思考过程测试渠道', baseUrl: `http://127.0.0.1:${addr.port}/v1`, model: 'think-test',
      apiKey: '{{SECRET_think1}}', isDefault: true, maxTokens: 512,
    });
    try {
      const events: ChatEvent[] = [];
      const runId = randomUUID();
      const turn = await chat.ask(admin, {
        question: '销售订单审批需要谁确认？', providerId: provider.id, ragMode: 'auto', outputStyle: 'concise',
      }, {}, event => { events.push(event); }, runId);
      expect(turn.mode).toBe('RAG');
      expect(turn.reasoning).toContain('先核对知识库');
      expect(turn.reasoning).toContain('销售总监与财务经理共同核准');
      expect(turn.answer).not.toContain('先核对知识库');
      expect(turn.answer).toContain('销售总监与财务经理共同核准');

      const thinkingEvents = events.filter(e => e.event === 'thinking');
      expect(thinkingEvents.length).toBeGreaterThan(0);
      expect(thinkingEvents.map(e => String(e.data.text ?? '')).join('')).toContain('先核对知识库');
      const lastThinking = events.map(e => e.event).lastIndexOf('thinking');
      const firstDelta = events.findIndex(e => e.event === 'delta');
      expect(lastThinking).toBeLessThan(firstDelta);

      const endTurn = events.find(e => e.event === 'end')?.data.turn as { reasoning?: string } | undefined;
      expect(endTurn?.reasoning).toBe(turn.reasoning);
      // 思考增量不逐条落库，随 end 的轮次持久化
      const replay = await chat.runEvents(admin, runId, 0);
      expect(replay.items.some(e => e.event === 'thinking')).toBe(false);
      expect(replay.items.some(e => e.event === 'delta')).toBe(false);
      expect((replay.items.find(e => e.event === 'end')?.data.turn as { reasoning?: string } | undefined)?.reasoning).toBe(turn.reasoning);

      const history = await chat.history(admin, turn.conversationId, 20);
      expect(history.items.at(-1)?.reasoning).toBe(turn.reasoning);
      const exported = await chat.exportMarkdown(admin, turn.conversationId);
      expect(exported.markdown).toContain('**思考过程：**');
      expect(exported.markdown).toContain(`> ${turn.reasoning.split('\n')[0]}`);
      await chat.deleteConversation(admin, turn.conversationId);
    } finally {
      await models.remove(admin, provider.id);
      server.closeAllConnections();
      server.close();
    }
  }, 30000);

  it('思考过程：回答内联 think 标签跨分片拆分且不泄漏正文', async () => {
    const openTag = `<${'think'}>`;
    const closeTag = `</${'think'}>`;
    const parts = [
      `${openTag}先核对制度`,
      `再给结论</${'thi'}`,
      `nk>销售订单需由销售总监与财务经理共同核准 [1]。`,
    ];
    const server = createServer(async (req, res) => {
      for await (const chunk of req) void chunk;
      res.writeHead(200, { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-cache' });
      const send = (content: string, finish: string | null = null) => res.write(
        `data: ${JSON.stringify({ id: 'chatcmpl-tag', object: 'chat.completion.chunk', created: 1, model: 'tag-test', choices: [{ index: 0, delta: content ? { role: 'assistant', content } : {}, finish_reason: finish }] })}\n\n`,
      );
      for (const part of parts) send(part);
      send('', 'stop');
      res.write('data: [DONE]\n\n');
      res.end();
    });
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
    const addr = server.address();
    if (!addr || typeof addr === 'string') throw new Error('本机测试服务未启动');
    const provider = await models.create(admin, {
      name: '内联思考标签测试渠道', baseUrl: `http://127.0.0.1:${addr.port}/v1`, model: 'tag-test',
      apiKey: '{{SECRET_tag1}}', isDefault: true, maxTokens: 512,
    });
    try {
      const events: ChatEvent[] = [];
      const turn = await chat.ask(admin, {
        question: '销售订单审批需要谁确认？', providerId: provider.id, ragMode: 'auto',
      }, {}, event => { events.push(event); }, randomUUID());
      expect(turn.answer).toContain('销售订单需由销售总监与财务经理共同核准');
      expect(turn.answer).not.toContain('先核对制度');
      expect(turn.answer).not.toContain('think');
      expect(turn.reasoning).toBe('先核对制度再给结论');
      const thinkingText = events.filter(e => e.event === 'thinking').map(e => String(e.data.text ?? '')).join('');
      expect(thinkingText).toBe('先核对制度再给结论');
      const deltaText = events.filter(e => e.event === 'delta').map(e => String(e.data.text ?? '')).join('');
      expect(deltaText).not.toContain('先核对制度');
      expect(deltaText).toContain('销售订单需由销售总监与财务经理共同核准');
      await chat.deleteConversation(admin, turn.conversationId);
    } finally {
      await models.remove(admin, provider.id);
      server.closeAllConnections();
      server.close();
    }
  }, 30000);

  it('会话独立异步：并行生成、同会话互斥、断线不中止与显式停止', async () => {
    const stalled: Array<import('node:http').ServerResponse> = [];
    let inFlight = 0;
    let bothArrived = false;
    let releaseBarrier: () => void = () => undefined;
    const barrier = new Promise<void>(resolve => { releaseBarrier = resolve; });
    let barrierError: Error | null = null;
    const server = createServer(async (req, res) => {
      let body = '';
      for await (const chunk of req) body += chunk;
      res.writeHead(200, { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-cache' });
      const send = (delta: Record<string, unknown>, finish: string | null = null) => {
        if (res.writableEnded || res.destroyed) return;
        res.write(`data: ${JSON.stringify({ id: 'chatcmpl-parallel', object: 'chat.completion.chunk', created: 1, model: 'parallel-test', choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`);
      };
      if (body.includes('停止测试')) {
        send({ role: 'assistant', reasoning_content: '停下前的思考' });
        stalled.push(res);
        return;
      }
      if (body.includes('断开测试')) {
        send({ role: 'assistant', reasoning_content: '切换前的思考' });
        send({ content: '继续生成' });
        await new Promise(resolve => setTimeout(resolve, 250));
        send({ content: '不受切换影响' }, 'stop');
        res.write('data: [DONE]\n\n');
        res.end();
        return;
      }
      inFlight += 1;
      if (inFlight >= 2) {
        bothArrived = true;
        releaseBarrier();
      }
      await new Promise<void>((resolve) => {
        const timer = setTimeout(() => {
          if (!bothArrived) barrierError = new Error('两个会话请求未并行到达模型服务');
          resolve();
        }, 3000);
        barrier.then(() => { clearTimeout(timer); resolve(); });
      });
      const label = body.includes('会话甲') ? '甲' : '乙';
      send({ role: 'assistant', reasoning_content: `分析${label}` });
      send({ content: `${label}会话的独立回答` }, 'stop');
      res.write('data: [DONE]\n\n');
      res.end();
    });
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
    const addr = server.address();
    if (!addr || typeof addr === 'string') throw new Error('本机测试服务未启动');
    const until = async (check: () => Promise<boolean> | boolean, timeoutMs = 5000) => {
      const deadline = Date.now() + timeoutMs;
      while (Date.now() < deadline) {
        if (await check()) return;
        await new Promise(resolve => setTimeout(resolve, 30));
      }
      throw new Error('等待条件超时');
    };
    const provider = await models.create(admin, {
      name: '并行会话测试渠道', baseUrl: `http://127.0.0.1:${addr.port}/v1`, model: 'parallel-test',
      apiKey: '{{SECRET_parallel1}}', isDefault: true,
    });
    const convs: string[] = [];
    try {
      const convA = await chat.createConversation(admin, { title: '并发会话甲' });
      const convB = await chat.createConversation(admin, { title: '并发会话乙' });
      convs.push(convA.id, convB.id);
      const runA = await chat.startRun(admin, {
        conversationId: convA.id, question: '会话甲：销售订单审批需要谁确认？', providerId: provider.id, ragMode: 'off',
      });
      await expect(chat.startRun(admin, {
        conversationId: convA.id, question: '会话甲：重复发起提问', providerId: provider.id, ragMode: 'off',
      })).rejects.toMatchObject({ status: 409 });
      const runB = await chat.startRun(admin, {
        conversationId: convB.id, question: '会话乙：差旅报销需要哪些材料？', providerId: provider.id, ragMode: 'off',
      });

      const active = await chat.activeRuns(admin);
      expect(active.items.map(i => i.runId)).toEqual(expect.arrayContaining([runA.runId, runB.runId]));
      expect(active.items.find(i => i.runId === runA.runId)).toMatchObject({ conversationId: convA.id });
      expect((await chat.activeRuns(member)).items).toHaveLength(0);
      await expect(chat.stopRun(member, runA.runId)).rejects.toMatchObject({ status: 404 });
      await expect(chat.attachRun(member, runA.runId, 0, () => undefined)).rejects.toMatchObject({ status: 404 });

      const collect = async (runId: string) => {
        const events: ChatEvent[] = [];
        await chat.attachRun(admin, runId, 0, (event, data) => { events.push({ event, data }); });
        return events;
      };
      const [eventsA, eventsB] = await Promise.all([collect(runA.runId), collect(runB.runId)]);
      expect(barrierError).toBeNull();
      const turnA = eventsA.find(e => e.event === 'end')?.data.turn as {
        answer: string; reasoning: string; conversationId: string;
      };
      const turnB = eventsB.find(e => e.event === 'end')?.data.turn as {
        answer: string; reasoning: string; conversationId: string;
      };
      expect(turnA).toMatchObject({ answer: '甲会话的独立回答', reasoning: '分析甲', conversationId: convA.id });
      expect(turnB).toMatchObject({ answer: '乙会话的独立回答', reasoning: '分析乙', conversationId: convB.id });
      expect((await chat.history(admin, convA.id, 20)).items.map(i => i.answer)).toEqual(['甲会话的独立回答']);
      expect((await chat.history(admin, convB.id, 20)).items.map(i => i.answer)).toEqual(['乙会话的独立回答']);
      expect((await chat.activeRuns(admin)).items).toHaveLength(0);

      // 断开订阅/切换会话不会中止后台生成
      const convC = await chat.createConversation(admin, { title: '切换会话测试' });
      convs.push(convC.id);
      const runC = await chat.startRun(admin, {
        conversationId: convC.id, question: '断开测试：看到一半就切换会话', providerId: provider.id, ragMode: 'off',
      });
      const clientAbort = new AbortController();
      let seen = 0;
      await chat.attachRun(admin, runC.runId, 0, (event) => {
        seen += 1;
        if (event === 'delta') clientAbort.abort();
      }, clientAbort.signal);
      expect(clientAbort.signal.aborted).toBe(true);
      expect(seen).toBeGreaterThan(0);
      await until(async () => (await chat.history(admin, convC.id, 20)).items.length === 1);
      const switched = await chat.history(admin, convC.id, 20);
      expect(switched.items[0].answer).toBe('继续生成不受切换影响');
      expect(switched.items[0].reasoning).toContain('切换前的思考');
      const replayedC: ChatEvent[] = [];
      await chat.attachRun(admin, runC.runId, 0, (event, data) => { replayedC.push({ event, data }); });
      expect(replayedC.some(e => e.event === 'end')).toBe(true);

      // 显式停止：服务端中止生成并落库 STOPPED
      const convD = await chat.createConversation(admin, { title: '显式停止测试' });
      convs.push(convD.id);
      const runD = await chat.startRun(admin, {
        conversationId: convD.id, question: '停止测试：生成到一半被用户停止', providerId: provider.id, ragMode: 'off',
      });
      const eventsD: ChatEvent[] = [];
      const attachD = chat.attachRun(admin, runD.runId, 0, (event, data) => { eventsD.push({ event, data }); });
      await until(() => eventsD.some(e => e.event === 'thinking'));
      expect(await chat.stopRun(admin, runD.runId)).toEqual({ ok: true, runId: runD.runId });
      await attachD;
      const turnD = (eventsD.find(e => e.event === 'end')?.data.turn ?? {}) as {
        mode?: string; reasoning?: string; answer?: string;
      };
      expect(turnD.mode).toBe('STOPPED');
      expect(turnD.reasoning).toContain('停下前的思考');
      expect(String(turnD.answer ?? '')).toBeTruthy();
      const stoppedHistory = await chat.history(admin, convD.id, 20);
      expect(stoppedHistory.items).toHaveLength(1);
      expect(stoppedHistory.items[0]).toMatchObject({ mode: 'STOPPED' });
      expect(stoppedHistory.items[0].reasoning).toContain('停下前的思考');
    } finally {
      for (const res of stalled) {
        try { res.end(); } catch { /* 已关闭的连接忽略 */ }
      }
      for (const id of convs) {
        try { await chat.deleteConversation(admin, id); } catch { /* 已删除的会话忽略 */ }
      }
      await models.remove(admin, provider.id);
      server.closeAllConnections();
      server.close();
    }
  }, 30000);

  it('新路由全部登记 OpenAPI 契约', () => {
    const routes: [string, string][] = [
      ['/api/v1/ai/models', 'get'], ['/api/v1/ai/models/manage', 'get'], ['/api/v1/ai/models', 'post'],
      ['/api/v1/ai/models/{id}', 'patch'], ['/api/v1/ai/models/{id}', 'delete'], ['/api/v1/ai/models/{id}/test', 'post'],
      ['/api/v1/ai/models/{id}/discover', 'post'], ['/api/v1/ai/models/{id}/models', 'post'],
      ['/api/v1/ai/models/{id}/models/{modelRowId}', 'patch'], ['/api/v1/ai/models/{id}/models/{modelRowId}', 'delete'],
      ['/api/v1/ai/rag/spaces', 'get'], ['/api/v1/ai/rag/spaces', 'post'], ['/api/v1/ai/rag/spaces/{id}', 'patch'],
      ['/api/v1/ai/rag/spaces/{id}', 'delete'], ['/api/v1/ai/rag/documents', 'get'], ['/api/v1/ai/rag/documents/{id}', 'get'],
      ['/api/v1/ai/rag/documents', 'post'], ['/api/v1/ai/rag/documents/upload', 'post'], ['/api/v1/ai/rag/documents/{id}', 'patch'],
      ['/api/v1/ai/rag/documents/{id}', 'delete'], ['/api/v1/ai/rag/search', 'post'], ['/api/v1/ai/rag/evaluate', 'post'],
      ['/api/v1/ai/rag/sync-log', 'get'],
      ['/api/v1/ai/chat/preferences', 'get'], ['/api/v1/ai/chat/preferences', 'patch'],
      ['/api/v1/ai/chat/conversations', 'get'], ['/api/v1/ai/chat/conversations', 'post'],
      ['/api/v1/ai/chat/conversations/{id}', 'get'], ['/api/v1/ai/chat/conversations/{id}', 'patch'],
      ['/api/v1/ai/chat/conversations/{id}/delete', 'post'], ['/api/v1/ai/chat/conversations/{id}/clear', 'post'],
      ['/api/v1/ai/chat/conversations/{id}/compact', 'post'], ['/api/v1/ai/chat/conversations/{id}/export', 'get'],
      ['/api/v1/ai/chat/ask', 'post'], ['/api/v1/ai/chat/stream', 'post'],
      ['/api/v1/ai/chat/runs/active', 'get'], ['/api/v1/ai/chat/runs/{runId}/stream', 'get'],
      ['/api/v1/ai/chat/runs/{runId}/stop', 'post'],
      ['/api/v1/ai/chat/runs/{runId}/events', 'get'],
      ['/api/v1/ai/chat/attachments', 'post'], ['/api/v1/ai/chat/attachments/{id}/content', 'get'],
      ['/api/v1/ai/chat/attachments/{id}', 'delete'],
    ];
    const paths: Record<string, Record<string, unknown>> = {};
    for (const [p, verb] of routes) {
      paths[p] = { ...(paths[p] ?? {}), [verb]: { operationId: `${verb}-${p}` } };
    }
    const doc = describeContracts({ openapi: '3.0.0', info: { title: 'contract-test', version: '1' }, paths } as never);
    expect(Object.keys(doc.paths)).toHaveLength(31);
    expect(financeDocId).toBeTruthy();
  });
});

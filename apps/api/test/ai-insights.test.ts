import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { createServer, type Server, type ServerResponse } from 'node:http';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { PERMISSIONS as P, aiCompareSchema } from '@nexus/shared';
import { config } from '../src/config';
import * as schema from '../src/db/schema';
import type { Database } from '../src/db/client';
import { addMembers } from './members';
import { AuditService } from '../src/modules/platform/audit.service';
import { AiConfigService } from '../src/modules/ai/config.service';
import { AiInsightsService } from '../src/modules/ai/ai-insights.service';
import { RagKnowledgeService } from '../src/modules/ai/rag/service';
import { ModelRegistryService } from '../src/modules/ai/rag/model-registry.service';
import { RagChatService, cleanGeneratedTitle, type ChatEvent } from '../src/modules/ai/rag/chat.service';
import { ChatAttachmentService } from '../src/modules/ai/rag/chat-attachment.service';
import { costMicrosFor, recordTokenUsage } from '../src/modules/ai/guard';
import { ToolRegistry } from '../src/modules/ai/tool-spec';
import type { AiToolCatalog } from '../src/modules/ai/ai-tool-catalog';

const pg = new PGlite();
const memory = drizzle(pg, { schema });
const db = memory as unknown as Database;
const audit = new AuditService(db);
const aiConfig = new AiConfigService(db, audit);
const insights = new AiInsightsService(db, audit);
const rag = new RagKnowledgeService(db, audit);
const models = new ModelRegistryService(db, audit);
const registry = new ToolRegistry();
const fakeCatalog = {
  toolRegistry: registry,
  transportClient: { get: async () => ({ status: 200, body: {} }) },
} as unknown as AiToolCatalog;
const chat = new RagChatService(db, audit, rag, models, new ChatAttachmentService(db, audit), fakeCatalog);

const initialAiConfig = { ...config.ai };

const tenantA = randomUUID();
const tenantB = randomUUID();
const quotaTenant = randomUUID();
const auditTenant = randomUUID();
const otherAuditTenant = randomUUID();
const all = Object.values(P);

const admin = { userId: randomUUID(), tenantId: tenantA, legalEntityId: null, permissions: all };
const member = { userId: randomUUID(), tenantId: tenantA, legalEntityId: null, permissions: [P.AI_ASSISTANT_USE, P.AI_MODEL_USE] };
const basic = { userId: randomUUID(), tenantId: tenantA, legalEntityId: null, permissions: [P.AI_ASSISTANT_USE] };
const adminB = { userId: randomUUID(), tenantId: tenantB, legalEntityId: null, permissions: all };
const quotaAdmin = { userId: randomUUID(), tenantId: quotaTenant, legalEntityId: null, permissions: all };
const quotaStaff = { userId: randomUUID(), tenantId: quotaTenant, legalEntityId: null, permissions: [P.AI_ASSISTANT_USE] };
const auditAdmin = { userId: randomUUID(), tenantId: auditTenant, legalEntityId: null, permissions: all };
const auditStaff = { userId: randomUUID(), tenantId: auditTenant, legalEntityId: null, permissions: [P.AI_ASSISTANT_USE] };
const auditAdminOther = { userId: randomUUID(), tenantId: otherAuditTenant, legalEntityId: null, permissions: all };

type LlmRequest = {
  model?: string;
  messages: { role: string; content?: unknown }[];
  tools?: { function?: { name?: string } }[];
};

let plan: { toolRounds?: number; answer?: string } = {};
let toolExecutions = 0;
let chatRequests: LlmRequest[] = [];
let server: Server;
let providerId = '';
let deadProviderId = '';

const sse = (res: ServerResponse, delta: Record<string, unknown>, finish: string | null = null) => {
  res.write(`data: ${JSON.stringify({
    id: 'chatcmpl-insights', object: 'chat.completion.chunk', created: 1, model: 'gpt-test',
    choices: [{ index: 0, delta, finish_reason: finish }],
  })}\n\n`);
};

const sendJson = (res: ServerResponse, content: string) => {
  res.writeHead(200, { 'content-type': 'application/json' });
  res.end(JSON.stringify({
    id: 'chatcmpl-json', object: 'chat.completion', created: 1, model: 'json',
    choices: [{ index: 0, message: { role: 'assistant', content }, finish_reason: 'stop' }],
    usage: { prompt_tokens: 100, completion_tokens: 20, total_tokens: 120 },
  }));
};

beforeAll(async () => {
  await migrate(memory, { migrationsFolder: path.resolve(__dirname, '../migrations') });
  const tenants: [string, string][] = [
    [tenantA, '洞察租户A'], [tenantB, '洞察租户B'], [quotaTenant, '配额租户'],
    [auditTenant, '审计租户'], [otherAuditTenant, '其他审计租户'],
  ];
  for (const [id, name] of tenants) {
    await db.insert(schema.tenant).values({ id, tenantName: name, tenantCode: id });
  }
  await addMembers(db, tenantA, [admin.userId], admin.permissions);
  await addMembers(db, tenantA, [member.userId], member.permissions);
  await addMembers(db, tenantA, [basic.userId], basic.permissions);
  await addMembers(db, tenantB, [adminB.userId], adminB.permissions);
  await addMembers(db, quotaTenant, [quotaAdmin.userId], quotaAdmin.permissions);
  await addMembers(db, quotaTenant, [quotaStaff.userId], quotaStaff.permissions);
  await addMembers(db, auditTenant, [auditAdmin.userId], auditAdmin.permissions);
  await addMembers(db, auditTenant, [auditStaff.userId], auditStaff.permissions);
  await addMembers(db, otherAuditTenant, [auditAdminOther.userId], auditAdminOther.permissions);
  config.ai = { endpoint: '', key: '', model: '' };

  registry.register({
    name: 'metric_sales', title: '销售指标', description: '查询销售指标',
    argsSchema: z.object({ page: z.number().int().min(1).optional() }).strict(),
    requiredPermissions: [P.SALES_ORDER_VIEW], risk: 'safe', tags: ['metrics'],
    source: 'explicit', needsConfirm: false, timeoutMs: 5000, endpoint: '/api/v1/sales/orders',
    handler: async (_ctx, args) => {
      toolExecutions += 1;
      return JSON.stringify({
        items: [{ orderNo: 'SO-1' }, { orderNo: 'SO-2' }],
        summary: '合计 100.00', page: args.page ?? 1,
      });
    },
  });

  server = createServer(async (req, res) => {
    let body = '';
    for await (const chunk of req) body += chunk;
    const payload = JSON.parse(body) as LlmRequest & { stream?: boolean };
    const userText = payload.messages
      .filter(m => m.role === 'user')
      .map(m => String(m.content ?? ''))
      .join('\n');
    if (payload.stream === false) {
      if (userText.includes('请为下面这段对话生成一个简洁的标题')) {
        sendJson(res, '销售审批自动标题');
        return;
      }
      sendJson(res, String(payload.model ?? '').includes('compare-b') ? '模型 B 的对比回答。' : '模型 A 的对比回答。');
      return;
    }
    chatRequests.push(payload);
    res.writeHead(200, { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-cache' });
    const toolMessages = payload.messages.filter(m => m.role === 'tool');
    const wantRounds = plan.toolRounds ?? 0;
    const hasTools = (payload.tools ?? []).length > 0;
    if (hasTools && toolMessages.length < wantRounds) {
      sse(res, { role: 'assistant', content: '' });
      sse(res, {
        tool_calls: [{
          index: 0, id: `call-${toolMessages.length + 1}`, type: 'function',
          function: { name: 'metric_sales', arguments: JSON.stringify({ page: toolMessages.length + 1 }) },
        }],
      });
      sse(res, {}, 'tool_calls');
    } else {
      sse(res, { role: 'assistant', content: '' });
      sse(res, { content: plan.answer ?? '根据制度，销售订单需由销售总监与财务经理共同核准。' });
      sse(res, {}, 'stop');
    }
    res.write('data: [DONE]\n\n');
    res.end();
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  if (!addr || typeof addr === 'string') throw new Error('无法启动本机假模型服务');
  const provider = await models.create(admin, {
    name: '洞察验收渠道', baseUrl: `http://127.0.0.1:${addr.port}/v1`, model: 'gpt-test',
    apiKey: '{{SECRET_insights-model}}', isDefault: true, maxTokens: 512,
  });
  providerId = provider.id;
  await models.addModel(admin, provider.id, { modelId: 'compare-a', displayName: '模型 A', enabled: true, inputPrice: '2', outputPrice: '8' });
  await models.addModel(admin, provider.id, { modelId: 'compare-b', displayName: '模型 B', enabled: true, inputPrice: '1', outputPrice: '2' });

  const probe = createServer();
  await new Promise<void>(resolve => probe.listen(0, '127.0.0.1', resolve));
  const probeAddr = probe.address();
  if (!probeAddr || typeof probeAddr === 'string') throw new Error('无法分配离线端口');
  const deadPort = probeAddr.port;
  await new Promise<void>(resolve => probe.close(() => resolve()));
  const dead = await models.create(admin, {
    name: '离线渠道', baseUrl: `http://127.0.0.1:${deadPort}/v1`, model: 'dead-model',
    apiKey: '{{SECRET_dead-model}}',
  });
  deadProviderId = dead.id;
}, 30000);

afterAll(async () => {
  config.ai = initialAiConfig;
  server?.closeAllConnections();
  server?.close();
  await pg.close();
});

describe('AI 洞察：反馈、提示词库、分享、成本配额、审计、自动标题、对比、来源与步数', () => {
  it('反馈闭环：提交/改评/取消、归属隔离、统计筛选与处理审计', async () => {
    const conv = await chat.createConversation(member, { title: '反馈会话' });
    const inserted = await db.insert(schema.aiQueryLog).values([
      {
        tenantId: tenantA, userId: member.userId, conversationId: conv.id,
        question: '销售订单审批需要谁确认？', answer: '需销售总监与财务经理共同核准。',
        mode: 'RAG', metrics: [], permissions: [], durationMs: 120,
        ragStats: { mode: 'auto', hits: 1, insufficient: false, compacted: false, model: 'gpt-test', grounded: true },
      },
      {
        tenantId: tenantA, userId: member.userId, conversationId: conv.id,
        question: '差旅报销需要哪些材料？', answer: '需附发票与审批单。',
        mode: 'LOCAL', metrics: [], permissions: [], durationMs: 40,
      },
    ]).returning();
    const turn1 = inserted[0]!;
    const turn2 = inserted[1]!;

    const down = await insights.submitFeedback(member, turn1.id, { rating: 'down', reason: 'inaccurate', comment: ' 缺少依据 ' });
    expect(down).toEqual({ turnId: turn1.id, feedback: { rating: 'down', reason: 'inaccurate', comment: '缺少依据' } });
    const changed = await insights.submitFeedback(member, turn1.id, { rating: 'down', reason: 'outdated' });
    expect(changed.feedback).toEqual({ rating: 'down', reason: 'outdated', comment: null });

    const managerList = await insights.listFeedback(admin, { days: 30, page: 1, size: 20 });
    expect(managerList.days).toBe(30);
    expect(managerList.stats).toMatchObject({ total: 1, up: 0, down: 1, open: 1, resolved: 0 });
    expect(managerList.stats.reasons).toEqual([{ reason: 'outdated', count: 1 }]);
    expect(managerList.total).toBe(1);
    expect(managerList.items[0]).toMatchObject({
      queryId: turn1.id, userId: member.userId, loginName: member.userId, displayName: member.userId,
      rating: 'down', reason: 'outdated', comment: null, status: 'OPEN', note: null,
      mode: 'RAG', model: 'gpt-test',
      question: '销售订单审批需要谁确认？', answer: '需销售总监与财务经理共同核准。',
    });

    const up = await insights.submitFeedback(member, turn1.id, { rating: 'up' });
    expect(up.feedback).toEqual({ rating: 'up', reason: null, comment: null });
    expect((await insights.listFeedback(admin, { rating: 'down', page: 1, size: 20 })).total).toBe(0);
    expect((await insights.listFeedback(admin, { rating: 'up', page: 1, size: 20 })).total).toBe(1);

    await insights.submitFeedback(member, turn2.id, { rating: 'down', reason: 'missing_citation', comment: '没有引用' });
    const both = await insights.listFeedback(admin, { days: 7, page: 1, size: 1 });
    expect(both.stats).toMatchObject({ total: 2, up: 1, down: 1, open: 2, resolved: 0 });
    expect(both.stats.reasons).toEqual([{ reason: 'missing_citation', count: 1 }]);
    expect(both.items).toHaveLength(1);
    expect(both.total).toBe(2);
    const allItems = await insights.listFeedback(admin, { days: 7, page: 1, size: 20 });
    const target = allItems.items.find(item => item.queryId === turn2.id);
    if (!target) throw new Error('未找到待处理反馈');

    await expect(insights.listFeedback(member, { page: 1, size: 20 })).rejects.toMatchObject({ status: 403 });
    await expect(insights.updateFeedback(member, target.id, { status: 'RESOLVED' })).rejects.toMatchObject({ status: 403 });
    await expect(insights.updateFeedback(adminB, target.id, { status: 'RESOLVED' })).rejects.toMatchObject({ status: 404 });
    await expect(insights.submitFeedback(admin, turn2.id, { rating: 'down' })).rejects.toMatchObject({ status: 404 });
    await expect(insights.submitFeedback(adminB, turn2.id, { rating: 'down' })).rejects.toMatchObject({ status: 404 });
    await expect(insights.submitFeedback(member, randomUUID(), { rating: 'up' })).rejects.toMatchObject({ status: 404 });

    const resolved = await insights.updateFeedback(admin, target.id, { status: 'RESOLVED', note: ' 已补充提示词 ' }, {
      requestId: 'req-feedback', clientIp: '127.0.0.1',
    });
    expect(resolved).toMatchObject({ id: target.id, status: 'RESOLVED', note: '已补充提示词', handledBy: admin.userId });
    expect(resolved.handledAt).toBeTruthy();
    const keywordQuestion = await insights.listFeedback(admin, { keyword: '差旅报销', page: 1, size: 20 });
    expect(keywordQuestion.total).toBe(1);
    expect(keywordQuestion.items.map(item => item.id)).toEqual([target.id]);
    expect((await insights.listFeedback(admin, { keyword: '销售总监', page: 1, size: 20 })).items[0].queryId).toBe(turn1.id);
    expect((await insights.listFeedback(admin, { keyword: '用户不存在的关键字', page: 1, size: 20 })).total).toBe(0);
    await insights.submitFeedback(member, turn1.id, { rating: 'down', reason: 'inaccurate', comment: '缺少明确条款引用' });
    const keywordComment = await insights.listFeedback(admin, { keyword: '缺少明确条款引用', page: 1, size: 20 });
    expect(keywordComment.total).toBe(1);
    expect(keywordComment.items[0].queryId).toBe(turn1.id);
    await insights.submitFeedback(member, turn1.id, { rating: 'up' });
    const resolvedList = await insights.listFeedback(admin, { status: 'RESOLVED', page: 1, size: 20 });
    expect(resolvedList.items.map(item => item.id)).toEqual([target.id]);
    expect(resolvedList.items[0].handledByName).toBe(admin.userId);
    const openList = await insights.listFeedback(admin, { status: 'OPEN', page: 1, size: 20 });
    expect(openList.items.map(item => item.id)).not.toContain(target.id);
    const reopened = await insights.updateFeedback(admin, target.id, { status: 'OPEN' });
    expect(reopened).toMatchObject({ status: 'OPEN', note: '已补充提示词', handledBy: null, handledAt: null });

    const cleared = await insights.submitFeedback(member, turn2.id, { rating: null });
    expect(cleared).toEqual({ turnId: turn2.id, feedback: null });
    expect((await insights.listFeedback(admin, { page: 1, size: 20 })).stats.total).toBe(1);

    const events = await db.select().from(schema.auditEvent);
    for (const action of ['ai.feedback.submit', 'ai.feedback.clear', 'ai.feedback.update']) {
      expect(events.some(e => e.action === action && e.tenantId === tenantA)).toBe(true);
    }
  }, 30000);

  it('共享提示词库：管理员维护、成员只读与使用计数、禁用不可用与租户隔离', async () => {
    expect(await insights.listLibrary(member)).toEqual({ items: [], canManage: false });
    await expect(insights.createLibraryItem(member, { title: 'x', content: '内容', kind: 'prompt' }))
      .rejects.toMatchObject({ status: 403 });

    const promptItem = await insights.createLibraryItem(admin, {
      title: '季度经营分析', description: '财务经营分析模板',
      content: '请基于以下指标做季度经营分析：{{指标}}', kind: 'prompt', tags: ['财务', '分析'], enabled: true,
    }, {});
    expect(promptItem).toMatchObject({
      title: '季度经营分析', kind: 'prompt', tags: ['财务', '分析'], enabled: true, usageCount: 0,
    });
    const questionItem = await insights.createLibraryItem(admin, {
      title: '本月销售额问题', content: '本月销售额是多少？', kind: 'question',
    });
    const disabledItem = await insights.createLibraryItem(admin, {
      title: '停用模板', content: '停用的内容', kind: 'prompt', enabled: false,
    });

    const memberItems = await insights.listLibrary(member);
    expect(memberItems.canManage).toBe(false);
    expect(memberItems.items.map(i => i.id).sort()).toEqual([promptItem.id, questionItem.id].sort());
    expect((await insights.listLibrary(member, { includeDisabled: true })).items).toHaveLength(2);
    expect((await insights.listLibrary(admin, { includeDisabled: true })).items).toHaveLength(3);
    expect((await insights.listLibrary(admin)).items).toHaveLength(2);
    expect((await insights.listLibrary(admin, { keyword: '经营' })).items.map(i => i.id)).toEqual([promptItem.id]);
    expect((await insights.listLibrary(member, { kind: 'question' })).items.map(i => i.id)).toEqual([questionItem.id]);
    expect((await insights.listLibrary(adminB)).items).toEqual([]);

    const enabled = await insights.updateLibraryItem(admin, disabledItem.id, { enabled: true, title: '已启用模板' });
    expect(enabled).toMatchObject({ title: '已启用模板', enabled: true });
    expect((await insights.listLibrary(member)).items).toHaveLength(3);
    const disabledAgain = await insights.updateLibraryItem(admin, disabledItem.id, { enabled: false });
    expect(disabledAgain.enabled).toBe(false);
    expect((await insights.listLibrary(member)).items).toHaveLength(2);

    const used = await insights.useLibraryItem(member, promptItem.id);
    expect(used.usageCount).toBe(1);
    expect((await insights.useLibraryItem(basic, promptItem.id)).usageCount).toBe(2);
    await expect(insights.useLibraryItem(member, disabledItem.id)).rejects.toMatchObject({ status: 404 });
    await expect(insights.useLibraryItem(adminB, promptItem.id)).rejects.toMatchObject({ status: 404 });

    await expect(insights.updateLibraryItem(member, promptItem.id, { title: '越权' })).rejects.toMatchObject({ status: 403 });
    await expect(insights.updateLibraryItem(adminB, promptItem.id, { title: '越权' })).rejects.toMatchObject({ status: 404 });
    await expect(insights.deleteLibraryItem(member, promptItem.id)).rejects.toMatchObject({ status: 403 });
    expect(await insights.deleteLibraryItem(admin, questionItem.id)).toEqual({ ok: true });
    await expect(insights.deleteLibraryItem(admin, questionItem.id)).rejects.toMatchObject({ status: 404 });

    const imported = await insights.importLibraryItems(admin, {
      items: [
        { title: '季度经营分析', content: '重复标题应跳过', kind: 'prompt' },
        { title: '月度库存分析', content: '请分析库存周转：{{指标}}', kind: 'prompt', tags: ['库存'] },
        { title: '月度库存分析', content: '同批次重复标题应跳过', kind: 'prompt' },
        { title: '本周回款问题', content: '本周回款金额是多少？', kind: 'question', enabled: false },
      ],
    }, { requestId: 'req-import', clientIp: '127.0.0.1' });
    expect(imported.imported).toBe(2);
    expect(imported.skipped).toBe(2);
    expect(imported.items.map(i => i.title)).toEqual(['月度库存分析', '本周回款问题']);
    expect(imported.items[1].enabled).toBe(false);
    await expect(insights.importLibraryItems(member, { items: [{ title: '越权', content: '内容' }] }))
      .rejects.toMatchObject({ status: 403 });
    expect((await insights.listLibrary(member)).items.some(i => i.title === '月度库存分析')).toBe(true);
    expect((await insights.listLibrary(member)).items.some(i => i.title === '本周回款问题')).toBe(false);
    expect((await insights.listLibrary(admin, { includeDisabled: true })).items.some(i => i.title === '本周回款问题')).toBe(true);
    expect((await insights.listLibrary(adminB)).items).toEqual([]);

    const events = await db.select().from(schema.auditEvent);
    for (const action of ['ai.promptLibrary.create', 'ai.promptLibrary.update', 'ai.promptLibrary.delete', 'ai.promptLibrary.import']) {
      expect(events.some(e => e.action === action && e.tenantId === tenantA)).toBe(true);
    }
    expect(events.find(e => e.action === 'ai.promptLibrary.import')?.payload)
      .toMatchObject({ imported: 2, skipped: 2 });
  }, 30000);

  it('会话分享：只读快照不泄露存储信息、查看计数、撤销与过期 410、跨租户隔离', async () => {
    const conv = await chat.createConversation(member, { title: '季度复盘' });
    const attachmentId = randomUUID();
    await db.insert(schema.aiQueryLog).values([
      {
        tenantId: tenantA, userId: member.userId, conversationId: conv.id,
        question: '销售订单审批需要谁确认？', answer: '销售总监与财务经理 [1]。', reasoning: '先检索制度',
        mode: 'RAG', metrics: [], permissions: [], durationMs: 300,
        citations: [{
          chunkId: randomUUID(), docId: randomUUID(), title: '销售订单审批制度', category: 'sales',
          chunkIndex: 0, heading: '审批', score: 0.9, excerpt: '审批要求',
        }],
        ragStats: { mode: 'auto', hits: 1, insufficient: false, compacted: false, model: 'gpt-test', grounded: true },
        attachments: [{
          id: attachmentId, fileName: '差旅制度.pdf', mimeType: 'application/pdf', kind: 'document',
          size: 2048, parsed: true, warnings: [],
        }],
        toolSources: [{
          id: 'T1', tool: 'metric_sales', title: '销售指标', endpoint: '/api/v1/sales/orders',
          args: { page: 1 }, recordCount: 2, excerpt: '合计 100.00',
        }],
        createdAt: new Date(Date.now() - 60000),
      },
      {
        tenantId: tenantA, userId: member.userId, conversationId: conv.id,
        question: '还有补充吗？', answer: '暂无补充。', mode: 'LOCAL', metrics: [], permissions: [], durationMs: 10,
      },
    ]);

    await expect(insights.createShare(admin, conv.id, { expiresInDays: 7 })).rejects.toMatchObject({ status: 404 });
    await expect(insights.createShare(member, randomUUID(), { expiresInDays: 7 })).rejects.toMatchObject({ status: 404 });
    await expect(insights.listShares(admin, conv.id)).rejects.toMatchObject({ status: 404 });

    const share = await insights.createShare(member, conv.id, { expiresInDays: 7 }, { requestId: 'req-share' });
    expect(share.token).toMatch(/^[A-Za-z0-9_-]{20,}$/);
    expect(share).toMatchObject({ conversationId: conv.id, active: true, viewCount: 0, revokedAt: null });
    expect(share.expiresAt).toBeTruthy();

    const permanent = await insights.createShare(member, conv.id, { expiresInDays: 0 });
    expect(permanent.expiresAt).toBeNull();
    expect(permanent.active).toBe(true);
    const list = await insights.listShares(member, conv.id);
    expect(list.items.map(i => i.id)).toEqual(expect.arrayContaining([share.id, permanent.id]));

    const shared = await insights.getShared(basic, share.token);
    expect(shared).toMatchObject({ token: share.token, title: '季度复盘', ownerName: member.userId, viewCount: 1 });
    expect(shared.items).toHaveLength(2);
    const first = shared.items[0]!;
    expect(first.reasoning).toBe('先检索制度');
    expect(first.toolSources).toEqual([expect.objectContaining({ id: 'T1', title: '销售指标', recordCount: 2, endpoint: '/api/v1/sales/orders' })]);
    expect(first.attachments).toEqual([{ fileName: '差旅制度.pdf', mimeType: 'application/pdf', kind: 'document', size: 2048 }]);
    expect(JSON.stringify(shared)).not.toContain(attachmentId);
    expect(JSON.stringify(shared)).not.toContain('storageKey');
    expect(JSON.stringify(shared)).not.toContain('warnings');

    const again = await insights.getShared(member, share.token);
    expect(again.viewCount).toBe(2);
    await expect(insights.getShared(adminB, share.token)).rejects.toMatchObject({ status: 404 });
    await expect(insights.getShared(basic, 'x'.repeat(81))).rejects.toMatchObject({ status: 404 });
    await expect(insights.getShared(basic, 'missing-token')).rejects.toMatchObject({ status: 404 });

    await expect(insights.revokeShare(adminB, share.id)).rejects.toMatchObject({ status: 404 });
    expect(await insights.revokeShare(member, share.id)).toEqual({ ok: true });
    expect(await insights.revokeShare(member, share.id)).toEqual({ ok: true });
    await expect(insights.getShared(basic, share.token)).rejects.toMatchObject({ status: 410 });
    const afterRevoke = await insights.listShares(member, conv.id);
    const revokedItem = afterRevoke.items.find(i => i.id === share.id);
    expect(revokedItem).toMatchObject({ active: false, viewCount: 2 });
    expect(revokedItem?.revokedAt).toBeTruthy();

    await db.update(schema.aiConversationShare).set({ expiresAt: new Date(Date.now() - 1000) })
      .where(eq(schema.aiConversationShare.id, permanent.id));
    await expect(insights.getShared(basic, permanent.token)).rejects.toMatchObject({ status: 410 });
    const expiredItem = (await insights.listShares(member, conv.id)).items.find(i => i.id === permanent.id);
    expect(expiredItem).toMatchObject({ expired: true, active: false });

    const events = await db.select().from(schema.auditEvent);
    for (const action of ['ai.share.create', 'ai.share.view', 'ai.share.revoke']) {
      expect(events.some(e => e.action === action && e.tenantId === tenantA)).toBe(true);
    }
  }, 30000);

  it('按模型用量成本与配额级别：byModel、costMicros 与配额预警，个人视角仅看本人', async () => {
    await aiConfig.updateAgent(quotaTenant, quotaAdmin.userId, { dailyTokenLimit: 1500 }, {});
    const p1 = randomUUID();
    const p2 = randomUUID();
    await recordTokenUsage(db, quotaTenant, quotaAdmin.userId, 500, 200, {
      providerId: p1, providerName: '洞察验收渠道', model: 'm-priced', inputPrice: '2', outputPrice: '8',
    });
    await recordTokenUsage(db, quotaTenant, quotaAdmin.userId, 200, 100, {
      providerId: p2, providerName: '备用渠道', model: 'm-cheap', inputPrice: '1', outputPrice: '1',
    });
    await recordTokenUsage(db, quotaTenant, quotaStaff.userId, 100, 100, { model: 'm-env' });
    expect(costMicrosFor(500, '2') + costMicrosFor(200, '8')).toBe(2600);

    const usage = await aiConfig.usage(quotaTenant, quotaAdmin.userId, quotaAdmin.permissions, '7');
    expect(usage.scope).toBe('tenant');
    expect(usage.costMicros).toBe(2900);
    expect(usage.byModel).toEqual([
      { providerId: p1, providerName: '洞察验收渠道', model: 'm-priced', inputTokens: 500, outputTokens: 200, totalTokens: 700, requests: 1, costMicros: 2600 },
      { providerId: p2, providerName: '备用渠道', model: 'm-cheap', inputTokens: 200, outputTokens: 100, totalTokens: 300, requests: 1, costMicros: 300 },
      { providerId: null, providerName: 'env', model: 'm-env', inputTokens: 100, outputTokens: 100, totalTokens: 200, requests: 1, costMicros: 0 },
    ]);
    expect(usage.quota).toEqual({ limit: 1500, used: 1200, remaining: 300, ratio: 0.8, level: 'warning' });

    await aiConfig.updateAgent(quotaTenant, quotaAdmin.userId, { dailyTokenLimit: 1250 }, {});
    expect((await aiConfig.usage(quotaTenant, quotaAdmin.userId, quotaAdmin.permissions, '7')).quota)
      .toMatchObject({ remaining: 50, level: 'critical' });
    await aiConfig.updateAgent(quotaTenant, quotaAdmin.userId, { dailyTokenLimit: 1200 }, {});
    expect((await aiConfig.usage(quotaTenant, quotaAdmin.userId, quotaAdmin.permissions, '7')).quota)
      .toMatchObject({ remaining: 0, level: 'exceeded' });
    await aiConfig.updateAgent(quotaTenant, quotaAdmin.userId, { dailyTokenLimit: 3000 }, {});
    const ok = await aiConfig.usage(quotaTenant, quotaAdmin.userId, quotaAdmin.permissions, '7');
    expect(ok.quota).toEqual({ limit: 3000, used: 1200, remaining: 1800, ratio: 0.4, level: 'ok' });

    const self = await aiConfig.usage(quotaTenant, quotaStaff.userId, quotaStaff.permissions, '7');
    expect(self.scope).toBe('self');
    expect(self.totals).toEqual({ inputTokens: 100, outputTokens: 100, totalTokens: 200, requests: 1 });
    expect(self.byModel).toEqual([
      { providerId: null, providerName: 'env', model: 'm-env', inputTokens: 100, outputTokens: 100, totalTokens: 200, requests: 1, costMicros: 0 },
    ]);
    expect(self.costMicros).toBe(0);
    expect(self.quota).toEqual({ limit: 3000, used: 200, remaining: 2800, ratio: 0.0667, level: 'ok' });
  }, 30000);

  it('团队 AI 审计：按工具/用户聚合调用与失败率、成本与时间窗口、权限与租户隔离', async () => {
    const convStaff = await chat.createConversation(auditStaff, { title: '审计会话' });
    const convAdmin = await chat.createConversation(auditAdmin, { title: '审计管理员会话' });
    await db.insert(schema.aiQueryLog).values([
      { tenantId: auditTenant, userId: auditStaff.userId, conversationId: convStaff.id, question: 'q1', answer: 'a1', mode: 'RAG', metrics: [], permissions: [], durationMs: 100 },
      { tenantId: auditTenant, userId: auditStaff.userId, conversationId: convStaff.id, question: 'q2', answer: 'a2', mode: 'FALLBACK', metrics: [], permissions: [], durationMs: 200 },
      { tenantId: auditTenant, userId: auditStaff.userId, conversationId: convStaff.id, question: 'q3', answer: 'a3', mode: 'STOPPED', metrics: [], permissions: [], durationMs: 300 },
      { tenantId: auditTenant, userId: auditAdmin.userId, conversationId: convAdmin.id, question: 'q4', answer: 'a4', mode: 'RAG', metrics: [], permissions: [], durationMs: 50 },
    ]);
    const old = new Date(Date.now() - 20 * 86400000);
    await db.insert(schema.aiToolCall).values([
      { tenantId: auditTenant, userId: auditStaff.userId, toolName: 'metric_sales', source: 'explicit', args: { page: 1 }, result: { summary: '成功' }, status: 'ok', durationMs: 10 },
      { tenantId: auditTenant, userId: auditStaff.userId, toolName: 'metric_sales', source: 'explicit', args: { page: 2 }, result: { summary: '出错了' }, status: 'error', durationMs: 30 },
      { tenantId: auditTenant, userId: auditStaff.userId, toolName: 'metric_sales', source: 'explicit', args: {}, result: { summary: '等待确认' }, status: 'confirm_required', durationMs: 5 },
      { tenantId: auditTenant, userId: auditStaff.userId, toolName: 'draft_sales_order', source: 'explicit', args: {}, result: null, status: 'denied', durationMs: 0 },
      { tenantId: auditTenant, userId: auditAdmin.userId, toolName: 'metric_sales', source: 'explicit', args: {}, result: { summary: '成功' }, status: 'ok', durationMs: 20 },
      { tenantId: auditTenant, userId: auditStaff.userId, toolName: 'legacy_fail', source: 'openapi', args: {}, result: null, status: 'error', durationMs: 1, createdAt: old },
    ]);
    const today = new Date().toISOString().slice(0, 10);
    await db.insert(schema.aiUsageDaily).values([
      { tenantId: auditTenant, userId: auditStaff.userId, usageDate: today, inputTokens: 100, outputTokens: 50, requestCount: 2 },
      { tenantId: auditTenant, userId: auditAdmin.userId, usageDate: today, inputTokens: 200, outputTokens: 100, requestCount: 1 },
    ]);
    await db.insert(schema.aiModelUsageDaily).values([
      { tenantId: auditTenant, userId: auditStaff.userId, usageDate: today, providerKey: 'p1', providerName: '审计渠道', model: 'm1', inputTokens: 100, outputTokens: 50, requestCount: 2, costMicros: 360 },
      { tenantId: auditTenant, userId: auditAdmin.userId, usageDate: today, providerKey: 'p2', providerName: '审计渠道', model: 'm2', inputTokens: 200, outputTokens: 100, requestCount: 1, costMicros: 140 },
    ]);

    await expect(insights.auditView(auditStaff, '7')).rejects.toMatchObject({ status: 403 });
    const view = await insights.auditView(auditAdmin, '7');
    expect(view.days).toBe(7);
    expect(view.totals).toEqual({
      requests: 4, failures: 2, failureRate: 0.5, avgDurationMs: 163,
      toolCalls: 5, toolFailures: 2, toolFailureRate: 0.4, confirmRequests: 1, tokens: 450, costMicros: 500,
    });
    expect(view.byTool).toEqual([
      { toolName: 'metric_sales', source: 'explicit', channels: ['web'], calls: 4, failures: 1, failureRate: 0.25, confirmRequests: 1, avgDurationMs: 16 },
      { toolName: 'draft_sales_order', source: 'explicit', channels: ['web'], calls: 1, failures: 1, failureRate: 1, confirmRequests: 0, avgDurationMs: 0 },
    ]);
    expect(view.byChannel).toEqual([
      { channel: 'web', calls: 5, failures: 2, failureRate: 0.4 },
    ]);
    expect(view.byUser).toEqual([
      {
        userId: auditStaff.userId, loginName: auditStaff.userId, displayName: auditStaff.userId,
        requests: 3, failures: 2, failureRate: 0.6667, avgDurationMs: 200,
        toolCalls: 4, toolFailures: 2, toolFailureRate: 0.5, tokens: 150, usageRequests: 2,
      },
      {
        userId: auditAdmin.userId, loginName: auditAdmin.userId, displayName: auditAdmin.userId,
        requests: 1, failures: 0, failureRate: 0, avgDurationMs: 50,
        toolCalls: 1, toolFailures: 0, toolFailureRate: 0, tokens: 300, usageRequests: 1,
      },
    ]);
    expect(view.recentFailures).toHaveLength(2);
    expect(view.recentFailures.map(f => f.toolName).sort()).toEqual(['draft_sales_order', 'metric_sales']);
    const errorRow = view.recentFailures.find(f => f.toolName === 'metric_sales')!;
    expect(errorRow).toMatchObject({
      source: 'explicit', status: 'error', durationMs: 30, userId: auditStaff.userId,
      argsPreview: '{"page":2}', resultSummary: '出错了',
    });
    expect(view.recentFailures.find(f => f.toolName === 'draft_sales_order')).toMatchObject({ status: 'denied', resultSummary: '' });

    const wide = await insights.auditView(auditAdmin, '30');
    expect(wide.days).toBe(30);
    expect(wide.totals.toolCalls).toBe(6);
    expect(wide.totals.toolFailures).toBe(3);
    expect(wide.byTool.find(t => t.toolName === 'legacy_fail')).toMatchObject({
      source: 'openapi', calls: 1, failures: 1, failureRate: 1,
    });
    expect((await insights.auditView(auditAdmin, '999')).days).toBe(90);
    expect((await insights.auditView(auditAdmin, 'abc')).days).toBe(7);

    const isolated = await insights.auditView(auditAdminOther, '7');
    expect(isolated.totals).toMatchObject({ requests: 0, toolCalls: 0, tokens: 0, costMicros: 0 });
    expect(isolated.byTool).toEqual([]);
    expect(isolated.byUser).toEqual([]);
    expect(isolated.recentFailures).toEqual([]);
  }, 30000);

  it('自动标题：模型生成并更新会话、无模型回退首问截断、空会话拒绝与归属校验', async () => {
    expect(cleanGeneratedTitle('标题：《销售审批流程》\n多余说明')).toBe('销售审批流程');
    expect(cleanGeneratedTitle('  "本月销售额分析"  \n')).toBe('本月销售额分析');

    const conv = await chat.createConversation(member, { title: '新会话' });
    await expect(chat.autoTitle(member, conv.id)).rejects.toMatchObject({ status: 400 });
    await db.insert(schema.aiQueryLog).values({
      tenantId: tenantA, userId: member.userId, conversationId: conv.id,
      question: '销售订单审批需要谁确认？', answer: '需销售总监与财务经理共同核准。',
      mode: 'RAG', metrics: [], permissions: [], durationMs: 120,
    });
    await expect(chat.autoTitle(admin, conv.id)).rejects.toMatchObject({ status: 404 });
    const generated = await chat.autoTitle(member, conv.id, { requestId: 'req-title' });
    expect(generated).toEqual({ id: conv.id, title: '销售审批自动标题', generated: true });
    expect((await chat.history(member, conv.id, 10)).conversation.title).toBe('销售审批自动标题');

    const convB = await chat.createConversation(adminB, { title: '无模型会话' });
    const longQuestion = '销售订单审批需要哪些岗位确认以及各自的审批额度标准是什么，请给出详细流程与特殊情形说明';
    expect(longQuestion.length).toBeGreaterThan(30);
    await db.insert(schema.aiQueryLog).values({
      tenantId: tenantB, userId: adminB.userId, conversationId: convB.id,
      question: longQuestion, answer: '需销售总监与财务经理共同核准。',
      mode: 'LOCAL', metrics: [], permissions: [], durationMs: 30,
    });
    const fallback = await chat.autoTitle(adminB, convB.id);
    expect(fallback.generated).toBe(false);
    expect(fallback.title).toBe(longQuestion.slice(0, 30));
  }, 30000);

  it('多模型对比：权限、模型可用性、并行结果与用量成本记录且不写入会话', async () => {
    expect(aiCompareSchema.safeParse({
      question: 'q', models: [{ providerId, model: 'compare-a' }],
    }).success).toBe(false);
    expect(aiCompareSchema.safeParse({
      question: 'q', models: [
        { providerId, model: 'compare-a' }, { providerId, model: 'compare-b' },
        { providerId, model: 'compare-a' }, { providerId, model: 'compare-b' },
      ],
    }).success).toBe(false);

    await expect(chat.compare(basic, {
      question: '销售订单审批要谁确认？', ragMode: 'off',
      models: [{ providerId, model: 'compare-a' }, { providerId, model: 'compare-b' }],
    })).rejects.toMatchObject({ status: 403 });
    await expect(chat.compare(admin, {
      question: '销售订单审批要谁确认？', ragMode: 'off',
      models: [{ providerId, model: 'compare-a' }, { providerId, model: 'missing-model' }],
    })).rejects.toMatchObject({ status: 400 });

    const before = await chat.conversations(admin, {});
    const result = await chat.compare(admin, {
      question: '销售订单审批要谁确认？', ragMode: 'off',
      models: [{ providerId, model: 'compare-a' }, { providerId, model: 'compare-b' }],
    }, { requestId: 'req-compare' });
    const after = await chat.conversations(admin, {});
    expect(after.total).toBe(before.total);
    expect(result.question).toBe('销售订单审批要谁确认？');
    expect(result.ragMode).toBe('off');
    expect(result.citations).toEqual([]);
    expect(result.insufficient).toBe(false);
    expect(result.results).toHaveLength(2);
    expect(result.results[0]).toMatchObject({
      providerId, providerName: '洞察验收渠道', model: 'compare-a', displayName: '模型 A',
      answer: '模型 A 的对比回答。', reasoning: '', usage: { inputTokens: 100, outputTokens: 20 },
      citedSources: 0, invalidCitations: 0, grounded: true, error: null,
    });
    expect(result.results[1]).toMatchObject({
      model: 'compare-b', displayName: '模型 B', answer: '模型 B 的对比回答。', error: null,
    });
    expect(result.results[0]!.durationMs).toBeGreaterThanOrEqual(0);

    const today = new Date().toISOString().slice(0, 10);
    const usageRows = await db.select().from(schema.aiModelUsageDaily);
    const rowA = usageRows.find(r => r.tenantId === tenantA && r.userId === admin.userId && r.usageDate === today && r.model === 'compare-a');
    expect(rowA).toMatchObject({ providerId, providerName: '洞察验收渠道', inputTokens: 100, outputTokens: 20, requestCount: 1, costMicros: 360 });
    const rowB = usageRows.find(r => r.tenantId === tenantA && r.userId === admin.userId && r.usageDate === today && r.model === 'compare-b');
    expect(rowB).toMatchObject({ inputTokens: 100, outputTokens: 20, requestCount: 1, costMicros: 140 });

    const partial = await chat.compare(admin, {
      question: '对比离线模型', ragMode: 'off',
      models: [{ providerId: deadProviderId, model: 'dead-model' }, { providerId, model: 'compare-a' }],
    });
    expect(partial.results[0]!.error).toBeTruthy();
    expect(partial.results[0]!.answer).toBe('');
    expect(partial.results[1]!.error).toBeNull();
    expect(partial.results[1]!.answer).toBe('模型 A 的对比回答。');

    const compareAudits = (await db.select().from(schema.auditEvent))
      .filter(e => e.action === 'ai.chat.compare' && e.tenantId === tenantA);
    expect(compareAudits).toHaveLength(2);
    expect(compareAudits.some(e => (e.payload as { failures?: number }).failures === 1)).toBe(true);
  }, 30000);

  it('工具结果来源 [T1]：SSE 推送 toolSource、随轮次持久化、导出与历史反馈回读', async () => {
    plan = { toolRounds: 1, answer: '根据工具结果，本月销售额合计 100.00 [T1]。' };
    toolExecutions = 0;
    chatRequests = [];
    await chat.updatePreferences(admin, { maxSteps: 2 });

    const events: ChatEvent[] = [];
    const turn = await chat.ask(admin, { question: '查询本月销售额', ragMode: 'off' }, {}, event => { events.push(event); }, randomUUID());
    expect('status' in turn).toBe(false);
    if ('status' in turn) return;
    expect(toolExecutions).toBe(1);
    expect(turn.answer).toContain('100.00');
    expect(turn.toolSources).toEqual([{
      id: 'T1', tool: 'metric_sales', title: '销售指标', endpoint: '/api/v1/sales/orders',
      args: { page: 1 }, recordCount: 2, excerpt: expect.stringContaining('合计 100.00'),
    }]);

    const toolResultEvent = events.find(e => e.event === 'tool_result' && e.data.tool === 'metric_sales');
    expect(toolResultEvent?.data.toolSource).toEqual(expect.objectContaining({
      id: 'T1', tool: 'metric_sales', title: '销售指标', endpoint: '/api/v1/sales/orders', recordCount: 2,
    }));
    expect(events.find(e => e.event === 'tool_call')?.data).toMatchObject({ tool: 'metric_sales', source: 'explicit', args: { page: 1 } });
    const toolMessage = chatRequests[chatRequests.length - 1]!.messages.find(m => m.role === 'tool');
    expect(String(toolMessage?.content)).toContain('[来源 T1：销售指标 · /api/v1/sales/orders]');
    expect(events.find(e => e.event === 'end')?.data.title).toBe('销售审批自动标题');

    const history = await chat.history(admin, turn.conversationId, 20);
    expect(history.conversation.title).toBe('销售审批自动标题');
    expect(history.items[0]!.toolSources).toEqual(turn.toolSources);
    expect(history.items[0]!.feedback).toBeNull();

    const exported = await chat.exportMarkdown(admin, turn.conversationId);
    expect(exported.markdown).toContain('**数据来源：**');
    expect(exported.markdown).toContain('- [T1] 销售指标（接口 /api/v1/sales/orders · 2 条记录）');

    await insights.submitFeedback(admin, turn.id, { rating: 'up' });
    const afterFeedback = await chat.history(admin, turn.conversationId, 20);
    expect(afterFeedback.items[0]!.feedback).toEqual({ rating: 'up', reason: null, comment: null });

    const usageRows = await db.select().from(schema.aiModelUsageDaily);
    const adminUsage = usageRows.find(r => r.tenantId === tenantA && r.userId === admin.userId && r.model === 'gpt-test');
    expect(adminUsage?.requestCount).toBeGreaterThanOrEqual(2);
  }, 35000);

  it('推理步数：0 表示不限制直至模型给出最终回答，设置上限时最后一轮剥离工具强制收敛', async () => {
    plan = { toolRounds: 4, answer: '多轮工具已全部执行完毕 [T1]。' };
    await chat.updatePreferences(admin, { maxSteps: 2 });
    toolExecutions = 0;
    chatRequests = [];
    const limited = await chat.ask(admin, { question: '多轮工具查询一', ragMode: 'off' }, {}, () => {}, randomUUID());
    expect('status' in limited).toBe(false);
    if ('status' in limited) return;
    expect(toolExecutions).toBe(2);
    expect(limited.toolSources).toHaveLength(2);
    expect(limited.toolSources.map(s => s.id)).toEqual(['T1', 'T2']);
    expect(chatRequests).toHaveLength(3);
    expect(chatRequests[2]!.tools ?? []).toHaveLength(0);

    await chat.updatePreferences(admin, { maxSteps: 0 });
    toolExecutions = 0;
    chatRequests = [];
    const unlimited = await chat.ask(admin, { question: '多轮工具查询二', ragMode: 'off' }, {}, () => {}, randomUUID());
    expect('status' in unlimited).toBe(false);
    if ('status' in unlimited) return;
    expect(toolExecutions).toBe(4);
    expect(unlimited.toolSources).toHaveLength(4);
    expect(unlimited.toolSources.map(s => s.id)).toEqual(['T1', 'T2', 'T3', 'T4']);
    expect(chatRequests).toHaveLength(5);
    expect(chatRequests.every(req => (req.tools ?? []).length > 0)).toBe(true);

    await aiConfig.updateAgent(tenantA, admin.userId, { maxSteps: 0 }, {});
    expect((await aiConfig.view(tenantA)).agent.maxSteps).toBe(0);
    await chat.updatePreferences(admin, { maxSteps: null });
  }, 35000);
});

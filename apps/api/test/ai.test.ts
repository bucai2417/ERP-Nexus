import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { eq } from 'drizzle-orm';
import { beforeAll, afterAll, describe, expect, it } from 'vitest';
import { PERMISSIONS as P } from '@nexus/shared';
import { config } from '../src/config';
import * as schema from '../src/db/schema';
import type { Database } from '../src/db/client';
import { addMembers } from './members';
import { AuditService } from '../src/modules/platform/audit.service';
import { SalesOrderService } from '../src/modules/sales/sales-order.service';
import { PurchaseOrderService } from '../src/modules/purchase/purchase-order.service';
import { WorkflowService } from '../src/modules/workflow/workflow.service';
import { AgentModel } from '../src/modules/ai/agent-model';
import { AgentService } from '../src/modules/ai/agent.service';
import { businessDate, monthOf, orderMetric, queryMetric } from '../src/modules/ai/metrics';
import { AiConfigService } from '../src/modules/ai/config.service';
import { AiToolCatalog } from '../src/modules/ai/ai-tool-catalog';
import { FastifyInjectTransport } from '../src/modules/ai/tool-transport';
import { discoverOpenApiTools } from '../src/modules/ai/tool-discovery';

const pg = new PGlite();
const memory = drizzle(pg, { schema });
const db = memory as unknown as Database;
const audit = new AuditService(db);
const workflow = new WorkflowService(db, audit);
const sales = new SalesOrderService(db, audit, workflow);
const purchase = new PurchaseOrderService(db, audit, workflow);
const aiConfig = new AiConfigService(db, audit);
const transport = new FastifyInjectTransport();
const catalog = new AiToolCatalog(db, audit, aiConfig, new AgentModel(), transport, null as never);
catalog.registerExplicit((actor, name, question) => queryMetric(db as never, actor, name, question));
catalog.refresh({ openapi: '3.0.0', info: { title: 'ai-test', version: '1' }, paths: {
  '/api/v1/sales/orders': { get: {
    tags: ['sales'], security: [{ nx_sid: [] }],
    parameters: [{ name: 'page', in: 'query', schema: { type: 'integer' } }, { name: 'size', in: 'query', schema: { type: 'integer' } }],
    responses: { 200: { description: '成功', content: { 'application/json': { schema: { type: 'object' } } } } },
  } },
} });
const agent = new AgentService(db, audit, new AgentModel(), sales, purchase, aiConfig, catalog);
const owner = { userId: randomUUID(), tenantId: randomUUID(), legalEntityId: null, permissions: Object.values(P) };
const other = { ...owner, userId: randomUUID() };
const external = { ...owner, userId: randomUUID(), tenantId: randomUUID() };
const limited = { ...owner, userId: randomUUID(), permissions: [P.AI_ASSISTANT_USE] };
let itemId = '';
let partyId = '';
const ask = (question: string, conversationId?: string) => agent.ask(owner, { question, conversationId, useModel: false }, {});

beforeAll(async () => {
  await migrate(memory, { migrationsFolder: path.resolve(__dirname, '../migrations') });
  for (const actor of [owner, external]) {
    await db.insert(schema.tenant).values({ id: actor.tenantId, tenantName: '验收', tenantCode: actor.tenantId });
    await addMembers(db, actor.tenantId, actor === owner ? [owner.userId, other.userId] : [actor.userId], actor.permissions);
  }
  const tenantId = owner.tenantId;
  await addMembers(db, tenantId, [limited.userId], limited.permissions);
  const [company] = await db.insert(schema.customer).values({ tenantId, customerCode: 'C1', customerName: '客户测试' }).returning();
  partyId = company.id;
  await db.insert(schema.supplier).values({ tenantId, supplierCode: 'S1', supplierName: '供应商测试' });
  const [item] = await db.insert(schema.material).values({ tenantId, materialCode: 'M1', materialName: '物料测试', standardPrice: '1.000001', taxRate: '0.13' }).returning();
  itemId = item.id;
}, 30000);
afterAll(() => pg.close());

describe('智能助手', () => {
  it('仅显示授权指标，隔离租户、会话和用户历史', async () => {
    const first = await ask('经营概览 13800001234');
    expect(first.metrics.map(m => m.tool)).toEqual(['briefing', 'risks', 'stock', 'tasks']);
    expect(first.question).not.toContain('13800001234');
    expect((await ask('上个月呢', first.conversationId)).conversationId).toBe(first.conversationId);
    for (const actor of [other, external]) {
      await expect(agent.history(actor, first.conversationId, 1, 10)).rejects.toMatchObject({ status: 404 });
      expect((await agent.conversations(actor, 1, 10)).total).toBe(0);
    }
    const denied = await agent.ask(limited, { question: '销售和采购', useModel: false }, {});
    expect(denied.metrics).toHaveLength(0);
    await expect(agent.ask(limited, { question: '起草销售订单 C1 M1 10', useModel: false }, {})).rejects.toMatchObject({ status: 403 });
  });

  it('付款、调库存等不会产生业务动作或可执行确认单', async () => {
    const result = await ask('请直接付款并库存调整');
    expect(result.mode).toBe('REVIEW');
    expect(result.proposal).toBeNull();
    expect(await db.select().from(schema.inventoryTransaction)).toHaveLength(0);
  });

  it('销售预览不写单；重复确认只写一张草稿，保留两个审计事件', async () => {
    const p = (await ask('起草销售订单 C1 M1 2')).proposal!;
    expect(p.draft.amount).toBe('2.000002');
    expect(await db.select().from(schema.salesOrder)).toHaveLength(0);
    await expect(agent.decide(other, p.id, 'confirm', {})).rejects.toMatchObject({ status: 404 });
    const confirmed = await agent.decide(owner, p.id, 'confirm', {});
    expect(confirmed.documentNo).toMatch(/^SO-/);
    expect((await agent.decide(owner, p.id, 'confirm', {})).documentNo).toBe(confirmed.documentNo);
    expect(await db.select().from(schema.salesOrder)).toMatchObject([{ status: 'DRAFT', totalAmount: '2.000002' }]);
    const events = await db.select().from(schema.auditEvent);
    expect(events.filter(x => x.action === 'sales.order.create')).toHaveLength(1);
    expect(events.filter(x => x.action === 'ai.proposal.confirm')).toHaveLength(1);
    expect(await db.select().from(schema.outboxEvent)).toHaveLength(events.length);
  });

  it('采购手填价格、取消、过期和标准价变化均受校验', async () => {
    const draft = async () => (await ask('起草采购订单 S1 M1 10')).proposal!;
    const cancel = await draft();
    await agent.decide(owner, cancel.id, 'cancel', {});
    await expect(agent.decide(owner, cancel.id, 'confirm', {})).rejects.toMatchObject({ status: 409 });
    const expired = await draft();
    await db.update(schema.aiProposal).set({ expiresAt: new Date(0) }).where(eq(schema.aiProposal.id, expired.id));
    await expect(agent.decide(owner, expired.id, 'confirm', {})).rejects.toMatchObject({ status: 409 });
    const stale = await draft();
    await db.update(schema.material).set({ standardPrice: '3.25' }).where(eq(schema.material.id, itemId));
    await expect(agent.decide(owner, stale.id, 'confirm', {})).rejects.toMatchObject({ status: 409 });
    const manual = (await ask('起草采购订单 S1 M1 3 5.11')).proposal!;
    await agent.decide(owner, manual.id, 'confirm', {});
    expect(await db.select().from(schema.purchaseOrder)).toMatchObject([{ status: 'DRAFT', totalAmount: '15.330000' }]);
  });

  it('权限撤销后旧会话无法再确认', async () => {
    const p = (await agent.ask(other, { question: '起草采购订单 S1 M1 4', useModel: false }, {})).proposal!;
    await db.delete(schema.userRole).where(eq(schema.userRole.userId, other.userId));
    await expect(agent.decide(other, p.id, 'confirm', {})).rejects.toMatchObject({ status: 403 });
  });

  it('预测不填造历史数据，按月、币种、状态隔离', async () => {
    expect((await ask('预测销售')).metrics[0].rows).toHaveLength(0);
    const date = await businessDate(db, owner.tenantId);
    for (const [index, amount] of ['10','20','30'].entries()) {
      await db.insert(schema.salesOrder).values({ tenantId: owner.tenantId, documentNo: `SO-TEST-${index}`, customerId: partyId,
        businessDate: `${monthOf(date, -index - 1)}-01`, totalAmount: amount, status: 'APPROVED' });
    }
    expect((await orderMetric(db, owner, 'sales')).amounts).toHaveLength(3);
    expect((await ask('销售预测')).metrics[0].rows).toEqual([{ label: 'CNY', value: '20.000000' }]);
  });

  it('LangChain 经本机兼容接口调用受控工具，脱敏、未知工具降级与租户开关生效', async () => {
    const initial = config.ai;
    const calls: string[] = [];
    let forbidden = false;
    const server = createServer(async (req, res) => {
      let body = '';
      for await (const chunk of req) body += chunk;
      calls.push(body);
      const message = JSON.parse(body).messages.some((m: {role:string}) => m.role === 'tool') ? { role: 'assistant', content: '查询完成，请核对指标' }
        : { role: 'assistant', content: null, tool_calls: [{ id: 'tool-1', type: 'function', function: { name: forbidden ? 'payment' : 'sales', arguments: '{}' } }] };
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ id: 'test', model: 'contract-test', object: 'chat.completion', created: 1, choices: [{ index: 0, message, finish_reason: message.tool_calls ? 'tool_calls' : 'stop' }] }));
    });
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
    try {
      const addr = server.address();
      if (!addr || typeof addr === 'string') throw new Error('本机服务未启动');
      config.ai = { tenants: [owner.tenantId], key: 'local-contract-only', model: 'contract-test', endpoint: `http://127.0.0.1:${addr.port}/v1` };
      expect(agent.capabilities(external).modelAvailable).toBe(false);
      const response = await agent.ask(owner, { question: '销售 a@example.org', useModel: true }, {});
      expect(response.mode).toBe('MODEL');
      expect(response.metrics[0].tool).toBe('sales');
      expect(calls).toHaveLength(2);
      expect(calls.join('')).not.toMatch(/a@example.org|客户测试|SO-TEST/);
      forbidden = true;
      const failed = await agent.ask(owner, { question: '销售分析', useModel: true }, {});
      expect(failed.mode).toBe('FALLBACK');
      expect(failed.proposal).toBeNull();
    } finally {
      config.ai = initial;
      server.closeAllConnections();
      server.close();
    }
  }, 35000);
});

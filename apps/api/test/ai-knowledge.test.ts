import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { PERMISSIONS as P } from '@nexus/shared';
import * as schema from '../src/db/schema';
import type { Database } from '../src/db/client';
import { addMembers } from './members';
import { AuditService } from '../src/modules/platform/audit.service';
import { AiKnowledgeService, rankChunks, splitChunks, tokenize } from '../src/modules/ai/knowledge.service';
import { buildExplicitTools } from '../src/modules/ai/explicit-tools';
import { tenantContext, ToolRegistry } from '../src/modules/ai/tool-spec';

const pg = new PGlite();
const memory = drizzle(pg, { schema });
const db = memory as unknown as Database;
const audit = new AuditService(db);
const knowledge = new AiKnowledgeService(db, audit);
const owner = { tenantId: randomUUID(), userId: randomUUID(), permissions: Object.values(P) };
const other = { tenantId: randomUUID(), userId: randomUUID(), permissions: Object.values(P) };
const noConfig = { tenantId: owner.tenantId, userId: owner.userId, permissions: [P.AI_ASSISTANT_USE] };

beforeAll(async () => {
  await migrate(memory, { migrationsFolder: path.resolve(__dirname, '../migrations') });
  await db.insert(schema.tenant).values([
    { id: owner.tenantId, tenantName: '知识库租户A', tenantCode: owner.tenantId },
    { id: other.tenantId, tenantName: '知识库租户B', tenantCode: other.tenantId },
  ]);
  await addMembers(db, owner.tenantId, [owner.userId], owner.permissions);
  await addMembers(db, other.tenantId, [other.userId], other.permissions);
}, 30000);
afterAll(() => pg.close());

describe('本地知识库 RAG 检索', () => {
  it('分块、中文二元分词与词频排序', () => {
    expect(splitChunks('段落一\n\n段落二')).toEqual(['段落一', '段落二']);
    expect(tokenize('销售订单审批流程')).toContain('销售');
    const ranked = rankChunks('销售订单审批', [
      { title: '采购流程', category: 'general', content: '采购入库与供应商对账' },
      { title: '销售订单审批', category: 'sales', content: '销售订单审批需经部门主管确认后生效。' },
    ]);
    expect(ranked[0].title).toBe('销售订单审批');
    expect(ranked[0].score).toBeGreaterThan(0);
  });

  it('文档 CRUD、分块落库、检索排序与脱敏', async () => {
    const created = await knowledge.create(owner, {
      title: '销售订单审批制度', category: 'sales',
      content: '销售订单审批需由部门主管核准确认。\n\n信用额度超过阈值的订单需财务复核，不得自动放行。密码: sk-secret',
      enabled: true,
    });
    expect(created.chunks).toBe(2);
    const list = await knowledge.list(owner, 1, 20);
    expect(list.total).toBe(1);
    expect(list.items[0].chunks).toBe(2);

    const hits = await knowledge.search(owner, '销售订单审批 财务复核', 5);
    expect(hits.length).toBeGreaterThan(0);
    expect(hits[0].title).toBe('销售订单审批制度');
    expect(JSON.stringify(hits)).not.toContain('sk-secret');

    const updated = await knowledge.update(owner, created.id, { enabled: false });
    expect(updated.chunks).toBeNull();
    expect(await knowledge.search(owner, '销售订单审批', 5)).toEqual([]);
    await knowledge.update(owner, created.id, { enabled: true });
    expect(await knowledge.remove(owner, created.id)).toEqual({ ok: true });
    expect(await knowledge.search(owner, '销售订单审批', 5)).toEqual([]);
  });

  it('租户隔离、权限校验与 rag_knowledge_search 工具', async () => {
    const doc = await knowledge.create(owner, {
      title: '费用报销规范', category: 'finance',
      content: '差旅报销需附发票与审批单，单笔超过五千元须总经理签核。',
      enabled: true,
    });
    expect(await knowledge.search(other, '差旅报销', 5)).toEqual([]);
    await expect(knowledge.list(noConfig, 1, 20)).rejects.toMatchObject({ status: 403 });
    await expect(knowledge.update(other, doc.id, { title: '越权修改' })).rejects.toMatchObject({ status: 404 });
    await expect(knowledge.remove(other, doc.id)).rejects.toMatchObject({ status: 404 });

    const spec = buildExplicitTools(db, { knowledge: true }).find(s => s.name === 'rag_knowledge_search');
    expect(spec).toBeTruthy();
    const ctx = tenantContext(db, audit, owner, {});
    const result = await new ToolRegistry().call(spec!, { question: '差旅报销 发票' }, ctx);
    expect(result.confirmRequired).toBeUndefined();
    expect(result.content).toContain('<untrusted_data>');
    expect(result.content).toContain('费用报销规范');
    expect(await spec!.argsSchema.safeParseAsync({ question: 'x', extra: 1 })).toMatchObject({ success: false });
    expect(spec!.argsSchema).toBeInstanceOf(z.ZodObject);
  });
});

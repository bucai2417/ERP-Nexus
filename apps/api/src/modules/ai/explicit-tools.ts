import { ForbiddenException } from '@nestjs/common';
import { z } from 'zod';
import { PERMISSIONS as P, salesOrderCreateSchema, purchaseOrderCreateSchema } from '@nexus/shared';
import { t } from '../../common/i18n';
import { parseOrThrow } from '../../common/zod';
import { resolvePermissions } from '../identity/access';
import { SalesOrderService } from '../sales/sales-order.service';
import { PurchaseOrderService } from '../purchase/purchase-order.service';
import { queryMetric, toolRights, type Principal } from './metrics';
import { searchKnowledge } from './knowledge.service';
import type { RagKnowledgeService } from './rag/service';
import type { Database } from '../../db/client';
import type { ToolSpec } from './tool-spec';

const emptyArgs = z.object({}).strict();
const knowledgeArgs = z.object({ question: z.string().trim().min(1).max(500) }).strict();

export function buildExplicitTools(
  db: Database,
  deps: {
    sales?: SalesOrderService; purchase?: PurchaseOrderService; knowledge?: boolean;
    rag?: RagKnowledgeService;
  } = {},
): ToolSpec[] {
  const readMetric = (name: keyof typeof toolRights) => ({
    name: `metric_${name}`,
    title: `业务指标：${name}`,
    description: `查询当前租户与权限范围内的 ${name} 业务指标`,
    argsSchema: emptyArgs,
    requiredPermissions: toolRights[name],
    risk: 'safe' as const,
    tags: ['metrics'],
    source: 'explicit' as const,
    needsConfirm: false,
    timeoutMs: 8000,
    handler: async (ctx: Principal) => queryMetric(db, ctx, name, ''),
  });

  const tools: ToolSpec[] = [
    readMetric('tasks'), readMetric('sales'), readMetric('purchase'), readMetric('stock'),
    readMetric('catalog'), readMetric('forecast'), readMetric('briefing'), readMetric('risks'),
  ];

  if (deps.knowledge) {
    tools.push({
      name: 'rag_knowledge_search',
      title: '检索租户知识库',
      description: '按关键词或语义从本租户已启用的知识库文档中检索相关片段，用于回答制度、流程与操作说明类问题',
      argsSchema: knowledgeArgs,
      requiredPermissions: deps.rag ? [P.AI_ASSISTANT_USE] : [],
      risk: 'safe',
      tags: ['knowledge'],
      source: 'explicit',
      needsConfirm: false,
      timeoutMs: 15000,
      handler: async (ctx, args) => {
        const input = parseOrThrow(knowledgeArgs, args);
        if (deps.rag) {
          const live = await ctx.runInTenant(tx => resolvePermissions(tx, ctx.tenantId, ctx.userId));
          if (!live) throw new ForbiddenException(t('ai.answer.membershipChanged'));
          const result = await deps.rag.search({
            tenantId: ctx.tenantId, userId: ctx.userId, permissions: live.permissions,
            roles: live.roles, orgUnitId: live.orgUnitId ?? null,
          }, input.question, { limit: 5 });
          const payload = {
            insufficient: result.insufficient, coverage: result.coverage, candidates: result.candidates,
            hits: result.hits.map(h => ({
              docId: h.docId, title: h.title, category: h.category, kind: h.kind ?? null,
              chunkIndex: h.chunkIndex, heading: h.heading, score: h.score,
              sourceUrl: h.sourceUrl ?? null, sourceName: h.sourceName ?? null,
              docVersion: h.docVersion, content: h.excerpt,
            })),
          };
          return `<untrusted_data>${JSON.stringify(payload)}</untrusted_data>`;
        }
        const hits = await searchKnowledge(db, ctx.tenantId, input.question, 5);
        if (!hits.length) return '<untrusted_data>{"hits":[]}</untrusted_data>';
        return `<untrusted_data>${JSON.stringify(hits.map(h => ({
          title: h.title, category: h.category, chunkIndex: h.chunkIndex, score: h.score, content: h.content,
        })))}</untrusted_data>`;
      },
    });
  }

  if (deps.sales) {
    tools.push({
      name: 'write_sales_order_draft',
      title: '创建销售订单草稿',
      description: '按给定客户、物料、数量与价格创建销售订单草稿（需人工确认，不提交审批）',
      argsSchema: salesOrderCreateSchema,
      requiredPermissions: [P.SALES_ORDER_CREATE, P.MASTERDATA_MATERIAL_VIEW, P.MASTERDATA_CUSTOMER_VIEW],
      risk: 'write',
      tags: ['sales'],
      source: 'explicit',
      needsConfirm: true,
      timeoutMs: 12000,
      handler: async (ctx, args) => deps.sales!.createDraft(
        db, ctx.tenantId, ctx.userId,
        parseOrThrow(salesOrderCreateSchema, args),
        ctx.legalEntityId, { requestId: ctx.requestId, clientIp: ctx.clientIp },
      ),
    });
  }
  if (deps.purchase) {
    tools.push({
      name: 'write_purchase_order_draft',
      title: '创建采购订单草稿',
      description: '按给定供应商、物料、数量与价格创建采购订单草稿（需人工确认，不提交审批）',
      argsSchema: purchaseOrderCreateSchema,
      requiredPermissions: [P.PURCHASE_ORDER_CREATE, P.MASTERDATA_MATERIAL_VIEW, P.MASTERDATA_SUPPLIER_VIEW],
      risk: 'write',
      tags: ['purchase'],
      source: 'explicit',
      needsConfirm: true,
      timeoutMs: 12000,
      handler: async (ctx, args) => deps.purchase!.createDraft(
        db, ctx.tenantId, ctx.userId,
        parseOrThrow(purchaseOrderCreateSchema, args),
        ctx.legalEntityId, { requestId: ctx.requestId, clientIp: ctx.clientIp },
      ),
    });
  }
  return tools;
}

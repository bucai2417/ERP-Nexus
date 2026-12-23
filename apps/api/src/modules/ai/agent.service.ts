import { BadRequestException, ConflictException, ForbiddenException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import { PERMISSIONS as P, type AgentCapabilities, type AgentDraft, type AgentMetric, type AgentQuestion, type AgentTool, type AgentTurn, type AgentProposal, salesOrderCreateSchema, purchaseOrderCreateSchema } from '@nexus/shared';
import type { Database } from '../../db/client';
import { aiConversation, aiProposal, aiQueryLog } from '../../db/schema';
import { withTenant } from '../../db/tenant-tx';
import { isSessionLegalEntityAllowed, resolveAccessibleLegalEntities, resolvePermissions } from '../identity/access';
import { AuditService } from '../platform/audit.service';
import { DATABASE } from '../platform/database.token';
import { SalesOrderService } from '../sales/sales-order.service';
import { PurchaseOrderService } from '../purchase/purchase-order.service';
import { parseOrThrow } from '../../common/zod';
import { AgentModel, localPlan, scrub, type ReadTool } from './agent-model';
import { draftRights, has, queryMetric, reader, toolRights, type Principal } from './metrics';
import { parseDraft, preview, validateSnapshot } from './draft';
import { t } from '../../common/i18n';

interface Meta { requestId?: string; clientIp?: string }
const missing = () => new NotFoundException(t('ai.answer.notFound'));
const owns = (table: typeof aiConversation | typeof aiProposal | typeof aiQueryLog, actor: Principal) =>
  and(eq(table.tenantId, actor.tenantId), eq(table.userId, actor.userId));
function assertAccess(actor: Principal, codes: string[]) {
  if (!has(actor, [P.AI_ASSISTANT_USE, ...codes])) throw new ForbiddenException(t('ai.answer.noToolPermission'));
}
function publicProposal(p: typeof aiProposal.$inferSelect): AgentProposal {
  const status = p.status === 'PENDING' && p.expiresAt.getTime() <= Date.now() ? 'EXPIRED' : p.status;
  return { id: p.id, status: status as AgentProposal['status'], draft: p.draft, expiresAt: p.expiresAt.toISOString(), documentNo: p.documentNo };
}
function publicTurn(q: typeof aiQueryLog.$inferSelect, p?: typeof aiProposal.$inferSelect): AgentTurn {
  return { id: q.id, conversationId: q.conversationId, question: q.question, answer: q.answer, createdAt: q.createdAt.toISOString(), mode: q.mode, metrics: q.metrics, proposal: p ? publicProposal(p) : null };
}

@Injectable()
export class AgentService {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    private readonly audit: AuditService,
    private readonly model: AgentModel,
    private readonly sales: SalesOrderService,
    private readonly purchase: PurchaseOrderService,
  ) {}

  capabilities(actor: Principal): AgentCapabilities {
    const tools: AgentTool[] = this.readers(actor);
    if (has(actor, draftRights('sales')) || has(actor, draftRights('purchase'))) tools.push('draft');
    return { modelAvailable: this.model.available(actor.tenantId), tools, canConfirm: has(actor, [P.AI_PROPOSAL_CONFIRM]) };
  }

  private readers(actor: Principal) {
    return (Object.keys(toolRights) as ReadTool[]).filter(name => has(actor, toolRights[name]));
  }

  private scoped<T>(actor: Principal, fn: (tx: Database) => Promise<T>) {
    return withTenant(this.db, actor.tenantId, async tx => {
      await tx.execute(sql`select set_config('app.user_id', ${actor.userId}, true)`);
      const live = await resolvePermissions(tx, actor.tenantId, actor.userId);
      const books = await resolveAccessibleLegalEntities(tx, actor.tenantId, actor.userId);
      if (!live || !isSessionLegalEntityAllowed(books, actor.legalEntityId)) throw new ForbiddenException(t('ai.answer.membershipChanged'));
      assertAccess(actor, []);
      if (!actor.permissions.every(code => live.permissions.includes(code))) {
        throw new ForbiddenException(t('ai.answer.authChanged'));
      }
      return fn(tx);
    });
  }

  conversations(actor: Principal, page: number, size: number) {
    return this.scoped(actor, async tx => {
      const where = owns(aiConversation, actor);
      const [count] = await tx.select({ n: sql<number>`count(*)::int` }).from(aiConversation).where(where);
      const items = await tx.select({ id: aiConversation.id, title: aiConversation.title, updatedAt: aiConversation.updatedAt })
        .from(aiConversation).where(where).orderBy(desc(aiConversation.updatedAt), desc(aiConversation.id)).limit(size).offset((page - 1) * size);
      return { items, total: count.n, page, size };
    });
  }

  history(actor: Principal, id: string, page: number, size: number) {
    return this.scoped(actor, async tx => {
      const [conversation] = await tx.select({ id: aiConversation.id }).from(aiConversation).where(and(owns(aiConversation, actor), eq(aiConversation.id, id)));
      if (!conversation) throw missing();
      const where = and(owns(aiQueryLog, actor), eq(aiQueryLog.conversationId, id));
      const [count] = await tx.select({ n: sql<number>`count(*)::int` }).from(aiQueryLog).where(where);
      const turns = await tx.select().from(aiQueryLog).where(where).orderBy(desc(aiQueryLog.createdAt),desc(aiQueryLog.id)).limit(size).offset((page - 1) * size);
      const proposals = turns.length ? await tx.select().from(aiProposal).where(and(owns(aiProposal, actor), inArray(aiProposal.queryId, turns.map(t => t.id)))) : [];
      const items = turns.reverse().map(turn => has(actor, turn.permissions)
        ? publicTurn(turn, proposals.find(p => p.queryId === turn.id))
        : { ...publicTurn(turn), question: t('ai.answer.historyQuestion'), answer: t('ai.answer.historyHidden'), metrics: [] });
      return { items, total: count.n, page, size };
    });
  }

  async ask(actor: Principal, request: AgentQuestion, meta: Meta) {
    const started = Date.now();
    const { tenantId, userId } = actor;
    const question = scrub(request.question);
    const prior = request.conversationId ? (await this.history(actor, request.conversationId, 1, 1)).items[0]?.metrics.map(m => m.tool).filter((t): t is ReadTool => t !== 'draft') ?? [] : [];
    const metrics: AgentMetric[] = [];
    const rights = new Set<string>();
    const draftRequest = parseDraft(request.question);
    let draft: AgentDraft | undefined;
    let answer = '';
    let mode = 'LOCAL';
    const read = async (name: ReadTool) => {
      const cached = metrics.find(m => m.tool === name);
      if (cached) return cached;
      const value = await this.scoped(actor, async tx => {
        assertAccess(actor, toolRights[name]);
        const metric = await queryMetric(tx, actor, name, question);
        await this.audit.record(tx, { tenantId, userId, ...meta, action: 'ai.tool.read', resourceType: 'ai_metric', resourceId: name,
          payload: { identity: reader, resultRows: metric.rows.length, source: metric.source } });
        return metric;
      });
      metrics.push(value);
      toolRights[name].forEach(code => rights.add(code));
      return value;
    };
    if (/付款|转账|打款|发薪|调薪|过账|批量改价|库存调整|直接出库|直接入库|授权|提权|自动审批|payment|transfer|payroll|posting|reprice|stock adjustment|grant|authorize|auto.?approve|执行\s*SQL/i.test(question)) {
      mode = 'REVIEW';
      answer = t('ai.answer.refuse');
    } else if (draftRequest) {
      draftRights(draftRequest.type).forEach(code => rights.add(code));
      draft = await this.scoped(actor, tx => {
        assertAccess(actor, [...rights]);
        return preview(tx, actor, draftRequest);
      });
      answer = t('ai.answer.proposalPreview');
    } else if (/起草|新建|创建|生成.*订单|draft|create.*order/i.test(question)) {
      answer = t('ai.answer.draftFormat');
    } else {
      if (request.useModel) {
        if (!this.model.available(tenantId)) throw new BadRequestException(t('ai.answer.modelDisabled'));
        try {
          answer = await this.model.run(tenantId, question, prior, this.readers(actor), read);
          mode = 'MODEL';
        } catch (error) {
          if (error instanceof ForbiddenException) throw error;
          mode = 'FALLBACK';
        }
      }
      if (!answer) {
        const plan = localPlan(question, prior);
        const allowed = plan.filter(name => has(actor, toolRights[name]));
        for (const tool of allowed) await read(tool);
        answer = !metrics.length ? t('ai.answer.noMetricPermission') : metrics.length === 1 ? metrics[0].label : t('ai.answer.aggregated');
        if (allowed.length !== plan.length && metrics.length) answer += t('ai.answer.omitted');
        if (mode === 'FALLBACK') answer = t('ai.answer.fallback') + answer;
      }
    }
    return this.scoped(actor, async tx => {
      assertAccess(actor, [...rights]);
      const title = draft ? t('ai.answer.draftTitle', { kind: t(draft.type === 'sales' ? 'ai.metric.order.kind.sales' : 'ai.metric.order.kind.purchase') }) : metrics.map(m => m.label).join(' · ').slice(0, 96) || t('ai.answer.consultTitle');
      let conversationId = request.conversationId;
      if (!conversationId) {
        const [conversation] = await tx.insert(aiConversation).values({ tenantId, userId, title }).returning();
        conversationId = conversation.id;
      } else {
        const [updated] = await tx.update(aiConversation).set({ updatedAt: new Date() }).where(and(owns(aiConversation, actor), eq(aiConversation.id, conversationId))).returning();
        if (!updated) throw missing();
      }
      const [turn] = await tx.insert(aiQueryLog).values({ tenantId, userId, conversationId, question, answer, mode, metrics,
        permissions: [...rights], durationMs: Date.now() - started }).returning();
      const [proposal] = draft ? await tx.insert(aiProposal).values({ tenantId, userId, queryId: turn.id, draft, expiresAt: new Date(Date.now() + 900000) }).returning() : [];
      await this.audit.record(tx, { tenantId, userId, ...meta, action: 'ai.query', resourceType: 'ai_query_log', resourceId: turn.id,
        payload: { mode, identity: reader, tools: metrics.map(m => m.tool), proposalId: proposal?.id, durationMs: turn.durationMs } });
      return publicTurn(turn, proposal);
    });
  }

  decide(actor: Principal, id: string, action: 'confirm' | 'cancel', meta: Meta) {
    const { tenantId, userId, legalEntityId } = actor;
    return this.scoped(actor, async tx => {
      const where = and(owns(aiProposal, actor), eq(aiProposal.id, id));
      const [proposal] = await tx.select().from(aiProposal).where(where).for('update');
      if (!proposal) throw missing();
      const d = proposal.draft;
      assertAccess(actor, [...draftRights(d.type), ...(action === 'confirm' ? [P.AI_PROPOSAL_CONFIRM] : [])]);
      const status = action === 'confirm' ? 'CONFIRMED' : 'CANCELLED';
      if (proposal.status === status) return publicProposal(proposal);
      if (publicProposal(proposal).status !== 'PENDING') throw new ConflictException(t('ai.answer.proposalExpired'));
      let documentNo: string | null = null;
      if (action === 'confirm') {
        const fresh = await preview(tx, actor, { ...d, price: d.priceSource === 'manual' ? d.unitPrice : undefined });
        validateSnapshot(d, fresh);
        const body = { businessDate: d.businessDate, currency: d.currency,
          lines: [{ materialId: d.materialId, quantity: d.quantity, unitPrice: d.unitPrice, taxRate: d.taxRate }] };
        const order = d.type === 'sales'
          ? await this.sales.createDraft(tx, tenantId, userId, parseOrThrow(salesOrderCreateSchema, { ...body, customerId: d.partyId }), legalEntityId, meta)
          : await this.purchase.createDraft(tx, tenantId, userId, parseOrThrow(purchaseOrderCreateSchema, { ...body, supplierId: d.partyId }), legalEntityId, meta);
        documentNo = order.documentNo;
      }
      const [updated] = await tx.update(aiProposal).set({ status, documentNo, decidedAt: new Date() }).where(where).returning();
      await this.audit.record(tx, { tenantId, userId, ...meta, action: `ai.proposal.${action}`, resourceType: 'ai_proposal', resourceId: id,
        payload: { type: d.type, documentNo, amount: d.amount, currency: d.currency } });
      return publicProposal(updated);
    });
  }
}

import { BadRequestException, ConflictException, ForbiddenException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import { PERMISSIONS as P, type AgentCapabilities, type AgentDraft, type AgentMetric, type AgentQuestion, type AgentTool, type AgentTurn, type AgentProposal, salesOrderCreateSchema, purchaseOrderCreateSchema } from '@nexus/shared';
import type { Database } from '../../db/client';
import { aiConversation, aiProposal, aiQueryLog, aiRunCheckpoint, aiToolCall, type AgentTraceEntry, type AgentUsage } from '../../db/schema';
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
import { config } from '../../config';
import { AiConfigService } from './config.service';
import { AiToolCatalog } from './ai-tool-catalog';
import { runReactAgent, mergeResumeMessages, type RunEvent } from './react-runner';
import type { BaseMessage } from '@langchain/core/messages';
import type { AiRunResume } from '@nexus/shared';

import { aiRunEvent } from '../../db/schema';
import { randomUUID } from 'node:crypto';

interface Meta { requestId?: string; clientIp?: string; cookie?: string; locale?: string; abortSignal?: AbortSignal }
const missing = () => new NotFoundException(t('ai.answer.notFound'));
const owns = (table: typeof aiConversation | typeof aiProposal | typeof aiQueryLog | typeof aiToolCall | typeof aiRunCheckpoint, actor: Principal) =>
  and(eq(table.tenantId, actor.tenantId), eq(table.userId, actor.userId));
function assertAccess(actor: Principal, codes: string[]) {
  if (!has(actor, [P.AI_ASSISTANT_USE, ...codes])) throw new ForbiddenException(t('ai.answer.noToolPermission'));
}
function publicProposal(p: typeof aiProposal.$inferSelect): AgentProposal {
  const status = p.status === 'PENDING' && p.expiresAt.getTime() <= Date.now() ? 'EXPIRED' : p.status;
  return { id: p.id, status: status as AgentProposal['status'], draft: p.draft, expiresAt: p.expiresAt.toISOString(), documentNo: p.documentNo };
}
function publicTurn(q: typeof aiQueryLog.$inferSelect, p?: typeof aiProposal.$inferSelect): AgentTurn & { trace: AgentTraceEntry[]; usage: AgentUsage } {
  return { id: q.id, conversationId: q.conversationId, question: q.question, answer: q.answer, createdAt: q.createdAt.toISOString(), mode: q.mode, metrics: q.metrics, proposal: p ? publicProposal(p) : null, trace: q.trace ?? [], usage: q.usage ?? { inputTokens: 0, outputTokens: 0 } };
}

@Injectable()
export class AgentService {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    private readonly audit: AuditService,
    private readonly model: AgentModel,
    private readonly sales: SalesOrderService,
    private readonly purchase: PurchaseOrderService,
    private readonly aiConfig: AiConfigService,
    private readonly catalog: AiToolCatalog,
  ) {}

  capabilities(actor: Principal): AgentCapabilities {
    const tools: AgentTool[] = this.readers(actor);
    if (has(actor, draftRights('sales')) || has(actor, draftRights('purchase'))) tools.push('draft');
    return { modelAvailable: this.model.available(actor.tenantId) || config.ai.tenants.includes(actor.tenantId), tools, canConfirm: has(actor, [P.AI_PROPOSAL_CONFIRM]) };
  }

  toolCatalog(actor: Principal) {
    return this.catalog.catalog(actor);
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

  renameConversation(actor: Principal, id: string, title: string) {
    return this.scoped(actor, async tx => {
      const [updated] = await tx.update(aiConversation).set({ title: title.trim().slice(0, 100), updatedAt: new Date() })
        .where(and(owns(aiConversation, actor), eq(aiConversation.id, id))).returning();
      if (!updated) throw missing();
      return { id: updated.id, title: updated.title, updatedAt: updated.updatedAt.toISOString() };
    });
  }

  deleteConversation(actor: Principal, id: string) {
    return this.scoped(actor, async tx => {
      const turns = await tx.select({ id: aiQueryLog.id }).from(aiQueryLog)
        .where(and(owns(aiQueryLog, actor), eq(aiQueryLog.conversationId, id)));
      const ids = turns.map(t => t.id);
      if (ids.length) {
        await tx.delete(aiProposal).where(and(owns(aiProposal, actor), inArray(aiProposal.queryId, ids)));
        await tx.delete(aiToolCall).where(and(owns(aiToolCall, actor), eq(aiToolCall.conversationId, id)));
        await tx.delete(aiQueryLog).where(and(owns(aiQueryLog, actor), eq(aiQueryLog.conversationId, id)));
      }
      await tx.delete(aiRunCheckpoint).where(and(owns(aiRunCheckpoint, actor), eq(aiRunCheckpoint.conversationId, id)));
      const [deleted] = await tx.delete(aiConversation)
        .where(and(owns(aiConversation, actor), eq(aiConversation.id, id))).returning();
      if (!deleted) throw missing();
      await this.audit.record(tx, {
        tenantId: actor.tenantId, userId: actor.userId, action: 'ai.conversation.delete',
        resourceType: 'ai_conversation', resourceId: id, payload: { deletedTurns: ids.length },
      });
      return { ok: true };
    });
  }

  async runEvents(actor: Principal, runId: string, afterSeq = 0) {
    return this.scoped(actor, async tx => {
      const items = await tx.select().from(aiRunEvent).where(and(
        eq(aiRunEvent.tenantId, actor.tenantId), eq(aiRunEvent.userId, actor.userId),
        eq(aiRunEvent.runId, runId), sql`${aiRunEvent.seq} > ${afterSeq}`,
      )).orderBy(aiRunEvent.seq).limit(200);
      return { runId, items: items.map(e => ({ seq: e.seq, event: e.event, data: e.data })) };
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

  private async persistTurn(
    actor: Principal, request: AgentQuestion, question: string, answer: string, mode: string,
    metrics: AgentMetric[], rights: Set<string>, trace: AgentTraceEntry[], usage: AgentUsage, started: number,
    conversationId?: string, meta: Meta = {},
  ) {
    return this.scoped(actor, async tx => {
      assertAccess(actor, [...rights]);
      const title = metrics.map(m => m.label).join(' · ').slice(0, 96) || t('ai.answer.consultTitle');
      let cid = conversationId;
      if (!cid) {
        const [conversation] = await tx.insert(aiConversation).values({ tenantId: actor.tenantId, userId: actor.userId, title }).returning();
        cid = conversation.id;
      } else {
        const [updated] = await tx.update(aiConversation).set({ updatedAt: new Date() })
          .where(and(owns(aiConversation, actor), eq(aiConversation.id, cid))).returning();
        if (!updated) throw missing();
      }
      const [turn] = await tx.insert(aiQueryLog).values({
        tenantId: actor.tenantId, userId: actor.userId, conversationId: cid, question, answer, mode,
        metrics, permissions: [...rights], trace, usage, durationMs: Date.now() - started,
      }).returning();
      await this.audit.record(tx, {
        tenantId: actor.tenantId, userId: actor.userId, ...meta,
        action: 'ai.query', resourceType: 'ai_query_log', resourceId: turn.id,
        payload: { mode, identity: reader, tools: trace.map(x => x.tool), durationMs: turn.durationMs, usage },
      });
      return publicTurn(turn);
    });
  }

  private async lastRunSeq(actor: Principal, runId: string) {
    return this.scoped(actor, async tx => {
      const [row] = await tx.select({ seq: sql<number>`coalesce(max(${aiRunEvent.seq}), 0)::int` })
        .from(aiRunEvent)
        .where(and(eq(aiRunEvent.tenantId, actor.tenantId), eq(aiRunEvent.userId, actor.userId), eq(aiRunEvent.runId, runId)));
      return row?.seq ?? 0;
    });
  }

  private async persistEvent(actor: Principal, runId: string, seq: number, event: string, data: Record<string, unknown>) {
    await this.scoped(actor, tx => tx.insert(aiRunEvent).values({
      tenantId: actor.tenantId, userId: actor.userId, runId, seq, event, data,
    }).onConflictDoNothing());
  }

  private async emitRun(actor: Principal, runId: string, counter: { seq: number },
    onEvent: (event: RunEvent) => void, event: string, data: Record<string, unknown>) {
    counter.seq += 1;
    const payload = { ...data, runId, seq: counter.seq };
    await this.persistEvent(actor, runId, counter.seq, event, payload);
    onEvent({ event, data: payload });
  }

  async askStream(actor: Principal, request: AgentQuestion, meta: Meta, onEvent: (event: RunEvent) => void, runId = randomUUID()) {
    const started = Date.now();
    const counter = { seq: 0 };
    let emitChain: Promise<void> = Promise.resolve();
    const emit = (event: string, data: Record<string, unknown>) => {
      emitChain = emitChain.then(() => this.emitRun(actor, runId, counter, onEvent, event, data));
      return emitChain;
    };
    const question = scrub(request.question);
    if (/付款|转账|打款|发薪|调薪|过账|批量改价|库存调整|直接出库|直接入库|授权|提权|自动审批|payment|transfer|payroll|posting|reprice|stock adjustment|grant|authorize|auto.?approve|执行\s*SQL/i.test(question)) {
      const turn = await this.persistTurn(actor, request, question, t('ai.answer.refuse'), 'REVIEW', [], new Set(), [], { inputTokens: 0, outputTokens: 0 }, started, request.conversationId);
      await emit('content', { answer: turn.answer });
      await emit('end', { status: 'COMPLETED', turn });
      return turn;
    }
    const effective = await this.aiConfig.effective(actor.tenantId, actor.userId, actor.permissions);
    const result = await runReactAgent({
      db: this.db, audit: this.audit, catalog: this.catalog, actor, question,
      effective, cookie: meta.cookie, locale: meta.locale, meta, abortSignal: meta.abortSignal,
      onEvent: (ev) => { void emit(ev.event, ev.data); },
    });
    if (result.status === 'SUSPENDED') {
      await this.scoped(actor, async tx => {
        await tx.insert(aiRunCheckpoint).values({
          id: runId, tenantId: actor.tenantId, userId: actor.userId, conversationId: request.conversationId ?? null,
          status: 'SUSPENDED', messages: result.messages, pendingConfirm: result.pendingConfirm,
          usage: result.usage, expiresAt: new Date(Date.now() + 900000),
        });
      });
      await emit('suspended', { runId, pendingConfirm: result.pendingConfirm, answer: result.answer });
      return { status: 'SUSPENDED', runId, pendingConfirm: result.pendingConfirm, answer: result.answer };
    }
    const turn = await this.persistTurn(actor, request, question, result.answer, 'AGENT', [],
      new Set(actor.permissions), result.trace, result.usage, started, request.conversationId, meta);
    await emit('end', { status: 'COMPLETED', turn });
    return { status: 'COMPLETED', runId, turn };
  }

  async resumeRun(actor: Principal, runId: string, input: AiRunResume, meta: Meta) {
    const checkpoint = await this.scoped(actor, async tx => {
      const [row] = await tx.select().from(aiRunCheckpoint)
        .where(and(eq(aiRunCheckpoint.tenantId, actor.tenantId), eq(aiRunCheckpoint.userId, actor.userId), eq(aiRunCheckpoint.id, runId)))
        .limit(1);
      if (!row || row.expiresAt.getTime() <= Date.now()) throw missing();
      if (row.status !== 'SUSPENDED') throw new ConflictException(t('ai.answer.proposalExpired'));
      if (!row.pendingConfirm || row.pendingConfirm.confirmKey !== input.confirmKey) throw new ConflictException(t('ai.answer.proposalExpired'));
      const [claimed] = await tx.update(aiRunCheckpoint)
        .set({ status: input.decision === 'approve' ? 'APPROVED' : 'REJECTED' })
        .where(and(eq(aiRunCheckpoint.id, runId), eq(aiRunCheckpoint.status, 'SUSPENDED')))
        .returning();
      if (!claimed) throw new ConflictException(t('ai.answer.proposalExpired'));
      return row;
    });
    const effective = await this.aiConfig.effective(actor.tenantId, actor.userId, actor.permissions);
    const confirmedKeys = new Set<string>(input.decision === 'approve' ? [input.confirmKey] : []);
    const messages = mergeResumeMessages(checkpoint.messages as BaseMessage[], input.decision, input.confirmKey);
    const result = await runReactAgent({
      db: this.db, audit: this.audit, catalog: this.catalog, actor,
      question: t('ai.answer.resumeQuestion'), effective, confirmedKeys,
      priorMessages: messages, cookie: meta.cookie, locale: meta.locale, meta,
    });
    const turn = await this.persistTurn(actor, { question: t('ai.answer.resumeQuestion'), useModel: true },
      t('ai.answer.resumeQuestion'), result.answer, 'AGENT', [], new Set(actor.permissions),
      result.trace, result.usage, Date.now(), checkpoint.conversationId ?? undefined, meta);
    const counter = { seq: await this.lastRunSeq(actor, runId) };
    await this.emitRun(actor, runId, counter, () => {}, 'content', { answer: result.answer });
    await this.emitRun(actor, runId, counter, () => {}, 'end', { status: result.status, turn });
    return { status: result.status, runId, turn, pendingConfirm: result.pendingConfirm };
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

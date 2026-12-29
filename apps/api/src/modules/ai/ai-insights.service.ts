import { randomBytes } from 'node:crypto';
import { BadRequestException, ForbiddenException, GoneException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { and, desc, eq, gte, ilike, inArray, or, sql } from 'drizzle-orm';
import {
  PERMISSIONS as P,
  type AiChatFeedbackInput, type AiConversationShareInput, type AiFeedbackUpdateInput,
  type AiPromptLibraryCreateInput, type AiPromptLibraryImportInput, type AiPromptLibraryUpdateInput,
} from '@nexus/shared';
import type { Database } from '../../db/client';
import {
  aiConversation, aiConversationShare, aiFeedback, aiModelUsageDaily, aiPromptLibrary, aiQueryLog,
  aiToolCall, aiUsageDaily, userAccount,
} from '../../db/schema';
import { withTenant } from '../../db/tenant-tx';
import { t } from '../../common/i18n';
import { AuditService } from '../platform/audit.service';
import { DATABASE } from '../platform/database.token';
import { scrub } from './agent-model';
import type { Principal } from './metrics';

export interface InsightsMeta {
  requestId?: string;
  clientIp?: string;
}

function scope(actor: Principal, db: Database, fn: (tx: Database) => Promise<unknown>) {
  return withTenant(db, actor.tenantId, async tx => {
    await tx.execute(sql`select set_config('app.user_id', ${actor.userId}, true)`);
    return fn(tx as unknown as Database);
  });
}

function parseDays(raw: unknown, fallback = 7, max = 90) {
  const value = Number(raw);
  if (!Number.isFinite(value) || value <= 0) return fallback;
  return Math.min(Math.max(Math.floor(value), 1), max);
}

function iso(value: Date | null | undefined) {
  return value ? value.toISOString() : null;
}

@Injectable()
export class AiInsightsService {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    private readonly audit: AuditService,
  ) {}

  private assertManage(actor: Principal) {
    if (!actor.permissions.includes(P.AI_CONFIG_MANAGE)) {
      throw new ForbiddenException(t('ai.insights.forbidden'));
    }
  }

  // ---------------------------------------------------------------- 反馈闭环

  async submitFeedback(actor: Principal, turnId: string, input: AiChatFeedbackInput) {
    return this.scopeActor(actor, async tx => {
      const [turn] = await tx.select({ id: aiQueryLog.id }).from(aiQueryLog).where(and(
        eq(aiQueryLog.tenantId, actor.tenantId), eq(aiQueryLog.userId, actor.userId), eq(aiQueryLog.id, turnId),
      )).limit(1);
      if (!turn) throw new NotFoundException(t('ai.chat.turnNotFound'));
      if (input.rating === null) {
        await tx.delete(aiFeedback).where(and(
          eq(aiFeedback.tenantId, actor.tenantId), eq(aiFeedback.userId, actor.userId), eq(aiFeedback.queryId, turnId),
        ));
        await this.audit.record(tx, {
          tenantId: actor.tenantId, userId: actor.userId, action: 'ai.feedback.clear',
          resourceType: 'ai_query_log', resourceId: turnId, payload: {},
        });
        return { turnId, feedback: null };
      }
      const rating = input.rating;
      const reason = rating === 'down' ? (input.reason ?? null) : null;
      const comment = input.comment?.trim() ? input.comment.trim().slice(0, 1000) : null;
      await tx.insert(aiFeedback).values({
        tenantId: actor.tenantId, userId: actor.userId, queryId: turnId,
        rating, reason, comment, status: 'OPEN',
      }).onConflictDoUpdate({
        target: [aiFeedback.tenantId, aiFeedback.queryId, aiFeedback.userId],
        set: {
          rating, reason, comment, status: 'OPEN', note: null,
          handledBy: null, handledAt: null, updatedAt: new Date(),
        },
      });
      await this.audit.record(tx, {
        tenantId: actor.tenantId, userId: actor.userId, action: 'ai.feedback.submit',
        resourceType: 'ai_query_log', resourceId: turnId,
        payload: { rating, reason, hasComment: Boolean(comment) },
      });
      return { turnId, feedback: { rating, reason, comment } };
    });
  }

  async listFeedback(actor: Principal, params: {
    rating?: string; status?: string; keyword?: string; days?: unknown; page?: number; size?: number;
  }) {
    this.assertManage(actor);
    const days = parseDays(params.days, 30, 180);
    const page = Math.max(1, Math.floor(params.page ?? 1));
    const size = Math.min(100, Math.max(1, Math.floor(params.size ?? 20)));
    const from = new Date(Date.now() - (days - 1) * 86400000);
    from.setUTCHours(0, 0, 0, 0);
    return this.scopeActor(actor, async tx => {
      const conds: any[] = [eq(aiFeedback.tenantId, actor.tenantId), gte(aiFeedback.createdAt, from)];
      if (params.rating === 'up' || params.rating === 'down') conds.push(eq(aiFeedback.rating, params.rating));
      if (params.status === 'OPEN' || params.status === 'RESOLVED') conds.push(eq(aiFeedback.status, params.status));
      const keyword = params.keyword?.trim();
      if (keyword) {
        const pattern = `%${keyword.slice(0, 100).replace(/[%_]/g, '\\$&')}%`;
        conds.push(or(
          ilike(aiQueryLog.question, pattern),
          ilike(aiQueryLog.answer, pattern),
          ilike(aiFeedback.comment, pattern),
        ));
      }
      const rows = await tx.select({
        id: aiFeedback.id, queryId: aiFeedback.queryId, rating: aiFeedback.rating,
        reason: aiFeedback.reason, comment: aiFeedback.comment, status: aiFeedback.status,
        note: aiFeedback.note, handledBy: aiFeedback.handledBy, handledAt: aiFeedback.handledAt,
        createdAt: aiFeedback.createdAt, updatedAt: aiFeedback.updatedAt, userId: aiFeedback.userId,
        question: aiQueryLog.question, answer: aiQueryLog.answer, mode: aiQueryLog.mode,
        ragStats: aiQueryLog.ragStats,
        loginName: userAccount.loginName, displayName: userAccount.displayName,
      }).from(aiFeedback)
        .innerJoin(aiQueryLog, eq(aiQueryLog.id, aiFeedback.queryId))
        .leftJoin(userAccount, eq(userAccount.id, aiFeedback.userId))
        .where(and(...conds))
        .orderBy(desc(aiFeedback.createdAt), desc(aiFeedback.id))
        .limit(size).offset((page - 1) * size);
      const [countRow] = await tx.select({ n: sql<number>`count(*)::int` }).from(aiFeedback)
        .innerJoin(aiQueryLog, eq(aiQueryLog.id, aiFeedback.queryId))
        .where(and(...conds));
      const statConds: any[] = [eq(aiFeedback.tenantId, actor.tenantId), gte(aiFeedback.createdAt, from)];
      const statRows = await tx.select({
        rating: aiFeedback.rating, status: aiFeedback.status, reason: aiFeedback.reason,
      }).from(aiFeedback).where(and(...statConds));
      const handlerIds = [...new Set(rows.map(row => row.handledBy).filter((id): id is string => Boolean(id)))];
      const handlers = handlerIds.length
        ? await tx.select({ id: userAccount.id, loginName: userAccount.loginName, displayName: userAccount.displayName })
          .from(userAccount).where(inArray(userAccount.id, handlerIds))
        : [];
      const handlerMap = new Map(handlers.map(handler => [handler.id, handler.displayName || handler.loginName]));
      let up = 0;
      let down = 0;
      let open = 0;
      let resolved = 0;
      const reasonMap = new Map<string, number>();
      for (const row of statRows) {
        if (row.rating === 'up') up += 1; else if (row.rating === 'down') down += 1;
        if (row.status === 'OPEN') open += 1; else if (row.status === 'RESOLVED') resolved += 1;
        if (row.reason) reasonMap.set(row.reason, (reasonMap.get(row.reason) ?? 0) + 1);
      }
      return {
        days,
        stats: {
          total: statRows.length, up, down, open, resolved,
          reasons: [...reasonMap.entries()].map(([reason, count]) => ({ reason, count }))
            .sort((a, b) => b.count - a.count || a.reason.localeCompare(b.reason)),
        },
        total: countRow?.n ?? 0,
        page,
        size,
        items: rows.map(row => ({
          id: row.id, queryId: row.queryId, userId: row.userId,
          loginName: row.loginName ?? '', displayName: row.displayName ?? '',
          rating: row.rating, reason: row.reason, comment: row.comment,
          status: row.status, note: row.note, handledBy: row.handledBy,
          handledByName: row.handledBy ? handlerMap.get(row.handledBy) ?? '' : '',
          handledAt: iso(row.handledAt), createdAt: row.createdAt.toISOString(),
          updatedAt: row.updatedAt.toISOString(),
          question: scrub(row.question).slice(0, 600),
          answer: scrub(row.answer).slice(0, 4000),
          mode: row.mode,
          model: (row.ragStats as { model?: string } | null)?.model ?? null,
        })),
      };
    });
  }

  async updateFeedback(actor: Principal, id: string, input: AiFeedbackUpdateInput, meta: InsightsMeta = {}) {
    this.assertManage(actor);
    return this.scopeActor(actor, async tx => {
      const [existing] = await tx.select().from(aiFeedback)
        .where(and(eq(aiFeedback.tenantId, actor.tenantId), eq(aiFeedback.id, id))).limit(1);
      if (!existing) throw new NotFoundException(t('ai.feedback.notFound'));
      const note = input.note === undefined ? existing.note : (input.note?.trim() ? input.note.trim().slice(0, 1000) : null);
      const resolved = input.status === 'RESOLVED';
      const [updated] = await tx.update(aiFeedback).set({
        status: input.status,
        note,
        handledBy: resolved ? actor.userId : null,
        handledAt: resolved ? new Date() : null,
        updatedAt: new Date(),
      }).where(eq(aiFeedback.id, id)).returning();
      await this.audit.record(tx, {
        tenantId: actor.tenantId, userId: actor.userId, ...meta, action: 'ai.feedback.update',
        resourceType: 'ai_feedback', resourceId: id,
        payload: { status: updated!.status, hasNote: Boolean(note) },
      });
      return {
        id: updated!.id, status: updated!.status, note: updated!.note,
        handledBy: updated!.handledBy, handledAt: iso(updated!.handledAt),
        updatedAt: updated!.updatedAt.toISOString(),
      };
    });
  }

  // -------------------------------------------------------------- 共享提示词库

  private libraryItem(row: typeof aiPromptLibrary.$inferSelect) {
    return {
      id: row.id, title: row.title, description: row.description, content: row.content,
      kind: row.kind, tags: row.tags ?? [], enabled: row.enabled, usageCount: row.usageCount,
      createdBy: row.createdBy, updatedBy: row.updatedBy,
      createdAt: row.createdAt.toISOString(), updatedAt: row.updatedAt.toISOString(),
    };
  }

  async listLibrary(actor: Principal, params: { keyword?: string; kind?: string; includeDisabled?: boolean } = {}) {
    const canManage = actor.permissions.includes(P.AI_CONFIG_MANAGE);
    return this.scopeActor(actor, async tx => {
      const conds: any[] = [eq(aiPromptLibrary.tenantId, actor.tenantId)];
      if (!(canManage && params.includeDisabled)) conds.push(eq(aiPromptLibrary.enabled, true));
      if (params.kind === 'prompt' || params.kind === 'question') conds.push(eq(aiPromptLibrary.kind, params.kind));
      const keyword = params.keyword?.trim();
      if (keyword) {
        const pattern = `%${keyword.slice(0, 100).replace(/[%_]/g, '\\$&')}%`;
        conds.push(or(
          ilike(aiPromptLibrary.title, pattern),
          ilike(aiPromptLibrary.description, pattern),
          ilike(aiPromptLibrary.content, pattern),
        ));
      }
      const rows = await tx.select().from(aiPromptLibrary)
        .where(and(...conds))
        .orderBy(desc(aiPromptLibrary.usageCount), desc(aiPromptLibrary.updatedAt))
        .limit(200);
      return { items: rows.map(row => this.libraryItem(row)), canManage };
    });
  }

  async createLibraryItem(actor: Principal, input: AiPromptLibraryCreateInput, meta: InsightsMeta = {}) {
    this.assertManage(actor);
    return this.scopeActor(actor, async tx => {
      const [row] = await tx.insert(aiPromptLibrary).values({
        tenantId: actor.tenantId, title: input.title, description: input.description ?? null,
        content: input.content, kind: input.kind ?? 'prompt', tags: input.tags ?? [],
        enabled: input.enabled ?? true, createdBy: actor.userId, updatedBy: actor.userId,
      }).returning();
      await this.audit.record(tx, {
        tenantId: actor.tenantId, userId: actor.userId, ...meta, action: 'ai.promptLibrary.create',
        resourceType: 'ai_prompt_library', resourceId: row!.id,
        payload: { title: row!.title, kind: row!.kind },
      });
      return this.libraryItem(row!);
    });
  }

  async importLibraryItems(actor: Principal, input: AiPromptLibraryImportInput, meta: InsightsMeta = {}) {
    this.assertManage(actor);
    return this.scopeActor(actor, async tx => {
      const existing = await tx.select({ title: aiPromptLibrary.title }).from(aiPromptLibrary)
        .where(eq(aiPromptLibrary.tenantId, actor.tenantId));
      const titles = new Set(existing.map(row => row.title));
      const items: ReturnType<AiInsightsService['libraryItem']>[] = [];
      let skipped = 0;
      for (const item of input.items) {
        if (titles.has(item.title)) {
          skipped += 1;
          continue;
        }
        titles.add(item.title);
        const [row] = await tx.insert(aiPromptLibrary).values({
          tenantId: actor.tenantId, title: item.title, description: item.description ?? null,
          content: item.content, kind: item.kind ?? 'prompt', tags: item.tags ?? [],
          enabled: item.enabled ?? true, createdBy: actor.userId, updatedBy: actor.userId,
        }).returning();
        items.push(this.libraryItem(row!));
      }
      await this.audit.record(tx, {
        tenantId: actor.tenantId, userId: actor.userId, ...meta, action: 'ai.promptLibrary.import',
        resourceType: 'ai_prompt_library', resourceId: null,
        payload: { imported: items.length, skipped, titles: items.slice(0, 20).map(item => item.title) },
      });
      return { imported: items.length, skipped, items };
    });
  }

  async updateLibraryItem(actor: Principal, id: string, input: AiPromptLibraryUpdateInput, meta: InsightsMeta = {}) {
    this.assertManage(actor);
    return this.scopeActor(actor, async tx => {
      const [existing] = await tx.select().from(aiPromptLibrary)
        .where(and(eq(aiPromptLibrary.tenantId, actor.tenantId), eq(aiPromptLibrary.id, id))).limit(1);
      if (!existing) throw new NotFoundException(t('ai.promptLibrary.notFound'));
      const [row] = await tx.update(aiPromptLibrary).set({
        title: input.title ?? existing.title,
        description: input.description === undefined ? existing.description : input.description,
        content: input.content ?? existing.content,
        kind: input.kind ?? existing.kind,
        tags: input.tags === undefined ? existing.tags : input.tags,
        enabled: input.enabled ?? existing.enabled,
        updatedBy: actor.userId, updatedAt: new Date(),
      }).where(eq(aiPromptLibrary.id, id)).returning();
      await this.audit.record(tx, {
        tenantId: actor.tenantId, userId: actor.userId, ...meta, action: 'ai.promptLibrary.update',
        resourceType: 'ai_prompt_library', resourceId: id,
        payload: { fields: Object.keys(input) },
      });
      return this.libraryItem(row!);
    });
  }

  async deleteLibraryItem(actor: Principal, id: string, meta: InsightsMeta = {}) {
    this.assertManage(actor);
    return this.scopeActor(actor, async tx => {
      const [deleted] = await tx.delete(aiPromptLibrary)
        .where(and(eq(aiPromptLibrary.tenantId, actor.tenantId), eq(aiPromptLibrary.id, id))).returning();
      if (!deleted) throw new NotFoundException(t('ai.promptLibrary.notFound'));
      await this.audit.record(tx, {
        tenantId: actor.tenantId, userId: actor.userId, ...meta, action: 'ai.promptLibrary.delete',
        resourceType: 'ai_prompt_library', resourceId: id, payload: { title: deleted.title },
      });
      return { ok: true };
    });
  }

  async useLibraryItem(actor: Principal, id: string) {
    return this.scopeActor(actor, async tx => {
      const [existing] = await tx.select().from(aiPromptLibrary)
        .where(and(eq(aiPromptLibrary.tenantId, actor.tenantId), eq(aiPromptLibrary.id, id))).limit(1);
      if (!existing || !existing.enabled) throw new NotFoundException(t('ai.promptLibrary.notFound'));
      const [row] = await tx.update(aiPromptLibrary).set({
        usageCount: existing.usageCount + 1,
      }).where(eq(aiPromptLibrary.id, id)).returning();
      return this.libraryItem(row!);
    });
  }

  // ----------------------------------------------------------- 会话分享链接

  private shareItem(row: typeof aiConversationShare.$inferSelect) {
    const expired = Boolean(row.expiresAt && row.expiresAt.getTime() <= Date.now());
    return {
      id: row.id, conversationId: row.conversationId, token: row.token,
      createdAt: row.createdAt.toISOString(), expiresAt: iso(row.expiresAt),
      revokedAt: iso(row.revokedAt), expired,
      active: !row.revokedAt && !expired,
      viewCount: row.viewCount, lastViewedAt: iso(row.lastViewedAt),
    };
  }

  async createShare(actor: Principal, conversationId: string, input: AiConversationShareInput, meta: InsightsMeta = {}) {
    return this.scopeActor(actor, async tx => {
      const [conv] = await tx.select().from(aiConversation).where(and(
        eq(aiConversation.tenantId, actor.tenantId), eq(aiConversation.userId, actor.userId),
        eq(aiConversation.id, conversationId),
      )).limit(1);
      if (!conv) throw new NotFoundException(t('ai.share.conversationNotFound'));
      const days = input.expiresInDays ?? null;
      const expiresAt = days && days > 0 ? new Date(Date.now() + days * 86400000) : null;
      const token = randomBytes(24).toString('base64url');
      const [row] = await tx.insert(aiConversationShare).values({
        tenantId: actor.tenantId, userId: actor.userId, conversationId, token, expiresAt,
      }).returning();
      await this.audit.record(tx, {
        tenantId: actor.tenantId, userId: actor.userId, ...meta, action: 'ai.share.create',
        resourceType: 'ai_conversation_share', resourceId: row!.id,
        payload: { conversationId, expiresInDays: days },
      });
      return this.shareItem(row!);
    });
  }

  async listShares(actor: Principal, conversationId: string) {
    return this.scopeActor(actor, async tx => {
      const [conv] = await tx.select({ id: aiConversation.id }).from(aiConversation).where(and(
        eq(aiConversation.tenantId, actor.tenantId), eq(aiConversation.userId, actor.userId),
        eq(aiConversation.id, conversationId),
      )).limit(1);
      if (!conv) throw new NotFoundException(t('ai.share.conversationNotFound'));
      const rows = await tx.select().from(aiConversationShare).where(and(
        eq(aiConversationShare.tenantId, actor.tenantId),
        eq(aiConversationShare.conversationId, conversationId),
        eq(aiConversationShare.userId, actor.userId),
      )).orderBy(desc(aiConversationShare.createdAt)).limit(50);
      return { items: rows.map(row => this.shareItem(row)) };
    });
  }

  async revokeShare(actor: Principal, id: string, meta: InsightsMeta = {}) {
    return this.scopeActor(actor, async tx => {
      const [existing] = await tx.select().from(aiConversationShare).where(and(
        eq(aiConversationShare.tenantId, actor.tenantId), eq(aiConversationShare.userId, actor.userId),
        eq(aiConversationShare.id, id),
      )).limit(1);
      if (!existing) throw new NotFoundException(t('ai.share.revoked'));
      if (!existing.revokedAt) {
        await tx.update(aiConversationShare).set({ revokedAt: new Date() }).where(eq(aiConversationShare.id, id));
        await this.audit.record(tx, {
          tenantId: actor.tenantId, userId: actor.userId, ...meta, action: 'ai.share.revoke',
          resourceType: 'ai_conversation_share', resourceId: id, payload: {},
        });
      }
      return { ok: true };
    });
  }

  async getShared(actor: Principal, token: string) {
    if (!token || token.length > 80) throw new NotFoundException(t('ai.share.notFound'));
    return this.scopeActor(actor, async tx => {
      const [share] = await tx.select().from(aiConversationShare).where(and(
        eq(aiConversationShare.tenantId, actor.tenantId), eq(aiConversationShare.token, token),
      )).limit(1);
      if (!share) throw new NotFoundException(t('ai.share.notFound'));
      if (share.revokedAt) throw new GoneException(t('ai.share.expired'));
      if (share.expiresAt && share.expiresAt.getTime() <= Date.now()) throw new GoneException(t('ai.share.expired'));
      const [conv] = await tx.select().from(aiConversation).where(and(
        eq(aiConversation.tenantId, actor.tenantId), eq(aiConversation.id, share.conversationId),
      )).limit(1);
      if (!conv) throw new NotFoundException(t('ai.share.notFound'));
      const [owner] = await tx.select({ loginName: userAccount.loginName, displayName: userAccount.displayName })
        .from(userAccount).where(eq(userAccount.id, share.userId)).limit(1);
      const turns = await tx.select().from(aiQueryLog).where(and(
        eq(aiQueryLog.tenantId, actor.tenantId), eq(aiQueryLog.conversationId, share.conversationId),
      )).orderBy(aiQueryLog.createdAt, aiQueryLog.id).limit(200);
      const [updated] = await tx.update(aiConversationShare).set({
        viewCount: share.viewCount + 1, lastViewedAt: new Date(),
      }).where(eq(aiConversationShare.id, share.id)).returning();
      await this.audit.record(tx, {
        tenantId: actor.tenantId, userId: actor.userId, action: 'ai.share.view',
        resourceType: 'ai_conversation_share', resourceId: share.id, payload: {},
      });
      return {
        token: share.token,
        title: conv.title,
        ownerName: owner?.displayName || owner?.loginName || '',
        createdAt: share.createdAt.toISOString(),
        expiresAt: iso(share.expiresAt),
        viewCount: updated?.viewCount ?? share.viewCount + 1,
        conversation: { id: conv.id, title: conv.title, updatedAt: conv.updatedAt.toISOString() },
        items: turns.map(turn => ({
          id: turn.id,
          question: scrub(turn.question).slice(0, 2000),
          answer: scrub(turn.answer).slice(0, 16000),
          reasoning: turn.reasoning ? scrub(turn.reasoning).slice(0, 16000) : '',
          mode: turn.mode,
          citations: turn.citations ?? [],
          ragStats: {
            mode: turn.ragStats?.mode ?? 'auto',
            hits: turn.ragStats?.hits ?? 0,
            insufficient: turn.ragStats?.insufficient ?? false,
            grounded: turn.ragStats?.grounded ?? false,
            model: turn.ragStats?.model ?? null,
          },
          toolSources: turn.toolSources ?? [],
          attachments: (turn.attachments ?? []).map(item => ({
            fileName: item.fileName, mimeType: item.mimeType, kind: item.kind, size: item.size,
          })),
          createdAt: turn.createdAt.toISOString(),
        })),
      };
    });
  }

  // ------------------------------------------------------------ 团队审计视图

  async auditView(actor: Principal, daysRaw?: unknown) {
    this.assertManage(actor);
    const days = parseDays(daysRaw, 7, 90);
    const from = new Date(Date.now() - days * 86400000);
    return this.scopeActor(actor, async tx => {
      const toolConds = [eq(aiToolCall.tenantId, actor.tenantId), gte(aiToolCall.createdAt, from)];
      const toolRows = await tx.select({
        toolName: aiToolCall.toolName,
        source: sql<string>`min(${aiToolCall.source})`,
        channels: sql<string[]>`array_agg(distinct ${aiToolCall.channel})`,
        calls: sql<number>`count(*)::int`,
        failures: sql<number>`sum(case when ${aiToolCall.status} not in ('ok','confirm_required') then 1 else 0 end)::int`,
        confirms: sql<number>`sum(case when ${aiToolCall.status} = 'confirm_required' then 1 else 0 end)::int`,
        avgDurationMs: sql<number>`coalesce(round(avg(${aiToolCall.durationMs}))::int, 0)`,
      }).from(aiToolCall).where(and(...toolConds))
        .groupBy(aiToolCall.toolName).orderBy(desc(sql`count(*)`));
      const toolByUserRows = await tx.select({
        userId: aiToolCall.userId,
        calls: sql<number>`count(*)::int`,
        failures: sql<number>`sum(case when ${aiToolCall.status} not in ('ok','confirm_required') then 1 else 0 end)::int`,
      }).from(aiToolCall).where(and(...toolConds)).groupBy(aiToolCall.userId);

      const queryConds = [eq(aiQueryLog.tenantId, actor.tenantId), gte(aiQueryLog.createdAt, from)];
      const queryRows = await tx.select({
        userId: aiQueryLog.userId,
        requests: sql<number>`count(*)::int`,
        failures: sql<number>`sum(case when ${aiQueryLog.mode} in ('FALLBACK','RAG_PARTIAL','STOPPED') then 1 else 0 end)::int`,
        avgDurationMs: sql<number>`coalesce(round(avg(${aiQueryLog.durationMs}))::int, 0)`,
      }).from(aiQueryLog).where(and(...queryConds)).groupBy(aiQueryLog.userId);

      const usageRows = await tx.select({
        userId: aiUsageDaily.userId,
        inputTokens: sql<number>`coalesce(sum(${aiUsageDaily.inputTokens}), 0)::int`,
        outputTokens: sql<number>`coalesce(sum(${aiUsageDaily.outputTokens}), 0)::int`,
        requests: sql<number>`coalesce(sum(${aiUsageDaily.requestCount}), 0)::int`,
      }).from(aiUsageDaily).where(and(
        eq(aiUsageDaily.tenantId, actor.tenantId), gte(aiUsageDaily.usageDate, from.toISOString().slice(0, 10)),
      )).groupBy(aiUsageDaily.userId);

      const costRows = await tx.select({
        costMicros: sql<number>`coalesce(sum(${aiModelUsageDaily.costMicros}), 0)::bigint`,
      }).from(aiModelUsageDaily).where(and(
        eq(aiModelUsageDaily.tenantId, actor.tenantId),
        gte(aiModelUsageDaily.usageDate, from.toISOString().slice(0, 10)),
      ));
      const costMicros = Number(costRows[0]?.costMicros ?? 0);

      const userIds = new Set<string>();
      for (const row of queryRows) userIds.add(row.userId);
      for (const row of toolByUserRows) userIds.add(row.userId);
      for (const row of usageRows) userIds.add(row.userId);
      const accounts = userIds.size
        ? await tx.select({ id: userAccount.id, loginName: userAccount.loginName, displayName: userAccount.displayName })
          .from(userAccount).where(inArray(userAccount.id, [...userIds]))
        : [];
      const accountMap = new Map(accounts.map(account => [account.id, account]));
      const queryMap = new Map(queryRows.map(row => [row.userId, row]));
      const toolMap = new Map(toolByUserRows.map(row => [row.userId, row]));
      const usageMap = new Map(usageRows.map(row => [row.userId, row]));
      const byUser = [...userIds].map(userId => {
        const query = queryMap.get(userId);
        const tools = toolMap.get(userId);
        const usage = usageMap.get(userId);
        const requests = query?.requests ?? 0;
        const failures = query?.failures ?? 0;
        const calls = tools?.calls ?? 0;
        const toolFailures = tools?.failures ?? 0;
        return {
          userId,
          loginName: accountMap.get(userId)?.loginName ?? '',
          displayName: accountMap.get(userId)?.displayName ?? '',
          requests, failures,
          failureRate: requests ? Number((failures / requests).toFixed(4)) : 0,
          avgDurationMs: query?.avgDurationMs ?? 0,
          toolCalls: calls, toolFailures,
          toolFailureRate: calls ? Number((toolFailures / calls).toFixed(4)) : 0,
          tokens: (usage?.inputTokens ?? 0) + (usage?.outputTokens ?? 0),
          usageRequests: usage?.requests ?? 0,
        };
      }).sort((a, b) => b.requests - a.requests || b.toolCalls - a.toolCalls || a.userId.localeCompare(b.userId));

      const failureConds = [
        eq(aiToolCall.tenantId, actor.tenantId), gte(aiToolCall.createdAt, from),
        sql`${aiToolCall.status} not in ('ok','confirm_required')`,
      ];
      const channelRows = await tx.select({
        channel: aiToolCall.channel,
        calls: sql<number>`count(*)::int`,
        failures: sql<number>`sum(case when ${aiToolCall.status} not in ('ok','confirm_required') then 1 else 0 end)::int`,
      }).from(aiToolCall).where(and(...toolConds)).groupBy(aiToolCall.channel);
      const failureRows = await tx.select({
        id: aiToolCall.id, toolName: aiToolCall.toolName, source: aiToolCall.source,
        channel: aiToolCall.channel, apiTokenId: aiToolCall.apiTokenId,
        status: aiToolCall.status, durationMs: aiToolCall.durationMs, userId: aiToolCall.userId,
        args: aiToolCall.args, result: aiToolCall.result, createdAt: aiToolCall.createdAt,
      }).from(aiToolCall).where(and(...failureConds))
        .orderBy(desc(aiToolCall.createdAt)).limit(20);

      const totalCalls = toolRows.reduce((sum, row) => sum + row.calls, 0);
      const totalToolFailures = toolRows.reduce((sum, row) => sum + row.failures, 0);
      const totalConfirms = toolRows.reduce((sum, row) => sum + row.confirms, 0);
      const totalRequests = queryRows.reduce((sum, row) => sum + row.requests, 0);
      const totalFailures = queryRows.reduce((sum, row) => sum + row.failures, 0);
      const totalTokens = usageRows.reduce((sum, row) => sum + row.inputTokens + row.outputTokens, 0);
      const weightedDuration = queryRows.reduce((sum, row) => sum + row.avgDurationMs * row.requests, 0);
      return {
        days,
        from: from.toISOString(),
        totals: {
          requests: totalRequests,
          failures: totalFailures,
          failureRate: totalRequests ? Number((totalFailures / totalRequests).toFixed(4)) : 0,
          avgDurationMs: totalRequests ? Math.round(weightedDuration / totalRequests) : 0,
          toolCalls: totalCalls,
          toolFailures: totalToolFailures,
          toolFailureRate: totalCalls ? Number((totalToolFailures / totalCalls).toFixed(4)) : 0,
          confirmRequests: totalConfirms,
          tokens: totalTokens,
          costMicros,
        },
        byTool: toolRows.map(row => ({
          toolName: row.toolName, source: row.source, channels: row.channels ?? [], calls: row.calls, failures: row.failures,
          failureRate: row.calls ? Number((row.failures / row.calls).toFixed(4)) : 0,
          confirmRequests: row.confirms, avgDurationMs: row.avgDurationMs,
        })),
        byChannel: channelRows.map(row => ({
          channel: row.channel, calls: row.calls, failures: row.failures,
          failureRate: row.calls ? Number((row.failures / row.calls).toFixed(4)) : 0,
        })),
        byUser,
        recentFailures: failureRows.map(row => ({
          id: row.id, toolName: row.toolName, source: row.source, channel: row.channel,
          apiTokenId: row.apiTokenId, status: row.status,
          durationMs: row.durationMs, userId: row.userId,
          loginName: accountMap.get(row.userId)?.loginName ?? '',
          displayName: accountMap.get(row.userId)?.displayName ?? '',
          argsPreview: scrub(JSON.stringify(row.args ?? {})).slice(0, 200),
          resultSummary: scrub(String((row.result as { summary?: unknown } | null)?.summary ?? '')).slice(0, 200),
          createdAt: row.createdAt.toISOString(),
        })),
      };
    });
  }

  private scopeActor<T>(actor: Principal, fn: (tx: Database) => Promise<T>): Promise<T> {
    return scope(actor, this.db, fn as (tx: Database) => Promise<unknown>) as Promise<T>;
  }
}

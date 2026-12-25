import { ForbiddenException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import { z } from 'zod';
import { PERMISSIONS as P } from '@nexus/shared';
import type { Database } from '../../db/client';
import { aiKnowledgeChunk, aiKnowledgeDoc } from '../../db/schema';
import { withTenant } from '../../db/tenant-tx';
import { AuditService } from '../platform/audit.service';
import { DATABASE } from '../platform/database.token';
import { t } from '../../common/i18n';
import { scrub } from './agent-model';

export const knowledgeDocSchema = z.object({
  title: z.string().trim().min(1).max(200),
  category: z.string().trim().min(1).max(60).default('general'),
  content: z.string().trim().min(10).max(20000),
  enabled: z.boolean().default(true),
}).strict();
export const knowledgeUpdateSchema = knowledgeDocSchema.partial().strict();

export interface KnowledgeHit {
  docId: string;
  title: string;
  category: string;
  chunkIndex: number;
  content: string;
  score: number;
}

const CHUNK_SIZE = 400;
const STOP_WORDS = new Set(['的', '了', '和', '是', '在', '有', '与', '及', '或', '我', '你', '他', '吗', '呢', '啊', '请', '查', '问', '一下', '怎么', '什么', '如何', 'the', 'a', 'an', 'of', 'to', 'in', 'for', 'and', 'or', 'is']);

export function splitChunks(content: string): string[] {
  const clean = content.replace(/\r\n/g, '\n').trim();
  const parts = clean.split(/\n+/).flatMap(p => p.length > CHUNK_SIZE
    ? p.match(new RegExp(`[\\s\\S]{1,${CHUNK_SIZE}}`, 'g')) ?? [] : [p]);
  const chunks: string[] = [];
  for (const part of parts) {
    const text = part.trim();
    if (text) chunks.push(text.length > CHUNK_SIZE ? text.slice(0, CHUNK_SIZE) : text);
  }
  return chunks;
}

export function tokenize(text: string): string[] {
  const lower = scrub(text).toLowerCase();
  const tokens: string[] = [];
  for (const word of lower.match(/[a-z0-9_]+/g) ?? []) {
    if (word.length >= 2 && !STOP_WORDS.has(word)) tokens.push(word);
  }
  const cjk = lower.match(/[一-鿿]+/g) ?? [];
  for (const segment of cjk) {
    for (let i = 0; i < segment.length - 1; i++) {
      const bi = segment.slice(i, i + 2);
      if (!STOP_WORDS.has(bi)) tokens.push(bi);
    }
    if (segment.length === 1 && !STOP_WORDS.has(segment)) tokens.push(segment);
  }
  return tokens;
}

export function rankChunks<T extends { title: string; category: string; content: string }>(
  question: string, items: T[], limit = 5,
): (T & { score: number })[] {
  const queryTokens = [...new Set(tokenize(question))];
  if (!queryTokens.length || !items.length) return [];
  const scored = items.map(item => {
    const bodyTokens = tokenize(item.content);
    const titleTokens = new Set(tokenize(`${item.title} ${item.category}`));
    const counts = new Map<string, number>();
    for (const token of bodyTokens) counts.set(token, (counts.get(token) ?? 0) + 1);
    let score = 0;
    let matched = 0;
    for (const token of queryTokens) {
      const tf = counts.get(token) ?? 0;
      if (tf > 0) {
        matched++;
        score += (1 + Math.log(tf)) * (titleTokens.has(token) ? 2 : 1);
      } else if (titleTokens.has(token)) {
        matched++;
        score += 2;
      }
    }
    const coverage = matched / queryTokens.length;
    return { item, score: score * coverage / Math.sqrt(Math.max(bodyTokens.length, 1) / 20 + 1) };
  }).filter(x => x.score > 0).sort((a, b) => b.score - a.score);
  return scored.slice(0, limit).map(x => ({ ...x.item, score: Number(x.score.toFixed(4)) }));
}

export async function searchKnowledge(tx: Database, tenantId: string, question: string, limit = 5): Promise<KnowledgeHit[]> {
  const rows = await tx.select({
    docId: aiKnowledgeDoc.id, title: aiKnowledgeDoc.title, category: aiKnowledgeDoc.category,
    chunkIndex: aiKnowledgeChunk.chunkIndex, content: aiKnowledgeChunk.content,
  }).from(aiKnowledgeChunk)
    .innerJoin(aiKnowledgeDoc, and(eq(aiKnowledgeDoc.id, aiKnowledgeChunk.docId), eq(aiKnowledgeDoc.tenantId, tenantId)))
    .where(and(eq(aiKnowledgeChunk.tenantId, tenantId), eq(aiKnowledgeDoc.enabled, true)))
    .limit(500);
  return rankChunks(question, rows, Math.min(Math.max(limit, 1), 10)).map(x => ({
    ...x, content: scrub(x.content).slice(0, 600),
  }));
}

@Injectable()
export class AiKnowledgeService {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    private readonly audit: AuditService,
  ) {}

  private scoped<T>(actor: { tenantId: string; userId: string; permissions: string[] }, fn: (tx: Database) => Promise<T>) {
    return withTenant(this.db, actor.tenantId, async tx => {
      await tx.execute(sql`select set_config('app.user_id', ${actor.userId}, true)`);
      if (!actor.permissions.includes(P.AI_CONFIG_MANAGE)) throw new ForbiddenException(t('ai.answer.noToolPermission'));
      return fn(tx);
    });
  }

  async list(actor: { tenantId: string; userId: string; permissions: string[] }, page: number, size: number) {
    return this.scoped(actor, async tx => {
      const where = eq(aiKnowledgeDoc.tenantId, actor.tenantId);
      const [count] = await tx.select({ n: sql<number>`count(*)::int` }).from(aiKnowledgeDoc).where(where);
      const docs = await tx.select({
        id: aiKnowledgeDoc.id, title: aiKnowledgeDoc.title, category: aiKnowledgeDoc.category,
        enabled: aiKnowledgeDoc.enabled, updatedAt: aiKnowledgeDoc.updatedAt,
      }).from(aiKnowledgeDoc).where(where).orderBy(desc(aiKnowledgeDoc.updatedAt), desc(aiKnowledgeDoc.id))
        .limit(size).offset((page - 1) * size);
      const counts = docs.length ? await tx.select({ docId: aiKnowledgeChunk.docId, n: sql<number>`count(*)::int` })
        .from(aiKnowledgeChunk).where(and(eq(aiKnowledgeChunk.tenantId, actor.tenantId), inArray(aiKnowledgeChunk.docId, docs.map(d => d.id))))
        .groupBy(aiKnowledgeChunk.docId) : [];
      const chunkCount = new Map(counts.map(c => [c.docId, c.n]));
      const items = docs.map(d => ({ ...d, chunks: chunkCount.get(d.id) ?? 0 }));
      return { items: items.map(i => ({ ...i, updatedAt: i.updatedAt.toISOString() })), total: count.n, page, size };
    });
  }

  private async writeChunks(tx: Database, tenantId: string, userId: string, docId: string, content: string) {
    await tx.delete(aiKnowledgeChunk).where(and(eq(aiKnowledgeChunk.tenantId, tenantId), eq(aiKnowledgeChunk.docId, docId)));
    const chunks = splitChunks(content);
    for (let i = 0; i < chunks.length; i++) {
      await tx.insert(aiKnowledgeChunk).values({
        tenantId, userId, docId, chunkIndex: i, content: chunks[i], tokens: tokenize(chunks[i]).length,
      });
    }
    return chunks.length;
  }

  async create(actor: { tenantId: string; userId: string; permissions: string[] }, input: z.infer<typeof knowledgeDocSchema>) {
    const id = crypto.randomUUID();
    return this.scoped(actor, async tx => {
      await tx.insert(aiKnowledgeDoc).values({
        id, tenantId: actor.tenantId, userId: actor.userId, createdBy: actor.userId,
        title: input.title, category: input.category, content: input.content, enabled: input.enabled,
      });
      const chunks = await this.writeChunks(tx, actor.tenantId, actor.userId, id, input.content);
      await this.audit.record(tx, {
        tenantId: actor.tenantId, userId: actor.userId, action: 'ai.knowledge.create',
        resourceType: 'ai_knowledge_doc', resourceId: id, payload: { title: input.title, category: input.category, chunks },
      });
      return { id, chunks };
    });
  }

  async update(actor: { tenantId: string; userId: string; permissions: string[] }, id: string, input: z.infer<typeof knowledgeUpdateSchema>) {
    return this.scoped(actor, async tx => {
      const [doc] = await tx.select().from(aiKnowledgeDoc)
        .where(and(eq(aiKnowledgeDoc.tenantId, actor.tenantId), eq(aiKnowledgeDoc.id, id))).limit(1);
      if (!doc) throw new NotFoundException(t('ai.answer.notFound'));
      const content = input.content ?? doc.content;
      await tx.update(aiKnowledgeDoc).set({
        title: input.title ?? doc.title, category: input.category ?? doc.category,
        content, enabled: input.enabled ?? doc.enabled, updatedAt: new Date(),
      }).where(and(eq(aiKnowledgeDoc.tenantId, actor.tenantId), eq(aiKnowledgeDoc.id, id)));
      const chunks = input.content === undefined ? null : await this.writeChunks(tx, actor.tenantId, actor.userId, id, content);
      await this.audit.record(tx, {
        tenantId: actor.tenantId, userId: actor.userId, action: 'ai.knowledge.update',
        resourceType: 'ai_knowledge_doc', resourceId: id, payload: { chunks },
      });
      return { id, chunks };
    });
  }

  async remove(actor: { tenantId: string; userId: string; permissions: string[] }, id: string) {
    return this.scoped(actor, async tx => {
      const [deleted] = await tx.delete(aiKnowledgeDoc)
        .where(and(eq(aiKnowledgeDoc.tenantId, actor.tenantId), eq(aiKnowledgeDoc.id, id))).returning();
      if (!deleted) throw new NotFoundException(t('ai.answer.notFound'));
      await this.audit.record(tx, {
        tenantId: actor.tenantId, userId: actor.userId, action: 'ai.knowledge.delete',
        resourceType: 'ai_knowledge_doc', resourceId: id, payload: { title: deleted.title },
      });
      return { ok: true };
    });
  }

  async search(actor: { tenantId: string; userId: string }, question: string, limit = 5) {
    return withTenant(this.db, actor.tenantId, tx => searchKnowledge(tx, actor.tenantId, question, limit));
  }
}

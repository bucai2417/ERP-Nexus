import { BadRequestException, ForbiddenException, Inject, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { and, desc, eq, gt, inArray, isNotNull, isNull, lte, or, sql } from 'drizzle-orm';
import { createHash, randomUUID } from 'node:crypto';
import { z } from 'zod';
import { PERMISSIONS as P } from '@nexus/shared';
import type { Database } from '../../../db/client';
import {
  aiEmbeddingProvider, aiKbChunk, aiKbDocument, aiKbDocumentVersion, aiKbSpace, aiKbSyncLog, tenant,
  type RagCitation,
} from '../../../db/schema';
import { withTenant } from '../../../db/tenant-tx';
import { config } from '../../../config';
import { t } from '../../../common/i18n';
import { decryptSecrets } from '../../../common/secret-box';
import { AuditService } from '../../platform/audit.service';
import { DATABASE } from '../../platform/database.token';
import { scrub } from '../agent-model';
import { assertSafeEndpoint } from '../config.service';
import { chunkDocument, tokenize } from './chunker';
import {
  BUILTIN_FINGERPRINT, PGVECTOR_DIM, bm25Score, cosineSimilarity, localEmbed, reciprocalRankFusion,
} from './embedding';
import {
  builtinEmbeddingConfig, EmbeddingProviderService, openAiEmbeddingFingerprint, type EmbeddingConfig,
} from './embedding-provider.service';
import { deleteKbFile, readKbFile, saveKbFile } from './file-store';
import { isSafeLocalModelId, localModelEmbeddingFingerprint } from './local-embedding';
import { MAX_UPLOAD_BYTES, parseDocument } from './parsers';
import { fetchUrlDocument } from './url-fetch';
import { VectorStore } from './vector-store';

type KbSpaceRow = typeof aiKbSpace.$inferSelect;
type KbDocRow = typeof aiKbDocument.$inferSelect;

const QUERY_EMBED_CACHE_TTL_MS = 5 * 60 * 1000;
const QUERY_EMBED_CACHE_MAX = 200;

const qaPairSchema = z.object({
  question: z.string().trim().min(1).max(500),
  answer: z.string().trim().min(1).max(4000),
  variants: z.array(z.string().trim().min(1).max(500)).max(10).optional(),
}).strict();

const tagsSchema = z.array(z.string().trim().min(1).max(40)).max(20);
const aclSchema = z.array(z.string().trim().min(1).max(100)).max(50);
const sourceTypeEnum = z.enum(['text', 'markdown', 'csv', 'html', 'pdf', 'docx', 'xlsx', 'pptx']);

export const kbSpaceSchema = z.object({
  name: z.string().trim().min(1).max(120),
  description: z.string().trim().max(1000).optional(),
  chunkSize: z.number().int().min(200).max(2000).optional(),
  chunkOverlap: z.number().int().min(0).max(200).optional(),
  embeddingProviderId: z.string().uuid().nullable().optional(),
  acl: aclSchema.default([]),
  enabled: z.boolean().default(true),
}).strict();

const kbDocumentBase = z.object({
  spaceId: z.string().uuid(),
  title: z.string().trim().min(1).max(200),
  category: z.string().trim().min(1).max(60).default('general'),
  kind: z.enum(['doc', 'qa']).default('doc'),
  content: z.string().trim().min(10).max(400000).optional(),
  qa: z.array(qaPairSchema).min(1).max(100).optional(),
  tags: tagsSchema.default([]),
  externalId: z.string().trim().min(1).max(200).optional(),
  sourceType: sourceTypeEnum.default('text'),
  sourceName: z.string().trim().max(260).optional(),
  acl: aclSchema.default([]),
  enabled: z.boolean().default(true),
  effectiveFrom: z.string().datetime().nullable().optional(),
  effectiveTo: z.string().datetime().nullable().optional(),
  note: z.string().trim().max(200).optional(),
});

export const kbDocumentSchema = kbDocumentBase.strict().superRefine((value, ctx) => {
  if (value.kind === 'qa' && !value.qa?.length) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: '问答型文档至少需要一组问答', path: ['qa'] });
  }
  if (value.kind !== 'qa' && (!value.content || value.content.length < 10)) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: '文档内容至少需要 10 个字符', path: ['content'] });
  }
});

export const kbDocumentUpdateSchema = kbDocumentBase.omit({ spaceId: true }).partial().extend({
  syncIntervalMinutes: z.number().int().min(0).max(10080).optional(),
}).strict();

export const kbUrlSchema = z.object({
  spaceId: z.string().uuid(),
  sourceUrl: z.string().trim().min(1).max(1000),
  title: z.string().trim().min(1).max(200).optional(),
  category: z.string().trim().min(1).max(60).optional(),
  tags: tagsSchema.optional(),
  acl: aclSchema.optional(),
  enabled: z.boolean().optional(),
  syncIntervalMinutes: z.number().int().min(0).max(10080).optional(),
}).strict();

export const kbImportItemSchema = z.object({
  externalId: z.string().trim().min(1).max(200).optional(),
  title: z.string().trim().min(1).max(200),
  category: z.string().trim().min(1).max(60).optional(),
  kind: z.enum(['doc', 'qa']).optional(),
  content: z.string().trim().min(10).max(400000).optional(),
  qa: z.array(qaPairSchema).min(1).max(100).optional(),
  tags: tagsSchema.optional(),
  sourceType: sourceTypeEnum.optional(),
  sourceName: z.string().trim().max(260).optional(),
  acl: aclSchema.optional(),
  enabled: z.boolean().optional(),
  note: z.string().trim().max(200).optional(),
}).strict();

export const kbImportSchema = z.object({
  spaceId: z.string().uuid(),
  format: z.enum(['json', 'csv', 'auto']).default('auto'),
  items: z.array(kbImportItemSchema).max(200).optional(),
  text: z.string().max(2_000_000).optional(),
}).strict();

export const kbBatchSchema = z.object({
  action: z.enum(['delete', 'enable', 'disable', 'reindex', 'move', 'tags']),
  ids: z.array(z.string().uuid()).min(1).max(100),
  spaceId: z.string().uuid().optional(),
  tags: tagsSchema.optional(),
  tagAction: z.enum(['add', 'remove', 'set']).optional(),
}).strict();

export interface RagActor {
  tenantId: string;
  userId: string;
  permissions: string[];
  roles?: string[];
  orgUnitId?: string | null;
  orgUnitIds?: string[];
}

export interface RagSearchOptions {
  spaceIds?: string[];
  limit?: number;
  minScore?: number;
  minCoverage?: number;
  expandNeighbors?: boolean;
  mode?: 'hybrid' | 'keyword' | 'vector';
}

export interface RagHit extends RagCitation {
  spaceId: string;
  bm25: number;
  vector: number;
  rrf: number;
  coverage: number;
  /** 完整分块内容（已脱敏、限长），仅用于构建回答证据，不随引用列表落库。 */
  content: string;
}

export interface RagSearchResult {
  hits: RagHit[];
  insufficient: boolean;
  candidates: number;
  coverage: number;
}

export interface ExternalDocumentInput {
  spaceId: string;
  externalId: string;
  title: string;
  category: string;
  content: string;
  tags?: string[];
  acl?: string[];
  enabled?: boolean;
  sourceType?: string;
  sourceName?: string | null;
  sourceUrl?: string | null;
  metadata?: Record<string, unknown>;
  note?: string;
}

export interface ExternalDocumentResult {
  id: string;
  status: 'CREATED' | 'UPDATED' | 'UNCHANGED' | 'SKIPPED';
  version: number;
  chunks: number;
}

interface QaPair {
  question: string;
  answer: string;
  variants?: string[];
}

interface PreparedChunk {
  chunkIndex: number;
  heading: string | null;
  content: string;
  tokens: number;
  embedding: number[];
  embeddingModel: string;
}

interface VersionSnapshot {
  title: string;
  category: string;
  content: string;
  sourceType: string;
  sourceName: string | null;
  sourceUrl: string | null;
  fileSize: number;
  acl: string[];
  metadata: Record<string, unknown>;
  note?: string | null;
}

const INSUFFICIENT_COVERAGE = 0.35;
const MIN_VECTOR_SCORE = 0.12;
const MAX_CONTEXT_CHARS = 12000;
const EVIDENCE_BLOCK_CHARS = 2200;

function allowAcl(acl: string[], actor: RagActor): boolean {
  if (!acl.length) return true;
  const orgIds = [actor.orgUnitId, ...(actor.orgUnitIds ?? [])].filter((x): x is string => Boolean(x));
  const identities = new Set([actor.userId, ...(actor.roles ?? []), ...orgIds, 'ALL']);
  return acl.some(entry => identities.has(entry));
}

export function redactRagText(text: string): string {
  return scrub(text).slice(0, MAX_CONTEXT_CHARS);
}

function sha256(text: string): string {
  return createHash('sha256').update(text).digest('hex');
}

function normalizeTags(tags: string[] | undefined): string[] {
  return [...new Set((tags ?? []).map(tag => tag.trim()).filter(Boolean))].slice(0, 20);
}

function sanitizeQa(qa: QaPair[]): QaPair[] {
  return qa.map(pair => ({
    question: pair.question.trim(),
    answer: pair.answer.trim(),
    ...(pair.variants?.length
      ? { variants: [...new Set(pair.variants.map(v => v.trim()).filter(Boolean))].slice(0, 10) }
      : {}),
  })).filter(pair => pair.question && pair.answer);
}

export function qaToMarkdown(qa: QaPair[]): string {
  return qa.map(pair => {
    const variants = pair.variants?.length ? `相似问法：${pair.variants.join('；')}\n` : '';
    return `## 问题：${pair.question}\n${variants}回答：${pair.answer}`;
  }).join('\n\n');
}

function sourceTypeFromExt(ext: string): z.infer<typeof sourceTypeEnum> {
  const map: Record<string, z.infer<typeof sourceTypeEnum>> = {
    pdf: 'pdf', docx: 'docx', xlsx: 'xlsx', pptx: 'pptx', html: 'html', htm: 'html',
    csv: 'csv', md: 'markdown', markdown: 'markdown', txt: 'text',
  };
  return map[ext] ?? 'text';
}

function mimeFromExt(ext: string): string {
  const map: Record<string, string> = {
    pdf: 'application/pdf',
    docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    html: 'text/html', htm: 'text/html', csv: 'text/csv', md: 'text/markdown', markdown: 'text/markdown', txt: 'text/plain',
  };
  return map[ext] ?? 'application/octet-stream';
}

function parseCsvRows(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') { cell += '"'; i++; } else inQuotes = false;
      } else {
        cell += ch;
      }
      continue;
    }
    if (ch === '"') { inQuotes = true; continue; }
    if (ch === ',') { row.push(cell); cell = ''; continue; }
    if (ch === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; continue; }
    if (ch === '\r') continue;
    cell += ch;
  }
  if (cell.length || row.length) { row.push(cell); rows.push(row); }
  return rows.filter(r => r.some(c => c.trim()));
}

function splitList(value: string): string[] {
  return value.split(/[|;；]/).map(item => item.trim()).filter(Boolean);
}

const CSV_HEADERS: Record<string, string> = {
  externalid: 'externalId', external_id: 'externalId', '外部id': 'externalId', '外部编号': 'externalId', '编号': 'externalId',
  title: 'title', '标题': 'title',
  category: 'category', '分类': 'category',
  kind: 'kind', '类型': 'kind',
  content: 'content', '内容': 'content',
  tags: 'tags', '标签': 'tags',
  sourcetype: 'sourceType', source_type: 'sourceType', '来源类型': 'sourceType',
  sourcename: 'sourceName', source_name: 'sourceName', '来源': 'sourceName',
  acl: 'acl', '权限': 'acl',
  enabled: 'enabled', '启用': 'enabled',
  note: 'note', '备注': 'note',
  question: 'question', '问题': 'question',
  answer: 'answer', '回答': 'answer',
  variants: 'variants', '相似问法': 'variants',
};

function parseCsvImportItems(text: string): z.infer<typeof kbImportItemSchema>[] {
  const rows = parseCsvRows(text);
  if (rows.length < 2) throw new BadRequestException('CSV 至少需要表头行和一行数据');
  const headers = rows[0].map(h => CSV_HEADERS[h.trim().toLowerCase()] ?? CSV_HEADERS[h.trim()] ?? h.trim());
  const items: z.infer<typeof kbImportItemSchema>[] = [];
  for (let i = 1; i < rows.length; i++) {
    const cells = rows[i];
    const raw: Record<string, unknown> = {};
    headers.forEach((header, idx) => {
      const value = (cells[idx] ?? '').trim();
      if (!value) return;
      if (header === 'tags' || header === 'acl' || header === 'variants') raw[header] = splitList(value);
      else if (header === 'enabled') raw.enabled = !['false', '0', '否', 'no', 'n'].includes(value.toLowerCase());
      else raw[header] = value;
    });
    const question = typeof raw.question === 'string' ? raw.question : '';
    const answer = typeof raw.answer === 'string' ? raw.answer : '';
    if (question && answer) {
      const variants = Array.isArray(raw.variants) ? raw.variants as string[] : undefined;
      raw.kind = 'qa';
      raw.qa = [{ question, answer, ...(variants?.length ? { variants } : {}) }];
      if (!raw.title) raw.title = question.slice(0, 200);
    }
    delete raw.question; delete raw.answer; delete raw.variants;
    if (raw.kind !== 'qa' && typeof raw.content === 'string' && raw.content.length < 10) {
      throw new BadRequestException(`CSV 第 ${i + 1} 行：内容至少需要 10 个字符`);
    }
    const parsed = kbImportItemSchema.safeParse(raw);
    if (!parsed.success) {
      throw new BadRequestException(`CSV 第 ${i + 1} 行数据不合法：${parsed.error.issues[0]?.message ?? ''}`);
    }
    items.push(parsed.data);
    if (items.length > 200) throw new BadRequestException('单次最多导入 200 条');
  }
  return items;
}

@Injectable()
export class RagKnowledgeService {
  private readonly embeddings: EmbeddingProviderService;
  private readonly vector: VectorStore;
  private readonly queryEmbeddingCache = new Map<string, { vector: number[]; expiresAt: number }>();

  constructor(
    @Inject(DATABASE) private readonly db: Database,
    private readonly audit: AuditService,
    @Optional() embeddings?: EmbeddingProviderService,
    @Optional() vectorStore?: VectorStore,
  ) {
    this.embeddings = embeddings ?? new EmbeddingProviderService(db, audit);
    this.vector = vectorStore ?? new VectorStore(db);
  }

  private async scoped<T>(actor: RagActor, fn: (tx: Database) => Promise<T>) {
    return withTenant(this.db, actor.tenantId, async tx => {
      await tx.execute(sql`select set_config('app.user_id', ${actor.userId}, true)`);
      return fn(tx);
    });
  }

  private cachedQueryVector(key: string): number[] | null {
    const hit = this.queryEmbeddingCache.get(key);
    if (!hit) return null;
    if (hit.expiresAt <= Date.now()) {
      this.queryEmbeddingCache.delete(key);
      return null;
    }
    return hit.vector;
  }

  private rememberQueryVector(key: string, vector: number[] | null | undefined): void {
    if (!vector?.length) return;
    if (this.queryEmbeddingCache.size >= QUERY_EMBED_CACHE_MAX) {
      const oldest = this.queryEmbeddingCache.keys().next().value;
      if (oldest !== undefined) this.queryEmbeddingCache.delete(oldest);
    }
    this.queryEmbeddingCache.set(key, { vector, expiresAt: Date.now() + QUERY_EMBED_CACHE_TTL_MS });
  }

  private async assertManager(actor: RagActor) {
    if (!actor.permissions.includes(P.AI_CONFIG_MANAGE)) {
      throw new ForbiddenException(t('ai.answer.noToolPermission'));
    }
  }

  private async assertReader(actor: RagActor) {
    if (!actor.permissions.includes(P.AI_KNOWLEDGE_USE) && !actor.permissions.includes(P.AI_ASSISTANT_USE)) {
      throw new ForbiddenException(t('ai.answer.noToolPermission'));
    }
  }

  private async assertSpaceAccess(tx: Database, actor: RagActor, spaceId: string, manage: boolean) {
    const [space] = await tx.select().from(aiKbSpace)
      .where(and(eq(aiKbSpace.tenantId, actor.tenantId), eq(aiKbSpace.id, spaceId))).limit(1);
    if (!space) throw new NotFoundException(t('ai.answer.notFound'));
    if (manage) {
      await this.assertManager(actor);
    } else if (!allowAcl(space.acl ?? [], actor)) {
      throw new ForbiddenException(t('ai.answer.noToolPermission'));
    }
    return space;
  }

  private async loadSpace(actor: RagActor, spaceId: string): Promise<KbSpaceRow> {
    return this.scoped(actor, async tx => {
      const [space] = await tx.select().from(aiKbSpace)
        .where(and(eq(aiKbSpace.tenantId, actor.tenantId), eq(aiKbSpace.id, spaceId))).limit(1);
      if (!space) throw new NotFoundException(t('ai.answer.notFound'));
      return space;
    });
  }

  private async loadDoc(actor: RagActor, id: string): Promise<KbDocRow> {
    return this.scoped(actor, async tx => {
      const [doc] = await tx.select().from(aiKbDocument)
        .where(and(eq(aiKbDocument.tenantId, actor.tenantId), eq(aiKbDocument.id, id))).limit(1);
      if (!doc) throw new NotFoundException(t('ai.answer.notFound'));
      return doc;
    });
  }

  private async assertDocReadable(actor: RagActor, tx: Database, doc: KbDocRow) {
    if (actor.permissions.includes(P.AI_CONFIG_MANAGE)) return;
    await this.assertReader(actor);
    await this.assertSpaceAccess(tx, actor, doc.spaceId, false);
    if (!allowAcl(doc.acl ?? [], actor)) throw new ForbiddenException(t('ai.answer.noToolPermission'));
  }

  private async log(
    tx: Database, actor: RagActor, spaceId: string, docId: string | null, action: string,
    detail: Record<string, unknown>, status = 'SUCCESS',
  ) {
    await tx.insert(aiKbSyncLog).values({
      tenantId: actor.tenantId, spaceId, docId, action, status, detail, createdBy: actor.userId,
    });
  }

  private async resolveSpaceEmbeddingInput(actor: RagActor, providerId: string | null | undefined): Promise<{
    provider: string; providerId: string | null; model: string; dim: number; fingerprint: string;
  }> {
    if (!providerId) {
      return {
        provider: 'builtin', providerId: null, model: 'local_hash', dim: 384, fingerprint: BUILTIN_FINGERPRINT,
      };
    }
    const row = await this.scoped(actor, async tx => {
      const [found] = await tx.select().from(aiEmbeddingProvider)
        .where(and(eq(aiEmbeddingProvider.tenantId, actor.tenantId), eq(aiEmbeddingProvider.id, providerId))).limit(1);
      return found ?? null;
    });
    if (!row || !row.enabled) throw new BadRequestException(t('ai.embedding.unavailable'));
    if (row.providerType === 'local') {
      if (!isSafeLocalModelId(row.model)) throw new BadRequestException(t('ai.embedding.localModelInvalid'));
      return {
        provider: 'local', providerId: row.id, model: row.model, dim: row.dim,
        fingerprint: localModelEmbeddingFingerprint(row.id, row.model, row.dim),
      };
    }
    return {
      provider: 'openai', providerId: row.id, model: row.model, dim: row.dim,
      fingerprint: openAiEmbeddingFingerprint(row.id, row.model, row.dim),
    };
  }

  private async prepareChunks(
    space: KbSpaceRow, provider: EmbeddingConfig, title: string, category: string, content: string,
  ): Promise<PreparedChunk[]> {
    const chunks = chunkDocument(content, { size: space.chunkSize, overlap: space.chunkOverlap });
    const inputs = chunks.map(chunk => `${title} ${chunk.heading ?? ''} ${chunk.content}`);
    let vectors: number[][];
    try {
      vectors = await this.embeddings.embed(provider, inputs);
    } catch (error) {
      const message = scrub(error instanceof Error ? error.message : String(error)).slice(0, 200);
      throw new BadRequestException(`${t('ai.rag.embeddingFailed')}：${message}`);
    }
    return chunks.map((chunk, index) => ({
      chunkIndex: chunk.chunkIndex,
      heading: chunk.heading,
      content: `[${title}｜${category}｜${chunk.heading ?? category}]\n${chunk.content}`,
      tokens: chunk.tokens,
      embedding: vectors[index] ?? [],
      embeddingModel: provider.fingerprint,
    }));
  }

  private async insertChunks(
    tx: Database, actor: RagActor, spaceId: string, docId: string, version: number,
    prepared: PreparedChunk[], provider?: EmbeddingConfig,
  ) {
    const rows = prepared.map(chunk => ({
      id: randomUUID(),
      tenantId: actor.tenantId, spaceId, docId, userId: actor.userId, version,
      chunkIndex: chunk.chunkIndex, heading: chunk.heading, content: chunk.content,
      tokens: chunk.tokens, embedding: chunk.embedding, embeddingModel: chunk.embeddingModel,
    }));
    for (let i = 0; i < rows.length; i += 50) {
      await tx.insert(aiKbChunk).values(rows.slice(i, i + 50));
    }
    await this.vector.upsert(tx, rows.map(row => ({
      chunkId: row.id, tenantId: row.tenantId, spaceId, docId, version,
      dim: row.embedding.length, modelFp: row.embeddingModel, embedding: row.embedding,
    })));
    if (provider) {
      await tx.update(aiKbSpace).set({
        embeddingModel: provider.model, embeddingDim: provider.dim, embeddingFingerprint: provider.fingerprint,
      }).where(eq(aiKbSpace.id, spaceId));
    }
    return rows.length;
  }

  private async insertVersionRow(
    tx: Database, actor: RagActor, docId: string, version: number, snapshot: VersionSnapshot,
  ) {
    await tx.insert(aiKbDocumentVersion).values({
      tenantId: actor.tenantId, docId, userId: actor.userId, version,
      title: snapshot.title, category: snapshot.category, content: snapshot.content,
      sourceType: snapshot.sourceType, sourceName: snapshot.sourceName ?? null,
      sourceUrl: snapshot.sourceUrl ?? null, fileSize: snapshot.fileSize,
      acl: snapshot.acl, metadata: snapshot.metadata, note: snapshot.note ?? null,
      createdBy: actor.userId,
    });
  }

  async spaces(actor: RagActor) {
    await this.assertReader(actor);
    return this.scoped(actor, async tx => {
      const rows = await tx.select().from(aiKbSpace)
        .where(eq(aiKbSpace.tenantId, actor.tenantId)).orderBy(desc(aiKbSpace.updatedAt));
      const visible = rows.filter(s => actor.permissions.includes(P.AI_CONFIG_MANAGE) || allowAcl(s.acl ?? [], actor));
      const counts = visible.length ? await tx.select({ spaceId: aiKbDocument.spaceId, n: sql<number>`count(*)::int` })
        .from(aiKbDocument)
        .where(and(eq(aiKbDocument.tenantId, actor.tenantId), inArray(aiKbDocument.spaceId, visible.map(s => s.id)), eq(aiKbDocument.enabled, true)))
        .groupBy(aiKbDocument.spaceId) : [];
      const map = new Map(counts.map(c => [c.spaceId, c.n]));
      const chunkModels = visible.length ? await tx.select({
        spaceId: aiKbChunk.spaceId, model: aiKbChunk.embeddingModel, n: sql<number>`count(*)::int`,
      }).from(aiKbChunk)
        .where(and(eq(aiKbChunk.tenantId, actor.tenantId), inArray(aiKbChunk.spaceId, visible.map(s => s.id))))
        .groupBy(aiKbChunk.spaceId, aiKbChunk.embeddingModel) : [];
      const providerRows = await tx.select().from(aiEmbeddingProvider)
        .where(eq(aiEmbeddingProvider.tenantId, actor.tenantId));
      const providerMap = new Map(providerRows.map(p => [p.id, p]));
      return visible.map(s => {
        const remote = s.embeddingProvider === 'openai' || s.embeddingProvider === 'local';
        const provider = remote && s.embeddingProviderId ? providerMap.get(s.embeddingProviderId) : undefined;
        const expected = remote && provider
          ? (s.embeddingProvider === 'local'
            ? localModelEmbeddingFingerprint(provider.id, provider.model, provider.dim)
            : openAiEmbeddingFingerprint(provider.id, provider.model, provider.dim))
          : BUILTIN_FINGERPRINT;
        const staleChunks = chunkModels.some(c => c.spaceId === s.id && c.model !== expected);
        return {
          id: s.id, name: s.name, description: s.description, chunkSize: s.chunkSize,
          chunkOverlap: s.chunkOverlap, acl: s.acl, enabled: s.enabled, documents: map.get(s.id) ?? 0,
          embeddingProvider: s.embeddingProvider,
          embeddingProviderId: s.embeddingProviderId,
          embeddingModel: provider?.model ?? (s.embeddingProvider === 'builtin' ? 'local_hash' : s.embeddingModel),
          embeddingDim: provider?.dim ?? (s.embeddingProvider === 'builtin' ? 384 : s.embeddingDim),
          embeddingFingerprint: expected,
          reindexRequired: s.embeddingFingerprint !== expected || staleChunks,
          updatedAt: s.updatedAt.toISOString(),
        };
      });
    });
  }

  async createSpace(actor: RagActor, input: z.infer<typeof kbSpaceSchema>) {
    await this.assertManager(actor);
    const embedding = await this.resolveSpaceEmbeddingInput(actor, input.embeddingProviderId);
    return this.scoped(actor, async tx => {
      const [existing] = await tx.select({ id: aiKbSpace.id }).from(aiKbSpace)
        .where(and(eq(aiKbSpace.tenantId, actor.tenantId), eq(aiKbSpace.name, input.name))).limit(1);
      if (existing) throw new BadRequestException(t('ai.rag.spaceExists'));
      const [space] = await tx.insert(aiKbSpace).values({
        tenantId: actor.tenantId, name: input.name, description: input.description,
        chunkSize: input.chunkSize ?? 700, chunkOverlap: input.chunkOverlap ?? 80,
        embeddingProvider: embedding.provider, embeddingProviderId: embedding.providerId,
        embeddingModel: embedding.model, embeddingDim: embedding.dim, embeddingFingerprint: embedding.fingerprint,
        acl: input.acl, enabled: input.enabled, createdBy: actor.userId,
      }).returning();
      await this.audit.record(tx, {
        tenantId: actor.tenantId, userId: actor.userId, action: 'ai.rag.space.create',
        resourceType: 'ai_kb_space', resourceId: space.id, payload: { name: input.name, acl: input.acl },
      });
      return { id: space.id, name: space.name };
    });
  }

  async updateSpace(actor: RagActor, id: string, input: Partial<z.infer<typeof kbSpaceSchema>>) {
    await this.assertManager(actor);
    const existing = await this.loadSpace(actor, id);
    const embeddingChanged = input.embeddingProviderId !== undefined
      && (input.embeddingProviderId ?? null) !== (existing.embeddingProviderId ?? null);
    let embedding = {
      provider: existing.embeddingProvider, providerId: existing.embeddingProviderId,
      model: existing.embeddingModel, dim: existing.embeddingDim, fingerprint: existing.embeddingFingerprint,
    };
    if (input.embeddingProviderId !== undefined) {
      embedding = await this.resolveSpaceEmbeddingInput(actor, input.embeddingProviderId);
    }
    const chunkChanged = (input.chunkSize !== undefined && input.chunkSize !== existing.chunkSize)
      || (input.chunkOverlap !== undefined && input.chunkOverlap !== existing.chunkOverlap);
    return this.scoped(actor, async tx => {
      const [updated] = await tx.update(aiKbSpace).set({
        name: input.name ?? existing.name, description: input.description ?? existing.description,
        chunkSize: input.chunkSize ?? existing.chunkSize, chunkOverlap: input.chunkOverlap ?? existing.chunkOverlap,
        embeddingProvider: embedding.provider, embeddingProviderId: embedding.providerId,
        embeddingModel: embedding.model, embeddingDim: embedding.dim, embeddingFingerprint: embedding.fingerprint,
        acl: input.acl ?? existing.acl, enabled: input.enabled ?? existing.enabled, updatedAt: new Date(),
      }).where(and(eq(aiKbSpace.tenantId, actor.tenantId), eq(aiKbSpace.id, id))).returning();
      if (!updated) throw new NotFoundException(t('ai.answer.notFound'));
      await this.audit.record(tx, {
        tenantId: actor.tenantId, userId: actor.userId, action: 'ai.rag.space.update',
        resourceType: 'ai_kb_space', resourceId: id,
        payload: { name: updated.name, enabled: updated.enabled, embeddingProvider: embedding.provider },
      });
      return { id: updated.id, name: updated.name, reindexRequired: embeddingChanged || chunkChanged };
    });
  }

  async removeSpace(actor: RagActor, id: string) {
    await this.assertManager(actor);
    const fileKeys = await this.scoped(actor, async tx => {
      const rows = await tx.select({ key: aiKbDocument.fileStorageKey }).from(aiKbDocument)
        .where(and(eq(aiKbDocument.tenantId, actor.tenantId), eq(aiKbDocument.spaceId, id)));
      return rows.map(row => row.key).filter((key): key is string => Boolean(key));
    });
    await this.vector.ensure();
    const result = await this.scoped(actor, async tx => {
      const [space] = await tx.delete(aiKbSpace)
        .where(and(eq(aiKbSpace.tenantId, actor.tenantId), eq(aiKbSpace.id, id))).returning();
      if (!space) throw new NotFoundException(t('ai.answer.notFound'));
      if (this.vector.isReady()) {
        try { await tx.execute(sql`delete from ai_kb_vector where tenant_id = ${actor.tenantId} and space_id = ${id}`); } catch { /* ignore */ }
      }
      await this.audit.record(tx, {
        tenantId: actor.tenantId, userId: actor.userId, action: 'ai.rag.space.delete',
        resourceType: 'ai_kb_space', resourceId: id, payload: { name: space.name },
      });
      return { ok: true };
    });
    for (const key of fileKeys) deleteKbFile(key);
    return result;
  }

  private async visibleDocs(tx: Database, actor: RagActor, spaceIds?: string[], includeDisabled = false) {
    const isManager = actor.permissions.includes(P.AI_CONFIG_MANAGE);
    const skipDisabled = includeDisabled && isManager;
    const rows = await tx.select({ doc: aiKbDocument, space: aiKbSpace }).from(aiKbDocument)
      .innerJoin(aiKbSpace, and(eq(aiKbSpace.id, aiKbDocument.spaceId), eq(aiKbSpace.tenantId, actor.tenantId)))
      .where(and(
        eq(aiKbDocument.tenantId, actor.tenantId),
        ...(skipDisabled ? [] : [eq(aiKbDocument.enabled, true), eq(aiKbSpace.enabled, true)]),
        ...(spaceIds?.length ? [inArray(aiKbDocument.spaceId, spaceIds)] : []),
      )).limit(4000);
    return rows.filter(row => {
      if (isManager) return true;
      return allowAcl(row.space.acl ?? [], actor) && allowAcl(row.doc.acl ?? [], actor)
        && (!row.doc.effectiveFrom || row.doc.effectiveFrom.getTime() <= Date.now())
        && (!row.doc.effectiveTo || row.doc.effectiveTo.getTime() >= Date.now());
    });
  }

  private mapDocItem(doc: KbDocRow) {
    const qa = Array.isArray(doc.metadata?.qa) ? doc.metadata.qa as unknown[] : [];
    return {
      id: doc.id, spaceId: doc.spaceId, title: doc.title, category: doc.category,
      kind: doc.kind, tags: doc.tags ?? [], externalId: doc.externalId ?? null,
      sourceType: doc.sourceType, sourceName: doc.sourceName, sourceUrl: doc.sourceUrl ?? null,
      fileSize: doc.fileSize, fileMime: doc.fileMime ?? null, status: doc.status,
      chunkCount: doc.chunkCount, activeVersion: doc.activeVersion, acl: doc.acl, enabled: doc.enabled,
      syncIntervalMinutes: doc.syncIntervalMinutes, lastSyncedAt: doc.lastSyncedAt?.toISOString() ?? null,
      nextSyncAt: doc.nextSyncAt?.toISOString() ?? null, lastSyncStatus: doc.lastSyncStatus ?? null,
      lastSyncError: doc.lastSyncError ?? null,
      effectiveFrom: doc.effectiveFrom?.toISOString() ?? null,
      effectiveTo: doc.effectiveTo?.toISOString() ?? null,
      updatedAt: doc.updatedAt.toISOString(), qaCount: qa.length,
    };
  }

  async documents(actor: RagActor, params: {
    spaceId?: string; page?: number; size?: number; keyword?: string;
    kind?: string; category?: string; tag?: string; source?: string;
  }) {
    await this.assertReader(actor);
    const page = Math.max(1, params.page ?? 1);
    const size = Math.min(100, Math.max(1, params.size ?? 20));
    return this.scoped(actor, async tx => {
      const visible = await this.visibleDocs(tx, actor, params.spaceId ? [params.spaceId] : undefined, true);
      const kw = params.keyword?.trim().toLowerCase();
      const filtered = visible.filter(row => {
        const doc = row.doc;
        if (params.kind && doc.kind !== params.kind) return false;
        if (params.category && doc.category !== params.category) return false;
        if (params.tag && !(doc.tags ?? []).includes(params.tag)) return false;
        if (params.source === 'external' && !doc.externalId) return false;
        if (params.source === 'local' && doc.externalId) return false;
        if (!kw) return true;
        const haystack = `${doc.title} ${doc.category} ${(doc.tags ?? []).join(' ')} ${doc.externalId ?? ''} ${doc.sourceName ?? ''}`.toLowerCase();
        return haystack.includes(kw);
      });
      const sorted = filtered.sort((a, b) => b.doc.updatedAt.getTime() - a.doc.updatedAt.getTime());
      const slice = sorted.slice((page - 1) * size, page * size);
      return {
        items: slice.map(({ doc }) => this.mapDocItem(doc)),
        total: sorted.length, page, size,
      };
    });
  }

  async documentDetail(actor: RagActor, id: string) {
    await this.assertReader(actor);
    return this.scoped(actor, async tx => {
      const [row] = await tx.select().from(aiKbDocument)
        .where(and(eq(aiKbDocument.tenantId, actor.tenantId), eq(aiKbDocument.id, id))).limit(1);
      if (!row) throw new NotFoundException(t('ai.answer.notFound'));
      await this.assertDocReadable(actor, tx, row);
      const chunks = await tx.select({
        id: aiKbChunk.id, chunkIndex: aiKbChunk.chunkIndex, heading: aiKbChunk.heading,
        content: aiKbChunk.content, tokens: aiKbChunk.tokens, version: aiKbChunk.version,
        embeddingModel: aiKbChunk.embeddingModel,
      }).from(aiKbChunk)
        .where(and(eq(aiKbChunk.tenantId, actor.tenantId), eq(aiKbChunk.docId, id), eq(aiKbChunk.version, row.activeVersion)))
        .orderBy(aiKbChunk.chunkIndex);
      const qa = Array.isArray(row.metadata?.qa) ? row.metadata.qa : null;
      return {
        id: row.id, spaceId: row.spaceId, title: row.title, category: row.category,
        kind: row.kind, tags: row.tags ?? [], externalId: row.externalId ?? null,
        sourceType: row.sourceType, sourceName: row.sourceName, sourceUrl: row.sourceUrl ?? null,
        fileSize: row.fileSize, fileMime: row.fileMime ?? null, hasFile: Boolean(row.fileStorageKey),
        content: row.content, status: row.status, activeVersion: row.activeVersion,
        acl: row.acl, enabled: row.enabled, chunkCount: row.chunkCount,
        syncIntervalMinutes: row.syncIntervalMinutes,
        lastSyncedAt: row.lastSyncedAt?.toISOString() ?? null,
        nextSyncAt: row.nextSyncAt?.toISOString() ?? null,
        lastSyncStatus: row.lastSyncStatus ?? null, lastSyncError: row.lastSyncError ?? null,
        qa,
        chunks: chunks.map(c => ({ ...c, content: redactRagText(c.content) })),
      };
    });
  }

  private async createDocumentPrepared(actor: RagActor, params: {
    spaceId: string; title: string; category: string; kind: string; tags: string[];
    externalId?: string | null; sourceType: string; sourceName?: string | null; sourceUrl?: string | null;
    fileSize: number; fileStorageKey?: string | null; fileMime?: string | null;
    content: string; metadata: Record<string, unknown>; acl: string[]; enabled: boolean;
    effectiveFrom?: Date | null; effectiveTo?: Date | null;
    syncIntervalMinutes?: number; lastSyncedAt?: Date | null; nextSyncAt?: Date | null;
    lastSyncStatus?: string | null; lastSyncError?: string | null; note?: string;
  }) {
    const space = await this.loadSpace(actor, params.spaceId);
    const provider = await this.embeddings.resolveForSpace(actor, space, true);
    if (!provider) throw new BadRequestException(t('ai.embedding.unavailable'));
    const prepared = await this.prepareChunks(space, provider, params.title, params.category, params.content);
    const hash = sha256(params.content);
    const id = randomUUID();
    await this.vector.ensure();
    await this.scoped(actor, async tx => {
      const [dup] = await tx.select({ id: aiKbDocument.id }).from(aiKbDocument)
        .where(and(eq(aiKbDocument.tenantId, actor.tenantId), eq(aiKbDocument.spaceId, params.spaceId), eq(aiKbDocument.contentHash, hash))).limit(1);
      if (dup) throw new BadRequestException(t('ai.rag.duplicateDoc'));
      if (params.externalId) {
        const [ext] = await tx.select({ id: aiKbDocument.id }).from(aiKbDocument)
          .where(and(eq(aiKbDocument.tenantId, actor.tenantId), eq(aiKbDocument.spaceId, params.spaceId), eq(aiKbDocument.externalId, params.externalId))).limit(1);
        if (ext) throw new BadRequestException(t('ai.rag.externalIdExists'));
      }
      await tx.insert(aiKbDocument).values({
        id, tenantId: actor.tenantId, spaceId: params.spaceId, userId: actor.userId,
        title: params.title, category: params.category, kind: params.kind, tags: params.tags,
        externalId: params.externalId ?? null, sourceType: params.sourceType, sourceName: params.sourceName ?? null,
        sourceUrl: params.sourceUrl ?? null, fileSize: params.fileSize,
        fileStorageKey: params.fileStorageKey ?? null, fileMime: params.fileMime ?? null,
        contentHash: hash, content: params.content, status: 'READY', chunkCount: prepared.length,
        activeVersion: 1, indexVersion: 1, syncIntervalMinutes: params.syncIntervalMinutes ?? 0,
        lastSyncedAt: params.lastSyncedAt ?? null, nextSyncAt: params.nextSyncAt ?? null,
        lastSyncStatus: params.lastSyncStatus ?? null, lastSyncError: params.lastSyncError ?? null,
        acl: params.acl, enabled: params.enabled, effectiveFrom: params.effectiveFrom ?? null,
        effectiveTo: params.effectiveTo ?? null, metadata: params.metadata, createdBy: actor.userId,
      });
      const count = await this.insertChunks(tx, actor, params.spaceId, id, 1, prepared, provider);
      await this.insertVersionRow(tx, actor, id, 1, {
        title: params.title, category: params.category, content: params.content, sourceType: params.sourceType,
        sourceName: params.sourceName ?? null, sourceUrl: params.sourceUrl ?? null, fileSize: params.fileSize,
        acl: params.acl, metadata: params.metadata, note: params.note,
      });
      await this.log(tx, actor, params.spaceId, id, params.kind === 'url' ? 'url_create' : params.kind === 'file' ? 'upload' : 'create', {
        chunks: count, hash, kind: params.kind, model: provider.fingerprint,
      });
      await this.audit.record(tx, {
        tenantId: actor.tenantId, userId: actor.userId, action: 'ai.rag.document.create',
        resourceType: 'ai_kb_document', resourceId: id,
        payload: { title: params.title, spaceId: params.spaceId, chunks: count, sourceType: params.sourceType, kind: params.kind },
      });
    });
    return { id, chunks: prepared.length, version: 1 };
  }

  async createDocument(actor: RagActor, input: z.infer<typeof kbDocumentSchema>) {
    await this.assertManager(actor);
    const kind = input.kind ?? 'doc';
    const qa = kind === 'qa' ? sanitizeQa(input.qa ?? []) : undefined;
    if (kind === 'qa' && !qa?.length) throw new BadRequestException('问答型文档至少需要一组问答');
    const content = kind === 'qa' ? qaToMarkdown(qa!) : input.content!;
    if (!content || content.length < 10) throw new BadRequestException('文档内容至少需要 10 个字符');
    const metadata: Record<string, unknown> = kind === 'qa' ? { qa } : {};
    return this.createDocumentPrepared(actor, {
      spaceId: input.spaceId, title: input.title, category: input.category ?? 'general', kind, tags: normalizeTags(input.tags),
      externalId: input.externalId ?? null, sourceType: input.sourceType ?? 'text', sourceName: input.sourceName ?? null,
      fileSize: Buffer.byteLength(content, 'utf8'), content, metadata, acl: input.acl ?? [], enabled: input.enabled ?? true,
      effectiveFrom: input.effectiveFrom ? new Date(input.effectiveFrom) : null,
      effectiveTo: input.effectiveTo ? new Date(input.effectiveTo) : null, note: input.note,
    });
  }

  async uploadDocument(actor: RagActor, input: {
    spaceId: string; fileName: string; mimeType?: string; buffer: Buffer;
    category?: string; acl?: string[]; tags?: string[]; title?: string;
  }) {
    await this.assertManager(actor);
    let parsed;
    try {
      parsed = parseDocument(input.buffer, input.fileName, input.mimeType);
    } catch (error) {
      throw new BadRequestException(error instanceof Error ? error.message : t('ai.rag.parseFailed'));
    }
    const ext = input.fileName.split('.').pop()?.toLowerCase() ?? 'text';
    const sourceType = sourceTypeFromExt(ext);
    const base = input.fileName.replace(/\.[^.]+$/, '').slice(0, 180) || '未命名文档';
    const storageKey = saveKbFile(actor.tenantId, input.buffer);
    try {
      const created = await this.createDocumentPrepared(actor, {
        spaceId: input.spaceId, title: input.title?.trim() || base, category: input.category ?? 'general',
        kind: 'file', tags: normalizeTags(input.tags), sourceType, sourceName: input.fileName.slice(0, 260),
        fileSize: input.buffer.length, fileStorageKey: storageKey, fileMime: input.mimeType ?? mimeFromExt(ext),
        content: parsed.text, metadata: { pageCount: parsed.pageCount ?? null, warnings: parsed.warnings },
        acl: input.acl ?? [], enabled: true,
      });
      return { ...created, warnings: parsed.warnings, pageCount: parsed.pageCount ?? null, kind: 'file' };
    } catch (error) {
      deleteKbFile(storageKey);
      throw error;
    }
  }

  async createUrlDocument(actor: RagActor, input: z.infer<typeof kbUrlSchema>) {
    await this.assertManager(actor);
    let fetched;
    try {
      fetched = await fetchUrlDocument(input.sourceUrl);
    } catch (error) {
      throw new BadRequestException(error instanceof Error ? error.message : t('ai.rag.fetchFailed'));
    }
    const interval = input.syncIntervalMinutes ?? 1440;
    const now = new Date();
    const nextSyncAt = interval > 0 ? new Date(now.getTime() + interval * 60000) : null;
    const title = (input.title?.trim() || fetched.title || input.sourceUrl).slice(0, 200);
    const created = await this.createDocumentPrepared(actor, {
      spaceId: input.spaceId, title, category: input.category ?? 'general', kind: 'url',
      tags: normalizeTags(input.tags), sourceType: fetched.contentType.includes('html') ? 'html' : 'text',
      sourceName: fetched.finalUrl.slice(0, 260), sourceUrl: input.sourceUrl,
      fileSize: Buffer.byteLength(fetched.text, 'utf8'), content: fetched.text,
      metadata: { finalUrl: fetched.finalUrl, contentType: fetched.contentType, fetchedAt: now.toISOString() },
      acl: input.acl ?? [], enabled: input.enabled ?? true, syncIntervalMinutes: interval,
      lastSyncedAt: now, nextSyncAt, lastSyncStatus: 'SYNCED', lastSyncError: null,
    });
    return { ...created, kind: 'url' };
  }

  async updateDocument(actor: RagActor, id: string, input: z.infer<typeof kbDocumentUpdateSchema>) {
    await this.assertManager(actor);
    const doc = await this.loadDoc(actor, id);
    const space = await this.loadSpace(actor, doc.spaceId);
    let content = doc.content;
    let metadata: Record<string, unknown> = doc.metadata ?? {};
    if (doc.kind === 'qa' && input.qa !== undefined) {
      const qa = sanitizeQa(input.qa);
      if (!qa.length) throw new BadRequestException('问答型文档至少需要一组问答');
      content = qaToMarkdown(qa);
      metadata = { ...metadata, qa };
    } else if (input.content !== undefined) {
      content = input.content;
    }
    const title = input.title ?? doc.title;
    const category = input.category ?? doc.category;
    const tags = input.tags !== undefined ? normalizeTags(input.tags) : (doc.tags ?? []);
    const acl = input.acl ?? doc.acl;
    const contentChanged = content !== doc.content;
    const needRebuild = contentChanged || title !== doc.title || category !== doc.category;
    let prepared: PreparedChunk[] | null = null;
    let provider: EmbeddingConfig | null = null;
    if (needRebuild) {
      provider = await this.embeddings.resolveForSpace(actor, space, true);
      if (!provider) throw new BadRequestException(t('ai.embedding.unavailable'));
      prepared = await this.prepareChunks(space, provider, title, category, content);
    }
    const nextVersion = contentChanged ? doc.activeVersion + 1 : doc.activeVersion;
    const hash = sha256(content);
    const syncIntervalMinutes = input.syncIntervalMinutes ?? doc.syncIntervalMinutes;
    const nextSyncAt = input.syncIntervalMinutes !== undefined
      ? (syncIntervalMinutes > 0 ? new Date(Date.now() + syncIntervalMinutes * 60000) : null)
      : doc.nextSyncAt;
    await this.vector.ensure();
    return this.scoped(actor, async tx => {
      const [fresh] = await tx.select().from(aiKbDocument)
        .where(and(eq(aiKbDocument.tenantId, actor.tenantId), eq(aiKbDocument.id, id))).limit(1);
      if (!fresh) throw new NotFoundException(t('ai.answer.notFound'));
      if (contentChanged) {
        const [dup] = await tx.select({ id: aiKbDocument.id }).from(aiKbDocument)
          .where(and(eq(aiKbDocument.tenantId, actor.tenantId), eq(aiKbDocument.spaceId, fresh.spaceId), eq(aiKbDocument.contentHash, hash))).limit(1);
        if (dup && dup.id !== id) throw new BadRequestException(t('ai.rag.duplicateDoc'));
        await tx.delete(aiKbChunk).where(and(
          eq(aiKbChunk.tenantId, actor.tenantId), eq(aiKbChunk.docId, id), sql`${aiKbChunk.version} < ${nextVersion}`,
        ));
        await this.vector.removeByDoc(tx, actor.tenantId, id);
        await this.insertChunks(tx, actor, fresh.spaceId, id, nextVersion, prepared!, provider ?? undefined);
        await this.insertVersionRow(tx, actor, id, nextVersion, {
          title, category, content, sourceType: fresh.sourceType, sourceName: fresh.sourceName,
          sourceUrl: fresh.sourceUrl, fileSize: Buffer.byteLength(content, 'utf8'), acl, metadata, note: input.note,
        });
      } else if (needRebuild) {
        await tx.delete(aiKbChunk).where(and(
          eq(aiKbChunk.tenantId, actor.tenantId), eq(aiKbChunk.docId, id), eq(aiKbChunk.version, nextVersion),
        ));
        await this.vector.removeByDoc(tx, actor.tenantId, id);
        await this.insertChunks(tx, actor, fresh.spaceId, id, nextVersion, prepared!, provider ?? undefined);
        await tx.update(aiKbDocumentVersion).set({ title, category, acl, metadata })
          .where(and(eq(aiKbDocumentVersion.tenantId, actor.tenantId), eq(aiKbDocumentVersion.docId, id), eq(aiKbDocumentVersion.version, nextVersion)));
      } else {
        await tx.update(aiKbDocumentVersion).set({ title, category, acl, metadata })
          .where(and(eq(aiKbDocumentVersion.tenantId, actor.tenantId), eq(aiKbDocumentVersion.docId, id), eq(aiKbDocumentVersion.version, nextVersion)));
      }
      const chunkCount = prepared ? prepared.length : fresh.chunkCount;
      await tx.update(aiKbDocument).set({
        title, category, tags, content, contentHash: hash, acl,
        enabled: input.enabled ?? fresh.enabled,
        effectiveFrom: input.effectiveFrom === undefined ? fresh.effectiveFrom : (input.effectiveFrom ? new Date(input.effectiveFrom) : null),
        effectiveTo: input.effectiveTo === undefined ? fresh.effectiveTo : (input.effectiveTo ? new Date(input.effectiveTo) : null),
        syncIntervalMinutes, nextSyncAt, metadata,
        activeVersion: nextVersion, indexVersion: contentChanged ? nextVersion : fresh.indexVersion,
        chunkCount, fileSize: contentChanged && fresh.kind !== 'file' ? Buffer.byteLength(content, 'utf8') : fresh.fileSize,
        updatedAt: new Date(),
      }).where(eq(aiKbDocument.id, id));
      await this.log(tx, actor, fresh.spaceId, id, 'update', { chunks: chunkCount, version: nextVersion, contentChanged });
      await this.audit.record(tx, {
        tenantId: actor.tenantId, userId: actor.userId, action: 'ai.rag.document.update',
        resourceType: 'ai_kb_document', resourceId: id,
        payload: { title, version: nextVersion, chunks: chunkCount, kind: fresh.kind },
      });
      return { id, chunks: chunkCount, version: nextVersion };
    });
  }

  async replaceDocumentFile(actor: RagActor, id: string, input: {
    fileName: string; mimeType?: string; buffer: Buffer;
  }) {
    await this.assertManager(actor);
    const doc = await this.loadDoc(actor, id);
    if (doc.kind !== 'file') throw new BadRequestException('仅文件型文档支持替换原文件');
    let parsed;
    try {
      parsed = parseDocument(input.buffer, input.fileName, input.mimeType);
    } catch (error) {
      throw new BadRequestException(error instanceof Error ? error.message : t('ai.rag.parseFailed'));
    }
    const ext = input.fileName.split('.').pop()?.toLowerCase() ?? 'text';
    const sourceType = sourceTypeFromExt(ext);
    const space = await this.loadSpace(actor, doc.spaceId);
    const contentChanged = parsed.text !== doc.content;
    const metadata = { ...(doc.metadata ?? {}), pageCount: parsed.pageCount ?? null, warnings: parsed.warnings };
    let prepared: PreparedChunk[] | null = null;
    let provider: EmbeddingConfig | null = null;
    if (contentChanged) {
      provider = await this.embeddings.resolveForSpace(actor, space, true);
      if (!provider) throw new BadRequestException(t('ai.embedding.unavailable'));
      prepared = await this.prepareChunks(space, provider, doc.title, doc.category, parsed.text);
    }
    const nextVersion = contentChanged ? doc.activeVersion + 1 : doc.activeVersion;
    const hash = sha256(parsed.text);
    const storageKey = saveKbFile(actor.tenantId, input.buffer);
    const oldKey = doc.fileStorageKey;
    await this.vector.ensure();
    try {
      await this.scoped(actor, async tx => {
        if (contentChanged) {
          await tx.delete(aiKbChunk).where(and(
            eq(aiKbChunk.tenantId, actor.tenantId), eq(aiKbChunk.docId, id), sql`${aiKbChunk.version} < ${nextVersion}`,
          ));
          await this.vector.removeByDoc(tx, actor.tenantId, id);
          await this.insertChunks(tx, actor, doc.spaceId, id, nextVersion, prepared!, provider ?? undefined);
          await this.insertVersionRow(tx, actor, id, nextVersion, {
            title: doc.title, category: doc.category, content: parsed.text, sourceType,
            sourceName: input.fileName.slice(0, 260), sourceUrl: doc.sourceUrl,
            fileSize: input.buffer.length, acl: doc.acl, metadata, note: '替换文件',
          });
        } else {
          await tx.update(aiKbDocumentVersion).set({ sourceType, sourceName: input.fileName.slice(0, 260), fileSize: input.buffer.length, metadata })
            .where(and(eq(aiKbDocumentVersion.tenantId, actor.tenantId), eq(aiKbDocumentVersion.docId, id), eq(aiKbDocumentVersion.version, nextVersion)));
        }
        await tx.update(aiKbDocument).set({
          content: parsed.text, contentHash: hash, sourceType, sourceName: input.fileName.slice(0, 260),
          fileSize: input.buffer.length, fileStorageKey: storageKey, fileMime: input.mimeType ?? mimeFromExt(ext),
          metadata, activeVersion: nextVersion, indexVersion: contentChanged ? nextVersion : doc.indexVersion,
          chunkCount: prepared ? prepared.length : doc.chunkCount, updatedAt: new Date(),
        }).where(eq(aiKbDocument.id, id));
        await this.log(tx, actor, doc.spaceId, id, 'file_replace', {
          version: nextVersion, contentChanged, size: input.buffer.length,
        });
        await this.audit.record(tx, {
          tenantId: actor.tenantId, userId: actor.userId, action: 'ai.rag.document.file.replace',
          resourceType: 'ai_kb_document', resourceId: id,
          payload: { fileName: input.fileName, version: nextVersion, contentChanged },
        });
      });
    } catch (error) {
      deleteKbFile(storageKey);
      throw error;
    }
    if (oldKey && oldKey !== storageKey) deleteKbFile(oldKey);
    return {
      id, chunks: prepared ? prepared.length : doc.chunkCount, version: nextVersion,
      warnings: parsed.warnings, pageCount: parsed.pageCount ?? null,
    };
  }

  async downloadDocumentFile(actor: RagActor, id: string) {
    await this.assertReader(actor);
    const doc = await this.scoped(actor, async tx => {
      const [row] = await tx.select().from(aiKbDocument)
        .where(and(eq(aiKbDocument.tenantId, actor.tenantId), eq(aiKbDocument.id, id))).limit(1);
      if (!row) throw new NotFoundException(t('ai.answer.notFound'));
      await this.assertDocReadable(actor, tx, row);
      return row;
    });
    if (!doc.fileStorageKey) throw new NotFoundException(t('ai.rag.fileMissing'));
    const buffer = readKbFile(doc.fileStorageKey);
    if (!buffer) throw new NotFoundException(t('ai.rag.fileMissing'));
    return {
      fileName: doc.sourceName ?? doc.title,
      mimeType: doc.fileMime ?? 'application/octet-stream',
      size: buffer.length,
      contentBase64: buffer.toString('base64'),
    };
  }

  async removeDocument(actor: RagActor, id: string) {
    await this.assertManager(actor);
    const doc = await this.loadDoc(actor, id);
    await this.vector.ensure();
    await this.scoped(actor, async tx => {
      await this.vector.removeByDoc(tx, actor.tenantId, id);
      const [deleted] = await tx.delete(aiKbDocument)
        .where(and(eq(aiKbDocument.tenantId, actor.tenantId), eq(aiKbDocument.id, id))).returning();
      if (!deleted) throw new NotFoundException(t('ai.answer.notFound'));
      await this.log(tx, actor, deleted.spaceId, id, 'delete', { title: deleted.title });
      await this.audit.record(tx, {
        tenantId: actor.tenantId, userId: actor.userId, action: 'ai.rag.document.delete',
        resourceType: 'ai_kb_document', resourceId: id, payload: { title: deleted.title },
      });
    });
    deleteKbFile(doc.fileStorageKey);
    return { ok: true };
  }

  async documentVersions(actor: RagActor, id: string) {
    await this.assertReader(actor);
    return this.scoped(actor, async tx => {
      const [doc] = await tx.select().from(aiKbDocument)
        .where(and(eq(aiKbDocument.tenantId, actor.tenantId), eq(aiKbDocument.id, id))).limit(1);
      if (!doc) throw new NotFoundException(t('ai.answer.notFound'));
      await this.assertDocReadable(actor, tx, doc);
      const rows = await tx.select().from(aiKbDocumentVersion)
        .where(and(eq(aiKbDocumentVersion.tenantId, actor.tenantId), eq(aiKbDocumentVersion.docId, id)))
        .orderBy(desc(aiKbDocumentVersion.version));
      return rows.map(row => ({
        id: row.id, docId: row.docId, version: row.version, title: row.title, category: row.category,
        sourceType: row.sourceType, sourceName: row.sourceName, sourceUrl: row.sourceUrl,
        fileSize: row.fileSize, note: row.note, createdBy: row.createdBy,
        createdAt: row.createdAt.toISOString(), active: row.version === doc.activeVersion,
        contentLength: row.content.length,
      }));
    });
  }

  async documentVersionDetail(actor: RagActor, id: string, version: number) {
    await this.assertReader(actor);
    return this.scoped(actor, async tx => {
      const [doc] = await tx.select().from(aiKbDocument)
        .where(and(eq(aiKbDocument.tenantId, actor.tenantId), eq(aiKbDocument.id, id))).limit(1);
      if (!doc) throw new NotFoundException(t('ai.answer.notFound'));
      await this.assertDocReadable(actor, tx, doc);
      const [row] = await tx.select().from(aiKbDocumentVersion)
        .where(and(
          eq(aiKbDocumentVersion.tenantId, actor.tenantId),
          eq(aiKbDocumentVersion.docId, id),
          eq(aiKbDocumentVersion.version, version),
        )).limit(1);
      if (!row) throw new NotFoundException(t('ai.answer.notFound'));
      return {
        id: row.id, docId: row.docId, version: row.version, title: row.title, category: row.category,
        content: row.content, sourceType: row.sourceType, sourceName: row.sourceName, sourceUrl: row.sourceUrl,
        fileSize: row.fileSize, acl: row.acl, metadata: row.metadata, note: row.note,
        createdBy: row.createdBy, createdAt: row.createdAt.toISOString(), active: row.version === doc.activeVersion,
      };
    });
  }

  async restoreVersion(actor: RagActor, id: string, version: number) {
    await this.assertManager(actor);
    const doc = await this.loadDoc(actor, id);
    const space = await this.loadSpace(actor, doc.spaceId);
    const target = await this.scoped(actor, async tx => {
      const [row] = await tx.select().from(aiKbDocumentVersion)
        .where(and(
          eq(aiKbDocumentVersion.tenantId, actor.tenantId),
          eq(aiKbDocumentVersion.docId, id),
          eq(aiKbDocumentVersion.version, version),
        )).limit(1);
      if (!row) throw new NotFoundException(t('ai.answer.notFound'));
      return row;
    });
    const provider = await this.embeddings.resolveForSpace(actor, space, true);
    if (!provider) throw new BadRequestException(t('ai.embedding.unavailable'));
    const prepared = await this.prepareChunks(space, provider, target.title, target.category, target.content);
    const nextVersion = doc.activeVersion + 1;
    const hash = sha256(target.content);
    const metadata = target.metadata ?? {};
    await this.vector.ensure();
    await this.scoped(actor, async tx => {
      await tx.delete(aiKbChunk).where(and(
        eq(aiKbChunk.tenantId, actor.tenantId), eq(aiKbChunk.docId, id), sql`${aiKbChunk.version} < ${nextVersion}`,
      ));
      await this.vector.removeByDoc(tx, actor.tenantId, id);
      await this.insertChunks(tx, actor, doc.spaceId, id, nextVersion, prepared, provider);
      await this.insertVersionRow(tx, actor, id, nextVersion, {
        title: target.title, category: target.category, content: target.content, sourceType: target.sourceType,
        sourceName: target.sourceName, sourceUrl: target.sourceUrl, fileSize: target.fileSize,
        acl: target.acl, metadata, note: `恢复自 v${version}`,
      });
      await tx.update(aiKbDocument).set({
        title: target.title, category: target.category, content: target.content, contentHash: hash,
        sourceType: target.sourceType, sourceName: target.sourceName, sourceUrl: target.sourceUrl,
        fileSize: target.fileSize, acl: target.acl, metadata,
        activeVersion: nextVersion, indexVersion: nextVersion, chunkCount: prepared.length, updatedAt: new Date(),
      }).where(eq(aiKbDocument.id, id));
      await this.log(tx, actor, doc.spaceId, id, 'restore', { fromVersion: version, version: nextVersion });
      await this.audit.record(tx, {
        tenantId: actor.tenantId, userId: actor.userId, action: 'ai.rag.document.restore',
        resourceType: 'ai_kb_document', resourceId: id, payload: { fromVersion: version, version: nextVersion },
      });
    });
    return { id, chunks: prepared.length, version: nextVersion };
  }

  async reindexDocument(actor: RagActor, id: string) {
    await this.assertManager(actor);
    const doc = await this.loadDoc(actor, id);
    const space = await this.loadSpace(actor, doc.spaceId);
    return this.reindexDocs(actor, [{ doc, space }]);
  }

  async reindexSpace(actor: RagActor, spaceId: string) {
    await this.assertManager(actor);
    const space = await this.loadSpace(actor, spaceId);
    const docs = await this.scoped(actor, async tx => tx.select().from(aiKbDocument)
      .where(and(eq(aiKbDocument.tenantId, actor.tenantId), eq(aiKbDocument.spaceId, spaceId))).limit(500));
    return this.reindexDocs(actor, docs.map(doc => ({ doc, space })));
  }

  private async reindexDocs(actor: RagActor, targets: { doc: KbDocRow; space: KbSpaceRow }[]) {
    let totalChunks = 0;
    await this.vector.ensure();
    for (const { doc, space } of targets) {
      const provider = await this.embeddings.resolveForSpace(actor, space, true);
      if (!provider) throw new BadRequestException(t('ai.embedding.unavailable'));
      const prepared = await this.prepareChunks(space, provider, doc.title, doc.category, doc.content);
      await this.scoped(actor, async tx => {
        await tx.delete(aiKbChunk).where(and(
          eq(aiKbChunk.tenantId, actor.tenantId), eq(aiKbChunk.docId, doc.id), eq(aiKbChunk.version, doc.activeVersion),
        ));
        await this.vector.removeByDoc(tx, actor.tenantId, doc.id);
        const count = await this.insertChunks(tx, actor, doc.spaceId, doc.id, doc.activeVersion, prepared, provider);
        await tx.update(aiKbDocument).set({
          chunkCount: count, indexVersion: doc.indexVersion + 1, status: 'READY', updatedAt: new Date(),
        }).where(eq(aiKbDocument.id, doc.id));
        await this.log(tx, actor, doc.spaceId, doc.id, 'reindex', { chunks: count, model: provider.fingerprint });
        await this.audit.record(tx, {
          tenantId: actor.tenantId, userId: actor.userId, action: 'ai.rag.reindex',
          resourceType: 'ai_kb_document', resourceId: doc.id,
          payload: { chunks: count, model: provider.fingerprint, indexVersion: doc.indexVersion + 1 },
        });
      });
      totalChunks += prepared.length;
    }
    return { documents: targets.length, chunks: totalChunks };
  }

  async syncDocument(actor: RagActor, id: string): Promise<{
    changed: boolean; status: 'SYNCED' | 'UNCHANGED' | 'FAILED'; version?: number; error?: string;
  }> {
    await this.assertManager(actor);
    const doc = await this.loadDoc(actor, id);
    if (!doc.sourceUrl) throw new BadRequestException(t('ai.rag.urlRequired'));
    const space = await this.loadSpace(actor, doc.spaceId);
    const now = new Date();
    const nextSyncAt = doc.syncIntervalMinutes > 0
      ? new Date(now.getTime() + doc.syncIntervalMinutes * 60000) : null;
    let fetched;
    try {
      fetched = await fetchUrlDocument(doc.sourceUrl);
    } catch (error) {
      const message = scrub(error instanceof Error ? error.message : String(error)).slice(0, 500);
      await this.scoped(actor, async tx => {
        await tx.update(aiKbDocument).set({
          lastSyncedAt: now, nextSyncAt, lastSyncStatus: 'FAILED', lastSyncError: message, updatedAt: now,
        }).where(and(eq(aiKbDocument.tenantId, actor.tenantId), eq(aiKbDocument.id, id)));
        await this.log(tx, actor, doc.spaceId, id, 'sync', { changed: false, error: message }, 'FAILED');
        await this.audit.record(tx, {
          tenantId: actor.tenantId, userId: actor.userId, action: 'ai.rag.document.sync',
          resourceType: 'ai_kb_document', resourceId: id, payload: { status: 'FAILED', error: message.slice(0, 120) },
        });
      });
      return { changed: false, status: 'FAILED', error: message };
    }
    const hash = sha256(fetched.text);
    if (hash === doc.contentHash) {
      await this.scoped(actor, async tx => {
        await tx.update(aiKbDocument).set({
          lastSyncedAt: now, nextSyncAt, lastSyncStatus: 'UNCHANGED', lastSyncError: null, updatedAt: now,
        }).where(and(eq(aiKbDocument.tenantId, actor.tenantId), eq(aiKbDocument.id, id)));
        await this.log(tx, actor, doc.spaceId, id, 'sync', { changed: false });
      });
      return { changed: false, status: 'UNCHANGED' };
    }
    const provider = await this.embeddings.resolveForSpace(actor, space, true);
    if (!provider) throw new BadRequestException(t('ai.embedding.unavailable'));
    const prepared = await this.prepareChunks(space, provider, doc.title, doc.category, fetched.text);
    const nextVersion = doc.activeVersion + 1;
    const metadata = {
      ...(doc.metadata ?? {}), finalUrl: fetched.finalUrl, contentType: fetched.contentType, fetchedAt: now.toISOString(),
    };
    await this.vector.ensure();
    await this.scoped(actor, async tx => {
      await tx.delete(aiKbChunk).where(and(
        eq(aiKbChunk.tenantId, actor.tenantId), eq(aiKbChunk.docId, id), sql`${aiKbChunk.version} < ${nextVersion}`,
      ));
      await this.vector.removeByDoc(tx, actor.tenantId, id);
      await this.insertChunks(tx, actor, doc.spaceId, id, nextVersion, prepared, provider);
      await this.insertVersionRow(tx, actor, id, nextVersion, {
        title: doc.title, category: doc.category, content: fetched.text, sourceType: doc.sourceType,
        sourceName: fetched.finalUrl.slice(0, 260), sourceUrl: doc.sourceUrl,
        fileSize: Buffer.byteLength(fetched.text, 'utf8'), acl: doc.acl, metadata, note: 'URL 自动同步',
      });
      await tx.update(aiKbDocument).set({
        content: fetched.text, contentHash: hash, sourceName: fetched.finalUrl.slice(0, 260), metadata,
        activeVersion: nextVersion, indexVersion: nextVersion, chunkCount: prepared.length,
        lastSyncedAt: now, nextSyncAt, lastSyncStatus: 'SYNCED', lastSyncError: null, updatedAt: now,
      }).where(eq(aiKbDocument.id, id));
      await this.log(tx, actor, doc.spaceId, id, 'sync', { changed: true, version: nextVersion });
      await this.audit.record(tx, {
        tenantId: actor.tenantId, userId: actor.userId, action: 'ai.rag.document.sync',
        resourceType: 'ai_kb_document', resourceId: id, payload: { status: 'SYNCED', version: nextVersion },
      });
    });
    return { changed: true, status: 'SYNCED', version: nextVersion };
  }

  /** 调度任务入口：扫描全部租户到期的 URL 知识文档并同步。 */
  async syncDueUrls(): Promise<{ tenants: number; checked: number; updated: number; unchanged: number; failed: number }> {
    const tenants = await this.db.select({ id: tenant.id }).from(tenant);
    let checked = 0;
    let updated = 0;
    let unchanged = 0;
    let failed = 0;
    for (const item of tenants) {
      const due = await withTenant(this.db, item.id, async tx => {
        const now = new Date();
        return tx.select().from(aiKbDocument).where(and(
          eq(aiKbDocument.tenantId, item.id),
          eq(aiKbDocument.kind, 'url'),
          eq(aiKbDocument.enabled, true),
          isNotNull(aiKbDocument.sourceUrl),
          gt(aiKbDocument.syncIntervalMinutes, 0),
          or(isNull(aiKbDocument.nextSyncAt), lte(aiKbDocument.nextSyncAt, now)),
        )).limit(30);
      });
      for (const doc of due) {
        checked++;
        try {
          const actor: RagActor = {
            tenantId: item.id, userId: doc.createdBy,
            permissions: [P.AI_CONFIG_MANAGE, P.AI_ASSISTANT_USE],
          };
          const result = await this.syncDocument(actor, doc.id);
          if (result.status === 'FAILED') failed++;
          else if (result.changed) updated++;
          else unchanged++;
        } catch {
          failed++;
        }
      }
    }
    return { tenants: tenants.length, checked, updated, unchanged, failed };
  }

  async importDocuments(actor: RagActor, input: z.infer<typeof kbImportSchema>) {
    await this.assertManager(actor);
    const space = await this.loadSpace(actor, input.spaceId);
    const rawItems = this.parseImportItems(input.format, input.items, input.text);
    if (!rawItems.length) throw new BadRequestException(t('ai.rag.importEmpty'));
    const normalized = rawItems.map((item, index) => {
      const kind = item.kind ?? (item.qa?.length ? 'qa' : 'doc');
      const qa = kind === 'qa' ? sanitizeQa(item.qa ?? []) : undefined;
      if (kind === 'qa' && !qa?.length) throw new BadRequestException(`第 ${index + 1} 条：问答型文档至少需要一组问答`);
      const content = kind === 'qa' ? qaToMarkdown(qa!) : item.content;
      if (!content || content.length < 10) throw new BadRequestException(`第 ${index + 1} 条：文档内容至少需要 10 个字符`);
      const title = item.title.trim();
      const category = (item.category ?? 'general').trim() || 'general';
      const tags = normalizeTags(item.tags ?? []);
      const metadata: Record<string, unknown> = kind === 'qa' ? { qa } : {};
      return {
        ...item, index, kind, content, title, category, tags, metadata, hash: sha256(content),
        externalId: item.externalId?.trim() || undefined,
        acl: item.acl ?? [], enabled: item.enabled ?? true,
        sourceType: item.sourceType ?? 'text', sourceName: item.sourceName,
      };
    });
    const existing = await this.scoped(actor, async tx => tx.select().from(aiKbDocument)
      .where(and(eq(aiKbDocument.tenantId, actor.tenantId), eq(aiKbDocument.spaceId, input.spaceId))).limit(5000));
    const byExternal = new Map(existing.filter(doc => doc.externalId).map(doc => [doc.externalId!, doc]));
    const byHash = new Map(existing.map(doc => [doc.contentHash, doc]));
    const plan: { item: typeof normalized[number]; action: 'create' | 'update' | 'skip'; targetId?: string }[] = [];
    const seenExternal = new Set<string>();
    const seenHash = new Set<string>();
    for (const item of normalized) {
      if (item.externalId) {
        if (seenExternal.has(item.externalId)) { plan.push({ item, action: 'skip' }); continue; }
        seenExternal.add(item.externalId);
      }
      const target = item.externalId ? byExternal.get(item.externalId) : undefined;
      if (target) {
        const same = target.contentHash === item.hash && target.title === item.title
          && target.category === item.category
          && JSON.stringify(target.tags ?? []) === JSON.stringify(item.tags)
          && target.enabled === item.enabled
          && JSON.stringify(target.acl ?? []) === JSON.stringify(item.acl);
        plan.push({ item, action: same ? 'skip' : 'update', targetId: target.id });
        seenHash.add(item.hash);
        continue;
      }
      if (seenHash.has(item.hash) || byHash.has(item.hash)) { plan.push({ item, action: 'skip' }); continue; }
      seenHash.add(item.hash);
      plan.push({ item, action: 'create' });
    }
    const provider = await this.embeddings.resolveForSpace(actor, space, true);
    if (!provider) throw new BadRequestException(t('ai.embedding.unavailable'));
    const preparedMap = new Map<number, PreparedChunk[]>();
    for (const entry of plan) {
      if (entry.action === 'skip') continue;
      preparedMap.set(entry.item.index, await this.prepareChunks(space, provider, entry.item.title, entry.item.category, entry.item.content));
    }
    let created = 0;
    let updated = 0;
    let skipped = 0;
    const ids: string[] = [];
    await this.vector.ensure();
    await this.scoped(actor, async tx => {
      for (const entry of plan) {
        const item = entry.item;
        if (entry.action === 'skip') {
          skipped++;
          if (entry.targetId) ids.push(entry.targetId);
          continue;
        }
        const prepared = preparedMap.get(item.index)!;
        if (entry.action === 'create') {
          const id = randomUUID();
          await tx.insert(aiKbDocument).values({
            id, tenantId: actor.tenantId, spaceId: input.spaceId, userId: actor.userId,
            title: item.title, category: item.category, kind: item.kind, tags: item.tags,
            externalId: item.externalId ?? null, sourceType: item.sourceType, sourceName: item.sourceName ?? null,
            fileSize: Buffer.byteLength(item.content, 'utf8'), contentHash: item.hash, content: item.content,
            status: 'READY', chunkCount: prepared.length, activeVersion: 1, indexVersion: 1,
            acl: item.acl, enabled: item.enabled, metadata: item.metadata, createdBy: actor.userId,
          });
          await this.insertChunks(tx, actor, input.spaceId, id, 1, prepared, provider);
          await this.insertVersionRow(tx, actor, id, 1, {
            title: item.title, category: item.category, content: item.content, sourceType: item.sourceType,
            sourceName: item.sourceName ?? null, sourceUrl: null, fileSize: Buffer.byteLength(item.content, 'utf8'),
            acl: item.acl, metadata: item.metadata, note: item.note,
          });
          created++;
          ids.push(id);
          continue;
        }
        const [target] = await tx.select().from(aiKbDocument)
          .where(and(eq(aiKbDocument.tenantId, actor.tenantId), eq(aiKbDocument.id, entry.targetId!))).limit(1);
        if (!target) { skipped++; continue; }
        const contentChanged = target.contentHash !== item.hash;
        const nextVersion = contentChanged ? target.activeVersion + 1 : target.activeVersion;
        if (contentChanged) {
          await tx.delete(aiKbChunk).where(and(
            eq(aiKbChunk.tenantId, actor.tenantId), eq(aiKbChunk.docId, target.id), sql`${aiKbChunk.version} < ${nextVersion}`,
          ));
          await this.vector.removeByDoc(tx, actor.tenantId, target.id);
          await this.insertChunks(tx, actor, target.spaceId, target.id, nextVersion, prepared, provider);
          await this.insertVersionRow(tx, actor, target.id, nextVersion, {
            title: item.title, category: item.category, content: item.content, sourceType: item.sourceType,
            sourceName: item.sourceName ?? target.sourceName, sourceUrl: target.sourceUrl,
            fileSize: Buffer.byteLength(item.content, 'utf8'), acl: item.acl, metadata: item.metadata,
            note: item.note ?? '批量导入更新',
          });
        } else {
          await tx.delete(aiKbChunk).where(and(
            eq(aiKbChunk.tenantId, actor.tenantId), eq(aiKbChunk.docId, target.id), eq(aiKbChunk.version, nextVersion),
          ));
          await this.vector.removeByDoc(tx, actor.tenantId, target.id);
          await this.insertChunks(tx, actor, target.spaceId, target.id, nextVersion, prepared, provider);
          await tx.update(aiKbDocumentVersion).set({
            title: item.title, category: item.category, acl: item.acl, metadata: item.metadata,
            sourceName: item.sourceName ?? target.sourceName,
          }).where(and(
            eq(aiKbDocumentVersion.tenantId, actor.tenantId),
            eq(aiKbDocumentVersion.docId, target.id),
            eq(aiKbDocumentVersion.version, nextVersion),
          ));
        }
        await tx.update(aiKbDocument).set({
          title: item.title, category: item.category, kind: item.kind, tags: item.tags,
          content: item.content, contentHash: item.hash, sourceType: item.sourceType,
          sourceName: item.sourceName ?? target.sourceName, acl: item.acl, enabled: item.enabled,
          metadata: item.metadata, activeVersion: nextVersion,
          indexVersion: contentChanged ? nextVersion : target.indexVersion,
          chunkCount: prepared.length, updatedAt: new Date(),
        }).where(eq(aiKbDocument.id, target.id));
        updated++;
        ids.push(target.id);
      }
      await this.log(tx, actor, input.spaceId, null, 'import', { created, updated, skipped });
      await this.audit.record(tx, {
        tenantId: actor.tenantId, userId: actor.userId, action: 'ai.rag.import',
        resourceType: 'ai_kb_space', resourceId: input.spaceId, payload: { created, updated, skipped },
      });
    });
    return { created, updated, skipped, total: plan.length, ids };
  }

  private parseImportItems(
    format: 'json' | 'csv' | 'auto',
    items: z.infer<typeof kbImportItemSchema>[] | undefined,
    text: string | undefined,
  ): z.infer<typeof kbImportItemSchema>[] {
    if (items?.length) return items;
    if (!text?.trim()) throw new BadRequestException(t('ai.rag.importEmpty'));
    const trimmed = text.trim();
    const looksJson = trimmed.startsWith('[') || trimmed.startsWith('{');
    if (format === 'json' || (format === 'auto' && looksJson)) {
      let parsed: unknown;
      try {
        parsed = JSON.parse(trimmed);
      } catch {
        throw new BadRequestException('JSON 格式不合法');
      }
      const list = Array.isArray(parsed)
        ? parsed
        : (parsed && typeof parsed === 'object' && Array.isArray((parsed as { items?: unknown }).items)
          ? (parsed as { items: unknown[] }).items : null);
      if (!list) throw new BadRequestException('JSON 需为数组或 { items: [...] }');
      if (list.length > 200) throw new BadRequestException('单次最多导入 200 条');
      return list.map((raw, index) => {
        const result = kbImportItemSchema.safeParse(raw);
        if (!result.success) {
          throw new BadRequestException(`第 ${index + 1} 条数据不合法：${result.error.issues[0]?.message ?? ''}`);
        }
        return result.data;
      });
    }
    return parseCsvImportItems(trimmed);
  }

  async batchDocuments(actor: RagActor, input: z.infer<typeof kbBatchSchema>) {
    await this.assertManager(actor);
    const docs = await this.scoped(actor, async tx => tx.select().from(aiKbDocument)
      .where(and(eq(aiKbDocument.tenantId, actor.tenantId), inArray(aiKbDocument.id, input.ids))));
    if (!docs.length) return { affected: 0 };
    if (input.action === 'reindex') {
      const spaceIds = [...new Set(docs.map(doc => doc.spaceId))];
      const spaces = await this.scoped(actor, async tx => tx.select().from(aiKbSpace)
        .where(and(eq(aiKbSpace.tenantId, actor.tenantId), inArray(aiKbSpace.id, spaceIds))));
      const spaceMap = new Map(spaces.map(space => [space.id, space]));
      const targets = docs.filter(doc => spaceMap.has(doc.spaceId))
        .map(doc => ({ doc, space: spaceMap.get(doc.spaceId)! }));
      const result = await this.reindexDocs(actor, targets);
      return { affected: result.documents };
    }
    if (input.action === 'move') {
      if (!input.spaceId) throw new BadRequestException('移动操作需要指定目标空间');
      const targetSpace = await this.loadSpace(actor, input.spaceId);
      await this.vector.ensure();
      return this.scoped(actor, async tx => {
        let affected = 0;
        for (const doc of docs) {
          if (doc.spaceId === targetSpace.id) continue;
          const [dup] = await tx.select({ id: aiKbDocument.id }).from(aiKbDocument)
            .where(and(
              eq(aiKbDocument.tenantId, actor.tenantId),
              eq(aiKbDocument.spaceId, targetSpace.id),
              eq(aiKbDocument.contentHash, doc.contentHash),
            )).limit(1);
          if (dup) continue;
          await tx.update(aiKbDocument).set({ spaceId: targetSpace.id, updatedAt: new Date() })
            .where(eq(aiKbDocument.id, doc.id));
          await tx.update(aiKbChunk).set({ spaceId: targetSpace.id })
            .where(and(eq(aiKbChunk.tenantId, actor.tenantId), eq(aiKbChunk.docId, doc.id)));
          await this.vector.updateDocSpace(tx, actor.tenantId, doc.id, targetSpace.id);
          affected++;
        }
        await this.log(tx, actor, targetSpace.id, null, 'batch_move', { requested: docs.length, affected });
        await this.audit.record(tx, {
          tenantId: actor.tenantId, userId: actor.userId, action: 'ai.rag.batch',
          resourceType: 'ai_kb_document', resourceId: null, payload: { action: 'move', requested: docs.length, affected },
        });
        return { affected };
      });
    }
    if (input.action === 'delete') {
      await this.vector.ensure();
      await this.scoped(actor, async tx => {
        for (const doc of docs) {
          await this.vector.removeByDoc(tx, actor.tenantId, doc.id);
          await tx.delete(aiKbDocument).where(and(eq(aiKbDocument.tenantId, actor.tenantId), eq(aiKbDocument.id, doc.id)));
          await this.log(tx, actor, doc.spaceId, doc.id, 'delete', { title: doc.title, batch: true });
        }
        await this.audit.record(tx, {
          tenantId: actor.tenantId, userId: actor.userId, action: 'ai.rag.batch',
          resourceType: 'ai_kb_document', resourceId: null, payload: { action: 'delete', count: docs.length },
        });
      });
      for (const doc of docs) deleteKbFile(doc.fileStorageKey);
      return { affected: docs.length };
    }
    await this.scoped(actor, async tx => {
      for (const doc of docs) {
        const patch: Partial<typeof aiKbDocument.$inferInsert> = { updatedAt: new Date() };
        if (input.action === 'enable') patch.enabled = true;
        else if (input.action === 'disable') patch.enabled = false;
        else if (input.action === 'tags') {
          const tags = normalizeTags(input.tags ?? []);
          const current = doc.tags ?? [];
          patch.tags = input.tagAction === 'remove'
            ? current.filter(tag => !tags.includes(tag))
            : input.tagAction === 'add'
              ? normalizeTags([...current, ...tags])
              : tags;
        }
        await tx.update(aiKbDocument).set(patch).where(eq(aiKbDocument.id, doc.id));
      }
      await this.audit.record(tx, {
        tenantId: actor.tenantId, userId: actor.userId, action: 'ai.rag.batch',
        resourceType: 'ai_kb_document', resourceId: null, payload: { action: input.action, count: docs.length },
      });
    });
    return { affected: docs.length };
  }

  async syncLog(actor: RagActor, limit = 30, spaceId?: string) {
    await this.assertManager(actor);
    return this.scoped(actor, async tx => {
      const rows = await tx.select().from(aiKbSyncLog)
        .where(and(
          eq(aiKbSyncLog.tenantId, actor.tenantId),
          ...(spaceId ? [eq(aiKbSyncLog.spaceId, spaceId)] : []),
        )).orderBy(desc(aiKbSyncLog.createdAt))
        .limit(Math.min(100, Math.max(1, limit)));
      return rows.map(row => ({ ...row, createdAt: row.createdAt.toISOString() }));
    });
  }

  /** 混合检索：BM25（中文二元分词）+ 语义向量（内置哈希或远端向量模型 / pgvector）+ RRF 融合 + 覆盖率门槛 + 邻接扩展。 */
  async search(actor: RagActor, question: string, options: RagSearchOptions = {}): Promise<RagSearchResult> {
    await this.assertReader(actor);
    const q = scrub(question).trim().slice(0, 1000);
    const queryTokens = [...new Set(tokenize(q))];
    if (!queryTokens.length) return { hits: [], insufficient: true, candidates: 0, coverage: 0 };
    const limit = Math.min(12, Math.max(1, options.limit ?? 6));
    const mode = options.mode ?? 'hybrid';
    await this.vector.ensure();

    const snapshot = await this.scoped(actor, async tx => {
      const docs = await this.visibleDocs(tx, actor, options.spaceIds);
      if (!docs.length) return null;
      const docMap = new Map(docs.map(row => [row.doc.id, row]));
      const spaceMap = new Map<string, KbSpaceRow>();
      for (const row of docs) spaceMap.set(row.space.id, row.space);
      const chunkRows = await tx.select().from(aiKbChunk)
        .where(and(eq(aiKbChunk.tenantId, actor.tenantId), inArray(aiKbChunk.docId, [...docMap.keys()])))
        .limit(15000);
      const providerRows = await tx.select().from(aiEmbeddingProvider)
        .where(eq(aiEmbeddingProvider.tenantId, actor.tenantId));
      const providerMap = new Map(providerRows.map(row => [row.id, row]));
      const expectedFp = new Map<string, string>();
      for (const space of spaceMap.values()) {
        const remote = space.embeddingProvider === 'openai' || space.embeddingProvider === 'local';
        const provider = remote && space.embeddingProviderId ? providerMap.get(space.embeddingProviderId) : undefined;
        const expected = remote && provider
          ? (space.embeddingProvider === 'local'
            ? localModelEmbeddingFingerprint(provider.id, provider.model, provider.dim)
            : openAiEmbeddingFingerprint(provider.id, provider.model, provider.dim))
          : (space.embeddingProvider === 'builtin' ? BUILTIN_FINGERPRINT : space.embeddingFingerprint);
        expectedFp.set(space.id, expected);
      }
      const active = chunkRows.filter(chunk => {
        const row = docMap.get(chunk.docId);
        const fp = expectedFp.get(chunk.spaceId);
        return Boolean(row && fp && chunk.version === row.doc.activeVersion && chunk.embeddingModel === fp);
      });
      if (!active.length) return null;
      return { docMap, spaceMap, active, expectedFp, providerRows };
    });
    if (!snapshot) return { hits: [], insufficient: true, candidates: 0, coverage: 0 };
    const { docMap, spaceMap, active, expectedFp, providerRows } = snapshot;

    const providerMap = new Map(providerRows.map(row => [row.id, row]));
    const fingerprints = [...new Set([...expectedFp.values()].filter(fp => active.some(chunk => chunk.embeddingModel === fp)))];
    const queryVectors = new Map<string, number[] | null>();
    for (const fp of fingerprints) {
      if (fp === BUILTIN_FINGERPRINT) {
        queryVectors.set(fp, localEmbed(q));
        continue;
      }
      const space = [...spaceMap.values()].find(item => expectedFp.get(item.id) === fp && item.embeddingProviderId);
      const row = space?.embeddingProviderId ? providerMap.get(space.embeddingProviderId) : undefined;
      if (!row || !row.enabled) {
        queryVectors.set(fp, null);
        continue;
      }
      const cacheKey = `${actor.tenantId}:${fp}:${q}`;
      const cached = this.cachedQueryVector(cacheKey);
      if (cached) { queryVectors.set(fp, cached); continue; }
      if (row.providerType === 'local') {
        if (!isSafeLocalModelId(row.model)) { queryVectors.set(fp, null); continue; }
        const cfg: EmbeddingConfig = {
          kind: 'local', providerId: row.id, name: row.name, model: row.model, dim: row.dim,
          fingerprint: fp,
        };
        try {
          const [vector] = await this.embeddings.embed(cfg, [q]);
          this.rememberQueryVector(cacheKey, vector);
          queryVectors.set(fp, vector ?? null);
        } catch {
          queryVectors.set(fp, null);
        }
        continue;
      }
      if (!assertSafeEndpoint(row.baseUrl)) {
        queryVectors.set(fp, null);
        continue;
      }
      const secrets = decryptSecrets(row.apiKeyEncrypted);
      const apiKey = secrets.apiKey || (row.baseUrl === config.ai.endpoint ? config.ai.key : '');
      if (!apiKey) { queryVectors.set(fp, null); continue; }
      const cfg: EmbeddingConfig = {
        kind: 'openai', providerId: row.id, name: row.name, model: row.model, dim: row.dim,
        fingerprint: fp, baseUrl: row.baseUrl, apiKey,
      };
      try {
        const [vector] = await this.embeddings.embed(cfg, [q]);
        this.rememberQueryVector(cacheKey, vector);
        queryVectors.set(fp, vector ?? null);
      } catch {
        queryVectors.set(fp, null);
      }
    }

    const pgScores = new Map<string, number>();
    if (this.vector.isReady() && mode !== 'keyword') {
      for (const fp of fingerprints) {
        const queryVector = queryVectors.get(fp);
        if (!queryVector?.length || queryVector.length > PGVECTOR_DIM) continue;
        const fpSpaceIds = [...spaceMap.values()].filter((s) => expectedFp.get(s.id) === fp).map((s) => s.id);
        const scores = await this.scoped(actor, async tx => this.vector.similarity(tx, actor.tenantId, fp, queryVector, 400, fpSpaceIds.length === 1 ? fpSpaceIds[0] : undefined));
        for (const [chunkId, score] of scores) pgScores.set(chunkId, score);
      }
    }

    const tokenized = new Map<string, string[]>();
    const avgLen = active.reduce((sum, chunk) => {
      const tokens = tokenize(chunk.content);
      tokenized.set(chunk.id, tokens);
      return sum + tokens.length;
    }, 0) / active.length;
    const df = new Map<string, number>();
    for (const tokens of tokenized.values()) {
      for (const token of new Set(tokens)) df.set(token, (df.get(token) ?? 0) + 1);
    }
    const idf = new Map([...df].map(([token, n]) => [token, Math.log(1 + active.length / (n + 0.5)) + 1]));

    const scored = active.map(chunk => {
      const tokens = tokenized.get(chunk.id) ?? [];
      const doc = docMap.get(chunk.docId)!.doc;
      const titleTokens = new Set(tokenize(
        `${doc.title} ${doc.category} ${(doc.tags ?? []).join(' ')} ${chunk.heading ?? ''}`,
      ));
      const bm25 = bm25Score(queryTokens, tokens, avgLen, idf)
        + queryTokens.filter(token => titleTokens.has(token)).length * 1.5;
      const queryVector = queryVectors.get(chunk.embeddingModel) ?? null;
      const vector = queryVector
        ? (pgScores.has(chunk.id) ? pgScores.get(chunk.id)! : cosineSimilarity(queryVector, chunk.embedding ?? []))
        : 0;
      let matched = 0;
      const bodySet = new Set(tokens);
      for (const token of queryTokens) if (bodySet.has(token) || titleTokens.has(token)) matched++;
      const coverage = matched / queryTokens.length;
      return { c: chunk, bm25, vector, coverage };
    });

    const bm25Ids = mode === 'vector' ? [] : [...scored]
      .filter(entry => entry.bm25 > 0).sort((a, b) => b.bm25 - a.bm25).slice(0, 40).map(entry => entry.c.id);
    const vectorIds = mode === 'keyword' ? [] : [...scored]
      .filter(entry => entry.vector >= MIN_VECTOR_SCORE).sort((a, b) => b.vector - a.vector).slice(0, 40).map(entry => entry.c.id);
    if (mode === 'vector' && !vectorIds.length) {
      return { hits: [], insufficient: true, candidates: active.length, coverage: 0 };
    }
    const rrf = reciprocalRankFusion([{ ids: bm25Ids, weight: 1.0 }, { ids: vectorIds, weight: 1.2 }]);
    const byId = new Map(scored.map(entry => [entry.c.id, entry]));

    const minScore = options.minScore ?? 0.008;
    const minCoverage = options.minCoverage ?? INSUFFICIENT_COVERAGE;
    let selected = [...rrf.entries()]
      .map(([id, rrfScore]) => ({ ...byId.get(id)!, rrf: rrfScore }))
      .filter(entry => entry.rrf >= minScore
        && (entry.coverage >= minCoverage || (mode !== 'keyword' && entry.vector >= 0.35)))
      .sort((a, b) => b.rrf - a.rrf)
      .slice(0, limit);

    if (options.expandNeighbors !== false && selected.length) {
      const picked = new Set(selected.map(entry => entry.c.id));
      const extras = selected.flatMap(entry => {
        const near = active.filter(item => item.docId === entry.c.docId
          && Math.abs(item.chunkIndex - entry.c.chunkIndex) === 1 && !picked.has(item.id));
        return near.slice(0, 1).map(item => ({
          ...byId.get(item.id)!, rrf: entry.rrf * 0.6, bm25: 0, vector: 0, coverage: entry.coverage,
        }));
      }).slice(0, 2);
      selected = [...selected, ...extras].slice(0, Math.min(limit + 2, 10));
    }

    const hits: RagHit[] = selected.map(entry => {
      const doc = docMap.get(entry.c.docId)!.doc;
      const full = redactRagText(entry.c.content);
      return {
        chunkId: entry.c.id, docId: doc.id, spaceId: doc.spaceId, title: doc.title,
        category: doc.category, chunkIndex: entry.c.chunkIndex, heading: entry.c.heading,
        score: Number(entry.rrf.toFixed(4)), bm25: Number(entry.bm25.toFixed(4)),
        vector: Number(entry.vector.toFixed(4)), rrf: Number(entry.rrf.toFixed(4)),
        coverage: Number(entry.coverage.toFixed(3)),
        excerpt: full.slice(0, 600),
        content: full,
        kind: doc.kind, sourceUrl: doc.sourceUrl ?? null, sourceName: doc.sourceName ?? null,
        docVersion: doc.activeVersion,
      };
    });
    const topCoverage = Math.max(0, ...selected.map(entry => entry.coverage));
    return {
      hits, insufficient: hits.length === 0 || topCoverage < INSUFFICIENT_COVERAGE,
      candidates: active.length, coverage: Number(topCoverage.toFixed(3)),
    };
  }

  async evaluate(actor: RagActor, cases: { question: string; expectedDocIds: string[] }[]) {
    await this.assertManager(actor);
    if (!cases.length || cases.length > 30) throw new BadRequestException('评测用例数量需在 1–30 之间');
    let recall = 0;
    let mrr = 0;
    let ndcg = 0;
    const details: { question: string; hit: boolean; firstRank: number | null }[] = [];
    for (const item of cases) {
      const result = await this.search(actor, item.question, { limit: 6, expandNeighbors: false });
      const expected = new Set(item.expectedDocIds);
      const relevant = result.hits.filter(hit => expected.has(hit.docId)).length;
      recall += Math.min(1, relevant / Math.max(expected.size, 1));
      const rank = result.hits.findIndex(hit => expected.has(hit.docId));
      mrr += rank >= 0 ? 1 / (rank + 1) : 0;
      ndcg += rank >= 0 ? 1 / Math.log2(rank + 2) : 0;
      details.push({ question: item.question, hit: rank >= 0, firstRank: rank >= 0 ? rank + 1 : null });
    }
    const n = cases.length;
    return { recall: Number((recall / n).toFixed(3)), mrr: Number((mrr / n).toFixed(3)), ndcg: Number((ndcg / n).toFixed(3)), details };
  }

  async managedSpace(actor: RagActor, spaceId: string) {
    await this.assertManager(actor);
    return this.loadSpace(actor, spaceId);
  }

  /** 外部知识库同步：按 externalId 幂等创建或更新文档，内容变化才生成新版本并重建分块。 */
  async syncExternalDocument(actor: RagActor, input: ExternalDocumentInput): Promise<ExternalDocumentResult> {
    await this.assertManager(actor);
    const content = input.content.trim().slice(0, 400000);
    if (content.length < 10) throw new BadRequestException('文档内容至少需要 10 个字符');
    const title = input.title.trim().slice(0, 200);
    if (!title) throw new BadRequestException('文档标题不能为空');
    const category = input.category.trim().slice(0, 60) || 'general';
    const externalId = input.externalId.trim().slice(0, 200);
    if (!externalId) throw new BadRequestException('外部标识不能为空');
    const space = await this.loadSpace(actor, input.spaceId);
    const hash = sha256(content);
    const existing = await this.scoped(actor, async tx => {
      const [row] = await tx.select().from(aiKbDocument).where(and(
        eq(aiKbDocument.tenantId, actor.tenantId), eq(aiKbDocument.spaceId, input.spaceId),
        eq(aiKbDocument.externalId, externalId),
      )).limit(1);
      return row ?? null;
    });
    const now = new Date();
    const baseMetadata = input.metadata ?? {};
    if (!existing) {
      const dup = await this.scoped(actor, async tx => {
        const [row] = await tx.select({
          id: aiKbDocument.id, activeVersion: aiKbDocument.activeVersion, chunkCount: aiKbDocument.chunkCount,
        }).from(aiKbDocument).where(and(
          eq(aiKbDocument.tenantId, actor.tenantId), eq(aiKbDocument.spaceId, input.spaceId),
          eq(aiKbDocument.contentHash, hash),
        )).limit(1);
        return row ?? null;
      });
      if (dup) return { id: dup.id, status: 'SKIPPED', version: dup.activeVersion, chunks: dup.chunkCount };
      const created = await this.createDocumentPrepared(actor, {
        spaceId: input.spaceId, title, category, kind: 'doc', tags: normalizeTags(input.tags),
        externalId, sourceType: input.sourceType ?? 'text', sourceName: input.sourceName ?? null,
        sourceUrl: input.sourceUrl ?? null, fileSize: Buffer.byteLength(content, 'utf8'), content,
        metadata: baseMetadata, acl: input.acl ?? [], enabled: input.enabled ?? true,
        syncIntervalMinutes: 0, lastSyncedAt: now, nextSyncAt: null,
        lastSyncStatus: 'SYNCED', lastSyncError: null, note: input.note,
      });
      return { id: created.id, status: 'CREATED', version: created.version, chunks: created.chunks };
    }
    const metadata = { ...(existing.metadata ?? {}), ...baseMetadata };
    const tags = input.tags !== undefined ? normalizeTags(input.tags) : (existing.tags ?? []);
    const acl = input.acl ?? existing.acl;
    const enabled = input.enabled ?? existing.enabled;
    const sourceType = input.sourceType ?? existing.sourceType;
    const sourceName = input.sourceName !== undefined ? input.sourceName : existing.sourceName;
    const sourceUrl = input.sourceUrl !== undefined ? input.sourceUrl : existing.sourceUrl;
    const contentChanged = hash !== existing.contentHash;
    if (contentChanged) {
      const dup = await this.scoped(actor, async tx => {
        const [row] = await tx.select({ id: aiKbDocument.id }).from(aiKbDocument).where(and(
          eq(aiKbDocument.tenantId, actor.tenantId), eq(aiKbDocument.spaceId, input.spaceId),
          eq(aiKbDocument.contentHash, hash), sql`${aiKbDocument.id} <> ${existing.id}`,
        )).limit(1);
        return row ?? null;
      });
      if (dup) return { id: existing.id, status: 'SKIPPED', version: existing.activeVersion, chunks: existing.chunkCount };
      const provider = await this.embeddings.resolveForSpace(actor, space, true);
      if (!provider) throw new BadRequestException(t('ai.embedding.unavailable'));
      const prepared = await this.prepareChunks(space, provider, title, category, content);
      const nextVersion = existing.activeVersion + 1;
      await this.vector.ensure();
      await this.scoped(actor, async tx => {
        await tx.delete(aiKbChunk).where(and(
          eq(aiKbChunk.tenantId, actor.tenantId), eq(aiKbChunk.docId, existing.id),
          sql`${aiKbChunk.version} < ${nextVersion}`,
        ));
        await this.vector.removeByDoc(tx, actor.tenantId, existing.id);
        await this.insertChunks(tx, actor, existing.spaceId, existing.id, nextVersion, prepared, provider);
        await this.insertVersionRow(tx, actor, existing.id, nextVersion, {
          title, category, content, sourceType, sourceName, sourceUrl,
          fileSize: Buffer.byteLength(content, 'utf8'), acl, metadata, note: input.note ?? '外部知识库同步',
        });
        await tx.update(aiKbDocument).set({
          title, category, tags, acl, enabled, sourceType, sourceName, sourceUrl,
          content, contentHash: hash, metadata, fileSize: Buffer.byteLength(content, 'utf8'),
          activeVersion: nextVersion, indexVersion: nextVersion, chunkCount: prepared.length,
          lastSyncedAt: now, lastSyncStatus: 'SYNCED', lastSyncError: null, updatedAt: now,
        }).where(eq(aiKbDocument.id, existing.id));
        await this.log(tx, actor, existing.spaceId, existing.id, 'connector_sync', {
          changed: true, version: nextVersion, externalId,
        });
        await this.audit.record(tx, {
          tenantId: actor.tenantId, userId: actor.userId, action: 'ai.rag.document.update',
          resourceType: 'ai_kb_document', resourceId: existing.id,
          payload: { title, version: nextVersion, chunks: prepared.length, source: 'connector' },
        });
      });
      return { id: existing.id, status: 'UPDATED', version: nextVersion, chunks: prepared.length };
    }
    const needRebuild = title !== existing.title || category !== existing.category;
    if (needRebuild) {
      const provider = await this.embeddings.resolveForSpace(actor, space, true);
      if (!provider) throw new BadRequestException(t('ai.embedding.unavailable'));
      const prepared = await this.prepareChunks(space, provider, title, category, content);
      await this.vector.ensure();
      await this.scoped(actor, async tx => {
        await tx.delete(aiKbChunk).where(and(
          eq(aiKbChunk.tenantId, actor.tenantId), eq(aiKbChunk.docId, existing.id),
          eq(aiKbChunk.version, existing.activeVersion),
        ));
        await this.vector.removeByDoc(tx, actor.tenantId, existing.id);
        await this.insertChunks(tx, actor, existing.spaceId, existing.id, existing.activeVersion, prepared, provider);
        await tx.update(aiKbDocumentVersion).set({ title, category, acl, metadata })
          .where(and(
            eq(aiKbDocumentVersion.tenantId, actor.tenantId), eq(aiKbDocumentVersion.docId, existing.id),
            eq(aiKbDocumentVersion.version, existing.activeVersion),
          ));
        await tx.update(aiKbDocument).set({
          title, category, tags, acl, enabled, sourceType, sourceName, sourceUrl, metadata,
          chunkCount: prepared.length, lastSyncedAt: now, lastSyncStatus: 'SYNCED', lastSyncError: null, updatedAt: now,
        }).where(eq(aiKbDocument.id, existing.id));
        await this.log(tx, actor, existing.spaceId, existing.id, 'connector_sync', {
          changed: true, version: existing.activeVersion, rebuild: true, externalId,
        });
      });
      return { id: existing.id, status: 'UPDATED', version: existing.activeVersion, chunks: prepared.length };
    }
    await this.scoped(actor, async tx => {
      await tx.update(aiKbDocumentVersion).set({ acl, metadata })
        .where(and(
          eq(aiKbDocumentVersion.tenantId, actor.tenantId), eq(aiKbDocumentVersion.docId, existing.id),
          eq(aiKbDocumentVersion.version, existing.activeVersion),
        ));
      await tx.update(aiKbDocument).set({
        title, category, tags, acl, enabled, sourceType, sourceName, sourceUrl, metadata,
        lastSyncedAt: now, lastSyncStatus: 'UNCHANGED', lastSyncError: null, updatedAt: now,
      }).where(eq(aiKbDocument.id, existing.id));
    });
    return { id: existing.id, status: 'UNCHANGED', version: existing.activeVersion, chunks: existing.chunkCount };
  }

  static contextFromHits(hits: Array<RagCitation & { content?: string }>): string {
    const lines: string[] = [];
    let length = 0;
    for (let i = 0; i < hits.length; i++) {
      const hit = hits[i];
      const body = hit.content ?? hit.excerpt;
      const clipped = body.length > EVIDENCE_BLOCK_CHARS ? `${body.slice(0, EVIDENCE_BLOCK_CHARS)}…` : body;
      const block = `[${i + 1}] 《${hit.title}》${hit.heading ? ` / ${hit.heading}` : ''}\n${clipped}`;
      if (length + block.length > MAX_CONTEXT_CHARS) break;
      lines.push(block);
      length += block.length;
    }
    return lines.join('\n\n');
  }
}

export { MAX_UPLOAD_BYTES };


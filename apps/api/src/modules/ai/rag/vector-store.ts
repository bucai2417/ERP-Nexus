import { Inject, Injectable } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import type { Database } from '../../../db/client';
import { DATABASE } from '../../platform/database.token';
import { PGVECTOR_DIM, toPgVectorLiteral } from './embedding';

export interface VectorRecord {
  chunkId: string;
  tenantId: string;
  spaceId: string;
  docId: string;
  version: number;
  dim: number;
  modelFp: string;
  embedding: number[];
}

interface ExecuteResult {
  rows?: Record<string, unknown>[];
}

/**
 * 向量存储抽象：优先使用 PostgreSQL / PGlite 的 pgvector 扩展（HNSW 余弦索引），
 * 扩展不可用时静默降级，由调用方回退到 JSONB 向量 + JS 余弦相似度。
 */
@Injectable()
export class VectorStore {
  private ready: boolean | null = null;
  private ensuring: Promise<boolean> | null = null;

  constructor(@Inject(DATABASE) private readonly db: Database) {}

  async ensure(): Promise<boolean> {
    if (this.ready !== null) return this.ready;
    if (!this.ensuring) {
      this.ensuring = this.init().finally(() => { this.ensuring = null; });
    }
    return this.ensuring;
  }

  isReady(): boolean {
    return this.ready === true;
  }

  private rowsOf(result: unknown): Record<string, unknown>[] {
    return (result as ExecuteResult)?.rows ?? [];
  }

  private async init(): Promise<boolean> {
    try {
      let has = this.rowsOf(await this.db.execute(sql`select 1 as ok from pg_extension where extname = 'vector'`)).length > 0;
      if (!has) {
        try {
          await this.db.execute(sql`create extension if not exists vector`);
          has = true;
        } catch {
          has = false;
        }
      }
      if (!has) {
        this.ready = false;
        return false;
      }
      await this.db.execute(sql`create table if not exists ai_kb_vector (
        chunk_id uuid primary key not null,
        tenant_id uuid not null,
        space_id uuid not null,
        doc_id uuid not null,
        version integer not null,
        dim integer not null,
        model_fp varchar(80) not null,
        embedding vector(1536) not null,
        created_at timestamptz not null default now()
      )`);
      await this.db.execute(sql`create index if not exists idx_ai_kb_vector_tenant_fp on ai_kb_vector (tenant_id, model_fp)`);
      await this.db.execute(sql`create index if not exists idx_ai_kb_vector_doc on ai_kb_vector (doc_id, version)`);
      try {
        await this.db.execute(sql`create index if not exists idx_ai_kb_vector_hnsw on ai_kb_vector using hnsw (embedding vector_cosine_ops)`);
      } catch { /* HNSW 索引为可选加速 */ }
      try {
        await this.db.execute(sql`alter table ai_kb_vector enable row level security`);
        const policies = this.rowsOf(await this.db.execute(
          sql`select 1 from pg_policies where tablename = 'ai_kb_vector' and policyname = 'ai_kb_vector_tenant'`,
        ));
        if (!policies.length) {
          await this.db.execute(sql`create policy ai_kb_vector_tenant on ai_kb_vector using (tenant_id::text = current_setting('app.tenant_id', true))`);
        }
      } catch { /* RLS 为纵深防御，失败不影响功能 */ }
      this.ready = true;
      return true;
    } catch {
      this.ready = false;
      return false;
    }
  }

  async upsert(tx: Database, records: VectorRecord[]): Promise<void> {
    if (!records.length || this.ready !== true) return;
    const valid = records.filter((r) => r.embedding.length > 0 && r.embedding.length <= PGVECTOR_DIM);
    const batchSize = 100;
    for (let offset = 0; offset < valid.length; offset += batchSize) {
      const batch = valid.slice(offset, offset + batchSize);
      const rows = batch.map((record) => sql`(${record.chunkId}, ${record.tenantId}, ${record.spaceId}, ${record.docId}, ${record.version}, ${record.dim}, ${record.modelFp}, ${toPgVectorLiteral(record.embedding)}::vector)`);
      try {
        await tx.execute(sql`insert into ai_kb_vector (chunk_id, tenant_id, space_id, doc_id, version, dim, model_fp, embedding)
          values ${sql.join(rows, sql`, `)}
          on conflict (chunk_id) do update set
            space_id = excluded.space_id, version = excluded.version, dim = excluded.dim,
            model_fp = excluded.model_fp, embedding = excluded.embedding`);
      } catch (err) {
        console.warn('[vector-store] batch upsert failed:', err instanceof Error ? err.message : err);
      }
    }
  }

  async removeByDoc(tx: Database, tenantId: string, docId: string): Promise<void> {
    if (this.ready !== true) return;
    try {
      await tx.execute(sql`delete from ai_kb_vector where tenant_id = ${tenantId} and doc_id = ${docId}`);
    } catch { /* ignore */ }
  }

  async updateDocSpace(tx: Database, tenantId: string, docId: string, spaceId: string): Promise<void> {
    if (this.ready !== true) return;
    try {
      await tx.execute(sql`update ai_kb_vector set space_id = ${spaceId} where tenant_id = ${tenantId} and doc_id = ${docId}`);
    } catch { /* ignore */ }
  }

  async similarity(tx: Database, tenantId: string, modelFp: string, query: number[], limit = 50, spaceId?: string): Promise<Map<string, number>> {
    const scores = new Map<string, number>();
    if (this.ready !== true || !query.length || query.length > PGVECTOR_DIM) return scores;
    const safeLimit = Math.min(Math.max(1, Math.floor(limit)), 400);
    try {
      const literal = toPgVectorLiteral(query);
      const rows = this.rowsOf(await tx.execute(sql`select chunk_id, 1 - (embedding <=> ${literal}::vector) as score
        from ai_kb_vector
        where tenant_id = ${tenantId} and model_fp = ${modelFp}
        ${spaceId ? sql`and space_id = ${spaceId}` : sql``}
        order by embedding <=> ${literal}::vector
        limit ${safeLimit}`));
      for (const row of rows) {
        if (row.chunk_id) scores.set(String(row.chunk_id), Number(row.score ?? 0));
      }
    } catch (err) {
      console.warn('[vector-store] similarity search failed:', err instanceof Error ? err.message : err);
    }
    return scores;
  }
}

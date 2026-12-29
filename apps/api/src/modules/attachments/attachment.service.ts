import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { BadRequestException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { and, desc, eq, ilike, inArray, sql } from 'drizzle-orm';
import { ERROR_CODES, type AttachmentCreateInput } from '@nexus/shared';
import { loadDocumentEntityNo } from '../../common/document-entity';
import { ENTITY_REGISTRY } from '../../common/entity-registry';
import { assertSafeUpload, LocalStorageProvider, sha256 } from '../../common/file-storage';
import type { Database } from '../../db/client';
import { fileAttachment, fileBlob, userAccount } from '../../db/schema';
import { withTenant } from '../../db/tenant-tx';
import { AuditService } from '../platform/audit.service';
import { DATABASE } from '../platform/database.token';
import { t } from '../../common/i18n';

export interface AttachmentRequestMeta {
  requestId?: string | null;
  clientIp?: string | null;
}

export const MAX_ATTACHMENT_BYTES = 5 * 1024 * 1024;
export const MAX_MULTIPART_BYTES = 50 * 1024 * 1024;

export function uploadRoot(): string {
  return process.env.NEXUS_UPLOAD_DIR || path.resolve(process.cwd(), '.data/uploads');
}

function safeFileName(name: string): string {
  return name.replace(/[\\/:*?"<>|\r\n]/g, '_').trim() || 'file';
}

@Injectable()
export class AttachmentService {
  constructor(
    @Inject(DATABASE) private readonly database: Database,
    private readonly audit: AuditService,
  ) {}

  private storage(): LocalStorageProvider {
    return new LocalStorageProvider(uploadRoot());
  }

  async list(tenantId: string, entityType: string, entityId: string) {
    return withTenant(this.database, tenantId, async (tx) => {
      const items = await tx
        .select({
          id: fileAttachment.id,
          entityType: fileAttachment.entityType,
          entityId: fileAttachment.entityId,
          fileName: fileAttachment.fileName,
          mimeType: fileAttachment.mimeType,
          size: fileAttachment.size,
          uploadedBy: fileAttachment.uploadedBy,
          uploadedByName: userAccount.displayName,
          createdAt: fileAttachment.createdAt,
        })
        .from(fileAttachment)
        .leftJoin(userAccount, eq(userAccount.id, fileAttachment.uploadedBy))
        .where(
          and(
            eq(fileAttachment.tenantId, tenantId),
            eq(fileAttachment.entityType, entityType),
            eq(fileAttachment.entityId, entityId),
          ),
        )
        .orderBy(desc(fileAttachment.createdAt));
      return { items };
    });
  }

  /** 附件中心概览：SQL 侧按实体类型聚合，避免大数据量下拉取全表到内存。 */
  async overview(tenantId: string) {
    return withTenant(this.database, tenantId, async (tx) => {
      const rows = await tx
        .select({
          entityType: fileAttachment.entityType,
          count: sql<number>`count(*)::int`,
          size: sql<number>`coalesce(sum(${fileAttachment.size}), 0)::bigint`,
        })
        .from(fileAttachment)
        .where(eq(fileAttachment.tenantId, tenantId))
        .groupBy(fileAttachment.entityType)
        .orderBy(desc(sql`count(*)`));
      let totalFiles = 0;
      let totalSize = 0;
      for (const row of rows) {
        totalFiles += row.count;
        totalSize += Number(row.size);
      }
      return {
        totalFiles,
        totalSize,
        byType: rows.map((row) => ({ entityType: row.entityType, count: row.count, size: Number(row.size) })),
      };
    });
  }

  /** 附件中心列表：跨全部实体类型的附件（含业务编号与上传人）。 */
  async listAll(
    tenantId: string,
    query: { entityType?: string; keyword?: string; page: number; size: number },
  ) {
    return withTenant(this.database, tenantId, async (tx) => {
      const conditions = [eq(fileAttachment.tenantId, tenantId)];
      if (query.entityType) conditions.push(eq(fileAttachment.entityType, query.entityType));
      if (query.keyword) conditions.push(ilike(fileAttachment.fileName, `%${query.keyword}%`)!);
      const where = and(...conditions);
      const [countRow] = await tx.select({ count: sql<number>`count(*)::int` }).from(fileAttachment).where(where);
      const rows = await tx
        .select({
          id: fileAttachment.id,
          entityType: fileAttachment.entityType,
          entityId: fileAttachment.entityId,
          fileName: fileAttachment.fileName,
          mimeType: fileAttachment.mimeType,
          size: fileAttachment.size,
          uploadedBy: fileAttachment.uploadedBy,
          uploadedByName: userAccount.displayName,
          createdAt: fileAttachment.createdAt,
        })
        .from(fileAttachment)
        .leftJoin(userAccount, eq(userAccount.id, fileAttachment.uploadedBy))
        .where(where)
        .orderBy(desc(fileAttachment.createdAt), desc(fileAttachment.id))
        .limit(query.size)
        .offset((query.page - 1) * query.size);

      const byType = new Map<string, Set<string>>();
      for (const row of rows) {
        const set = byType.get(row.entityType) ?? new Set<string>();
        set.add(row.entityId);
        byType.set(row.entityType, set);
      }
      const noMap = new Map<string, string | null>();
      for (const [type, ids] of byType) {
        const entry = ENTITY_REGISTRY[type];
        if (!entry) continue;
        const refs = await tx
          .select({
            id: entry.table.id,
            no: entry.noField ? entry.table[entry.noField] : entry.table.id,
          })
          .from(entry.table)
          .where(and(eq(entry.table.tenantId, tenantId), inArray(entry.table.id, [...ids])));
        for (const ref of refs) noMap.set(`${type}:${String((ref as { id: string }).id)}`, (ref as { no?: string | null }).no ?? null);
      }
      return {
        items: rows.map((row) => ({ ...row, entityNo: noMap.get(`${row.entityType}:${row.entityId}`) ?? null })),
        total: countRow?.count ?? 0,
        page: query.page,
        size: query.size,
      };
    });
  }

  async upload(tenantId: string, actorId: string, input: AttachmentCreateInput, meta: AttachmentRequestMeta) {
    const raw = input.contentBase64.replace(/^data:[^;]+;base64,/, '');
    const buffer = Buffer.from(raw, 'base64');
    if (buffer.length === 0 || buffer.toString('base64').slice(0, raw.length) !== raw) {
      throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message: t('err.the-file-content-is-empty-or-not-valid-base64') });
    }
    return this.uploadBuffer(tenantId, actorId, {
      fileName: input.fileName,
      mimeType: input.mimeType,
      entityType: input.entityType,
      entityId: input.entityId,
      buffer,
    }, meta, MAX_ATTACHMENT_BYTES);
  }

  /** 统一落盘、去重与写库：Base64 与 multipart 复用同一路径。 */
  async uploadBuffer(
    tenantId: string,
    actorId: string,
    input: { entityType: string; entityId: string; fileName: string; mimeType?: string; buffer: Buffer },
    meta: AttachmentRequestMeta,
    maxBytes = MAX_ATTACHMENT_BYTES,
  ) {
    const buffer = input.buffer;
    if (buffer.length === 0) {
      throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message: t('err.the-file-content-is-empty-or-not-valid-base64') });
    }
    if (buffer.length > maxBytes) {
      throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message: t('err.the-attachment-cannot-exceed-5mb') });
    }
    const safe = safeFileName(input.fileName).slice(0, 200);
    try {
      assertSafeUpload(safe, input.mimeType, buffer);
    } catch (err) {
      throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message: err instanceof Error ? err.message : '文件类型不被允许' });
    }
    const storage = this.storage();
    const digest = sha256(buffer);
    const mimeType = input.mimeType || 'application/octet-stream';
    return withTenant(this.database, tenantId, async (tx) => {
      const ref = await loadDocumentEntityNo(tx, tenantId, input.entityType, input.entityId);
      if (!ref) throw new NotFoundException({ code: ERROR_CODES.SYSTEM_NOT_FOUND, message: t('err.the-related-document-does-not-exist') });

      const blobWhere = and(eq(fileBlob.tenantId, tenantId), eq(fileBlob.sha256, digest));
      const [existingBlob] = await tx.select().from(fileBlob).where(blobWhere).limit(1);
      let storageKey = existingBlob?.storageKey;
      if (!storageKey || !storage.exists(storageKey)) {
        storageKey = `${tenantId}/${randomUUID()}`;
        storage.writeAtomic(storageKey, buffer);
        if (existingBlob) {
          await tx.update(fileBlob).set({ storageKey }).where(blobWhere);
        } else {
          await tx.insert(fileBlob).values({ sha256: digest, tenantId, size: buffer.length, mimeType, storageKey });
        }
      } else {
        await tx.update(fileBlob).set({ refCount: sql`${fileBlob.refCount} + 1` }).where(blobWhere);
      }

      const [row] = await tx
        .insert(fileAttachment)
        .values({
          tenantId,
          entityType: input.entityType,
          entityId: input.entityId,
          fileName: safe,
          mimeType,
          size: buffer.length,
          storageKey,
          uploadedBy: actorId,
        })
        .returning();
      await this.audit.record(tx, {
        tenantId,
        userId: actorId,
        action: 'attachment.upload',
        resourceType: input.entityType,
        resourceId: input.entityId,
        payload: { attachmentId: row.id, fileName: row.fileName, size: row.size, entityNo: ref.entityNo, deduplicated: Boolean(existingBlob) },
        ...meta,
      });
      return {
        id: row.id,
        entityType: row.entityType,
        entityId: row.entityId,
        fileName: row.fileName,
        mimeType: row.mimeType,
        size: row.size,
        uploadedBy: row.uploadedBy,
        createdAt: row.createdAt,
      };
    });
  }

  async getMeta(tenantId: string, id: string) {
    return withTenant(this.database, tenantId, async (tx) => {
      const [row] = await tx
        .select()
        .from(fileAttachment)
        .where(and(eq(fileAttachment.tenantId, tenantId), eq(fileAttachment.id, id)))
        .limit(1);
      if (!row) throw new NotFoundException({ code: ERROR_CODES.SYSTEM_NOT_FOUND, message: t('err.the-attachment-does-not-exist') });
      return row;
    });
  }

  readFile(row: { storageKey: string; fileName: string }): Buffer {
    const target = this.storage().resolveKey(row.storageKey);
    if (!fs.existsSync(target)) {
      throw new NotFoundException({ code: ERROR_CODES.SYSTEM_NOT_FOUND, message: t('err.the-attachment-file-is-missing-or-lost') });
    }
    return fs.readFileSync(target);
  }

  downloadStream(row: { storageKey: string }): { stream: ReturnType<typeof fs.createReadStream>; size: number } {
    try {
      return this.storage().readStream(row.storageKey);
    } catch {
      throw new NotFoundException({ code: ERROR_CODES.SYSTEM_NOT_FOUND, message: t('err.the-attachment-file-is-missing-or-lost') });
    }
  }

  async remove(tenantId: string, actorId: string, id: string, meta: AttachmentRequestMeta) {
    return withTenant(this.database, tenantId, async (tx) => {
      const [row] = await tx
        .delete(fileAttachment)
        .where(and(eq(fileAttachment.tenantId, tenantId), eq(fileAttachment.id, id)))
        .returning();
      if (!row) throw new NotFoundException({ code: ERROR_CODES.SYSTEM_NOT_FOUND, message: t('err.the-attachment-does-not-exist') });
      const [blob] = await tx.select().from(fileBlob).where(and(eq(fileBlob.tenantId, tenantId), eq(fileBlob.storageKey, row.storageKey))).limit(1);
      if (blob) {
        if (blob.refCount <= 1) {
          await tx.delete(fileBlob).where(and(eq(fileBlob.tenantId, tenantId), eq(fileBlob.sha256, blob.sha256)));
          this.storage().remove(row.storageKey);
        } else {
          await tx.update(fileBlob).set({ refCount: sql`${fileBlob.refCount} - 1` }).where(and(eq(fileBlob.tenantId, tenantId), eq(fileBlob.sha256, blob.sha256)));
        }
      } else {
        this.storage().remove(row.storageKey);
      }
      await this.audit.record(tx, {
        tenantId,
        userId: actorId,
        action: 'attachment.delete',
        resourceType: row.entityType,
        resourceId: row.entityId,
        payload: { attachmentId: row.id, fileName: row.fileName },
        ...meta,
      });
      return { ok: true as const };
    });
  }
}

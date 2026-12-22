import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { BadRequestException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { and, desc, eq, ilike, inArray, sql } from 'drizzle-orm';
import { ERROR_CODES, type AttachmentCreateInput } from '@nexus/shared';
import { loadDocumentEntityNo } from '../../common/document-entity';
import { ENTITY_REGISTRY } from '../../common/entity-registry';
import type { Database } from '../../db/client';
import { fileAttachment, userAccount } from '../../db/schema';
import { withTenant } from '../../db/tenant-tx';
import { AuditService } from '../platform/audit.service';
import { DATABASE } from '../platform/database.token';
import { t } from '../../common/i18n';

export interface AttachmentRequestMeta {
  requestId?: string | null;
  clientIp?: string | null;
}

export const MAX_ATTACHMENT_BYTES = 5 * 1024 * 1024;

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

  /** 附件中心概览：文件总数、占用字节与按实体类型的分布。 */
  async overview(tenantId: string) {
    return withTenant(this.database, tenantId, async (tx) => {
      const rows = await tx
        .select({ entityType: fileAttachment.entityType, size: fileAttachment.size })
        .from(fileAttachment)
        .where(eq(fileAttachment.tenantId, tenantId));
      let totalFiles = 0;
      let totalSize = 0;
      const byType = new Map<string, { entityType: string; count: number; size: number }>();
      for (const row of rows) {
        totalFiles += 1;
        totalSize += row.size;
        const bucket = byType.get(row.entityType) ?? { entityType: row.entityType, count: 0, size: 0 };
        bucket.count += 1;
        bucket.size += row.size;
        byType.set(row.entityType, bucket);
      }
      return {
        totalFiles,
        totalSize,
        byType: [...byType.values()].sort((a, b) => b.count - a.count),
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
    if (buffer.length === 0) {
      throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message: t('err.the-file-content-is-empty-or-not-valid-base64') });
    }
    if (buffer.length > MAX_ATTACHMENT_BYTES) {
      throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message: t('err.the-attachment-cannot-exceed-5mb') });
    }
    const storageKey = `${tenantId}/${randomUUID()}`;
    const filePath = path.join(uploadRoot(), storageKey);
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, buffer);
    try {
      return await withTenant(this.database, tenantId, async (tx) => {
        const ref = await loadDocumentEntityNo(tx, tenantId, input.entityType, input.entityId);
        if (!ref) throw new NotFoundException({ code: ERROR_CODES.SYSTEM_NOT_FOUND, message: t('err.the-related-document-does-not-exist') });
        const [row] = await tx
          .insert(fileAttachment)
          .values({
            tenantId,
            entityType: input.entityType,
            entityId: input.entityId,
            fileName: safeFileName(input.fileName).slice(0, 200),
            mimeType: input.mimeType || 'application/octet-stream',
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
          payload: { attachmentId: row.id, fileName: row.fileName, size: row.size, entityNo: ref.entityNo },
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
    } catch (error) {
      fs.rmSync(filePath, { force: true });
      throw error;
    }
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
    const filePath = path.join(uploadRoot(), row.storageKey);
    if (!fs.existsSync(filePath)) {
      throw new NotFoundException({ code: ERROR_CODES.SYSTEM_NOT_FOUND, message: t('err.the-attachment-file-is-missing-or-lost') });
    }
    return fs.readFileSync(filePath);
  }

  async remove(tenantId: string, actorId: string, id: string, meta: AttachmentRequestMeta) {
    return withTenant(this.database, tenantId, async (tx) => {
      const [row] = await tx
        .delete(fileAttachment)
        .where(and(eq(fileAttachment.tenantId, tenantId), eq(fileAttachment.id, id)))
        .returning();
      if (!row) throw new NotFoundException({ code: ERROR_CODES.SYSTEM_NOT_FOUND, message: t('err.the-attachment-does-not-exist') });
      fs.rmSync(path.join(uploadRoot(), row.storageKey), { force: true });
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

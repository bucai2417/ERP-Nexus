import { createHash } from 'node:crypto';
import { BadRequestException, ForbiddenException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { and, eq, inArray, sql } from 'drizzle-orm';
import { z } from 'zod';
import { PERMISSIONS as P } from '@nexus/shared';
import type { Database } from '../../../db/client';
import {
  aiChatAttachment,
  type ChatAttachmentKind, type ChatAttachmentMeta, type ChatAttachmentSnapshot,
} from '../../../db/schema';
import { withTenant } from '../../../db/tenant-tx';
import { t } from '../../../common/i18n';
import { AuditService } from '../../platform/audit.service';
import { DATABASE } from '../../platform/database.token';
import { isSessionLegalEntityAllowed, resolveAccessibleLegalEntities, resolvePermissions } from '../../identity/access';
import { scrub } from '../agent-model';
import { parseDocument } from './parsers';
import { deleteChatFile, readChatFile, saveChatFile } from './chat-file-store';
import type { RagActor } from './service';

export const MAX_CHAT_ATTACHMENT_BYTES = 7 * 1024 * 1024;
export const MAX_CHAT_ATTACHMENTS = 6;
export const MAX_ATTACHMENT_TEXT_CHARS = 200000;
export const MAX_ATTACHMENT_MIME = 'application/octet-stream';

export const chatAttachmentUploadSchema = z.object({
  fileName: z.string().trim().min(1).max(260),
  mimeType: z.string().trim().max(120).optional(),
  contentBase64: z.string().min(1).max(Math.ceil(MAX_CHAT_ATTACHMENT_BYTES * 4 / 3) + 1024),
}).strict();

export interface ChatAttachmentMetaInfo {
  requestId?: string;
  clientIp?: string;
}

export interface LoadedChatAttachment {
  snapshot: ChatAttachmentSnapshot;
  storageKey: string;
  extractedText: string | null;
}

const EXT_MIME: Record<string, string> = {
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', bmp: 'image/bmp',
  mp4: 'video/mp4', m4v: 'video/x-m4v', webm: 'video/webm', mov: 'video/quicktime', ogv: 'video/ogg',
  mp3: 'audio/mpeg', wav: 'audio/wav', ogg: 'audio/ogg', oga: 'audio/ogg', m4a: 'audio/mp4', aac: 'audio/aac', flac: 'audio/flac',
  pdf: 'application/pdf',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  txt: 'text/plain', md: 'text/markdown', csv: 'text/csv', json: 'application/json', xml: 'application/xml',
  html: 'text/html', htm: 'text/html', log: 'text/plain',
};

/** 可执行脚本与可携带脚本的格式一律拒绝上传。 */
const DENIED_EXT = new Set([
  'exe', 'dll', 'bat', 'cmd', 'com', 'msi', 'msp', 'ps1', 'psm1', 'sh', 'bash', 'zsh',
  'vbs', 'vbe', 'js', 'mjs', 'cjs', 'jse', 'wsf', 'wsh', 'hta', 'scr', 'pif', 'reg',
  'jar', 'apk', 'dmg', 'iso', 'lnk', 'svg', 'svgz',
]);

export const IMAGE_MIMES = new Set(['image/png', 'image/jpeg', 'image/gif', 'image/webp', 'image/bmp']);
export const VIDEO_MIMES = new Set(['video/mp4', 'video/webm', 'video/quicktime', 'video/x-m4v', 'video/ogg']);
export const AUDIO_MIMES = new Set(['audio/mpeg', 'audio/wav', 'audio/x-wav', 'audio/ogg', 'audio/mp4', 'audio/aac', 'audio/flac', 'audio/webm']);
const PARSE_DOC_EXT = new Set(['pdf', 'docx', 'xlsx', 'pptx']);
const PARSE_TEXT_EXT = new Set(['txt', 'md', 'csv', 'json', 'xml', 'html', 'htm', 'log']);

function safeFileName(name: string): string {
  return name.replace(/[\\/:*?"<>|\r\n\0]/g, '_').trim().slice(0, 260) || 'file';
}

export function chatAttachmentUrl(id: string): string {
  return `/api/v1/ai/chat/attachments/${id}/content`;
}

export function toAttachmentMeta(snapshot: ChatAttachmentSnapshot): ChatAttachmentMeta {
  return { ...snapshot, url: chatAttachmentUrl(snapshot.id) };
}

export function isInlineMedia(kind: string, mimeType: string): boolean {
  if (kind === 'image') return IMAGE_MIMES.has(mimeType);
  if (kind === 'video') return VIDEO_MIMES.has(mimeType);
  if (kind === 'audio') return AUDIO_MIMES.has(mimeType);
  return false;
}

function resolveType(fileName: string, rawMime?: string): { kind: ChatAttachmentKind; mimeType: string } {
  const ext = fileName.includes('.') ? fileName.split('.').pop()!.toLowerCase() : '';
  if (DENIED_EXT.has(ext)) {
    throw new BadRequestException(t('ai.chat.attach.unsupported', { name: fileName }));
  }
  const raw = (rawMime ?? '').split(';')[0].trim().toLowerCase();
  if (raw.includes('svg') || raw === 'text/javascript' || raw === 'application/javascript' || raw === 'application/x-msdownload') {
    throw new BadRequestException(t('ai.chat.attach.unsupported', { name: fileName }));
  }
  const mapped = ext === 'webm' && raw === 'audio/webm' ? 'audio/webm' : EXT_MIME[ext];
  const mimeType = mapped ?? (/^[a-z0-9][a-z0-9.+-]*\/[a-z0-9.+-]+$/i.test(raw) ? raw : MAX_ATTACHMENT_MIME);
  if (IMAGE_MIMES.has(mimeType)) return { kind: 'image', mimeType };
  if (VIDEO_MIMES.has(mimeType)) return { kind: 'video', mimeType };
  if (AUDIO_MIMES.has(mimeType)) return { kind: 'audio', mimeType };
  if (mimeType.startsWith('image/') || mimeType.startsWith('video/') || mimeType.startsWith('audio/')) {
    return { kind: 'file', mimeType: MAX_ATTACHMENT_MIME };
  }
  if (PARSE_DOC_EXT.has(ext) || mimeType === 'application/pdf' || mimeType === 'text/html'
    || /wordprocessingml|spreadsheetml|presentationml/.test(mimeType)) {
    return { kind: 'document', mimeType };
  }
  if (PARSE_TEXT_EXT.has(ext) || mimeType.startsWith('text/') || mimeType === 'application/json' || mimeType === 'application/xml') {
    return { kind: 'text', mimeType };
  }
  return { kind: 'file', mimeType: MAX_ATTACHMENT_MIME };
}

export function decodeChatAttachmentBase64(contentBase64: string): Buffer {
  const raw = contentBase64.replace(/^data:[^;]+;base64,/, '').replace(/\s+/g, '');
  const buffer = Buffer.from(raw, 'base64');
  if (!buffer.length) throw new BadRequestException(t('ai.chat.attach.empty'));
  if (buffer.length > MAX_CHAT_ATTACHMENT_BYTES) {
    throw new BadRequestException(t('ai.chat.attach.tooLarge', { max: '7MB' }));
  }
  return buffer;
}

function snapshotOf(row: typeof aiChatAttachment.$inferSelect): ChatAttachmentSnapshot {
  return {
    id: row.id, fileName: row.fileName, mimeType: row.mimeType, kind: row.kind,
    size: row.size, parsed: Boolean(row.extractedText), warnings: row.warnings ?? [],
  };
}

export function removeStoredFiles(keys: string[]): void {
  for (const key of keys) deleteChatFile(key);
}

@Injectable()
export class ChatAttachmentService {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    private readonly audit: AuditService,
  ) {}

  private scoped<T>(actor: RagActor, fn: (tx: Database) => Promise<T>) {
    return withTenant(this.db, actor.tenantId, async tx => {
      await tx.execute(sql`select set_config('app.user_id', ${actor.userId}, true)`);
      const live = await resolvePermissions(tx, actor.tenantId, actor.userId);
      const books = await resolveAccessibleLegalEntities(tx, actor.tenantId, actor.userId);
      if (!live || !isSessionLegalEntityAllowed(books, (actor as { legalEntityId?: string | null }).legalEntityId ?? null)) {
        throw new ForbiddenException(t('ai.answer.membershipChanged'));
      }
      if (!actor.permissions.every(code => live.permissions.includes(code))) {
        throw new ForbiddenException(t('ai.answer.authChanged'));
      }
      if (!live.permissions.includes(P.AI_ASSISTANT_USE)) {
        throw new ForbiddenException(t('ai.answer.noToolPermission'));
      }
      return fn(tx);
    });
  }

  async upload(
    actor: RagActor,
    input: { fileName: string; mimeType?: string; buffer: Buffer },
    meta: ChatAttachmentMetaInfo = {},
  ): Promise<ChatAttachmentMeta> {
    if (!input.buffer.length) throw new BadRequestException(t('ai.chat.attach.empty'));
    if (input.buffer.length > MAX_CHAT_ATTACHMENT_BYTES) {
      throw new BadRequestException(t('ai.chat.attach.tooLarge', { max: '7MB' }));
    }
    const fileName = safeFileName(input.fileName);
    const { kind, mimeType } = resolveType(fileName, input.mimeType);
    let extractedText: string | null = null;
    let pageCount: number | null = null;
    let warnings: string[] = [];
    if (kind === 'document' || kind === 'text') {
      try {
        const parsed = parseDocument(input.buffer, fileName, mimeType);
        extractedText = parsed.text.slice(0, MAX_ATTACHMENT_TEXT_CHARS);
        pageCount = parsed.pageCount ?? null;
        warnings = parsed.warnings.slice(0, 5);
      } catch (error) {
        warnings = [error instanceof Error
          ? scrub(error.message).slice(0, 200)
          : t('ai.chat.attach.parseFailed')];
      }
    } else if (kind === 'file') {
      warnings = [t('ai.chat.attach.notParsed')];
    }
    const storageKey = saveChatFile(actor.tenantId, input.buffer);
    const sha256 = createHash('sha256').update(input.buffer).digest('hex');
    try {
      const snapshot = await this.scoped(actor, async tx => {
        const [row] = await tx.insert(aiChatAttachment).values({
          tenantId: actor.tenantId, userId: actor.userId, fileName, mimeType, kind,
          size: input.buffer.length, storageKey, sha256, extractedText, pageCount, warnings,
        }).returning();
        await this.audit.record(tx, {
          tenantId: actor.tenantId, userId: actor.userId, ...meta,
          action: 'ai.chat.attachment.upload', resourceType: 'ai_chat_attachment', resourceId: row.id,
          payload: {
            attachmentId: row.id, fileName, mimeType, kind, size: row.size,
            parsed: Boolean(extractedText), warnings: warnings.length,
          },
        });
        return snapshotOf(row);
      });
      return toAttachmentMeta(snapshot);
    } catch (error) {
      deleteChatFile(storageKey);
      throw error;
    }
  }

  async loadForActor(actor: RagActor, ids: string[]): Promise<LoadedChatAttachment[]> {
    if (ids.length > MAX_CHAT_ATTACHMENTS) {
      throw new BadRequestException(t('ai.chat.attach.tooMany', { max: String(MAX_CHAT_ATTACHMENTS) }));
    }
    const unique = [...new Set(ids)];
    if (!unique.length) return [];
    const rows = await this.scoped(actor, tx => tx.select().from(aiChatAttachment).where(and(
      eq(aiChatAttachment.tenantId, actor.tenantId),
      eq(aiChatAttachment.userId, actor.userId),
      inArray(aiChatAttachment.id, unique),
    )));
    const byId = new Map(rows.map(row => [row.id, row]));
    const loaded: LoadedChatAttachment[] = [];
    for (const id of unique) {
      const row = byId.get(id);
      if (!row) throw new NotFoundException(t('ai.chat.attach.notFound'));
      loaded.push({ snapshot: snapshotOf(row), storageKey: row.storageKey, extractedText: row.extractedText });
    }
    return loaded;
  }

  async content(actor: RagActor, id: string) {
    const row = await this.scoped(actor, async tx => {
      const [found] = await tx.select().from(aiChatAttachment).where(and(
        eq(aiChatAttachment.tenantId, actor.tenantId),
        eq(aiChatAttachment.userId, actor.userId),
        eq(aiChatAttachment.id, id),
      )).limit(1);
      if (!found) throw new NotFoundException(t('ai.chat.attach.notFound'));
      return found;
    });
    const buffer = readChatFile(row.storageKey);
    if (!buffer) throw new NotFoundException(t('ai.chat.attach.missing'));
    return { row, buffer };
  }

  async remove(actor: RagActor, id: string, meta: ChatAttachmentMetaInfo = {}) {
    const removed = await this.scoped(actor, async tx => {
      const [row] = await tx.delete(aiChatAttachment).where(and(
        eq(aiChatAttachment.tenantId, actor.tenantId),
        eq(aiChatAttachment.userId, actor.userId),
        eq(aiChatAttachment.id, id),
      )).returning();
      if (!row) throw new NotFoundException(t('ai.chat.attach.notFound'));
      await this.audit.record(tx, {
        tenantId: actor.tenantId, userId: actor.userId, ...meta,
        action: 'ai.chat.attachment.delete', resourceType: 'ai_chat_attachment', resourceId: id,
        payload: { attachmentId: id, fileName: row.fileName, kind: row.kind, size: row.size },
      });
      return row;
    });
    deleteChatFile(removed.storageKey);
    return { ok: true as const };
  }

  /** 在调用方事务内删除指定附件记录并返回待清理的存储键（文件在事务提交后删除）。 */
  async purgeInTx(tx: Database, tenantId: string, userId: string, ids: string[]): Promise<string[]> {
    const unique = [...new Set(ids)].filter(Boolean);
    if (!unique.length) return [];
    const rows = await tx.delete(aiChatAttachment).where(and(
      eq(aiChatAttachment.tenantId, tenantId),
      eq(aiChatAttachment.userId, userId),
      inArray(aiChatAttachment.id, unique),
    )).returning({ storageKey: aiChatAttachment.storageKey });
    return rows.map(row => row.storageKey);
  }
}

import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  NotFoundException,
  Param,
  Post,
  Query,
  Req,
  Res,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { attachmentCreateSchema, ERROR_CODES, PERMISSIONS } from '@nexus/shared';
import { AgentTool } from '../../common/agent-tool.decorator';
import { ATTACHMENT_ENTITY_VIEW_PERMISSION } from '../../common/document-entity';
import { parsePageQuery } from '../../common/pagination';
import { RequirePermissions } from '../../common/permissions.decorator';
import { parseOrThrow } from '../../common/zod';
import type { AuthenticatedRequest } from '../identity/session.guard';
import { AttachmentService, MAX_ATTACHMENT_BYTES, MAX_MULTIPART_BYTES } from './attachment.service';
import { t } from '../../common/i18n';

function meta(req: AuthenticatedRequest) {
  return { requestId: req.id, clientIp: req.ip };
}

function assertEntityView(req: AuthenticatedRequest, entityType: string) {
  const required = ATTACHMENT_ENTITY_VIEW_PERMISSION[entityType];
  if (!required) throw new NotFoundException({ code: ERROR_CODES.SYSTEM_NOT_FOUND, message: t('err.unsupported-attachment-entity-type') });
  if (req.session!.permissions.includes(PERMISSIONS.ATTACHMENT_MANAGE)) return;
  if (!req.session!.permissions.includes(required)) {
    throw new ForbiddenException({ code: ERROR_CODES.PERM_DENIED, message: t('err.no-permission-to-view-this-document') });
  }
}

function parseRange(range: string, size: number): { start: number; end: number } | null {
  const match = /^bytes=(\d*)-(\d*)$/.exec(range.trim());
  if (!match) return null;
  const [, startRaw, endRaw] = match;
  if (!startRaw && !endRaw) return null;
  const start = startRaw ? Number(startRaw) : Math.max(0, size - Number(endRaw));
  const end = endRaw ? Math.min(Number(endRaw), size - 1) : size - 1;
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 0 || start > end || start >= size) return null;
  return { start, end };
}

@ApiTags('attachments')
@Controller('attachments')
export class AttachmentController {
  constructor(private readonly attachmentService: AttachmentService) {}

  @Get('overview')
  @RequirePermissions(PERMISSIONS.ATTACHMENT_MANAGE)
  overview(@Req() req: AuthenticatedRequest) {
    return this.attachmentService.overview(req.session!.tenantId);
  }

  @Get('all')
  @RequirePermissions(PERMISSIONS.ATTACHMENT_MANAGE)
  listAll(@Req() req: AuthenticatedRequest, @Query() query: Record<string, unknown>) {
    const page = parsePageQuery(query);
    return this.attachmentService.listAll(req.session!.tenantId, {
      entityType: typeof query.entityType === 'string' && query.entityType ? query.entityType : undefined,
      keyword: page.keyword,
      page: page.page,
      size: page.size,
    });
  }

  @Get()
  @AgentTool({ expose: 'deny' })
  list(@Req() req: AuthenticatedRequest, @Query() query: Record<string, unknown>) {
    const entityType = typeof query.entityType === 'string' ? query.entityType : '';
    const entityId = typeof query.entityId === 'string' ? query.entityId : '';
    if (!entityType || !entityId) {
      throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message: t('err.provide-entitytype-and-entityid') });
    }
    assertEntityView(req, entityType);
    return this.attachmentService.list(req.session!.tenantId, entityType, entityId);
  }

  @Post('multipart')
  @RequirePermissions(PERMISSIONS.ATTACHMENT_MANAGE)
  async uploadMultipart(@Req() req: AuthenticatedRequest) {
    const part = await req.file();
    if (!part) {
      throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message: t('err.the-file-content-is-empty-or-not-valid-base64') });
    }
    const fields = part.fields as Record<string, { value?: string } | undefined>;
    const entityType = fields.entityType?.value ?? '';
    const entityId = fields.entityId?.value ?? '';
    if (!entityType || !entityId) {
      await part.toBuffer();
      throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message: t('err.provide-entitytype-and-entityid') });
    }
    assertEntityView(req, entityType);
    const buffer = await part.toBuffer();
    if (buffer.length > MAX_MULTIPART_BYTES) {
      throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message: t('err.the-attachment-cannot-exceed-5mb') });
    }
    return this.attachmentService.uploadBuffer(req.session!.tenantId, req.session!.userId, {
      entityType,
      entityId,
      fileName: part.filename || 'file',
      mimeType: part.mimetype,
      buffer,
    }, meta(req), MAX_MULTIPART_BYTES);
  }

  @Post()
  @RequirePermissions(PERMISSIONS.ATTACHMENT_MANAGE)
  upload(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    const input = parseOrThrow(attachmentCreateSchema, body);
    assertEntityView(req, input.entityType);
    return this.attachmentService.upload(req.session!.tenantId, req.session!.userId, input, meta(req));
  }

  @Get(':id/download')
  @AgentTool({ expose: 'deny' })
  async download(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Query('inline') inline: string | undefined,
    @Res({ passthrough: true }) res: { header: (name: string, value: string) => void; status?: (code: number) => unknown },
  ) {
    const row = await this.attachmentService.getMeta(req.session!.tenantId, id);
    assertEntityView(req, row.entityType);
    const mime = (row.mimeType || 'application/octet-stream').split(';')[0].trim().toLowerCase();
    const isSafeInline = inline === '1' && ['image/png', 'image/jpeg', 'image/gif', 'image/webp', 'application/pdf'].includes(mime);
    const rangeHeader = req.headers.range;
    res.header('Accept-Ranges', 'bytes');
    res.header('Content-Type', mime);
    res.header('X-Content-Type-Options', 'nosniff');
    res.header(
      'Content-Disposition',
      `${isSafeInline ? 'inline' : 'attachment'}; filename="attachment"; filename*=UTF-8''${encodeURIComponent(row.fileName)}`,
    );
    if (typeof rangeHeader === 'string' && rangeHeader.includes('bytes=')) {
      const range = parseRange(rangeHeader, row.size);
      if (!range) {
        res.header('Content-Range', `bytes */${row.size}`);
        if (res.status) res.status(416);
        return { code: ERROR_CODES.VALIDATION_FAILED, message: '请求的文件范围无效' };
      }
      const { stream } = this.attachmentService.downloadStream(row);
      res.header('Content-Range', `bytes ${range.start}-${range.end}/${row.size}`);
      res.header('Content-Length', String(range.end - range.start + 1));
      if (res.status) res.status(206);
      return stream;
    }
    const { stream, size } = this.attachmentService.downloadStream(row);
    res.header('Content-Length', String(size));
    return stream;
  }

  @Delete(':id')
  @RequirePermissions(PERMISSIONS.ATTACHMENT_MANAGE)
  remove(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.attachmentService.remove(req.session!.tenantId, req.session!.userId, id, meta(req));
  }
}

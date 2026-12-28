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
import { AttachmentService } from './attachment.service';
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
    @Res({ passthrough: true }) res: { header: (name: string, value: string) => void },
  ) {
    const row = await this.attachmentService.getMeta(req.session!.tenantId, id);
    assertEntityView(req, row.entityType);
    const buffer = this.attachmentService.readFile(row);
    res.header('Content-Type', row.mimeType || 'application/octet-stream');
    res.header(
      'Content-Disposition',
      `attachment; filename="attachment"; filename*=UTF-8''${encodeURIComponent(row.fileName)}`,
    );
    return buffer;
  }

  @Delete(':id')
  @RequirePermissions(PERMISSIONS.ATTACHMENT_MANAGE)
  remove(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.attachmentService.remove(req.session!.tenantId, req.session!.userId, id, meta(req));
  }
}

import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  NotFoundException,
  Param,
  Patch,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import {
  ERROR_CODES,
  PERMISSIONS,
  printRecordCreateSchema,
  printTemplateCreateSchema,
  printTemplateUpdateSchema,
} from '@nexus/shared';
import { AgentTool } from '../../common/agent-tool.decorator';
import { DOCUMENT_ENTITY_VIEW_PERMISSION } from '../../common/document-entity';
import { RequirePermissions } from '../../common/permissions.decorator';
import { parseOrThrow } from '../../common/zod';
import type { AuthenticatedRequest } from '../identity/session.guard';
import { PrintService, isDocumentEntityType } from './print.service';
import { t } from '../../common/i18n';

function meta(req: AuthenticatedRequest) {
  return { requestId: req.id, clientIp: req.ip };
}

function assertEntityView(req: AuthenticatedRequest, entityType: string) {
  const required = DOCUMENT_ENTITY_VIEW_PERMISSION[entityType];
  if (!required) throw new NotFoundException({ code: ERROR_CODES.SYSTEM_NOT_FOUND, message: t('err.unsupported-document-type') });
  if (!req.session!.permissions.includes(required)) {
    throw new ForbiddenException({ code: ERROR_CODES.PERM_DENIED, message: t('err.no-permission-to-view-this-document') });
  }
}

@ApiTags('print')
@Controller('print')
export class PrintController {
  constructor(private readonly printService: PrintService) {}

  @Get('templates')
  @AgentTool({ expose: 'deny' })
  listTemplates(@Req() req: AuthenticatedRequest, @Query('entityType') entityType?: string) {
    return this.printService.listTemplates(req.session!.tenantId, typeof entityType === 'string' ? entityType : undefined);
  }

  @Post('templates')
  @RequirePermissions(PERMISSIONS.PRINT_MANAGE)
  createTemplate(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    return this.printService.createTemplate(
      req.session!.tenantId,
      req.session!.userId,
      parseOrThrow(printTemplateCreateSchema, body),
      meta(req),
    );
  }

  @Patch('templates/:id')
  @RequirePermissions(PERMISSIONS.PRINT_MANAGE)
  updateTemplate(@Req() req: AuthenticatedRequest, @Param('id') id: string, @Body() body: unknown) {
    return this.printService.updateTemplate(
      req.session!.tenantId,
      req.session!.userId,
      id,
      parseOrThrow(printTemplateUpdateSchema, body),
      meta(req),
    );
  }

  @Delete('templates/:id')
  @RequirePermissions(PERMISSIONS.PRINT_MANAGE)
  deleteTemplate(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.printService.deleteTemplate(req.session!.tenantId, req.session!.userId, id, meta(req));
  }

  @Get('render/:entity/:id')
  @AgentTool({ expose: 'deny' })
  render(@Req() req: AuthenticatedRequest, @Param('entity') entity: string, @Param('id') id: string) {
    if (!isDocumentEntityType(entity)) {
      throw new NotFoundException({ code: ERROR_CODES.SYSTEM_NOT_FOUND, message: t('err.unsupported-document-type') });
    }
    assertEntityView(req, entity);
    return this.printService.render(req.session!.tenantId, entity, id, {
      userId: req.session!.userId,
      orgUnitId: req.session!.orgUnitId ?? null,
    });
  }

  @Post('records')
  recordPrint(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    const input = parseOrThrow(printRecordCreateSchema, body);
    if (!isDocumentEntityType(input.entityType)) {
      throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message: t('err.unsupported-document-type') });
    }
    assertEntityView(req, input.entityType);
    return this.printService.recordPrint(req.session!.tenantId, req.session!.userId, input, meta(req));
  }
}

import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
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
  customFieldCreateSchema,
  customFieldUpdateSchema,
  customFieldValuesSetSchema,
} from '@nexus/shared';
import {
  CUSTOM_FIELD_OBJECT_MANAGE_PERMISSION,
  CUSTOM_FIELD_OBJECT_VIEW_PERMISSION,
} from '../../common/document-entity';
import { RequirePermissions } from '../../common/permissions.decorator';
import { parseOrThrow } from '../../common/zod';
import type { AuthenticatedRequest } from '../identity/session.guard';
import { CustomFieldService } from './custom-field.service';
import { t } from '../../common/i18n';

function meta(req: AuthenticatedRequest) {
  return { requestId: req.id, clientIp: req.ip };
}

@ApiTags('custom-fields')
@Controller('custom-fields')
export class CustomFieldController {
  constructor(private readonly customFieldService: CustomFieldService) {}

  @Get('definitions')
  listDefinitions(@Req() req: AuthenticatedRequest, @Query('objectType') objectType?: string) {
    return this.customFieldService.listDefinitions(
      req.session!.tenantId,
      typeof objectType === 'string' && objectType ? objectType : undefined,
    );
  }

  @Post('definitions')
  @RequirePermissions(PERMISSIONS.CUSTOM_FIELD_MANAGE)
  createDefinition(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    return this.customFieldService.createDefinition(
      req.session!.tenantId,
      req.session!.userId,
      parseOrThrow(customFieldCreateSchema, body),
      meta(req),
    );
  }

  @Patch('definitions/:id')
  @RequirePermissions(PERMISSIONS.CUSTOM_FIELD_MANAGE)
  updateDefinition(@Req() req: AuthenticatedRequest, @Param('id') id: string, @Body() body: unknown) {
    return this.customFieldService.updateDefinition(
      req.session!.tenantId,
      req.session!.userId,
      id,
      parseOrThrow(customFieldUpdateSchema, body),
      meta(req),
    );
  }

  @Delete('definitions/:id')
  @RequirePermissions(PERMISSIONS.CUSTOM_FIELD_MANAGE)
  deleteDefinition(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.customFieldService.deleteDefinition(req.session!.tenantId, req.session!.userId, id, meta(req));
  }

  @Get('values')
  getValues(@Req() req: AuthenticatedRequest, @Query() query: Record<string, unknown>) {
    const objectType = typeof query.objectType === 'string' ? query.objectType : '';
    const objectId = typeof query.objectId === 'string' ? query.objectId : '';
    const required = CUSTOM_FIELD_OBJECT_VIEW_PERMISSION[objectType];
    if (!required || !objectId) {
      throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message: t('err.provide-a-valid-objecttype-and-objectid') });
    }
    if (!req.session!.permissions.includes(required)) {
      throw new ForbiddenException({ code: ERROR_CODES.PERM_DENIED, message: t('err.no-permission-to-view-this-object') });
    }
    return this.customFieldService.getValues(req.session!.tenantId, objectType, objectId);
  }

  @Post('values')
  setValues(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    const input = parseOrThrow(customFieldValuesSetSchema, body);
    const required = CUSTOM_FIELD_OBJECT_MANAGE_PERMISSION[input.objectType];
    if (!req.session!.permissions.includes(required)) {
      throw new ForbiddenException({ code: ERROR_CODES.PERM_DENIED, message: t('err.no-permission-to-manage-this-object') });
    }
    return this.customFieldService.setValues(req.session!.tenantId, req.session!.userId, input, meta(req));
  }
}

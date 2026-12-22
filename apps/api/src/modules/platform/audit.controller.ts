import { BadRequestException, Controller, ForbiddenException, Get, Query, Req } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { ERROR_CODES, PERMISSIONS } from '@nexus/shared';
import { CHANGE_LOG_ENTITY_VIEW_PERMISSION } from '../../common/document-entity';
import { parsePageQuery } from '../../common/pagination';
import { RequirePermissions } from '../../common/permissions.decorator';
import type { AuthenticatedRequest } from '../identity/session.guard';
import { AuditService } from './audit.service';
import { ChangeLogService } from './change-log.service';
import { t } from '../../common/i18n';

@ApiTags('audit')
@Controller('audit')
export class AuditController {
  constructor(
    private readonly auditService: AuditService,
    private readonly changeLogService: ChangeLogService,
  ) {}

  @Get('events')
  @RequirePermissions(PERMISSIONS.SYSTEM_AUDIT_VIEW)
  listEvents(@Req() req: AuthenticatedRequest, @Query() query: Record<string, unknown>) {
    return this.auditService.listEvents(req.session!.tenantId, parsePageQuery(query));
  }

  /** 单据字段级变更历史：审计查看权限或对应实体的查看权限。 */
  @Get('changes')
  changes(@Req() req: AuthenticatedRequest, @Query() query: Record<string, unknown>) {
    const entityType = typeof query.entityType === 'string' ? query.entityType : '';
    const entityId = typeof query.entityId === 'string' ? query.entityId : '';
    const required = CHANGE_LOG_ENTITY_VIEW_PERMISSION[entityType];
    if (!required || !entityId) {
      throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message: t('err.provide-a-valid-entitytype-and-entityid') });
    }
    const perms = req.session!.permissions;
    if (!perms.includes(PERMISSIONS.SYSTEM_AUDIT_VIEW) && !perms.includes(required)) {
      throw new ForbiddenException({ code: ERROR_CODES.PERM_DENIED, message: t('err.no-permission-to-view-the-change-history-of-th') });
    }
    const page = typeof query.page === 'string' ? Number(query.page) : undefined;
    const size = typeof query.size === 'string' ? Number(query.size) : undefined;
    return this.changeLogService.list(req.session!.tenantId, { entityType, entityId, page, size });
  }
}

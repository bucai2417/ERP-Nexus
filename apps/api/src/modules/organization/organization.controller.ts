import { Body, Controller, ForbiddenException, Get, Param, Patch, Post, Query, Req } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { ERROR_CODES, PERMISSIONS, orgUnitCreateSchema, orgUnitUpdateSchema } from '@nexus/shared';
import { parsePageQuery } from '../../common/pagination';
import { RequirePermissions } from '../../common/permissions.decorator';
import { parseOrThrow } from '../../common/zod';
import type { AuthenticatedRequest } from '../identity/session.guard';
import { OrganizationService } from './organization.service';
import { t } from '../../common/i18n';

@ApiTags('organization')
@Controller('org')
export class OrganizationController {
  constructor(private readonly organizationService: OrganizationService) {}

  @Get('legal-entities')
  @RequirePermissions(PERMISSIONS.PLATFORM_ORG_VIEW)
  listLegalEntities(@Req() req: AuthenticatedRequest) {
    return this.organizationService.listLegalEntities(req.session!.tenantId);
  }

  @Get('units')
  listUnits(@Req() req: AuthenticatedRequest, @Query() query: Record<string, unknown>) {
    const perms = req.session!.permissions;
    if (!perms.includes(PERMISSIONS.PLATFORM_ORG_VIEW) && !perms.includes(PERMISSIONS.IDENTITY_USER_MANAGE)) {
      throw new ForbiddenException({ code: ERROR_CODES.PERM_DENIED, message: t('err.insufficient-permission') });
    }
    return this.organizationService.listOrgUnits(req.session!.tenantId, parsePageQuery(query));
  }

  @Post('units')
  @RequirePermissions(PERMISSIONS.PLATFORM_ORG_MANAGE)
  createUnit(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    const input = parseOrThrow(orgUnitCreateSchema, body);
    return this.organizationService.createOrgUnit(
      req.session!.tenantId,
      req.session!.userId,
      input,
      { requestId: req.id, clientIp: req.ip },
    );
  }

  @Patch('units/:id')
  @RequirePermissions(PERMISSIONS.PLATFORM_ORG_MANAGE)
  updateUnit(@Req() req: AuthenticatedRequest, @Param('id') id: string, @Body() body: unknown) {
    const input = parseOrThrow(orgUnitUpdateSchema, body);
    return this.organizationService.updateOrgUnit(
      req.session!.tenantId,
      req.session!.userId,
      id,
      input,
      { requestId: req.id, clientIp: req.ip },
    );
  }
}

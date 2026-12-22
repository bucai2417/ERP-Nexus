import { Body, Controller, ForbiddenException, Get, NotFoundException, Param, Patch, Post, Query, Req, Res } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { ERROR_CODES, PERMISSIONS, dataSourceCreateSchema, dataSourceUpdateSchema } from '@nexus/shared';
import { RequirePermissions } from '../../common/permissions.decorator';
import { parseOrThrow } from '../../common/zod';
import type { AuthenticatedRequest } from '../identity/session.guard';
import { DataService, EXPORT_ENTITIES } from './data.service';
import { t } from '../../common/i18n';

function meta(req: AuthenticatedRequest) {
  return { requestId: req.id, clientIp: req.ip };
}

@ApiTags('data')
@Controller('data')
export class DataController {
  constructor(private readonly dataService: DataService) {}

  @Get('overview')
  @RequirePermissions(PERMISSIONS.DATA_VIEW)
  overview(@Req() req: AuthenticatedRequest) {
    return this.dataService.overview(req.session!.tenantId);
  }

  @Get('export/:entity')
  async exportEntity(
    @Req() req: AuthenticatedRequest,
    @Param('entity') entity: string,
    @Query() query: Record<string, unknown>,
    @Res({ passthrough: true }) res: { header: (name: string, value: string) => void },
  ) {
    const def = EXPORT_ENTITIES[entity];
    if (!def) throw new NotFoundException({ code: ERROR_CODES.SYSTEM_NOT_FOUND, message: t('err.unsupported-export-entity') });
    const perms = req.session!.permissions;
    if (!perms.includes(PERMISSIONS.DATA_EXPORT) || !perms.includes(def.permission)) {
      throw new ForbiddenException({ code: ERROR_CODES.PERM_DENIED, message: t('err.no-permission-to-export-this-entity') });
    }
    const result = await this.dataService.exportCsv(
      req.session!.tenantId,
      { userId: req.session!.userId, orgUnitId: req.session!.orgUnitId ?? null },
      entity,
      {
        keyword: typeof query.keyword === 'string' ? query.keyword : undefined,
        status: typeof query.status === 'string' ? query.status : undefined,
      },
      meta(req),
    );
    res.header('Content-Type', 'text/csv; charset=utf-8');
    res.header('Content-Disposition', `attachment; filename="${result.filename}"`);
    return result.csv;
  }

  @Get('sources')
  @RequirePermissions(PERMISSIONS.DATA_VIEW)
  listSources(@Req() req: AuthenticatedRequest) {
    return this.dataService.listSources(req.session!.tenantId);
  }

  @Post('sources')
  @RequirePermissions(PERMISSIONS.DATA_MANAGE)
  createSource(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    return this.dataService.createSource(
      req.session!.tenantId,
      req.session!.userId,
      parseOrThrow(dataSourceCreateSchema, body),
      meta(req),
    );
  }

  @Patch('sources/:id')
  @RequirePermissions(PERMISSIONS.DATA_MANAGE)
  updateSource(@Req() req: AuthenticatedRequest, @Param('id') id: string, @Body() body: unknown) {
    return this.dataService.updateSource(
      req.session!.tenantId,
      req.session!.userId,
      id,
      parseOrThrow(dataSourceUpdateSchema, body),
      meta(req),
    );
  }

  @Post('sources/:id/test')
  @RequirePermissions(PERMISSIONS.DATA_MANAGE)
  testSource(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.dataService.testSource(req.session!.tenantId, id);
  }

  @Post('sources/:id/sync')
  @RequirePermissions(PERMISSIONS.DATA_MANAGE)
  syncSource(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.dataService.syncSource(req.session!.tenantId, req.session!.userId, id, meta(req));
  }

  @Get('sources/:id/runs')
  @RequirePermissions(PERMISSIONS.DATA_VIEW)
  listRuns(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.dataService.listRuns(req.session!.tenantId, id);
  }
}

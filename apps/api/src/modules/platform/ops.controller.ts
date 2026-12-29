import { Controller, ForbiddenException, Get, NotFoundException, Param, Post, Query, Req } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { ERROR_CODES, PERMISSIONS as P } from '@nexus/shared';
import { RequirePermissions } from '../../common/permissions.decorator';
import { t } from '../../common/i18n';
import type { AuthenticatedRequest } from '../identity/session.guard';
import { OpsService, type OpsQuery } from './ops.service';

@ApiTags('system')
@Controller('system/ops')
@RequirePermissions(P.SYSTEM_AUDIT_VIEW)
export class OpsController {
  constructor(private readonly ops: OpsService) {}

  private actorOf(req: AuthenticatedRequest) {
    return { tenantId: req.session!.tenantId, userId: req.session!.userId, permissions: req.session!.permissions };
  }

  private assertCanManage(req: AuthenticatedRequest) {
    if (!req.session!.permissions.includes(P.PLATFORM_TENANT_MANAGE)) {
      throw new ForbiddenException({ code: ERROR_CODES.PERM_DENIED, message: t('err.insufficient-permission') });
    }
  }

  @Get('overview')
  overview(@Req() req: AuthenticatedRequest) {
    return this.ops.overview(this.actorOf(req));
  }

  @Get('logs')
  logs(@Req() req: AuthenticatedRequest, @Query() query: OpsQuery) {
    return this.ops.logs(this.actorOf(req), query);
  }

  @Get('calls')
  calls(@Req() req: AuthenticatedRequest, @Query() query: OpsQuery) {
    return this.ops.calls(this.actorOf(req), query);
  }

  @Get('anomalies')
  anomalies(@Req() req: AuthenticatedRequest, @Query() query: OpsQuery) {
    return this.ops.anomalies(this.actorOf(req), query);
  }

  @Get('traces/:requestId')
  trace(@Req() req: AuthenticatedRequest, @Param('requestId') requestId: string) {
    return this.ops.trace(this.actorOf(req), requestId);
  }

  /** 异常扫描与确认均为运维管理动作，需租户管理权限。 */
  @Post('scan')
  @RequirePermissions(P.PLATFORM_TENANT_MANAGE)
  async scan(@Req() req: AuthenticatedRequest) {
    this.assertCanManage(req);
    return this.ops.scan(this.actorOf(req));
  }

  @Post('anomalies/:id/ack')
  @RequirePermissions(P.PLATFORM_TENANT_MANAGE)
  async acknowledge(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    this.assertCanManage(req);
    const updated = await this.ops.acknowledge(this.actorOf(req), id);
    if (!updated) throw new NotFoundException({ code: 'OPS_ANOMALY_NOT_FOUND', message: t('err.record-not-found') });
    return updated;
  }
}

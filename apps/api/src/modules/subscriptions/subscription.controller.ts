import { Body, Controller, Delete, Get, Param, Patch, Post, Req } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { PERMISSIONS, reportSubscriptionCreateSchema, reportSubscriptionUpdateSchema } from '@nexus/shared';
import { RequirePermissions } from '../../common/permissions.decorator';
import { parseOrThrow } from '../../common/zod';
import type { AuthenticatedRequest } from '../identity/session.guard';
import { SubscriptionService } from './subscription.service';

function meta(req: AuthenticatedRequest) {
  return { requestId: req.id, clientIp: req.ip };
}

@ApiTags('reports')
@Controller('reports/subscriptions')
@RequirePermissions(PERMISSIONS.REPORT_DASHBOARD_VIEW)
export class SubscriptionController {
  constructor(private readonly subscriptionService: SubscriptionService) {}

  @Get()
  list(@Req() req: AuthenticatedRequest) {
    return this.subscriptionService.list(req.session!.tenantId);
  }

  @Post()
  @RequirePermissions(PERMISSIONS.REPORT_DASHBOARD_VIEW, PERMISSIONS.SYSTEM_JOB_MANAGE)
  create(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    return this.subscriptionService.create(
      req.session!.tenantId,
      req.session!.userId,
      parseOrThrow(reportSubscriptionCreateSchema, body),
      meta(req),
    );
  }

  @Patch(':id')
  @RequirePermissions(PERMISSIONS.REPORT_DASHBOARD_VIEW, PERMISSIONS.SYSTEM_JOB_MANAGE)
  update(@Req() req: AuthenticatedRequest, @Param('id') id: string, @Body() body: unknown) {
    return this.subscriptionService.update(
      req.session!.tenantId,
      req.session!.userId,
      id,
      parseOrThrow(reportSubscriptionUpdateSchema, body),
      meta(req),
    );
  }

  @Delete(':id')
  @RequirePermissions(PERMISSIONS.REPORT_DASHBOARD_VIEW, PERMISSIONS.SYSTEM_JOB_MANAGE)
  remove(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.subscriptionService.remove(req.session!.tenantId, req.session!.userId, id, meta(req));
  }

  @Post(':id/run')
  @RequirePermissions(PERMISSIONS.REPORT_DASHBOARD_VIEW, PERMISSIONS.SYSTEM_JOB_MANAGE)
  run(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.subscriptionService.runById(req.session!.tenantId, req.session!.userId, id);
  }
}

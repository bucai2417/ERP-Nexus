import { Controller, Get, Req } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { PERMISSIONS } from '@nexus/shared';
import { RequirePermissions } from '../../common/permissions.decorator';
import type { AuthenticatedRequest } from '../identity/session.guard';
import { AlertsService } from './alerts.service';

@ApiTags('alerts')
@Controller('alerts')
export class AlertsController {
  constructor(private readonly alertsService: AlertsService) {}

  @Get()
  @RequirePermissions(PERMISSIONS.ALERT_VIEW)
  list(@Req() req: AuthenticatedRequest) {
    return this.alertsService.list(req.session!.tenantId);
  }
}

import { Controller, Get } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { PERMISSIONS } from '@nexus/shared';
import { getMetricsSnapshot } from '../../common/observability';
import { RequirePermissions } from '../../common/permissions.decorator';

@ApiTags('system')
@Controller('system')
export class MetricsController {
  @Get('metrics')
  @RequirePermissions(PERMISSIONS.SYSTEM_AUDIT_VIEW)
  metrics() {
    return getMetricsSnapshot();
  }
}

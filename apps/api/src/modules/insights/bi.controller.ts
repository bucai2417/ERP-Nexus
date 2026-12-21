import { Controller, Get, Inject, Req } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { PERMISSIONS as P } from '@nexus/shared';
import { RequirePermissions } from '../../common/permissions.decorator';
import type { AuthenticatedRequest } from '../identity/session.guard';
import { BiService } from './bi.service';

@ApiTags('bi')
@Controller('bi')
export class BiController {
  constructor(@Inject(BiService) private readonly biService: BiService) {}

  @Get('overview')
  @RequirePermissions(P.REPORT_DASHBOARD_VIEW)
  overview(@Req() req: AuthenticatedRequest) {
    const session = req.session!;
    return this.biService.overview({
      tenantId: session.tenantId,
      userId: session.userId,
      permissions: session.permissions,
      legalEntityId: session.legalEntityId ?? null,
    });
  }
}

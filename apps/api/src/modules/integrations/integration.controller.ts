import { Body, Controller, Delete, Get, Param, Patch, Post, Req } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { PERMISSIONS, integrationUpdateSchema } from '@nexus/shared';
import { RequirePermissions } from '../../common/permissions.decorator';
import { parseOrThrow } from '../../common/zod';
import type { AuthenticatedRequest } from '../identity/session.guard';
import { IntegrationService } from './integration.service';

function meta(req: AuthenticatedRequest) {
  return { requestId: req.id, clientIp: req.ip };
}

@ApiTags('integrations')
@Controller('integrations')
@RequirePermissions(PERMISSIONS.INTEGRATION_MANAGE)
export class IntegrationController {
  constructor(private readonly integrationService: IntegrationService) {}

  @Get()
  list(@Req() req: AuthenticatedRequest) {
    return this.integrationService.list(req.session!.tenantId);
  }

  @Patch(':provider')
  update(@Req() req: AuthenticatedRequest, @Param('provider') provider: string, @Body() body: unknown) {
    return this.integrationService.update(
      req.session!.tenantId,
      req.session!.userId,
      provider,
      parseOrThrow(integrationUpdateSchema, body ?? {}),
      meta(req),
    );
  }

  @Post(':provider/test')
  test(@Req() req: AuthenticatedRequest, @Param('provider') provider: string) {
    return this.integrationService.test(req.session!.tenantId, req.session!.userId, provider, meta(req));
  }

  @Delete(':provider')
  reset(@Req() req: AuthenticatedRequest, @Param('provider') provider: string) {
    return this.integrationService.reset(req.session!.tenantId, req.session!.userId, provider, meta(req));
  }
}

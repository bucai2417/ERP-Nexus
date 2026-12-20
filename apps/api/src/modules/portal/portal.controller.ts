import { Body, Controller, Get, Param, Post, Req } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { PERMISSIONS, portalFeedbackSchema, portalRemarkSchema, portalTokenCreateSchema } from '@nexus/shared';
import { RequirePermissions } from '../../common/permissions.decorator';
import { Public } from '../../common/public.decorator';
import { parseOrThrow } from '../../common/zod';
import type { AuthenticatedRequest } from '../identity/session.guard';
import { PortalService } from './portal.service';

@ApiTags('portal')
@Controller('portal/tokens')
export class PortalTokensController {
  constructor(private readonly portalService: PortalService) {}

  @Get()
  @RequirePermissions(PERMISSIONS.PORTAL_VIEW)
  list(@Req() req: AuthenticatedRequest) {
    return this.portalService.listTokens(req.session!.tenantId);
  }

  @Post()
  @RequirePermissions(PERMISSIONS.PORTAL_MANAGE)
  create(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    return this.portalService.createToken(
      req.session!.tenantId,
      req.session!.userId,
      parseOrThrow(portalTokenCreateSchema, body),
      { requestId: req.id, clientIp: req.ip },
    );
  }

  @Post(':id/revoke')
  @RequirePermissions(PERMISSIONS.PORTAL_MANAGE)
  revoke(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.portalService.revokeToken(req.session!.tenantId, req.session!.userId, id, {
      requestId: req.id,
      clientIp: req.ip,
    });
  }
}

@ApiTags('portal')
@Public()
@Controller('portal')
export class PortalPublicController {
  constructor(private readonly portalService: PortalService) {}

  @Get(':token')
  overview(@Param('token') token: string) {
    return this.portalService.getOverview(token);
  }

  @Post(':token/purchase-orders/:orderId/confirm')
  confirmOrder(
    @Req() req: AuthenticatedRequest,
    @Param('token') token: string,
    @Param('orderId') orderId: string,
    @Body() body: unknown,
  ) {
    const input = parseOrThrow(portalRemarkSchema, body ?? {});
    return this.portalService.confirmPurchaseOrder(token, orderId, input.remark ?? '', {
      requestId: req.id,
      clientIp: req.ip,
    });
  }

  @Post(':token/statement/confirm')
  confirmStatement(@Req() req: AuthenticatedRequest, @Param('token') token: string, @Body() body: unknown) {
    const input = parseOrThrow(portalRemarkSchema, body ?? {});
    return this.portalService.confirmStatement(token, input.remark ?? '', { requestId: req.id, clientIp: req.ip });
  }

  @Post(':token/feedback')
  feedback(@Req() req: AuthenticatedRequest, @Param('token') token: string, @Body() body: unknown) {
    const input = parseOrThrow(portalFeedbackSchema, body);
    return this.portalService.submitFeedback(token, input, { requestId: req.id, clientIp: req.ip });
  }
}

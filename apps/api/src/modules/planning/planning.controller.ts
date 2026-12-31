import { Body, Controller, Get, Post, Req } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { PERMISSIONS as P } from '@nexus/shared';
import { RequirePermissions } from '../../common/permissions.decorator';
import { parseOrThrow } from '../../common/zod';
import type { AuthenticatedRequest } from '../identity/session.guard';
import { MrpService } from './mrp.service';
import { mrpGeneratePurchaseSchema, MrpPurchaseService } from './mrp-purchase.service';

@ApiTags('manufacturing')
@Controller('manufacturing')
export class PlanningController {
  constructor(
    private readonly mrpService: MrpService,
    private readonly mrpPurchase: MrpPurchaseService,
  ) {}

  @Get('mrp')
  @RequirePermissions('manufacturing:view')
  mrp(@Req() req: AuthenticatedRequest) {
    return this.mrpService.getMaterialRequirements(req.session!.tenantId);
  }

  @Post('mrp/generate-purchase')
  @RequirePermissions(P.PURCHASE_ORDER_CREATE)
  generatePurchase(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    return this.mrpPurchase.generatePurchaseOrder(
      { tenantId: req.session!.tenantId, userId: req.session!.userId, permissions: req.session!.permissions },
      parseOrThrow(mrpGeneratePurchaseSchema, body),
      { requestId: req.headers['x-request-id'] as string | undefined, clientIp: req.ip },
    );
  }
}

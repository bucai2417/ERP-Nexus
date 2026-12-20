import { Body, Controller, Get, Param, Post, Req } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { PERMISSIONS, purchaseReturnCreateSchema, salesReturnCreateSchema } from '@nexus/shared';
import { RequirePermissions } from '../../common/permissions.decorator';
import { parseOrThrow } from '../../common/zod';
import type { AuthenticatedRequest } from '../identity/session.guard';
import { ReturnsService } from './returns.service';

@ApiTags('sales')
@Controller('sales')
export class SalesReturnController {
  constructor(private readonly returnsService: ReturnsService) {}

  @Get('orders/:id/returns')
  @RequirePermissions(PERMISSIONS.SALES_ORDER_VIEW)
  list(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.returnsService.listSalesReturns(req.session!.tenantId, req.session!.legalEntityId, id);
  }

  @Post('orders/:id/returns')
  @RequirePermissions(PERMISSIONS.SALES_DELIVERY_MANAGE)
  create(@Req() req: AuthenticatedRequest, @Param('id') id: string, @Body() body: unknown) {
    return this.returnsService.createSalesReturn(
      req.session!.tenantId,
      req.session!.userId,
      req.session!.legalEntityId,
      id,
      parseOrThrow(salesReturnCreateSchema, body),
      { requestId: req.id, clientIp: req.ip },
    );
  }
}

@ApiTags('purchase')
@Controller('purchase')
export class PurchaseReturnController {
  constructor(private readonly returnsService: ReturnsService) {}

  @Get('orders/:id/returns')
  @RequirePermissions(PERMISSIONS.PURCHASE_ORDER_VIEW)
  list(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.returnsService.listPurchaseReturns(req.session!.tenantId, req.session!.legalEntityId, id);
  }

  @Post('orders/:id/returns')
  @RequirePermissions(PERMISSIONS.PURCHASE_RECEIPT_MANAGE)
  create(@Req() req: AuthenticatedRequest, @Param('id') id: string, @Body() body: unknown) {
    return this.returnsService.createPurchaseReturn(
      req.session!.tenantId,
      req.session!.userId,
      req.session!.legalEntityId,
      id,
      parseOrThrow(purchaseReturnCreateSchema, body),
      { requestId: req.id, clientIp: req.ip },
    );
  }
}

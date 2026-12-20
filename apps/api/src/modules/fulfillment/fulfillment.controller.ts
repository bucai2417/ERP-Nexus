import { Body, Controller, Get, Param, Post, Req } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { PERMISSIONS, deliveryCreateSchema, goodsReceiptCreateSchema } from '@nexus/shared';
import { RequirePermissions } from '../../common/permissions.decorator';
import { parseOrThrow } from '../../common/zod';
import type { AuthenticatedRequest } from '../identity/session.guard';
import { FulfillmentService } from './fulfillment.service';

@ApiTags('purchase')
@Controller('purchase')
export class PurchaseReceiptController {
  constructor(private readonly fulfillment: FulfillmentService) {}

  @Get('orders/:id/receipts')
  @RequirePermissions(PERMISSIONS.PURCHASE_ORDER_VIEW)
  list(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.fulfillment.listPurchaseReceipts(req.session!.tenantId, req.session!.legalEntityId, id);
  }

  @Post('orders/:id/receipts')
  @RequirePermissions(PERMISSIONS.PURCHASE_RECEIPT_MANAGE)
  receive(@Req() req: AuthenticatedRequest, @Param('id') id: string, @Body() body: unknown) {
    return this.fulfillment.receivePurchaseOrder(
      req.session!.tenantId,
      req.session!.userId,
      req.session!.legalEntityId,
      id,
      parseOrThrow(goodsReceiptCreateSchema, body),
      { requestId: req.id, clientIp: req.ip },
    );
  }
}

@ApiTags('sales')
@Controller('sales')
export class SalesDeliveryController {
  constructor(private readonly fulfillment: FulfillmentService) {}

  @Get('orders/:id/deliveries')
  @RequirePermissions(PERMISSIONS.SALES_ORDER_VIEW)
  list(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.fulfillment.listSalesDeliveries(req.session!.tenantId, req.session!.legalEntityId, id);
  }

  @Post('orders/:id/deliveries')
  @RequirePermissions(PERMISSIONS.SALES_DELIVERY_MANAGE)
  deliver(@Req() req: AuthenticatedRequest, @Param('id') id: string, @Body() body: unknown) {
    return this.fulfillment.deliverSalesOrder(
      req.session!.tenantId,
      req.session!.userId,
      req.session!.legalEntityId,
      id,
      parseOrThrow(deliveryCreateSchema, body),
      { requestId: req.id, clientIp: req.ip },
    );
  }
}

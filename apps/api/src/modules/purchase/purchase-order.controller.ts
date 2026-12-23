import { Body, Controller, Get, Param, Patch, Post, Query, Req } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { PERMISSIONS, orderBatchActionSchema, purchaseOrderCreateSchema, purchaseOrderUpdateSchema } from '@nexus/shared';
import { parseOrderListSort, parsePageQuery } from '../../common/pagination';
import { RequirePermissions } from '../../common/permissions.decorator';
import { parseOrThrow } from '../../common/zod';
import type { AuthenticatedRequest } from '../identity/session.guard';
import { PurchaseOrderService, type PurchaseOrderQuery } from './purchase-order.service';

@ApiTags('purchase')
@Controller('purchase')
export class PurchaseOrderController {
  constructor(private readonly purchaseOrderService: PurchaseOrderService) {}

  @Get('orders')
  @RequirePermissions(PERMISSIONS.PURCHASE_ORDER_VIEW)
  listOrders(@Req() req: AuthenticatedRequest, @Query() query: Record<string, unknown>) {
    return this.purchaseOrderService.listPurchaseOrders(req.session!.tenantId, this.orderQuery(query), {
      userId: req.session!.userId,
      orgUnitId: req.session!.orgUnitId ?? null,
      legalEntityId: req.session!.legalEntityId ?? null,
    });
  }

  @Get('orders/:id')
  @RequirePermissions(PERMISSIONS.PURCHASE_ORDER_VIEW)
  getOrder(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.purchaseOrderService.getPurchaseOrder(req.session!.tenantId, id, {
      userId: req.session!.userId,
      orgUnitId: req.session!.orgUnitId ?? null,
      legalEntityId: req.session!.legalEntityId ?? null,
    });
  }

  @Post('orders')
  @RequirePermissions(PERMISSIONS.PURCHASE_ORDER_CREATE)
  createOrder(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    return this.purchaseOrderService.createPurchaseOrder(
      req.session!.tenantId,
      req.session!.userId,
      parseOrThrow(purchaseOrderCreateSchema, body),
      req.session!.legalEntityId,
      { requestId: req.id, clientIp: req.ip },
    );
  }

  @Patch('orders/:id')
  @RequirePermissions(PERMISSIONS.PURCHASE_ORDER_CREATE)
  updateOrder(@Req() req: AuthenticatedRequest, @Param('id') id: string, @Body() body: unknown) {
    return this.purchaseOrderService.updateDraft(
      req.session!.tenantId, req.session!.userId, id, parseOrThrow(purchaseOrderUpdateSchema, body),
      req.session!.orgUnitId ?? null, { requestId: req.id, clientIp: req.ip }, req.session!.legalEntityId ?? null,
    );
  }

  @Post('orders/batch-action')
  @RequirePermissions(PERMISSIONS.PURCHASE_ORDER_CREATE)
  batchAction(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    return this.purchaseOrderService.batchAction(
      req.session!.tenantId, req.session!.userId, parseOrThrow(orderBatchActionSchema, body),
      { requestId: req.id, clientIp: req.ip }, req.session!.legalEntityId ?? null,
    );
  }

  @Post('orders/:id/submit')
  @RequirePermissions(PERMISSIONS.PURCHASE_ORDER_CREATE)
  submitOrder(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.purchaseOrderService.submitPurchaseOrder(req.session!.tenantId, req.session!.userId, id, {
      requestId: req.id,
      clientIp: req.ip,
    }, req.session!.legalEntityId ?? null);
  }

  @Post('orders/:id/cancel')
  @RequirePermissions(PERMISSIONS.PURCHASE_ORDER_CREATE)
  cancelOrder(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.purchaseOrderService.cancelPurchaseOrder(req.session!.tenantId, req.session!.userId, id, {
      requestId: req.id,
      clientIp: req.ip,
    }, req.session!.legalEntityId ?? null);
  }

  private orderQuery(query: Record<string, unknown>): PurchaseOrderQuery {
    const page = parsePageQuery(query);
    return { ...page, status: typeof query.status === 'string' ? query.status : undefined, ...parseOrderListSort(query) };
  }
}

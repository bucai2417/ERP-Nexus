import { Body, Controller, Get, Param, Patch, Post, Query, Req } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { PERMISSIONS, orderBatchActionSchema, salesOrderCreateSchema, salesOrderUpdateSchema } from '@nexus/shared';
import { parseOrderListSort, parsePageQuery } from '../../common/pagination';
import { RequirePermissions } from '../../common/permissions.decorator';
import { AgentTool } from '../../common/agent-tool.decorator';
import { parseOrThrow } from '../../common/zod';
import type { AuthenticatedRequest } from '../identity/session.guard';
import { SalesOrderService, type SalesOrderQuery } from './sales-order.service';

@ApiTags('sales')
@Controller('sales')
export class SalesOrderController {
  constructor(private readonly salesOrderService: SalesOrderService) {}

  @Get('orders')
  @RequirePermissions(PERMISSIONS.SALES_ORDER_VIEW)
  @AgentTool({ summary: '按页、状态、关键字查询销售订单列表', risk: 'safe', tags: ['sales'] })
  listOrders(@Req() req: AuthenticatedRequest, @Query() query: Record<string, unknown>) {
    return this.salesOrderService.listSalesOrders(req.session!.tenantId, this.orderQuery(query), {
      userId: req.session!.userId,
      orgUnitId: req.session!.orgUnitId ?? null,
      legalEntityId: req.session!.legalEntityId ?? null,
    });
  }

  @Get('orders/:id')
  @RequirePermissions(PERMISSIONS.SALES_ORDER_VIEW)
  getOrder(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.salesOrderService.getSalesOrder(req.session!.tenantId, id, {
      userId: req.session!.userId,
      orgUnitId: req.session!.orgUnitId ?? null,
      legalEntityId: req.session!.legalEntityId ?? null,
    });
  }

  @Post('orders')
  @RequirePermissions(PERMISSIONS.SALES_ORDER_CREATE)
  createOrder(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    return this.salesOrderService.createSalesOrder(
      req.session!.tenantId,
      req.session!.userId,
      parseOrThrow(salesOrderCreateSchema, body),
      req.session!.legalEntityId,
      { requestId: req.id, clientIp: req.ip },
    );
  }

  @Patch('orders/:id')
  @RequirePermissions(PERMISSIONS.SALES_ORDER_CREATE)
  updateOrder(@Req() req: AuthenticatedRequest, @Param('id') id: string, @Body() body: unknown) {
    return this.salesOrderService.updateDraft(
      req.session!.tenantId, req.session!.userId, id, parseOrThrow(salesOrderUpdateSchema, body),
      req.session!.orgUnitId ?? null, { requestId: req.id, clientIp: req.ip }, req.session!.legalEntityId ?? null,
    );
  }

  @Post('orders/batch-action')
  @RequirePermissions(PERMISSIONS.SALES_ORDER_CREATE)
  batchAction(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    return this.salesOrderService.batchAction(
      req.session!.tenantId, req.session!.userId, parseOrThrow(orderBatchActionSchema, body),
      { requestId: req.id, clientIp: req.ip }, req.session!.legalEntityId ?? null,
    );
  }

  @Post('orders/:id/submit')
  @RequirePermissions(PERMISSIONS.SALES_ORDER_CREATE)
  submitOrder(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.salesOrderService.submitSalesOrder(req.session!.tenantId, req.session!.userId, id, {
      requestId: req.id,
      clientIp: req.ip,
    }, req.session!.legalEntityId ?? null);
  }

  @Post('orders/:id/cancel')
  @RequirePermissions(PERMISSIONS.SALES_ORDER_CREATE)
  cancelOrder(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.salesOrderService.cancelSalesOrder(req.session!.tenantId, req.session!.userId, id, {
      requestId: req.id,
      clientIp: req.ip,
    }, req.session!.legalEntityId ?? null);
  }

  @Post('orders/:id/complete')
  @RequirePermissions(PERMISSIONS.SALES_ORDER_APPROVE)
  completeOrder(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.salesOrderService.completeSalesOrder(req.session!.tenantId, req.session!.userId, id, {
      requestId: req.id,
      clientIp: req.ip,
    }, req.session!.legalEntityId ?? null);
  }

  private orderQuery(query: Record<string, unknown>): SalesOrderQuery {
    const page = parsePageQuery(query);
    return { ...page, status: typeof query.status === 'string' ? query.status : undefined, ...parseOrderListSort(query) };
  }
}

import { Body, Controller, Get, Param, Post, Query, Req } from '@nestjs/common';
import { ApiHeader, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { PERMISSIONS, inventoryMovementSchema, openingStockCreateSchema, stockCountCreateSchema, stockCountReviewSchema, stockTransferCreateSchema, warehouseCreateSchema } from '@nexus/shared';
import { parsePageQuery } from '../../common/pagination';
import { RequirePermissions } from '../../common/permissions.decorator';
import { AgentTool } from '../../common/agent-tool.decorator';
import { parseOrThrow } from '../../common/zod';
import type { AuthenticatedRequest } from '../identity/session.guard';
import { InventoryService, type InventoryQuery, type StockCountQuery } from './inventory.service';

@ApiTags('inventory')
@Controller('inventory')
export class InventoryController {
  constructor(private readonly inventoryService: InventoryService) {}

  @Get('summary')
  @RequirePermissions(PERMISSIONS.INVENTORY_STOCK_VIEW)
  @AgentTool({ summary: '查询各物料分单位可用库存汇总', risk: 'safe', tags: ['inventory'] })
  getSummary(@Req() req: AuthenticatedRequest) {
    return this.inventoryService.getSummary(req.session!.tenantId);
  }

  @Get('warehouses')
  @RequirePermissions(PERMISSIONS.INVENTORY_STOCK_VIEW)
  listWarehouses(@Req() req: AuthenticatedRequest, @Query() query: Record<string, unknown>) {
    return this.inventoryService.listWarehouses(req.session!.tenantId, parsePageQuery(query));
  }

  @Post('warehouses')
  @RequirePermissions(PERMISSIONS.INVENTORY_WAREHOUSE_MANAGE)
  createWarehouse(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    return this.inventoryService.createWarehouse(
      req.session!.tenantId,
      req.session!.userId,
      parseOrThrow(warehouseCreateSchema, body),
      { requestId: req.id, clientIp: req.ip },
    );
  }

  @Get('balances')
  @RequirePermissions(PERMISSIONS.INVENTORY_STOCK_VIEW)
  listBalances(@Req() req: AuthenticatedRequest, @Query() query: Record<string, unknown>) {
    return this.inventoryService.listBalances(req.session!.tenantId, this.inventoryQuery(query));
  }

  @Get('transactions')
  @RequirePermissions(PERMISSIONS.INVENTORY_STOCK_VIEW)
  listTransactions(@Req() req: AuthenticatedRequest, @Query() query: Record<string, unknown>) {
    return this.inventoryService.listTransactions(req.session!.tenantId, this.inventoryQuery(query));
  }

  @Get('batches')
  @RequirePermissions(PERMISSIONS.INVENTORY_STOCK_VIEW)
  listBatches(@Req() req: AuthenticatedRequest, @Query() query: Record<string, unknown>) {
    return this.inventoryService.listBatches(req.session!.tenantId, this.inventoryQuery(query));
  }

  @Get('valuation')
  @RequirePermissions(PERMISSIONS.INVENTORY_STOCK_VIEW)
  getValuation(@Req() req: AuthenticatedRequest) {
    return this.inventoryService.getValuation(req.session!.tenantId);
  }

  @Get('trace')
  @RequirePermissions(PERMISSIONS.INVENTORY_STOCK_VIEW)
  traceBatch(@Req() req: AuthenticatedRequest, @Query('batchNo') batchNo: string) {
    return this.inventoryService.traceBatch(req.session!.tenantId, typeof batchNo === 'string' ? batchNo : '');
  }

  @Post('opening')
  @RequirePermissions(PERMISSIONS.INVENTORY_STOCK_MANAGE)
  createOpeningStock(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    return this.inventoryService.createOpeningStock(
      req.session!.tenantId,
      req.session!.userId,
      parseOrThrow(openingStockCreateSchema, body),
      { requestId: req.id, clientIp: req.ip },
    );
  }

  @Post('movements')
  @ApiHeader({ name: 'Idempotency-Key', required: false, description: '24 小时内重复提交返回原记账结果' })
  @RequirePermissions(PERMISSIONS.INVENTORY_STOCK_MANAGE)
  createMovement(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    return this.inventoryService.createMovement(
      req.session!.tenantId,
      req.session!.userId,
      parseOrThrow(inventoryMovementSchema, body),
      { requestId: req.id, clientIp: req.ip },
      parseOrThrow(z.string().trim().min(1).max(100).optional(), req.headers['idempotency-key']),
    );
  }

  @Post('transfers')
  @RequirePermissions(PERMISSIONS.INVENTORY_STOCK_MANAGE)
  createTransfer(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    return this.inventoryService.createTransfer(
      req.session!.tenantId,
      req.session!.userId,
      req.session!.legalEntityId,
      parseOrThrow(stockTransferCreateSchema, body),
      { requestId: req.id, clientIp: req.ip },
    );
  }

  @Get('counts')
  @RequirePermissions(PERMISSIONS.INVENTORY_STOCK_VIEW)
  listStockCounts(@Req() req: AuthenticatedRequest, @Query() query: Record<string, unknown>) {
    return this.inventoryService.listStockCounts(req.session!.tenantId, this.stockCountQuery(query));
  }

  @Get('counts/:id')
  @RequirePermissions(PERMISSIONS.INVENTORY_STOCK_VIEW)
  getStockCount(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.inventoryService.getStockCount(req.session!.tenantId, id);
  }

  @Post('counts')
  @RequirePermissions(PERMISSIONS.INVENTORY_STOCK_MANAGE)
  createStockCount(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    return this.inventoryService.createStockCount(
      req.session!.tenantId,
      req.session!.userId,
      req.session!.legalEntityId,
      parseOrThrow(stockCountCreateSchema, body),
      { requestId: req.id, clientIp: req.ip },
    );
  }

  @Post('counts/:id/approve')
  @RequirePermissions(PERMISSIONS.INVENTORY_STOCK_MANAGE)
  approveStockCount(@Req() req: AuthenticatedRequest, @Param('id') id: string, @Body() body: unknown) {
    return this.inventoryService.approveStockCount(
      req.session!.tenantId,
      req.session!.userId,
      id,
      parseOrThrow(stockCountReviewSchema, body ?? {}),
      { requestId: req.id, clientIp: req.ip },
    );
  }

  @Post('counts/:id/reject')
  @RequirePermissions(PERMISSIONS.INVENTORY_STOCK_MANAGE)
  rejectStockCount(@Req() req: AuthenticatedRequest, @Param('id') id: string, @Body() body: unknown) {
    return this.inventoryService.rejectStockCount(
      req.session!.tenantId,
      req.session!.userId,
      id,
      parseOrThrow(stockCountReviewSchema, body ?? {}),
      { requestId: req.id, clientIp: req.ip },
    );
  }

  private stockCountQuery(query: Record<string, unknown>): StockCountQuery {
    return {
      ...parsePageQuery(query),
      status: typeof query.status === 'string' ? query.status : undefined,
      warehouseId: parseOrThrow(z.string().uuid().optional(), query.warehouseId),
    };
  }

  private inventoryQuery(query: Record<string, unknown>): InventoryQuery {
    const page = parsePageQuery(query);
    return {
      ...page,
      warehouseId: parseOrThrow(z.string().uuid().optional(), query.warehouseId),
      materialId: parseOrThrow(z.string().uuid().optional(), query.materialId),
    };
  }
}

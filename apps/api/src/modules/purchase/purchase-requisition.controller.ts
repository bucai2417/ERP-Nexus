import { Body, Controller, Get, Param, Patch, Post, Query, Req } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import {
  PERMISSIONS,
  purchaseRequisitionCreateSchema,
  purchaseRequisitionReviewSchema,
  purchaseRequisitionUpdateSchema,
} from '@nexus/shared';
import { parsePageQuery } from '../../common/pagination';
import { RequirePermissions } from '../../common/permissions.decorator';
import { parseOrThrow } from '../../common/zod';
import type { AuthenticatedRequest } from '../identity/session.guard';
import { PurchaseRequisitionService, type RequisitionQuery } from './purchase-requisition.service';

@ApiTags('purchase')
@Controller('purchase')
export class PurchaseRequisitionController {
  constructor(private readonly requisitionService: PurchaseRequisitionService) {}

  @Get('requisitions')
  @RequirePermissions(PERMISSIONS.PURCHASE_ORDER_VIEW)
  listRequisitions(@Req() req: AuthenticatedRequest, @Query() query: Record<string, unknown>) {
    return this.requisitionService.listRequisitions(req.session!.tenantId, this.requisitionQuery(query), {
      userId: req.session!.userId,
      orgUnitId: req.session!.orgUnitId ?? null,
    });
  }

  @Get('requisitions/:id')
  @RequirePermissions(PERMISSIONS.PURCHASE_ORDER_VIEW)
  getRequisition(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.requisitionService.getRequisition(req.session!.tenantId, id, {
      userId: req.session!.userId,
      orgUnitId: req.session!.orgUnitId ?? null,
    });
  }

  @Post('requisitions')
  @RequirePermissions(PERMISSIONS.PURCHASE_ORDER_CREATE)
  createRequisition(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    return this.requisitionService.createRequisition(
      req.session!.tenantId,
      req.session!.userId,
      req.session!.legalEntityId,
      parseOrThrow(purchaseRequisitionCreateSchema, body),
      { requestId: req.id, clientIp: req.ip },
    );
  }

  @Patch('requisitions/:id')
  @RequirePermissions(PERMISSIONS.PURCHASE_ORDER_CREATE)
  updateRequisition(@Req() req: AuthenticatedRequest, @Param('id') id: string, @Body() body: unknown) {
    return this.requisitionService.updateDraft(
      req.session!.tenantId,
      req.session!.userId,
      id,
      parseOrThrow(purchaseRequisitionUpdateSchema, body),
      req.session!.orgUnitId ?? null,
      { requestId: req.id, clientIp: req.ip },
    );
  }

  @Post('requisitions/:id/submit')
  @RequirePermissions(PERMISSIONS.PURCHASE_ORDER_CREATE)
  submitRequisition(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.requisitionService.submitRequisition(
      req.session!.tenantId, req.session!.userId, id, req.session!.orgUnitId ?? null,
      { requestId: req.id, clientIp: req.ip },
    );
  }

  @Post('requisitions/:id/approve')
  @RequirePermissions(PERMISSIONS.PURCHASE_ORDER_APPROVE)
  approveRequisition(@Req() req: AuthenticatedRequest, @Param('id') id: string, @Body() body: unknown) {
    return this.requisitionService.approveRequisition(
      req.session!.tenantId, req.session!.userId, id,
      parseOrThrow(purchaseRequisitionReviewSchema, body ?? {}), req.session!.orgUnitId ?? null,
      { requestId: req.id, clientIp: req.ip },
    );
  }

  @Post('requisitions/:id/reject')
  @RequirePermissions(PERMISSIONS.PURCHASE_ORDER_APPROVE)
  rejectRequisition(@Req() req: AuthenticatedRequest, @Param('id') id: string, @Body() body: unknown) {
    return this.requisitionService.rejectRequisition(
      req.session!.tenantId, req.session!.userId, id,
      parseOrThrow(purchaseRequisitionReviewSchema, body ?? {}), req.session!.orgUnitId ?? null,
      { requestId: req.id, clientIp: req.ip },
    );
  }

  @Post('requisitions/:id/cancel')
  @RequirePermissions(PERMISSIONS.PURCHASE_ORDER_CREATE)
  cancelRequisition(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.requisitionService.cancelRequisition(
      req.session!.tenantId, req.session!.userId, id, req.session!.orgUnitId ?? null,
      { requestId: req.id, clientIp: req.ip },
    );
  }

  @Post('requisitions/:id/convert')
  @RequirePermissions(PERMISSIONS.PURCHASE_ORDER_CREATE)
  convertRequisition(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.requisitionService.convertRequisition(
      req.session!.tenantId, req.session!.userId, id, req.session!.orgUnitId ?? null,
      { requestId: req.id, clientIp: req.ip },
    );
  }

  private requisitionQuery(query: Record<string, unknown>): RequisitionQuery {
    return { ...parsePageQuery(query), status: typeof query.status === 'string' ? query.status : undefined };
  }
}

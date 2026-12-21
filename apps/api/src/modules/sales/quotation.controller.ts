import { Body, Controller, Get, Param, Patch, Post, Query, Req } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { PERMISSIONS, quotationCreateSchema, quotationUpdateSchema } from '@nexus/shared';
import { parsePageQuery } from '../../common/pagination';
import { RequirePermissions } from '../../common/permissions.decorator';
import { parseOrThrow } from '../../common/zod';
import type { AuthenticatedRequest } from '../identity/session.guard';
import { QuotationService, type QuotationQuery } from './quotation.service';

@ApiTags('sales')
@Controller('sales')
export class QuotationController {
  constructor(private readonly quotationService: QuotationService) {}

  @Get('quotations')
  @RequirePermissions(PERMISSIONS.SALES_ORDER_VIEW)
  listQuotations(@Req() req: AuthenticatedRequest, @Query() query: Record<string, unknown>) {
    return this.quotationService.listQuotations(req.session!.tenantId, this.quotationQuery(query), {
      userId: req.session!.userId,
      orgUnitId: req.session!.orgUnitId ?? null,
    });
  }

  @Get('quotations/:id')
  @RequirePermissions(PERMISSIONS.SALES_ORDER_VIEW)
  getQuotation(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.quotationService.getQuotation(req.session!.tenantId, id, {
      userId: req.session!.userId,
      orgUnitId: req.session!.orgUnitId ?? null,
    });
  }

  @Post('quotations')
  @RequirePermissions(PERMISSIONS.SALES_ORDER_CREATE)
  createQuotation(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    return this.quotationService.createQuotation(
      req.session!.tenantId,
      req.session!.userId,
      req.session!.legalEntityId,
      parseOrThrow(quotationCreateSchema, body),
      { requestId: req.id, clientIp: req.ip },
    );
  }

  @Patch('quotations/:id')
  @RequirePermissions(PERMISSIONS.SALES_ORDER_CREATE)
  updateQuotation(@Req() req: AuthenticatedRequest, @Param('id') id: string, @Body() body: unknown) {
    return this.quotationService.updateDraft(
      req.session!.tenantId,
      req.session!.userId,
      id,
      parseOrThrow(quotationUpdateSchema, body),
      req.session!.orgUnitId ?? null,
      { requestId: req.id, clientIp: req.ip },
    );
  }

  @Post('quotations/:id/send')
  @RequirePermissions(PERMISSIONS.SALES_ORDER_CREATE)
  sendQuotation(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.quotationService.sendQuotation(
      req.session!.tenantId, req.session!.userId, id, req.session!.orgUnitId ?? null,
      { requestId: req.id, clientIp: req.ip },
    );
  }

  @Post('quotations/:id/accept')
  @RequirePermissions(PERMISSIONS.SALES_ORDER_CREATE)
  acceptQuotation(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.quotationService.acceptQuotation(
      req.session!.tenantId, req.session!.userId, id, req.session!.orgUnitId ?? null,
      { requestId: req.id, clientIp: req.ip },
    );
  }

  @Post('quotations/:id/cancel')
  @RequirePermissions(PERMISSIONS.SALES_ORDER_CREATE)
  cancelQuotation(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.quotationService.cancelQuotation(
      req.session!.tenantId, req.session!.userId, id, req.session!.orgUnitId ?? null,
      { requestId: req.id, clientIp: req.ip },
    );
  }

  private quotationQuery(query: Record<string, unknown>): QuotationQuery {
    return { ...parsePageQuery(query), status: typeof query.status === 'string' ? query.status : undefined };
  }
}

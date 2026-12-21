import { Body, Controller, Get, Param, Post, Query, Req } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { PERMISSIONS, financePaymentCreateSchema, financePaymentReviewSchema, invoiceCreateSchema } from '@nexus/shared';
import { parsePageQuery } from '../../common/pagination';
import { RequirePermissions } from '../../common/permissions.decorator';
import { parseOrThrow } from '../../common/zod';
import type { AuthenticatedRequest } from '../identity/session.guard';
import { FinanceService, type FinancePaymentQuery } from './finance.service';

@ApiTags('finance')
@Controller('finance')
export class FinanceController {
  constructor(private readonly financeService: FinanceService) {}

  @Get('summary')
  @RequirePermissions(PERMISSIONS.FINANCE_PAYMENT_VIEW)
  summary(@Req() req: AuthenticatedRequest) {
    return this.financeService.getSummary(req.session!.tenantId, req.session!.legalEntityId);
  }

  @Get('receivables')
  @RequirePermissions(PERMISSIONS.FINANCE_PAYMENT_VIEW)
  receivables(@Req() req: AuthenticatedRequest, @Query() query: Record<string, unknown>) {
    return this.financeService.listReceivables(req.session!.tenantId, req.session!.legalEntityId, parsePageQuery(query));
  }

  @Get('payables')
  @RequirePermissions(PERMISSIONS.FINANCE_PAYMENT_VIEW)
  payables(@Req() req: AuthenticatedRequest, @Query() query: Record<string, unknown>) {
    return this.financeService.listPayables(req.session!.tenantId, req.session!.legalEntityId, parsePageQuery(query));
  }

  @Get('payments')
  @RequirePermissions(PERMISSIONS.FINANCE_PAYMENT_VIEW)
  payments(@Req() req: AuthenticatedRequest, @Query() query: Record<string, unknown>) {
    const page = parsePageQuery(query);
    const paymentQuery: FinancePaymentQuery = {
      ...page,
      direction: typeof query.direction === 'string' ? query.direction : undefined,
    };
    return this.financeService.listPayments(req.session!.tenantId, req.session!.legalEntityId, paymentQuery);
  }

  @Get('invoices')
  @RequirePermissions(PERMISSIONS.FINANCE_INVOICE_VIEW)
  invoices(@Req() req: AuthenticatedRequest, @Query() query: Record<string, unknown>) {
    const page = parsePageQuery(query);
    return this.financeService.listInvoices(req.session!.tenantId, req.session!.legalEntityId, {
      ...page,
      invoiceType: typeof query.invoiceType === 'string' ? query.invoiceType : undefined,
    });
  }

  @Post('invoices')
  @RequirePermissions(PERMISSIONS.FINANCE_INVOICE_MANAGE)
  createInvoice(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    return this.financeService.createInvoice(
      req.session!.tenantId,
      req.session!.userId,
      req.session!.legalEntityId,
      parseOrThrow(invoiceCreateSchema, body),
      { requestId: req.id, clientIp: req.ip },
    );
  }

  @Post('invoices/:id/void')
  @RequirePermissions(PERMISSIONS.FINANCE_INVOICE_MANAGE)
  voidInvoice(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.financeService.voidInvoice(req.session!.tenantId, req.session!.userId, req.session!.legalEntityId, id, {
      requestId: req.id,
      clientIp: req.ip,
    });
  }

  @Post('payments')
  @RequirePermissions(PERMISSIONS.FINANCE_PAYMENT_MANAGE)
  createPayment(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    return this.financeService.createPayment(
      req.session!.tenantId,
      req.session!.userId,
      req.session!.legalEntityId,
      parseOrThrow(financePaymentCreateSchema, body),
      { requestId: req.id, clientIp: req.ip },
    );
  }

  @Post('payments/:id/approve')
  @RequirePermissions(PERMISSIONS.FINANCE_PAYMENT_MANAGE)
  approvePayment(@Req() req: AuthenticatedRequest, @Param('id') id: string, @Body() body: unknown) {
    return this.financeService.approvePayment(
      req.session!.tenantId,
      req.session!.userId,
      id,
      parseOrThrow(financePaymentReviewSchema, body ?? {}),
      { requestId: req.id, clientIp: req.ip },
    );
  }

  @Post('payments/:id/reject')
  @RequirePermissions(PERMISSIONS.FINANCE_PAYMENT_MANAGE)
  rejectPayment(@Req() req: AuthenticatedRequest, @Param('id') id: string, @Body() body: unknown) {
    return this.financeService.rejectPayment(
      req.session!.tenantId,
      req.session!.userId,
      id,
      parseOrThrow(financePaymentReviewSchema, body ?? {}),
      { requestId: req.id, clientIp: req.ip },
    );
  }
}

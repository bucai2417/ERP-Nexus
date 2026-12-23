import { Body, Controller, Get, Param, Post, Query, Req } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { PERMISSIONS, expenseClaimCreateSchema } from '@nexus/shared';
import { parsePageQuery } from '../../common/pagination';
import { RequirePermissions } from '../../common/permissions.decorator';
import { parseOrThrow } from '../../common/zod';
import type { AuthenticatedRequest } from '../identity/session.guard';
import { ExpenseService, type ExpenseClaimQuery } from './expense.service';

@ApiTags('expense')
@Controller('expense')
export class ExpenseController {
  constructor(private readonly expenseService: ExpenseService) {}

  @Get('claims')
  @RequirePermissions(PERMISSIONS.EXPENSE_CLAIM_VIEW)
  list(@Req() req: AuthenticatedRequest, @Query() query: Record<string, unknown>) {
    const page = parsePageQuery(query);
    const claimQuery: ExpenseClaimQuery = { ...page, status: typeof query.status === 'string' ? query.status : undefined };
    return this.expenseService.listClaims(req.session!.tenantId, claimQuery, {
      userId: req.session!.userId,
      orgUnitId: req.session!.orgUnitId ?? null,
      legalEntityId: req.session!.legalEntityId ?? null,
    });
  }

  @Get('claims/:id')
  @RequirePermissions(PERMISSIONS.EXPENSE_CLAIM_VIEW)
  detail(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.expenseService.getClaim(req.session!.tenantId, id, {
      userId: req.session!.userId,
      orgUnitId: req.session!.orgUnitId ?? null,
      legalEntityId: req.session!.legalEntityId ?? null,
    });
  }

  @Post('claims')
  @RequirePermissions(PERMISSIONS.EXPENSE_CLAIM_MANAGE)
  create(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    return this.expenseService.createClaim(
      req.session!.tenantId,
      req.session!.userId,
      req.session!.legalEntityId,
      parseOrThrow(expenseClaimCreateSchema, body),
      { requestId: req.id, clientIp: req.ip },
    );
  }

  @Post('claims/:id/submit')
  @RequirePermissions(PERMISSIONS.EXPENSE_CLAIM_MANAGE)
  submit(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.expenseService.submitClaim(req.session!.tenantId, req.session!.userId, id, {
      requestId: req.id,
      clientIp: req.ip,
    }, req.session!.legalEntityId ?? null);
  }

  @Post('claims/:id/cancel')
  @RequirePermissions(PERMISSIONS.EXPENSE_CLAIM_MANAGE)
  cancel(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.expenseService.cancelClaim(req.session!.tenantId, req.session!.userId, id, {
      requestId: req.id,
      clientIp: req.ip,
    }, req.session!.legalEntityId ?? null);
  }
}

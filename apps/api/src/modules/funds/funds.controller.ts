import { Body, Controller, Get, Param, Patch, Post, Query, Req } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import {
  PERMISSIONS,
  bankAccountCreateSchema,
  bankAccountUpdateSchema,
  bankStatementImportSchema,
  exchangeRateCreateSchema,
  fundTransferCreateSchema,
} from '@nexus/shared';
import { parsePageQuery } from '../../common/pagination';
import { RequirePermissions } from '../../common/permissions.decorator';
import { parseOrThrow } from '../../common/zod';
import type { AuthenticatedRequest } from '../identity/session.guard';
import { FundsService } from './funds.service';

const matchSchema = z.object({ paymentId: z.string().uuid() });

function meta(req: AuthenticatedRequest) {
  return { requestId: req.id, clientIp: req.ip };
}

@ApiTags('funds')
@Controller('funds')
export class FundsController {
  constructor(private readonly fundsService: FundsService) {}

  @Get('accounts')
  @RequirePermissions(PERMISSIONS.FUNDS_VIEW)
  listAccounts(@Req() req: AuthenticatedRequest) {
    return this.fundsService.listAccounts(req.session!.tenantId);
  }

  @Post('accounts')
  @RequirePermissions(PERMISSIONS.FUNDS_MANAGE)
  createAccount(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    return this.fundsService.createAccount(
      req.session!.tenantId,
      req.session!.userId,
      req.session!.legalEntityId,
      parseOrThrow(bankAccountCreateSchema, body),
      meta(req),
    );
  }

  @Patch('accounts/:id')
  @RequirePermissions(PERMISSIONS.FUNDS_MANAGE)
  updateAccount(@Req() req: AuthenticatedRequest, @Param('id') id: string, @Body() body: unknown) {
    return this.fundsService.updateAccount(
      req.session!.tenantId,
      req.session!.userId,
      id,
      parseOrThrow(bankAccountUpdateSchema, body),
      meta(req),
    );
  }

  @Get('transfers')
  @RequirePermissions(PERMISSIONS.FUNDS_VIEW)
  listTransfers(@Req() req: AuthenticatedRequest) {
    return this.fundsService.listTransfers(req.session!.tenantId);
  }

  @Post('transfers')
  @RequirePermissions(PERMISSIONS.FUNDS_MANAGE)
  createTransfer(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    return this.fundsService.createTransfer(
      req.session!.tenantId,
      req.session!.userId,
      req.session!.legalEntityId,
      parseOrThrow(fundTransferCreateSchema, body),
      meta(req),
    );
  }

  @Get('statement')
  @RequirePermissions(PERMISSIONS.FUNDS_VIEW)
  listStatement(@Req() req: AuthenticatedRequest, @Query() query: Record<string, unknown>) {
    const page = parsePageQuery(query);
    return this.fundsService.listStatement(req.session!.tenantId, {
      ...page,
      accountId: typeof query.accountId === 'string' ? query.accountId : undefined,
      status: typeof query.status === 'string' ? query.status : undefined,
    });
  }

  @Post('statement/import')
  @RequirePermissions(PERMISSIONS.FUNDS_MANAGE)
  importStatement(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    return this.fundsService.importStatement(
      req.session!.tenantId,
      req.session!.userId,
      parseOrThrow(bankStatementImportSchema, body),
      meta(req),
    );
  }

  @Post('statement/:id/match')
  @RequirePermissions(PERMISSIONS.FUNDS_MANAGE)
  matchStatement(@Req() req: AuthenticatedRequest, @Param('id') id: string, @Body() body: unknown) {
    const input = parseOrThrow(matchSchema, body);
    return this.fundsService.matchStatementLine(req.session!.tenantId, req.session!.userId, id, input.paymentId, meta(req));
  }

  @Get('summary')
  @RequirePermissions(PERMISSIONS.FUNDS_VIEW)
  getSummary(@Req() req: AuthenticatedRequest) {
    return this.fundsService.getSummary(req.session!.tenantId);
  }

  @Get('exchange-rates')
  @RequirePermissions(PERMISSIONS.FUNDS_VIEW)
  listRates(@Req() req: AuthenticatedRequest) {
    return this.fundsService.listRates(req.session!.tenantId);
  }

  @Post('exchange-rates')
  @RequirePermissions(PERMISSIONS.FUNDS_MANAGE)
  upsertRate(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    return this.fundsService.upsertRate(
      req.session!.tenantId,
      req.session!.userId,
      parseOrThrow(exchangeRateCreateSchema, body),
      meta(req),
    );
  }
}

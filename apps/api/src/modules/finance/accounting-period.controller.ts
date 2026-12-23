import { Body, Controller, Get, Param, Post, Query, Req } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { accountingPeriodActionSchema, accountingPeriodQuerySchema, accountingPeriodSchema, fiscalYearSchema, PERMISSIONS } from '@nexus/shared';
import { RequirePermissions } from '../../common/permissions.decorator';
import { parseOrThrow } from '../../common/zod';
import type { AuthenticatedRequest } from '../identity/session.guard';
import { AccountingPeriodService } from './accounting-period.service';
import { LedgerService } from './ledger.service';

@ApiTags('finance')
@Controller('finance/periods')
export class AccountingPeriodController {
  constructor(
    private readonly service: AccountingPeriodService,
    private readonly ledgerService: LedgerService,
  ) {}

  @Get()
  @RequirePermissions(PERMISSIONS.FINANCE_PERIOD_VIEW)
  list(@Req() req: AuthenticatedRequest, @Query() query: Record<string, unknown>) {
    const { year } = parseOrThrow(accountingPeriodQuerySchema, query);
    return this.service.list(req.session!.tenantId, year, req.session!.legalEntityId ?? null);
  }

  @Post(':period/close')
  @RequirePermissions(PERMISSIONS.FINANCE_PERIOD_MANAGE)
  close(@Req() req: AuthenticatedRequest, @Param('period') period: string, @Body() body: unknown) {
    const { reason } = parseOrThrow(accountingPeriodActionSchema, body);
    return this.service.changeStatus(req.session!.tenantId, req.session!.userId,
      parseOrThrow(accountingPeriodSchema, period), 'CLOSED', reason, { requestId: req.id, clientIp: req.ip },
      req.session!.legalEntityId ?? null);
  }

  @Post(':period/reopen')
  @RequirePermissions(PERMISSIONS.FINANCE_PERIOD_REOPEN)
  reopen(@Req() req: AuthenticatedRequest, @Param('period') period: string, @Body() body: unknown) {
    const { reason } = parseOrThrow(accountingPeriodActionSchema, body);
    return this.service.changeStatus(req.session!.tenantId, req.session!.userId,
      parseOrThrow(accountingPeriodSchema, period), 'OPEN', reason, { requestId: req.id, clientIp: req.ip },
      req.session!.legalEntityId ?? null);
  }

  @Post(':period/carry-forward')
  @RequirePermissions(PERMISSIONS.FINANCE_PERIOD_MANAGE)
  carryForward(@Req() req: AuthenticatedRequest, @Param('period') period: string) {
    return this.ledgerService.carryForward(req.session!.tenantId, req.session!.userId,
      req.session!.legalEntityId ?? null, parseOrThrow(accountingPeriodSchema, period),
      { requestId: req.id, clientIp: req.ip });
  }

  @Post(':period/carry-forward/reverse')
  @RequirePermissions(PERMISSIONS.FINANCE_PERIOD_REOPEN)
  reverseCarryForward(@Req() req: AuthenticatedRequest, @Param('period') period: string, @Body() body: unknown) {
    const { reason } = parseOrThrow(accountingPeriodActionSchema, body);
    return this.ledgerService.reverseCarryForward(req.session!.tenantId, req.session!.userId,
      parseOrThrow(accountingPeriodSchema, period), reason, { requestId: req.id, clientIp: req.ip },
      req.session!.legalEntityId ?? null);
  }
}

@ApiTags('finance')
@Controller('finance/years')
export class FiscalYearController {
  constructor(private readonly ledgerService: LedgerService) {}

  @Get(':year')
  @RequirePermissions(PERMISSIONS.FINANCE_PERIOD_VIEW)
  getYearClosing(@Req() req: AuthenticatedRequest, @Param('year') year: string) {
    return this.ledgerService.getYearClosing(req.session!.tenantId, parseOrThrow(fiscalYearSchema, year), req.session!.legalEntityId ?? null);
  }

  @Post(':year/close')
  @RequirePermissions(PERMISSIONS.FINANCE_PERIOD_MANAGE)
  closeYear(@Req() req: AuthenticatedRequest, @Param('year') year: string) {
    return this.ledgerService.closeYear(req.session!.tenantId, req.session!.userId,
      req.session!.legalEntityId ?? null, parseOrThrow(fiscalYearSchema, year),
      { requestId: req.id, clientIp: req.ip });
  }

  @Post(':year/close/reverse')
  @RequirePermissions(PERMISSIONS.FINANCE_PERIOD_REOPEN)
  reverseYearClose(@Req() req: AuthenticatedRequest, @Param('year') year: string, @Body() body: unknown) {
    const { reason } = parseOrThrow(accountingPeriodActionSchema, body);
    return this.ledgerService.reverseYearClose(req.session!.tenantId, req.session!.userId,
      parseOrThrow(fiscalYearSchema, year), reason, { requestId: req.id, clientIp: req.ip },
      req.session!.legalEntityId ?? null);
  }
}

import { Body, Controller, Get, Param, Post, Query, Req } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { accountingPeriodActionSchema, accountingPeriodQuerySchema, accountingPeriodSchema, PERMISSIONS } from '@nexus/shared';
import { RequirePermissions } from '../../common/permissions.decorator';
import { parseOrThrow } from '../../common/zod';
import type { AuthenticatedRequest } from '../identity/session.guard';
import { AccountingPeriodService } from './accounting-period.service';

@ApiTags('finance')
@Controller('finance/periods')
export class AccountingPeriodController {
  constructor(private readonly service: AccountingPeriodService) {}

  @Get()
  @RequirePermissions(PERMISSIONS.FINANCE_PERIOD_VIEW)
  list(@Req() req: AuthenticatedRequest, @Query() query: Record<string, unknown>) {
    const { year } = parseOrThrow(accountingPeriodQuerySchema, query);
    return this.service.list(req.session!.tenantId, year);
  }

  @Post(':period/close')
  @RequirePermissions(PERMISSIONS.FINANCE_PERIOD_MANAGE)
  close(@Req() req: AuthenticatedRequest, @Param('period') period: string, @Body() body: unknown) {
    const { reason } = parseOrThrow(accountingPeriodActionSchema, body);
    return this.service.changeStatus(req.session!.tenantId, req.session!.userId,
      parseOrThrow(accountingPeriodSchema, period), 'CLOSED', reason, { requestId: req.id, clientIp: req.ip });
  }

  @Post(':period/reopen')
  @RequirePermissions(PERMISSIONS.FINANCE_PERIOD_REOPEN)
  reopen(@Req() req: AuthenticatedRequest, @Param('period') period: string, @Body() body: unknown) {
    const { reason } = parseOrThrow(accountingPeriodActionSchema, body);
    return this.service.changeStatus(req.session!.tenantId, req.session!.userId,
      parseOrThrow(accountingPeriodSchema, period), 'OPEN', reason, { requestId: req.id, clientIp: req.ip });
  }
}

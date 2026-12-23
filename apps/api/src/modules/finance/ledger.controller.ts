import { Body, Controller, Delete, Get, Param, Post, Query, Req } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { PERMISSIONS, journalEntryCreateSchema, ledgerAccountCreateSchema, journalReverseSchema, accountingPeriodSchema } from '@nexus/shared';
import { parsePageQuery } from '../../common/pagination';
import { RequirePermissions } from '../../common/permissions.decorator';
import { parseOrThrow } from '../../common/zod';
import type { AuthenticatedRequest } from '../identity/session.guard';
import { LedgerService } from './ledger.service';

@ApiTags('finance')
@Controller('finance')
export class LedgerController {
  constructor(private readonly ledgerService: LedgerService) {}

  @Get('accounts')
  @RequirePermissions(PERMISSIONS.FINANCE_LEDGER_VIEW)
  accounts(@Req() req: AuthenticatedRequest) {
    return this.ledgerService.listAccounts(req.session!.tenantId, req.session!.legalEntityId ?? null);
  }

  @Post('accounts')
  @RequirePermissions(PERMISSIONS.FINANCE_LEDGER_MANAGE)
  createAccount(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    return this.ledgerService.createAccount(
      req.session!.tenantId,
      req.session!.userId,
      parseOrThrow(ledgerAccountCreateSchema, body),
      { requestId: req.id, clientIp: req.ip },
      req.session!.legalEntityId ?? null,
    );
  }

  @Get('journal-entries')
  @RequirePermissions(PERMISSIONS.FINANCE_LEDGER_VIEW)
  listEntries(@Req() req: AuthenticatedRequest, @Query() query: Record<string, unknown>) {
    const page = parsePageQuery(query);
    return this.ledgerService.listJournalEntries(req.session!.tenantId, {
      ...page,
      sourceType: typeof query.sourceType === 'string' ? query.sourceType : undefined,
      status: typeof query.status === 'string' ? query.status : undefined,
      legalEntityId: req.session!.legalEntityId ?? null,
    });
  }

  @Get('journal-entries/:id')
  @RequirePermissions(PERMISSIONS.FINANCE_LEDGER_VIEW)
  getEntry(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.ledgerService.getJournalEntry(req.session!.tenantId, id, req.session!.legalEntityId ?? null);
  }

  @Post('journal-entries')
  @RequirePermissions(PERMISSIONS.FINANCE_LEDGER_MANAGE)
  createEntry(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    return this.ledgerService.createManualEntry(
      req.session!.tenantId,
      req.session!.userId,
      req.session!.legalEntityId ?? null,
      parseOrThrow(journalEntryCreateSchema, body),
      { requestId: req.id, clientIp: req.ip },
    );
  }

  @Post('journal-entries/:id/reverse')
  @RequirePermissions(PERMISSIONS.FINANCE_JOURNAL_REVERSE)
  reverse(@Req() req: AuthenticatedRequest, @Param('id') id: string, @Body() body: unknown) {
    return this.ledgerService.reverseEntry(req.session!.tenantId, req.session!.userId, id,
      parseOrThrow(journalReverseSchema, body), { requestId: req.id, clientIp: req.ip }, req.session!.legalEntityId ?? null);
  }

  @Post('journal-entries/:id/post')
  @RequirePermissions(PERMISSIONS.FINANCE_JOURNAL_POST)
  post(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.ledgerService.postEntry(req.session!.tenantId, req.session!.userId, id,
      { requestId: req.id, clientIp: req.ip }, req.session!.legalEntityId ?? null);
  }

  @Delete('journal-entries/:id')
  @RequirePermissions(PERMISSIONS.FINANCE_LEDGER_MANAGE)
  deleteDraft(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.ledgerService.deleteDraftEntry(req.session!.tenantId, req.session!.userId, id,
      { requestId: req.id, clientIp: req.ip }, req.session!.legalEntityId ?? null);
  }

  @Get('trial-balance')
  @RequirePermissions(PERMISSIONS.FINANCE_LEDGER_VIEW)
  trialBalance(@Req() req: AuthenticatedRequest, @Query('period') period?: string) {
    return this.ledgerService.trialBalance(req.session!.tenantId, period ? parseOrThrow(accountingPeriodSchema, period) : undefined, req.session!.legalEntityId ?? null);
  }

  @Get('reports/balance-sheet')
  @RequirePermissions(PERMISSIONS.FINANCE_LEDGER_VIEW)
  balanceSheet(@Req() req: AuthenticatedRequest, @Query('period') period?: string) {
    return this.ledgerService.getBalanceSheet(req.session!.tenantId, period ? parseOrThrow(accountingPeriodSchema, period) : undefined, req.session!.legalEntityId ?? null);
  }

  @Get('reports/income-statement')
  @RequirePermissions(PERMISSIONS.FINANCE_LEDGER_VIEW)
  incomeStatement(@Req() req: AuthenticatedRequest, @Query('period') period?: string) {
    return this.ledgerService.getIncomeStatement(req.session!.tenantId, period ? parseOrThrow(accountingPeriodSchema, period) : undefined, req.session!.legalEntityId ?? null);
  }

  @Get('reports/cash-flow')
  @RequirePermissions(PERMISSIONS.FINANCE_LEDGER_VIEW)
  cashFlow(@Req() req: AuthenticatedRequest, @Query('period') period?: string) {
    return this.ledgerService.getCashFlow(req.session!.tenantId, period ? parseOrThrow(accountingPeriodSchema, period) : undefined, req.session!.legalEntityId ?? null);
  }
}

import { Body, Controller, Get, Param, Post, Put, Query, Req } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { PERMISSIONS } from '@nexus/shared';
import { RequirePermissions } from '../../common/permissions.decorator';
import { parseOrThrow } from '../../common/zod';
import type { AuthenticatedRequest } from '../identity/session.guard';
import { FinanceDepthService } from './finance-depth.service';

const amount = z.string().regex(/^\d+(\.\d{1,6})?$/, '金额格式不正确');
const signedAmount = z.string().regex(/^-?\d+(\.\d{1,6})?$/, '金额格式不正确');
const date = z.string().date();
const period = z.string().regex(/^[1-9]\d{3}-(0[1-9]|1[0-2])$/, '期间格式为 YYYY-MM');
const metaOf = (req: AuthenticatedRequest) => ({ requestId: req.id, clientIp: req.ip });
const bookOf = (req: AuthenticatedRequest) => req.session!.legalEntityId ?? null;

@ApiTags('finance-depth')
@Controller('finance-depth')
export class FinanceDepthController {
  constructor(private readonly service: FinanceDepthService) {}

  @Get('fx-revaluation/preview')
  @RequirePermissions(PERMISSIONS.FINANCE_LEDGER_VIEW)
  previewFx(@Req() req: AuthenticatedRequest, @Query('period') p: string) {
    return this.service.previewFxRevaluation(req.session!.tenantId, parseOrThrow(period, p), bookOf(req));
  }

  @Get('fx-revaluation')
  @RequirePermissions(PERMISSIONS.FINANCE_LEDGER_VIEW)
  listFx(@Req() req: AuthenticatedRequest) {
    return this.service.listFxRevaluations(req.session!.tenantId, bookOf(req));
  }

  @Post('fx-revaluation')
  @RequirePermissions(PERMISSIONS.FINANCE_LEDGER_MANAGE)
  createFx(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    const input = parseOrThrow(z.object({
      period, closingRates: z.record(z.string(), amount).optional(), note: z.string().max(500).optional(),
    }), body);
    return this.service.createFxRevaluation(req.session!.tenantId, req.session!.userId, input.period, bookOf(req), input.closingRates, input.note ?? '', metaOf(req));
  }

  @Get('translated-trial-balance')
  @RequirePermissions(PERMISSIONS.FINANCE_LEDGER_VIEW)
  translatedTrialBalance(@Req() req: AuthenticatedRequest, @Query('period') p: string, @Query('currency') currency: string, @Query('historicalRates') historicalRates?: string) {
    let rates: Record<string, string> | undefined;
    if (historicalRates) {
      rates = {};
      for (const part of historicalRates.split(',').map((s) => s.trim()).filter(Boolean)) {
        const [cur, rate] = part.split(':').map((s) => s.trim());
        if (cur && rate && /^\d+(\.\d+)?$/.test(rate)) rates[cur.toUpperCase()] = rate;
      }
    }
    return this.service.translatedTrialBalance(req.session!.tenantId, parseOrThrow(period, p), currency ?? 'CNY', bookOf(req), rates);
  }

  @Get('budgets/:id/lines')
  @RequirePermissions(PERMISSIONS.FINANCE_LEDGER_VIEW)
  budgetLines(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.service.listBudgetLines(req.session!.tenantId, id);
  }

  @Put('budgets/:id/lines')
  @RequirePermissions('budget:manage')
  saveBudgetLines(@Req() req: AuthenticatedRequest, @Param('id') id: string, @Body() body: unknown) {
    const input = parseOrThrow(z.object({
      lines: z.array(z.object({
        lineNo: z.number().int().min(1),
        departmentId: z.string().uuid().nullable().optional(),
        accountCode: z.string().max(20).nullable().optional(),
        category: z.string().max(50).optional(),
        annualAmount: amount,
        remark: z.string().max(500).nullable().optional(),
      })).min(1).max(200),
    }), body);
    return this.service.saveBudgetLines(req.session!.tenantId, req.session!.userId, id, input.lines, metaOf(req));
  }

  @Get('budgets/:id/adjustments')
  @RequirePermissions(PERMISSIONS.FINANCE_LEDGER_VIEW)
  budgetAdjustments(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.service.listBudgetAdjustments(req.session!.tenantId, id);
  }

  @Post('budgets/:id/adjust')
  @RequirePermissions('budget:manage')
  adjustBudget(@Req() req: AuthenticatedRequest, @Param('id') id: string, @Body() body: unknown) {
    const input = parseOrThrow(z.object({ changeAmount: signedAmount, reason: z.string().min(1).max(500), adjustmentDate: date }), body);
    return this.service.adjustBudget(req.session!.tenantId, req.session!.userId, id, input, metaOf(req));
  }

  @Get('budgets/execution')
  @RequirePermissions(PERMISSIONS.FINANCE_LEDGER_VIEW)
  budgetExecution(@Req() req: AuthenticatedRequest, @Query('year') year?: string) {
    return this.service.budgetExecution(req.session!.tenantId, Number(year ?? new Date().getFullYear()), bookOf(req));
  }

  @Get('receivables/aging')
  @RequirePermissions(PERMISSIONS.FINANCE_LEDGER_VIEW)
  aging(@Req() req: AuthenticatedRequest, @Query('asOfDate') asOfDate?: string) {
    return this.service.receivableAging(req.session!.tenantId, asOfDate ?? new Date().toISOString().slice(0, 10), bookOf(req));
  }

  @Get('bad-debt-provisions')
  @RequirePermissions(PERMISSIONS.FINANCE_LEDGER_VIEW)
  listProvisions(@Req() req: AuthenticatedRequest) {
    return this.service.listBadDebtProvisions(req.session!.tenantId, bookOf(req));
  }

  @Post('bad-debt-provisions')
  @RequirePermissions(PERMISSIONS.FINANCE_LEDGER_MANAGE)
  createProvision(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    const input = parseOrThrow(z.object({
      period, rates: z.record(z.string(), amount).optional(), note: z.string().max(500).optional(),
    }), body);
    return this.service.createBadDebtProvision(req.session!.tenantId, req.session!.userId, input.period, bookOf(req), input.rates, input.note ?? '', metaOf(req));
  }

  @Get('collection-tasks')
  @RequirePermissions(PERMISSIONS.FINANCE_PAYMENT_VIEW)
  listCollectionTasks(@Req() req: AuthenticatedRequest, @Query('status') status?: string) {
    return this.service.listCollectionTasks(req.session!.tenantId, bookOf(req), status);
  }

  @Post('collection-tasks')
  @RequirePermissions(PERMISSIONS.FINANCE_PAYMENT_MANAGE)
  createCollectionTask(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    const input = parseOrThrow(z.object({
      sourceId: z.string().uuid().nullable().optional(), sourceNo: z.string().max(50).nullable().optional(),
      customerName: z.string().max(200).nullable().optional(), outstandingAmount: amount,
      ageDays: z.number().int().min(0).optional(), ownerName: z.string().max(100).nullable().optional(),
      nextFollowUpDate: date.nullable().optional(), note: z.string().max(1000).nullable().optional(),
    }), body);
    return this.service.createCollectionTask(req.session!.tenantId, req.session!.userId, bookOf(req), input, metaOf(req));
  }

  @Post('collection-tasks/:id/records')
  @RequirePermissions(PERMISSIONS.FINANCE_PAYMENT_MANAGE)
  addCollectionRecord(@Req() req: AuthenticatedRequest, @Param('id') id: string, @Body() body: unknown) {
    const input = parseOrThrow(z.object({
      content: z.string().min(1).max(500), actionDate: date,
      promisedAmount: amount.optional(), promisedDate: date.nullable().optional(),
      status: z.string().max(20).optional(),
    }), body);
    return this.service.addCollectionRecord(req.session!.tenantId, req.session!.userId, id, input, metaOf(req));
  }

  @Get('standard-costs')
  @RequirePermissions('manufacturing:view')
  listStandardCosts(@Req() req: AuthenticatedRequest) {
    return this.service.listStandardCosts(req.session!.tenantId, bookOf(req));
  }

  @Post('standard-costs')
  @RequirePermissions('manufacturing:manage')
  upsertStandardCost(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    const input = parseOrThrow(z.object({
      materialId: z.string().uuid(), period, standardUnitCost: amount,
      materialCost: amount.optional(), laborCost: amount.optional(), overheadCost: amount.optional(),
    }), body);
    return this.service.upsertStandardCost(req.session!.tenantId, req.session!.userId, bookOf(req), input, metaOf(req));
  }

  @Get('cost-variance')
  @RequirePermissions('manufacturing:view')
  costVariance(@Req() req: AuthenticatedRequest, @Query('period') p?: string) {
    return this.service.costVariance(req.session!.tenantId, p ?? new Date().toISOString().slice(0, 7), bookOf(req));
  }

  @Get('cost-centers')
  @RequirePermissions(PERMISSIONS.FINANCE_LEDGER_VIEW)
  costCenters(@Req() req: AuthenticatedRequest) {
    return this.service.listCostCenters(req.session!.tenantId, bookOf(req));
  }

  @Post('cost-centers')
  @RequirePermissions(PERMISSIONS.FINANCE_LEDGER_MANAGE)
  createCostCenter(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    const input = parseOrThrow(z.object({
      centerCode: z.string().min(1).max(50), centerName: z.string().min(1).max(200),
      centerType: z.string().max(20).optional(), managerName: z.string().max(100).optional(), remark: z.string().max(500).optional(),
    }), body);
    return this.service.createCostCenter(req.session!.tenantId, req.session!.userId, bookOf(req), input, metaOf(req));
  }

  @Get('profit-centers')
  @RequirePermissions(PERMISSIONS.FINANCE_LEDGER_VIEW)
  profitCenters(@Req() req: AuthenticatedRequest) {
    return this.service.listProfitCenters(req.session!.tenantId, bookOf(req));
  }

  @Post('profit-centers')
  @RequirePermissions(PERMISSIONS.FINANCE_LEDGER_MANAGE)
  createProfitCenter(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    const input = parseOrThrow(z.object({
      centerCode: z.string().min(1).max(50), centerName: z.string().min(1).max(200),
      managerName: z.string().max(100).optional(), remark: z.string().max(500).optional(),
    }), body);
    return this.service.createProfitCenter(req.session!.tenantId, req.session!.userId, bookOf(req), input, metaOf(req));
  }

  @Post('accounts/:id/centers')
  @RequirePermissions(PERMISSIONS.FINANCE_LEDGER_MANAGE)
  assignAccountCenters(@Req() req: AuthenticatedRequest, @Param('id') id: string, @Body() body: unknown) {
    const input = parseOrThrow(z.object({
      costCenterId: z.string().uuid().nullable().optional(), profitCenterId: z.string().uuid().nullable().optional(),
    }), body);
    return this.service.assignAccountCenters(req.session!.tenantId, req.session!.userId, id, input, metaOf(req));
  }

  @Get('responsibility-report')
  @RequirePermissions(PERMISSIONS.FINANCE_LEDGER_VIEW)
  responsibilityReport(@Req() req: AuthenticatedRequest, @Query('period') p?: string) {
    return this.service.responsibilityReport(req.session!.tenantId, p ?? new Date().toISOString().slice(0, 7), bookOf(req));
  }

  @Get('income-tax-suggestions')
  @RequirePermissions(PERMISSIONS.FINANCE_LEDGER_VIEW)
  taxSuggestions(@Req() req: AuthenticatedRequest, @Query('fiscalYear') fiscalYear: string, @Query('revenueAmount') revenueAmount?: string) {
    return this.service.suggestTaxAdjustments(req.session!.tenantId, fiscalYear ?? String(new Date().getFullYear()), bookOf(req), revenueAmount);
  }

  @Get('income-tax-settlements')
  @RequirePermissions(PERMISSIONS.FINANCE_LEDGER_VIEW)
  listIncomeTax(@Req() req: AuthenticatedRequest) {
    return this.service.listIncomeTaxSettlements(req.session!.tenantId, bookOf(req));
  }

  @Post('income-tax-settlements')
  @RequirePermissions(PERMISSIONS.FINANCE_LEDGER_MANAGE)
  createIncomeTax(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    const input = parseOrThrow(z.object({
      fiscalYear: z.string().regex(/^[1-9]\d{3}$/), taxRate: amount.optional(), prepaidTax: amount.optional(),
      adjustments: z.array(z.object({
        itemName: z.string().min(1).max(200), category: z.enum(['ADD', 'DEDUCT']), amount, reason: z.string().max(500).optional(),
      })).max(100).optional(),
    }), body);
    return this.service.createIncomeTaxSettlement(req.session!.tenantId, req.session!.userId, bookOf(req), input, metaOf(req));
  }

  @Get('input-tax-transfers')
  @RequirePermissions(PERMISSIONS.FINANCE_LEDGER_VIEW)
  listInputTaxTransfers(@Req() req: AuthenticatedRequest) {
    return this.service.listInputTaxTransfers(req.session!.tenantId, bookOf(req));
  }

  @Post('input-tax-transfers')
  @RequirePermissions(PERMISSIONS.FINANCE_LEDGER_MANAGE)
  createInputTaxTransfer(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    const input = parseOrThrow(z.object({ period, amount, reason: z.string().min(1).max(500) }), body);
    return this.service.createInputTaxTransfer(req.session!.tenantId, req.session!.userId, bookOf(req), input, metaOf(req));
  }

  @Get('tax-surcharges')
  @RequirePermissions(PERMISSIONS.FINANCE_LEDGER_VIEW)
  listTaxSurcharges(@Req() req: AuthenticatedRequest) {
    return this.service.listTaxSurcharges(req.session!.tenantId, bookOf(req));
  }

  @Post('tax-surcharges')
  @RequirePermissions(PERMISSIONS.FINANCE_LEDGER_MANAGE)
  calculateTaxSurcharge(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    const input = parseOrThrow(z.object({
      period, vatPayable: amount.optional(), cityTaxRate: amount.optional(),
      educationRate: amount.optional(), localEducationRate: amount.optional(),
    }), body);
    return this.service.calculateTaxSurcharge(req.session!.tenantId, req.session!.userId, bookOf(req), input, metaOf(req));
  }

  @Get('reports/equity-changes')
  @RequirePermissions(PERMISSIONS.FINANCE_LEDGER_VIEW)
  equityChanges(@Req() req: AuthenticatedRequest, @Query('year') year?: string) {
    return this.service.statementOfChangesInEquity(req.session!.tenantId, year ?? String(new Date().getFullYear()), bookOf(req));
  }

  @Get('reports/indirect-cash-flow')
  @RequirePermissions(PERMISSIONS.FINANCE_LEDGER_VIEW)
  indirectCashFlow(@Req() req: AuthenticatedRequest, @Query('period') p?: string) {
    return this.service.indirectCashFlow(req.session!.tenantId, p ?? new Date().toISOString().slice(0, 7), bookOf(req));
  }
}

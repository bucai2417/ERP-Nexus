import { Body, Controller, ForbiddenException, Get, Param, Patch, Post, Put, Query, Req } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import {
  PERMISSIONS,
  accountingPeriodSchema,
  assetDisposalSchema,
  assetImpairmentSchema,
  bomLinesReplaceSchema,
  budgetOccupationCreateSchema,
  contractChangeCreateSchema,
  inspectionDispositionSchema,
  manufacturingOverheadAllocateByHoursSchema,
  manufacturingOverheadAllocateSchema,
  manufacturingOverheadCreateSchema,
  productionOrderCompleteSchema,
  productionOrderCostSchema,
  productionOrderIssueSchema,
  productionOutputsSchema,
  productionReworkSchema,
} from '@nexus/shared';
import { z } from 'zod';
import { AgentTool } from '../../common/agent-tool.decorator';
import { parsePageQuery } from '../../common/pagination';
import { RequirePermissions } from '../../common/permissions.decorator';
import { parseOrThrow } from '../../common/zod';
import type { AuthenticatedRequest } from '../identity/session.guard';
import { ExtendedService, extendedPermission } from './extended.service';
import { t } from '../../common/i18n';

const payloadSchema = z.record(z.string(), z.unknown());

const payrollAccrueSchema = z.object({
  voucherDate: z.string().date().optional().or(z.literal('')),
}).strict();

const payrollPaySchema = z.object({
  paidDate: z.string().date().optional().or(z.literal('')),
  voucherDate: z.string().date().optional().or(z.literal('')),
}).strict();

@ApiTags('extended')
@Controller('extended')
export class ExtendedController {
  constructor(private readonly extendedService: ExtendedService) {}

  private check(req: AuthenticatedRequest, entity: string, action: 'view' | 'manage') {
    const perm = extendedPermission(entity, action);
    if (!req.session!.permissions.includes(perm)) {
      throw new ForbiddenException({ code: 'PERM_DENIED', message: t('err.insufficient-permission') });
    }
  }

  private assertPermissions(req: AuthenticatedRequest, perms: string[]) {
    const granted = req.session!.permissions;
    if (perms.some((perm) => !granted.includes(perm))) {
      throw new ForbiddenException({ code: 'PERM_DENIED', message: t('err.insufficient-permission') });
    }
  }

  @Get('assets/depreciation')
  @RequirePermissions(extendedPermission('assets', 'view'))
  assetDepreciation(@Req() req: AuthenticatedRequest, @Query('asOf') asOf?: string) {
    this.check(req, 'assets', 'view');
    return this.extendedService.assetDepreciation(
      req.session!.tenantId,
      asOf ? parseOrThrow(accountingPeriodSchema, asOf) : undefined,
      req.session!.legalEntityId ?? null,
    );
  }

  @Post('assets/depreciation/post')
  postAssetDepreciation(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    this.assertPermissions(req, [extendedPermission('assets', 'manage'), PERMISSIONS.FINANCE_LEDGER_MANAGE]);
    const { period } = parseOrThrow(z.object({ period: accountingPeriodSchema }).strict(), body);
    return this.extendedService.postAssetDepreciation(
      req.session!.tenantId,
      req.session!.userId,
      req.session!.legalEntityId ?? null,
      period,
      { requestId: req.id, clientIp: req.ip },
    );
  }

  @Post('assets/:id/dispose')
  disposeAsset(@Req() req: AuthenticatedRequest, @Param('id') id: string, @Body() body: unknown) {
    this.assertPermissions(req, [extendedPermission('assets', 'manage'), PERMISSIONS.FINANCE_LEDGER_MANAGE]);
    return this.extendedService.disposeAsset(
      req.session!.tenantId,
      req.session!.userId,
      req.session!.legalEntityId ?? null,
      id,
      parseOrThrow(assetDisposalSchema, body),
      { requestId: req.id, clientIp: req.ip },
    );
  }

  @Get('boms/:id/lines')
  @RequirePermissions(extendedPermission('boms', 'view'))
  bomLines(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    this.check(req, 'boms', 'view');
    return this.extendedService.listBomLines(req.session!.tenantId, id, req.session!.legalEntityId ?? null);
  }

  @Put('boms/:id/lines')
  replaceBomLines(@Req() req: AuthenticatedRequest, @Param('id') id: string, @Body() body: unknown) {
    this.check(req, 'boms', 'manage');
    return this.extendedService.replaceBomLines(
      req.session!.tenantId,
      req.session!.userId,
      id,
      parseOrThrow(bomLinesReplaceSchema, body),
      { requestId: req.id, clientIp: req.ip },
      req.session!.legalEntityId ?? null,
    );
  }

  @Get('production-orders/:id/issue-preview')
  @RequirePermissions(extendedPermission('production-orders', 'view'))
  productionIssuePreview(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    this.check(req, 'production-orders', 'view');
    return this.extendedService.productionOrderIssuePreview(req.session!.tenantId, id, req.session!.legalEntityId ?? null);
  }

  @Post('production-orders/:id/issue')
  issueProductionOrder(@Req() req: AuthenticatedRequest, @Param('id') id: string, @Body() body: unknown) {
    this.assertPermissions(req, [extendedPermission('production-orders', 'manage'), PERMISSIONS.INVENTORY_STOCK_MANAGE]);
    return this.extendedService.issueProductionOrder(
      req.session!.tenantId,
      req.session!.userId,
      id,
      parseOrThrow(productionOrderIssueSchema, body),
      { requestId: req.id, clientIp: req.ip },
      req.session!.legalEntityId ?? null,
    );
  }

  @Post('production-orders/:id/complete')
  completeProductionOrder(@Req() req: AuthenticatedRequest, @Param('id') id: string, @Body() body: unknown) {
    this.assertPermissions(req, [extendedPermission('production-orders', 'manage'), PERMISSIONS.INVENTORY_STOCK_MANAGE]);
    return this.extendedService.completeProductionOrder(
      req.session!.tenantId,
      req.session!.userId,
      id,
      parseOrThrow(productionOrderCompleteSchema, body),
      { requestId: req.id, clientIp: req.ip },
      req.session!.legalEntityId ?? null,
    );
  }

  @Post('production-orders/:id/cost')
  recordProductionCost(@Req() req: AuthenticatedRequest, @Param('id') id: string, @Body() body: unknown) {
    this.assertPermissions(req, [extendedPermission('production-orders', 'manage'), PERMISSIONS.FINANCE_LEDGER_MANAGE]);
    return this.extendedService.recordProductionCost(
      req.session!.tenantId,
      req.session!.userId,
      id,
      parseOrThrow(productionOrderCostSchema, body),
      { requestId: req.id, clientIp: req.ip },
      req.session!.legalEntityId ?? null,
    );
  }

  @Post('inspections/:id/dispose')
  disposeInspection(@Req() req: AuthenticatedRequest, @Param('id') id: string, @Body() body: unknown) {
    this.assertPermissions(req, [extendedPermission('inspections', 'manage'), PERMISSIONS.INVENTORY_STOCK_MANAGE]);
    return this.extendedService.disposeInspection(
      req.session!.tenantId,
      req.session!.userId,
      id,
      parseOrThrow(inspectionDispositionSchema, body),
      { requestId: req.id, clientIp: req.ip },
      req.session!.legalEntityId ?? null,
    );
  }

  @Post('assets/:id/impair')
  impairAsset(@Req() req: AuthenticatedRequest, @Param('id') id: string, @Body() body: unknown) {
    this.assertPermissions(req, [extendedPermission('assets', 'manage'), PERMISSIONS.FINANCE_LEDGER_MANAGE]);
    return this.extendedService.impairAsset(
      req.session!.tenantId,
      req.session!.userId,
      req.session!.legalEntityId ?? null,
      id,
      parseOrThrow(assetImpairmentSchema, body),
      { requestId: req.id, clientIp: req.ip },
    );
  }

  @Get('production-orders/:id/outputs')
  @RequirePermissions(extendedPermission('production-orders', 'view'))
  productionOutputs(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    this.check(req, 'production-orders', 'view');
    return this.extendedService.listProductionOutputs(req.session!.tenantId, id, req.session!.legalEntityId ?? null);
  }

  @Put('production-orders/:id/outputs')
  replaceProductionOutputs(@Req() req: AuthenticatedRequest, @Param('id') id: string, @Body() body: unknown) {
    this.check(req, 'production-orders', 'manage');
    return this.extendedService.replaceProductionOutputs(
      req.session!.tenantId,
      req.session!.userId,
      id,
      parseOrThrow(productionOutputsSchema, body),
      { requestId: req.id, clientIp: req.ip },
      req.session!.legalEntityId ?? null,
    );
  }

  @Post('production-orders/:id/rework')
  recordProductionRework(@Req() req: AuthenticatedRequest, @Param('id') id: string, @Body() body: unknown) {
    this.assertPermissions(req, [extendedPermission('production-orders', 'manage'), PERMISSIONS.FINANCE_LEDGER_MANAGE]);
    return this.extendedService.recordProductionRework(
      req.session!.tenantId,
      req.session!.userId,
      id,
      parseOrThrow(productionReworkSchema, body),
      { requestId: req.id, clientIp: req.ip },
      req.session!.legalEntityId ?? null,
    );
  }

  @Get('production-orders/:id/variance')
  @RequirePermissions(extendedPermission('production-orders', 'view'))
  productionCostVariance(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    this.check(req, 'production-orders', 'view');
    return this.extendedService.productionCostVariance(req.session!.tenantId, id, req.session!.legalEntityId ?? null);
  }

  @Get('manufacturing-overheads')
  @RequirePermissions(extendedPermission('production-orders', 'view'))
  listManufacturingOverheads(@Req() req: AuthenticatedRequest, @Query('period') period?: string) {
    this.check(req, 'production-orders', 'view');
    return this.extendedService.listManufacturingOverheads(req.session!.tenantId, period || undefined, req.session!.legalEntityId ?? null);
  }

  @Post('manufacturing-overheads')
  createManufacturingOverhead(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    this.assertPermissions(req, [extendedPermission('production-orders', 'manage'), PERMISSIONS.FINANCE_LEDGER_MANAGE]);
    return this.extendedService.createManufacturingOverhead(
      req.session!.tenantId,
      req.session!.userId,
      req.session!.legalEntityId ?? null,
      parseOrThrow(manufacturingOverheadCreateSchema, body),
      { requestId: req.id, clientIp: req.ip },
    );
  }

  @Post('manufacturing-overheads/:id/allocate')
  allocateManufacturingOverhead(@Req() req: AuthenticatedRequest, @Param('id') id: string, @Body() body: unknown) {
    this.assertPermissions(req, [extendedPermission('production-orders', 'manage'), PERMISSIONS.FINANCE_LEDGER_MANAGE]);
    return this.extendedService.allocateManufacturingOverhead(
      req.session!.tenantId,
      req.session!.userId,
      id,
      parseOrThrow(manufacturingOverheadAllocateSchema, body),
      { requestId: req.id, clientIp: req.ip },
      req.session!.legalEntityId ?? null,
    );
  }

  @Post('manufacturing-overheads/:id/allocate-by-hours')
  allocateManufacturingOverheadByHours(@Req() req: AuthenticatedRequest, @Param('id') id: string, @Body() body: unknown) {
    this.assertPermissions(req, [extendedPermission('production-orders', 'manage'), PERMISSIONS.FINANCE_LEDGER_MANAGE]);
    return this.extendedService.allocateManufacturingOverheadByHours(
      req.session!.tenantId,
      req.session!.userId,
      id,
      parseOrThrow(manufacturingOverheadAllocateByHoursSchema, body),
      { requestId: req.id, clientIp: req.ip },
      req.session!.legalEntityId ?? null,
    );
  }

  @Get('contracts/:id/changes')
  @RequirePermissions(extendedPermission('contracts', 'view'))
  listContractChanges(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    this.check(req, 'contracts', 'view');
    return this.extendedService.listContractChanges(req.session!.tenantId, id, req.session!.legalEntityId ?? null);
  }

  @Post('contracts/:id/changes')
  addContractChange(@Req() req: AuthenticatedRequest, @Param('id') id: string, @Body() body: unknown) {
    this.check(req, 'contracts', 'manage');
    return this.extendedService.addContractChange(
      req.session!.tenantId,
      req.session!.userId,
      req.session!.legalEntityId ?? null,
      id,
      parseOrThrow(contractChangeCreateSchema, body),
      { requestId: req.id, clientIp: req.ip },
    );
  }

  @Get('budgets/:id/occupations')
  @RequirePermissions(extendedPermission('budgets', 'view'))
  listBudgetOccupations(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    this.check(req, 'budgets', 'view');
    return this.extendedService.listBudgetOccupations(req.session!.tenantId, id);
  }

  @Post('budgets/:id/occupy')
  occupyBudget(@Req() req: AuthenticatedRequest, @Param('id') id: string, @Body() body: unknown) {
    this.check(req, 'budgets', 'manage');
    return this.extendedService.occupyBudget(
      req.session!.tenantId,
      req.session!.userId,
      req.session!.legalEntityId ?? null,
      id,
      parseOrThrow(budgetOccupationCreateSchema, body),
      { requestId: req.id, clientIp: req.ip },
    );
  }

  @Post('budgets/occupations/:id/release')
  releaseBudgetOccupation(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    this.check(req, 'budgets', 'manage');
    return this.extendedService.releaseBudgetOccupation(req.session!.tenantId, req.session!.userId, id, {
      requestId: req.id,
      clientIp: req.ip,
    });
  }

  @Get('projects/:id/settlement')
  @RequirePermissions(extendedPermission('projects', 'view'))
  projectSettlement(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    this.check(req, 'projects', 'view');
    return this.extendedService.projectSettlement(req.session!.tenantId, id, req.session!.legalEntityId ?? null);
  }

  @Get('payroll-records/summary')
  @AgentTool({ expose: 'deny' })
  @RequirePermissions(extendedPermission('payroll-records', 'view'))
  payrollSummary(@Req() req: AuthenticatedRequest, @Query('period') period?: string) {
    this.check(req, 'payroll-records', 'view');
    return this.extendedService.payrollSummary(
      req.session!.tenantId,
      period ? parseOrThrow(accountingPeriodSchema, period) : undefined,
      req.session!.legalEntityId ?? null,
    );
  }

  @Post('payroll-records/:id/accrue')
  accruePayroll(@Req() req: AuthenticatedRequest, @Param('id') id: string, @Body() body: unknown) {
    this.assertPermissions(req, [extendedPermission('payroll-records', 'manage'), PERMISSIONS.FINANCE_LEDGER_MANAGE]);
    const input = parseOrThrow(payrollAccrueSchema, body);
    return this.extendedService.accruePayroll(
      req.session!.tenantId,
      req.session!.userId,
      id,
      { voucherDate: input.voucherDate || undefined },
      { requestId: req.id, clientIp: req.ip },
      req.session!.legalEntityId ?? null,
    );
  }

  @Post('payroll-records/:id/pay')
  payPayroll(@Req() req: AuthenticatedRequest, @Param('id') id: string, @Body() body: unknown) {
    this.assertPermissions(req, [extendedPermission('payroll-records', 'manage'), PERMISSIONS.FINANCE_LEDGER_MANAGE]);
    const input = parseOrThrow(payrollPaySchema, body);
    return this.extendedService.payPayroll(
      req.session!.tenantId,
      req.session!.userId,
      id,
      { paidDate: input.paidDate || undefined, voucherDate: input.voucherDate || undefined },
      { requestId: req.id, clientIp: req.ip },
      req.session!.legalEntityId ?? null,
    );
  }

  @Get(':entity')
  @AgentTool({ expose: 'deny' })
  list(@Req() req: AuthenticatedRequest, @Param('entity') entity: string, @Query() query: Record<string, unknown>) {
    this.check(req, entity, 'view');
    const page = parsePageQuery(query);
    return this.extendedService.list(entity, req.session!.tenantId, {
      ...page,
      status: typeof query.status === 'string' ? query.status : undefined,
      legalEntityId: req.session!.legalEntityId ?? null,
    });
  }

  @Post(':entity')
  create(@Req() req: AuthenticatedRequest, @Param('entity') entity: string, @Body() body: unknown) {
    this.check(req, entity, 'manage');
    return this.extendedService.create(entity, req.session!.tenantId, req.session!.userId, parseOrThrow(payloadSchema, body), {
      requestId: req.id,
      clientIp: req.ip,
    }, req.session!.legalEntityId ?? null);
  }

  @Patch(':entity/:id')
  update(
    @Req() req: AuthenticatedRequest,
    @Param('entity') entity: string,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    this.check(req, entity, 'manage');
    return this.extendedService.update(entity, req.session!.tenantId, req.session!.userId, id, parseOrThrow(payloadSchema, body), {
      requestId: req.id,
      clientIp: req.ip,
    }, req.session!.legalEntityId ?? null);
  }
}

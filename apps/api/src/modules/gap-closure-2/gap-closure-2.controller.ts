import { Body, Controller, Get, Param, Patch, Post, Query, Req } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { PERMISSIONS } from '@nexus/shared';
import { RequirePermissions } from '../../common/permissions.decorator';
import { parseOrThrow } from '../../common/zod';
import type { AuthenticatedRequest } from '../identity/session.guard';
import { GapClosure2Service } from './gap-closure-2.service';

const amount = z.string().regex(/^\d+(\.\d{1,6})?$/, '金额格式不正确');
const date = z.string().date();
const pageQuery = (query: Record<string, unknown>) => ({
  page: Math.max(1, Number(query.page ?? 1) || 1),
  size: Math.min(100, Math.max(1, Number(query.size ?? 20) || 20)),
});
const metaOf = (req: AuthenticatedRequest) => ({ requestId: req.id, clientIp: req.ip });

const settlementCreateSchema = z.object({
  direction: z.enum(['RECEIVABLE', 'PAYABLE']),
  settlementDate: date,
  counterpartyName: z.string().max(200).nullable().optional(),
  remark: z.string().max(1000).nullable().optional(),
  lines: z.array(z.object({
    sourceType: z.enum(['SALES_ORDER', 'PURCHASE_ORDER', 'ADVANCE']),
    sourceId: z.string().uuid(),
    sourceNo: z.string().max(50).nullable().optional(),
    amount,
    remark: z.string().max(500).nullable().optional(),
  })).min(1).max(200),
});
const advanceCreateSchema = z.object({
  direction: z.enum(['RECEIVE', 'PAY']), counterpartyName: z.string().max(200).nullable().optional(),
  amount, advanceDate: date, remark: z.string().max(1000).nullable().optional(),
});
const ssoConfigFields = {
  name: z.string().max(100).optional(),
  issuer: z.string().max(500).nullable().optional(),
  clientId: z.string().max(500).nullable().optional(),
  entryUrl: z.string().max(500).nullable().optional(),
  enabled: z.boolean().optional(),
  authorizationUrl: z.string().max(500).nullable().optional(),
  tokenUrl: z.string().max(500).nullable().optional(),
  userinfoUrl: z.string().max(500).nullable().optional(),
  redirectUri: z.string().max(500).nullable().optional(),
  scopes: z.string().max(500).nullable().optional(),
  samlEntityId: z.string().max(500).nullable().optional(),
  samlSsoUrl: z.string().max(500).nullable().optional(),
  samlCertificate: z.string().max(20000).nullable().optional(),
  autoCreateUser: z.boolean().optional(),
};
const ssoConfigCreateSchema = z.object({ ...ssoConfigFields, providerType: z.enum(['OIDC', 'SAML']).optional(), name: z.string().max(100) });
const ssoConfigUpdateSchema = z.object(ssoConfigFields).refine((v) => Object.keys(v).length > 0, '至少填写一个更新字段');

@ApiTags('finance')
@Controller('finance')
export class GapFinanceController {
  constructor(private readonly service: GapClosure2Service) {}

  @Get('currency-summary')
  @RequirePermissions(PERMISSIONS.FINANCE_LEDGER_VIEW)
  currencySummary(@Req() req: AuthenticatedRequest, @Query('period') period?: string) {
    return this.service.currencySummary(req.session!.tenantId, period, req.session!.legalEntityId ?? null);
  }

  @Get('auxiliary-balance')
  @RequirePermissions(PERMISSIONS.FINANCE_LEDGER_VIEW)
  auxiliaryBalance(@Req() req: AuthenticatedRequest, @Query('dimension') dimension: string, @Query('period') period?: string) {
    return this.service.auxiliaryBalance(req.session!.tenantId, dimension ?? 'department', period, req.session!.legalEntityId ?? null);
  }

  @Get('settings')
  @RequirePermissions(PERMISSIONS.FINANCE_LEDGER_VIEW)
  settings(@Req() req: AuthenticatedRequest) {
    return this.service.getFinanceSettings(req.session!.tenantId);
  }

  @Patch('settings')
  @RequirePermissions(PERMISSIONS.FINANCE_LEDGER_MANAGE)
  updateSettings(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    const input = parseOrThrow(z.object({ voucherReviewMode: z.enum(['IMMEDIATE', 'REVIEW']) }), body);
    return this.service.updateFinanceSettings(req.session!.tenantId, req.session!.userId, input.voucherReviewMode, metaOf(req));
  }

  @Get('settlements')
  @RequirePermissions(PERMISSIONS.FINANCE_LEDGER_VIEW)
  settlements(@Req() req: AuthenticatedRequest, @Query() query: Record<string, unknown>) {
    const { page, size } = pageQuery(query);
    return this.service.listSettlements(req.session!.tenantId, req.session!.legalEntityId ?? null, page, size, typeof query.direction === 'string' ? query.direction : undefined);
  }

  @Post('settlements')
  @RequirePermissions(PERMISSIONS.FINANCE_LEDGER_MANAGE)
  createSettlement(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    return this.service.createSettlement(req.session!.tenantId, req.session!.userId, req.session!.legalEntityId ?? null, parseOrThrow(settlementCreateSchema, body), metaOf(req));
  }

  @Post('settlements/:id/reverse')
  @RequirePermissions(PERMISSIONS.FINANCE_LEDGER_MANAGE)
  reverseSettlement(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.service.reverseSettlement(req.session!.tenantId, req.session!.userId, id, metaOf(req));
  }

  @Get('advances')
  @RequirePermissions(PERMISSIONS.FINANCE_LEDGER_VIEW)
  advances(@Req() req: AuthenticatedRequest) {
    return this.service.listAdvances(req.session!.tenantId, req.session!.legalEntityId ?? null);
  }

  @Post('advances')
  @RequirePermissions(PERMISSIONS.FINANCE_LEDGER_MANAGE)
  createAdvance(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    return this.service.createAdvance(req.session!.tenantId, req.session!.userId, req.session!.legalEntityId ?? null, parseOrThrow(advanceCreateSchema, body), metaOf(req));
  }

  @Post('advances/:id/apply')
  @RequirePermissions(PERMISSIONS.FINANCE_LEDGER_MANAGE)
  applyAdvance(@Req() req: AuthenticatedRequest, @Param('id') id: string, @Body() body: unknown) {
    const input = parseOrThrow(z.object({ amount, settlementDate: date }), body);
    return this.service.applyAdvance(req.session!.tenantId, req.session!.userId, id, input.amount, input.settlementDate, metaOf(req));
  }
}

@ApiTags('tax')
@Controller('tax')
export class GapTaxController {
  constructor(private readonly service: GapClosure2Service) {}

  @Get('codes')
  @RequirePermissions(PERMISSIONS.FINANCE_LEDGER_VIEW)
  codes(@Req() req: AuthenticatedRequest) {
    return this.service.listTaxCodes(req.session!.tenantId, req.session!.legalEntityId ?? null);
  }

  @Post('codes')
  @RequirePermissions(PERMISSIONS.FINANCE_LEDGER_MANAGE)
  createCode(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    const input = parseOrThrow(z.object({ code: z.string().max(30), name: z.string().max(100), rate: amount, effectiveFrom: date, effectiveTo: date.nullable().optional(), status: z.string().optional() }), body);
    return this.service.createTaxCode(req.session!.tenantId, req.session!.userId, req.session!.legalEntityId ?? null, input, metaOf(req));
  }

  @Patch('codes/:id')
  @RequirePermissions(PERMISSIONS.FINANCE_LEDGER_MANAGE)
  updateCode(@Req() req: AuthenticatedRequest, @Param('id') id: string, @Body() body: unknown) {
    const input = parseOrThrow(z.object({ name: z.string().max(100).optional(), rate: amount.optional(), effectiveTo: date.nullable().optional(), status: z.string().optional() }), body);
    return this.service.updateTaxCode(req.session!.tenantId, req.session!.userId, id, input, metaOf(req));
  }

  @Get('calc')
  @RequirePermissions(PERMISSIONS.FINANCE_LEDGER_VIEW)
  calc(@Query('amount') amountValue: string, @Query('rate') rate: string, @Query('inclusive') inclusive?: string) {
    return this.service.calcTax(amountValue ?? '0', rate ?? '0', inclusive === 'true' || inclusive === '1');
  }

  @Get('filings')
  @RequirePermissions(PERMISSIONS.FINANCE_LEDGER_VIEW)
  filings(@Req() req: AuthenticatedRequest, @Query('period') period?: string) {
    return this.service.listTaxFilings(req.session!.tenantId, req.session!.legalEntityId ?? null, period);
  }

  @Post('filings/generate')
  @RequirePermissions(PERMISSIONS.FINANCE_LEDGER_MANAGE)
  generate(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    const input = parseOrThrow(z.object({ period: z.string().regex(/^[1-9]\d{3}-(0[1-9]|1[0-2])$/) }), body);
    return this.service.generateTaxFiling(req.session!.tenantId, req.session!.userId, req.session!.legalEntityId ?? null, input.period, metaOf(req));
  }

  @Post('filings/:id/file')
  @RequirePermissions(PERMISSIONS.FINANCE_LEDGER_MANAGE)
  file(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.service.fileTaxFiling(req.session!.tenantId, req.session!.userId, id, metaOf(req));
  }
}

@ApiTags('funds')
@Controller('funds')
export class GapFundsController {
  constructor(private readonly service: GapClosure2Service) {}

  @Get('fund-plans')
  @RequirePermissions(PERMISSIONS.FUNDS_VIEW)
  plans(@Req() req: AuthenticatedRequest, @Query('period') period?: string) {
    return this.service.listFundPlans(req.session!.tenantId, req.session!.legalEntityId ?? null, period);
  }

  @Post('fund-plans')
  @RequirePermissions(PERMISSIONS.FUNDS_MANAGE)
  createPlan(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    const input = parseOrThrow(z.object({ period: z.string().regex(/^[1-9]\d{3}-(0[1-9]|1[0-2])$/), category: z.enum(['INFLOW', 'OUTFLOW']), description: z.string().max(200), plannedAmount: amount }), body);
    return this.service.createFundPlan(req.session!.tenantId, req.session!.userId, req.session!.legalEntityId ?? null, input, metaOf(req));
  }

  @Patch('fund-plans/:id')
  @RequirePermissions(PERMISSIONS.FUNDS_MANAGE)
  updatePlan(@Req() req: AuthenticatedRequest, @Param('id') id: string, @Body() body: unknown) {
    const input = parseOrThrow(z.object({ plannedAmount: amount.optional(), actualAmount: amount.optional(), status: z.string().optional(), description: z.string().max(200).optional() }), body);
    return this.service.updateFundPlan(req.session!.tenantId, req.session!.userId, id, input, metaOf(req));
  }

  @Get('cash-forecast')
  @RequirePermissions(PERMISSIONS.FUNDS_VIEW)
  cashForecast(@Req() req: AuthenticatedRequest, @Query('from') from?: string, @Query('months') months?: string) {
    return this.service.cashForecast(req.session!.tenantId, req.session!.legalEntityId ?? null, from, Number(months ?? 3) || 3);
  }

  @Get('payment-batches')
  @RequirePermissions(PERMISSIONS.FUNDS_VIEW)
  batches(@Req() req: AuthenticatedRequest) {
    return this.service.listPaymentBatches(req.session!.tenantId, req.session!.legalEntityId ?? null);
  }

  @Post('payment-batches')
  @RequirePermissions(PERMISSIONS.FUNDS_MANAGE)
  createBatch(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    const input = parseOrThrow(z.object({ batchDate: date, remark: z.string().max(1000).nullable().optional(), paymentIds: z.array(z.string().uuid()).min(1) }), body);
    return this.service.createPaymentBatch(req.session!.tenantId, req.session!.userId, req.session!.legalEntityId ?? null, input, metaOf(req));
  }

  @Post('payment-batches/:id/submit')
  @RequirePermissions(PERMISSIONS.FUNDS_MANAGE)
  submitBatch(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.service.submitPaymentBatch(req.session!.tenantId, req.session!.userId, id, metaOf(req));
  }

  @Post('payment-batches/:id/confirm')
  @RequirePermissions(PERMISSIONS.FUNDS_MANAGE)
  confirmBatch(@Req() req: AuthenticatedRequest, @Param('id') id: string, @Body() body: unknown) {
    const input = parseOrThrow(z.object({ receiptNo: z.string().max(50).nullable().optional(), receiptDate: date.nullable().optional() }), body ?? {});
    return this.service.confirmPaymentBatch(req.session!.tenantId, req.session!.userId, id, input, metaOf(req));
  }
}

@ApiTags('purchase')
@Controller('purchase')
export class GapPurchaseController {
  constructor(private readonly service: GapClosure2Service) {}

  @Get('inquiries')
  @RequirePermissions(PERMISSIONS.PURCHASE_ORDER_VIEW)
  inquiries(@Req() req: AuthenticatedRequest) {
    return this.service.listInquiries(req.session!.tenantId, req.session!.legalEntityId ?? null);
  }

  @Post('inquiries')
  @RequirePermissions(PERMISSIONS.PURCHASE_ORDER_CREATE)
  createInquiry(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    const input = parseOrThrow(z.object({ title: z.string().max(200), deadline: date.nullable().optional(), lines: z.array(z.object({ materialId: z.string().uuid(), quantity: amount, remark: z.string().nullable().optional() })).min(1) }), body);
    return this.service.createInquiry(req.session!.tenantId, req.session!.userId, req.session!.legalEntityId ?? null, input, metaOf(req));
  }

  @Get('inquiries/:id')
  @RequirePermissions(PERMISSIONS.PURCHASE_ORDER_VIEW)
  inquiry(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.service.getInquiry(req.session!.tenantId, id);
  }

  @Post('inquiries/:id/quotes')
  @RequirePermissions(PERMISSIONS.PURCHASE_ORDER_CREATE)
  addQuote(@Req() req: AuthenticatedRequest, @Param('id') id: string, @Body() body: unknown) {
    const input = parseOrThrow(z.object({ supplierId: z.string().uuid(), unitPrice: amount, leadTimeDays: z.number().int().min(0).optional(), validUntil: date.nullable().optional(), remark: z.string().nullable().optional() }), body);
    return this.service.addQuote(req.session!.tenantId, req.session!.userId, id, input, metaOf(req));
  }

  @Post('quotes/:id/select')
  @RequirePermissions(PERMISSIONS.PURCHASE_ORDER_CREATE)
  selectQuote(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.service.selectQuote(req.session!.tenantId, req.session!.userId, id, metaOf(req));
  }

  @Get('supplier-evaluations')
  @RequirePermissions(PERMISSIONS.PURCHASE_ORDER_VIEW)
  evaluations(@Req() req: AuthenticatedRequest, @Query('supplierId') supplierId?: string) {
    return this.service.listSupplierEvaluations(req.session!.tenantId, req.session!.legalEntityId ?? null, supplierId);
  }

  @Post('supplier-evaluations')
  @RequirePermissions(PERMISSIONS.PURCHASE_ORDER_CREATE)
  createEvaluation(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    const input = parseOrThrow(z.object({
      supplierId: z.string().uuid(), period: z.string().regex(/^[1-9]\d{3}-(0[1-9]|1[0-2])$/),
      qualityScore: amount, deliveryScore: amount, serviceScore: amount,
      comment: z.string().nullable().optional(), evaluator: z.string().nullable().optional(),
    }), body);
    return this.service.createSupplierEvaluation(req.session!.tenantId, req.session!.userId, req.session!.legalEntityId ?? null, input, metaOf(req));
  }

  @Get('orders/:id/revisions')
  @RequirePermissions(PERMISSIONS.PURCHASE_ORDER_VIEW)
  revisions(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.service.listOrderRevisions(req.session!.tenantId, id);
  }
}

@ApiTags('manufacturing')
@Controller('manufacturing')
export class GapManufacturingController {
  constructor(private readonly service: GapClosure2Service) {}

  @Get('work-centers')
  @RequirePermissions('manufacturing:view')
  workCenters(@Req() req: AuthenticatedRequest) {
    return this.service.listWorkCenters(req.session!.tenantId, req.session!.legalEntityId ?? null);
  }

  @Post('work-centers')
  @RequirePermissions('manufacturing:manage')
  createWorkCenter(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    const input = parseOrThrow(z.object({ workCenterCode: z.string().max(50), workCenterName: z.string().max(200), dailyCapacityHours: amount.optional(), workdays: z.string().max(20).optional() }), body);
    return this.service.createWorkCenter(req.session!.tenantId, req.session!.userId, req.session!.legalEntityId ?? null, input, metaOf(req));
  }

  @Get('work-centers/:id/calendar')
  @RequirePermissions('manufacturing:view')
  calendar(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.service.getWorkCenterCalendar(req.session!.tenantId, id);
  }

  @Post('work-centers/:id/calendar')
  @RequirePermissions('manufacturing:manage')
  setCalendar(@Req() req: AuthenticatedRequest, @Param('id') id: string, @Body() body: unknown) {
    const input = parseOrThrow(z.object({ calendarDate: date, capacityHours: amount.optional(), isWorking: z.boolean().optional() }), body);
    return this.service.upsertWorkCenterCalendar(req.session!.tenantId, id, input);
  }

  @Get('routings')
  @RequirePermissions('manufacturing:view')
  routings(@Req() req: AuthenticatedRequest) {
    return this.service.listRoutings(req.session!.tenantId, req.session!.legalEntityId ?? null);
  }

  @Post('routings')
  @RequirePermissions('manufacturing:manage')
  createRouting(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    const input = parseOrThrow(z.object({ routingCode: z.string().max(50), routingName: z.string().max(200), materialId: z.string().uuid().nullable().optional(), version: z.string().max(20).optional() }), body);
    return this.service.createRouting(req.session!.tenantId, req.session!.userId, req.session!.legalEntityId ?? null, input, metaOf(req));
  }

  @Get('routings/:id')
  @RequirePermissions('manufacturing:view')
  routing(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.service.getRouting(req.session!.tenantId, id);
  }

  @Post('routings/:id/operations')
  @RequirePermissions('manufacturing:manage')
  addOperation(@Req() req: AuthenticatedRequest, @Param('id') id: string, @Body() body: unknown) {
    const input = parseOrThrow(z.object({ sequence: z.number().int().min(1), operationName: z.string().max(200), workCenterId: z.string().uuid().nullable().optional(), setupMinutes: z.number().int().min(0).optional(), runMinutesPerUnit: amount.optional(), description: z.string().nullable().optional() }), body);
    return this.service.addRoutingOperation(req.session!.tenantId, id, input);
  }

  @Get('production-reports')
  @RequirePermissions('manufacturing:view')
  productionReports(@Req() req: AuthenticatedRequest, @Query('productionOrderId') productionOrderId?: string) {
    return this.service.listProductionReports(req.session!.tenantId, productionOrderId);
  }

  @Post('production-reports')
  @RequirePermissions('manufacturing:manage')
  createProductionReport(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    const input = parseOrThrow(z.object({ productionOrderId: z.string().uuid(), routingOperationId: z.string().uuid().nullable().optional(), reportDate: date, quantity: amount, qualifiedQty: amount.optional(), workHours: amount.optional(), reportedBy: z.string().nullable().optional(), remark: z.string().nullable().optional() }), body);
    return this.service.createProductionReport(req.session!.tenantId, req.session!.userId, req.session!.legalEntityId ?? null, input, metaOf(req));
  }
}

@ApiTags('inventory')
@Controller('inventory')
export class GapInventoryController {
  constructor(private readonly service: GapClosure2Service) {}

  @Get('locations')
  @RequirePermissions(PERMISSIONS.INVENTORY_STOCK_VIEW)
  locations(@Req() req: AuthenticatedRequest, @Query('warehouseId') warehouseId?: string) {
    return this.service.listWarehouseLocations(req.session!.tenantId, warehouseId);
  }

  @Post('locations')
  @RequirePermissions(PERMISSIONS.INVENTORY_STOCK_MANAGE)
  createLocation(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    const input = parseOrThrow(z.object({ warehouseId: z.string().uuid(), locationCode: z.string().max(50), locationName: z.string().max(200), zone: z.string().max(100).nullable().optional() }), body);
    return this.service.createWarehouseLocation(req.session!.tenantId, req.session!.userId, req.session!.legalEntityId ?? null, input, metaOf(req));
  }

  @Get('serials')
  @RequirePermissions(PERMISSIONS.INVENTORY_STOCK_VIEW)
  serials(@Req() req: AuthenticatedRequest, @Query() query: Record<string, unknown>) {
    return this.service.listInventorySerials(req.session!.tenantId, {
      materialId: typeof query.materialId === 'string' ? query.materialId : undefined,
      status: typeof query.status === 'string' ? query.status : undefined,
      keyword: typeof query.keyword === 'string' ? query.keyword : undefined,
    });
  }

  @Post('serials')
  @RequirePermissions(PERMISSIONS.INVENTORY_STOCK_MANAGE)
  createSerial(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    const input = parseOrThrow(z.object({ warehouseId: z.string().uuid(), materialId: z.string().uuid(), serialNo: z.string().max(100), batchNo: z.string().nullable().optional(), inboundDate: date.nullable().optional(), sourceType: z.string().nullable().optional(), sourceId: z.string().uuid().nullable().optional() }), body);
    return this.service.createInventorySerial(req.session!.tenantId, req.session!.userId, req.session!.legalEntityId ?? null, input, metaOf(req));
  }

  @Patch('serials/:id')
  @RequirePermissions(PERMISSIONS.INVENTORY_STOCK_MANAGE)
  updateSerial(@Req() req: AuthenticatedRequest, @Param('id') id: string, @Body() body: unknown) {
    const input = parseOrThrow(z.object({ status: z.string().max(20), outboundDate: date.nullable().optional() }), body);
    return this.service.updateInventorySerial(req.session!.tenantId, req.session!.userId, id, input, metaOf(req));
  }
}

@ApiTags('sales')
@Controller('sales')
export class GapSalesController {
  constructor(private readonly service: GapClosure2Service) {}

  @Get('price-lists')
  @RequirePermissions(PERMISSIONS.SALES_ORDER_VIEW)
  priceLists(@Req() req: AuthenticatedRequest) {
    return this.service.listPriceLists(req.session!.tenantId, req.session!.legalEntityId ?? null);
  }

  @Post('price-lists')
  @RequirePermissions(PERMISSIONS.SALES_ORDER_CREATE)
  createPriceList(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    const input = parseOrThrow(z.object({ name: z.string().max(200), customerId: z.string().uuid().nullable().optional(), currency: z.string().max(3).optional(), validFrom: date.nullable().optional(), validTo: date.nullable().optional() }), body);
    return this.service.createPriceList(req.session!.tenantId, req.session!.userId, req.session!.legalEntityId ?? null, input, metaOf(req));
  }

  @Post('price-lists/:id/items')
  @RequirePermissions(PERMISSIONS.SALES_ORDER_CREATE)
  addPriceItem(@Req() req: AuthenticatedRequest, @Param('id') id: string, @Body() body: unknown) {
    const input = parseOrThrow(z.object({ materialId: z.string().uuid(), unitPrice: amount, minQty: amount.optional() }), body);
    return this.service.addPriceListItem(req.session!.tenantId, id, input);
  }

  @Get('price-lookup')
  @RequirePermissions(PERMISSIONS.SALES_ORDER_VIEW)
  priceLookup(@Req() req: AuthenticatedRequest, @Query('materialId') materialId: string, @Query('customerId') customerId?: string, @Query('quantity') quantity?: string) {
    return this.service.lookupPrice(req.session!.tenantId, materialId, customerId, quantity);
  }

  @Get('discount-policies')
  @RequirePermissions(PERMISSIONS.SALES_ORDER_VIEW)
  discountPolicies(@Req() req: AuthenticatedRequest) {
    return this.service.listDiscountPolicies(req.session!.tenantId, req.session!.legalEntityId ?? null);
  }

  @Post('discount-policies')
  @RequirePermissions(PERMISSIONS.SALES_ORDER_CREATE)
  createDiscountPolicy(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    const input = parseOrThrow(z.object({ name: z.string().max(200), customerId: z.string().uuid().nullable().optional(), discountRate: amount, minMarginRate: amount, validFrom: date.nullable().optional(), validTo: date.nullable().optional() }), body);
    return this.service.createDiscountPolicy(req.session!.tenantId, req.session!.userId, req.session!.legalEntityId ?? null, input, metaOf(req));
  }

  @Post('orders/:id/margin-evaluate')
  @RequirePermissions(PERMISSIONS.SALES_ORDER_VIEW)
  marginEvaluate(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.service.evaluateOrderMargin(req.session!.tenantId, id);
  }

  @Post('orders/:id/margin-approve')
  @RequirePermissions(PERMISSIONS.SALES_ORDER_APPROVE)
  marginApprove(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.service.approveOrderMargin(req.session!.tenantId, req.session!.userId, id, metaOf(req));
  }
}

@ApiTags('extended')
@Controller('extended')
export class GapExtendedController {
  constructor(private readonly service: GapClosure2Service) {}

  @Get('asset-transfers') @RequirePermissions('asset:view')
  assetTransfers(@Req() req: AuthenticatedRequest, @Query('assetId') assetId?: string) { return this.service.listAssetTransfers(req.session!.tenantId, assetId); }
  @Post('asset-transfers') @RequirePermissions('asset:manage')
  createAssetTransfer(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    return this.service.createAssetTransfer(req.session!.tenantId, req.session!.userId, parseOrThrow(z.object({ assetId: z.string().uuid(), fromDepartment: z.string().optional(), toDepartment: z.string().optional(), fromLocation: z.string().optional(), toLocation: z.string().optional(), transferDate: date, reason: z.string().optional() }), body), metaOf(req));
  }
  @Get('asset-counts') @RequirePermissions('asset:view')
  assetCounts(@Req() req: AuthenticatedRequest, @Query('assetId') assetId?: string) { return this.service.listAssetCounts(req.session!.tenantId, assetId); }
  @Post('asset-counts') @RequirePermissions('asset:manage')
  createAssetCount(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    return this.service.createAssetCount(req.session!.tenantId, req.session!.userId, parseOrThrow(z.object({ assetId: z.string().uuid(), countDate: date, result: z.string().optional(), remark: z.string().optional() }), body), metaOf(req));
  }
  @Get('asset-repairs') @RequirePermissions('asset:view')
  assetRepairs(@Req() req: AuthenticatedRequest, @Query('assetId') assetId?: string) { return this.service.listAssetRepairs(req.session!.tenantId, assetId); }
  @Post('asset-repairs') @RequirePermissions('asset:manage')
  createAssetRepair(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    return this.service.createAssetRepair(req.session!.tenantId, req.session!.userId, parseOrThrow(z.object({ assetId: z.string().uuid(), repairDate: date, description: z.string().optional(), cost: amount.optional(), status: z.string().optional() }), body), metaOf(req));
  }
  @Get('shift-schedules') @RequirePermissions('hr:view')
  shiftSchedules(@Req() req: AuthenticatedRequest, @Query('workDate') workDate?: string) { return this.service.listShiftSchedules(req.session!.tenantId, workDate); }
  @Post('shift-schedules') @RequirePermissions('hr:manage')
  createShiftSchedule(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    return this.service.createShiftSchedule(req.session!.tenantId, req.session!.userId, parseOrThrow(z.object({ employeeNo: z.string(), workDate: date, shiftCode: z.string().optional(), startTime: z.string().optional(), endTime: z.string().optional() }), body), metaOf(req));
  }
  @Get('leave-requests') @RequirePermissions('hr:view')
  leaveRequests(@Req() req: AuthenticatedRequest, @Query('employeeNo') employeeNo?: string) { return this.service.listLeaveRequests(req.session!.tenantId, employeeNo); }
  @Post('leave-requests') @RequirePermissions('hr:manage')
  createLeaveRequest(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    return this.service.createLeaveRequest(req.session!.tenantId, req.session!.userId, parseOrThrow(z.object({ employeeNo: z.string(), leaveType: z.string().optional(), startDate: date, endDate: date, days: amount, reason: z.string().optional() }), body), metaOf(req));
  }
  @Get('project-milestones') @RequirePermissions('project:view')
  milestones(@Req() req: AuthenticatedRequest, @Query('projectId') projectId?: string) { return this.service.listProjectMilestones(req.session!.tenantId, projectId); }
  @Post('project-milestones') @RequirePermissions('project:manage')
  createMilestone(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    return this.service.createProjectMilestone(req.session!.tenantId, req.session!.userId, parseOrThrow(z.object({ projectId: z.string().uuid(), milestoneName: z.string().max(200), dueDate: date.optional(), status: z.string().optional() }), body), metaOf(req));
  }
  @Get('project-timesheets') @RequirePermissions('project:view')
  timesheets(@Req() req: AuthenticatedRequest, @Query('projectId') projectId?: string) { return this.service.listProjectTimesheets(req.session!.tenantId, projectId); }
  @Post('project-timesheets') @RequirePermissions('project:manage')
  createTimesheet(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    return this.service.createProjectTimesheet(req.session!.tenantId, req.session!.userId, parseOrThrow(z.object({ projectId: z.string().uuid(), employeeName: z.string().max(100), workDate: date, hours: amount, description: z.string().optional() }), body), metaOf(req));
  }
  @Get('retail-promotions') @RequirePermissions('retail:view')
  promotions(@Req() req: AuthenticatedRequest) { return this.service.listRetailPromotions(req.session!.tenantId); }
  @Post('retail-promotions') @RequirePermissions('retail:manage')
  createPromotion(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    return this.service.createRetailPromotion(req.session!.tenantId, req.session!.userId, parseOrThrow(z.object({ name: z.string().max(200), promotionType: z.string().optional(), discountRate: amount, startDate: date.optional(), endDate: date.optional() }), body), metaOf(req));
  }
  @Get('ecommerce-reconciliations') @RequirePermissions('retail:view')
  reconciliations(@Req() req: AuthenticatedRequest, @Query('period') period?: string) { return this.service.listEcommerceReconciliations(req.session!.tenantId, period); }
  @Post('ecommerce-reconciliations') @RequirePermissions('retail:manage')
  createReconciliation(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    return this.service.createEcommerceReconciliation(req.session!.tenantId, req.session!.userId, parseOrThrow(z.object({ period: z.string(), channel: z.string().max(30), orderCount: z.number().int().optional(), salesAmount: amount.optional(), platformFee: amount.optional(), settlementAmount: amount.optional() }), body), metaOf(req));
  }
  @Get('portal-asns') @RequirePermissions(PERMISSIONS.PORTAL_VIEW)
  portalAsns(@Req() req: AuthenticatedRequest) { return this.service.listPortalAsns(req.session!.tenantId); }
  @Post('portal-asns') @RequirePermissions(PERMISSIONS.PORTAL_MANAGE)
  createPortalAsn(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    return this.service.createPortalAsn(req.session!.tenantId, req.session!.userId, parseOrThrow(z.object({ portalTokenId: z.string().uuid(), purchaseOrderId: z.string().uuid(), asnNo: z.string().max(50), shipDate: date.optional(), expectedDate: date.optional(), remark: z.string().optional() }), body), metaOf(req));
  }
}

@ApiTags('platform')
@Controller('platform')
export class GapPlatformController {
  constructor(private readonly service: GapClosure2Service) {}

  @Get('api-tokens') @RequirePermissions(PERMISSIONS.PLATFORM_TENANT_MANAGE)
  apiTokens(@Req() req: AuthenticatedRequest) { return this.service.listApiTokens(req.session!.tenantId); }
  @Post('api-tokens') @RequirePermissions(PERMISSIONS.PLATFORM_TENANT_MANAGE)
  createApiToken(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    const input = parseOrThrow(z.object({ userId: z.string().uuid(), name: z.string().max(100), scopes: z.array(z.string()).nullable().optional(), expiresAt: z.string().nullable().optional(), legalEntityId: z.string().uuid().nullable().optional() }), body);
    return this.service.createApiToken(req.session!.tenantId, req.session!.userId, input, metaOf(req));
  }
  @Post('api-tokens/:id/revoke') @RequirePermissions(PERMISSIONS.PLATFORM_TENANT_MANAGE)
  revokeApiToken(@Req() req: AuthenticatedRequest, @Param('id') id: string) { return this.service.revokeApiToken(req.session!.tenantId, req.session!.userId, id, metaOf(req)); }
  @Get('sso-configs') @RequirePermissions(PERMISSIONS.PLATFORM_TENANT_MANAGE)
  ssoConfigs(@Req() req: AuthenticatedRequest) { return this.service.listSsoConfigs(req.session!.tenantId); }
  @Post('sso-configs') @RequirePermissions(PERMISSIONS.PLATFORM_TENANT_MANAGE)
  createSsoConfig(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    const input = parseOrThrow(ssoConfigCreateSchema, body);
    return this.service.createSsoConfig(req.session!.tenantId, req.session!.userId, input, metaOf(req));
  }
  @Patch('sso-configs/:id') @RequirePermissions(PERMISSIONS.PLATFORM_TENANT_MANAGE)
  updateSsoConfig(@Req() req: AuthenticatedRequest, @Param('id') id: string, @Body() body: unknown) {
    const input = parseOrThrow(ssoConfigUpdateSchema, body);
    return this.service.updateSsoConfig(req.session!.tenantId, req.session!.userId, id, input, metaOf(req));
  }
  @Get('roles/:id/scope') @RequirePermissions(PERMISSIONS.IDENTITY_ROLE_MANAGE)
  roleScope(@Req() req: AuthenticatedRequest, @Param('id') id: string) { return this.service.getRoleScope(req.session!.tenantId, id); }
  @Patch('roles/:id/scope') @RequirePermissions(PERMISSIONS.IDENTITY_ROLE_MANAGE)
  updateRoleScope(@Req() req: AuthenticatedRequest, @Param('id') id: string, @Body() body: unknown) {
    const input = parseOrThrow(z.object({ scopeType: z.string(), scopeConfig: z.object({ legalEntityIds: z.array(z.string().uuid()).optional(), orgUnitIds: z.array(z.string().uuid()).optional() }).nullable().optional() }), body);
    return this.service.updateRoleScope(req.session!.tenantId, req.session!.userId, id, input, metaOf(req));
  }
}

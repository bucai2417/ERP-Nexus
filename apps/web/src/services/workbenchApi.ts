import { apiFetch } from './api';

const qs = (params: Record<string, unknown> = {}) => {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== '') search.set(key, String(value));
  }
  const text = search.toString();
  return text ? `?${text}` : '';
};

// 缺口补齐二期（0049）与财务深化（0050）前端客户端
export const gapApi = {
  currencySummary: (period?: string) => apiFetch<Record<string, unknown>>(`/finance/currency-summary${qs({ period })}`),
  auxiliaryBalance: (dimension: string, period?: string) =>
    apiFetch<Record<string, unknown>>(`/finance/auxiliary-balance${qs({ dimension, period })}`),
  financeSettings: () => apiFetch<{ voucherReviewMode: string }>('/finance/settings'),
  updateFinanceSettings: (voucherReviewMode: string) =>
    apiFetch<{ voucherReviewMode: string }>('/finance/settings', { method: 'PATCH', body: JSON.stringify({ voucherReviewMode }) }),
  settlements: () => apiFetch<{ items: Record<string, unknown>[] }>('/finance/settlements'),
  createSettlement: (body: Record<string, unknown>) =>
    apiFetch<Record<string, unknown>>('/finance/settlements', { method: 'POST', body: JSON.stringify(body) }),
  reverseSettlement: (id: string) =>
    apiFetch<Record<string, unknown>>(`/finance/settlements/${id}/reverse`, { method: 'POST', body: '{}' }),
  advances: () => apiFetch<{ items: Record<string, unknown>[] }>('/finance/advances'),
  createAdvance: (body: Record<string, unknown>) =>
    apiFetch<Record<string, unknown>>('/finance/advances', { method: 'POST', body: JSON.stringify(body) }),
  applyAdvance: (id: string, body: Record<string, unknown>) =>
    apiFetch<Record<string, unknown>>(`/finance/advances/${id}/apply`, { method: 'POST', body: JSON.stringify(body) }),

  taxCodes: () => apiFetch<{ items: Record<string, unknown>[] }>('/tax/codes'),
  createTaxCode: (body: Record<string, unknown>) =>
    apiFetch<Record<string, unknown>>('/tax/codes', { method: 'POST', body: JSON.stringify(body) }),
  updateTaxCode: (id: string, body: Record<string, unknown>) =>
    apiFetch<Record<string, unknown>>(`/tax/codes/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
  taxCalc: (params: { amount: string; rate: string; inclusive?: boolean }) =>
    apiFetch<Record<string, unknown>>(`/tax/calc${qs(params)}`),
  taxFilings: () => apiFetch<{ items: Record<string, unknown>[] }>('/tax/filings'),
  generateTaxFiling: (period: string) =>
    apiFetch<Record<string, unknown>>('/tax/filings/generate', { method: 'POST', body: JSON.stringify({ period }) }),
  fileTaxFiling: (id: string) =>
    apiFetch<Record<string, unknown>>(`/tax/filings/${id}/file`, { method: 'POST', body: '{}' }),

  fundPlans: () => apiFetch<{ items: Record<string, unknown>[] }>('/funds/fund-plans'),
  createFundPlan: (body: Record<string, unknown>) =>
    apiFetch<Record<string, unknown>>('/funds/fund-plans', { method: 'POST', body: JSON.stringify(body) }),
  updateFundPlan: (id: string, body: Record<string, unknown>) =>
    apiFetch<Record<string, unknown>>(`/funds/fund-plans/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
  cashForecast: (from?: string, months?: number) =>
    apiFetch<{ items: Record<string, unknown>[]; openingCash: string }>(`/funds/cash-forecast${qs({ from, months })}`),
  paymentBatches: () => apiFetch<{ items: Record<string, unknown>[] }>('/funds/payment-batches'),
  createPaymentBatch: (body: Record<string, unknown>) =>
    apiFetch<Record<string, unknown>>('/funds/payment-batches', { method: 'POST', body: JSON.stringify(body) }),
  submitPaymentBatch: (id: string) =>
    apiFetch<Record<string, unknown>>(`/funds/payment-batches/${id}/submit`, { method: 'POST', body: '{}' }),
  confirmPaymentBatch: (id: string) =>
    apiFetch<Record<string, unknown>>(`/funds/payment-batches/${id}/confirm`, { method: 'POST', body: '{}' }),

  inquiries: () => apiFetch<{ items: Record<string, unknown>[] }>('/purchase/inquiries'),
  createInquiry: (body: Record<string, unknown>) =>
    apiFetch<Record<string, unknown>>('/purchase/inquiries', { method: 'POST', body: JSON.stringify(body) }),
  inquiry: (id: string) => apiFetch<Record<string, unknown>>(`/purchase/inquiries/${id}`),
  addQuote: (id: string, body: Record<string, unknown>) =>
    apiFetch<Record<string, unknown>>(`/purchase/inquiries/${id}/quotes`, { method: 'POST', body: JSON.stringify(body) }),
  selectQuote: (id: string) =>
    apiFetch<Record<string, unknown>>(`/purchase/quotes/${id}/select`, { method: 'POST', body: '{}' }),
  supplierEvaluations: () => apiFetch<{ items: Record<string, unknown>[] }>('/purchase/supplier-evaluations'),
  createSupplierEvaluation: (body: Record<string, unknown>) =>
    apiFetch<Record<string, unknown>>('/purchase/supplier-evaluations', { method: 'POST', body: JSON.stringify(body) }),
  orderRevisions: (id: string) => apiFetch<{ items: Record<string, unknown>[] }>(`/purchase/orders/${id}/revisions`),

  workCenters: () => apiFetch<{ items: Record<string, unknown>[] }>('/manufacturing/work-centers'),
  createWorkCenter: (body: Record<string, unknown>) =>
    apiFetch<Record<string, unknown>>('/manufacturing/work-centers', { method: 'POST', body: JSON.stringify(body) }),
  workCenterCalendar: (id: string) => apiFetch<{ items: Record<string, unknown>[] }>(`/manufacturing/work-centers/${id}/calendar`),
  saveWorkCenterCalendar: (id: string, body: Record<string, unknown>) =>
    apiFetch<Record<string, unknown>>(`/manufacturing/work-centers/${id}/calendar`, { method: 'POST', body: JSON.stringify(body) }),
  routings: () => apiFetch<{ items: Record<string, unknown>[] }>('/manufacturing/routings'),
  createRouting: (body: Record<string, unknown>) =>
    apiFetch<Record<string, unknown>>('/manufacturing/routings', { method: 'POST', body: JSON.stringify(body) }),
  routing: (id: string) => apiFetch<Record<string, unknown>>(`/manufacturing/routings/${id}`),
  addRoutingOperation: (id: string, body: Record<string, unknown>) =>
    apiFetch<Record<string, unknown>>(`/manufacturing/routings/${id}/operations`, { method: 'POST', body: JSON.stringify(body) }),
  productionReports: () => apiFetch<{ items: Record<string, unknown>[] }>('/manufacturing/production-reports'),
  createProductionReport: (body: Record<string, unknown>) =>
    apiFetch<Record<string, unknown>>('/manufacturing/production-reports', { method: 'POST', body: JSON.stringify(body) }),

  locations: () => apiFetch<{ items: Record<string, unknown>[] }>('/inventory/locations'),
  createLocation: (body: Record<string, unknown>) =>
    apiFetch<Record<string, unknown>>('/inventory/locations', { method: 'POST', body: JSON.stringify(body) }),
  serials: (params: { status?: string; materialId?: string }) => apiFetch<{ items: Record<string, unknown>[] }>(`/inventory/serials${qs(params)}`),
  createSerial: (body: Record<string, unknown>) =>
    apiFetch<Record<string, unknown>>('/inventory/serials', { method: 'POST', body: JSON.stringify(body) }),
  updateSerial: (id: string, body: Record<string, unknown>) =>
    apiFetch<Record<string, unknown>>(`/inventory/serials/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),

  priceLists: () => apiFetch<{ items: Record<string, unknown>[] }>('/sales/price-lists'),
  createPriceList: (body: Record<string, unknown>) =>
    apiFetch<Record<string, unknown>>('/sales/price-lists', { method: 'POST', body: JSON.stringify(body) }),
  addPriceListItem: (id: string, body: Record<string, unknown>) =>
    apiFetch<Record<string, unknown>>(`/sales/price-lists/${id}/items`, { method: 'POST', body: JSON.stringify(body) }),
  priceLookup: (params: { materialId: string; customerId?: string; quantity?: string }) =>
    apiFetch<Record<string, unknown>>(`/sales/price-lookup${qs(params)}`),
  discountPolicies: () => apiFetch<{ items: Record<string, unknown>[] }>('/sales/discount-policies'),
  createDiscountPolicy: (body: Record<string, unknown>) =>
    apiFetch<Record<string, unknown>>('/sales/discount-policies', { method: 'POST', body: JSON.stringify(body) }),
  evaluateMargin: (id: string) =>
    apiFetch<Record<string, unknown>>(`/sales/orders/${id}/margin-evaluate`, { method: 'POST', body: '{}' }),
  approveMargin: (id: string, body: Record<string, unknown>) =>
    apiFetch<Record<string, unknown>>(`/sales/orders/${id}/margin-approve`, { method: 'POST', body: JSON.stringify(body) }),

  extendedList: (entity: string, params?: Record<string, unknown>) =>
    apiFetch<{ items: Record<string, unknown>[] }>(`/extended/${entity}${qs(params)}`),
  extendedCreate: (entity: string, body: Record<string, unknown>) =>
    apiFetch<Record<string, unknown>>(`/extended/${entity}`, { method: 'POST', body: JSON.stringify(body) }),

  apiTokens: () => apiFetch<{ items: Record<string, unknown>[] }>('/platform/api-tokens'),
  createApiToken: (body: Record<string, unknown>) =>
    apiFetch<Record<string, unknown> & { token: string }>('/platform/api-tokens', { method: 'POST', body: JSON.stringify(body) }),
  revokeApiToken: (id: string) =>
    apiFetch<Record<string, unknown>>(`/platform/api-tokens/${id}/revoke`, { method: 'POST', body: '{}' }),
  ssoConfigs: () => apiFetch<{ items: Record<string, unknown>[] }>('/platform/sso-configs'),
  createSsoConfig: (body: Record<string, unknown>) =>
    apiFetch<Record<string, unknown>>('/platform/sso-configs', { method: 'POST', body: JSON.stringify(body) }),
  updateSsoConfig: (id: string, body: Record<string, unknown>) =>
    apiFetch<Record<string, unknown>>(`/platform/sso-configs/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
  roleScope: (id: string) => apiFetch<Record<string, unknown>>(`/platform/roles/${id}/scope`),
  updateRoleScope: (id: string, body: Record<string, unknown>) =>
    apiFetch<Record<string, unknown>>(`/platform/roles/${id}/scope`, { method: 'PATCH', body: JSON.stringify(body) }),
  ssoProviders: () => apiFetch<Record<string, unknown>[]>('/auth/sso/providers'),
  ssoConfigsDetail: () => apiFetch<Record<string, unknown>[]>('/auth/sso/configs'),
  ssoStart: (providerId: string) => apiFetch<{ url: string; state: string }>(`/auth/sso/start${qs({ providerId })}`),
  saveSsoSecret: (id: string, clientSecret: string | null) =>
    apiFetch<Record<string, unknown>>(`/auth/sso/configs/${id}/secret`, { method: 'POST', body: JSON.stringify({ clientSecret }) }),
};

export const financeDepthApi = {
  fxPreview: (period: string) => apiFetch<{ items: Record<string, unknown>[]; totalGainLoss: string }>(`/finance-depth/fx-revaluation/preview${qs({ period })}`),
  fxList: () => apiFetch<Record<string, unknown>[] | { items: Record<string, unknown>[] }>('/finance-depth/fx-revaluation'),
  fxCreate: (body: { period: string; closingRates?: Record<string, string>; note?: string }) =>
    apiFetch<Record<string, unknown>>('/finance-depth/fx-revaluation', { method: 'POST', body: JSON.stringify(body) }),
  translatedTrialBalance: (period: string, currency: string) =>
    apiFetch<{ items: Record<string, unknown>[] }>(`/finance-depth/translated-trial-balance${qs({ period, currency })}`),
  budgetLines: (id: string) => apiFetch<Record<string, unknown>[]>(`/finance-depth/budgets/${id}/lines`),
  saveBudgetLines: (id: string, lines: Record<string, unknown>[]) =>
    apiFetch<Record<string, unknown>>(`/finance-depth/budgets/${id}/lines`, { method: 'PUT', body: JSON.stringify({ lines }) }),
  budgetAdjustments: (id: string) => apiFetch<Record<string, unknown>[]>(`/finance-depth/budgets/${id}/adjustments`),
  adjustBudget: (id: string, body: { changeAmount: string; reason: string; adjustmentDate: string }) =>
    apiFetch<Record<string, unknown>>(`/finance-depth/budgets/${id}/adjust`, { method: 'POST', body: JSON.stringify(body) }),
  budgetExecution: (year?: number) => apiFetch<{ fiscalYear: number; items: Record<string, unknown>[]; overBudgetCount: number }>(`/finance-depth/budgets/execution${qs({ year })}`),
  receivablesAging: (asOfDate?: string) => apiFetch<{ buckets: Record<string, unknown>[]; items: Record<string, unknown>[]; totalOutstanding: string }>(`/finance-depth/receivables/aging${qs({ asOfDate })}`),
  badDebtProvisions: () => apiFetch<Record<string, unknown>[] | { items: Record<string, unknown>[] }>('/finance-depth/bad-debt-provisions'),
  createBadDebtProvision: (body: { period: string; rates?: Record<string, string>; note?: string }) =>
    apiFetch<Record<string, unknown>>('/finance-depth/bad-debt-provisions', { method: 'POST', body: JSON.stringify(body) }),
  collectionTasks: (status?: string) => apiFetch<Record<string, unknown>[] | { items: Record<string, unknown>[] }>(`/finance-depth/collection-tasks${qs({ status })}`),
  createCollectionTask: (body: Record<string, unknown>) =>
    apiFetch<Record<string, unknown>>('/finance-depth/collection-tasks', { method: 'POST', body: JSON.stringify(body) }),
  addCollectionRecord: (id: string, body: Record<string, unknown>) =>
    apiFetch<Record<string, unknown>>(`/finance-depth/collection-tasks/${id}/records`, { method: 'POST', body: JSON.stringify(body) }),
  standardCosts: () => apiFetch<Record<string, unknown>[] | { items: Record<string, unknown>[] }>('/finance-depth/standard-costs'),
  upsertStandardCost: (body: Record<string, unknown>) =>
    apiFetch<Record<string, unknown>>('/finance-depth/standard-costs', { method: 'POST', body: JSON.stringify(body) }),
  costVariance: (period?: string) => apiFetch<{ period: string; items: Record<string, unknown>[]; totalVariance: string }>(`/finance-depth/cost-variance${qs({ period })}`),
  costCenters: () => apiFetch<Record<string, unknown>[] | { items: Record<string, unknown>[] }>('/finance-depth/cost-centers'),
  createCostCenter: (body: Record<string, unknown>) =>
    apiFetch<Record<string, unknown>>('/finance-depth/cost-centers', { method: 'POST', body: JSON.stringify(body) }),
  profitCenters: () => apiFetch<Record<string, unknown>[] | { items: Record<string, unknown>[] }>('/finance-depth/profit-centers'),
  createProfitCenter: (body: Record<string, unknown>) =>
    apiFetch<Record<string, unknown>>('/finance-depth/profit-centers', { method: 'POST', body: JSON.stringify(body) }),
  assignAccountCenters: (id: string, body: { costCenterId?: string | null; profitCenterId?: string | null }) =>
    apiFetch<Record<string, unknown>>(`/finance-depth/accounts/${id}/centers`, { method: 'POST', body: JSON.stringify(body) }),
  responsibilityReport: (period?: string) => apiFetch<{ period: string; costCenters: Record<string, unknown>[]; profitCenters: Record<string, unknown>[]; unassignedExpense: string }>(`/finance-depth/responsibility-report${qs({ period })}`),
  incomeTaxSuggestions: (fiscalYear: string) =>
    apiFetch<{ items: Record<string, unknown>[]; disclaimer: string }>(`/finance-depth/income-tax-suggestions${qs({ fiscalYear })}`),
  incomeTaxSettlements: () => apiFetch<Record<string, unknown>[] | { items: Record<string, unknown>[] }>('/finance-depth/income-tax-settlements'),
  createIncomeTaxSettlement: (body: Record<string, unknown>) =>
    apiFetch<Record<string, unknown>>('/finance-depth/income-tax-settlements', { method: 'POST', body: JSON.stringify(body) }),
  inputTaxTransfers: () => apiFetch<Record<string, unknown>[] | { items: Record<string, unknown>[] }>('/finance-depth/input-tax-transfers'),
  createInputTaxTransfer: (body: Record<string, unknown>) =>
    apiFetch<Record<string, unknown>>('/finance-depth/input-tax-transfers', { method: 'POST', body: JSON.stringify(body) }),
  taxSurcharges: () => apiFetch<Record<string, unknown>[] | { items: Record<string, unknown>[] }>('/finance-depth/tax-surcharges'),
  calculateTaxSurcharge: (body: Record<string, unknown>) =>
    apiFetch<Record<string, unknown>>('/finance-depth/tax-surcharges', { method: 'POST', body: JSON.stringify(body) }),
  equityChanges: (year?: string) => apiFetch<{ fiscalYear: string; items: Record<string, unknown>[]; currentYearProfit: string; totalClosingEquity: string }>(`/finance-depth/reports/equity-changes${qs({ year })}`),
  indirectCashFlow: (period?: string) => apiFetch<{ period: string; items: Record<string, unknown>[]; netOperatingCashFlow: string }>(`/finance-depth/reports/indirect-cash-flow${qs({ period })}`),
};

export function rowsOf(data: Record<string, unknown>[] | { items?: Record<string, unknown>[] } | null | undefined): Record<string, unknown>[] {
  if (Array.isArray(data)) return data;
  return Array.isArray(data?.items) ? data.items : [];
}

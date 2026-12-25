import type { OpenAPIObject } from '@nestjs/swagger';
import type { SchemaObject } from '@nestjs/swagger/dist/interfaces/open-api-spec.interface';
import { z } from 'zod';
import { zodToJsonSchema } from 'zod-to-json-schema';
import * as shared from '@nexus/shared';

const str = z.string();
const nullable = str.nullable();
const num = z.number().int();
const id = str.uuid();
const stamp = str.datetime();
const base = { id, createdAt: stamp };
const common = { ...base, updatedAt: stamp, status: str };
const ok = z.object({ ok: z.literal(true) });
const page = (item: z.ZodTypeAny) => z.object({ items: item.array(), page: num, size: num, total: num });
const api: Record<string, { input?: z.ZodTypeAny; output: z.ZodTypeAny; query?: string[] }> = {};
const list = ['page', 'size', 'keyword'];
const register = (route: string, output: z.ZodTypeAny, input?: z.ZodTypeAny, query?: string[]) => {
  api[route] = { input, output, query };
};
register('get health', z.object({ status: str, driver: str, time: stamp }));
register('get system/metrics', z.object({
  uptimeSeconds: num, startedAt: stamp, node: str,
  memory: z.object({ rss: num, heapUsed: num, heapTotal: num, external: num }),
  requests: z.object({
    total: num, errors: num,
    byRoute: z.array(z.object({
      method: str, route: str, statusClass: str, count: num, errorCount: num,
      totalDurationMs: z.number(), maxDurationMs: z.number(),
    })),
  }),
}));
register('post auth/login', ok, shared.loginSchema);
register('post auth/change-password', ok, shared.changePasswordSchema);
register('post auth/logout', ok);
register('get auth/me', z.object({ user: shared.sessionUserSchema }));
register('post auth/switch-legal-entity', z.object({ user: shared.sessionUserSchema }), shared.switchLegalEntitySchema);
const org = shared.orgUnitCreateSchema.extend({ ...common, tenantId: id, parentId: nullable, legalEntityId: nullable });
const legalEntityOut = z.object({ ...common, tenantId: id, entityCode: str, entityName: str, baseCurrency: str, countryCode: str });
register('get org/legal-entities', z.array(legalEntityOut));
register('post org/legal-entities', legalEntityOut, shared.legalEntityCreateSchema);
register('patch org/legal-entities/{id}', legalEntityOut, shared.legalEntityUpdateSchema);
register('get org/accessible-legal-entities', z.object({
  currentLegalEntityId: nullable,
  defaultLegalEntityId: nullable,
  items: z.array(z.object({ id: nullable, entityCode: str, entityName: str, baseCurrency: nullable, shared: z.boolean() })),
}));
register('get org/units', page(org), undefined, list);
register('post org/units', org, shared.orgUnitCreateSchema);
register('patch org/units/{id}', org, shared.orgUnitUpdateSchema);
register('get identity/users', page(z.object({ id, loginName: str, displayName: str, accountStatus: str, email: nullable, lastLoginAt: nullable, orgUnitId: nullable, orgUnitName: nullable, defaultLegalEntityId: nullable, defaultLegalEntityName: nullable, legalEntityIds: z.array(id), roles: z.array(z.object({ id, code: str, name: str })) })), undefined, list);
register('get identity/roles', z.array(z.object({ id, roleName: str, roleCode: str, scopeType: str, permissionCount: num, userCount: num, isSystem: z.boolean() })));
register('post identity/users', z.object({ id, loginName: str }), shared.userCreateSchema);
register('patch identity/users/{id}', ok, shared.userUpdateSchema);
register('post identity/users/{id}/reset-password', ok, shared.userResetPasswordSchema);
const contact = { contactName: nullable, contactPhone: nullable, email: nullable, address: nullable, taxNo: nullable };
for (const [kind, item, create, update] of [
  ['customers', z.object({ ...common, ...contact, tenantId: id, customerCode: str, customerName: str, customerType: str, creditLimit: str, currency: str, customValues: z.record(z.unknown()).optional() }), shared.customerCreateSchema, shared.customerUpdateSchema],
  ['suppliers', z.object({ ...common, ...contact, tenantId: id, supplierCode: str, supplierName: str, supplierType: str, riskLevel: str, bankName: nullable, bankAccount: nullable, customValues: z.record(z.unknown()).optional() }), shared.supplierCreateSchema, shared.supplierUpdateSchema],
  ['materials', z.object({ ...common, tenantId: id, materialCode: str, materialName: str, materialType: str, standardPrice: str, category: nullable, spec: nullable, uomCode: str, trackingType: str, shelfLifeDays: num.nullable(), taxRate: str, remark: nullable, customValues: z.record(z.unknown()).optional() }), shared.materialCreateSchema, shared.materialUpdateSchema],
] as const) {
  register(`get masterdata/${kind}`, page(item), undefined, list);
  register(`post masterdata/${kind}`, item, create);
  register(`patch masterdata/${kind}/{id}`, item, update);
}
register('post masterdata/import/{kind}', z.object({
  total: num, imported: num, failed: num, errors: z.array(z.object({ index: num, message: str })),
}), z.object({ items: z.array(z.record(z.string(), z.unknown())) }));
const line = z.object({ id, lineNo: num, materialId: id, materialCode: nullable, materialName: nullable, spec: nullable, uomCode: nullable, quantity: str, unitPrice: str, taxRate: str, amount: str, taxAmount: str, remark: nullable });
const orderBatchResult = z.object({
  total: num, succeeded: num, failed: num,
  items: z.array(z.object({ id, ok: z.boolean(), documentNo: str.optional(), status: str.optional(), message: str.optional() })),
});
for (const kind of ['sales', 'purchase']) {
  const sales = kind === 'sales';
  const header = z.object({ ...common, documentNo: str, businessDate: str, currency: str, totalAmount: str, taxAmount: str, workflowInstanceId: nullable,
    ...(sales ? { customerId: id, customerName: nullable } : { supplierId: id, supplierName: nullable }) });
  const detail = header.extend({ tenantId: id, legalEntityId: nullable, remark: nullable, createdBy: nullable, version: num, lines: z.array(line) });
  register(`get ${kind}/orders`, page(header), undefined, [...list,'status','sort','order']);
  register(`post ${kind}/orders`, detail, sales ? shared.salesOrderCreateSchema : shared.purchaseOrderCreateSchema);
  register(`patch ${kind}/orders/{id}`, detail, sales ? shared.salesOrderUpdateSchema : shared.purchaseOrderUpdateSchema);
  register(`get ${kind}/orders/{id}`, detail);
  register(`post ${kind}/orders/batch-action`, orderBatchResult, shared.orderBatchActionSchema);
  for (const action of ['submit','cancel', ...(sales ? ['complete'] : [])]) register(`post ${kind}/orders/{id}/${action}`, detail);
}
const quotationHeader = z.object({
  id, quotationNo: str, customerId: id, customerName: nullable, businessDate: str, validUntil: nullable,
  currency: str, status: str, totalAmount: str, taxAmount: str, convertedOrderId: nullable, version: num,
  createdAt: stamp, updatedAt: stamp,
});
const quotationLineOut = z.object({
  id, lineNo: num, materialId: id, materialCode: nullable, materialName: nullable, uomCode: nullable,
  quantity: str, unitPrice: str, taxRate: str, amount: str, taxAmount: str, remark: nullable,
});
const quotationDetail = quotationHeader.extend({
  tenantId: id, legalEntityId: nullable, remark: nullable, createdBy: nullable,
  convertedOrderNo: nullable, lines: z.array(quotationLineOut),
});
register('get sales/quotations', page(quotationHeader), undefined, [...list, 'status']);
register('post sales/quotations', quotationDetail, shared.quotationCreateSchema);
register('get sales/quotations/{id}', quotationDetail);
register('patch sales/quotations/{id}', quotationDetail, shared.quotationUpdateSchema);
for (const action of ['send', 'accept', 'cancel']) register(`post sales/quotations/{id}/${action}`, quotationDetail);
const requisitionHeader = z.object({
  id, requisitionNo: str, supplierId: id, supplierName: nullable, businessDate: str, currency: str, status: str,
  totalAmount: str, taxAmount: str, reviewedBy: nullable, reviewedAt: nullable, reviewNote: nullable,
  convertedOrderId: nullable, version: num, createdAt: stamp, updatedAt: stamp,
});
const requisitionDetail = requisitionHeader.extend({
  tenantId: id, legalEntityId: nullable, remark: nullable, createdBy: nullable,
  convertedOrderNo: nullable, lines: z.array(quotationLineOut),
});
register('get purchase/requisitions', page(requisitionHeader), undefined, [...list, 'status']);
register('post purchase/requisitions', requisitionDetail, shared.purchaseRequisitionCreateSchema);
register('get purchase/requisitions/{id}', requisitionDetail);
register('patch purchase/requisitions/{id}', requisitionDetail, shared.purchaseRequisitionUpdateSchema);
for (const action of ['submit', 'cancel', 'convert']) register(`post purchase/requisitions/{id}/${action}`, requisitionDetail);
for (const action of ['approve', 'reject']) register(`post purchase/requisitions/{id}/${action}`, requisitionDetail, shared.purchaseRequisitionReviewSchema);
const warehouse = z.object({ ...common, tenantId: id, warehouseCode: str, warehouseName: str, address: nullable, managerName: nullable });
const stock = { id, warehouseId: id, materialId: id };
const names = { warehouseName: nullable, materialCode: nullable, materialName: nullable };
const movement = { ...stock, createdAt: stamp, businessType: str, businessDate: str, direction: str, quantity: str, unitCost: nullable, batchNo: nullable.optional(), remark: nullable };
register('get inventory/summary', z.object({ warehouseCount: num, balanceCount: num, transactionCount: num, lowStockCount: num, quantityByUnit: z.array(z.object({ unit: str, quantity: str })) }));
register('get inventory/warehouses', page(warehouse), undefined, list);
register('post inventory/warehouses', warehouse, shared.warehouseCreateSchema);
register('get inventory/balances', page(z.object({ ...stock, ...names, warehouseCode: nullable, uomCode: nullable, qty: str, reservedQty: str, updatedAt: stamp })), undefined, [...list, 'warehouseId','materialId']);
register('get inventory/transactions', page(z.object({ ...movement, ...names })), undefined, ['page','size','warehouseId','materialId']);
register('post inventory/movements', z.object({ transaction: z.object({ ...movement, tenantId: id, operatorId: nullable, sourceId: nullable, sourceType: nullable }), balance: z.object({ id, qty: str }) }), shared.inventoryMovementSchema);
register('get inventory/batches', page(z.object({
  id, warehouseId: id, warehouseName: nullable, materialId: id, materialCode: nullable, materialName: nullable,
  uomCode: nullable, batchNo: str, expiryDate: nullable, quantity: str, updatedAt: stamp,
})), undefined, [...list, 'warehouseId', 'materialId']);
register('get inventory/valuation', z.object({
  items: z.array(z.object({
    id, warehouseId: id, warehouseName: nullable, materialId: id, materialCode: nullable, materialName: nullable,
    uomCode: nullable, qty: str, avgCost: str, value: str,
  })),
  totalValue: str,
}));
register('post inventory/opening', z.object({ count: num }), shared.openingStockCreateSchema);
const def = z.object({ ...common, tenantId: id, definitionCode: str, definitionName: str, businessType: str, description: nullable, createdBy: nullable });
const version = z.object({ ...base, definitionId: id, versionNo: num, status: str, nodes: shared.workflowNodesSchema, publishedAt: nullable });
const definition = def.extend({ versions: z.array(version) });
register('get workflow/definitions', page(def.extend({ latestVersionNo: num.nullable(), latestVersionStatus: nullable, publishedVersionNo: num.nullable() })), undefined, list);
register('get workflow/definitions/{id}', definition);
register('post workflow/definitions', definition, shared.workflowDefinitionCreateSchema);
register('patch workflow/definitions/{id}', definition, shared.workflowDefinitionUpdateSchema);
register('post workflow/definitions/{id}/publish', def.extend({ version }));
const instance = z.object({ ...common, definitionId: id, definitionVersionId: id, title: str, businessType: str, businessId: nullable, businessNo: nullable, initiatorId: id, initiatorName: nullable, startedAt: stamp, completedAt: nullable, currentNodeKey: nullable, currentNodeName: nullable, currentStepNo: num, variables: z.record(z.unknown()) });
const task = z.object({ ...base, instanceId: id, nodeKey: str, nodeName: str, stepNo: num, status: str });
const detail = z.object({ instance, nodes: shared.workflowNodesSchema, versionNo: num.nullable(),
  tasks: z.array(task.extend({ assigneeId: id, assigneeName: nullable, comment: nullable, actedAt: nullable })),
  actions: z.array(z.object({ ...base, taskId: nullable, actorId: id, actorName: nullable, action: str, comment: nullable })),
  ccRecords: z.array(z.object({ ...base, nodeKey: nullable, userId: id, userName: nullable })) });
register('get workflow/summary', z.object({ pendingTaskCount: num, delegatedTaskCount: num, myInstanceTotal: num, myInstanceRunning: num, myInstanceApproved: num, myInstanceRejected: num, myInstanceWithdrawn: num }));
register('get workflow/tasks/my', page(task.extend({ assigneeId: id, assigneeName: nullable, delegatedFrom: nullable, delegatedFromName: nullable, instance: instance.pick({ id:true,title:true,businessType:true,businessNo:true,status:true,initiatorId:true,initiatorName:true,createdAt:true }) })), undefined, [...list, 'status']);
for (const suffix of ['', '/my']) register(`get workflow/instances${suffix}`, page(instance), undefined, [...list,'status']);
register('get workflow/instances/{id}', detail);
register('post workflow/instances', detail, shared.workflowInstanceSubmitSchema);
register('post workflow/instances/{id}/withdraw', detail, shared.workflowInstanceWithdrawSchema);
for (const action of ['approve','reject']) register(`post workflow/tasks/{id}/${action}`, detail, shared.workflowTaskActionSchema);
register('post workflow/tasks/batch-approve', z.object({
  succeeded: num, failed: num, items: z.array(z.object({ taskId: id, ok: z.boolean(), businessNo: nullable, message: nullable })),
}), shared.workflowBatchActionSchema);

const searchHit = z.object({ kind: str, kindLabel: str, id, title: str, subtitle: str, link: str });
register('get search', z.object({ keyword: str, total: num, groups: z.array(z.object({ kind: str, kindLabel: str, items: searchHit.array() })) }), undefined, ['q']);
const briefingPoint = z.object({ severity: str, title: str, detail: str, link: str });
register('get briefing', z.object({
  generatedAt: stamp, period: str,
  metrics: z.array(z.object({ label: str, current: str, previous: nullable, changeRate: nullable, unit: str })),
  highlights: briefingPoint.array(), risks: briefingPoint.array(), todos: briefingPoint.array(), summary: str,
}));
const biTrend = z.array(z.object({ month: str, amount: str }));
const biStatus = z.array(z.object({ status: str, count: num }));
const biRank = z.array(z.object({ name: str, amount: str, orders: num }));
const biFinance = z.object({
  receivableTotal: str, receivedTotal: str, receivableOutstanding: str,
  payableTotal: str, paidTotal: str, payableOutstanding: str, collectionRate: str, mixedCurrency: z.boolean(),
  receivablesAging: z.array(z.object({ bucket: str, amount: str })),
  payablesAging: z.array(z.object({ bucket: str, amount: str })),
});
const biInventory = z.object({
  totalValue: str,
  warehouseValues: z.array(z.object({ warehouseName: str, value: str, qty: str })),
  lowStock: z.array(z.object({
    warehouseName: nullable, materialCode: nullable, materialName: nullable,
    qty: str, reservedQty: str, available: str,
  })),
  summary: z.object({
    warehouseCount: num, balanceCount: num, transactionCount: num, lowStockCount: num,
    quantityByUnit: z.array(z.object({ unit: str, quantity: str })),
  }),
});
register('get bi/overview', z.object({
  generatedAt: stamp,
  period: z.object({ from: str, to: str, months: z.array(str) }),
  sales: z.object({ trend: biTrend, statusCounts: biStatus, topCustomers: biRank }).nullable(),
  purchase: z.object({ trend: biTrend, statusCounts: biStatus, topSuppliers: biRank }).nullable(),
  finance: biFinance.nullable(),
  inventory: biInventory.nullable(),
}));
const tools = z.enum(shared.agentTools);
const metric = z.object({ tool: tools, label: str, source: str, href: str, note: str, rows: z.array(z.object({ label: str, value: str })) });
const draft = z.object({ type: z.enum(['sales','purchase']), partyId: id, partyCode: str, partyName: str, materialId: id, materialName: str, materialCode: str, unit: str, quantity: str, unitPrice: str, priceSource: z.enum(['manual','standard']), taxRate: str, amount: str, tax: str, currency: str, businessDate: str, legalEntityId: nullable });
const proposal = z.object({ id, draft, status: z.enum(['PENDING','EXPIRED','CANCELLED','CONFIRMED']), expiresAt: stamp, documentNo: nullable });
const agentTrace = z.object({
  tool: str, source: z.enum(['explicit','openapi']), args: z.record(str, z.unknown()).optional(),
  status: z.enum(['ok','denied','error','confirm_required']), durationMs: num,
  permissions: str.array().optional(), summary: str.optional(), confirmKey: str.optional(),
});
const agentUsage = z.object({ inputTokens: num, outputTokens: num });
const agentPending = z.object({ runId: id, tool: str, confirmKey: str, args: z.record(str, z.unknown()), description: str });
const turn = z.object({ ...base, conversationId: id, question: str, answer: str, mode: str,
  metrics: metric.array(), proposal: proposal.nullable(), trace: agentTrace.array(), usage: agentUsage });
register('get ai/capabilities', z.object({ modelAvailable: z.boolean(), canConfirm: z.boolean(), tools: tools.array() }));
register('get ai/conversations', page(z.object({ id, title: str, updatedAt: stamp })), undefined, ['page','size']);
register('get ai/conversations/{id}', page(turn), undefined, ['page','size']);
register('post ai/questions', turn, shared.agentQuestionSchema);
register('post ai/proposals/{id}/confirm', proposal);
register('post ai/proposals/{id}/cancel', proposal);
const aiConfigView = z.object({
  provider: z.object({
    baseUrl: str, model: str, temperature: str, maxTokens: num, enabled: z.boolean(),
    configuredSecrets: str.array(), hasSecrets: z.boolean(),
    lastTestAt: nullable, lastTestStatus: nullable, envFallback: z.boolean(),
  }),
  agent: z.object({ systemPrompt: nullable, maxSteps: num, dailyTokenLimit: num, autoApproveDanger: z.boolean() }),
  policies: z.array(z.object({ toolName: str, enabled: z.boolean(), requireConfirm: z.boolean() })),
  tenantWhitelisted: z.boolean(),
  modelReady: z.boolean(),
  blockers: str.array(),
});
register('get ai/config', aiConfigView);
register('patch ai/config/provider', z.object({ ok: z.boolean(), hasSecrets: z.boolean(), configuredSecrets: str.array() }), shared.aiProviderConfigSchema);
register('patch ai/config/agent', z.object({ ok: z.boolean() }), shared.aiAgentConfigSchema);
register('patch ai/config/policies', z.object({ ok: z.boolean() }), shared.aiToolPolicySchema);
register('post ai/config/test', z.object({ ok: z.boolean(), status: str }));
const aiPreference = z.object({ model: nullable, maxSteps: nullable, streaming: z.boolean() });
register('get ai/preferences', aiPreference);
register('patch ai/preferences', aiPreference, shared.aiUserPreferenceSchema);
register('get ai/tools', z.object({
  modelAvailable: z.boolean(), tenantWhitelisted: z.boolean(),
  tools: z.array(z.object({
    name: str, title: str, description: str, source: z.enum(['explicit','openapi']),
    risk: z.enum(['safe','write','danger']), tags: str.array(), requiredPermissions: str.array(),
    needsConfirm: z.boolean(), enabled: z.boolean(), requireConfirm: z.boolean(),
  })),
}));
register('post ai/stream', z.object({
  event: str, data: z.record(str, z.unknown()),
}), shared.agentQuestionSchema);
register('patch ai/conversations/{id}', z.object({ id, title: str, updatedAt: stamp }), z.object({ title: str.min(1).max(100) }));
register('post ai/conversations/{id}/delete', z.object({ ok: z.boolean() }));
register('get ai/runs/{runId}/events', z.object({
  runId: id, items: z.array(z.object({ seq: num, event: str, data: z.record(str, z.unknown()) })),
}), undefined, ['afterSeq']);
register('post ai/runs/{runId}/resume', z.object({
  status: z.enum(['COMPLETED','SUSPENDED']), runId: id, turn: turn.optional(),
  pendingConfirm: agentPending.nullable().optional(),
}), shared.aiRunResumeSchema);
const knowledgeDoc = z.object({
  id: id, title: str, category: str, enabled: z.boolean(), updatedAt: stamp,
  chunks: num.optional(),
});
const knowledgeHit = z.object({ docId: id, title: str, category: str, chunkIndex: num, content: str, score: num });
register('get ai/knowledge', page(knowledgeDoc), undefined, ['page','size']);
register('post ai/knowledge', z.object({ id: id, chunks: num }), z.object({ title: str.min(1).max(200), category: str.min(1).max(60).default('general'), content: str.min(10).max(20000), enabled: z.boolean().default(true) }));
register('patch ai/knowledge/{id}', z.object({ id: id, chunks: num.nullable() }), z.object({ title: str.min(1).max(200).optional(), category: str.min(1).max(60).optional(), content: str.min(10).max(20000).optional(), enabled: z.boolean().optional() }));
register('delete ai/knowledge/{id}', z.object({ ok: z.boolean() }));
register('get ai/knowledge/search', z.array(knowledgeHit), undefined, ['q','limit']);
const orderMetric = z.object({ count: num, drafts: num, pending: num, approved: num, month: str, amounts: z.array(z.object({ month: str, currency: str, total: str })) });
register('get reports/orders', z.object({ sales: orderMetric.nullable(), purchase: orderMetric.nullable() }));
register('get reports/tax', z.object({
  outputVat: str, inputVat: str, payable: str, credit: str,
  monthly: z.array(z.object({ month: str, outputVat: str, inputVat: str, payable: str })),
}));
register('get reports/three-way-match', z.object({
  generatedAt: stamp, total: num, matched: num, exceptionCount: num, tolerance: str,
  items: z.array(z.object({
    id, documentNo: str, supplierName: nullable, businessDate: str, currency: str, orderStatus: str,
    orderAmount: str, receivedAmount: str, invoicedAmount: str, invoiceCount: num,
    receiptVariance: str, invoiceVariance: str, status: str,
  })),
}));
register('get manufacturing/mrp', z.object({
  items: z.array(z.object({
    materialId: id, materialCode: nullable, materialName: nullable, uomCode: nullable, standardPrice: str,
    demand: str, available: str, inTransit: str, shortage: str, suggestedPurchase: str,
  })),
  shortageItems: num,
}));

const financeSummary = z.object({
  receivableTotal: str, receivedTotal: str, receivableOutstanding: str,
  payableTotal: str, paidTotal: str, payableOutstanding: str, collectionRate: str, mixedCurrency: z.boolean(),
});
const financeLedger = z.object({
  id, documentNo: str, partyName: nullable, businessDate: str, currency: str, status: str,
  totalAmount: str, paidAmount: str, outstandingAmount: str, paymentStatus: z.enum(['UNPAID', 'PARTIAL', 'PAID']),
});
const financePaymentRow = z.object({
  id, tenantId: id, legalEntityId: nullable, paymentNo: str,
  direction: z.enum(['RECEIPT', 'PAYMENT']), sourceType: z.enum(['SALES_ORDER', 'PURCHASE_ORDER']),
  sourceId: id, sourceNo: str, counterpartyName: nullable, amount: str, paymentDate: str,
  method: str, remark: nullable, status: str, reviewedBy: nullable, reviewedAt: nullable, reviewNote: nullable,
  version: num, createdBy: nullable, createdAt: stamp,
});
register('get finance/summary', financeSummary);
register('get finance/receivables', page(financeLedger), undefined, [...list]);
register('get finance/payables', page(financeLedger), undefined, [...list]);
register('get finance/payments', page(financePaymentRow), undefined, ['page', 'size', 'direction']);
register('post finance/payments', financePaymentRow.extend({ outstandingAfter: str }), shared.financePaymentCreateSchema);
register('post finance/payments/{id}/approve', financePaymentRow.extend({ outstandingAfter: str }), shared.financePaymentReviewSchema);
register('post finance/payments/{id}/reject', financePaymentRow, shared.financePaymentReviewSchema);

const fulfillmentRecord = z.object({
  id, documentNo: str, warehouseId: id, remark: nullable, createdAt: stamp,
  deliveryDate: str.optional(), receiptDate: str.optional(),
  lines: z.array(z.object({ id, lineNo: num, quantity: str, materialId: id, materialCode: nullable.optional(), materialName: nullable.optional() })),
});
register('get purchase/orders/{id}/receipts', z.array(fulfillmentRecord));
register('post purchase/orders/{id}/receipts', z.object({ receipt: fulfillmentRecord, orderStatus: str }), shared.goodsReceiptCreateSchema);
register('get sales/orders/{id}/deliveries', z.array(fulfillmentRecord));
register('post sales/orders/{id}/deliveries', z.object({ delivery: fulfillmentRecord, orderStatus: str }), shared.deliveryCreateSchema);

const returnRecord = z.object({
  id, documentNo: str, warehouseId: id, salesOrderId: id.optional(), purchaseOrderId: id.optional(),
  returnDate: str, reason: nullable, totalAmount: str, taxAmount: str, remark: nullable, createdAt: stamp,
  lines: z.array(z.object({
    id, lineNo: num, quantity: str, unitPrice: str, amount: str, taxAmount: str, materialId: id,
    materialCode: nullable.optional(), materialName: nullable.optional(),
  })),
});
register('get purchase/orders/{id}/returns', z.array(returnRecord));
register('post purchase/orders/{id}/returns', returnRecord, shared.purchaseReturnCreateSchema);
register('get sales/orders/{id}/returns', z.array(returnRecord));
register('post sales/orders/{id}/returns', returnRecord, shared.salesReturnCreateSchema);

const expenseLineOut = z.object({ id, lineNo: num, expenseType: str, description: str, amount: str, occurredDate: str, remark: nullable });
const expenseClaimOut = z.object({
  id, documentNo: str, applicantId: id, applicantName: nullable, businessDate: str, status: str, totalAmount: str,
  remark: nullable, workflowInstanceId: nullable, createdAt: stamp, updatedAt: stamp,
  legalEntityId: nullable.optional(), lines: expenseLineOut.array().optional(),
});
register('get expense/claims', page(expenseClaimOut), undefined, [...list, 'status']);
register('get expense/claims/{id}', expenseClaimOut);
register('post expense/claims', expenseClaimOut, shared.expenseClaimCreateSchema);
register('post expense/claims/{id}/submit', expenseClaimOut);
register('post expense/claims/{id}/cancel', expenseClaimOut);

register('get identity/permissions', z.array(z.object({ id, permissionCode: str, permissionName: str, moduleCode: str })));
register('get identity/roles/{id}/permissions', z.object({ role: z.object({ id, roleCode: str, roleName: str, isSystem: z.boolean() }), permissionIds: z.array(id) }));
register('patch identity/roles/{id}/permissions', z.object({ ok: z.literal(true), permissionCount: num }), shared.rolePermissionsUpdateSchema);
register('post identity/roles', z.object({ id, roleCode: str, roleName: str, scopeType: str, isSystem: z.boolean() }), shared.roleCreateSchema);
register('patch identity/roles/{id}', z.object({ id, roleCode: str, roleName: str, scopeType: str, isSystem: z.boolean() }), shared.roleUpdateSchema);
register('delete identity/roles/{id}', ok);
register('get audit/events', page(z.object({ id, userId: nullable, userName: nullable, action: str, resourceType: str, resourceId: nullable, payload: z.record(z.unknown()).nullable(), requestId: nullable, occurredAt: stamp })), undefined, list);

const ledgerAccountOut = z.object({ id, tenantId: id, legalEntityId: nullable, accountCode: str, accountName: str, accountType: str, status: str, createdAt: stamp, updatedAt: stamp });
const journalEntryOut = z.object({ id, tenantId: id, legalEntityId: nullable, voucherNo: str, voucherDate: str, description: str, sourceType: nullable, sourceId: nullable, sourceNo: nullable, status: str, totalDebit: str, totalCredit: str, createdBy: nullable, createdAt: stamp,
  reversalOfId: nullable, reversalReason: nullable, reversedAt: stamp.nullable(), reversedBy: nullable,
  reviewedAt: stamp.nullable(), reviewedBy: nullable, counterpartyLegalEntityId: nullable,
});
const journalReference = z.object({ id, voucherNo: str }).nullable();
const journalDetailOut = journalEntryOut.extend({ original: journalReference, reversal: journalReference,
  counterparty: z.object({ id, entityCode: str, entityName: str }).nullable(),
  lines: z.array(z.object({ id, lineNo: num, accountId: id, accountCode: nullable, accountName: nullable, summary: nullable, debit: str, credit: str })),
});
const periodOut = z.object({ period: str, status: str, reason: nullable, closedAt: stamp.nullable(), closedBy: nullable, reopenedAt: stamp.nullable(), reopenedBy: nullable });
const carryForwardOut = z.object({ period: str, entryId: id, voucherNo: str, totalRevenue: str, totalExpense: str, netProfit: str });
register('get finance/periods', z.object({ year: num, legalEntityId: nullable, items: periodOut.extend({ entryCount: num, totalDebit: str, totalCredit: str, carriedForward: z.boolean(), closingEntryId: nullable, netProfit: nullable }).array() }), undefined, ['year']);
register('post finance/periods/{period}/close', periodOut, shared.accountingPeriodActionSchema);
register('post finance/periods/{period}/reopen', periodOut, shared.accountingPeriodActionSchema);
register('post finance/periods/{period}/carry-forward', carryForwardOut);
register('post finance/periods/{period}/carry-forward/reverse', z.object({ period: str, reversalId: id, voucherNo: str }), shared.accountingPeriodActionSchema);
register('get finance/years/{year}', z.object({ year: str, closed: z.boolean(), entryId: nullable, netProfit: nullable }));
register('post finance/years/{year}/close', z.object({ year: str, entryId: id, voucherNo: str, netProfit: str }));
register('post finance/years/{year}/close/reverse', z.object({ year: str, reversalId: id, voucherNo: str }), shared.accountingPeriodActionSchema);
register('get finance/accounts', z.array(ledgerAccountOut));
register('post finance/accounts', ledgerAccountOut, shared.ledgerAccountCreateSchema);
register('get finance/journal-entries', page(journalEntryOut), undefined, [...list, 'sourceType', 'status']);
register('get finance/journal-entries/{id}', journalDetailOut);
register('post finance/journal-entries', journalDetailOut, shared.journalEntryCreateSchema);
register('post finance/journal-entries/{id}/reverse', journalDetailOut, shared.journalReverseSchema);
register('post finance/journal-entries/{id}/post', journalDetailOut);
register('delete finance/journal-entries/{id}', ok);
register('get finance/trial-balance', z.object({ items: z.array(z.object({ accountId: id, accountCode: str, accountName: str, accountType: str, debit: str, credit: str, openingBalance: str, balance: str })), totalDebit: str, totalCredit: str }), undefined, ['period']);
const statementLine = z.object({ accountId: id, accountCode: str, accountName: str, amount: str });
register('get finance/reports/balance-sheet', z.object({
  period: nullable, asOfDate: nullable,
  assets: z.array(statementLine), totalAssets: str,
  liabilities: z.array(statementLine), totalLiabilities: str,
  equity: z.array(statementLine), unclosedProfit: str, totalEquity: str,
  totalLiabilitiesAndEquity: str, balanced: z.boolean(),
}), undefined, ['period']);
register('get finance/reports/income-statement', z.object({
  period: nullable, revenue: z.array(statementLine), totalRevenue: str,
  expense: z.array(statementLine), totalExpense: str, netProfit: str,
}), undefined, ['period']);
register('get finance/reports/cash-flow', z.object({
  period: nullable, asOfDate: nullable,
  operating: z.array(statementLine), totalOperating: str,
  investing: z.array(statementLine), totalInvesting: str,
  financing: z.array(statementLine), totalFinancing: str,
  netCashFlow: str, openingCash: str, endingCash: str, reconciled: z.boolean(),
}), undefined, ['period']);
const consolidationLine = z.object({ accountCode: str, accountName: str, amount: str });
const consolidationEliminationOut = z.object({
  id, tenantId: id, period: str, description: str, debitAccountCode: str, creditAccountCode: str,
  amount: str, createdBy: nullable, createdAt: stamp, debitAccountName: nullable, creditAccountName: nullable,
});
const consolidationSummary = z.object({
  totalAssets: str, totalLiabilities: str, totalEquity: str, totalRevenue: str, totalExpense: str,
  netProfit: str, balanced: z.boolean(),
});
register('get finance/consolidation/report', z.object({
  period: str, asOfDate: str,
  entities: z.array(z.object({
    legalEntityId: id, entityCode: str, entityName: str, baseCurrency: str,
    totalAssets: str, totalLiabilities: str, totalEquity: str, totalRevenue: str, totalExpense: str,
    netProfit: str, balanced: z.boolean(),
  })),
  preElimination: consolidationSummary,
  eliminations: z.array(consolidationEliminationOut),
  eliminationCount: num,
  consolidated: z.object({
    assets: z.array(consolidationLine), totalAssets: str,
    liabilities: z.array(consolidationLine), totalLiabilities: str,
    equity: z.array(consolidationLine), unclosedProfit: str, totalEquity: str,
    totalLiabilitiesAndEquity: str, balanced: z.boolean(),
    revenue: z.array(consolidationLine), totalRevenue: str,
    expense: z.array(consolidationLine), totalExpense: str, netProfit: str,
  }),
}), undefined, ['period']);
register('get finance/consolidation/intercompany', z.object({
  period: str,
  pairs: z.array(z.object({
    entityA: z.object({ id, entityCode: str, entityName: str }),
    entityB: z.object({ id, entityCode: str, entityName: str }),
    aBalance: str, bBalance: str, difference: str, reconciled: z.boolean(),
    aLines: z.array(consolidationLine), bLines: z.array(consolidationLine),
  })),
  summary: z.object({ pairCount: num, reconciledCount: num, unreconciledCount: num, differenceTotal: str }),
}), undefined, ['period']);
register('get finance/consolidation/eliminations', z.array(consolidationEliminationOut), undefined, ['period']);
register('get finance/consolidation/cash-flow', z.object({
  period: str, asOfDate: str,
  entities: z.array(z.object({ legalEntityId: id, entityCode: str, entityName: str, netCashFlow: str })),
  operating: z.array(consolidationLine), totalOperating: str,
  investing: z.array(consolidationLine), totalInvesting: str,
  financing: z.array(consolidationLine), totalFinancing: str,
  netCashFlow: str, openingCash: str, endingCash: str, reconciled: z.boolean(),
}), undefined, ['period']);
register('post finance/consolidation/eliminations', consolidationEliminationOut, shared.consolidationEliminationCreateSchema);
register('delete finance/consolidation/eliminations/{id}', ok);
const invoiceOut = z.object({ id, tenantId: id, legalEntityId: nullable, invoiceNo: str, invoiceType: z.enum(['SALES', 'PURCHASE']), sourceOrderId: id, sourceOrderNo: str, partyName: nullable, amount: str, taxAmount: str, totalAmount: str, invoiceDate: str, status: str, remark: nullable, createdBy: nullable, createdAt: stamp, updatedAt: stamp });
register('get finance/invoices', page(invoiceOut), undefined, [...list, 'invoiceType']);
register('post finance/invoices', invoiceOut, shared.invoiceCreateSchema);
register('post finance/invoices/{id}/void', invoiceOut);
register('post inventory/transfers', z.object({ id, documentNo: str }), shared.stockTransferCreateSchema);
const stockCountLineOut = z.object({
  id, lineNo: num, materialId: id, materialCode: nullable, materialName: nullable, uomCode: nullable,
  systemQty: str, countedQty: str, diffQty: str,
});
const stockCountOut = z.object({
  id, documentNo: str, warehouseId: id, warehouseName: nullable, countDate: str, remark: nullable, status: str,
  createdBy: nullable, reviewedBy: nullable, reviewedAt: nullable, reviewNote: nullable, version: num,
  createdAt: stamp, lineCount: num, lines: z.array(stockCountLineOut).optional(),
});
register('get inventory/counts', page(stockCountOut), undefined, [...list, 'status', 'warehouseId']);
register('get inventory/counts/{id}', stockCountOut);
register('post inventory/counts', stockCountOut, shared.stockCountCreateSchema);
register('post inventory/counts/{id}/approve', stockCountOut, shared.stockCountReviewSchema);
register('post inventory/counts/{id}/reject', stockCountOut, shared.stockCountReviewSchema);
const notificationOut = z.object({ id, tenantId: id, userId: id, type: str, title: str, content: nullable, link: nullable, readAt: nullable, createdAt: stamp });
register('get notifications', page(notificationOut), undefined, ['page', 'size']);
register('get notifications/unread-count', z.object({ count: num }));
register('post notifications/read-all', z.object({ ok: z.literal(true) }));
register('post notifications/{id}/read', z.object({ ok: z.literal(true) }));
const channelOut = z.object({
  id, tenantId: id, channelType: str, webhookUrl: str, enabled: z.boolean(), hasSecret: z.boolean(),
  createdAt: stamp, updatedAt: stamp,
});
register('get notifications/channel', channelOut.nullable());
register('put notifications/channel', channelOut, shared.notificationChannelUpsertSchema);
register('post notifications/channel/test', z.object({ ok: z.boolean(), error: str.optional() }));
const depreciationItem = z.object({
  id, assetCode: str, assetName: str, category: nullable, status: str, originalValue: str, purchaseDate: nullable,
  usefulLifeMonths: num, monthsUsed: num, department: nullable, residualValue: str, depreciationMethod: str,
  depreciableBase: str, monthlyDepreciation: str, accumulatedDepreciation: str, netValue: str,
  disposalDate: nullable, disposalAmount: str,
});
register('get extended/assets/depreciation', z.object({
  asOf: str, items: z.array(depreciationItem),
  totalOriginalValue: str, totalAccumulatedDepreciation: str, totalNetValue: str,
  posted: z.boolean(),
}), undefined, ['asOf']);
register('post extended/assets/depreciation/post', z.object({
  period: str, entryId: id, voucherNo: str, totalAmount: str, assetCount: num,
  departments: z.array(z.object({ department: str, assetCount: num, amount: str })),
}), z.object({ period: shared.accountingPeriodSchema }).strict());
register('post extended/assets/{id}/dispose', z.object({
  asset: z.record(z.string(), z.unknown()),
  entryId: id, voucherNo: str,
  originalValue: str, accumulatedDepreciation: str, netBookValue: str, disposalAmount: str, gainOrLoss: str,
}), shared.assetDisposalSchema);
const bomLineOut = z.object({
  id, bomId: id, lineNo: num, materialId: id, quantity: str, remark: nullable,
  materialCode: str, materialName: str, spec: nullable, uomCode: str, trackingType: str,
});
const bomLinesOut = z.object({
  bom: z.object({ id, bomCode: str, productName: str, version: str, status: str }),
  items: z.array(bomLineOut),
});
register('get extended/boms/{id}/lines', bomLinesOut);
register('put extended/boms/{id}/lines', bomLinesOut, shared.bomLinesReplaceSchema);
register('get extended/production-orders/{id}/issue-preview', z.object({
  order: z.object({
    id, productionNo: str, productName: str, bomCode: nullable, quantity: str,
    issuedQty: str, remainingQty: str, status: str,
  }),
  bom: z.object({ id, bomCode: str, productName: str, status: str }),
  warehouseId: nullable, warehouseName: nullable,
  lines: z.array(z.object({
    lineId: id, lineNo: num, materialId: id, unitQuantity: str, requiredQty: str, remark: nullable,
    materialCode: nullable, materialName: nullable, uomCode: nullable, trackingType: nullable, materialStatus: nullable,
    batches: z.array(z.object({ batchNo: str, quantity: str, expiryDate: nullable })),
  })),
}));
register('post extended/production-orders/{id}/issue', z.object({
  order: z.record(z.string(), z.unknown()), issuedLineCount: num, issueQuantity: str,
  materialCost: str, totalMaterialCost: str,
}), shared.productionOrderIssueSchema);
register('post extended/production-orders/{id}/complete', z.object({
  order: z.record(z.string(), z.unknown()), completedCost: str, unitCost: str,
  cumulativeQty: str, cumulativeCost: str, closed: z.boolean(),
}), shared.productionOrderCompleteSchema);
register('post extended/production-orders/{id}/cost', z.object({
  order: z.record(z.string(), z.unknown()), entryId: id, voucherNo: str,
  laborCost: str, overheadCost: str,
}), shared.productionOrderCostSchema);
register('post extended/inspections/{id}/dispose', z.object({
  inspection: z.record(z.string(), z.unknown()),
  qualifiedQty: str, rejectedQty: str, stockInQty: str, unitCost: str, inventoryAmount: str,
  transactionId: nullable, entryId: nullable, voucherNo: str,
}), shared.inspectionDispositionSchema);
register('post extended/assets/{id}/impair', z.object({
  asset: z.record(z.string(), z.unknown()), entryId: id, voucherNo: str,
  impairmentAmount: str, netBookValue: str,
}), shared.assetImpairmentSchema);
register('get extended/production-orders/{id}/outputs', z.object({ items: z.array(z.record(z.string(), z.unknown())) }));
register('put extended/production-orders/{id}/outputs', z.object({
  productionOrderId: id, outputs: z.array(z.record(z.string(), z.unknown())),
}), shared.productionOutputsSchema);
register('post extended/production-orders/{id}/rework', z.object({
  rework: z.record(z.string(), z.unknown()), entryId: nullable, voucherNo: str,
  reworkCost: str, order: z.record(z.string(), z.unknown()),
}), shared.productionReworkSchema);
register('get extended/production-orders/{id}/variance', z.object({
  productionNo: str, status: str, plannedQuantity: str, completedQty: str,
  standardMaterialCost: str, actualMaterialCost: str, materialVariance: str,
  laborCost: str, overheadCost: str, reworkCost: str, totalActualCost: str,
  completedCost: str, unitCost: str, unfavorable: z.boolean(),
}));
register('get extended/manufacturing-overheads', z.object({ items: z.array(z.record(z.string(), z.unknown())) }), undefined, ['period']);
register('post extended/manufacturing-overheads', z.object({
  overhead: z.record(z.string(), z.unknown()), entryId: id, voucherNo: str,
}), shared.manufacturingOverheadCreateSchema);
register('post extended/manufacturing-overheads/{id}/allocate', z.object({
  overhead: z.record(z.string(), z.unknown()), entryId: id, voucherNo: str, allocatedAmount: str,
}), shared.manufacturingOverheadAllocateSchema);
register('get extended/contracts/{id}/changes', z.object({ items: z.array(z.record(z.string(), z.unknown())) }));
register('post extended/contracts/{id}/changes', z.object({
  change: z.record(z.string(), z.unknown()), contract: z.record(z.string(), z.unknown()),
}), shared.contractChangeCreateSchema);
register('get extended/budgets/{id}/occupations', z.object({ items: z.array(z.record(z.string(), z.unknown())) }));
register('post extended/budgets/{id}/occupy', z.object({
  occupation: z.record(z.string(), z.unknown()), budget: z.record(z.string(), z.unknown()),
}), shared.budgetOccupationCreateSchema);
register('post extended/budgets/occupations/{id}/release', z.object({
  occupation: z.record(z.string(), z.unknown()), budget: z.record(z.string(), z.unknown()),
}));
register('get extended/projects/{id}/settlement', z.object({
  project: z.object({ id, projectCode: str, projectName: str, status: str, budgetAmount: str }),
  totalCost: str, remaining: str, overBudget: z.boolean(),
  categories: z.array(z.object({ category: str, amount: str })),
  taskCount: num, completedTaskCount: num,
}));
register('get extended/{entity}', page(z.record(z.string(), z.unknown())), undefined, [...list, 'status']);
register('post extended/{entity}', z.record(z.string(), z.unknown()), z.record(z.string(), z.unknown()));
register('patch extended/{entity}/{id}', z.record(z.string(), z.unknown()), z.record(z.string(), z.unknown()));

register('post crm/leads/{id}/convert', z.object({ customerId: id, customerCode: str, customerName: str }));

const alertOut = z.object({
  id: str, type: z.enum(['LOW_STOCK', 'BATCH_EXPIRING', 'CONTRACT_EXPIRING', 'BUDGET_OVERUSED', 'APPROVAL_OVERDUE', 'RECEIVABLE_OVERDUE', 'SUPPLIER_RISK']),
  typeLabel: str, severity: z.enum(['CRITICAL', 'WARNING', 'INFO']), title: str, detail: str, link: str, occurredAt: nullable,
});
register('get alerts', z.object({
  generatedAt: stamp, total: num,
  counts: z.object({ critical: num, warning: num, info: num }),
  items: alertOut.array(),
}));

const delegationOut = z.object({
  id, tenantId: id, delegatorId: id, delegatorName: nullable, delegateId: id, delegateName: nullable,
  startAt: stamp, endAt: stamp, status: str, effective: z.boolean(), createdAt: stamp,
});
register('get workflow/delegations', z.object({ items: delegationOut.array() }));
register('post workflow/delegations', delegationOut, shared.workflowDelegationCreateSchema);
register('post workflow/delegations/{id}/revoke', delegationOut);
register('post workflow/escalations/run', z.object({ escalated: num, reminded: num, skipped: num }), shared.workflowEscalationSchema);

const bankAccountOut = z.object({
  id, tenantId: id, legalEntityId: nullable, accountCode: str, accountName: str, accountType: str,
  bankName: nullable, accountNo: nullable, currency: str, openingBalance: str, status: str, remark: nullable,
  createdAt: stamp, updatedAt: stamp, balance: str,
});
register('get funds/accounts', z.object({ items: bankAccountOut.array() }));
register('post funds/accounts', bankAccountOut, shared.bankAccountCreateSchema);
register('patch funds/accounts/{id}', bankAccountOut, shared.bankAccountUpdateSchema);
const fundTransferOut = z.object({
  id, tenantId: id, legalEntityId: nullable, transferNo: str, fromAccountId: id, toAccountId: id,
  fromAccountName: nullable, toAccountName: nullable, amount: str, transferDate: str, remark: nullable,
  createdBy: nullable, createdAt: stamp, updatedAt: stamp,
});
register('get funds/transfers', z.object({ items: fundTransferOut.array() }));
register('post funds/transfers', fundTransferOut, shared.fundTransferCreateSchema);
const statementOut = z.object({
  id, tenantId: id, accountId: id, accountName: nullable, lineNo: num, transactionDate: str, direction: str,
  amount: str, counterpartyName: nullable, summary: nullable, bankRef: nullable, status: str,
  matchedPaymentId: nullable, createdAt: stamp,
});
register('get funds/statement', page(statementOut), undefined, ['page', 'size', 'accountId', 'status']);
register('post funds/statement/import', z.object({ imported: num, matched: num, unmatched: num, skipped: num }), shared.bankStatementImportSchema);
register('post funds/statement/{id}/match', statementOut, z.object({ paymentId: id }));
register('get funds/summary', z.object({
  accountCount: num, accountTotal: str, totalInflow: str, totalOutflow: str,
  expectedInflow: str, expectedOutflow: str, projectedBalance: str,
  monthly: z.array(z.object({ month: str, inflow: str, outflow: str, net: str })),
}));
const exchangeRateOut = z.object({
  id, tenantId: id, legalEntityId: nullable, currency: str, rate: str, effectiveDate: str, remark: nullable,
  createdAt: stamp, updatedAt: stamp,
});
register('get funds/exchange-rates', z.object({ items: exchangeRateOut.array() }));
register('post funds/exchange-rates', exchangeRateOut, shared.exchangeRateCreateSchema);

const portalTokenOut = z.object({
  id, tenantId: id, partyType: str, partyId: id, partyName: nullable, token: str, status: str,
  expiresAt: nullable, remark: nullable, createdAt: stamp, updatedAt: stamp,
});
register('get portal/tokens', z.object({ items: portalTokenOut.array() }));
register('post portal/tokens', portalTokenOut, shared.portalTokenCreateSchema);
register('post portal/tokens/{id}/revoke', portalTokenOut);
const portalRecordOut = z.object({
  id, tenantId: id, partyType: str, partyId: id, action: str, orderType: nullable, orderId: nullable,
  orderNo: nullable, remark: nullable, createdAt: stamp,
});
register('get portal/{token}', z.object({
  partyType: str, partyName: str,
  orders: z.array(z.object({ id, documentNo: str, businessDate: str, status: str, totalAmount: str, currency: str, confirmed: z.boolean() })),
  records: z.array(portalRecordOut),
}));
register('post portal/{token}/purchase-orders/{orderId}/confirm', portalRecordOut.extend({ alreadyConfirmed: z.boolean() }), shared.portalRemarkSchema);
register('post portal/{token}/statement/confirm', portalRecordOut, shared.portalRemarkSchema);
register('post portal/{token}/feedback', portalRecordOut, shared.portalFeedbackSchema);

const dataOverview = z.object({ customers: num, suppliers: num, materials: num, salesOrders: num, purchaseOrders: num, inventoryBalances: num, journalEntries: num });
register('get data/overview', dataOverview);
register('get data/export/{entity}', z.string(), undefined, ['keyword', 'status']);
const dataSourceOut = z.object({
  id, tenantId: id, code: str, name: str, sourceType: str, url: str, authType: str, targetKind: str,
  enabled: z.boolean(), hasToken: z.boolean(), remark: nullable, createdAt: stamp, updatedAt: stamp,
});
register('get data/sources', z.object({ items: dataSourceOut.array() }));
register('post data/sources', dataSourceOut, shared.dataSourceCreateSchema);
register('patch data/sources/{id}', dataSourceOut, shared.dataSourceUpdateSchema);
register('post data/sources/{id}/test', z.object({ ok: z.boolean(), count: num.optional(), sample: z.array(z.unknown()).optional(), error: str.optional() }));
const dataSourceRunOut = z.object({ id, tenantId: id, dataSourceId: id, status: str, fetched: num, imported: num, failed: num, message: nullable, createdAt: stamp });
const importResultOut = z.object({ total: num, imported: num, failed: num, errors: z.array(z.object({ index: num, message: str })) });
register('post data/sources/{id}/sync', z.object({ run: dataSourceRunOut, result: importResultOut.nullable() }));
register('get data/sources/{id}/runs', z.object({ items: dataSourceRunOut.array() }));

const changeLogOut = z.object({
  id, entityType: str, entityId: id, entityNo: nullable, field: str, fieldLabel: nullable,
  oldValue: nullable, newValue: nullable, changedBy: nullable, changedByName: nullable, changedAt: stamp,
});
register('get audit/changes', page(changeLogOut), undefined, ['entityType', 'entityId', 'page', 'size']);

const printTemplateOut = z.object({
  id: id.nullable(), entityType: str, name: str, isSystem: z.boolean(), config: z.record(z.unknown()),
  createdAt: stamp.nullable(), updatedAt: stamp.nullable(),
});
const printTemplateRow = z.object({
  id, tenantId: id, entityType: str, name: str, config: z.record(z.unknown()), createdBy: nullable,
  createdAt: stamp, updatedAt: stamp,
});
register('get print/templates', z.object({ items: printTemplateOut.array() }), undefined, ['entityType']);
register('post print/templates', printTemplateRow, shared.printTemplateCreateSchema);
register('patch print/templates/{id}', printTemplateRow, shared.printTemplateUpdateSchema);
register('get print/render/{entity}/{id}', z.object({
  entityType: str, entityId: id, entityNo: str,
  data: z.record(z.string()), lines: z.array(z.record(z.string())),
}));
register('post print/records', z.object({
  id, tenantId: id, templateId: nullable, templateName: nullable, entityType: str, entityId: id,
  entityNo: nullable, printedBy: nullable, printedAt: stamp,
}), shared.printRecordCreateSchema);

const attachmentOut = z.object({
  id, entityType: str, entityId: id, fileName: str, mimeType: str, size: num,
  uploadedBy: nullable, uploadedByName: nullable.optional(), createdAt: stamp,
});
register('get attachments', z.object({ items: attachmentOut.array() }), undefined, ['entityType', 'entityId']);
register('post attachments', attachmentOut.omit({ uploadedByName: true }), shared.attachmentCreateSchema);
register('get attachments/{id}/download', z.string());

const jobOut = z.object({
  id, jobCode: str, jobName: str, description: nullable, intervalSeconds: num, enabled: z.boolean(),
  lastRunAt: stamp.nullable(), lastStatus: nullable, createdAt: stamp, updatedAt: stamp,
});
const jobRunOut = z.object({
  id, jobCode: str, triggerType: str, status: str, startedAt: stamp, finishedAt: stamp.nullable(),
  durationMs: num.nullable(), message: nullable, triggeredBy: nullable, result: z.record(z.unknown()).nullable(),
});
register('get scheduler/jobs', z.object({ items: jobOut.array() }));
register('get scheduler/jobs/{id}/runs', z.object({ items: jobRunOut.array() }));
register('patch scheduler/jobs/{id}', jobOut, shared.scheduledJobUpdateSchema);
register('post scheduler/jobs/{id}/run', jobRunOut);

register('get auth/mfa/status', z.object({ enabled: z.boolean() }));
register('post auth/mfa/setup', z.object({ secret: str, otpauthUrl: str }));
register('post auth/mfa/enable', z.object({ enabled: z.literal(true) }), shared.mfaCodeSchema);
register('post auth/mfa/disable', z.object({ enabled: z.literal(false) }), shared.mfaCodeSchema);

register('get inventory/trace', z.object({
  batchNo: str, inbound: str, outbound: str,
  stock: z.array(z.object({
    warehouseId: id, warehouseName: nullable, materialId: id, materialCode: nullable, materialName: nullable,
    quantity: str, expiryDate: nullable,
  })),
  events: z.array(z.object({
    id, createdAt: stamp, businessDate: str, businessType: str, direction: str, quantity: str,
    warehouseId: id, warehouseName: nullable, materialId: id, materialCode: nullable, materialName: nullable,
    sourceType: nullable, sourceId: nullable, remark: nullable,
    sourceNo: nullable, orderId: nullable, orderNo: nullable, partyName: nullable,
  })),
}), undefined, ['batchNo']);

const customFieldDefOut = z.object({
  id, tenantId: id, objectType: str, fieldCode: str, fieldName: str, fieldType: str, required: z.boolean(),
  options: z.array(str).nullable(), sortOrder: num, enabled: z.boolean(), createdAt: stamp, updatedAt: stamp,
});
register('get custom-fields/definitions', z.object({ items: customFieldDefOut.array() }), undefined, ['objectType']);
register('post custom-fields/definitions', customFieldDefOut, shared.customFieldCreateSchema);
register('patch custom-fields/definitions/{id}', customFieldDefOut, shared.customFieldUpdateSchema);
register('get custom-fields/values', z.object({ values: z.record(z.unknown()) }), undefined, ['objectType', 'objectId']);
register('post custom-fields/values', z.object({ values: z.record(z.unknown()) }), shared.customFieldValuesSetSchema);

const subscriptionOut = z.object({
  id, tenantId: id, name: str, reportType: str, intervalMinutes: num, enabled: z.boolean(),
  lastRunAt: stamp.nullable(), createdBy: nullable, createdByName: nullable.optional(), createdAt: stamp, updatedAt: stamp,
});
register('get reports/subscriptions', z.object({ items: subscriptionOut.array() }));
register('post reports/subscriptions', subscriptionOut, shared.reportSubscriptionCreateSchema);
register('patch reports/subscriptions/{id}', subscriptionOut, shared.reportSubscriptionUpdateSchema);
register('post reports/subscriptions/{id}/run', z.object({
  ok: z.literal(true), title: str, content: str, sentAt: stamp,
}));

register('get attachments/overview', z.object({
  totalFiles: num, totalSize: num,
  byType: z.array(z.object({ entityType: str, count: num, size: num })),
}));
const attachmentCenterRow = attachmentOut.extend({ entityNo: nullable });
register('get attachments/all', page(attachmentCenterRow), undefined, [...list, 'entityType']);

const backupOut = z.object({
  id, tenantId: id, fileName: str, size: num, note: nullable,
  tableCounts: z.record(z.number()).nullable().optional(), createdBy: nullable,
  createdByName: nullable.optional(), createdAt: stamp,
});
register('get backup/list', z.object({ items: backupOut.array() }));
register('post backup/create', backupOut.omit({ createdByName: true }), shared.backupCreateSchema);
register('get backup/{id}/download', z.string());
register('post backup/{id}/restore', z.object({ ok: z.literal(true), restoredTables: num, restoredRows: num }));

const integrationFieldOut = z.object({ key: str, label: str, secret: z.boolean().optional(), placeholder: nullable.optional() });
const integrationOut = z.object({
  provider: str, name: str, description: str, fields: z.array(integrationFieldOut),
  config: z.record(z.unknown()), enabled: z.boolean(), hasSecrets: z.boolean(), configuredSecrets: z.array(str),
  lastTestAt: stamp.nullable(), lastTestStatus: nullable, updatedAt: stamp.nullable(),
});
register('get integrations', z.object({ items: integrationOut.array() }));
register('patch integrations/{provider}', integrationOut, shared.integrationUpdateSchema);
register('post integrations/{provider}/test', z.object({ ok: z.boolean(), message: str, testedAt: stamp }));

const automationRuleOut = z.object({
  id, tenantId: id, name: str, triggerType: str, conditions: z.record(z.unknown()).nullable(),
  actionType: str, enabled: z.boolean(), runCount: num, lastRunAt: stamp.nullable(), createdBy: nullable,
  createdAt: stamp, updatedAt: stamp,
});
register('get automation/rules', z.object({ items: automationRuleOut.array() }));
register('post automation/rules', automationRuleOut, shared.automationRuleCreateSchema);
register('patch automation/rules/{id}', automationRuleOut, shared.automationRuleUpdateSchema);
const automationRunOut = z.object({
  id, tenantId: id, ruleId: nullable, ruleName: str, kind: str, triggerType: nullable, entityType: nullable,
  entityId: nullable, entityNo: nullable, actionType: str, status: str, message: nullable, createdAt: stamp,
});
register('get automation/runs', page(automationRunOut), undefined, ['page', 'size', 'kind']);
const reorderPolicyOut = z.object({
  id, tenantId: id, warehouseId: id, warehouseName: nullable.optional(), materialId: id, materialCode: nullable.optional(),
  materialName: nullable.optional(), uomCode: nullable.optional(), supplierId: id, supplierName: nullable.optional(),
  minQty: str, maxQty: str, enabled: z.boolean(), lastTriggeredAt: stamp.nullable().optional(), createdBy: nullable.optional(),
  createdAt: stamp,
});
register('get automation/replenish/policies', z.object({ items: reorderPolicyOut.array() }));
register('post automation/replenish/policies', reorderPolicyOut, shared.reorderPolicyCreateSchema);
register('patch automation/replenish/policies/{id}', reorderPolicyOut, shared.reorderPolicyUpdateSchema);
register('post automation/replenish/run', z.object({ checked: num, triggered: num, skipped: num, failed: num }));

for (const path of [
  'print/templates/{id}', 'attachments/{id}', 'reports/subscriptions/{id}', 'custom-fields/definitions/{id}',
  'backup/{id}', 'integrations/{provider}', 'automation/rules/{id}', 'automation/replenish/policies/{id}',
]) register(`delete ${path}`, ok);

// ── gap-closure-2：P0 财务合规 / P1 业务深度 / P2 平台 ────────────────────
const gapAny = z.record(z.string(), z.unknown());
for (const [route, query] of [
  ['get finance/currency-summary', ['period']], ['get finance/auxiliary-balance', ['dimension', 'period']],
  ['get finance/settings', undefined], ['patch finance/settings', undefined],
  ['get finance/settlements', ['page', 'size', 'direction']], ['post finance/settlements', undefined],
  ['post finance/settlements/{id}/reverse', undefined], ['get finance/advances', undefined],
  ['post finance/advances', undefined], ['post finance/advances/{id}/apply', undefined],
  ['get tax/codes', undefined], ['post tax/codes', undefined], ['patch tax/codes/{id}', undefined],
  ['get tax/calc', ['amount', 'rate', 'inclusive']], ['get tax/filings', ['period']],
  ['post tax/filings/generate', undefined], ['post tax/filings/{id}/file', undefined],
  ['get funds/fund-plans', ['period']], ['post funds/fund-plans', undefined], ['patch funds/fund-plans/{id}', undefined],
  ['get funds/cash-forecast', ['from', 'months']], ['get funds/payment-batches', undefined],
  ['post funds/payment-batches', undefined], ['post funds/payment-batches/{id}/submit', undefined],
  ['post funds/payment-batches/{id}/confirm', undefined],
  ['get purchase/inquiries', undefined], ['post purchase/inquiries', undefined], ['get purchase/inquiries/{id}', undefined],
  ['post purchase/inquiries/{id}/quotes', undefined], ['post purchase/quotes/{id}/select', undefined],
  ['get purchase/supplier-evaluations', ['supplierId']], ['post purchase/supplier-evaluations', undefined],
  ['get purchase/orders/{id}/revisions', undefined],
  ['get manufacturing/work-centers', undefined], ['post manufacturing/work-centers', undefined],
  ['get manufacturing/work-centers/{id}/calendar', undefined], ['post manufacturing/work-centers/{id}/calendar', undefined],
  ['get manufacturing/routings', undefined], ['post manufacturing/routings', undefined], ['get manufacturing/routings/{id}', undefined],
  ['post manufacturing/routings/{id}/operations', undefined], ['get manufacturing/production-reports', ['productionOrderId']],
  ['post manufacturing/production-reports', undefined],
  ['get inventory/locations', ['warehouseId']], ['post inventory/locations', undefined],
  ['get inventory/serials', ['materialId', 'status', 'keyword']], ['post inventory/serials', undefined], ['patch inventory/serials/{id}', undefined],
  ['get sales/price-lists', undefined], ['post sales/price-lists', undefined], ['post sales/price-lists/{id}/items', undefined],
  ['get sales/price-lookup', ['materialId', 'customerId', 'quantity']], ['get sales/discount-policies', undefined],
  ['post sales/discount-policies', undefined], ['post sales/orders/{id}/margin-evaluate', undefined],
  ['post sales/orders/{id}/margin-approve', undefined],
  ['get extended/asset-transfers', ['assetId']], ['post extended/asset-transfers', undefined],
  ['get extended/asset-counts', ['assetId']], ['post extended/asset-counts', undefined],
  ['get extended/asset-repairs', ['assetId']], ['post extended/asset-repairs', undefined],
  ['get extended/shift-schedules', ['workDate']], ['post extended/shift-schedules', undefined],
  ['get extended/leave-requests', ['employeeNo']], ['post extended/leave-requests', undefined],
  ['get extended/project-milestones', ['projectId']], ['post extended/project-milestones', undefined],
  ['get extended/project-timesheets', ['projectId']], ['post extended/project-timesheets', undefined],
  ['get extended/retail-promotions', undefined], ['post extended/retail-promotions', undefined],
  ['get extended/ecommerce-reconciliations', ['period']], ['post extended/ecommerce-reconciliations', undefined],
  ['get extended/portal-asns', undefined], ['post extended/portal-asns', undefined],
  ['get platform/api-tokens', undefined], ['post platform/api-tokens', undefined],
  ['post platform/api-tokens/{id}/revoke', undefined], ['get platform/sso-configs', undefined],
  ['post platform/sso-configs', undefined], ['patch platform/sso-configs/{id}', undefined],
  ['get platform/roles/{id}/scope', undefined], ['patch platform/roles/{id}/scope', undefined],
] as const) register(route, gapAny, undefined, query ? [...query] : undefined);

// ── finance-depth：期末调汇 / 全面预算 / 坏账催收 / 标准成本 / 税务与报表深化 ──
for (const [route, query] of [
  ['get finance-depth/fx-revaluation/preview', ['period']], ['get finance-depth/fx-revaluation', undefined],
  ['post finance-depth/fx-revaluation', undefined],
  ['get finance-depth/translated-trial-balance', ['period', 'currency', 'historicalRates']],
  ['get finance-depth/budgets/{id}/lines', undefined], ['put finance-depth/budgets/{id}/lines', undefined],
  ['get finance-depth/budgets/{id}/adjustments', undefined], ['post finance-depth/budgets/{id}/adjust', undefined],
  ['get finance-depth/budgets/execution', ['year']],
  ['get finance-depth/receivables/aging', ['asOfDate']],
  ['get finance-depth/bad-debt-provisions', undefined], ['post finance-depth/bad-debt-provisions', undefined],
  ['get finance-depth/collection-tasks', ['status']], ['post finance-depth/collection-tasks', undefined],
  ['post finance-depth/collection-tasks/{id}/records', undefined],
  ['get finance-depth/standard-costs', undefined], ['post finance-depth/standard-costs', undefined],
  ['get finance-depth/cost-variance', ['period']],
  ['get finance-depth/cost-centers', undefined], ['post finance-depth/cost-centers', undefined],
  ['get finance-depth/profit-centers', undefined], ['post finance-depth/profit-centers', undefined],
  ['post finance-depth/accounts/{id}/centers', undefined],
  ['get finance-depth/responsibility-report', ['period']],
  ['get finance-depth/income-tax-settlements', undefined], ['post finance-depth/income-tax-settlements', undefined],
  ['get finance-depth/income-tax-suggestions', ['fiscalYear', 'revenueAmount']],
  ['get finance-depth/input-tax-transfers', undefined], ['post finance-depth/input-tax-transfers', undefined],
  ['get finance-depth/tax-surcharges', undefined], ['post finance-depth/tax-surcharges', undefined],
  ['get finance-depth/reports/equity-changes', ['year']],
  ['get finance-depth/reports/indirect-cash-flow', ['period']],
  ['get auth/sso/providers', undefined], ['get auth/sso/configs', undefined], ['get auth/sso/start', ['providerId']],
  ['get auth/sso/callback', ['code', 'state']],
] as const) register(route, gapAny, undefined, query ? [...query] : undefined);
register('post auth/sso/configs/{id}/secret', gapAny, z.object({ clientSecret: z.string().min(1).max(500).nullable() }));
register('post auth/sso/saml/acs', gapAny, z.object({ SAMLResponse: z.string().min(1), RelayState: z.string().min(1) }));
const outboxSubscriptionView = z.object({
  id: id, name: str, eventPattern: str, targetUrl: str, enabled: z.boolean(),
  hasSecret: z.boolean(), createdAt: stamp,
});
const outboxDeliveryView = z.object({
  id: id, tenantId: id, eventId: id, subscriptionId: id, status: str, attempts: num,
  nextAttemptAt: nullable, lastError: nullable, lastStatus: num.nullable(), deliveredAt: nullable, createdAt: stamp,
});
register('get platform/outbox/subscriptions', page(outboxSubscriptionView), undefined, ['page','size']);
register('post platform/outbox/subscriptions', z.object({ id: id, name: str, eventPattern: str, targetUrl: str, enabled: z.boolean() }),
  z.object({ name: str.min(1).max(120), eventPattern: str.min(1).max(120).default('*'), targetUrl: str.url().max(500), secret: str.max(500).optional(), enabled: z.boolean().default(true) }));
register('patch platform/outbox/subscriptions/{id}', ok,
  z.object({ name: str.min(1).max(120).optional(), eventPattern: str.min(1).max(120).optional(), targetUrl: str.url().max(500).optional(), secret: str.max(500).optional(), enabled: z.boolean().optional() }));
register('delete platform/outbox/subscriptions/{id}', ok);
register('get platform/outbox/deliveries', page(outboxDeliveryView), undefined, ['page','size']);

function json(schema: z.ZodTypeAny) {
  const spec = zodToJsonSchema(schema, { target: 'openApi3', $refStrategy: 'none' }) as SchemaObject;
  return { 'application/json': { schema: spec } };
}
export function describeContracts(document: OpenAPIObject) {
  for (const [path, item] of Object.entries(document.paths)) {
    for (const verb of ['get', 'post', 'put', 'patch', 'delete'] as const) {
      const op = item[verb];
      if (!op) continue;
      const key = `${verb} ${path.replace('/api/v1/', '')}`;
      const match = api[key];
      if (!match) throw new Error(`接口尚未登记契约：${key}`);
      op.security = key === 'get health' || key === 'post auth/login' || key.startsWith('get auth/sso/')
        || key === 'post auth/sso/saml/acs' || path.startsWith('/api/v1/portal/{token}') ? [] : [{ nx_sid: [] }];
      op.parameters = [...(op.parameters ?? []).filter(p => 'in' in p && p.in === 'header')];
      if (verb !== 'get') op.parameters.push({
        name: 'X-Nexus-CSRF', in: 'header', required: true,
        schema: { type: 'string', enum: ['1'] }, description: '同源浏览器写请求防护头，所有写接口包括登录和门户均必填',
      });
      for (const [, name] of path.matchAll(/\{(\w+)\}/g)) {
        const declared = (op.parameters ?? []).some(p => 'in' in p && p.in === 'path' && p.name === name);
        const schema = name === 'token' || name === 'entity' || name === 'kind' || name === 'provider' || name === 'period'
          ? { type: 'string' }
          : { type: 'string', format: 'uuid' };
        if (!declared) op.parameters.push({ name, in: 'path', required: true, schema });
      }
      for (const name of match.query ?? []) op.parameters.push({ name, in: 'query', required: false, schema: ['page','size'].includes(name) ? { type: 'integer', minimum: 1, maximum: name === 'size' ? 100 : undefined } : { type: 'string' } });
      if (match.input) op.requestBody = { required: true, content: json(match.input) };
      else delete op.requestBody;
      op.responses = {
        [verb === 'post' ? 201 : 200]: { description: '成功', content: json(match.output) },
        default: { description: '请求失败', content: json(z.object({ code: str.optional(), message: z.union([str, str.array()]) })) },
      };
    }
  }
  return document;
}

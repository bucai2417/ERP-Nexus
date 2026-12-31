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
register('get auth/demo-hint', z.object({ loginName: str, password: str }).nullable());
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
register('get identity/nav/options', z.object({
  groups: z.array(z.object({ key: str, labelKey: str })),
  submenus: z.array(z.object({ key: str, labelKey: str })),
  entries: z.array(z.object({ key: str, labelKey: str, groupKey: str, parentKey: nullable, need: z.union([str, z.array(str), z.null()]) })),
}));
const userNavOut = z.object({
  userId: id, entries: z.array(str).nullable(), effective: z.array(str),
  allowedByPermissions: z.array(str), inheritedFromRoles: z.array(str),
});
const roleNavOut = z.object({
  roleId: id, roleCode: str, entries: z.array(str).nullable(),
  allowedByPermissions: z.array(str), effective: z.array(str),
});
register('get identity/users/{id}/nav', userNavOut);
register('patch identity/users/{id}/nav', userNavOut, shared.userNavUpdateSchema);
register('post identity/users/{id}/nav/reset', userNavOut);
register('get identity/roles/{id}/nav', roleNavOut);
register('patch identity/roles/{id}/nav', roleNavOut, shared.roleNavUpdateSchema);
register('post identity/roles/{id}/nav/reset', roleNavOut);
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
  agent: z.object({
    systemPrompt: nullable, maxSteps: num, dailyTokenLimit: num,
    defaultRagMode: z.enum(['off', 'auto', 'force']),
    defaultOutputStyle: z.enum(['concise', 'standard', 'detailed']),
    defaultStreaming: z.boolean(), defaultMaxRetries: num,
  }),
  prompts: z.array(z.object({
    key: z.enum(['assistant.system', 'assistant.knowledge', 'assistant.agent']),
    placeholders: str.array(), defaultValue: str, value: str, customized: z.boolean(),
  })),
  safetyFooter: str,
  policies: z.array(z.object({ toolName: str, enabled: z.boolean(), requireConfirm: z.boolean() })),
  catalog: z.object({ ready: z.boolean(), providers: num, models: num, defaultModel: nullable }),
  modelReady: z.boolean(),
  blockers: str.array(),
});
register('get ai/config', aiConfigView);
register('patch ai/config/provider', z.object({ ok: z.boolean(), hasSecrets: z.boolean(), configuredSecrets: str.array() }), shared.aiProviderConfigSchema);
register('patch ai/config/agent', z.object({ ok: z.boolean() }), shared.aiAgentConfigSchema);
register('patch ai/config/policies', z.object({ ok: z.boolean() }), shared.aiToolPolicySchema);
register('patch ai/config/policies/batch', z.object({ ok: z.boolean(), updated: num }), shared.aiToolPolicyBatchSchema);
register('post ai/config/policies/reset', z.object({ ok: z.boolean(), reset: num }), shared.aiToolPolicyResetSchema);
register('patch ai/config/prompts', z.object({ ok: z.boolean(), key: str, value: str, customized: z.boolean() }), shared.aiPromptSchema);
register('post ai/config/test', z.object({ ok: z.boolean(), status: str }));
const aiPreference = z.object({ model: nullable, maxSteps: nullable, streaming: z.boolean(), autoApproveDanger: z.boolean() });
register('get ai/preferences', aiPreference);
register('patch ai/preferences', aiPreference, shared.aiUserPreferenceSchema);
const aiUsageDay = z.object({ date: str, inputTokens: num, outputTokens: num, totalTokens: num, requests: num });
const aiUsageTotals = z.object({ inputTokens: num, outputTokens: num, totalTokens: num, requests: num });
register('get ai/usage', z.object({
  scope: z.enum(['tenant', 'self']),
  days: num,
  dailyTokenLimit: num,
  filterUserId: id.nullable(),
  users: z.array(z.object({ userId: id, loginName: str, displayName: str })),
  totals: aiUsageTotals,
  today: aiUsageDay,
  byDate: z.array(aiUsageDay),
  byUser: z.array(aiUsageTotals.extend({ userId: id, loginName: str, displayName: str, todayTokens: num })),
  byModel: z.array(z.object({
    providerId: id.nullable(), providerName: str, model: str,
    inputTokens: num, outputTokens: num, totalTokens: num, requests: num, costMicros: num,
  })),
  costMicros: num,
  quota: z.object({
    limit: num, used: num, remaining: num, ratio: z.number(), level: z.enum(['ok', 'warning', 'critical', 'exceeded']),
  }),
}), undefined, ['days', 'userId']);
register('get ai/tools', z.object({
  modelAvailable: z.boolean(),
  modelUseAllowed: z.boolean(),
  canConfirm: z.boolean(),
  tools: z.array(z.object({
    name: str, title: str, description: str, source: z.enum(['explicit','openapi']),
    risk: z.enum(['safe','write','danger']), tags: str.array(), requiredPermissions: str.array(),
    requiredAnyPermissions: str.array(),
    needsConfirm: z.boolean(), enabled: z.boolean(), requireConfirm: z.boolean(),
  })),
}));
const externalConfigView = z.object({
  enabled: z.boolean(), toolNames: str.array(), requireConfirmForAll: z.boolean(),
  rateLimitPerMinute: num, mcpEndpoint: str, protocolVersion: str,
  blockedTools: z.array(z.object({ name: str, reason: str })),
  legalEntityId: nullable, legalEntityIds: str.array(), grantablePermissions: str.array(),
  availableTools: z.array(z.object({
    name: str, title: str, risk: z.enum(['safe','write','danger']), tags: str.array(),
    requiredPermissions: str.array(), requireConfirm: z.boolean(),
  })),
  exposedTools: str.array(),
});
const selfTokenView = z.object({
  id, name: str, tokenPrefix: str, scopes: nullable, legalEntityId: nullable, expiresAt: stamp.nullable(), neverExpires: z.boolean(),
  rateLimitPerMinute: num.nullable().optional(), dailyQuota: num.nullable().optional(), callCount: num.optional(),
  revokedAt: stamp.nullable(), lastUsedAt: stamp.nullable(), createdAt: stamp,
});
register('get ai/external-access', externalConfigView);
register('patch ai/external-access', externalConfigView, shared.aiExternalAccessSchema);
register('get ai/external-access/tokens', z.array(selfTokenView));
register('post ai/external-access/tokens', selfTokenView.extend({ token: str }), shared.aiSelfApiTokenSchema);
register('post ai/external-access/tokens/{id}/revoke', z.object({ id, revokedAt: stamp }));
register('get ai/mcp', z.object({
  protocolVersion: str, capabilities: z.record(z.unknown()), serverInfo: z.record(z.unknown()),
  transport: str, auth: str, endpoint: str,
}));
register('post ai/mcp', z.object({ jsonrpc: str, id: nullable, result: z.record(z.unknown()).optional(), error: z.record(z.unknown()).optional() }));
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
const aiModelOption = z.object({ id, providerId: id, name: str, model: str, displayName: nullable, contextWindow: num, isDefault: z.boolean(), hasKey: z.boolean(), inputPrice: str, outputPrice: str });
const aiModelItem = z.object({
  id, modelId: str, displayName: nullable, source: str, enabled: z.boolean(), isDefault: z.boolean(),
  contextWindow: num.nullable(), inputPrice: str, outputPrice: str,
});
const aiModelEnv = z.object({ name: str, model: str, endpoint: str }).nullable();
register('get ai/models', z.object({ items: aiModelOption.array(), envFallback: aiModelEnv, modelUseAllowed: z.boolean() }));
register('get ai/models/manage', z.object({
  items: z.array(z.object({
    id, name: str, baseUrl: str, model: str, contextWindow: num, temperature: str, maxTokens: num,
    isDefault: z.boolean(), enabled: z.boolean(), hasKey: z.boolean(), configuredSecrets: str.array().optional(),
    models: aiModelItem.array(), modelsSyncedAt: nullable, modelsSyncStatus: nullable,
    lastTestAt: nullable, lastTestStatus: nullable,
  })),
  envFallback: aiModelEnv,
}));
const aiModelInput = z.object({
  name: str.min(1).max(120), baseUrl: str.min(1).max(500), model: str.min(1).max(200).optional(),
  apiKey: str.max(500).optional(), contextWindow: num.optional(), temperature: str.optional(),
  maxTokens: num.optional(), isDefault: z.boolean().optional(), enabled: z.boolean().optional(),
});
register('post ai/models', z.object({ id, name: str }), aiModelInput);
register('patch ai/models/{id}', z.object({ id, name: str }), aiModelInput.partial());
register('delete ai/models/{id}', z.object({ ok: z.boolean() }));
register('post ai/models/{id}/test', z.object({ ok: z.boolean(), status: str, model: str.optional() }), z.object({ model: str.optional() }));
register('post ai/models/{id}/discover', z.object({
  ok: z.boolean(), status: str, discovered: num, added: num, total: num, syncedAt: nullable,
}));
const aiModelCreateInput = z.object({
  modelId: str.min(1).max(200), displayName: str.max(200).optional(),
  enabled: z.boolean().optional(), isDefault: z.boolean().optional(), contextWindow: num.optional(),
  inputPrice: str.optional(), outputPrice: str.optional(),
});
const aiModelUpdateInput = z.object({
  enabled: z.boolean().optional(), isDefault: z.boolean().optional(),
  displayName: nullable.optional(), contextWindow: num.nullable().optional(),
  inputPrice: nullable.optional(), outputPrice: nullable.optional(),
});
register('post ai/models/{id}/models', aiModelItem, aiModelCreateInput);
register('patch ai/models/{id}/models/{modelRowId}', aiModelItem, aiModelUpdateInput);
register('delete ai/models/{id}/models/{modelRowId}', z.object({ ok: z.boolean() }));
const ragCitation = z.object({
  chunkId: id, docId: id, title: str, category: str, chunkIndex: num, heading: nullable,
  score: z.number(), excerpt: str,
  spaceId: id.optional(), kind: str.optional(), sourceUrl: nullable.optional(),
  sourceName: nullable.optional(), docVersion: num.optional(),
});
const ragSpace = z.object({
  id, name: str, description: nullable, chunkSize: num, chunkOverlap: num,
  acl: str.array(), enabled: z.boolean(), documents: num,
  embeddingProvider: str, embeddingProviderId: nullable, embeddingModel: str,
  embeddingDim: num, embeddingFingerprint: str, reindexRequired: z.boolean(),
  updatedAt: stamp,
});
const ragSpaceInput = z.object({
  name: str.min(1).max(120), description: str.max(1000).optional(),
  chunkSize: num.optional(), chunkOverlap: num.optional(), acl: str.array().optional(), enabled: z.boolean().optional(),
  embeddingProviderId: id.nullable().optional(),
});
register('get ai/rag/spaces', ragSpace.array());
register('post ai/rag/spaces', z.object({ id, name: str }), ragSpaceInput);
register('patch ai/rag/spaces/{id}', z.object({ id, name: str, reindexRequired: z.boolean() }), ragSpaceInput.partial());
register('post ai/rag/spaces/{id}/reindex', z.object({ documents: num, chunks: num }));
register('delete ai/rag/spaces/{id}', z.object({ ok: z.boolean() }));
const ragDoc = z.object({
  id, spaceId: id, title: str, category: str, kind: str, tags: str.array(),
  externalId: nullable, sourceType: str, sourceName: nullable, sourceUrl: nullable,
  fileSize: num, fileMime: nullable, status: str, chunkCount: num, activeVersion: num,
  acl: str.array(), enabled: z.boolean(), syncIntervalMinutes: num,
  lastSyncedAt: nullable, nextSyncAt: nullable, lastSyncStatus: nullable, lastSyncError: nullable,
  effectiveFrom: nullable, effectiveTo: nullable, updatedAt: stamp, qaCount: num,
});
const ragQaPair = z.object({
  question: str.min(1).max(500), answer: str.min(1).max(4000), variants: str.array().optional(),
});
const ragDocInput = z.object({
  spaceId: id, title: str.min(1).max(200), category: str.max(60).optional(),
  kind: z.enum(['doc', 'qa']).optional(), content: str.min(10).max(400000).optional(),
  qa: ragQaPair.array().optional(), tags: str.array().optional(), externalId: str.max(200).optional(),
  sourceType: str.optional(), sourceName: str.optional(),
  acl: str.array().optional(), enabled: z.boolean().optional(),
  effectiveFrom: stamp.nullable().optional(), effectiveTo: stamp.nullable().optional(), note: str.max(200).optional(),
});
register('get ai/rag/documents', z.object({ items: ragDoc.array(), total: num, page: num, size: num }), undefined, ['spaceId','keyword','kind','category','tag','source','page','size']);
register('get ai/rag/documents/{id}', z.object({
  id, spaceId: id, title: str, category: str, kind: str, tags: str.array(), externalId: nullable,
  sourceType: str, sourceName: nullable, sourceUrl: nullable, fileSize: num, fileMime: nullable,
  hasFile: z.boolean(), content: str, status: str, activeVersion: num,
  acl: str.array(), enabled: z.boolean(), chunkCount: num,
  syncIntervalMinutes: num, lastSyncedAt: nullable, nextSyncAt: nullable,
  lastSyncStatus: nullable, lastSyncError: nullable,
  qa: z.array(z.record(str, z.unknown())).nullable(),
  chunks: z.array(z.object({ id, chunkIndex: num, heading: nullable, content: str, tokens: num, version: num, embeddingModel: str })),
}));
const ragDocResult = z.object({ id, chunks: num, version: num });
register('post ai/rag/documents', ragDocResult, ragDocInput);
const ragUploadResult = z.object({
  id, chunks: num, version: num, warnings: str.array(), pageCount: num.nullable(), kind: str,
});
const ragUploadInput = z.object({
  spaceId: id, fileName: str.min(1).max(260), mimeType: str.optional(), contentBase64: str.min(1),
  category: str.optional(), acl: str.array().optional(), tags: str.array().optional(), title: str.optional(),
});
register('post ai/rag/documents/upload', ragUploadResult, ragUploadInput);
register('post ai/rag/documents/url', z.object({ id, chunks: num, version: num, kind: str }), z.object({
  spaceId: id, sourceUrl: str.min(1).max(1000), title: str.optional(), category: str.optional(),
  tags: str.array().optional(), acl: str.array().optional(), enabled: z.boolean().optional(),
  syncIntervalMinutes: num.optional(),
}));
register('post ai/rag/documents/import', z.object({
  created: num, updated: num, skipped: num, total: num, ids: id.array(),
}), z.object({
  spaceId: id, format: z.enum(['json', 'csv', 'auto']).optional(),
  items: z.array(z.record(str, z.unknown())).optional(), text: str.optional(),
}));
register('post ai/rag/documents/batch', z.object({ affected: num }), z.object({
  action: z.enum(['delete', 'enable', 'disable', 'reindex', 'move', 'tags']),
  ids: id.array(), spaceId: id.optional(), tags: str.array().optional(), tagAction: z.enum(['add', 'remove', 'set']).optional(),
}));
register('patch ai/rag/documents/{id}', ragDocResult, ragDocInput.omit({ spaceId: true }).partial());
register('post ai/rag/documents/{id}/reindex', z.object({ documents: num, chunks: num }));
register('post ai/rag/documents/{id}/sync', z.object({
  changed: z.boolean(), status: z.enum(['SYNCED', 'UNCHANGED', 'FAILED']), version: num.optional(), error: str.optional(),
}));
register('get ai/rag/documents/{id}/file', z.object({
  fileName: str, mimeType: str, size: num, contentBase64: str,
}));
register('post ai/rag/documents/{id}/file', z.object({
  id, chunks: num, version: num, warnings: str.array(), pageCount: num.nullable(),
}), z.object({ fileName: str.min(1).max(260), mimeType: str.optional(), contentBase64: str.min(1) }));
register('get ai/rag/documents/{id}/versions', z.array(z.object({
  id, docId: id, version: num, title: str, category: str, sourceType: str,
  sourceName: nullable, sourceUrl: nullable, fileSize: num, note: nullable,
  createdBy: nullable, createdAt: stamp, active: z.boolean(), contentLength: num,
})));
register('get ai/rag/documents/{id}/versions/{version}', z.object({
  id, docId: id, version: num, title: str, category: str, content: str, sourceType: str,
  sourceName: nullable, sourceUrl: nullable, fileSize: num, acl: str.array(),
  metadata: z.record(str, z.unknown()), note: nullable, createdBy: nullable,
  createdAt: stamp, active: z.boolean(),
}));
register('post ai/rag/documents/{id}/versions/{version}/restore', ragDocResult);
register('delete ai/rag/documents/{id}', z.object({ ok: z.boolean() }));
const ragHit = z.object({
  chunkId: id, docId: id, spaceId: id, title: str, category: str, chunkIndex: num, heading: nullable,
  score: z.number(), bm25: z.number(), vector: z.number(), rrf: z.number(), coverage: z.number(), excerpt: str,
  content: str.optional(),
  kind: str.optional(), sourceUrl: nullable.optional(), sourceName: nullable.optional(), docVersion: num.optional(),
});
register('post ai/rag/search', z.object({
  hits: ragHit.array(), insufficient: z.boolean(), candidates: num, coverage: z.number(),
}), z.object({
  question: str.min(1).max(1000), spaceIds: id.array().optional(), limit: num.optional(),
  mode: z.enum(['hybrid', 'keyword', 'vector']).optional(),
}));
register('post ai/rag/evaluate', z.object({
  recall: z.number(), mrr: z.number(), ndcg: z.number(),
  details: z.array(z.object({ question: str, hit: z.boolean(), firstRank: num.nullable() })),
}), z.object({
  cases: z.array(z.object({ question: str.min(1).max(1000), expectedDocIds: id.array().min(1).max(10) })).min(1).max(30),
}));
register('get ai/rag/sync-log', z.array(z.object({
  id, tenantId: id, spaceId: id, docId: nullable, action: str, status: str,
  detail: z.record(str, z.unknown()), createdBy: nullable, createdAt: stamp,
})), undefined, ['limit', 'spaceId']);
const kbConnector = z.object({
  id, name: str, provider: str, spaceId: id, appId: str, hasSecret: z.boolean(),
  configuredSecrets: str.array(), wikiSpaceId: nullable, rootNodeToken: nullable,
  category: str, tags: str.array(), acl: str.array(),
  syncIntervalMinutes: num, maxDocuments: num, enabled: z.boolean(),
  lastSyncedAt: nullable, nextSyncAt: nullable, lastSyncStatus: nullable, lastSyncError: nullable,
  lastTestAt: nullable, lastTestStatus: nullable, documentCount: num,
  createdAt: stamp, updatedAt: stamp,
});
const kbConnectorInput = z.object({
  name: str.min(1).max(120), spaceId: id, appId: str.min(3).max(120), appSecret: str.min(6).max(500),
  wikiSpaceId: nullable.optional(), rootNodeToken: nullable.optional(),
  category: str.min(1).max(60).optional(), tags: str.array().optional(), acl: str.array().optional(),
  syncIntervalMinutes: num.optional(), maxDocuments: num.optional(), enabled: z.boolean().optional(),
});
register('get ai/rag/connectors', kbConnector.array());
register('post ai/rag/connectors', kbConnector, kbConnectorInput);
register('patch ai/rag/connectors/{id}', kbConnector, kbConnectorInput.partial());
register('delete ai/rag/connectors/{id}', z.object({ ok: z.boolean() }));
register('post ai/rag/connectors/{id}/test', z.object({ ok: z.boolean(), status: str, spaces: num }));
register('post ai/rag/connectors/{id}/sync', z.object({
  connectorId: id, status: z.enum(['SYNCED', 'FAILED']), created: num, updated: num, unchanged: num,
  skipped: num, failed: num, spaces: num, nodes: num, error: str.optional(),
}));
const feishuNodeOption = z.object({
  nodeToken: str, objType: str, objToken: str, title: str, parentNodeToken: nullable, hasChild: z.boolean(),
});
register('post ai/rag/connectors/{id}/discover', z.object({
  spaces: z.array(z.object({ spaceId: str, name: str, description: str })),
  nodes: feishuNodeOption.array(), wikiSpaceId: nullable, hasMore: z.boolean(),
}), z.object({
  wikiSpaceId: str.max(200).optional(), parentNodeToken: str.max(200).optional(),
}));
const embeddingProviderType = z.enum(['openai', 'local']);
const aiEmbeddingProviderOut = z.object({
  id, name: str, providerType: embeddingProviderType, baseUrl: str, model: str, dim: num,
  isDefault: z.boolean(), enabled: z.boolean(),
  hasKey: z.boolean(), configuredSecrets: str.array(),
  lastTestAt: nullable, lastTestStatus: nullable,
});
const aiEmbeddingProviderInput = z.object({
  name: str.min(1).max(120), providerType: embeddingProviderType.optional(),
  baseUrl: str.max(500).optional(), model: str.min(1).max(200),
  apiKey: str.max(500).optional(), dim: num.optional(), isDefault: z.boolean().optional(), enabled: z.boolean().optional(),
});
register('get ai/embeddings', z.object({
  builtin: z.object({ model: str, dim: num, fingerprint: str }),
  items: aiEmbeddingProviderOut.array(),
}));
register('post ai/embeddings', z.object({ id, name: str }), aiEmbeddingProviderInput);
register('patch ai/embeddings/{id}', z.object({ id, name: str }), aiEmbeddingProviderInput.partial());
register('delete ai/embeddings/{id}', z.object({ ok: z.boolean() }));
register('post ai/embeddings/{id}/test', z.object({ ok: z.boolean(), status: str, dim: num.nullable() }));
const localEmbeddingDownload = z.object({
  model: str, status: z.enum(['DOWNLOADING', 'READY', 'FAILED']), error: str.optional(), startedAt: str,
});
const localEmbeddingModel = z.object({
  id: str, label: str, dim: num, size: str, note: str, cached: z.boolean(),
  download: localEmbeddingDownload.nullable(),
});
register('get ai/embeddings/local/models', z.object({
  runtime: z.object({
    status: z.enum(['READY', 'PYTHON_MISSING', 'SCRIPT_MISSING', 'DEPENDENCY_MISSING', 'ERROR']),
    python: nullable, pythonDetected: z.boolean(), version: nullable, torch: nullable,
    scriptPath: str, modelsDir: str, mirror: str, error: nullable,
  }),
  models: localEmbeddingModel.array(),
  cachedIds: str.array(),
}), undefined, ['refresh']);
register('post ai/embeddings/local/models/download', localEmbeddingDownload, z.object({
  model: str.min(1).max(200),
}));
const ragStats = z.object({
  mode: z.enum(['off','auto','force']), hits: num, insufficient: z.boolean(), compacted: z.boolean(),
  providerId: id.optional(), model: str.optional(), contextUsed: num.optional(), contextWindow: num.optional(),
  attachments: num.optional(), citedSources: num.optional(), invalidCitations: num.optional(),
  grounded: z.boolean().optional(), uncited: z.boolean().optional(),
});
const chatAttachment = z.object({
  id, fileName: str, mimeType: str,
  kind: z.enum(['image', 'video', 'audio', 'document', 'text', 'file']),
  size: num, parsed: z.boolean(), warnings: str.array(), url: str,
});
const chatToolSource = z.object({
  id: str, tool: str, title: str, endpoint: nullable,
  args: z.record(str, z.unknown()), recordCount: num.nullable(), excerpt: str,
});
const chatFeedback = z.object({ rating: z.enum(['up', 'down']), reason: nullable, comment: nullable });
const chatTurn = z.object({
  ...base, conversationId: id, question: str, answer: str, reasoning: str, mode: str,
  citations: ragCitation.array(), ragStats, attachments: chatAttachment.array(), trace: agentTrace.array(),
  toolSources: chatToolSource.array(), feedback: chatFeedback.nullable(),
  usage: agentUsage, durationMs: num, compacted: z.boolean().optional(),
});
const chatSuspended = z.object({
  status: z.literal('SUSPENDED'), runId: id, pendingConfirm: agentPending, answer: str,
});
const chatConversation = z.object({
  id, title: str, pinned: z.boolean(), archived: z.boolean(), model: nullable,
  providerId: nullable.or(z.undefined()),
  ragMode: str, outputStyle: str, kbIds: id.array(), compactedCount: num.optional(),
  hasSummary: z.boolean().optional(), updatedAt: stamp, createdAt: stamp.optional(),
});
const chatPreference = z.object({
  providerId: nullable, model: nullable, ragMode: str, outputStyle: str, kbIds: id.array(),
  maxSteps: num.nullable(), streaming: z.boolean(), maxRetries: num, autoApproveDanger: z.boolean(),
});
const chatRequestInput = z.object({
  conversationId: id.optional(), question: str.min(1).max(2000), providerId: id.nullable().optional(),
  model: str.nullable().optional(), ragMode: z.enum(['off','auto','force']).optional(),
  outputStyle: z.enum(['concise','standard','detailed']).optional(), kbIds: id.array().optional(),
  attachmentIds: id.array().optional(), editTurnId: id.optional(), regenerateTurnId: id.optional(),
});
register('get ai/chat/preferences', chatPreference);
register('patch ai/chat/preferences', chatPreference, chatPreference.partial());
register('get ai/chat/conversations', z.object({
  items: chatConversation.array(), total: num, page: num, size: num,
}), undefined, ['keyword','archived','page','size']);
register('post ai/chat/conversations', chatConversation, z.object({
  title: str.max(100).optional(), model: str.nullable().optional(), providerId: id.nullable().optional(),
  ragMode: z.enum(['off','auto','force']).optional(), outputStyle: z.enum(['concise','standard','detailed']).optional(),
  kbIds: id.array().optional(),
}));
register('get ai/chat/conversations/{id}', z.object({
  conversation: chatConversation, items: chatTurn.array(),
}), undefined, ['limit']);
register('patch ai/chat/conversations/{id}', chatConversation, z.object({
  title: str.max(100).optional(), pinned: z.boolean().optional(), archived: z.boolean().optional(),
  model: str.nullable().optional(), providerId: id.nullable().optional(),
  ragMode: z.enum(['off','auto','force']).optional(), outputStyle: z.enum(['concise','standard','detailed']).optional(),
  kbIds: id.array().optional(),
}));
register('post ai/chat/conversations/{id}/delete', z.object({ ok: z.boolean() }));
register('post ai/chat/conversations/{id}/clear', z.object({ ok: z.boolean() }));
register('post ai/chat/conversations/{id}/compact', z.object({
  compactedTurns: num, savedTokens: num, usedModel: z.boolean(), keptTurns: num, summary: str,
}));
register('get ai/chat/conversations/{id}/export', z.object({ fileName: str, markdown: str }));
register('post ai/chat/conversations/{id}/auto-title', z.object({ id, title: str, generated: z.boolean() }));
register('post ai/chat/compare', z.object({
  question: str, ragMode: str, outputStyle: str, citations: ragCitation.array(), insufficient: z.boolean(),
  results: z.array(z.object({
    providerId: str, providerName: str, model: str, displayName: str,
    answer: str, reasoning: str, usage: agentUsage, durationMs: num,
    citedSources: num, invalidCitations: num, grounded: z.boolean(), error: nullable,
  })),
}), shared.aiCompareSchema);
register('post ai/chat/ask', z.union([chatTurn, chatSuspended]), chatRequestInput);

const aiScheduledTaskOut = z.object({
  id, tenantId: id, createdBy: id, name: str, question: str, scheduleType: str,
  scheduleConfig: shared.aiTaskScheduleConfigSchema, nextRunAt: stamp,
  lastRunAt: stamp.nullable(), status: str, consecutiveFailures: num, conversationId: nullable,
  ragMode: nullable, outputStyle: nullable, kbIds: z.array(str).nullable(), notifyUserId: nullable,
  notifyOnSuccess: z.boolean(), notifyOnFailure: z.boolean(), createTodoOnSuccess: z.boolean().optional(),
  emitEventOnSuccess: z.boolean().optional(), timeoutSeconds: num, maxRuns: num.nullable(),
  runCount: num, lastError: nullable, createdAt: stamp, updatedAt: stamp, creatorName: nullable.optional(),
});
const aiScheduledTaskRunOut = z.object({
  id, tenantId: id, taskId: id, triggerType: str, status: str, startedAt: stamp, finishedAt: stamp.nullable(),
  durationMs: num.nullable(), answerSummary: nullable, error: nullable, tokens: num.nullable(),
  conversationId: nullable, turnId: nullable,
});
register('get ai/scheduled-tasks', z.object({ items: z.array(aiScheduledTaskOut) }));
register('get ai/scheduled-tasks/templates', z.object({ items: z.array(z.record(str, z.unknown())) }));
register('post ai/scheduled-tasks/templates/apply', aiScheduledTaskOut, shared.aiWorkflowTemplateApplySchema);
register('post ai/scheduled-tasks/batch', z.object({ affected: num }), shared.aiScheduledTaskBatchSchema);
register('post ai/scheduled-tasks/command', z.record(str, z.unknown()), shared.aiScheduledTaskCommandSchema);
register('post ai/scheduled-tasks/todos', z.object({ ok: z.boolean(), title: str }), shared.aiScheduledTaskTodoSchema);
register('post ai/scheduled-tasks', aiScheduledTaskOut, shared.aiScheduledTaskCreateSchema);
register('post ai/scheduled-tasks/from-chat', aiScheduledTaskOut, shared.aiScheduledTaskFromChatSchema);
register('get ai/scheduled-tasks/schedule/preview', z.object({ items: z.array(str) }), undefined, ['scheduleConfig']);
register('get ai/scheduled-tasks/{id}', aiScheduledTaskOut);
register('patch ai/scheduled-tasks/{id}', aiScheduledTaskOut, shared.aiScheduledTaskUpdateSchema);
register('delete ai/scheduled-tasks/{id}', z.object({ ok: z.boolean() }));
register('post ai/scheduled-tasks/{id}/run', z.object({
  taskId: id, status: str, nextStatus: str, nextRunAt: str, answerSummary: nullable, error: nullable,
}));
register('post ai/scheduled-tasks/{id}/clone', aiScheduledTaskOut, shared.aiScheduledTaskCloneSchema);
register('get ai/scheduled-tasks/{id}/runs', z.object({
  items: z.array(aiScheduledTaskRunOut),
  stats: z.object({ SUCCESS: num, FAILED: num, TIMEOUT: num, DENIED: num, totalTokens: num }),
}), undefined, ['status', 'triggerType', 'limit']);
register('post ai/chat/stream', z.object({ event: str, data: z.record(str, z.unknown()) }), chatRequestInput);
register('get ai/chat/runs/active', z.object({
  items: z.array(z.object({ runId: id, conversationId: id.nullable(), startedAt: str, question: str })),
}));
register('get ai/chat/runs/{runId}/stream', z.object({
  event: str, data: z.record(str, z.unknown()),
}), undefined, ['afterSeq']);
register('post ai/chat/runs/{runId}/stop', z.object({ ok: z.boolean(), runId: id }));
register('get ai/chat/runs/{runId}/events', z.object({
  runId: id, items: z.array(z.object({ seq: num, event: str, data: z.record(str, z.unknown()) })),
}), undefined, ['afterSeq']);
register('post ai/chat/runs/{runId}/resume', z.object({
  status: z.enum(['COMPLETED', 'SUSPENDED']), runId: id, turn: chatTurn.optional(),
  pendingConfirm: agentPending.nullable().optional(), answer: str.optional(),
}), shared.aiRunResumeSchema);
register('post ai/chat/attachments', chatAttachment, z.object({
  fileName: str.min(1).max(260), mimeType: str.max(120).optional(), contentBase64: str.min(1),
}));
register('get ai/chat/attachments/{id}/content', z.string());
register('delete ai/chat/attachments/{id}', z.object({ ok: z.boolean() }));
register('post ai/chat/turns/{id}/feedback', z.object({
  turnId: id, feedback: chatFeedback.nullable(),
}), shared.aiChatFeedbackSchema);
const feedbackItem = z.object({
  id, queryId: id, userId: id, loginName: str, displayName: str,
  rating: str, reason: nullable, comment: nullable, status: str, note: nullable,
  handledBy: nullable, handledByName: str, handledAt: nullable, createdAt: stamp, updatedAt: stamp,
  question: str, answer: str, mode: str, model: nullable,
});
register('get ai/feedback', z.object({
  days: num,
  stats: z.object({
    total: num, up: num, down: num, open: num, resolved: num,
    reasons: z.array(z.object({ reason: str, count: num })),
  }),
  total: num, page: num, size: num, items: feedbackItem.array(),
}), undefined, ['rating', 'status', 'keyword', 'days', 'page', 'size']);
register('patch ai/feedback/{id}', z.object({
  id, status: str, note: nullable, handledBy: nullable, handledAt: nullable, updatedAt: stamp,
}), shared.aiFeedbackUpdateSchema);
const promptLibraryItem = z.object({
  id, title: str, description: nullable, content: str, kind: str, tags: str.array(),
  enabled: z.boolean(), usageCount: num, createdBy: id, updatedBy: nullable,
  createdAt: stamp, updatedAt: stamp,
});
register('get ai/prompts/library', z.object({
  items: promptLibraryItem.array(), canManage: z.boolean(),
}), undefined, ['keyword', 'kind', 'includeDisabled']);
register('post ai/prompts/library', promptLibraryItem, shared.aiPromptLibraryCreateSchema);
register('post ai/prompts/library/import', z.object({
  imported: num, skipped: num, items: promptLibraryItem.array(),
}), shared.aiPromptLibraryImportSchema);
register('patch ai/prompts/library/{id}', promptLibraryItem, shared.aiPromptLibraryUpdateSchema);
register('delete ai/prompts/library/{id}', z.object({ ok: z.boolean() }));
register('post ai/prompts/library/{id}/use', promptLibraryItem);
const shareItem = z.object({
  id, conversationId: id, token: str, createdAt: stamp, expiresAt: nullable,
  revokedAt: nullable, expired: z.boolean(), active: z.boolean(),
  viewCount: num, lastViewedAt: nullable,
});
register('post ai/chat/conversations/{id}/share', shareItem, shared.aiConversationShareSchema);
register('get ai/chat/conversations/{id}/shares', z.object({ items: shareItem.array() }));
register('delete ai/chat/shares/{id}', z.object({ ok: z.boolean() }));
register('get ai/chat/shares/{token}', z.object({
  token: str, title: str, ownerName: str, createdAt: stamp, expiresAt: nullable, viewCount: num,
  conversation: z.object({ id, title: str, updatedAt: stamp }),
  items: z.array(z.object({
    id, question: str, answer: str, reasoning: str, mode: str,
    citations: ragCitation.array(),
    ragStats: z.object({
      mode: str, hits: num, insufficient: z.boolean(), grounded: z.boolean(), model: nullable,
    }),
    toolSources: chatToolSource.array(),
    attachments: z.array(z.object({
      fileName: str, mimeType: str,
      kind: z.enum(['image', 'video', 'audio', 'document', 'text', 'file']),
      size: num,
    })),
    createdAt: stamp,
  })),
}));
register('get ai/audit', z.object({
  days: num, from: str,
  totals: z.object({
    requests: num, failures: num, failureRate: z.number(), avgDurationMs: num,
    toolCalls: num, toolFailures: num, toolFailureRate: z.number(), confirmRequests: num,
    tokens: num, costMicros: num,
  }),
  byTool: z.array(z.object({
    toolName: str, source: str, channels: str.array(), calls: num, failures: num, failureRate: z.number(),
    confirmRequests: num, avgDurationMs: num,
  })),
  byChannel: z.array(z.object({
    channel: z.enum(['web', 'schedule', 'mcp']), calls: num, failures: num, failureRate: z.number(),
  })),
  byUser: z.array(z.object({
    userId: id, loginName: str, displayName: str, requests: num, failures: num, failureRate: z.number(),
    avgDurationMs: num, toolCalls: num, toolFailures: num, toolFailureRate: z.number(),
    tokens: num, usageRequests: num,
  })),
  recentFailures: z.array(z.object({
    id, toolName: str, source: str, channel: str, apiTokenId: nullable, status: str, durationMs: num, userId: id,
    loginName: str, displayName: str, argsPreview: str, resultSummary: str, createdAt: stamp,
  })),
}), undefined, ['days']);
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
register('post manufacturing/mrp/generate-purchase', z.object({
  id: id, tenantId: id, documentNo: str, supplierId: id, businessDate: str, status: str,
  totalAmount: str, taxAmount: str, lines: z.array(z.object({ materialId: id, quantity: str, unitPrice: str })),
}), z.object({
  supplierId: id, materialIds: z.array(id).optional(), businessDate: str.optional(),
  remark: str.optional(), idempotencyKey: str.optional(),
}).strict());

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
  smtpHost: nullable.optional(), smtpPort: num.nullable().optional(), smtpUser: nullable.optional(),
  smtpFrom: nullable.optional(), smtpSecure: z.boolean().optional(), hasSmtpPassword: z.boolean().optional(),
  createdAt: stamp, updatedAt: stamp,
});
register('get notifications/channel', channelOut.nullable());
register('put notifications/channel', channelOut, shared.notificationChannelUpsertSchema);
register('post notifications/channel/test', z.object({ ok: z.boolean(), error: str.optional() }));
register('get auth/me/notify-email', z.object({ notifyEmail: nullable }));
register('put auth/me/notify-email', z.object({ notifyEmail: nullable }), shared.userNotifyEmailSchema);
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
register('post extended/manufacturing-overheads/{id}/allocate-by-hours', z.object({
  dryRun: z.boolean(),
  overhead: z.record(z.string(), z.unknown()),
  totalHours: str,
  allocations: z.array(z.object({
    productionOrderId: id, productionNo: str, productName: str, workHours: str, amount: str,
  })),
  entryId: id.nullable(), voucherNo: str, allocatedAmount: str, remaining: str,
}), shared.manufacturingOverheadAllocateByHoursSchema);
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
register('get extended/payroll-records/summary', z.object({
  period: nullable, count: num, accruedCount: num, paidCount: num,
  grossTotal: str, deductionTotal: str, socialInsuranceTotal: str, taxTotal: str,
  netTotal: str, paidNetTotal: str,
}), undefined, ['period']);
register('post extended/payroll-records/{id}/accrue', z.object({
  record: z.record(z.string(), z.unknown()), entryId: id, voucherNo: str, grossPay: str, netPay: str,
}), z.object({ voucherDate: z.string().optional().or(z.literal('')) }));
register('post extended/payroll-records/{id}/pay', z.object({
  record: z.record(z.string(), z.unknown()), entryId: id, voucherNo: str, grossPay: str, netPay: str,
}), z.object({ paidDate: z.string().optional().or(z.literal('')), voucherDate: z.string().optional().or(z.literal('')) }));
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
register('post attachments/multipart', attachmentOut.omit({ uploadedByName: true }));
register('get attachments/{id}/download', z.string(), undefined, ['inline']);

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
const backupPolicyOut = z.object({
  tenantId: id, enabled: z.boolean(), intervalHours: num, keepCount: num,
  lastRunAt: stamp.nullable(), lastStatus: str.nullable(), lastError: str.nullable(),
  updatedBy: id.nullable(), createdAt: stamp, updatedAt: stamp,
});
register('get backup/policy', backupPolicyOut);
register('post backup/policy', backupPolicyOut, z.object({
  enabled: z.boolean(), intervalHours: num.min(1).max(720), keepCount: num.min(1).max(100),
}).strict());
register('post backup/import', backupOut.omit({ createdByName: true }), z.object({
  content: str.min(2).max(12 * 1024 * 1024), note: str.optional(),
}).strict());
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
  actionType: str, actionConfig: z.record(str, z.unknown()).nullable().optional(),
  enabled: z.boolean(), runCount: num, lastRunAt: stamp.nullable(), createdBy: nullable,
  createdAt: stamp, updatedAt: stamp,
});
register('get automation/rules', z.object({ items: automationRuleOut.array() }));
register('post automation/rules', automationRuleOut, shared.automationRuleCreateSchema);
register('patch automation/rules/{id}', automationRuleOut, shared.automationRuleUpdateSchema);
const automationRunOut = z.object({
  id, tenantId: id, ruleId: nullable, ruleName: str, kind: str, triggerType: nullable, entityType: nullable,
  entityId: nullable, entityNo: nullable, actionType: str, status: str, message: nullable,
  retryCount: num.optional(), attemptNo: num.optional(), eventPayload: z.record(str, z.unknown()).nullable().optional(), createdAt: stamp,
});
register('post automation/rules/dry-run', z.object({
  entityNo: nullable, amount: str,
  items: z.array(z.object({ ruleId: id, ruleName: str, actionType: str, matched: z.boolean(), reason: str })),
}), shared.automationRuleDryRunSchema);
register('get automation/runs', page(automationRunOut).extend({
  stats: z.object({ SUCCESS: num, FAILED: num, SKIPPED: num }),
}), undefined, ['page', 'size', 'kind', 'status', 'ruleId', 'entityNo']);
register('post automation/runs/retry', z.object({ retried: num, succeeded: num, failed: num }), shared.automationRetrySchema);
register('get automation/dead-letters', z.object({ items: z.array(z.record(str, z.unknown())) }), undefined, ['status']);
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
register('post platform/outbox/deliveries/{id}/replay', z.object({ id, status: z.literal('PENDING') }));

const opsLogRow = z.object({
  id, userId: nullable, userName: nullable, requestId: str, level: str, category: str,
  method: nullable, route: nullable, statusCode: num.nullable(), durationMs: num.nullable(),
  message: nullable, occurredAt: stamp,
});
const opsAnomalyRow = z.object({
  id, ruleCode: str, severity: str, title: str, detail: nullable, userId: nullable,
  userName: nullable, requestId: nullable, route: nullable, statusCode: num.nullable(),
  metricValue: num.nullable(), threshold: num.nullable(), acknowledged: z.boolean(),
  acknowledgedAt: nullable, occurredAt: stamp,
});
register('get system/ops/overview', z.object({
  runtime: z.object({
    uptimeSeconds: num, startedAt: stamp, node: str,
    memory: z.object({ rss: num, heapUsed: num, heapTotal: num, external: num }),
    totalRequests: num, processErrors: num, routeCount: num,
    tenantRequests24h: num, tenantErrors24h: num, tenantWarnings24h: num,
    avgDurationMs: num, p95DurationMs: num, requestsLastHour: num,
    errorsLastHour: num, activeUsers24h: num,
  }),
  anomalies: z.object({ open: num, critical: num, warning: num }),
  audit: z.object({ events24h: num, sensitiveEvents24h: num }),
  calls: z.object({
    toolCalls24h: num, toolFailures24h: num, confirmPending24h: num,
    automationRuns24h: num, automationFailures24h: num, aiTaskRuns24h: num, aiTaskFailures24h: num,
  }),
  queues: z.object({
    outboxPending: num, outboxFailed: num, outboxDead: num,
    automationDeadLetters: num, notificationPending: num, notificationFailed: num,
  }),
  jobs: z.object({ enabled: num, lastFailed: num, runs24h: num, activeAiTasks: num, pausedAiTasks: num }),
  security: z.object({ activeApiTokens: num, externalAgentsEnabled: num, lastBackupAt: nullable, lastBackupFile: nullable }),
}));
register('get system/ops/logs', page(opsLogRow), undefined,
  ['page', 'size', 'keyword', 'level', 'category', 'method', 'route', 'status', 'userId', 'requestId', 'from', 'to']);
register('get system/ops/calls', z.object({
  days: num,
  byTool: z.array(z.object({
    name: str, calls: num, failures: num, confirms: num, avgDurationMs: num,
    mcpCalls: num, scheduleCalls: num, failureRate: z.number(),
  })),
  byChannel: z.array(z.object({ channel: str, calls: num, failures: num })),
  byRoute: z.array(z.object({
    route: nullable, method: nullable, calls: num, errors: num, serverErrors: num,
    avgDurationMs: num, maxDurationMs: num, errorRate: z.number(),
  })),
  byAutomation: z.array(z.object({ actionType: str, calls: num, failures: num, failureRate: z.number() })),
  trend: z.array(z.object({ day: str, calls: num, errors: num })),
}), undefined, ['days']);
register('get system/ops/anomalies', page(opsAnomalyRow).extend({ rules: z.record(str) }), undefined,
  ['page', 'size', 'severity', 'ruleCode', 'acknowledged', 'from']);
register('get system/ops/traces/{requestId}', z.object({
  requestId: str, logs: z.array(opsLogRow),
  audits: z.array(z.object({
    id, action: str, resourceType: str, resourceId: nullable,
    payload: z.record(z.unknown()).nullable(), userName: nullable, occurredAt: stamp,
  })),
  toolCalls: z.array(z.object({
    id, toolName: str, status: str, channel: str, durationMs: num, createdAt: stamp,
  })),
  anomalies: z.array(z.object({ id, ruleCode: str, severity: str, title: str, occurredAt: stamp })),
  timeline: z.array(z.object({ kind: str, at: stamp, data: z.record(z.unknown()) })),
}));
register('post system/ops/scan', z.object({ created: str.array(), count: num }));
register('post system/ops/anomalies/{id}/ack', opsAnomalyRow);

const adminTokenRow = z.object({
  id, name: str, tokenPrefix: str, userId: str, userName: str.nullable(),
  loginName: str.nullable(), scopes: str.array().nullable(), legalEntityId: id.nullable(),
  expiresAt: stamp.nullable(), revokedAt: stamp.nullable(), lastUsedAt: stamp.nullable(),
  rateLimitPerMinute: num.nullable(), dailyQuota: num.nullable(), callCount: num,
  createdAt: stamp, neverExpires: z.boolean(),
});
register('get system/admin-tokens/list', z.object({
  items: adminTokenRow.array(),
  stats: z.object({
    active: num, revoked: num, expired: num, neverExpires: num, neverUsed: num,
  }),
}));
register('post system/admin-tokens/{id}/revoke', z.object({ id, revokedAt: stamp }));
register('post system/admin-tokens/revoke-stale', z.object({
  count: num, items: z.array(z.object({ id, name: str })),
}));
register('get system/admin-tokens/{id}/usage', z.object({
  tokenId: id, tokenName: str, callCount: num, days: num,
  totals: z.object({ calls: num, errors: num, avgDurationMs: num }),
  routes: z.array(z.object({ route: str, method: str, statusCode: num, calls: num, avgDurationMs: num })),
}));

const dbCheck = z.object({ name: str, ok: z.boolean(), detail: str });
register('get system/database/status', z.object({
  driver: str, mode: str, configured: z.boolean(),
  serverVersion: str.nullable(), databaseSize: str.nullable(), latencyMs: num.nullable(),
  poolMax: num, connections: z.object({ total: num, active: num, idle: num }).nullable(),
  sessionDriver: str, migrationCount: num, productionReady: z.boolean(),
  pgliteDataDir: str.nullable(), canSwitch: z.boolean(),
}));
register('get system/database/diagnostics', z.object({ checks: dbCheck.array(), ready: z.boolean() }));
register('post system/database/test', z.object({
  ok: z.boolean(), latencyMs: num.nullable(),
  serverVersion: str.nullable(), databaseSize: str.nullable(), error: str.optional(),
}));
register('post system/database/apply', z.object({
  applied: z.boolean(), requiresRestart: z.boolean(), hint: str,
  tested: z.object({ ok: z.boolean(), latencyMs: num.nullable() }),
}));
register('post system/database/backup', z.object({
  id, tenantId: id, fileName: str, size: num, note: str.nullable(),
  tableCounts: z.record(num).nullable(), createdBy: id.nullable(),
  createdByName: str.nullable(), createdAt: stamp,
}));
const capacityOut = z.object({
  limitBytes: num.nullable(), limitSource: str, warnThresholdPct: num,
});
register('get system/database/capacity-policy', capacityOut);
register('put system/database/capacity-policy', capacityOut, z.object({
  limitBytes: num.nullable().optional(), warnThresholdPct: num.min(1).max(100).optional(),
}).strict());
register('get system/database/sizes', capacityOut.extend({
  driver: str, databaseSize: num, relationBytes: num, totalSize: str, backupDirBytes: num,
  remainingBytes: num.nullable(), usagePct: num.nullable(), exceeded: z.boolean(), warning: z.boolean(),
  items: z.array(z.object({
    tableName: str, estimatedRows: num, totalBytes: num, tableBytes: num, indexBytes: num, totalSize: str,
  })),
}), undefined, ['limit']);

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
      const isPublic = key === 'get health' || key === 'post auth/login' || key === 'get auth/demo-hint' || key.startsWith('get auth/sso/')
        || key === 'post auth/sso/saml/acs' || path.startsWith('/api/v1/portal/{token}');
      op.security = isPublic ? [] : [{ nx_sid: [] }, { nxpat_: [] }];
      op.parameters = [...(op.parameters ?? []).filter(p => 'in' in p && p.in === 'header')];
      if (verb !== 'get') op.parameters.push({
        name: 'X-Nexus-CSRF', in: 'header', required: false,
        schema: { type: 'string', enum: ['1'] },
        description: '同源 Cookie 会话写请求必填；使用 Authorization: Bearer nxpat_ 的外部程序免填',
      });
      for (const [, name] of path.matchAll(/\{(\w+)\}/g)) {
        const declared = (op.parameters ?? []).some(p => 'in' in p && p.in === 'path' && p.name === name);
        const schema = name === 'token' || name === 'entity' || name === 'kind' || name === 'provider' || name === 'period' || name === 'version'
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

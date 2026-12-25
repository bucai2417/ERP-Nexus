import type {
  AgentCapabilities, AgentConversation, AgentProposal, AgentQuestion, AgentTurn, SessionUser,
  AutomationActionType, AutomationTriggerType, AutomationRuleCreateInput, AutomationRuleUpdateInput,
  ReorderPolicyCreateInput, ReorderPolicyUpdateInput,
} from '@nexus/shared';
import { openapiClient } from './generated/client';

export class ApiError extends Error {
  status: number;
  code?: string;

  constructor(status: number, message: string, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export async function apiFetch<T>(path: string, options?: RequestInit): Promise<T> {
  const headers = new Headers(options?.headers);
  if (options?.body && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
  headers.set('X-Nexus-CSRF', '1');
  const locale = typeof localStorage !== 'undefined' ? localStorage.getItem('nx_locale') : null;
  if (locale) headers.set('X-Nexus-Locale', locale);
  const res = await fetch(`/api/v1${path}`, {
    ...options,
    credentials: 'include',
    headers,
  });
  if (!res.ok) {
    let body: { message?: string | string[]; code?: string } | null = null;
    try {
      body = await res.json();
    } catch {
      body = null;
    }
    const message = Array.isArray(body?.message)
      ? body.message.join('，')
      : (body?.message ?? `请求失败（HTTP ${res.status}）`);
    throw new ApiError(res.status, message, body?.code);
  }
  return res.json() as Promise<T>;
}

export interface MeResponse {
  user: SessionUser;
}

export const authApi = {
  login: (loginName: string, password: string, totp?: string) =>
    apiFetch<{ ok: boolean }>('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ loginName, password, ...(totp ? { totp } : {}) }),
    }),
  logout: () => apiFetch<{ ok: boolean }>('/auth/logout', { method: 'POST' }),
  me: () => apiFetch<MeResponse>('/auth/me'),
  changePassword: (currentPassword: string, newPassword: string) =>
    apiFetch<{ ok: true }>('/auth/change-password', {
      method: 'POST', body: JSON.stringify({ currentPassword, newPassword }),
    }),
  mfaStatus: () => apiFetch<{ enabled: boolean }>('/auth/mfa/status'),
  mfaSetup: () => apiFetch<{ secret: string; otpauthUrl: string }>('/auth/mfa/setup', { method: 'POST', body: '{}' }),
  mfaEnable: (code: string) =>
    apiFetch<{ enabled: true }>('/auth/mfa/enable', { method: 'POST', body: JSON.stringify({ code }) }),
  mfaDisable: (code: string) =>
    apiFetch<{ enabled: false }>('/auth/mfa/disable', { method: 'POST', body: JSON.stringify({ code }) }),
  switchLegalEntity: (legalEntityId: string | null) =>
    apiFetch<{ user: SessionUser }>('/auth/switch-legal-entity', {
      method: 'POST', body: JSON.stringify({ legalEntityId }),
    }),
};

export interface PagedResult<T> {
  items: T[];
  total: number;
  page: number;
  size: number;
}

export interface LegalEntityItem {
  id: string;
  entityCode: string;
  entityName: string;
  baseCurrency: string;
  countryCode?: string;
  status: string;
}

export interface AccessibleLegalEntityItem {
  id: string | null;
  entityCode: string;
  entityName: string;
  baseCurrency: string | null;
  shared: boolean;
}

export interface OrgUnitItem {
  id: string;
  orgCode: string;
  orgName: string;
  orgType: string;
  parentId: string | null;
  legalEntityId: string | null;
  status: string;
}

export interface UserItem {
  id: string;
  loginName: string;
  displayName: string;
  email: string | null;
  accountStatus: string;
  lastLoginAt: string | null;
  orgUnitId: string | null;
  orgUnitName: string | null;
  defaultLegalEntityId: string | null;
  defaultLegalEntityName: string | null;
  legalEntityIds: string[];
  roles: { id: string; code: string; name: string }[];
}

export interface RoleItem {
  id: string;
  roleCode: string;
  roleName: string;
  scopeType: string;
  isSystem: boolean;
  permissionCount: number;
  userCount: number;
}

function qs(params: Record<string, string | number | undefined>): string {
  const entries = Object.entries(params).filter(([, v]) => v !== undefined && v !== '');
  if (entries.length === 0) return '';
  return `?${entries.map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`).join('&')}`;
}

export const orgApi = {
  legalEntities: () => apiFetch<LegalEntityItem[]>('/org/legal-entities'),
  accessibleLegalEntities: () =>
    apiFetch<{
      currentLegalEntityId: string | null;
      defaultLegalEntityId: string | null;
      items: AccessibleLegalEntityItem[];
    }>('/org/accessible-legal-entities'),
  createLegalEntity: (body: {
    entityCode: string;
    entityName: string;
    baseCurrency: string;
    countryCode?: string;
  }) => apiFetch<LegalEntityItem>('/org/legal-entities', { method: 'POST', body: JSON.stringify(body) }),
  updateLegalEntity: (id: string, body: {
    entityName?: string;
    baseCurrency?: string;
    countryCode?: string;
    status?: 'ACTIVE' | 'DISABLED';
  }) => apiFetch<LegalEntityItem>(`/org/legal-entities/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
  units: (params: { page?: number; size?: number; keyword?: string }) =>
    apiFetch<PagedResult<OrgUnitItem>>(`/org/units${qs(params)}`),
  createUnit: (body: {
    orgCode: string;
    orgName: string;
    orgType: string;
    parentId?: string | null;
    legalEntityId?: string | null;
  }) => apiFetch<OrgUnitItem>('/org/units', { method: 'POST', body: JSON.stringify(body) }),
  updateUnit: (id: string, body: Record<string, unknown>) =>
    apiFetch<OrgUnitItem>(`/org/units/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
};

export const identityApi = {
  users: (params: { page?: number; size?: number; keyword?: string }) =>
    apiFetch<PagedResult<UserItem>>(`/identity/users${qs(params)}`),
  createUser: (body: {
    loginName: string;
    displayName: string;
    email?: string;
    password: string;
    roleIds: string[];
    orgUnitId?: string | null;
    defaultLegalEntityId?: string | null;
    legalEntityIds?: string[];
  }) => apiFetch<{ id: string }>('/identity/users', { method: 'POST', body: JSON.stringify(body) }),
  updateUser: (id: string, body: Record<string, unknown>) =>
    apiFetch<{ ok: true }>(`/identity/users/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
  resetUserPassword: (id: string, newPassword: string) =>
    apiFetch<{ ok: true }>(`/identity/users/${id}/reset-password`, { method: 'POST', body: JSON.stringify({ newPassword }) }),
  roles: () => apiFetch<RoleItem[]>('/identity/roles'),
  permissions: () => apiFetch<PermissionItem[]>('/identity/permissions'),
  rolePermissions: (id: string) =>
    apiFetch<{ role: { id: string; roleCode: string; roleName: string; isSystem: boolean }; permissionIds: string[] }>(
      `/identity/roles/${id}/permissions`,
    ),
  setRolePermissions: (id: string, permissionIds: string[]) =>
    apiFetch<{ ok: true; permissionCount: number }>(`/identity/roles/${id}/permissions`, {
      method: 'PATCH',
      body: JSON.stringify({ permissionIds }),
    }),
  createRole: (body: { roleCode: string; roleName: string; scopeType?: string }) =>
    apiFetch<{ id: string; roleCode: string; roleName: string; scopeType: string; isSystem: boolean }>('/identity/roles', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  updateRole: (id: string, body: { roleName?: string; scopeType?: string }) =>
    apiFetch<{ id: string; roleCode: string; roleName: string; scopeType: string; isSystem: boolean }>(`/identity/roles/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),
  deleteRole: (id: string) => apiFetch<{ ok: true }>(`/identity/roles/${id}`, { method: 'DELETE' }),
};

export interface PermissionItem {
  id: string;
  permissionCode: string;
  permissionName: string;
  moduleCode: string;
}

export interface WorkflowSummary {
  pendingTaskCount: number;
  delegatedTaskCount: number;
  myInstanceTotal: number;
  myInstanceRunning: number;
  myInstanceApproved: number;
  myInstanceRejected: number;
  myInstanceWithdrawn: number;
}

export interface WorkflowNodeDef {
  key: string;
  name: string;
  type: 'APPROVAL' | 'CC';
  mode?: 'ANY' | 'ALL';
  assigneeIds: string[];
  condition?: { field: string; op: string; value: unknown };
}

export interface WorkflowDefinitionItem {
  id: string;
  definitionCode: string;
  definitionName: string;
  businessType: string;
  description: string | null;
  status: string;
  latestVersionNo: number | null;
  latestVersionStatus: string | null;
  publishedVersionNo: number | null;
  createdAt: string;
  updatedAt: string;
}

export interface WorkflowDefinitionVersionItem {
  id: string;
  versionNo: number;
  nodes: WorkflowNodeDef[];
  status: string;
  publishedAt: string | null;
  createdAt: string;
}

export interface WorkflowDefinitionDetail extends WorkflowDefinitionItem {
  versions: WorkflowDefinitionVersionItem[];
}

export interface WorkflowInstanceItem {
  id: string;
  definitionId: string;
  businessType: string;
  businessId: string | null;
  businessNo: string | null;
  title: string;
  initiatorId: string;
  initiatorName: string | null;
  status: string;
  currentNodeKey: string | null;
  currentNodeName: string | null;
  currentStepNo: number;
  startedAt: string;
  completedAt: string | null;
  createdAt: string;
}

export interface WorkflowTaskListItem {
  id: string;
  instanceId: string;
  nodeKey: string;
  nodeName: string;
  stepNo: number;
  status: string;
  createdAt: string;
  assigneeId: string;
  assigneeName: string | null;
  delegatedFrom: string | null;
  delegatedFromName: string | null;
  instance: {
    id: string;
    title: string;
    businessType: string;
    businessNo: string | null;
    status: string;
    initiatorId: string;
    initiatorName: string | null;
    createdAt: string;
  };
}

export interface WorkflowDetailTask {
  id: string;
  instanceId: string;
  nodeKey: string;
  nodeName: string;
  stepNo: number;
  assigneeId: string;
  assigneeName: string | null;
  status: string;
  comment: string | null;
  createdAt: string;
  actedAt: string | null;
}

export interface WorkflowDetailAction {
  id: string;
  instanceId: string;
  taskId: string | null;
  actorId: string;
  actorName: string | null;
  action: string;
  comment: string | null;
  createdAt: string;
}

export interface WorkflowDetail {
  instance: WorkflowInstanceItem & { variables: Record<string, unknown> };
  nodes: WorkflowNodeDef[];
  versionNo: number | null;
  tasks: WorkflowDetailTask[];
  actions: WorkflowDetailAction[];
  ccRecords: { id: string; userId: string; userName: string | null; nodeKey: string | null }[];
}

export interface WorkflowDelegationItem {
  id: string;
  tenantId: string;
  delegatorId: string;
  delegatorName: string | null;
  delegateId: string;
  delegateName: string | null;
  startAt: string;
  endAt: string;
  status: string;
  effective: boolean;
  createdAt: string;
}

export const workflowApi = {
  summary: () => apiFetch<WorkflowSummary>('/workflow/summary'),
  definitions: (params: { page?: number; size?: number; keyword?: string }) =>
    apiFetch<PagedResult<WorkflowDefinitionItem>>(`/workflow/definitions${qs(params)}`),
  definition: (id: string) => apiFetch<WorkflowDefinitionDetail>(`/workflow/definitions/${id}`),
  createDefinition: (body: {
    definitionCode: string;
    definitionName: string;
    businessType: string;
    description?: string;
    nodes: WorkflowNodeDef[];
  }) => apiFetch<WorkflowDefinitionDetail>('/workflow/definitions', { method: 'POST', body: JSON.stringify(body) }),
  updateDefinition: (id: string, body: Record<string, unknown>) =>
    apiFetch<WorkflowDefinitionDetail>(`/workflow/definitions/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
  publishDefinition: (id: string) =>
    apiFetch<WorkflowDefinitionDetail>(`/workflow/definitions/${id}/publish`, {
      method: 'POST',
      body: JSON.stringify({}),
    }),
  submitInstance: (body: {
    definitionId: string;
    title: string;
    businessId?: string;
    businessNo?: string;
    variables?: Record<string, unknown>;
  }) => apiFetch<WorkflowDetail>('/workflow/instances', { method: 'POST', body: JSON.stringify(body) }),
  myInstances: (params: { page?: number; size?: number; status?: string }) =>
    apiFetch<PagedResult<WorkflowInstanceItem>>(`/workflow/instances/my${qs(params)}`),
  instances: (params: { page?: number; size?: number; status?: string; keyword?: string }) =>
    apiFetch<PagedResult<WorkflowInstanceItem>>(`/workflow/instances${qs(params)}`),
  instanceDetail: (id: string) => apiFetch<WorkflowDetail>(`/workflow/instances/${id}`),
  withdrawInstance: (id: string, comment?: string) =>
    apiFetch<WorkflowDetail>(`/workflow/instances/${id}/withdraw`, {
      method: 'POST',
      body: JSON.stringify({ comment }),
    }),
  myTasks: (params: { page?: number; size?: number; status?: string }) =>
    apiFetch<PagedResult<WorkflowTaskListItem>>(`/workflow/tasks/my${qs(params)}`),
  approveTask: (id: string, comment?: string) =>
    apiFetch<WorkflowDetail>(`/workflow/tasks/${id}/approve`, { method: 'POST', body: JSON.stringify({ comment }) }),
  batchApproveTasks: (taskIds: string[], comment?: string) =>
    apiFetch<BatchApproveResult>('/workflow/tasks/batch-approve', { method: 'POST', body: JSON.stringify({ taskIds, comment }) }),
  rejectTask: (id: string, comment?: string) =>
    apiFetch<WorkflowDetail>(`/workflow/tasks/${id}/reject`, { method: 'POST', body: JSON.stringify({ comment }) }),
  delegations: () => apiFetch<{ items: WorkflowDelegationItem[] }>('/workflow/delegations'),
  createDelegation: (body: { delegateId: string; startAt: string; endAt: string }) =>
    apiFetch<WorkflowDelegationItem>('/workflow/delegations', { method: 'POST', body: JSON.stringify(body) }),
  revokeDelegation: (id: string) =>
    apiFetch<WorkflowDelegationItem>(`/workflow/delegations/${id}/revoke`, { method: 'POST', body: '{}' }),
  runEscalations: (timeoutHours?: number) =>
    apiFetch<{ escalated: number; reminded: number; skipped: number }>('/workflow/escalations/run', {
      method: 'POST',
      body: JSON.stringify(timeoutHours ? { timeoutHours } : {}),
    }),
};

export interface CustomerItem {
  id: string;
  customerCode: string;
  customerName: string;
  customerType: string;
  contactName: string | null;
  contactPhone: string | null;
  email: string | null;
  address: string | null;
  taxNo: string | null;
  creditLimit: string;
  currency: string;
  status: string;
  createdAt: string;
  updatedAt: string;
  customValues?: Record<string, unknown>;
}

export interface SupplierItem {
  id: string;
  supplierCode: string;
  supplierName: string;
  supplierType: string;
  contactName: string | null;
  contactPhone: string | null;
  email: string | null;
  address: string | null;
  taxNo: string | null;
  bankName: string | null;
  bankAccount: string | null;
  riskLevel: string;
  status: string;
  createdAt: string;
  updatedAt: string;
  customValues?: Record<string, unknown>;
}

export interface MaterialItem {
  id: string;
  materialCode: string;
  materialName: string;
  materialType: string;
  category: string | null;
  spec: string | null;
  uomCode: string;
  trackingType: string;
  shelfLifeDays: number | null;
  standardPrice: string;
  taxRate: string;
  status: string;
  remark: string | null;
  createdAt: string;
  updatedAt: string;
  customValues?: Record<string, unknown>;
}

export const masterdataApi = {
  customers: (params: { page?: number; size?: number; keyword?: string }) =>
    apiFetch<PagedResult<CustomerItem>>(`/masterdata/customers${qs(params)}`),
  createCustomer: (body: Record<string, unknown>) =>
    apiFetch<CustomerItem>('/masterdata/customers', { method: 'POST', body: JSON.stringify(body) }),
  updateCustomer: (id: string, body: Record<string, unknown>) =>
    apiFetch<CustomerItem>(`/masterdata/customers/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
  suppliers: (params: { page?: number; size?: number; keyword?: string }) =>
    apiFetch<PagedResult<SupplierItem>>(`/masterdata/suppliers${qs(params)}`),
  createSupplier: (body: Record<string, unknown>) =>
    apiFetch<SupplierItem>('/masterdata/suppliers', { method: 'POST', body: JSON.stringify(body) }),
  updateSupplier: (id: string, body: Record<string, unknown>) =>
    apiFetch<SupplierItem>(`/masterdata/suppliers/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
  materials: (params: { page?: number; size?: number; keyword?: string }) =>
    apiFetch<PagedResult<MaterialItem>>(`/masterdata/materials${qs(params)}`),
  createMaterial: (body: Record<string, unknown>) =>
    apiFetch<MaterialItem>('/masterdata/materials', { method: 'POST', body: JSON.stringify(body) }),
  updateMaterial: (id: string, body: Record<string, unknown>) =>
    apiFetch<MaterialItem>(`/masterdata/materials/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
  importItems: (kind: 'customers' | 'suppliers' | 'materials', items: Record<string, unknown>[]) =>
    apiFetch<{ total: number; imported: number; failed: number; errors: { index: number; message: string }[] }>(
      `/masterdata/import/${kind}`,
      { method: 'POST', body: JSON.stringify({ items }) },
    ),
};

export interface SalesOrderListItem {
  id: string;
  documentNo: string;
  customerId: string;
  customerName: string | null;
  businessDate: string;
  currency: string;
  status: string;
  totalAmount: string;
  taxAmount: string;
  workflowInstanceId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface SalesOrderLineItem {
  id: string;
  lineNo: number;
  materialId: string;
  materialCode: string | null;
  materialName: string | null;
  spec: string | null;
  uomCode: string | null;
  quantity: string;
  unitPrice: string;
  taxRate: string;
  amount: string;
  taxAmount: string;
  remark: string | null;
  deliveredQty: string;
  returnedQty: string;
}

export interface ReturnLine {
  id: string;
  lineNo: number;
  quantity: string;
  unitPrice?: string;
  amount?: string;
  taxAmount?: string;
  materialId: string;
  materialCode?: string | null;
  materialName?: string | null;
}

export interface ReturnRecord {
  id: string;
  documentNo: string;
  warehouseId: string;
  returnDate: string;
  reason: string | null;
  totalAmount: string;
  taxAmount: string;
  remark: string | null;
  createdAt: string;
  lines: ReturnLine[];
}

export interface SalesOrderDetail extends SalesOrderListItem {
  version: number;
  remark: string | null;
  lines: SalesOrderLineItem[];
}

export interface QuotationListItem {
  id: string;
  quotationNo: string;
  customerId: string;
  customerName: string | null;
  businessDate: string;
  validUntil: string | null;
  currency: string;
  status: string;
  totalAmount: string;
  taxAmount: string;
  convertedOrderId: string | null;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface QuotationLineItem {
  id: string;
  lineNo: number;
  materialId: string;
  materialCode: string | null;
  materialName: string | null;
  uomCode: string | null;
  quantity: string;
  unitPrice: string;
  taxRate: string;
  amount: string;
  taxAmount: string;
  remark: string | null;
}

export interface QuotationDetail extends QuotationListItem {
  legalEntityId: string | null;
  remark: string | null;
  createdBy: string | null;
  convertedOrderNo: string | null;
  lines: QuotationLineItem[];
}

export interface PurchaseRequisitionListItem {
  id: string;
  requisitionNo: string;
  supplierId: string;
  supplierName: string | null;
  businessDate: string;
  currency: string;
  status: string;
  totalAmount: string;
  taxAmount: string;
  reviewedBy: string | null;
  reviewedAt: string | null;
  reviewNote: string | null;
  convertedOrderId: string | null;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface PurchaseRequisitionLineItem {
  id: string;
  lineNo: number;
  materialId: string;
  materialCode: string | null;
  materialName: string | null;
  uomCode: string | null;
  quantity: string;
  unitPrice: string;
  taxRate: string;
  amount: string;
  taxAmount: string;
  remark: string | null;
}

export interface PurchaseRequisitionDetail extends PurchaseRequisitionListItem {
  legalEntityId: string | null;
  remark: string | null;
  createdBy: string | null;
  convertedOrderNo: string | null;
  lines: PurchaseRequisitionLineItem[];
}

export interface OrderBatchResult {
  total: number;
  succeeded: number;
  failed: number;
  items: { id: string; ok: boolean; documentNo?: string; status?: string; message?: string }[];
}

export type OrderBatchAction = 'submit' | 'cancel';

export const salesApi = {
  orders: (params: { page?: number; size?: number; keyword?: string; status?: string; sort?: string; order?: 'asc' | 'desc' }) =>
    apiFetch<PagedResult<SalesOrderListItem>>(`/sales/orders${qs(params)}`),
  quotations: (params: { page?: number; size?: number; keyword?: string; status?: string }) =>
    apiFetch<PagedResult<QuotationListItem>>(`/sales/quotations${qs(params)}`),
  quotation: (id: string) => apiFetch<QuotationDetail>(`/sales/quotations/${id}`),
  createQuotation: (body: Record<string, unknown>) =>
    apiFetch<QuotationDetail>('/sales/quotations', { method: 'POST', body: JSON.stringify(body) }),
  updateQuotation: (id: string, body: Record<string, unknown>) =>
    apiFetch<QuotationDetail>(`/sales/quotations/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
  sendQuotation: (id: string) =>
    apiFetch<QuotationDetail>(`/sales/quotations/${id}/send`, { method: 'POST', body: '{}' }),
  acceptQuotation: (id: string) =>
    apiFetch<QuotationDetail>(`/sales/quotations/${id}/accept`, { method: 'POST', body: '{}' }),
  cancelQuotation: (id: string) =>
    apiFetch<QuotationDetail>(`/sales/quotations/${id}/cancel`, { method: 'POST', body: '{}' }),
  order: (id: string) => apiFetch<SalesOrderDetail>(`/sales/orders/${id}`),
  createOrder: (body: Record<string, unknown>) =>
    apiFetch<SalesOrderDetail>('/sales/orders', { method: 'POST', body: JSON.stringify(body) }),
  updateOrder: (id: string, body: Record<string, unknown>) =>
    apiFetch<SalesOrderDetail>(`/sales/orders/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
  submitOrder: (id: string) => apiFetch<SalesOrderDetail>(`/sales/orders/${id}/submit`, { method: 'POST', body: '{}' }),
  cancelOrder: (id: string) => apiFetch<SalesOrderDetail>(`/sales/orders/${id}/cancel`, { method: 'POST', body: '{}' }),
  batchAction: (body: { ids: string[]; action: OrderBatchAction }) =>
    apiFetch<OrderBatchResult>('/sales/orders/batch-action', { method: 'POST', body: JSON.stringify(body) }),
  completeOrder: (id: string) =>
    apiFetch<SalesOrderDetail>(`/sales/orders/${id}/complete`, { method: 'POST', body: '{}' }),
  deliveries: (id: string) => apiFetch<FulfillmentRecord[]>(`/sales/orders/${id}/deliveries`),
  deliver: (id: string, body: Record<string, unknown>) =>
    apiFetch<{ delivery: FulfillmentRecord; orderStatus: string }>(`/sales/orders/${id}/deliveries`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  returns: (id: string) => apiFetch<ReturnRecord[]>(`/sales/orders/${id}/returns`),
  createReturn: (id: string, body: Record<string, unknown>) =>
    apiFetch<ReturnRecord>(`/sales/orders/${id}/returns`, { method: 'POST', body: JSON.stringify(body) }),
};

export interface FulfillmentLine {
  id: string;
  lineNo: number;
  quantity: string;
  materialId: string;
  materialCode?: string | null;
  materialName?: string | null;
}

export interface FulfillmentRecord {
  id: string;
  documentNo: string;
  warehouseId: string;
  receiptDate?: string;
  deliveryDate?: string;
  remark: string | null;
  createdAt: string;
  lines: FulfillmentLine[];
}

export interface PurchaseOrderListItem {
  id: string;
  documentNo: string;
  supplierId: string;
  supplierName: string | null;
  businessDate: string;
  currency: string;
  status: string;
  totalAmount: string;
  taxAmount: string;
  workflowInstanceId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface PurchaseOrderLineItem {
  id: string;
  lineNo: number;
  materialId: string;
  materialCode: string | null;
  materialName: string | null;
  spec: string | null;
  uomCode: string | null;
  quantity: string;
  unitPrice: string;
  taxRate: string;
  amount: string;
  taxAmount: string;
  remark: string | null;
  receivedQty: string;
  returnedQty: string;
}

export interface PurchaseOrderDetail extends PurchaseOrderListItem {
  version: number;
  remark: string | null;
  lines: PurchaseOrderLineItem[];
}

export const purchaseApi = {
  orders: (params: { page?: number; size?: number; keyword?: string; status?: string; sort?: string; order?: 'asc' | 'desc' }) =>
    apiFetch<PagedResult<PurchaseOrderListItem>>(`/purchase/orders${qs(params)}`),
  order: (id: string) => apiFetch<PurchaseOrderDetail>(`/purchase/orders/${id}`),
  createOrder: (body: Record<string, unknown>) =>
    apiFetch<PurchaseOrderDetail>('/purchase/orders', { method: 'POST', body: JSON.stringify(body) }),
  updateOrder: (id: string, body: Record<string, unknown>) =>
    apiFetch<PurchaseOrderDetail>(`/purchase/orders/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
  submitOrder: (id: string) => apiFetch<PurchaseOrderDetail>(`/purchase/orders/${id}/submit`, { method: 'POST', body: '{}' }),
  cancelOrder: (id: string) => apiFetch<PurchaseOrderDetail>(`/purchase/orders/${id}/cancel`, { method: 'POST', body: '{}' }),
  batchAction: (body: { ids: string[]; action: OrderBatchAction }) =>
    apiFetch<OrderBatchResult>('/purchase/orders/batch-action', { method: 'POST', body: JSON.stringify(body) }),
  requisitions: (params: { page?: number; size?: number; keyword?: string; status?: string }) =>
    apiFetch<PagedResult<PurchaseRequisitionListItem>>(`/purchase/requisitions${qs(params)}`),
  requisition: (id: string) => apiFetch<PurchaseRequisitionDetail>(`/purchase/requisitions/${id}`),
  createRequisition: (body: Record<string, unknown>) =>
    apiFetch<PurchaseRequisitionDetail>('/purchase/requisitions', { method: 'POST', body: JSON.stringify(body) }),
  updateRequisition: (id: string, body: Record<string, unknown>) =>
    apiFetch<PurchaseRequisitionDetail>(`/purchase/requisitions/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
  submitRequisition: (id: string) =>
    apiFetch<PurchaseRequisitionDetail>(`/purchase/requisitions/${id}/submit`, { method: 'POST', body: '{}' }),
  approveRequisition: (id: string, reason = '') =>
    apiFetch<PurchaseRequisitionDetail>(`/purchase/requisitions/${id}/approve`, { method: 'POST', body: JSON.stringify({ reason }) }),
  rejectRequisition: (id: string, reason: string) =>
    apiFetch<PurchaseRequisitionDetail>(`/purchase/requisitions/${id}/reject`, { method: 'POST', body: JSON.stringify({ reason }) }),
  cancelRequisition: (id: string) =>
    apiFetch<PurchaseRequisitionDetail>(`/purchase/requisitions/${id}/cancel`, { method: 'POST', body: '{}' }),
  convertRequisition: (id: string) =>
    apiFetch<PurchaseRequisitionDetail>(`/purchase/requisitions/${id}/convert`, { method: 'POST', body: '{}' }),
  receipts: (id: string) => apiFetch<FulfillmentRecord[]>(`/purchase/orders/${id}/receipts`),
  receive: (id: string, body: Record<string, unknown>) =>
    apiFetch<{ receipt: FulfillmentRecord; orderStatus: string }>(`/purchase/orders/${id}/receipts`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  returns: (id: string) => apiFetch<ReturnRecord[]>(`/purchase/orders/${id}/returns`),
  createReturn: (id: string, body: Record<string, unknown>) =>
    apiFetch<ReturnRecord>(`/purchase/orders/${id}/returns`, { method: 'POST', body: JSON.stringify(body) }),
};

export interface WarehouseItem {
  id: string;
  warehouseCode: string;
  warehouseName: string;
  address: string | null;
  managerName: string | null;
  status: string;
}

export interface InventoryBalanceItem {
  id: string;
  warehouseId: string;
  warehouseCode: string | null;
  warehouseName: string | null;
  materialId: string;
  materialCode: string | null;
  materialName: string | null;
  uomCode: string | null;
  qty: string;
  reservedQty: string;
  updatedAt: string;
}

export interface InventoryTransactionItem {
  id: string;
  warehouseId: string;
  warehouseName: string | null;
  materialId: string;
  materialCode: string | null;
  materialName: string | null;
  businessType: string;
  direction: string;
  quantity: string;
  unitCost: string | null;
  businessDate: string;
  remark: string | null;
  createdAt: string;
}

export interface InventorySummary {
  warehouseCount: number;
  balanceCount: number;
  transactionCount: number;
  lowStockCount: number;
  quantityByUnit: { unit: string; quantity: string }[];
}

export interface StockCountListItem {
  id: string;
  documentNo: string;
  warehouseId: string;
  warehouseName: string | null;
  countDate: string;
  remark: string | null;
  status: string;
  createdBy: string | null;
  reviewedBy: string | null;
  reviewedAt: string | null;
  reviewNote: string | null;
  version: number;
  createdAt: string;
  lineCount: number;
}

export interface StockCountLineItem {
  id: string;
  lineNo: number;
  materialId: string;
  materialCode: string | null;
  materialName: string | null;
  uomCode: string | null;
  systemQty: string;
  countedQty: string;
  diffQty: string;
}

export interface StockCountDetail extends StockCountListItem {
  lines: StockCountLineItem[];
}

export const inventoryApi = {
  summary: () => apiFetch<InventorySummary>('/inventory/summary'),
  warehouses: (params: { page?: number; size?: number; keyword?: string }) =>
    apiFetch<PagedResult<WarehouseItem>>(`/inventory/warehouses${qs(params)}`),
  createWarehouse: (body: Record<string, unknown>) =>
    apiFetch<WarehouseItem>('/inventory/warehouses', { method: 'POST', body: JSON.stringify(body) }),
  balances: (params: { page?: number; size?: number; keyword?: string; warehouseId?: string }) =>
    apiFetch<PagedResult<InventoryBalanceItem>>(`/inventory/balances${qs(params)}`),
  transactions: (params: { page?: number; size?: number; warehouseId?: string; materialId?: string }) =>
    apiFetch<PagedResult<InventoryTransactionItem>>(`/inventory/transactions${qs(params)}`),
  createMovement: (body: Record<string, unknown>, idempotencyKey: string) =>
    apiFetch<{ transaction: { id: string; direction: string; quantity: string }; balance: { id: string; qty: string } }>('/inventory/movements', {
      method: 'POST',
      headers: { 'Idempotency-Key': idempotencyKey },
      body: JSON.stringify(body),
    }),
  createTransfer: (body: Record<string, unknown>) =>
    apiFetch<{ id: string; documentNo: string }>('/inventory/transfers', { method: 'POST', body: JSON.stringify(body) }),
  stockCounts: (params: { page?: number; size?: number; keyword?: string; status?: string; warehouseId?: string }) =>
    apiFetch<PagedResult<StockCountListItem>>(`/inventory/counts${qs(params)}`),
  stockCount: (id: string) => apiFetch<StockCountDetail>(`/inventory/counts/${id}`),
  createStockCount: (body: Record<string, unknown>) =>
    apiFetch<StockCountDetail>('/inventory/counts', { method: 'POST', body: JSON.stringify(body) }),
  approveStockCount: (id: string, reason = '') =>
    apiFetch<StockCountDetail>(`/inventory/counts/${id}/approve`, { method: 'POST', body: JSON.stringify({ reason }) }),
  rejectStockCount: (id: string, reason: string) =>
    apiFetch<StockCountDetail>(`/inventory/counts/${id}/reject`, { method: 'POST', body: JSON.stringify({ reason }) }),
  batches: (params: { page?: number; size?: number; keyword?: string; warehouseId?: string; materialId?: string }) =>
    apiFetch<PagedResult<InventoryBatchItem>>(`/inventory/batches${qs(params)}`),
  valuation: () => apiFetch<InventoryValuation>('/inventory/valuation'),
  traceBatch: (batchNo: string) => apiFetch<BatchTraceResult>(`/inventory/trace${qs({ batchNo })}`),
  createOpening: (body: Record<string, unknown>) =>
    apiFetch<{ count: number }>('/inventory/opening', { method: 'POST', body: JSON.stringify(body) }),
};

export interface BatchTraceEvent {
  id: string;
  createdAt: string;
  businessDate: string;
  businessType: string;
  direction: string;
  quantity: string;
  warehouseId: string;
  warehouseName: string | null;
  materialId: string;
  materialCode: string | null;
  materialName: string | null;
  sourceType: string | null;
  sourceId: string | null;
  remark: string | null;
  sourceNo: string | null;
  orderId: string | null;
  orderNo: string | null;
  partyName: string | null;
}

export interface BatchTraceStock {
  warehouseId: string;
  warehouseName: string | null;
  materialId: string;
  materialCode: string | null;
  materialName: string | null;
  quantity: string;
  expiryDate: string | null;
}

export interface BatchTraceResult {
  batchNo: string;
  inbound: string;
  outbound: string;
  stock: BatchTraceStock[];
  events: BatchTraceEvent[];
}

export interface InventoryBatchItem {
  id: string;
  warehouseId: string;
  warehouseName: string | null;
  materialId: string;
  materialCode: string | null;
  materialName: string | null;
  uomCode: string | null;
  batchNo: string;
  expiryDate: string | null;
  quantity: string;
  updatedAt: string;
}

export interface InventoryValuationItem {
  id: string;
  warehouseId: string;
  warehouseName: string | null;
  materialId: string;
  materialCode: string | null;
  materialName: string | null;
  uomCode: string | null;
  qty: string;
  avgCost: string;
  value: string;
}

export interface InventoryValuation {
  items: InventoryValuationItem[];
  totalValue: string;
}

export const aiApi = {
  capabilities: async () => {
    const { data, error, response } = await openapiClient.GET('/api/v1/ai/capabilities');
    if (!data) {
      throw new ApiError(
        response.status,
        (error as { message?: string } | undefined)?.message ?? `请求失败（HTTP ${response.status}）`,
      );
    }
    return data as AgentCapabilities;
  },
  conversations: (params: { page?: number; size?: number }) =>
    apiFetch<PagedResult<AgentConversation>>(`/ai/conversations${qs(params)}`),
  renameConversation: (id: string, title: string) =>
    apiFetch<AgentConversation>(`/ai/conversations/${id}`, { method: 'PATCH', body: JSON.stringify({ title }) }),
  deleteConversation: (id: string) =>
    apiFetch<{ ok: boolean }>(`/ai/conversations/${id}/delete`, { method: 'POST', body: '{}' }),
  runEvents: (runId: string, afterSeq = 0) =>
    apiFetch<{ runId: string; items: { seq: number; event: string; data: Record<string, unknown> }[] }>(`/ai/runs/${runId}/events${qs({ afterSeq })}`),
  history: (id: string, params: { page?: number; size?: number }) =>
    apiFetch<PagedResult<AgentTurn>>(`/ai/conversations/${id}${qs(params)}`),
  ask: (body: AgentQuestion) => apiFetch<AgentTurn>('/ai/questions', { method: 'POST', body: JSON.stringify(body) }),
  confirm: (id: string) => apiFetch<AgentProposal>(`/ai/proposals/${id}/confirm`, { method: 'POST', body: '{}' }),
  cancel: (id: string) => apiFetch<AgentProposal>(`/ai/proposals/${id}/cancel`, { method: 'POST', body: '{}' }),
  tools: () => apiFetch<{ modelAvailable: boolean; tenantWhitelisted: boolean; tools: AgentCatalogTool[] }>('/ai/tools'),
  config: () => apiFetch<AiConfigView>('/ai/config'),
  updateProvider: (body: Record<string, unknown>) =>
    apiFetch<{ ok: boolean; hasSecrets: boolean; configuredSecrets: string[] }>('/ai/config/provider', { method: 'PATCH', body: JSON.stringify(body) }),
  updateAgent: (body: Record<string, unknown>) =>
    apiFetch<{ ok: boolean }>('/ai/config/agent', { method: 'PATCH', body: JSON.stringify(body) }),
  updatePolicy: (body: Record<string, unknown>) =>
    apiFetch<{ ok: boolean }>('/ai/config/policies', { method: 'PATCH', body: JSON.stringify(body) }),
  testProvider: () => apiFetch<{ ok: boolean; status: string }>('/ai/config/test', { method: 'POST', body: '{}' }),
  preferences: () => apiFetch<{ model: string | null; maxSteps: number | null; streaming: boolean }>('/ai/preferences'),
  updatePreferences: (body: Record<string, unknown>) =>
    apiFetch<{ model: string | null; maxSteps: number | null; streaming: boolean }>('/ai/preferences', { method: 'PATCH', body: JSON.stringify(body) }),
  resumeRun: (runId: string, body: { decision: 'approve' | 'reject'; confirmKey: string }) =>
    apiFetch<{ status: string; runId: string; turn?: AgentTurn; pendingConfirm?: unknown }>(`/ai/runs/${runId}/resume`, { method: 'POST', body: JSON.stringify(body) }),
  knowledgeDocs: (params: { page?: number; size?: number } = {}) =>
    apiFetch<PagedResult<{ id: string; title: string; category: string; enabled: boolean; updatedAt: string; chunks: number }>>(`/ai/knowledge${qs(params)}`),
  createKnowledgeDoc: (body: { title: string; category: string; content: string; enabled?: boolean }) =>
    apiFetch<{ id: string; chunks: number }>('/ai/knowledge', { method: 'POST', body: JSON.stringify(body) }),
  updateKnowledgeDoc: (id: string, body: Record<string, unknown>) =>
    apiFetch<{ id: string; chunks: number | null }>(`/ai/knowledge/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
  deleteKnowledgeDoc: (id: string) =>
    apiFetch<{ ok: boolean }>(`/ai/knowledge/${id}`, { method: 'DELETE' }),
  searchKnowledge: (q: string, limit = 5) =>
    apiFetch<{ docId: string; title: string; category: string; chunkIndex: number; content: string; score: number }[]>(`/ai/knowledge/search${qs({ q, limit })}`),
  streamAsk: async (
    body: AgentQuestion,
    onEvent: (event: string, data: Record<string, unknown>) => void,
    signal?: AbortSignal,
    lastEventId?: number,
  ): Promise<void> => {
    const response = await fetch('/api/v1/ai/stream', {
      method: 'POST',
      credentials: 'same-origin',
      headers: {
        'content-type': 'application/json',
        'x-nexus-csrf': '1',
        ...(lastEventId ? { 'last-event-id': String(lastEventId) } : {}),
      },
      body: JSON.stringify(body),
      signal,
    });
    if (!response.ok || !response.body) throw new ApiError(response.status, `请求失败（HTTP ${response.status}）`);
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let index: number;
      while ((index = buffer.indexOf('\n\n')) >= 0) {
        const chunk = buffer.slice(0, index);
        buffer = buffer.slice(index + 2);
        const eventLine = chunk.split('\n').find(l => l.startsWith('event: '));
        const dataLine = chunk.split('\n').find(l => l.startsWith('data: '));
        if (eventLine && dataLine) {
          try { onEvent(eventLine.slice(7), JSON.parse(dataLine.slice(6))); } catch { /* 忽略非法分片 */ }
        }
      }
    }
  },
};

export interface AgentCatalogTool {
  name: string;
  title: string;
  description: string;
  source: 'explicit' | 'openapi';
  risk: 'safe' | 'write' | 'danger';
  tags: string[];
  requiredPermissions: string[];
  needsConfirm: boolean;
  enabled: boolean;
  requireConfirm: boolean;
}

export interface AiConfigView {
  provider: {
    baseUrl: string; model: string; temperature: string; maxTokens: number; enabled: boolean;
    configuredSecrets: string[]; hasSecrets: boolean; lastTestAt: string | null;
    lastTestStatus: string | null; envFallback: boolean;
  };
  agent: { systemPrompt: string | null; maxSteps: number; dailyTokenLimit: number; autoApproveDanger: boolean };
  policies: { toolName: string; enabled: boolean; requireConfirm: boolean }[];
  tenantWhitelisted: boolean;
  modelReady: boolean;
  blockers: string[];
}

export interface OrderMetricData {
  count: number;
  drafts: number;
  pending: number;
  approved: number;
  month: string;
  amounts: { month: string; currency: string; total: string }[];
}

export interface TaxReport {
  outputVat: string;
  inputVat: string;
  payable: string;
  credit: string;
  monthly: { month: string; outputVat: string; inputVat: string; payable: string }[];
}

export interface MrpItem {
  materialId: string;
  materialCode: string | null;
  materialName: string | null;
  uomCode: string | null;
  standardPrice: string;
  demand: string;
  available: string;
  inTransit: string;
  shortage: string;
  suggestedPurchase: string;
}

export const reportsApi = {
  orders: () =>
    apiFetch<{ sales: OrderMetricData | null; purchase: OrderMetricData | null }>('/reports/orders'),
  tax: () => apiFetch<TaxReport>('/reports/tax'),
  threeWayMatch: () => apiFetch<ThreeWayMatchResult>('/reports/three-way-match'),
};

export interface ThreeWayMatchItem {
  id: string;
  documentNo: string;
  supplierName: string | null;
  businessDate: string;
  currency: string;
  orderStatus: string;
  orderAmount: string;
  receivedAmount: string;
  invoicedAmount: string;
  invoiceCount: number;
  receiptVariance: string;
  invoiceVariance: string;
  status: 'MATCHED' | 'RECEIPT_PENDING' | 'RECEIPT_OVER' | 'INVOICE_PENDING' | 'INVOICE_VARIANCE';
}

export interface ThreeWayMatchResult {
  generatedAt: string;
  total: number;
  matched: number;
  exceptionCount: number;
  tolerance: string;
  items: ThreeWayMatchItem[];
}

export interface BiTrendPoint {
  month: string;
  amount: string;
}

export interface BiStatusCount {
  status: string;
  count: number;
}

export interface BiRankRow {
  name: string;
  amount: string;
  orders: number;
}

export interface BiInventoryOverview {
  totalValue: string;
  warehouseValues: { warehouseName: string; value: string; qty: string }[];
  lowStock: {
    warehouseName: string | null;
    materialCode: string | null;
    materialName: string | null;
    qty: string;
    reservedQty: string;
    available: string;
  }[];
  summary: {
    warehouseCount: number;
    balanceCount: number;
    transactionCount: number;
    lowStockCount: number;
    quantityByUnit: { unit: string; quantity: string }[];
  };
}

export interface BiFinanceOverview extends FinanceSummary {
  receivablesAging: { bucket: string; amount: string }[];
  payablesAging: { bucket: string; amount: string }[];
}

export interface BiOverview {
  generatedAt: string;
  period: { from: string; to: string; months: string[] };
  sales: { trend: BiTrendPoint[]; statusCounts: BiStatusCount[]; topCustomers: BiRankRow[] } | null;
  purchase: { trend: BiTrendPoint[]; statusCounts: BiStatusCount[]; topSuppliers: BiRankRow[] } | null;
  finance: BiFinanceOverview | null;
  inventory: BiInventoryOverview | null;
}

export const biApi = {
  overview: () => apiFetch<BiOverview>('/bi/overview'),
};

export const planningApi = {
  mrp: () => apiFetch<{ items: MrpItem[]; shortageItems: number }>('/manufacturing/mrp'),
};

export interface FinanceSummary {
  receivableTotal: string;
  receivedTotal: string;
  receivableOutstanding: string;
  payableTotal: string;
  paidTotal: string;
  payableOutstanding: string;
  collectionRate: string;
  mixedCurrency: boolean;
}

export interface FinanceLedgerItem {
  id: string;
  documentNo: string;
  partyName: string | null;
  businessDate: string;
  currency: string;
  status: string;
  totalAmount: string;
  paidAmount: string;
  outstandingAmount: string;
  paymentStatus: 'UNPAID' | 'PARTIAL' | 'PAID';
}

export interface FinancePaymentItem {
  id: string;
  paymentNo: string;
  direction: 'RECEIPT' | 'PAYMENT';
  sourceType: 'SALES_ORDER' | 'PURCHASE_ORDER';
  sourceId: string;
  sourceNo: string;
  counterpartyName: string | null;
  amount: string;
  paymentDate: string;
  method: string;
  remark: string | null;
  status: 'PENDING_APPROVAL' | 'APPROVED' | 'REJECTED';
  reviewedBy: string | null;
  reviewedAt: string | null;
  reviewNote: string | null;
  version: number;
  createdBy: string | null;
  createdAt: string;
}

export const financeApi = {
  summary: () => apiFetch<FinanceSummary>('/finance/summary'),
  receivables: (params: { page?: number; size?: number; keyword?: string }) =>
    apiFetch<PagedResult<FinanceLedgerItem>>(`/finance/receivables${qs(params)}`),
  payables: (params: { page?: number; size?: number; keyword?: string }) =>
    apiFetch<PagedResult<FinanceLedgerItem>>(`/finance/payables${qs(params)}`),
  payments: (params: { page?: number; size?: number; direction?: string }) =>
    apiFetch<PagedResult<FinancePaymentItem>>(`/finance/payments${qs(params)}`),
  createPayment: (body: Record<string, unknown>) =>
    apiFetch<FinancePaymentItem & { outstandingAfter: string }>('/finance/payments', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  approvePayment: (id: string, reason = '') =>
    apiFetch<FinancePaymentItem & { outstandingAfter: string }>(`/finance/payments/${id}/approve`, {
      method: 'POST',
      body: JSON.stringify({ reason }),
    }),
  rejectPayment: (id: string, reason: string) =>
    apiFetch<FinancePaymentItem>(`/finance/payments/${id}/reject`, {
      method: 'POST',
      body: JSON.stringify({ reason }),
    }),
  accounts: () => apiFetch<LedgerAccountItem[]>('/finance/accounts'),
  createAccount: (body: Record<string, unknown>) =>
    apiFetch<LedgerAccountItem>('/finance/accounts', { method: 'POST', body: JSON.stringify(body) }),
  journalEntries: (params: { page?: number; size?: number; keyword?: string; sourceType?: string; status?: string }) =>
    apiFetch<PagedResult<JournalEntryItem>>(`/finance/journal-entries${qs(params)}`),
  journalEntry: (id: string) => apiFetch<JournalEntryDetail>(`/finance/journal-entries/${id}`),
  createJournalEntry: (body: Record<string, unknown>) =>
    apiFetch<JournalEntryDetail>('/finance/journal-entries', { method: 'POST', body: JSON.stringify(body) }),
  reverseJournal: (id: string, body: { voucherDate: string; reason: string }) =>
    apiFetch<JournalEntryDetail>(`/finance/journal-entries/${id}/reverse`, { method: 'POST', body: JSON.stringify(body) }),
  postJournalEntry: (id: string) =>
    apiFetch<JournalEntryDetail>(`/finance/journal-entries/${id}/post`, { method: 'POST', body: '{}' }),
  deleteJournalDraft: (id: string) =>
    apiFetch<{ ok: true }>(`/finance/journal-entries/${id}`, { method: 'DELETE' }),
  periods: (year: number) => apiFetch<{ year: number; items: AccountingPeriodItem[] }>(`/finance/periods${qs({ year })}`),
  closePeriod: (period: string, reason: string) =>
    apiFetch<AccountingPeriodItem>(`/finance/periods/${period}/close`, { method: 'POST', body: JSON.stringify({ reason }) }),
  reopenPeriod: (period: string, reason: string) =>
    apiFetch<AccountingPeriodItem>(`/finance/periods/${period}/reopen`, { method: 'POST', body: JSON.stringify({ reason }) }),
  carryForward: (period: string) =>
    apiFetch<CarryForwardResult>(`/finance/periods/${period}/carry-forward`, { method: 'POST', body: '{}' }),
  reverseCarryForward: (period: string, reason: string) =>
    apiFetch<{ period: string; reversalId: string; voucherNo: string }>(`/finance/periods/${period}/carry-forward/reverse`, {
      method: 'POST',
      body: JSON.stringify({ reason }),
    }),
  yearClosing: (year: number) =>
    apiFetch<{ year: string; closed: boolean; entryId: string | null; netProfit: string | null }>(`/finance/years/${year}`),
  closeYear: (year: number) =>
    apiFetch<{ year: string; entryId: string; voucherNo: string; netProfit: string }>(`/finance/years/${year}/close`, { method: 'POST', body: '{}' }),
  reverseYearClose: (year: number, reason: string) =>
    apiFetch<{ year: string; reversalId: string; voucherNo: string }>(`/finance/years/${year}/close/reverse`, {
      method: 'POST',
      body: JSON.stringify({ reason }),
    }),
  trialBalance: (period?: string) => apiFetch<TrialBalanceResult>(`/finance/trial-balance${qs({ period })}`),
  balanceSheet: (period?: string) => apiFetch<BalanceSheetResult>(`/finance/reports/balance-sheet${qs({ period })}`),
  incomeStatement: (period?: string) => apiFetch<IncomeStatementResult>(`/finance/reports/income-statement${qs({ period })}`),
  cashFlow: (period?: string) => apiFetch<CashFlowResult>(`/finance/reports/cash-flow${qs({ period })}`),
  consolidationReport: (period: string) => apiFetch<ConsolidationReport>(`/finance/consolidation/report${qs({ period })}`),
  consolidationIntercompany: (period: string) =>
    apiFetch<ConsolidationIntercompanyResult>(`/finance/consolidation/intercompany${qs({ period })}`),
  consolidationCashFlow: (period: string) =>
    apiFetch<ConsolidationCashFlowResult>(`/finance/consolidation/cash-flow${qs({ period })}`),
  consolidationEliminations: (period?: string) =>
    apiFetch<ConsolidationEliminationItem[]>(`/finance/consolidation/eliminations${qs({ period })}`),
  createConsolidationElimination: (body: Record<string, unknown>) =>
    apiFetch<ConsolidationEliminationItem>('/finance/consolidation/eliminations', { method: 'POST', body: JSON.stringify(body) }),
  deleteConsolidationElimination: (id: string) =>
    apiFetch<{ ok: true }>(`/finance/consolidation/eliminations/${id}`, { method: 'DELETE' }),
  invoices: (params: { page?: number; size?: number; keyword?: string; invoiceType?: string }) =>
    apiFetch<PagedResult<InvoiceItem>>(`/finance/invoices${qs(params)}`),
  createInvoice: (body: Record<string, unknown>) =>
    apiFetch<InvoiceItem>('/finance/invoices', { method: 'POST', body: JSON.stringify(body) }),
  voidInvoice: (id: string) =>
    apiFetch<InvoiceItem>(`/finance/invoices/${id}/void`, { method: 'POST', body: '{}' }),
};

export interface LedgerAccountItem {
  id: string;
  accountCode: string;
  accountName: string;
  accountType: string;
  status: string;
}

export interface AccountingPeriodItem {
  period: string;
  status: 'OPEN' | 'CLOSED';
  reason: string | null;
  closedAt: string | null;
  closedBy: string | null;
  reopenedAt: string | null;
  reopenedBy: string | null;
  entryCount: number;
  totalDebit: string;
  totalCredit: string;
  carriedForward: boolean;
  closingEntryId: string | null;
  netProfit: string | null;
}

export interface CarryForwardResult {
  period: string;
  entryId: string;
  voucherNo: string;
  totalRevenue: string;
  totalExpense: string;
  netProfit: string;
}

export interface JournalEntryItem {
  id: string;
  voucherNo: string;
  voucherDate: string;
  description: string;
  sourceType: string | null;
  sourceNo: string | null;
  reversalOfId: string | null;
  reversalReason: string | null;
  reversedAt: string | null;
  reversedBy: string | null;
  reviewedAt: string | null;
  reviewedBy: string | null;
  createdBy: string | null;
  counterpartyLegalEntityId?: string | null;
  status: string;
  totalDebit: string;
  totalCredit: string;
  createdAt: string;
}

export interface JournalLineItem {
  id: string;
  lineNo: number;
  accountId: string;
  accountCode: string | null;
  accountName: string | null;
  summary: string | null;
  debit: string;
  credit: string;
}

export interface JournalEntryDetail extends JournalEntryItem {
  lines: JournalLineItem[];
  original: { id: string; voucherNo: string } | null;
  reversal: { id: string; voucherNo: string } | null;
  counterparty: { id: string; entityCode: string; entityName: string } | null;
}

export interface TrialBalanceItem {
  accountId: string;
  accountCode: string;
  accountName: string;
  accountType: string;
  debit: string;
  credit: string;
  openingBalance: string;
  balance: string;
}

export interface TrialBalanceResult {
  items: TrialBalanceItem[];
  totalDebit: string;
  totalCredit: string;
}

export interface StatementLine {
  accountId: string;
  accountCode: string;
  accountName: string;
  amount: string;
}

export interface BalanceSheetResult {
  period: string | null;
  asOfDate: string | null;
  assets: StatementLine[];
  totalAssets: string;
  liabilities: StatementLine[];
  totalLiabilities: string;
  equity: StatementLine[];
  unclosedProfit: string;
  totalEquity: string;
  totalLiabilitiesAndEquity: string;
  balanced: boolean;
}

export interface IncomeStatementResult {
  period: string | null;
  revenue: StatementLine[];
  totalRevenue: string;
  expense: StatementLine[];
  totalExpense: string;
  netProfit: string;
}

export interface CashFlowResult {
  period: string | null;
  asOfDate: string | null;
  operating: StatementLine[];
  totalOperating: string;
  investing: StatementLine[];
  totalInvesting: string;
  financing: StatementLine[];
  totalFinancing: string;
  netCashFlow: string;
  openingCash: string;
  endingCash: string;
  reconciled: boolean;
}

export interface ConsolidationStatementLine {
  accountCode: string;
  accountName: string;
  amount: string;
}

export interface ConsolidationEntitySummary {
  legalEntityId: string;
  entityCode: string;
  entityName: string;
  baseCurrency: string;
  totalAssets: string;
  totalLiabilities: string;
  totalEquity: string;
  totalRevenue: string;
  totalExpense: string;
  netProfit: string;
  balanced: boolean;
}

export interface ConsolidationEliminationItem {
  id: string;
  tenantId: string;
  period: string;
  description: string;
  debitAccountCode: string;
  creditAccountCode: string;
  amount: string;
  createdBy: string | null;
  createdAt: string;
  debitAccountName: string | null;
  creditAccountName: string | null;
}

export interface ConsolidationReport {
  period: string;
  asOfDate: string;
  entities: ConsolidationEntitySummary[];
  preElimination: {
    totalAssets: string;
    totalLiabilities: string;
    totalEquity: string;
    totalRevenue: string;
    totalExpense: string;
    netProfit: string;
    balanced: boolean;
  };
  eliminations: ConsolidationEliminationItem[];
  eliminationCount: number;
  consolidated: {
    assets: ConsolidationStatementLine[];
    totalAssets: string;
    liabilities: ConsolidationStatementLine[];
    totalLiabilities: string;
    equity: ConsolidationStatementLine[];
    unclosedProfit: string;
    totalEquity: string;
    totalLiabilitiesAndEquity: string;
    balanced: boolean;
    revenue: ConsolidationStatementLine[];
    totalRevenue: string;
    expense: ConsolidationStatementLine[];
    totalExpense: string;
    netProfit: string;
  };
}

export interface ConsolidationIntercompanyPair {
  entityA: { id: string; entityCode: string; entityName: string };
  entityB: { id: string; entityCode: string; entityName: string };
  aBalance: string;
  bBalance: string;
  difference: string;
  reconciled: boolean;
  aLines: ConsolidationStatementLine[];
  bLines: ConsolidationStatementLine[];
}

export interface ConsolidationIntercompanyResult {
  period: string;
  pairs: ConsolidationIntercompanyPair[];
  summary: { pairCount: number; reconciledCount: number; unreconciledCount: number; differenceTotal: string };
}

export interface ConsolidationCashFlowResult {
  period: string;
  asOfDate: string;
  entities: { legalEntityId: string; entityCode: string; entityName: string; netCashFlow: string }[];
  operating: ConsolidationStatementLine[];
  totalOperating: string;
  investing: ConsolidationStatementLine[];
  totalInvesting: string;
  financing: ConsolidationStatementLine[];
  totalFinancing: string;
  netCashFlow: string;
  openingCash: string;
  endingCash: string;
  reconciled: boolean;
}

export interface ProductionCostVariance {
  productionNo: string;
  status: string;
  plannedQuantity: string;
  completedQty: string;
  standardMaterialCost: string;
  actualMaterialCost: string;
  materialVariance: string;
  laborCost: string;
  overheadCost: string;
  reworkCost: string;
  totalActualCost: string;
  completedCost: string;
  unitCost: string;
  unfavorable: boolean;
}

export interface InvoiceItem {
  id: string;
  invoiceNo: string;
  invoiceType: 'SALES' | 'PURCHASE';
  sourceOrderId: string;
  sourceOrderNo: string;
  partyName: string | null;
  amount: string;
  taxAmount: string;
  totalAmount: string;
  invoiceDate: string;
  status: string;
  remark: string | null;
  createdAt: string;
}



export interface ExpenseClaimListItem {
  id: string;
  documentNo: string;
  applicantId: string;
  applicantName: string | null;
  businessDate: string;
  status: string;
  totalAmount: string;
  remark: string | null;
  workflowInstanceId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ExpenseClaimLineItem {
  id: string;
  lineNo: number;
  expenseType: string;
  description: string;
  amount: string;
  occurredDate: string;
  remark: string | null;
}

export interface ExpenseClaimDetail extends ExpenseClaimListItem {
  legalEntityId: string | null;
  lines: ExpenseClaimLineItem[];
}

export const expenseApi = {
  claims: (params: { page?: number; size?: number; keyword?: string; status?: string }) =>
    apiFetch<PagedResult<ExpenseClaimListItem>>(`/expense/claims${qs(params)}`),
  claim: (id: string) => apiFetch<ExpenseClaimDetail>(`/expense/claims/${id}`),
  create: (body: Record<string, unknown>) =>
    apiFetch<ExpenseClaimDetail>('/expense/claims', { method: 'POST', body: JSON.stringify(body) }),
  submit: (id: string) => apiFetch<ExpenseClaimDetail>(`/expense/claims/${id}/submit`, { method: 'POST', body: '{}' }),
  cancel: (id: string) => apiFetch<ExpenseClaimDetail>(`/expense/claims/${id}/cancel`, { method: 'POST', body: '{}' }),
};

export interface AuditEventItem {
  id: string;
  userId: string | null;
  userName: string | null;
  action: string;
  resourceType: string;
  resourceId: string | null;
  payload: Record<string, unknown> | null;
  requestId: string | null;
  occurredAt: string;
}

export interface ChangeLogItem {
  id: string;
  entityType: string;
  entityId: string;
  entityNo: string | null;
  field: string;
  fieldLabel: string | null;
  oldValue: string | null;
  newValue: string | null;
  changedBy: string | null;
  changedByName: string | null;
  changedAt: string;
}

export const auditApi = {
  events: (params: { page?: number; size?: number; keyword?: string }) =>
    apiFetch<PagedResult<AuditEventItem>>(`/audit/events${qs(params)}`),
  changes: (params: { entityType: string; entityId: string; page?: number; size?: number }) =>
    apiFetch<PagedResult<ChangeLogItem>>(`/audit/changes${qs(params)}`),
};


export interface NotificationItem {
  id: string;
  type: string;
  title: string;
  content: string | null;
  link: string | null;
  readAt: string | null;
  createdAt: string;
}

export const notificationApi = {
  list: (params: { page?: number; size?: number }) =>
    apiFetch<PagedResult<NotificationItem>>(`/notifications${qs(params)}`),
  unreadCount: () => apiFetch<{ count: number }>('/notifications/unread-count'),
  markRead: (id: string) => apiFetch<{ ok: true }>(`/notifications/${id}/read`, { method: 'POST', body: '{}' }),
  markAllRead: () => apiFetch<{ ok: true }>('/notifications/read-all', { method: 'POST', body: '{}' }),
  channel: () => apiFetch<NotificationChannelItem | null>('/notifications/channel'),
  upsertChannel: (body: Record<string, unknown>) =>
    apiFetch<NotificationChannelItem>('/notifications/channel', { method: 'PUT', body: JSON.stringify(body) }),
  testChannel: () =>
    apiFetch<{ ok: boolean; error?: string }>('/notifications/channel/test', { method: 'POST', body: '{}' }),
};

export interface NotificationChannelItem {
  id: string;
  tenantId: string;
  channelType: string;
  webhookUrl: string;
  enabled: boolean;
  hasSecret: boolean;
  createdAt: string;
  updatedAt: string;
}


export interface AssetDepreciationItem {
  id: string;
  assetCode: string;
  assetName: string;
  category: string | null;
  status: string;
  originalValue: string;
  purchaseDate: string | null;
  usefulLifeMonths: number;
  monthsUsed: number;
  department: string | null;
  residualValue: string;
  depreciationMethod: string;
  depreciableBase: string;
  monthlyDepreciation: string;
  accumulatedDepreciation: string;
  netValue: string;
  disposalDate: string | null;
  disposalAmount: string;
}

export interface AssetDepreciationResult {
  asOf: string;
  items: AssetDepreciationItem[];
  totalOriginalValue: string;
  totalAccumulatedDepreciation: string;
  totalNetValue: string;
  posted: boolean;
}

export interface AssetDepreciationDepartment {
  department: string;
  assetCount: number;
  amount: string;
}

export interface AssetDepreciationPostResult {
  period: string;
  entryId: string;
  voucherNo: string;
  totalAmount: string;
  assetCount: number;
  departments: AssetDepreciationDepartment[];
}

export interface AssetDisposalResult {
  asset: Record<string, unknown>;
  entryId: string;
  voucherNo: string;
  originalValue: string;
  accumulatedDepreciation: string;
  netBookValue: string;
  disposalAmount: string;
  gainOrLoss: string;
}

export interface BomLineItem {
  id: string;
  bomId: string;
  lineNo: number;
  materialId: string;
  quantity: string;
  remark: string | null;
  materialCode: string;
  materialName: string;
  spec: string | null;
  uomCode: string;
  trackingType: string;
}

export interface BomLinesResult {
  bom: { id: string; bomCode: string; productName: string; version: string; status: string };
  items: BomLineItem[];
}

export interface BomLineInput {
  materialId: string;
  quantity: string;
  remark?: string;
}

export interface ProductionIssuePreviewLine {
  lineId: string;
  lineNo: number;
  materialId: string;
  unitQuantity: string;
  requiredQty: string;
  remark: string | null;
  materialCode: string | null;
  materialName: string | null;
  uomCode: string | null;
  trackingType: string | null;
  materialStatus: string | null;
  batches: { batchNo: string; quantity: string; expiryDate: string | null }[];
}

export interface ProductionIssuePreview {
  order: {
    id: string; productionNo: string; productName: string; bomCode: string | null; quantity: string;
    issuedQty: string; remainingQty: string; status: string;
  };
  bom: { id: string; bomCode: string; productName: string; status: string };
  warehouseId: string | null;
  warehouseName: string | null;
  lines: ProductionIssuePreviewLine[];
}

export interface InspectionDispositionResult {
  inspection: Record<string, unknown>;
  qualifiedQty: string;
  rejectedQty: string;
  stockInQty: string;
  unitCost: string;
  inventoryAmount: string;
  transactionId: string | null;
  entryId: string | null;
  voucherNo: string;
}

export const extendedApi = {
  list: (entity: string, params: { page?: number; size?: number; keyword?: string; status?: string }) =>
    apiFetch<PagedResult<Record<string, unknown>>>(`/extended/${entity}${qs(params)}`),
  create: (entity: string, body: Record<string, unknown>) =>
    apiFetch<Record<string, unknown>>(`/extended/${entity}`, { method: 'POST', body: JSON.stringify(body) }),
  update: (entity: string, id: string, body: Record<string, unknown>) =>
    apiFetch<Record<string, unknown>>(`/extended/${entity}/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
  assetDepreciation: (asOf?: string) =>
    apiFetch<AssetDepreciationResult>(`/extended/assets/depreciation${qs({ asOf })}`),
  postAssetDepreciation: (period: string) =>
    apiFetch<AssetDepreciationPostResult>('/extended/assets/depreciation/post', {
      method: 'POST',
      body: JSON.stringify({ period }),
    }),
  disposeAsset: (id: string, body: { disposalDate: string; disposalAmount?: string; reason: string }) =>
    apiFetch<AssetDisposalResult>(`/extended/assets/${id}/dispose`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  bomLines: (id: string) => apiFetch<BomLinesResult>(`/extended/boms/${id}/lines`),
  replaceBomLines: (id: string, lines: BomLineInput[]) =>
    apiFetch<BomLinesResult>(`/extended/boms/${id}/lines`, { method: 'PUT', body: JSON.stringify({ lines }) }),
  productionIssuePreview: (id: string) =>
    apiFetch<ProductionIssuePreview>(`/extended/production-orders/${id}/issue-preview`),
  issueProductionOrder: (id: string, body: { quantity?: string; businessDate?: string; batches?: { materialId: string; batchNo?: string }[]; remark?: string }) =>
    apiFetch<{ order: Record<string, unknown>; issuedLineCount: number; issueQuantity: string; materialCost: string; totalMaterialCost: string }>(`/extended/production-orders/${id}/issue`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  completeProductionOrder: (id: string, body: { quantity: string; final?: boolean; businessDate?: string; batchNo?: string; expiryDate?: string; remark?: string }) =>
    apiFetch<{ order: Record<string, unknown>; completedCost: string; unitCost: string; cumulativeQty: string; cumulativeCost: string; closed: boolean }>(`/extended/production-orders/${id}/complete`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  recordProductionCost: (id: string, body: { laborCost?: string; overheadCost?: string; businessDate?: string; remark?: string }) =>
    apiFetch<{ order: Record<string, unknown>; entryId: string; voucherNo: string; laborCost: string; overheadCost: string }>(`/extended/production-orders/${id}/cost`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  disposeInspection: (id: string, body: { dispositionDate?: string; unitCost?: string; remark?: string }) =>
    apiFetch<InspectionDispositionResult>(`/extended/inspections/${id}/dispose`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  impairAsset: (id: string, body: { impairmentDate: string; amount: string; reason: string }) =>
    apiFetch<{ asset: Record<string, unknown>; entryId: string; voucherNo: string; impairmentAmount: string; netBookValue: string }>(`/extended/assets/${id}/impair`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  productionOutputs: (id: string) => apiFetch<{ items: Record<string, unknown>[] }>(`/extended/production-orders/${id}/outputs`),
  replaceProductionOutputs: (id: string, outputs: { outputType: 'CO_PRODUCT' | 'BY_PRODUCT'; productName: string; materialId?: string; quantity: string; allocatedCost?: string }[]) =>
    apiFetch<{ productionOrderId: string; outputs: Record<string, unknown>[] }>(`/extended/production-orders/${id}/outputs`, {
      method: 'PUT',
      body: JSON.stringify({ outputs }),
    }),
  recordProductionRework: (id: string, body: { quantity: string; reason: string; cost?: string; businessDate?: string }) =>
    apiFetch<{ rework: Record<string, unknown>; entryId: string | null; voucherNo: string; reworkCost: string; order: Record<string, unknown> }>(`/extended/production-orders/${id}/rework`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  productionCostVariance: (id: string) =>
    apiFetch<ProductionCostVariance>(`/extended/production-orders/${id}/variance`),
  manufacturingOverheads: (period?: string) =>
    apiFetch<{ items: Record<string, unknown>[] }>(`/extended/manufacturing-overheads${qs({ period })}`),
  createManufacturingOverhead: (body: { period: string; description: string; amount: string }) =>
    apiFetch<{ overhead: Record<string, unknown>; entryId: string; voucherNo: string }>('/extended/manufacturing-overheads', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  allocateManufacturingOverhead: (id: string, body: { allocations: { productionOrderId: string; amount: string }[]; businessDate?: string }) =>
    apiFetch<{ overhead: Record<string, unknown>; entryId: string; voucherNo: string; allocatedAmount: string }>(`/extended/manufacturing-overheads/${id}/allocate`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  contractChanges: (id: string) => apiFetch<{ items: Record<string, unknown>[] }>(`/extended/contracts/${id}/changes`),
  addContractChange: (id: string, body: { changeNo: string; changeAmount: string; changeDate?: string; description?: string }) =>
    apiFetch<{ change: Record<string, unknown>; contract: Record<string, unknown> }>(`/extended/contracts/${id}/changes`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  budgetOccupations: (id: string) => apiFetch<{ items: Record<string, unknown>[] }>(`/extended/budgets/${id}/occupations`),
  occupyBudget: (id: string, body: { amount: string; description?: string; occurredDate?: string }) =>
    apiFetch<{ occupation: Record<string, unknown>; budget: Record<string, unknown> }>(`/extended/budgets/${id}/occupy`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  releaseBudgetOccupation: (id: string) =>
    apiFetch<{ occupation: Record<string, unknown>; budget: Record<string, unknown> }>(`/extended/budgets/occupations/${id}/release`, {
      method: 'POST',
      body: '{}',
    }),
  projectSettlement: (id: string) =>
    apiFetch<{
      project: { id: string; projectCode: string; projectName: string; status: string; budgetAmount: string };
      totalCost: string; remaining: string; overBudget: boolean;
      categories: { category: string; amount: string }[];
      taskCount: number; completedTaskCount: number;
    }>(`/extended/projects/${id}/settlement`),
};


export const crmApi = {
  convertLead: (id: string) =>
    apiFetch<{ customerId: string; customerCode: string; customerName: string }>(`/crm/leads/${id}/convert`, {
      method: 'POST',
      body: '{}',
    }),
};

export type AlertSeverity = 'CRITICAL' | 'WARNING' | 'INFO';

export interface AlertItem {
  id: string;
  type: 'LOW_STOCK' | 'BATCH_EXPIRING' | 'CONTRACT_EXPIRING' | 'BUDGET_OVERUSED' | 'APPROVAL_OVERDUE' | 'RECEIVABLE_OVERDUE' | 'SUPPLIER_RISK';
  typeLabel: string;
  severity: AlertSeverity;
  title: string;
  detail: string;
  link: string;
  occurredAt: string | null;
}

export interface AlertsResult {
  generatedAt: string;
  total: number;
  counts: { critical: number; warning: number; info: number };
  items: AlertItem[];
}

export const alertsApi = {
  list: () => apiFetch<AlertsResult>('/alerts'),
};

export interface BankAccountItem {
  id: string;
  accountCode: string;
  accountName: string;
  accountType: string;
  bankName: string | null;
  accountNo: string | null;
  currency: string;
  openingBalance: string;
  balance: string;
  status: string;
  remark: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface FundTransferItem {
  id: string;
  transferNo: string;
  fromAccountId: string;
  toAccountId: string;
  fromAccountName: string | null;
  toAccountName: string | null;
  amount: string;
  transferDate: string;
  remark: string | null;
  createdAt: string;
}

export interface BankStatementItem {
  id: string;
  accountId: string;
  accountName: string | null;
  lineNo: number;
  transactionDate: string;
  direction: string;
  amount: string;
  counterpartyName: string | null;
  summary: string | null;
  bankRef: string | null;
  status: string;
  matchedPaymentId: string | null;
  createdAt: string;
}

export interface FundsSummary {
  accountCount: number;
  accountTotal: string;
  totalInflow: string;
  totalOutflow: string;
  expectedInflow: string;
  expectedOutflow: string;
  projectedBalance: string;
  monthly: { month: string; inflow: string; outflow: string; net: string }[];
}

export interface ExchangeRateItem {
  id: string;
  currency: string;
  rate: string;
  effectiveDate: string;
  remark: string | null;
  createdAt: string;
  updatedAt: string;
}

export const fundsApi = {
  accounts: () => apiFetch<{ items: BankAccountItem[] }>('/funds/accounts'),
  createAccount: (body: Record<string, unknown>) =>
    apiFetch<BankAccountItem>('/funds/accounts', { method: 'POST', body: JSON.stringify(body) }),
  updateAccount: (id: string, body: Record<string, unknown>) =>
    apiFetch<BankAccountItem>(`/funds/accounts/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
  transfers: () => apiFetch<{ items: FundTransferItem[] }>('/funds/transfers'),
  createTransfer: (body: Record<string, unknown>) =>
    apiFetch<FundTransferItem>('/funds/transfers', { method: 'POST', body: JSON.stringify(body) }),
  statement: (params: { page?: number; size?: number; accountId?: string; status?: string }) =>
    apiFetch<PagedResult<BankStatementItem>>(`/funds/statement${qs(params)}`),
  importStatement: (body: Record<string, unknown>) =>
    apiFetch<{ imported: number; matched: number; unmatched: number; skipped: number }>('/funds/statement/import', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  matchStatement: (id: string, paymentId: string) =>
    apiFetch<BankStatementItem>(`/funds/statement/${id}/match`, {
      method: 'POST',
      body: JSON.stringify({ paymentId }),
    }),
  summary: () => apiFetch<FundsSummary>('/funds/summary'),
  rates: () => apiFetch<{ items: ExchangeRateItem[] }>('/funds/exchange-rates'),
  upsertRate: (body: Record<string, unknown>) =>
    apiFetch<ExchangeRateItem>('/funds/exchange-rates', { method: 'POST', body: JSON.stringify(body) }),
};

export interface PortalTokenItem {
  id: string;
  partyType: string;
  partyId: string;
  partyName: string | null;
  token: string;
  status: string;
  expiresAt: string | null;
  remark: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface PortalOrderView {
  id: string;
  documentNo: string;
  businessDate: string;
  status: string;
  totalAmount: string;
  currency: string;
  confirmed: boolean;
}

export interface PortalRecordItem {
  id: string;
  partyType: string;
  partyId: string;
  action: string;
  orderType: string | null;
  orderId: string | null;
  orderNo: string | null;
  remark: string | null;
  createdAt: string;
}

export const portalApi = {
  tokens: () => apiFetch<{ items: PortalTokenItem[] }>('/portal/tokens'),
  createToken: (body: Record<string, unknown>) =>
    apiFetch<PortalTokenItem>('/portal/tokens', { method: 'POST', body: JSON.stringify(body) }),
  revokeToken: (id: string) =>
    apiFetch<PortalTokenItem>(`/portal/tokens/${id}/revoke`, { method: 'POST', body: '{}' }),
};

export const portalPublicApi = {
  overview: (token: string) =>
    apiFetch<{ partyType: string; partyName: string; orders: PortalOrderView[]; records: PortalRecordItem[] }>(
      `/portal/${token}`,
    ),
  confirmOrder: (token: string, orderId: string, remark: string) =>
    apiFetch<PortalRecordItem & { alreadyConfirmed: boolean }>(
      `/portal/${token}/purchase-orders/${orderId}/confirm`,
      { method: 'POST', body: JSON.stringify({ remark }) },
    ),
  confirmStatement: (token: string, remark: string) =>
    apiFetch<PortalRecordItem>(`/portal/${token}/statement/confirm`, {
      method: 'POST',
      body: JSON.stringify({ remark }),
    }),
  feedback: (token: string, body: { orderNo?: string; content: string }) =>
    apiFetch<PortalRecordItem>(`/portal/${token}/feedback`, { method: 'POST', body: JSON.stringify(body) }),
};

export interface DataOverview {
  customers: number;
  suppliers: number;
  materials: number;
  salesOrders: number;
  purchaseOrders: number;
  inventoryBalances: number;
  journalEntries: number;
}

export interface DataSourceItem {
  id: string;
  tenantId: string;
  code: string;
  name: string;
  sourceType: 'REST_JSON' | 'CSV_URL';
  url: string;
  authType: 'NONE' | 'API_KEY' | 'BEARER';
  targetKind: 'customers' | 'suppliers' | 'materials';
  enabled: boolean;
  hasToken: boolean;
  remark: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface DataSourceRunItem {
  id: string;
  tenantId: string;
  dataSourceId: string;
  status: 'SUCCESS' | 'FAILED';
  fetched: number;
  imported: number;
  failed: number;
  message: string | null;
  createdAt: string;
}

export const dataApi = {
  overview: () => apiFetch<DataOverview>('/data/overview'),
  sources: () => apiFetch<{ items: DataSourceItem[] }>('/data/sources'),
  createSource: (body: Record<string, unknown>) =>
    apiFetch<DataSourceItem>('/data/sources', { method: 'POST', body: JSON.stringify(body) }),
  updateSource: (id: string, body: Record<string, unknown>) =>
    apiFetch<DataSourceItem>(`/data/sources/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
  testSource: (id: string) =>
    apiFetch<{ ok: boolean; count?: number; sample?: unknown[]; error?: string }>(`/data/sources/${id}/test`, {
      method: 'POST',
      body: '{}',
    }),
  syncSource: (id: string) =>
    apiFetch<{
      run: DataSourceRunItem;
      result: { total: number; imported: number; failed: number; errors: { index: number; message: string }[] } | null;
    }>(`/data/sources/${id}/sync`, { method: 'POST', body: '{}' }),
  runs: (id: string) => apiFetch<{ items: DataSourceRunItem[] }>(`/data/sources/${id}/runs`),
};

/** 下载 CSV 导出（携带会话 Cookie，按 Content-Disposition 命名触发浏览器下载）。 */
export async function downloadCsv(entity: string, params: { keyword?: string; status?: string } = {}) {
  const res = await fetch(`/api/v1/data/export/${entity}${qs(params)}`, { credentials: 'include' });
  if (!res.ok) {
    let message = `导出失败（HTTP ${res.status}）`;
    try {
      const body = (await res.json()) as { message?: string };
      if (body.message) message = body.message;
    } catch {
      // 非 JSON 错误体
    }
    throw new ApiError(res.status, message);
  }
  const blob = await res.blob();
  const disposition = res.headers.get('content-disposition') ?? '';
  const matched = /filename="?([^";]+)"?/.exec(disposition);
  const filename = matched?.[1] ?? `${entity}.csv`;
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
  return filename;
}

// ------------------------------------------------------------------ 打印中心

export type DocumentEntityType = 'sales-order' | 'purchase-order' | 'expense-claim' | 'journal-entry';

export const DOCUMENT_ENTITY_LABEL: Record<DocumentEntityType, string> = {
  'sales-order': '销售订单',
  'purchase-order': '采购订单',
  'expense-claim': '费用报销单',
  'journal-entry': '记账凭证',
};

export interface PrintFieldConfig {
  label: string;
  field: string;
  align?: 'left' | 'right' | 'center';
}

export interface PrintTemplateConfig {
  title: string;
  companyName?: string;
  headerFields: PrintFieldConfig[];
  lineColumns: PrintFieldConfig[];
  footerFields?: PrintFieldConfig[];
  note?: string;
}

export interface PrintTemplateItem {
  id: string | null;
  entityType: DocumentEntityType;
  name: string;
  isSystem: boolean;
  config: PrintTemplateConfig;
  createdAt: string | null;
  updatedAt: string | null;
}

export interface RenderedDocument {
  entityType: DocumentEntityType;
  entityId: string;
  entityNo: string;
  data: Record<string, string>;
  lines: Record<string, string>[];
}

export const printApi = {
  templates: (entityType?: string) =>
    apiFetch<{ items: PrintTemplateItem[] }>(`/print/templates${qs({ entityType })}`),
  createTemplate: (body: { entityType: DocumentEntityType; name: string; config: PrintTemplateConfig }) =>
    apiFetch<{ id: string; name: string }>('/print/templates', { method: 'POST', body: JSON.stringify(body) }),
  updateTemplate: (id: string, body: { name?: string; config?: PrintTemplateConfig }) =>
    apiFetch<{ id: string; name: string }>(`/print/templates/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
  deleteTemplate: (id: string) => apiFetch<{ ok: true }>(`/print/templates/${id}`, { method: 'DELETE' }),
  render: (entityType: DocumentEntityType, entityId: string) =>
    apiFetch<RenderedDocument>(`/print/render/${entityType}/${entityId}`),
  record: (body: { entityType: DocumentEntityType; entityId: string; templateId?: string | null; templateName?: string }) =>
    apiFetch<{ id: string; printedAt: string }>('/print/records', { method: 'POST', body: JSON.stringify(body) }),
};

// ------------------------------------------------------------------ 附件

export type AttachmentEntityType =
  | DocumentEntityType
  | 'customer' | 'supplier' | 'material'
  | 'contract' | 'project' | 'budget' | 'inspection' | 'asset' | 'employee' | 'bom' | 'production-order' | 'store' | 'ecommerce-order'
  | 'crm-lead' | 'crm-opportunity' | 'crm-activity';

export const ATTACHMENT_ENTITY_LABEL: Record<AttachmentEntityType, string> = {
  'sales-order': '销售订单',
  'purchase-order': '采购订单',
  'expense-claim': '费用报销单',
  'journal-entry': '记账凭证',
  customer: '客户',
  supplier: '供应商',
  material: '物料',
  contract: '合同',
  project: '项目',
  budget: '预算',
  inspection: '质量检验',
  asset: '固定资产',
  employee: '员工',
  bom: 'BOM 物料清单',
  'production-order': '生产工单',
  store: '零售门店',
  'ecommerce-order': '电商订单',
  'crm-lead': 'CRM 线索',
  'crm-opportunity': 'CRM 商机',
  'crm-activity': 'CRM 客户活动',
};

export interface AttachmentItem {
  id: string;
  entityType: AttachmentEntityType;
  entityId: string;
  fileName: string;
  mimeType: string;
  size: number;
  uploadedBy: string | null;
  uploadedByName?: string | null;
  createdAt: string;
}

export interface AttachmentCenterItem extends AttachmentItem {
  entityNo: string | null;
}

export const attachmentApi = {
  list: (entityType: AttachmentEntityType, entityId: string) =>
    apiFetch<{ items: AttachmentItem[] }>(`/attachments${qs({ entityType, entityId })}`),
  upload: (body: { entityType: AttachmentEntityType; entityId: string; fileName: string; mimeType?: string; contentBase64: string }) =>
    apiFetch<AttachmentItem>('/attachments', { method: 'POST', body: JSON.stringify(body) }),
  remove: (id: string) => apiFetch<{ ok: true }>(`/attachments/${id}`, { method: 'DELETE' }),
  downloadUrl: (id: string) => `/api/v1/attachments/${id}/download`,
  overview: () =>
    apiFetch<{ totalFiles: number; totalSize: number; byType: { entityType: string; count: number; size: number }[] }>(
      '/attachments/overview',
    ),
  listAll: (params: { page?: number; size?: number; keyword?: string; entityType?: string }) =>
    apiFetch<PagedResult<AttachmentCenterItem>>(`/attachments/all${qs(params)}`),
};

/** 扩展业务实体 slug → 附件 / 自定义字段对象类型（与后端 EXTENDED_OBJECT_TYPE 一致）。 */
export const EXTENDED_ENTITY_OBJECT_TYPE: Record<string, CustomFieldObjectType> = {
  contracts: 'contract',
  projects: 'project',
  budgets: 'budget',
  inspections: 'inspection',
  assets: 'asset',
  employees: 'employee',
  boms: 'bom',
  'production-orders': 'production-order',
  stores: 'store',
  'ecommerce-orders': 'ecommerce-order',
  'crm-leads': 'crm-lead',
  'crm-opportunities': 'crm-opportunity',
  'crm-activities': 'crm-activity',
};

// ------------------------------------------------------------------ 作业调度中心

export interface ScheduledJobItem {
  id: string;
  jobCode: string;
  jobName: string;
  description: string | null;
  intervalSeconds: number;
  enabled: boolean;
  lastRunAt: string | null;
  lastStatus: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ScheduledJobRunItem {
  id: string;
  jobCode: string;
  triggerType: 'MANUAL' | 'SCHEDULED';
  status: 'SUCCESS' | 'FAILED';
  startedAt: string;
  finishedAt: string | null;
  durationMs: number | null;
  message: string | null;
  triggeredBy: string | null;
  result: Record<string, unknown> | null;
}

export const schedulerApi = {
  jobs: () => apiFetch<{ items: ScheduledJobItem[] }>('/scheduler/jobs'),
  runs: (id: string) => apiFetch<{ items: ScheduledJobRunItem[] }>(`/scheduler/jobs/${id}/runs`),
  updateJob: (id: string, body: { enabled?: boolean; intervalSeconds?: number }) =>
    apiFetch<ScheduledJobItem>(`/scheduler/jobs/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
  runJob: (id: string) =>
    apiFetch<ScheduledJobRunItem>(`/scheduler/jobs/${id}/run`, { method: 'POST', body: '{}' }),
};

// ------------------------------------------------------------------ 自定义字段

export type CustomFieldObjectType =
  | 'customer' | 'supplier' | 'material'
  | 'contract' | 'project' | 'budget' | 'inspection' | 'asset' | 'employee' | 'bom' | 'production-order' | 'store' | 'ecommerce-order'
  | 'crm-lead' | 'crm-opportunity' | 'crm-activity';
export type CustomFieldValueType = 'TEXT' | 'NUMBER' | 'DATE' | 'BOOLEAN' | 'SELECT';

export const CUSTOM_FIELD_OBJECT_LABEL: Record<CustomFieldObjectType, string> = {
  customer: '客户',
  supplier: '供应商',
  material: '物料',
  contract: '合同',
  project: '项目',
  budget: '预算',
  inspection: '质量检验',
  asset: '固定资产',
  employee: '员工',
  bom: 'BOM 物料清单',
  'production-order': '生产工单',
  store: '零售门店',
  'ecommerce-order': '电商订单',
  'crm-lead': 'CRM 线索',
  'crm-opportunity': 'CRM 商机',
  'crm-activity': 'CRM 客户活动',
};

export const CUSTOM_FIELD_TYPE_LABEL: Record<CustomFieldValueType, string> = {
  TEXT: '文本',
  NUMBER: '数字',
  DATE: '日期',
  BOOLEAN: '是/否',
  SELECT: '下拉选项',
};

export interface CustomFieldDefinition {
  id: string;
  tenantId: string;
  objectType: CustomFieldObjectType;
  fieldCode: string;
  fieldName: string;
  fieldType: CustomFieldValueType;
  required: boolean;
  options: string[] | null;
  sortOrder: number;
  enabled: boolean;
  createdAt: string;
  updatedAt: string;
}

export const customFieldApi = {
  definitions: (objectType?: string) =>
    apiFetch<{ items: CustomFieldDefinition[] }>(`/custom-fields/definitions${qs({ objectType })}`),
  createDefinition: (body: Record<string, unknown>) =>
    apiFetch<CustomFieldDefinition>('/custom-fields/definitions', { method: 'POST', body: JSON.stringify(body) }),
  updateDefinition: (id: string, body: Record<string, unknown>) =>
    apiFetch<CustomFieldDefinition>(`/custom-fields/definitions/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
  deleteDefinition: (id: string) =>
    apiFetch<{ ok: true }>(`/custom-fields/definitions/${id}`, { method: 'DELETE' }),
  values: (objectType: CustomFieldObjectType, objectId: string) =>
    apiFetch<{ values: Record<string, unknown> }>(`/custom-fields/values${qs({ objectType, objectId })}`),
  setValues: (objectType: CustomFieldObjectType, objectId: string, values: Record<string, unknown>) =>
    apiFetch<{ values: Record<string, unknown> }>('/custom-fields/values', {
      method: 'POST',
      body: JSON.stringify({ objectType, objectId, values }),
    }),
};

// ------------------------------------------------------------------ 报表订阅

export interface ReportSubscriptionItem {
  id: string;
  tenantId: string;
  name: string;
  reportType: string;
  intervalMinutes: number;
  enabled: boolean;
  lastRunAt: string | null;
  createdBy: string | null;
  createdByName?: string | null;
  createdAt: string;
  updatedAt: string;
}

export const REPORT_SUBSCRIPTION_TYPE_LABEL: Record<string, string> = {
  SALES_SUMMARY: '销售概览',
  PURCHASE_SUMMARY: '采购概览',
  INVENTORY_SUMMARY: '库存概览',
  TAX_SUMMARY: '税务概览',
};

export const subscriptionApi = {
  list: () => apiFetch<{ items: ReportSubscriptionItem[] }>('/reports/subscriptions'),
  create: (body: { name: string; reportType: string; intervalMinutes?: number; enabled?: boolean }) =>
    apiFetch<ReportSubscriptionItem>('/reports/subscriptions', { method: 'POST', body: JSON.stringify(body) }),
  update: (id: string, body: { name?: string; intervalMinutes?: number; enabled?: boolean }) =>
    apiFetch<ReportSubscriptionItem>(`/reports/subscriptions/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
  remove: (id: string) => apiFetch<{ ok: true }>(`/reports/subscriptions/${id}`, { method: 'DELETE' }),
  run: (id: string) =>
    apiFetch<{ ok: true; title: string; content: string; sentAt: string }>(`/reports/subscriptions/${id}/run`, {
      method: 'POST',
      body: '{}',
    }),
};

// ------------------------------------------------------------------ 数据备份与恢复

export interface BackupItem {
  id: string;
  tenantId: string;
  fileName: string;
  size: number;
  note: string | null;
  tableCounts?: Record<string, number> | null;
  createdBy: string | null;
  createdByName?: string | null;
  createdAt: string;
}

export const backupApi = {
  list: () => apiFetch<{ items: BackupItem[] }>('/backup/list'),
  create: (note?: string) =>
    apiFetch<BackupItem>('/backup/create', { method: 'POST', body: JSON.stringify({ note: note ?? '' }) }),
  restore: (id: string) =>
    apiFetch<{ ok: true; restoredTables: number; restoredRows: number }>(`/backup/${id}/restore`, {
      method: 'POST',
      body: '{}',
    }),
  remove: (id: string) => apiFetch<{ ok: true }>(`/backup/${id}`, { method: 'DELETE' }),
  downloadUrl: (id: string) => `/api/v1/backup/${id}/download`,
};

// ------------------------------------------------------------------ 第三方集成

export interface IntegrationItem {
  provider: string;
  name: string;
  description: string;
  fields: { key: string; label: string; secret?: boolean; placeholder?: string }[];
  config: Record<string, unknown>;
  enabled: boolean;
  hasSecrets: boolean;
  configuredSecrets: string[];
  lastTestAt: string | null;
  lastTestStatus: string | null;
  updatedAt: string | null;
}

export const integrationApi = {
  list: () => apiFetch<{ items: IntegrationItem[] }>('/integrations'),
  update: (
    provider: string,
    body: { enabled?: boolean; config?: Record<string, unknown>; secrets?: Record<string, string> },
  ) => apiFetch<IntegrationItem>(`/integrations/${provider}`, { method: 'PATCH', body: JSON.stringify(body) }),
  test: (provider: string) =>
    apiFetch<{ ok: boolean; message: string; testedAt: string }>(`/integrations/${provider}/test`, {
      method: 'POST',
      body: '{}',
    }),
  reset: (provider: string) => apiFetch<{ ok: true }>(`/integrations/${provider}`, { method: 'DELETE' }),
};

// ------------------------------------------------------------------ Outbox Webhook 订阅

export interface OutboxSubscriptionItem {
  id: string;
  name: string;
  eventPattern: string;
  targetUrl: string;
  enabled: boolean;
  hasSecret: boolean;
  createdAt: string;
}

export interface OutboxDeliveryItem {
  id: string;
  eventId: string;
  subscriptionId: string;
  status: string;
  attempts: number;
  lastError: string | null;
  lastStatus: number | null;
  nextAttemptAt: string | null;
  deliveredAt: string | null;
  createdAt: string;
}

export const outboxApi = {
  subscriptions: () => apiFetch<{ items: OutboxSubscriptionItem[]; total: number }>('/platform/outbox/subscriptions?page=1&size=50'),
  createSubscription: (body: { name: string; eventPattern: string; targetUrl: string; secret?: string; enabled: boolean }) =>
    apiFetch<{ id: string }>('/platform/outbox/subscriptions', { method: 'POST', body: JSON.stringify(body) }),
  updateSubscription: (id: string, body: { enabled?: boolean; name?: string; eventPattern?: string; targetUrl?: string; secret?: string }) =>
    apiFetch<{ ok: true }>(`/platform/outbox/subscriptions/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
  deleteSubscription: (id: string) =>
    apiFetch<{ ok: true }>(`/platform/outbox/subscriptions/${id}`, { method: 'DELETE' }),
  deliveries: () => apiFetch<{ items: OutboxDeliveryItem[]; total: number }>('/platform/outbox/deliveries?page=1&size=50'),
};

// ------------------------------------------------------------------ 业务自动化

export interface AutomationRuleItem {
  id: string;
  tenantId: string;
  name: string;
  triggerType: AutomationTriggerType;
  conditions: { minAmount?: string; maxAmount?: string } | null;
  actionType: AutomationActionType;
  enabled: boolean;
  runCount: number;
  lastRunAt: string | null;
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AutomationRunItem {
  id: string;
  tenantId: string;
  ruleId: string | null;
  ruleName: string;
  kind: 'RULE' | 'REPLENISH' | string;
  triggerType: string | null;
  entityType: string | null;
  entityId: string | null;
  entityNo: string | null;
  actionType: string;
  status: 'SUCCESS' | 'FAILED' | 'SKIPPED' | string;
  message: string | null;
  createdAt: string;
}

export interface ReorderPolicyItem {
  id: string;
  tenantId: string;
  warehouseId: string;
  warehouseName?: string | null;
  materialId: string;
  materialCode?: string | null;
  materialName?: string | null;
  uomCode?: string | null;
  supplierId: string;
  supplierName?: string | null;
  minQty: string;
  maxQty: string;
  enabled: boolean;
  lastTriggeredAt: string | null;
  createdAt: string;
}

export const automationApi = {
  rules: () => apiFetch<{ items: AutomationRuleItem[] }>('/automation/rules'),
  createRule: (body: AutomationRuleCreateInput) =>
    apiFetch<AutomationRuleItem>('/automation/rules', { method: 'POST', body: JSON.stringify(body) }),
  updateRule: (id: string, body: AutomationRuleUpdateInput) =>
    apiFetch<AutomationRuleItem>(`/automation/rules/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
  deleteRule: (id: string) => apiFetch<{ ok: true }>(`/automation/rules/${id}`, { method: 'DELETE' }),
  runs: (params: { page?: number; size?: number; kind?: string }) =>
    apiFetch<PagedResult<AutomationRunItem>>(`/automation/runs${qs(params)}`),
  policies: () => apiFetch<{ items: ReorderPolicyItem[] }>('/automation/replenish/policies'),
  createPolicy: (body: ReorderPolicyCreateInput) =>
    apiFetch<ReorderPolicyItem>('/automation/replenish/policies', { method: 'POST', body: JSON.stringify(body) }),
  updatePolicy: (id: string, body: ReorderPolicyUpdateInput) =>
    apiFetch<ReorderPolicyItem>(`/automation/replenish/policies/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
  deletePolicy: (id: string) => apiFetch<{ ok: true }>(`/automation/replenish/policies/${id}`, { method: 'DELETE' }),
  runReplenish: () =>
    apiFetch<{ checked: number; triggered: number; skipped: number; failed: number }>('/automation/replenish/run', {
      method: 'POST',
      body: '{}',
    }),
};

// ------------------------------------------------------------------ 全局搜索 / 经营简报

export interface SearchHit {
  kind: string;
  kindLabel: string;
  id: string;
  title: string;
  subtitle: string;
  link: string;
}

export interface SearchResult {
  keyword: string;
  total: number;
  groups: { kind: string; kindLabel: string; items: SearchHit[] }[];
}

export const searchApi = {
  query: (q: string) => apiFetch<SearchResult>(`/search${qs({ q })}`),
};

export type BriefingSeverity = 'CRITICAL' | 'WARNING' | 'INFO';

export interface BriefingPoint {
  severity: BriefingSeverity;
  title: string;
  detail: string;
  link: string;
}

export interface BriefingMetric {
  label: string;
  current: string;
  previous: string | null;
  changeRate: string | null;
  unit: string;
}

export interface BriefingData {
  generatedAt: string;
  period: string;
  metrics: BriefingMetric[];
  highlights: BriefingPoint[];
  risks: BriefingPoint[];
  todos: BriefingPoint[];
  summary: string;
}

export const briefingApi = {
  get: () => apiFetch<BriefingData>('/briefing'),
};

export interface BatchApproveResult {
  succeeded: number;
  failed: number;
  items: { taskId: string; ok: boolean; businessNo: string | null; message: string | null }[];
}

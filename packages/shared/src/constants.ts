export const SESSION_COOKIE = 'nx_sid';

export const DOC_STATUS = {
  DRAFT: 'DRAFT',
  SUBMITTED: 'SUBMITTED',
  PENDING_APPROVAL: 'PENDING_APPROVAL',
  APPROVED: 'APPROVED',
  EXECUTING: 'EXECUTING',
  PARTIALLY_COMPLETED: 'PARTIALLY_COMPLETED',
  COMPLETED: 'COMPLETED',
  REJECTED: 'REJECTED',
  WITHDRAWN: 'WITHDRAWN',
  VOIDED: 'VOIDED',
} as const;

export type DocStatus = (typeof DOC_STATUS)[keyof typeof DOC_STATUS];

export const DOC_STATUS_LABEL: Record<DocStatus, string> = {
  DRAFT: '草稿',
  SUBMITTED: '已提交',
  PENDING_APPROVAL: '审批中',
  APPROVED: '已批准',
  EXECUTING: '执行中',
  PARTIALLY_COMPLETED: '部分完成',
  COMPLETED: '已完成',
  REJECTED: '已拒绝',
  WITHDRAWN: '已撤回',
  VOIDED: '已作废',
};

export type StatusTone = 'neutral' | 'info' | 'success' | 'warning' | 'danger' | 'special';

export const DOC_STATUS_TONE: Record<DocStatus, StatusTone> = {
  DRAFT: 'neutral',
  SUBMITTED: 'info',
  PENDING_APPROVAL: 'info',
  APPROVED: 'success',
  EXECUTING: 'info',
  PARTIALLY_COMPLETED: 'special',
  COMPLETED: 'success',
  REJECTED: 'danger',
  WITHDRAWN: 'neutral',
  VOIDED: 'danger',
};

export const PERMISSIONS = {
  PLATFORM_TENANT_MANAGE: 'platform:tenant:manage',
  PLATFORM_ORG_VIEW: 'platform:org:view',
  PLATFORM_ORG_MANAGE: 'platform:org:manage',
  PLATFORM_LEGAL_ENTITY_MANAGE: 'platform:legal-entity:manage',
  IDENTITY_USER_MANAGE: 'identity:user:manage',
  IDENTITY_ROLE_MANAGE: 'identity:role:manage',
  WORKFLOW_DEFINITION_VIEW: 'workflow:definition:view',
  WORKFLOW_DEFINITION_MANAGE: 'workflow:definition:manage',
  WORKFLOW_INSTANCE_START: 'workflow:instance:start',
  WORKFLOW_INSTANCE_VIEW: 'workflow:instance:view',
  WORKFLOW_TASK_APPROVE: 'workflow:task:approve',
  MASTERDATA_CUSTOMER_VIEW: 'masterdata:customer:view',
  MASTERDATA_CUSTOMER_MANAGE: 'masterdata:customer:manage',
  MASTERDATA_SUPPLIER_VIEW: 'masterdata:supplier:view',
  MASTERDATA_SUPPLIER_MANAGE: 'masterdata:supplier:manage',
  MASTERDATA_MATERIAL_VIEW: 'masterdata:material:view',
  MASTERDATA_MATERIAL_MANAGE: 'masterdata:material:manage',
  SALES_ORDER_VIEW: 'sales:order:view',
  SALES_ORDER_CREATE: 'sales:order:create',
  SALES_ORDER_APPROVE: 'sales:order:approve',
  SALES_DELIVERY_MANAGE: 'sales:delivery:manage',
  PURCHASE_ORDER_VIEW: 'purchase:order:view',
  PURCHASE_ORDER_CREATE: 'purchase:order:create',
  PURCHASE_ORDER_APPROVE: 'purchase:order:approve',
  PURCHASE_RECEIPT_MANAGE: 'purchase:receipt:manage',
  EXPENSE_CLAIM_VIEW: 'expense:claim:view',
  EXPENSE_CLAIM_MANAGE: 'expense:claim:manage',
  INVENTORY_STOCK_VIEW: 'inventory:stock:view',
  INVENTORY_STOCK_MANAGE: 'inventory:stock:manage',
  INVENTORY_WAREHOUSE_MANAGE: 'inventory:warehouse:manage',
  FINANCE_LEDGER_VIEW: 'finance:ledger:view',
  FINANCE_LEDGER_MANAGE: 'finance:ledger:manage',
  FINANCE_PERIOD_VIEW: 'finance:period:view',
  FINANCE_PERIOD_MANAGE: 'finance:period:manage',
  FINANCE_PERIOD_REOPEN: 'finance:period:reopen',
  FINANCE_JOURNAL_REVERSE: 'finance:journal:reverse',
  FINANCE_INVOICE_VIEW: 'finance:invoice:view',
  FINANCE_INVOICE_MANAGE: 'finance:invoice:manage',
  FINANCE_PAYMENT_VIEW: 'finance:payment:view',
  FINANCE_PAYMENT_MANAGE: 'finance:payment:manage',
  FINANCE_JOURNAL_POST: 'finance:journal:post',
  FINANCE_CONSOLIDATION_VIEW: 'finance:consolidation:view',
  FINANCE_CONSOLIDATION_MANAGE: 'finance:consolidation:manage',
  SYSTEM_AUDIT_VIEW: 'system:audit:view',
  AI_KNOWLEDGE_USE: 'ai:knowledge:use',
  AI_ASSISTANT_USE: 'ai:assistant:use',
  AI_PROPOSAL_CONFIRM: 'ai:proposal:confirm',
  AI_CONFIG_MANAGE: 'ai:config:manage',
  AI_MODEL_USE: 'ai:model:use',
  REPORT_DASHBOARD_VIEW: 'report:dashboard:view',
  ALERT_VIEW: 'alert:view',
  FUNDS_VIEW: 'funds:view',
  FUNDS_MANAGE: 'funds:manage',
  NOTIFICATION_CHANNEL_MANAGE: 'notification:channel:manage',
  PORTAL_VIEW: 'portal:view',
  PORTAL_MANAGE: 'portal:manage',
  DATA_VIEW: 'data:view',
  DATA_EXPORT: 'data:export',
  DATA_MANAGE: 'data:manage',
  ATTACHMENT_MANAGE: 'attachment:manage',
  PRINT_MANAGE: 'print:manage',
  SYSTEM_JOB_VIEW: 'system:job:view',
  SYSTEM_JOB_MANAGE: 'system:job:manage',
  CUSTOM_FIELD_MANAGE: 'customfield:manage',
  BACKUP_MANAGE: 'system:backup:manage',
  INTEGRATION_MANAGE: 'integration:manage',
  AUTOMATION_VIEW: 'automation:view',
  AUTOMATION_MANAGE: 'automation:manage',
} as const;

export const ROLE_DATA_SCOPE_LABEL = {
  ALL: '全集团',
  DEPT_AND_SUB: '本部门及下级',
  DEPT: '本部门',
  SELF: '仅本人',
  CUSTOM: '自定义部门',
} as const;

export type RoleDataScope = keyof typeof ROLE_DATA_SCOPE_LABEL;

export const ROLE_DATA_SCOPES = Object.keys(ROLE_DATA_SCOPE_LABEL) as RoleDataScope[];

export type PermissionCode = (typeof PERMISSIONS)[keyof typeof PERMISSIONS];

export const ORG_TYPES = {
  HQ: 'HQ',
  DEPARTMENT: 'DEPARTMENT',
  BRANCH: 'BRANCH',
  FACTORY: 'FACTORY',
  STORE: 'STORE',
} as const;

export type OrgType = (typeof ORG_TYPES)[keyof typeof ORG_TYPES];

export const ORG_TYPE_LABEL: Record<OrgType, string> = {
  HQ: '总部',
  DEPARTMENT: '部门',
  BRANCH: '分公司',
  FACTORY: '工厂',
  STORE: '门店',
};

export const USER_STATUS = {
  ACTIVE: 'ACTIVE',
  DISABLED: 'DISABLED',
} as const;

export type UserStatus = (typeof USER_STATUS)[keyof typeof USER_STATUS];

export const USER_STATUS_LABEL: Record<UserStatus, string> = {
  ACTIVE: '启用',
  DISABLED: '已停用',
};

export const WORKFLOW_DEFINITION_STATUS = {
  DRAFT: 'DRAFT',
  ACTIVE: 'ACTIVE',
  DISABLED: 'DISABLED',
} as const;

export type WorkflowDefinitionStatus =
  (typeof WORKFLOW_DEFINITION_STATUS)[keyof typeof WORKFLOW_DEFINITION_STATUS];

export const WORKFLOW_DEFINITION_STATUS_LABEL: Record<WorkflowDefinitionStatus, string> = {
  DRAFT: '草稿',
  ACTIVE: '已启用',
  DISABLED: '已停用',
};

export const WORKFLOW_INSTANCE_STATUS = {
  RUNNING: 'RUNNING',
  APPROVED: 'APPROVED',
  REJECTED: 'REJECTED',
  WITHDRAWN: 'WITHDRAWN',
} as const;

export type WorkflowInstanceStatus = (typeof WORKFLOW_INSTANCE_STATUS)[keyof typeof WORKFLOW_INSTANCE_STATUS];

export const WORKFLOW_INSTANCE_STATUS_LABEL: Record<WorkflowInstanceStatus, string> = {
  RUNNING: '审批中',
  APPROVED: '已通过',
  REJECTED: '已驳回',
  WITHDRAWN: '已撤回',
};

export const WORKFLOW_INSTANCE_STATUS_TONE: Record<WorkflowInstanceStatus, StatusTone> = {
  RUNNING: 'info',
  APPROVED: 'success',
  REJECTED: 'danger',
  WITHDRAWN: 'neutral',
};

export const WORKFLOW_TASK_STATUS = {
  PENDING: 'PENDING',
  APPROVED: 'APPROVED',
  REJECTED: 'REJECTED',
  CANCELLED: 'CANCELLED',
} as const;

export type WorkflowTaskStatus = (typeof WORKFLOW_TASK_STATUS)[keyof typeof WORKFLOW_TASK_STATUS];

export const WORKFLOW_TASK_STATUS_LABEL: Record<WorkflowTaskStatus, string> = {
  PENDING: '待处理',
  APPROVED: '已同意',
  REJECTED: '已驳回',
  CANCELLED: '已取消',
};

export const WORKFLOW_NODE_TYPE = {
  APPROVAL: 'APPROVAL',
  CC: 'CC',
} as const;

export type WorkflowNodeType = (typeof WORKFLOW_NODE_TYPE)[keyof typeof WORKFLOW_NODE_TYPE];

export const WORKFLOW_APPROVE_MODE = {
  ANY: 'ANY',
  ALL: 'ALL',
} as const;

export type WorkflowApproveMode = (typeof WORKFLOW_APPROVE_MODE)[keyof typeof WORKFLOW_APPROVE_MODE];

export const WORKFLOW_APPROVE_MODE_LABEL: Record<WorkflowApproveMode, string> = {
  ANY: '或签',
  ALL: '会签',
};

export const ERROR_CODES = {
  AUTH_INVALID_CREDENTIALS: 'AUTH_INVALID_CREDENTIALS',
  AUTH_SESSION_EXPIRED: 'AUTH_SESSION_EXPIRED',
  AUTH_MFA_REQUIRED: 'AUTH_MFA_REQUIRED',
  AUTH_MFA_INVALID: 'AUTH_MFA_INVALID',
  AUTH_ACCOUNT_LOCKED: 'AUTH_ACCOUNT_LOCKED',
  AUTH_TOO_MANY_ATTEMPTS: 'AUTH_TOO_MANY_ATTEMPTS',
  AUTH_PASSWORD_CHANGE_REQUIRED: 'AUTH_PASSWORD_CHANGE_REQUIRED',
  PERM_DENIED: 'PERM_DENIED',
  TENANT_CONTEXT_MISSING: 'TENANT_CONTEXT_MISSING',
  VALIDATION_FAILED: 'VALIDATION_FAILED',
  FINANCE_PERIOD_CLOSED: 'FINANCE_PERIOD_CLOSED',
  CONFLICT_IDEMPOTENCY: 'CONFLICT_IDEMPOTENCY',
  CONFLICT_DUPLICATE: 'CONFLICT_DUPLICATE',
  SYSTEM_NOT_FOUND: 'SYSTEM_NOT_FOUND',
  SYSTEM_ERROR: 'SYSTEM_ERROR',
} as const;

export type ErrorCode = (typeof ERROR_CODES)[keyof typeof ERROR_CODES];

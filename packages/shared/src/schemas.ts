import { z } from 'zod';

export const loginSchema = z.object({
  loginName: z.string().min(1).max(64),
  password: z.string().min(8).max(128),
  totp: z.string().trim().regex(/^\d{6}$/, '验证码应为 6 位数字').optional().or(z.literal('')),
});

export type LoginInput = z.infer<typeof loginSchema>;

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1).max(128),
  newPassword: z.string().min(8, '新密码至少 8 位').max(128),
}).refine((v) => v.newPassword !== v.currentPassword, { path: ['newPassword'], message: '新密码不能与当前密码相同' });

export type ChangePasswordInput = z.infer<typeof changePasswordSchema>;

export const sessionUserSchema = z.object({
  userId: z.string().uuid(),
  loginName: z.string(),
  displayName: z.string(),
  tenantId: z.string().uuid(),
  tenantName: z.string(),
  legalEntityId: z.string().uuid().nullable(),
  legalEntityName: z.string().nullable(),
  legalEntityIds: z.array(z.string().uuid()).optional(),
  roles: z.array(z.string()),
  permissions: z.array(z.string()),
  orgUnitId: z.string().uuid().nullable().optional(),
  mustChangePassword: z.boolean().optional(),
  navEntries: z.array(z.string()).nullable().optional(),
});

export const userNavUpdateSchema = z.object({
  entries: z.array(z.string().min(1).max(120)).max(120),
  mode: z.enum(['role', 'custom']).optional(),
}).strict();

export const roleNavUpdateSchema = z.object({
  entries: z.array(z.string().min(1).max(120)).max(120),
  mode: z.enum(['role', 'custom']).optional(),
}).strict();

export type RoleNavUpdateInput = z.infer<typeof roleNavUpdateSchema>;

export type UserNavUpdateInput = z.infer<typeof userNavUpdateSchema>;

export type SessionUser = z.infer<typeof sessionUserSchema>;

export const orgUnitCreateSchema = z.object({
  orgCode: z.string().trim().min(1).max(50),
  orgName: z.string().trim().min(1).max(200),
  orgType: z.enum(['HQ', 'DEPARTMENT', 'BRANCH', 'FACTORY', 'STORE']),
  parentId: z.string().uuid().nullable().optional(),
  legalEntityId: z.string().uuid().nullable().optional(),
});

export type OrgUnitCreateInput = z.infer<typeof orgUnitCreateSchema>;

export const orgUnitUpdateSchema = orgUnitCreateSchema.partial().extend({
  status: z.enum(['ACTIVE', 'DISABLED']).optional(),
});

export type OrgUnitUpdateInput = z.infer<typeof orgUnitUpdateSchema>;

export const userCreateSchema = z.object({
  loginName: z.string().min(1).max(64),
  displayName: z.string().min(1).max(100),
  email: z.string().email().optional().or(z.literal('')),
  password: z.string().min(8).max(128),
  roleIds: z.array(z.string().uuid()).default([]),
  orgUnitId: z.string().uuid().nullable().optional(),
  defaultLegalEntityId: z.string().uuid().nullable().optional(),
  legalEntityIds: z.array(z.string().uuid()).max(200).optional(),
});

export type UserCreateInput = z.infer<typeof userCreateSchema>;

export const userUpdateSchema = z.object({
  displayName: z.string().min(1).max(100).optional(),
  accountStatus: z.enum(['ACTIVE', 'DISABLED']).optional(),
  roleIds: z.array(z.string().uuid()).optional(),
  orgUnitId: z.string().uuid().nullable().optional(),
  defaultLegalEntityId: z.string().uuid().nullable().optional(),
  legalEntityIds: z.array(z.string().uuid()).max(200).optional(),
});

export type UserUpdateInput = z.infer<typeof userUpdateSchema>;

export const userResetPasswordSchema = z.object({
  newPassword: z.string().min(8, '新密码至少 8 位').max(128),
});

export type UserResetPasswordInput = z.infer<typeof userResetPasswordSchema>;

export const legalEntityCreateSchema = z.object({
  entityCode: z.string().trim().min(1).max(50),
  entityName: z.string().trim().min(1).max(200),
  baseCurrency: z.string().trim().regex(/^[A-Z]{3}$/, '本位币须为 3 位大写字母代码').default('CNY'),
  countryCode: z.string().trim().regex(/^[A-Z]{2}$/, '国家代码须为 2 位大写字母').default('CN'),
}).strict();

export type LegalEntityCreateInput = z.infer<typeof legalEntityCreateSchema>;

export const legalEntityUpdateSchema = z.object({
  entityName: z.string().trim().min(1).max(200).optional(),
  baseCurrency: z.string().trim().regex(/^[A-Z]{3}$/, '本位币须为 3 位大写字母代码').optional(),
  countryCode: z.string().trim().regex(/^[A-Z]{2}$/, '国家代码须为 2 位大写字母').optional(),
  status: z.enum(['ACTIVE', 'DISABLED']).optional(),
}).strict();

export type LegalEntityUpdateInput = z.infer<typeof legalEntityUpdateSchema>;

export const switchLegalEntitySchema = z.object({
  legalEntityId: z.string().uuid().nullable(),
}).strict();

export type SwitchLegalEntityInput = z.infer<typeof switchLegalEntitySchema>;

export const workflowConditionSchema = z.object({
  field: z.string().trim().min(1).max(50),
  op: z.enum(['eq', 'ne', 'gt', 'gte', 'lt', 'lte', 'in', 'contains']),
  value: z.union([z.string(), z.number(), z.boolean(), z.array(z.union([z.string(), z.number()]))]),
});

export type WorkflowCondition = z.infer<typeof workflowConditionSchema>;

export const workflowNodeSchema = z.object({
  key: z.string().trim().min(1).max(50).regex(/^[A-Za-z0-9_-]+$/, '节点 key 只能含字母、数字、下划线或连字符'),
  name: z.string().min(1).max(100),
  type: z.enum(['APPROVAL', 'CC']),
  mode: z.enum(['ANY', 'ALL']).optional(),
  assigneeIds: z.array(z.string().uuid()).min(1).max(50),
  condition: workflowConditionSchema.optional(),
});

export type WorkflowNode = z.infer<typeof workflowNodeSchema>;

export const workflowNodesSchema = z
  .array(workflowNodeSchema)
  .min(1)
  .max(50)
  .superRefine((nodes, ctx) => {
    const seen = new Set<string>();
    for (const node of nodes) {
      if (seen.has(node.key)) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: `节点 key 重复：${node.key}` });
      }
      seen.add(node.key);
    }
    if (!nodes.some((node) => node.type === 'APPROVAL')) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: '流程至少需要一个审批节点' });
    }
  });

export const workflowDefinitionCreateSchema = z.object({
  definitionCode: z.string().trim().min(1).max(50),
  definitionName: z.string().trim().min(1).max(200),
  businessType: z.string().trim().min(1).max(50),
  description: z.string().max(1000).optional(),
  nodes: workflowNodesSchema,
});

export type WorkflowDefinitionCreateInput = z.infer<typeof workflowDefinitionCreateSchema>;

export const workflowDefinitionUpdateSchema = z.object({
  definitionName: z.string().trim().min(1).max(200).optional(),
  description: z.string().max(1000).optional(),
  nodes: workflowNodesSchema.optional(),
});

export type WorkflowDefinitionUpdateInput = z.infer<typeof workflowDefinitionUpdateSchema>;

export const workflowInstanceSubmitSchema = z.object({
  definitionId: z.string().uuid(),
  title: z.string().trim().min(1).max(200),
  businessId: z.string().max(100).optional(),
  businessNo: z.string().max(100).optional(),
  variables: z.record(z.string(), z.unknown()).optional(),
});

export type WorkflowInstanceSubmitInput = z.infer<typeof workflowInstanceSubmitSchema>;

export const workflowTaskActionSchema = z.object({
  comment: z.string().max(1000).optional(),
});

export type WorkflowTaskActionInput = z.infer<typeof workflowTaskActionSchema>;

export const workflowInstanceWithdrawSchema = z.object({
  comment: z.string().max(1000).optional(),
});

export type WorkflowInstanceWithdrawInput = z.infer<typeof workflowInstanceWithdrawSchema>;

export const workflowDelegationCreateSchema = z.object({
  delegateId: z.string().uuid(),
  startAt: z.string().datetime({ offset: true }),
  endAt: z.string().datetime({ offset: true }),
});

export type WorkflowDelegationCreateInput = z.infer<typeof workflowDelegationCreateSchema>;

export const workflowEscalationSchema = z.object({
  timeoutHours: z.number().int().min(1).max(720).optional(),
});
export type WorkflowEscalationInput = z.infer<typeof workflowEscalationSchema>;

const decimalString = z.string().regex(/^\d{1,14}(\.\d{1,6})?$/, '请输入最多 14 位整数和 6 位小数的非负数字');
const rateString = z.string().regex(/^(0(\.\d{1,6})?|1(\.0{1,6})?)$/, '税率应为 0 到 1 之间的小数');

export const customerCreateSchema = z.object({
  customerCode: z.string().trim().min(1).max(50),
  customerName: z.string().trim().min(1).max(200),
  customerType: z.enum(['ENTERPRISE', 'INDIVIDUAL']).default('ENTERPRISE'),
  contactName: z.string().max(100).optional().or(z.literal('')),
  contactPhone: z.string().max(50).optional().or(z.literal('')),
  email: z.string().email().optional().or(z.literal('')),
  address: z.string().max(500).optional().or(z.literal('')),
  taxNo: z.string().max(50).optional().or(z.literal('')),
  creditLimit: decimalString.optional(),
  currency: z.string().trim().regex(/^[A-Z]{3}$/, '币种应为三位大写字母').optional(),
});

export type CustomerCreateInput = z.infer<typeof customerCreateSchema>;

export const customerUpdateSchema = customerCreateSchema.partial().extend({
  status: z.enum(['ACTIVE', 'DISABLED']).optional(),
});

export type CustomerUpdateInput = z.infer<typeof customerUpdateSchema>;

export const supplierCreateSchema = z.object({
  supplierCode: z.string().trim().min(1).max(50),
  supplierName: z.string().trim().min(1).max(200),
  supplierType: z.enum(['ENTERPRISE', 'INDIVIDUAL']).default('ENTERPRISE'),
  contactName: z.string().max(100).optional().or(z.literal('')),
  contactPhone: z.string().max(50).optional().or(z.literal('')),
  email: z.string().email().optional().or(z.literal('')),
  address: z.string().max(500).optional().or(z.literal('')),
  taxNo: z.string().max(50).optional().or(z.literal('')),
  bankName: z.string().max(200).optional().or(z.literal('')),
  bankAccount: z.string().max(100).optional().or(z.literal('')),
  riskLevel: z.enum(['LOW', 'MEDIUM', 'HIGH']).optional(),
});

export type SupplierCreateInput = z.infer<typeof supplierCreateSchema>;

export const supplierUpdateSchema = supplierCreateSchema.partial().extend({
  status: z.enum(['ACTIVE', 'DISABLED']).optional(),
});

export type SupplierUpdateInput = z.infer<typeof supplierUpdateSchema>;

export const materialCreateSchema = z.object({
  materialCode: z.string().trim().min(1).max(50),
  materialName: z.string().trim().min(1).max(200),
  materialType: z.enum(['RAW', 'SEMI_FINISHED', 'FINISHED', 'SERVICE']).default('RAW'),
  category: z.string().max(100).optional().or(z.literal('')),
  spec: z.string().max(200).optional().or(z.literal('')),
  uomCode: z.string().trim().min(1).max(20).optional(),
  trackingType: z.enum(['NONE', 'BATCH', 'SERIAL']).optional(),
  shelfLifeDays: z.number().int().min(0).max(36500).optional(),
  standardPrice: decimalString.optional(),
  taxRate: rateString.optional(),
  leadTimeDays: z.number().int().min(0).max(3650).optional(),
  safetyStock: decimalString.optional(),
  minOrderQty: decimalString.optional(),
  remark: z.string().max(1000).optional().or(z.literal('')),
});

export type MaterialCreateInput = z.infer<typeof materialCreateSchema>;

export const materialUpdateSchema = materialCreateSchema.partial().extend({
  shelfLifeDays: z.number().int().min(0).max(36500).nullable().optional(),
  status: z.enum(['ACTIVE', 'DISABLED']).optional(),
});

export type MaterialUpdateInput = z.infer<typeof materialUpdateSchema>;

const quantityInput = decimalString.refine((v) => /[1-9]/.test(v), '数量必须大于 0');

export const salesOrderLineInputSchema = z.object({
  materialId: z.string().uuid(),
  quantity: quantityInput,
  unitPrice: decimalString,
  taxRate: rateString.optional(),
  remark: z.string().max(200).optional().or(z.literal('')),
});

export const salesOrderCreateSchema = z.object({
  customerId: z.string().uuid(),
  businessDate: z.string().date('请输入有效业务日期'),
  currency: z.string().trim().regex(/^[A-Z]{3}$/, '币种应为三位大写字母').optional(),
  remark: z.string().max(1000).optional().or(z.literal('')),
  lines: z.array(salesOrderLineInputSchema).min(1).max(200),
});

export type SalesOrderCreateInput = z.infer<typeof salesOrderCreateSchema>;

export const salesOrderUpdateSchema = salesOrderCreateSchema.extend({
  version: z.number().int().min(1).max(2147483646),
});
export type SalesOrderUpdateInput = z.infer<typeof salesOrderUpdateSchema>;

export const purchaseOrderCreateSchema = z.object({
  supplierId: z.string().uuid(),
  businessDate: z.string().date('请输入有效业务日期'),
  currency: z.string().trim().regex(/^[A-Z]{3}$/, '币种应为三位大写字母').optional(),
  remark: z.string().max(1000).optional().or(z.literal('')),
  budgetId: z.string().uuid().nullable().optional(),
  lines: z.array(salesOrderLineInputSchema).min(1).max(200),
});

export type PurchaseOrderCreateInput = z.infer<typeof purchaseOrderCreateSchema>;

export const purchaseOrderUpdateSchema = purchaseOrderCreateSchema.extend({
  version: z.number().int().min(1).max(2147483646),
  changeReason: z.string().trim().max(500).optional(),
});
export type PurchaseOrderUpdateInput = z.infer<typeof purchaseOrderUpdateSchema>;

export const orderBatchActionSchema = z.object({
  ids: z.array(z.string().uuid()).min(1).max(50),
  action: z.enum(['submit', 'cancel']),
}).strict();
export type OrderBatchActionInput = z.infer<typeof orderBatchActionSchema>;

export const quotationCreateSchema = z.object({
  customerId: z.string().uuid(),
  businessDate: z.string().date('请输入有效报价日期'),
  validUntil: z.string().date('请输入有效有效期').optional().or(z.literal('')),
  currency: z.string().trim().regex(/^[A-Z]{3}$/, '币种应为三位大写字母').optional(),
  remark: z.string().max(1000).optional().or(z.literal('')),
  lines: z.array(salesOrderLineInputSchema).min(1).max(200),
});
export type QuotationCreateInput = z.infer<typeof quotationCreateSchema>;

export const quotationUpdateSchema = quotationCreateSchema.extend({
  version: z.number().int().min(1).max(2147483646),
});
export type QuotationUpdateInput = z.infer<typeof quotationUpdateSchema>;

export const purchaseRequisitionCreateSchema = z.object({
  supplierId: z.string().uuid(),
  businessDate: z.string().date('请输入有效申请日期'),
  currency: z.string().trim().regex(/^[A-Z]{3}$/, '币种应为三位大写字母').optional(),
  remark: z.string().max(1000).optional().or(z.literal('')),
  budgetId: z.string().uuid().nullable().optional(),
  lines: z.array(salesOrderLineInputSchema).min(1).max(200),
});
export type PurchaseRequisitionCreateInput = z.infer<typeof purchaseRequisitionCreateSchema>;

export const purchaseRequisitionUpdateSchema = purchaseRequisitionCreateSchema.extend({
  version: z.number().int().min(1).max(2147483646),
});
export type PurchaseRequisitionUpdateInput = z.infer<typeof purchaseRequisitionUpdateSchema>;

export const purchaseRequisitionReviewSchema = z.object({
  reason: z.string().trim().max(500).optional().or(z.literal('')),
}).strict();
export type PurchaseRequisitionReviewInput = z.infer<typeof purchaseRequisitionReviewSchema>;

export const warehouseCreateSchema = z.object({
  warehouseCode: z.string().trim().min(1).max(50),
  warehouseName: z.string().trim().min(1).max(200),
  address: z.string().max(500).optional().or(z.literal('')),
  managerName: z.string().max(100).optional().or(z.literal('')),
});

export type WarehouseCreateInput = z.infer<typeof warehouseCreateSchema>;

export const inventoryMovementSchema = z.object({
  warehouseId: z.string().uuid(),
  materialId: z.string().uuid(),
  direction: z.enum(['IN', 'OUT']),
  quantity: quantityInput,
  unitCost: decimalString.optional(),
  businessType: z.enum(['PURCHASE_IN', 'SALES_OUT', 'SALES_RETURN', 'PURCHASE_RETURN', 'ADJUSTMENT', 'OPENING', 'OTHER', 'PRODUCTION_ISSUE', 'PRODUCTION_IN', 'QUALITY_IN']).optional(),
  businessDate: z.string().date().optional(),
  batchNo: z.string().trim().max(100).optional().or(z.literal('')),
  expiryDate: z.string().date().optional().or(z.literal('')),
  remark: z.string().max(1000).optional().or(z.literal('')),
});

export type InventoryMovementInput = z.infer<typeof inventoryMovementSchema>;

export const openingStockCreateSchema = z.object({
  warehouseId: z.string().uuid(),
  openingDate: z.string().date(),
  lines: z.array(
    z.object({
      materialId: z.string().uuid(),
      quantity: quantityInput,
      unitCost: decimalString.optional().or(z.literal('')),
      batchNo: z.string().trim().max(100).optional().or(z.literal('')),
      expiryDate: z.string().date().optional().or(z.literal('')),
    }),
  ).min(1).max(200),
});
export type OpeningStockCreateInput = z.infer<typeof openingStockCreateSchema>;

export const bomLineInputSchema = z.object({
  materialId: z.string().uuid(),
  quantity: quantityInput,
  remark: z.string().max(1000).optional().or(z.literal('')),
});

export const bomLinesReplaceSchema = z.object({
  lines: z.array(bomLineInputSchema).max(200),
}).strict();
export type BomLinesReplaceInput = z.infer<typeof bomLinesReplaceSchema>;

export const productionOrderIssueSchema = z.object({
  /** 本次领料对应的产量基准；缺省为剩余未领数量（计划数量 − 已领基准）。 */
  quantity: quantityInput.optional().or(z.literal('')),
  businessDate: z.string().date().optional().or(z.literal('')),
  batches: z.array(z.object({
    materialId: z.string().uuid(),
    batchNo: z.string().trim().max(100).optional().or(z.literal('')),
  })).max(200).optional(),
  remark: z.string().max(1000).optional().or(z.literal('')),
}).strict();
export type ProductionOrderIssueInput = z.infer<typeof productionOrderIssueSchema>;

export const productionOrderCompleteSchema = z.object({
  quantity: quantityInput,
  /** 累计完工不足计划数量时强制结案，剩余成本一并结转。 */
  final: z.boolean().optional(),
  businessDate: z.string().date().optional().or(z.literal('')),
  batchNo: z.string().trim().max(100).optional().or(z.literal('')),
  expiryDate: z.string().date().optional().or(z.literal('')),
  remark: z.string().max(1000).optional().or(z.literal('')),
}).strict();
export type ProductionOrderCompleteInput = z.infer<typeof productionOrderCompleteSchema>;

export const productionOrderCostSchema = z.object({
  laborCost: decimalString.optional().or(z.literal('')),
  overheadCost: decimalString.optional().or(z.literal('')),
  businessDate: z.string().date().optional().or(z.literal('')),
  remark: z.string().max(1000).optional().or(z.literal('')),
}).strict().refine((v) => /[1-9]/.test(v.laborCost ?? '') || /[1-9]/.test(v.overheadCost ?? ''), {
  message: '人工成本与制造费用至少填写一项大于 0 的金额',
});
export type ProductionOrderCostInput = z.infer<typeof productionOrderCostSchema>;

export const inspectionDispositionSchema = z.object({
  dispositionDate: z.string().date().optional().or(z.literal('')),
  unitCost: decimalString.optional().or(z.literal('')),
  remark: z.string().max(1000).optional().or(z.literal('')),
}).strict();
export type InspectionDispositionInput = z.infer<typeof inspectionDispositionSchema>;

const financeAmountSchema = decimalString.refine((v) => /[1-9]/.test(v), '金额必须大于 0');

export const financePaymentCreateSchema = z.object({
  direction: z.enum(['RECEIPT', 'PAYMENT']),
  sourceType: z.enum(['SALES_ORDER', 'PURCHASE_ORDER']),
  sourceId: z.string().uuid(),
  amount: financeAmountSchema,
  paymentDate: z.string().date(),
  method: z.enum(['TRANSFER', 'CASH', 'CHECK', 'OTHER']).optional(),
  accountId: z.string().uuid().optional(),
  remark: z.string().max(1000).optional().or(z.literal('')),
});

export type FinancePaymentCreateInput = z.infer<typeof financePaymentCreateSchema>;

export const financePaymentReviewSchema = z.object({
  reason: z.string().trim().max(500).optional().or(z.literal('')),
}).strict();
export type FinancePaymentReviewInput = z.infer<typeof financePaymentReviewSchema>;

export const bankAccountCreateSchema = z.object({
  accountCode: z.string().trim().min(1).max(50),
  accountName: z.string().trim().min(1).max(100),
  accountType: z.enum(['BANK', 'CASH']).default('BANK'),
  bankName: z.string().max(200).optional().or(z.literal('')),
  accountNo: z.string().max(100).optional().or(z.literal('')),
  currency: z.string().trim().length(3).default('CNY'),
  openingBalance: decimalString.default('0'),
  status: z.enum(['ACTIVE', 'DISABLED']).default('ACTIVE'),
  remark: z.string().max(1000).optional().or(z.literal('')),
});
export type BankAccountCreateInput = z.infer<typeof bankAccountCreateSchema>;

export const bankAccountUpdateSchema = z.object({
  accountName: z.string().trim().min(1).max(100).optional(),
  accountType: z.enum(['BANK', 'CASH']).optional(),
  bankName: z.string().max(200).optional().or(z.literal('')),
  accountNo: z.string().max(100).optional().or(z.literal('')),
  currency: z.string().trim().length(3).optional(),
  openingBalance: decimalString.optional(),
  status: z.enum(['ACTIVE', 'DISABLED']).optional(),
  remark: z.string().max(1000).optional().or(z.literal('')),
});
export type BankAccountUpdateInput = z.infer<typeof bankAccountUpdateSchema>;

export const fundTransferCreateSchema = z.object({
  fromAccountId: z.string().uuid(),
  toAccountId: z.string().uuid(),
  amount: financeAmountSchema,
  transferDate: z.string().date(),
  remark: z.string().max(1000).optional().or(z.literal('')),
});
export type FundTransferCreateInput = z.infer<typeof fundTransferCreateSchema>;

const bankStatementLineSchema = z.object({
  transactionDate: z.string().date(),
  direction: z.enum(['IN', 'OUT']),
  amount: financeAmountSchema,
  counterpartyName: z.string().max(200).optional().or(z.literal('')),
  summary: z.string().max(300).optional().or(z.literal('')),
  bankRef: z.string().max(100).optional().or(z.literal('')),
});

export const bankStatementImportSchema = z.object({
  accountId: z.string().uuid(),
  lines: z.array(bankStatementLineSchema).min(1).max(500),
});
export type BankStatementImportInput = z.infer<typeof bankStatementImportSchema>;

export const exchangeRateCreateSchema = z.object({
  currency: z.string().trim().min(3).max(3),
  rate: z.string().regex(/^\d{1,12}(\.\d{1,8})?$/, '汇率格式不正确'),
  effectiveDate: z.string().date(),
  remark: z.string().max(1000).optional().or(z.literal('')),
});
export type ExchangeRateCreateInput = z.infer<typeof exchangeRateCreateSchema>;

export const notificationChannelUpsertSchema = z.object({
  channelType: z.enum(['WECOM', 'DINGTALK', 'GENERIC', 'EMAIL']),
  webhookUrl: z.string().trim().url().max(500).optional().default(''),
  secret: z.string().max(200).optional(),
  smtpHost: z.string().trim().min(1).max(200).optional(),
  smtpPort: z.number().int().min(1).max(65535).optional(),
  smtpUser: z.string().trim().max(200).optional(),
  smtpPassword: z.string().max(200).optional(),
  smtpFrom: z.string().trim().max(200).optional(),
  smtpSecure: z.boolean().optional(),
  enabled: z.boolean().default(true),
}).superRefine((v, ctx) => {
  if (v.channelType !== 'EMAIL' && !v.webhookUrl) {
    ctx.addIssue({ code: 'custom', path: ['webhookUrl'], message: '请填写 Webhook 地址' });
  }
  if (v.channelType === 'EMAIL') {
    if (!v.smtpHost) ctx.addIssue({ code: 'custom', path: ['smtpHost'], message: '请填写 SMTP 服务器' });
    if (!v.smtpPort) ctx.addIssue({ code: 'custom', path: ['smtpPort'], message: '请填写 SMTP 端口' });
    if (!v.smtpFrom) ctx.addIssue({ code: 'custom', path: ['smtpFrom'], message: '请填写发件人邮箱' });
  }
});
export type NotificationChannelUpsertInput = z.infer<typeof notificationChannelUpsertSchema>;

export const userNotifyEmailSchema = z.object({
  notifyEmail: z.string().trim().email('请输入有效的邮箱地址').max(200).nullable(),
});

export const portalTokenCreateSchema = z.object({
  partyType: z.enum(['SUPPLIER', 'CUSTOMER']),
  partyId: z.string().uuid(),
  expiresAt: z.string().datetime({ offset: true }).optional().or(z.literal('')),
  remark: z.string().max(1000).optional().or(z.literal('')),
});
export type PortalTokenCreateInput = z.infer<typeof portalTokenCreateSchema>;

export const portalRemarkSchema = z.object({
  remark: z.string().max(500).optional().or(z.literal('')),
});

export const portalFeedbackSchema = z.object({
  orderNo: z.string().max(50).optional().or(z.literal('')),
  content: z.string().trim().min(1).max(500),
});
export type PortalFeedbackInput = z.infer<typeof portalFeedbackSchema>;

const dataSourceUrlSchema = z
  .string()
  .trim()
  .url()
  .max(500)
  .refine((u) => /^https?:\/\//i.test(u), '仅支持 http/https 地址');
const dataSourceAuthTypeSchema = z.enum(['NONE', 'API_KEY', 'BEARER']);
const dataSourceTypeSchema = z.enum(['REST_JSON', 'CSV_URL']);
const dataSourceTargetSchema = z.enum(['customers', 'suppliers', 'materials']);

export const dataSourceCreateSchema = z.object({
  code: z.string().trim().min(1).max(50).regex(/^[A-Za-z0-9_-]+$/, '编码仅支持字母、数字、下划线和连字符'),
  name: z.string().trim().min(1).max(100),
  sourceType: dataSourceTypeSchema,
  url: dataSourceUrlSchema,
  authType: dataSourceAuthTypeSchema.default('NONE'),
  authToken: z.string().max(500).optional().or(z.literal('')),
  targetKind: dataSourceTargetSchema,
  enabled: z.boolean().default(true),
  remark: z.string().max(1000).optional().or(z.literal('')),
});
export type DataSourceCreateInput = z.infer<typeof dataSourceCreateSchema>;

export const dataSourceUpdateSchema = z.object({
  name: z.string().trim().min(1).max(100).optional(),
  sourceType: dataSourceTypeSchema.optional(),
  url: dataSourceUrlSchema.optional(),
  authType: dataSourceAuthTypeSchema.optional(),
  authToken: z.string().max(500).optional().or(z.literal('')),
  targetKind: dataSourceTargetSchema.optional(),
  enabled: z.boolean().optional(),
  remark: z.string().max(1000).optional().or(z.literal('')),
});
export type DataSourceUpdateInput = z.infer<typeof dataSourceUpdateSchema>;

const fulfillmentLineSchema = z.object({
  lineId: z.string().uuid(),
  quantity: quantityInput,
  batchNo: z.string().trim().max(100).optional().or(z.literal('')),
  expiryDate: z.string().date().optional().or(z.literal('')),
});

export const goodsReceiptCreateSchema = z.object({
  warehouseId: z.string().uuid(),
  receiptDate: z.string().date(),
  remark: z.string().max(1000).optional().or(z.literal('')),
  lines: z.array(fulfillmentLineSchema).min(1).max(200),
});
export type GoodsReceiptCreateInput = z.infer<typeof goodsReceiptCreateSchema>;

export const deliveryCreateSchema = z.object({
  warehouseId: z.string().uuid(),
  deliveryDate: z.string().date(),
  remark: z.string().max(1000).optional().or(z.literal('')),
  lines: z.array(fulfillmentLineSchema).min(1).max(200),
});
export type DeliveryCreateInput = z.infer<typeof deliveryCreateSchema>;

export const salesReturnCreateSchema = z.object({
  warehouseId: z.string().uuid(),
  returnDate: z.string().date(),
  reason: z.string().max(300).optional().or(z.literal('')),
  remark: z.string().max(1000).optional().or(z.literal('')),
  lines: z.array(fulfillmentLineSchema).min(1).max(200),
});
export type SalesReturnCreateInput = z.infer<typeof salesReturnCreateSchema>;

export const purchaseReturnCreateSchema = z.object({
  warehouseId: z.string().uuid(),
  returnDate: z.string().date(),
  reason: z.string().max(300).optional().or(z.literal('')),
  remark: z.string().max(1000).optional().or(z.literal('')),
  lines: z.array(fulfillmentLineSchema).min(1).max(200),
});
export type PurchaseReturnCreateInput = z.infer<typeof purchaseReturnCreateSchema>;

export const expenseClaimLineInputSchema = z.object({
  expenseType: z.enum(['TRAVEL', 'MEAL', 'OFFICE', 'OTHER']).default('OTHER'),
  description: z.string().trim().min(1).max(300),
  amount: decimalString.refine((v) => /[1-9]/.test(v), '金额必须大于 0'),
  occurredDate: z.string().date(),
  remark: z.string().max(200).optional().or(z.literal('')),
});

export const expenseClaimCreateSchema = z.object({
  businessDate: z.string().date(),
  remark: z.string().max(1000).optional().or(z.literal('')),
  lines: z.array(expenseClaimLineInputSchema).min(1).max(100),
});
export type ExpenseClaimCreateInput = z.infer<typeof expenseClaimCreateSchema>;

const roleScopeTypeSchema = z.enum(['ALL', 'DEPT_AND_SUB', 'DEPT', 'SELF']);

export const roleCreateSchema = z.object({
  roleCode: z.string().trim().min(1).max(50).regex(/^[A-Za-z0-9_-]+$/, '角色编码仅支持字母、数字、下划线和连字符'),
  roleName: z.string().trim().min(1).max(100),
  scopeType: roleScopeTypeSchema.optional(),
});
export type RoleCreateInput = z.infer<typeof roleCreateSchema>;

export const roleUpdateSchema = z.object({
  roleName: z.string().trim().min(1).max(100).optional(),
  scopeType: roleScopeTypeSchema.optional(),
}).refine((v) => v.roleName !== undefined || v.scopeType !== undefined, { message: '至少修改一个字段' });
export type RoleUpdateInput = z.infer<typeof roleUpdateSchema>;

export const rolePermissionsUpdateSchema = z.object({
  permissionIds: z.array(z.string().uuid()).max(500),
});
export type RolePermissionsUpdateInput = z.infer<typeof rolePermissionsUpdateSchema>;


const journalLineInputSchema = z.object({
  accountId: z.string().uuid(),
  summary: z.string().max(200).optional().or(z.literal('')),
  debit: decimalString.optional(),
  credit: decimalString.optional(),
  departmentId: z.string().uuid().nullable().optional(),
  projectId: z.string().uuid().nullable().optional(),
  customerId: z.string().uuid().nullable().optional(),
  supplierId: z.string().uuid().nullable().optional(),
});

export const journalEntryCreateSchema = z.object({
  voucherDate: z.string().date(),
  description: z.string().trim().min(1).max(300),
  lines: z.array(journalLineInputSchema).min(2).max(200),
  counterpartyLegalEntityId: z.string().uuid().nullable().optional(),
  currency: z.string().trim().regex(/^[A-Z]{3}$/, '币种应为三位大写字母').optional(),
  exchangeRate: decimalString.optional(),
});
export type JournalEntryCreateInput = z.infer<typeof journalEntryCreateSchema>;

export const accountingPeriodSchema = z.string().regex(/^[1-9]\d{3}-(0[1-9]|1[0-2])$/, '期间格式为 YYYY-MM');
export const fiscalYearSchema = z.string().regex(/^[1-9]\d{3}$/, '年度格式为 YYYY');
export const accountingPeriodQuerySchema = z.object({
  year: z.coerce.number().int().min(1000).max(9999),
});
export const accountingPeriodActionSchema = z.object({ reason: z.string().trim().min(1, '请填写原因').max(500) }).strict();
export const journalReverseSchema = z.object({
  voucherDate: z.string().date(),
  reason: z.string().trim().min(1, '请填写冲销原因').max(500),
}).strict();
export type JournalReverseInput = z.infer<typeof journalReverseSchema>;

export const consolidationEliminationCreateSchema = z.object({
  period: accountingPeriodSchema,
  description: z.string().trim().min(1, '请填写抵销说明').max(300),
  debitAccountCode: z.string().trim().min(1, '请填写借方科目编码').max(20),
  creditAccountCode: z.string().trim().min(1, '请填写贷方科目编码').max(20),
  amount: decimalString.refine((v) => Number(v) > 0, '金额必须大于 0'),
}).strict().refine((v) => v.debitAccountCode !== v.creditAccountCode, {
  path: ['creditAccountCode'],
  message: '借贷科目不能相同',
});
export type ConsolidationEliminationCreateInput = z.infer<typeof consolidationEliminationCreateSchema>;

export const assetDisposalSchema = z.object({
  disposalDate: z.string().date(),
  disposalAmount: decimalString.default('0'),
  reason: z.string().trim().min(1, '请填写处置原因').max(500),
}).strict();
export type AssetDisposalInput = z.infer<typeof assetDisposalSchema>;

export const assetImpairmentSchema = z.object({
  impairmentDate: z.string().date(),
  amount: decimalString.refine((v) => Number(v) > 0, '减值金额必须大于 0'),
  reason: z.string().trim().min(1, '请填写减值原因').max(500),
}).strict();
export type AssetImpairmentInput = z.infer<typeof assetImpairmentSchema>;

export const productionOutputInputSchema = z.object({
  outputType: z.enum(['CO_PRODUCT', 'BY_PRODUCT']),
  productName: z.string().trim().min(1).max(200),
  materialId: z.string().uuid().optional().or(z.literal('')),
  quantity: quantityInput,
  allocatedCost: decimalString.default('0'),
});
export const productionOutputsSchema = z.object({ outputs: z.array(productionOutputInputSchema).max(50) }).strict();
export type ProductionOutputsInput = z.infer<typeof productionOutputsSchema>;

export const manufacturingOverheadCreateSchema = z.object({
  period: accountingPeriodSchema,
  description: z.string().trim().min(1).max(300),
  amount: decimalString.refine((v) => Number(v) > 0, '金额必须大于 0'),
}).strict();
export type ManufacturingOverheadCreateInput = z.infer<typeof manufacturingOverheadCreateSchema>;

export const manufacturingOverheadAllocateSchema = z.object({
  allocations: z.array(z.object({
    productionOrderId: z.string().uuid(),
    amount: decimalString.refine((v) => Number(v) > 0, '分摊金额必须大于 0'),
  })).min(1).max(200),
  businessDate: z.string().date().optional().or(z.literal('')),
}).strict();
export type ManufacturingOverheadAllocateInput = z.infer<typeof manufacturingOverheadAllocateSchema>;

export const manufacturingOverheadAllocateByHoursSchema = z.object({
  businessDate: z.string().date().optional().or(z.literal('')),
  dryRun: z.boolean().optional(),
}).strict();
export type ManufacturingOverheadAllocateByHoursInput = z.infer<typeof manufacturingOverheadAllocateByHoursSchema>;

export const productionReworkSchema = z.object({
  quantity: quantityInput,
  reason: z.string().trim().min(1).max(500),
  cost: decimalString.default('0'),
  businessDate: z.string().date().optional().or(z.literal('')),
}).strict();
export type ProductionReworkInput = z.infer<typeof productionReworkSchema>;

export const contractChangeCreateSchema = z.object({
  changeNo: z.string().trim().min(1).max(50),
  changeDate: z.string().date().optional().or(z.literal('')),
  changeAmount: z.string().regex(/^-?\d{1,14}(\.\d{1,6})?$/, '请输入最多 14 位整数和 6 位小数的金额'),
  description: z.string().trim().max(500).optional().or(z.literal('')),
}).strict();
export type ContractChangeCreateInput = z.infer<typeof contractChangeCreateSchema>;

export const budgetOccupationCreateSchema = z.object({
  amount: decimalString.refine((v) => Number(v) > 0, '占用金额必须大于 0'),
  description: z.string().trim().max(500).optional().or(z.literal('')),
  occurredDate: z.string().date().optional().or(z.literal('')),
}).strict();
export type BudgetOccupationCreateInput = z.infer<typeof budgetOccupationCreateSchema>;

export const ledgerAccountCreateSchema = z.object({
  accountCode: z.string().trim().min(1).max(20).regex(/^[A-Za-z0-9.-]+$/, '科目编码格式不正确'),
  accountName: z.string().trim().min(1).max(100),
  accountType: z.enum(['ASSET', 'LIABILITY', 'EQUITY', 'REVENUE', 'EXPENSE']),
});
export type LedgerAccountCreateInput = z.infer<typeof ledgerAccountCreateSchema>;

export const invoiceCreateSchema = z.object({
  invoiceType: z.enum(['SALES', 'PURCHASE']),
  sourceOrderId: z.string().uuid(),
  invoiceDate: z.string().date(),
  remark: z.string().max(1000).optional().or(z.literal('')),
});
export type InvoiceCreateInput = z.infer<typeof invoiceCreateSchema>;

const stockOpLineSchema = z.object({ materialId: z.string().uuid(), quantity: quantityInput });

export const stockTransferCreateSchema = z.object({
  fromWarehouseId: z.string().uuid(),
  toWarehouseId: z.string().uuid(),
  transferDate: z.string().date(),
  remark: z.string().max(1000).optional().or(z.literal('')),
  lines: z.array(stockOpLineSchema).min(1).max(200),
});
export type StockTransferCreateInput = z.infer<typeof stockTransferCreateSchema>;

export const stockCountCreateSchema = z.object({
  warehouseId: z.string().uuid(),
  countDate: z.string().date(),
  remark: z.string().max(1000).optional().or(z.literal('')),
  lines: z.array(z.object({ materialId: z.string().uuid(), countedQty: decimalString })).min(1).max(500),
});
export type StockCountCreateInput = z.infer<typeof stockCountCreateSchema>;

export const stockCountReviewSchema = z.object({
  reason: z.string().trim().max(500).optional().or(z.literal('')),
}).strict();
export type StockCountReviewInput = z.infer<typeof stockCountReviewSchema>;

/** 支持打印与附件的单据实体类型。 */
export const DOCUMENT_ENTITY_TYPES = ['sales-order', 'purchase-order', 'expense-claim', 'journal-entry'] as const;
export type DocumentEntityType = (typeof DOCUMENT_ENTITY_TYPES)[number];

export const DOCUMENT_ENTITY_LABEL: Record<DocumentEntityType, string> = {
  'sales-order': '销售订单',
  'purchase-order': '采购订单',
  'expense-claim': '费用报销单',
  'journal-entry': '记账凭证',
};

/** 支持附件上传的实体类型（单据 / 主数据 / 扩展业务 / CRM）。 */
export const ATTACHMENT_ENTITY_TYPES = [
  'sales-order', 'purchase-order', 'expense-claim', 'journal-entry',
  'customer', 'supplier', 'material',
  'contract', 'project', 'budget', 'inspection', 'asset', 'employee', 'bom', 'production-order', 'store', 'ecommerce-order',
  'crm-lead', 'crm-opportunity', 'crm-activity',
] as const;
export type AttachmentEntityType = (typeof ATTACHMENT_ENTITY_TYPES)[number];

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

export const mfaCodeSchema = z.object({
  code: z.string().trim().regex(/^\d{6}$/, '验证码应为 6 位数字'),
});
export type MfaCodeInput = z.infer<typeof mfaCodeSchema>;

export const printFieldSchema = z.object({
  label: z.string().trim().min(1).max(50),
  field: z.string().trim().min(1).max(60),
});

export const printTemplateConfigSchema = z.object({
  title: z.string().trim().min(1).max(100),
  companyName: z.string().trim().max(200).optional().or(z.literal('')),
  headerFields: z.array(printFieldSchema).max(30),
  lineColumns: z.array(printFieldSchema.extend({ align: z.enum(['left', 'right', 'center']).optional() })).max(30),
  footerFields: z.array(printFieldSchema).max(30).optional(),
  note: z.string().max(1000).optional().or(z.literal('')),
});
export type PrintTemplateConfig = z.infer<typeof printTemplateConfigSchema>;

export const printTemplateCreateSchema = z.object({
  entityType: z.enum(DOCUMENT_ENTITY_TYPES),
  name: z.string().trim().min(1).max(100),
  config: printTemplateConfigSchema,
});
export type PrintTemplateCreateInput = z.infer<typeof printTemplateCreateSchema>;

export const printTemplateUpdateSchema = z.object({
  name: z.string().trim().min(1).max(100).optional(),
  config: printTemplateConfigSchema.optional(),
});
export type PrintTemplateUpdateInput = z.infer<typeof printTemplateUpdateSchema>;

export const printRecordCreateSchema = z.object({
  entityType: z.enum(DOCUMENT_ENTITY_TYPES),
  entityId: z.string().uuid(),
  templateId: z.string().uuid().nullable().optional(),
  templateName: z.string().max(100).optional().or(z.literal('')),
});
export type PrintRecordCreateInput = z.infer<typeof printRecordCreateSchema>;

export const attachmentCreateSchema = z.object({
  entityType: z.enum(ATTACHMENT_ENTITY_TYPES),
  entityId: z.string().uuid(),
  fileName: z.string().trim().min(1).max(200),
  mimeType: z.string().trim().max(100).optional().or(z.literal('')),
  contentBase64: z.string().min(1),
});
export type AttachmentCreateInput = z.infer<typeof attachmentCreateSchema>;

export const scheduledJobUpdateSchema = z.object({
  enabled: z.boolean().optional(),
  intervalSeconds: z.number().int().min(5).max(2592000).optional(),
});
export type ScheduledJobUpdateInput = z.infer<typeof scheduledJobUpdateSchema>;

// ------------------------------------------------------------------ 自定义字段

export const CUSTOM_FIELD_OBJECT_TYPES = [
  'customer', 'supplier', 'material',
  'contract', 'project', 'budget', 'inspection', 'asset', 'employee', 'bom', 'production-order', 'store', 'ecommerce-order',
  'crm-lead', 'crm-opportunity', 'crm-activity',
] as const;
export type CustomFieldObjectType = (typeof CUSTOM_FIELD_OBJECT_TYPES)[number];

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

export const CUSTOM_FIELD_TYPE_LABEL = {
  TEXT: '文本',
  NUMBER: '数字',
  DATE: '日期',
  BOOLEAN: '是/否',
  SELECT: '下拉选项',
} as const;

export const customFieldTypeSchema = z.enum(['TEXT', 'NUMBER', 'DATE', 'BOOLEAN', 'SELECT']);

const customFieldBase = {
  fieldName: z.string().trim().min(1).max(50),
  fieldType: customFieldTypeSchema,
  required: z.boolean().optional(),
  options: z.array(z.string().trim().min(1).max(50)).max(50).optional(),
  sortOrder: z.number().int().min(0).max(9999).optional(),
  enabled: z.boolean().optional(),
};

export const customFieldCreateSchema = z.object({
  objectType: z.enum(CUSTOM_FIELD_OBJECT_TYPES),
  fieldCode: z
    .string()
    .trim()
    .regex(/^[A-Za-z][A-Za-z0-9_]{0,29}$/, '字段编码需以字母开头，可含字母、数字、下划线，最长 30'),
  ...customFieldBase,
}).superRefine((value, ctx) => {
  if (value.fieldType === 'SELECT' && (!value.options || value.options.length < 2)) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['options'], message: '下拉选项至少需要 2 项' });
  }
});
export type CustomFieldCreateInput = z.infer<typeof customFieldCreateSchema>;

export const customFieldUpdateSchema = z
  .object({
    fieldName: customFieldBase.fieldName.optional(),
    fieldType: customFieldTypeSchema.optional(),
    required: z.boolean().optional(),
    options: customFieldBase.options,
    sortOrder: customFieldBase.sortOrder,
    enabled: z.boolean().optional(),
  })
  .superRefine((value, ctx) => {
    if (value.fieldType === 'SELECT' && value.options !== undefined && value.options.length < 2) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['options'], message: '下拉选项至少需要 2 项' });
    }
  });
export type CustomFieldUpdateInput = z.infer<typeof customFieldUpdateSchema>;

export const customFieldValuesSetSchema = z.object({
  objectType: z.enum(CUSTOM_FIELD_OBJECT_TYPES),
  objectId: z.string().uuid(),
  values: z.record(z.unknown()),
});
export type CustomFieldValuesSetInput = z.infer<typeof customFieldValuesSetSchema>;

// ------------------------------------------------------------------ 报表订阅

export const REPORT_SUBSCRIPTION_TYPES = ['SALES_SUMMARY', 'PURCHASE_SUMMARY', 'INVENTORY_SUMMARY', 'TAX_SUMMARY'] as const;
export type ReportSubscriptionType = (typeof REPORT_SUBSCRIPTION_TYPES)[number];

export const REPORT_SUBSCRIPTION_TYPE_LABEL: Record<ReportSubscriptionType, string> = {
  SALES_SUMMARY: '销售概览',
  PURCHASE_SUMMARY: '采购概览',
  INVENTORY_SUMMARY: '库存概览',
  TAX_SUMMARY: '税务概览',
};

export const reportSubscriptionCreateSchema = z.object({
  name: z.string().trim().min(1).max(100),
  reportType: z.enum(REPORT_SUBSCRIPTION_TYPES),
  intervalMinutes: z.number().int().min(5).max(10080).default(1440),
  enabled: z.boolean().default(true),
});
export type ReportSubscriptionCreateInput = z.infer<typeof reportSubscriptionCreateSchema>;

export const reportSubscriptionUpdateSchema = z.object({
  name: z.string().trim().min(1).max(100).optional(),
  intervalMinutes: z.number().int().min(5).max(10080).optional(),
  enabled: z.boolean().optional(),
});
export type ReportSubscriptionUpdateInput = z.infer<typeof reportSubscriptionUpdateSchema>;

// ------------------------------------------------------------------ 数据备份 / 第三方集成

export const backupCreateSchema = z.object({
  note: z.string().trim().max(300).optional().or(z.literal('')),
});
export type BackupCreateInput = z.infer<typeof backupCreateSchema>;

export const INTEGRATION_PROVIDERS = ['BANK_API', 'E_SIGN', 'INVOICE_OCR', 'WECOM_APP'] as const;
export type IntegrationProvider = (typeof INTEGRATION_PROVIDERS)[number];

export interface IntegrationFieldDef {
  key: string;
  label: string;
  secret?: boolean;
  placeholder?: string;
}

export const INTEGRATION_PROVIDER_META: Record<
  IntegrationProvider,
  { name: string; description: string; fields: IntegrationFieldDef[] }
> = {
  BANK_API: {
    name: '银行 API 直连',
    description: '银企直连适配层：账户余额与流水查询（按银行规范补充具体接口路径与签名）。',
    fields: [
      { key: 'baseUrl', label: '接口根地址', placeholder: 'https://bank.example.com/api' },
      { key: 'appId', label: '应用 / 商户 ID' },
      { key: 'secretKey', label: '应用密钥', secret: true },
      { key: 'accountNo', label: '默认账号（可选）' },
    ],
  },
  E_SIGN: {
    name: '电子签章',
    description: '合同与单据电子签章适配层。',
    fields: [
      { key: 'baseUrl', label: '接口根地址', placeholder: 'https://esign.example.com/api' },
      { key: 'appId', label: '应用 ID' },
      { key: 'appSecret', label: '应用密钥', secret: true },
    ],
  },
  INVOICE_OCR: {
    name: '发票 OCR 识别',
    description: '发票票面识别与查验适配层。',
    fields: [
      { key: 'baseUrl', label: '接口根地址', placeholder: 'https://ocr.example.com/v1' },
      { key: 'apiKey', label: 'API Key', secret: true },
    ],
  },
  WECOM_APP: {
    name: '企业微信正式应用',
    description: '企业微信自建应用消息推送（群机器人 Webhook 之外的正式通道）。',
    fields: [
      { key: 'corpId', label: '企业 CorpID' },
      { key: 'agentId', label: '应用 AgentID' },
      { key: 'corpSecret', label: '应用 Secret', secret: true },
    ],
  },
};

export const integrationUpdateSchema = z.object({
  enabled: z.boolean().optional(),
  config: z.record(z.unknown()).optional(),
  secrets: z.record(z.string().max(2000)).optional(),
});
export type IntegrationUpdateInput = z.infer<typeof integrationUpdateSchema>;

// ------------------------------------------------------------------ 业务自动化

export const AUTOMATION_TRIGGERS = [
  'SALES_ORDER_APPROVED',
  'PURCHASE_ORDER_APPROVED',
  'SALES_ORDER_COMPLETED',
  'PURCHASE_ORDER_COMPLETED',
  'INVOICE_ISSUED',
  'PAYMENT_REGISTERED',
  'AI_TASK_SUCCEEDED',
] as const;
export type AutomationTriggerType = (typeof AUTOMATION_TRIGGERS)[number];

export const AUTOMATION_TRIGGER_LABEL: Record<AutomationTriggerType, string> = {
  SALES_ORDER_APPROVED: '销售订单批准',
  PURCHASE_ORDER_APPROVED: '采购订单批准',
  SALES_ORDER_COMPLETED: '销售订单完成',
  PURCHASE_ORDER_COMPLETED: '采购订单完成',
  INVOICE_ISSUED: '发票开具',
  PAYMENT_REGISTERED: '收付款登记',
  AI_TASK_SUCCEEDED: 'AI 定时任务执行成功',
};

export const AUTOMATION_ACTIONS = [
  'NOTIFY', 'AUTO_INVOICE', 'CREATE_DRAFT_PO', 'CREATE_DRAFT_DELIVERY', 'CREATE_TODO',
] as const;
export type AutomationActionType = (typeof AUTOMATION_ACTIONS)[number];

export const AUTOMATION_ACTION_LABEL: Record<AutomationActionType, string> = {
  NOTIFY: '发送站内通知',
  AUTO_INVOICE: '自动开具发票',
  CREATE_DRAFT_PO: '生成采购订单草稿',
  CREATE_DRAFT_DELIVERY: '生成发货单草稿',
  CREATE_TODO: '创建待办提醒',
};

// NUMERIC(20,6) 的相邻数值可能映射为同一个 JS Number，按定长十进制串比较。
function decimalKey(value: string) {
  const [whole, fraction = ''] = value.split('.');
  return whole.padStart(14, '0') + fraction.padEnd(6, '0');
}

export const automationConditionsSchema = z.object({
  minAmount: decimalString.optional().or(z.literal('')),
  maxAmount: decimalString.optional().or(z.literal('')),
  partyId: z.string().uuid().optional().or(z.literal('')),
  warehouseId: z.string().uuid().optional().or(z.literal('')),
  materialId: z.string().uuid().optional().or(z.literal('')),
  status: z.string().trim().max(30).optional().or(z.literal('')),
  orgUnitId: z.string().uuid().optional().or(z.literal('')),
  initiatorId: z.string().uuid().optional().or(z.literal('')),
}).strict().refine(({ minAmount, maxAmount }) => !minAmount || !maxAmount || decimalKey(minAmount) <= decimalKey(maxAmount), {
  path: ['maxAmount'], message: '金额下限不能大于上限',
});
export type AutomationConditions = z.infer<typeof automationConditionsSchema>;

export const automationActionConfigSchema = z.object({
  roleId: z.string().uuid().nullable().optional(),
  orgUnitId: z.string().uuid().nullable().optional(),
  userId: z.string().uuid().nullable().optional(),
  title: z.string().trim().max(200).nullable().optional(),
  content: z.string().trim().max(500).nullable().optional(),
  supplierId: z.string().uuid().nullable().optional(),
  warehouseId: z.string().uuid().nullable().optional(),
}).strict();
export type AutomationActionConfig = z.infer<typeof automationActionConfigSchema>;

const orderTrigger = (trigger: string) =>
  trigger.startsWith('SALES_ORDER') || trigger.startsWith('PURCHASE_ORDER');

const checkActionTrigger = (value: { triggerType: string; actionType: string }, ctx: z.RefinementCtx) => {
  if (value.actionType === 'AUTO_INVOICE' && !orderTrigger(value.triggerType)) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['actionType'], message: '自动开票仅支持订单类触发（销售/采购订单批准或完成）' });
  }
  if (value.actionType === 'CREATE_DRAFT_DELIVERY' && !value.triggerType.startsWith('SALES_ORDER')) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['actionType'], message: '生成发货单草稿仅支持销售订单触发' });
  }
  if (value.actionType === 'CREATE_DRAFT_PO' && !value.triggerType.startsWith('PURCHASE_ORDER')) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['actionType'], message: '生成采购订单草稿仅支持采购订单触发' });
  }
};

export const automationRuleCreateSchema = z
  .object({
    name: z.string().trim().min(1).max(100),
    triggerType: z.enum(AUTOMATION_TRIGGERS),
    actionType: z.enum(AUTOMATION_ACTIONS),
    conditions: automationConditionsSchema.optional(),
    actionConfig: automationActionConfigSchema.optional(),
    enabled: z.boolean().optional(),
  })
  .superRefine(checkActionTrigger);
export type AutomationRuleCreateInput = z.infer<typeof automationRuleCreateSchema>;

export const automationRuleUpdateSchema = z.object({
  name: z.string().trim().min(1).max(100).optional(),
  conditions: automationConditionsSchema.optional(),
  actionType: z.enum(AUTOMATION_ACTIONS).optional(),
  actionConfig: automationActionConfigSchema.optional(),
  enabled: z.boolean().optional(),
});
export type AutomationRuleUpdateInput = z.infer<typeof automationRuleUpdateSchema>;

export const automationRuleDryRunSchema = z.object({
  triggerType: z.enum(AUTOMATION_TRIGGERS),
  entityId: z.string().uuid(),
});
export type AutomationRuleDryRunInput = z.infer<typeof automationRuleDryRunSchema>;

export const reorderPolicyCreateSchema = z
  .object({
    warehouseId: z.string().uuid(),
    materialId: z.string().uuid(),
    supplierId: z.string().uuid(),
    minQty: decimalString,
    maxQty: quantityInput,
    enabled: z.boolean().optional(),
  })
  .superRefine((value, ctx) => {
    if (decimalKey(value.maxQty) <= decimalKey(value.minQty)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['maxQty'], message: '补货目标数量必须大于再订货点' });
    }
  });
export type ReorderPolicyCreateInput = z.infer<typeof reorderPolicyCreateSchema>;

export const reorderPolicyUpdateSchema = z.object({
  supplierId: z.string().uuid().optional(),
  minQty: decimalString.optional(),
  maxQty: quantityInput.optional(),
  enabled: z.boolean().optional(),
});
export type ReorderPolicyUpdateInput = z.infer<typeof reorderPolicyUpdateSchema>;

// ------------------------------------------------------------------ AI 定时任务（可视化频率，不使用 cron 表达式）
export const aiTaskScheduleConfigSchema = z.object({
  kind: z.enum(['INTERVAL', 'DAILY', 'WEEKLY', 'MONTHLY', 'ONE_TIME']),
  intervalSeconds: z.number().int().min(60).max(2592000).optional(),
  timeOfDay: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).optional(),
  daysOfWeek: z.array(z.number().int().min(1).max(7)).max(7).optional(),
  dayOfMonth: z.number().int().min(1).max(31).optional(),
  runAt: z.string().datetime({ offset: true }).optional(),
  timeZoneOffsetMinutes: z.number().int().min(-720).max(840).optional(),
}).strict().superRefine((value, ctx) => {
  if (value.kind === 'INTERVAL' && !value.intervalSeconds) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['intervalSeconds'], message: '请选择重复间隔' });
  }
  if (['DAILY', 'WEEKLY', 'MONTHLY'].includes(value.kind) && !value.timeOfDay) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['timeOfDay'], message: '请选择执行时间' });
  }
  if (value.kind === 'WEEKLY' && (!value.daysOfWeek || value.daysOfWeek.length === 0)) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['daysOfWeek'], message: '请至少选择一天' });
  }
  if (value.kind === 'MONTHLY' && !value.dayOfMonth) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['dayOfMonth'], message: '请选择每月的日期' });
  }
  if (value.kind === 'ONE_TIME' && !value.runAt) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['runAt'], message: '请选择执行时间' });
  }
});
export type AiTaskScheduleConfig = z.infer<typeof aiTaskScheduleConfigSchema>;

const aiTaskCommon = {
  name: z.string().trim().min(1).max(100),
  question: z.string().trim().min(1).max(2000),
  scheduleConfig: aiTaskScheduleConfigSchema,
  conversationId: z.string().uuid().nullable().optional(),
  ragMode: z.enum(['off', 'auto', 'force']).nullable().optional(),
  outputStyle: z.enum(['concise', 'standard', 'detailed']).nullable().optional(),
  kbIds: z.array(z.string().uuid()).max(20).nullable().optional(),
  notifyUserId: z.string().uuid().nullable().optional(),
  notifyOnSuccess: z.boolean().optional(),
  notifyOnFailure: z.boolean().optional(),
  timeoutSeconds: z.number().int().min(10).max(600).optional(),
  maxRuns: z.number().int().min(1).max(1000).nullable().optional(),
};

export const aiScheduledTaskUpdateSchema = z.object({
  name: z.string().trim().min(1).max(100).optional(),
  question: z.string().trim().min(1).max(2000).optional(),
  scheduleConfig: aiTaskScheduleConfigSchema.optional(),
  status: z.enum(['ACTIVE', 'PAUSED']).optional(),
  conversationId: z.string().uuid().nullable().optional(),
  ragMode: z.enum(['off', 'auto', 'force']).nullable().optional(),
  outputStyle: z.enum(['concise', 'standard', 'detailed']).nullable().optional(),
  kbIds: z.array(z.string().uuid()).max(20).nullable().optional(),
  notifyUserId: z.string().uuid().nullable().optional(),
  notifyOnSuccess: z.boolean().optional(),
  notifyOnFailure: z.boolean().optional(),
  timeoutSeconds: z.number().int().min(10).max(600).optional(),
  maxRuns: z.number().int().min(1).max(1000).nullable().optional(),
  createTodoOnSuccess: z.boolean().optional(),
  emitEventOnSuccess: z.boolean().optional(),
}).strict();
export type AiScheduledTaskUpdateInput = z.infer<typeof aiScheduledTaskUpdateSchema>;

export const aiScheduledTaskCreateSchema = z.object({
  ...aiTaskCommon,
  enabled: z.boolean().optional(),
  status: z.enum(['ACTIVE', 'PAUSED']).optional(),
  createTodoOnSuccess: z.boolean().optional(),
  emitEventOnSuccess: z.boolean().optional(),
}).strict();
export type AiScheduledTaskCreateInput = z.infer<typeof aiScheduledTaskCreateSchema>;

export const aiScheduledTaskFromChatSchema = aiScheduledTaskCreateSchema;
export type AiScheduledTaskFromChatInput = AiScheduledTaskCreateInput;

export const aiScheduledTaskBatchSchema = z.object({
  ids: z.array(z.string().uuid()).min(1).max(50),
  action: z.enum(['PAUSE', 'RESUME', 'DELETE']),
}).strict();
export type AiScheduledTaskBatchInput = z.infer<typeof aiScheduledTaskBatchSchema>;

export const aiScheduledTaskCloneSchema = z.object({
  name: z.string().trim().min(1).max(100),
}).strict();
export type AiScheduledTaskCloneInput = z.infer<typeof aiScheduledTaskCloneSchema>;

export const aiScheduledTaskTodoSchema = z.object({
  runId: z.string().uuid(),
  title: z.string().trim().min(1).max(200).optional(),
  content: z.string().trim().max(500).optional(),
  userId: z.string().uuid().optional(),
}).strict();
export type AiScheduledTaskTodoInput = z.infer<typeof aiScheduledTaskTodoSchema>;

export const aiWorkflowTemplateIdSchema = z.enum([
  'DAILY_SALES_BRIEFING', 'LOW_STOCK_REPLENISH', 'ORDER_TO_INVOICE', 'EXCEPTION_RISK_REVIEW',
]);
export type AiWorkflowTemplateId = z.infer<typeof aiWorkflowTemplateIdSchema>;

export const aiWorkflowTemplateApplySchema = z.object({
  templateId: aiWorkflowTemplateIdSchema,
  name: z.string().trim().min(1).max(100).optional(),
  scheduleConfig: aiTaskScheduleConfigSchema.optional(),
  notifyUserId: z.string().uuid().optional(),
}).strict();
export type AiWorkflowTemplateApplyInput = z.infer<typeof aiWorkflowTemplateApplySchema>;

export const aiScheduledTaskCommandSchema = z.object({
  text: z.string().trim().min(1).max(500),
}).strict();
export type AiScheduledTaskCommandInput = z.infer<typeof aiScheduledTaskCommandSchema>;

export const automationRetrySchema = z.object({
  runIds: z.array(z.string().uuid()).min(1).max(20),
}).strict();
export type AutomationRetryInput = z.infer<typeof automationRetrySchema>;

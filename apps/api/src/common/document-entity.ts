import { PERMISSIONS } from '@nexus/shared';
import type { Database } from '../db/client';
import { loadEntityRef } from './entity-registry';

/** 支持打印的单据实体 → 查看权限。 */
export const DOCUMENT_ENTITY_VIEW_PERMISSION: Record<string, string> = {
  'sales-order': PERMISSIONS.SALES_ORDER_VIEW,
  'purchase-order': PERMISSIONS.PURCHASE_ORDER_VIEW,
  'expense-claim': PERMISSIONS.EXPENSE_CLAIM_VIEW,
  'journal-entry': PERMISSIONS.FINANCE_LEDGER_VIEW,
};

/** 字段级变更历史覆盖的实体 → 查看权限。 */
export const CHANGE_LOG_ENTITY_VIEW_PERMISSION: Record<string, string> = {
  ...DOCUMENT_ENTITY_VIEW_PERMISSION,
  customer: PERMISSIONS.MASTERDATA_CUSTOMER_VIEW,
  supplier: PERMISSIONS.MASTERDATA_SUPPLIER_VIEW,
  material: PERMISSIONS.MASTERDATA_MATERIAL_VIEW,
};

const EXTENDED_ENTITY_VIEW_PERMISSION: Record<string, string> = {
  contract: 'contract:view',
  project: 'project:view',
  budget: 'budget:view',
  inspection: 'quality:view',
  asset: 'asset:view',
  employee: 'hr:view',
  bom: 'manufacturing:view',
  'production-order': 'manufacturing:view',
  store: 'retail:view',
  'ecommerce-order': 'ecommerce:view',
  'crm-lead': 'crm:view',
  'crm-opportunity': 'crm:view',
  'crm-activity': 'crm:view',
};

const EXTENDED_ENTITY_MANAGE_PERMISSION: Record<string, string> = {
  contract: 'contract:manage',
  project: 'project:manage',
  budget: 'budget:manage',
  inspection: 'quality:manage',
  asset: 'asset:manage',
  employee: 'hr:manage',
  bom: 'manufacturing:manage',
  'production-order': 'manufacturing:manage',
  store: 'retail:manage',
  'ecommerce-order': 'ecommerce:manage',
  'crm-lead': 'crm:manage',
  'crm-opportunity': 'crm:manage',
  'crm-activity': 'crm:manage',
};

/** 附件实体（22 类）→ 查看权限：单据 / 主数据 / 扩展业务 / CRM。 */
export const ATTACHMENT_ENTITY_VIEW_PERMISSION: Record<string, string> = {
  ...DOCUMENT_ENTITY_VIEW_PERMISSION,
  customer: PERMISSIONS.MASTERDATA_CUSTOMER_VIEW,
  supplier: PERMISSIONS.MASTERDATA_SUPPLIER_VIEW,
  material: PERMISSIONS.MASTERDATA_MATERIAL_VIEW,
  ...EXTENDED_ENTITY_VIEW_PERMISSION,
};

/** 自定义字段对象（16 类）→ 查看 / 管理权限：主数据 + 扩展业务 + CRM。 */
export const CUSTOM_FIELD_OBJECT_VIEW_PERMISSION: Record<string, string> = {
  customer: PERMISSIONS.MASTERDATA_CUSTOMER_VIEW,
  supplier: PERMISSIONS.MASTERDATA_SUPPLIER_VIEW,
  material: PERMISSIONS.MASTERDATA_MATERIAL_VIEW,
  ...EXTENDED_ENTITY_VIEW_PERMISSION,
};

export const CUSTOM_FIELD_OBJECT_MANAGE_PERMISSION: Record<string, string> = {
  customer: PERMISSIONS.MASTERDATA_CUSTOMER_MANAGE,
  supplier: PERMISSIONS.MASTERDATA_SUPPLIER_MANAGE,
  material: PERMISSIONS.MASTERDATA_MATERIAL_MANAGE,
  ...EXTENDED_ENTITY_MANAGE_PERMISSION,
};

/** 统一实体引用查询（编号），供打印 / 附件使用。 */
export async function loadDocumentEntityNo(
  tx: Database,
  tenantId: string,
  entityType: string,
  entityId: string,
): Promise<{ entityNo: string | null } | null> {
  return loadEntityRef(tx, tenantId, entityType, entityId);
}

import { and, eq } from 'drizzle-orm';
import type { Database } from '../db/client';
import {
  bom,
  budget,
  contract,
  crmActivity,
  crmLead,
  crmOpportunity,
  customer,
  ecOrder,
  employee,
  expenseClaim,
  fixedAsset,
  journalEntry,
  material,
  productionOrder,
  project,
  purchaseOrder,
  qualityInspection,
  retailStore,
  salesOrder,
  supplier,
} from '../db/schema';

interface EntityEntry {
  table: any;
  noField: string | null;
}

/** 支持附件 / 自定义字段的实体注册表：entityType → 数据表与业务编号列。 */
export const ENTITY_REGISTRY: Record<string, EntityEntry> = {
  'sales-order': { table: salesOrder, noField: 'documentNo' },
  'purchase-order': { table: purchaseOrder, noField: 'documentNo' },
  'expense-claim': { table: expenseClaim, noField: 'documentNo' },
  'journal-entry': { table: journalEntry, noField: 'voucherNo' },
  customer: { table: customer, noField: 'customerCode' },
  supplier: { table: supplier, noField: 'supplierCode' },
  material: { table: material, noField: 'materialCode' },
  contract: { table: contract, noField: 'contractCode' },
  project: { table: project, noField: 'projectCode' },
  budget: { table: budget, noField: 'budgetCode' },
  inspection: { table: qualityInspection, noField: 'inspectionNo' },
  asset: { table: fixedAsset, noField: 'assetCode' },
  employee: { table: employee, noField: 'employeeNo' },
  bom: { table: bom, noField: 'bomCode' },
  'production-order': { table: productionOrder, noField: 'productionNo' },
  store: { table: retailStore, noField: 'storeCode' },
  'ecommerce-order': { table: ecOrder, noField: 'orderNo' },
  'crm-lead': { table: crmLead, noField: 'leadCode' },
  'crm-opportunity': { table: crmOpportunity, noField: 'opportunityCode' },
  'crm-activity': { table: crmActivity, noField: 'activityCode' },
};

export async function entityExists(
  tx: Database,
  tenantId: string,
  entityType: string,
  entityId: string,
): Promise<boolean> {
  const entry = ENTITY_REGISTRY[entityType];
  if (!entry) return false;
  const [row] = await tx
    .select({ id: entry.table.id })
    .from(entry.table)
    .where(and(eq(entry.table.tenantId, tenantId), eq(entry.table.id, entityId)))
    .limit(1);
  return Boolean(row);
}

export async function loadEntityRef(
  tx: Database,
  tenantId: string,
  entityType: string,
  entityId: string,
): Promise<{ entityNo: string | null } | null> {
  const entry = ENTITY_REGISTRY[entityType];
  if (!entry) return null;
  const selection = { id: entry.table.id, no: entry.noField ? entry.table[entry.noField] : entry.table.id };
  const [row] = await tx
    .select(selection as never)
    .from(entry.table)
    .where(and(eq(entry.table.tenantId, tenantId), eq(entry.table.id, entityId)))
    .limit(1);
  if (!row) return null;
  return { entityNo: (row as { no?: string | null }).no ?? null };
}

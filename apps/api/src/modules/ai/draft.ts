import { BadRequestException, ConflictException } from '@nestjs/common';
import { and, eq } from 'drizzle-orm';
import type { AgentDraft } from '@nexus/shared';
import { prepareOrderLines } from '../../common/order-lines';
import type { Database } from '../../db/client';
import { customer, material, supplier, tenant } from '../../db/schema';
import { businessDate, type Principal } from './metrics';
import { t } from '../../common/i18n';

const syntax = /^\s*(?:请|帮我|请帮我)?\s*(?:起草|新建|创建|生成)\s*(销售|采购)(?:订单|单)(?:草稿)?[\s:：]+(?:客户|供应商)?\s*([\w.-]{1,50})[，,\s]+(?:物料)?\s*([\w.-]{1,50})[，,\s]+(?:数量)?\s*(\d{1,14}(?:\.\d{1,6})?)(?:[，,\s]+(?:单价)?\s*(\d{1,14}(?:\.\d{1,6})?))?\s*$/;
export function parseDraft(question: string): { type: AgentDraft['type']; partyCode: string; materialCode: string; quantity: string; price?: string } | null {
  const match = question.match(syntax);
  if (!match) return null;
  const [, label, partyCode, materialCode, quantity, price] = match;
  const type: AgentDraft['type'] = label === '销售' ? 'sales' : 'purchase';
  return { type, partyCode, materialCode, quantity, price };
}

export async function preview(tx: Database, actor: Principal, request: NonNullable<ReturnType<typeof parseDraft>>): Promise<AgentDraft> {
  const { tenantId } = actor;
  const [company] = await tx.select({ currency: tenant.defaultCurrency }).from(tenant).where(eq(tenant.id, tenantId)).for('share');
  const [party] = request.type === 'sales'
    ? await tx.select({ id: customer.id, name: customer.customerName, currency: customer.currency }).from(customer)
      .where(and(eq(customer.tenantId, tenantId), eq(customer.customerCode, request.partyCode), eq(customer.status, 'ACTIVE'))).for('share')
    : await tx.select({ id: supplier.id, name: supplier.supplierName }).from(supplier)
      .where(and(eq(supplier.tenantId, tenantId), eq(supplier.supplierCode, request.partyCode), eq(supplier.status, 'ACTIVE'))).for('share');
  const [item] = await tx.select().from(material).where(and(eq(material.tenantId, tenantId), eq(material.materialCode, request.materialCode), eq(material.status, 'ACTIVE'))).for('share');
  if (!party || !item) throw new BadRequestException(t('err.check-the-counterparty-and-material-codes-both'));
  const currency = 'currency' in party && typeof party.currency === 'string' ? party.currency : company.currency;
  if (!request.price && currency !== company.currency) throw new BadRequestException(t('err.the-customer-currency-differs-from-the-base-cu'));
  const { items: [line] } = await prepareOrderLines(tx, tenantId, [{ materialId: item.id, quantity: request.quantity, unitPrice: request.price ?? item.standardPrice, taxRate: item.taxRate }]);
  return { type: request.type, partyCode: request.partyCode, partyId: party.id, partyName: party.name,
    materialCode: request.materialCode, materialId: item.id, materialName: item.materialName, unit: item.uomCode,
    priceSource: request.price ? 'manual' : 'standard',
    quantity: line.quantity, unitPrice: line.unitPrice, taxRate: line.taxRate, amount: line.amount, tax: line.taxAmount,
    currency, businessDate: await businessDate(tx, tenantId), legalEntityId: actor.legalEntityId };
}

export function validateSnapshot(before: AgentDraft, after: AgentDraft) {
  if (Object.keys(after).some(key => before[key as keyof AgentDraft] !== after[key as keyof AgentDraft])) {
    throw new ConflictException(t('err.master-data-amount-or-business-date-changed-pl'));
  }
}

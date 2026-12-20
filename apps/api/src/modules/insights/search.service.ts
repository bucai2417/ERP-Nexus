import { Inject, Injectable } from '@nestjs/common';
import { and, eq, ilike, sql, type SQL } from 'drizzle-orm';
import { PERMISSIONS as P } from '@nexus/shared';
import type { Database } from '../../db/client';
import { contract, customer, invoice, material, purchaseOrder, salesOrder, supplier, workflowInstance, workflowTask } from '../../db/schema';
import { createdByScopeCondition, resolveDataScope } from '../../common/data-scope';
import { withTenant } from '../../db/tenant-tx';
import { DATABASE } from '../platform/database.token';

export interface SearchHit {
  kind: string;
  kindLabel: string;
  id: string;
  title: string;
  subtitle: string;
  link: string;
}

interface Actor {
  tenantId: string;
  userId: string;
  permissions: string[];
  orgUnitId: string | null;
}

const PER_GROUP = 5;
const MAX_GROUPS = 8;

/** 全局搜索：按权限在各实体中做前缀/包含匹配（ilike），每类最多 5 条，并遵循部门数据范围。 */
@Injectable()
export class SearchService {
  constructor(@Inject(DATABASE) private readonly database: Database) {}

  async search(actor: Actor, keywordRaw: string) {
    const keyword = keywordRaw.trim();
    if (!keyword) return { keyword: '', groups: [], total: 0 };
    const pattern = `%${keyword.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
    return withTenant(this.database, actor.tenantId, async (tx) => {
      const can = (code: string) => actor.permissions.includes(code);
      const groups: { kind: string; kindLabel: string; items: SearchHit[] }[] = [];
      const push = (kind: string, kindLabel: string, items: SearchHit[]) => {
        if (items.length) groups.push({ kind, kindLabel, items });
      };
      const scope = await resolveDataScope(tx, actor.tenantId, actor.userId, actor.orgUnitId);

      if (can(P.SALES_ORDER_VIEW)) {
        const cond = createdByScopeCondition(salesOrder.createdBy, actor.tenantId, scope);
        const rows = await tx.select({ id: salesOrder.id, no: salesOrder.documentNo, status: salesOrder.status, total: salesOrder.totalAmount, customer: customer.customerName })
          .from(salesOrder).leftJoin(customer, and(eq(customer.tenantId, actor.tenantId), eq(salesOrder.customerId, customer.id)))
          .where(and(eq(salesOrder.tenantId, actor.tenantId), sql`(${ilike(salesOrder.documentNo, pattern)} or ${ilike(customer.customerName, pattern)})`, cond))
          .orderBy(salesOrder.createdAt).limit(PER_GROUP);
        push('sales-order', '销售订单', rows.map((r) => ({ kind: 'sales-order', kindLabel: '销售订单', id: r.id, title: r.no, subtitle: `${r.customer ?? '—'} · ${r.total} · ${r.status}`, link: `/sales/orders?detail=${r.id}` })));
      }
      if (can(P.PURCHASE_ORDER_VIEW)) {
        const cond = createdByScopeCondition(purchaseOrder.createdBy, actor.tenantId, scope);
        const rows = await tx.select({ id: purchaseOrder.id, no: purchaseOrder.documentNo, status: purchaseOrder.status, total: purchaseOrder.totalAmount, supplier: supplier.supplierName })
          .from(purchaseOrder).leftJoin(supplier, and(eq(supplier.tenantId, actor.tenantId), eq(purchaseOrder.supplierId, supplier.id)))
          .where(and(eq(purchaseOrder.tenantId, actor.tenantId), sql`(${ilike(purchaseOrder.documentNo, pattern)} or ${ilike(supplier.supplierName, pattern)})`, cond))
          .orderBy(purchaseOrder.createdAt).limit(PER_GROUP);
        push('purchase-order', '采购订单', rows.map((r) => ({ kind: 'purchase-order', kindLabel: '采购订单', id: r.id, title: r.no, subtitle: `${r.supplier ?? '—'} · ${r.total} · ${r.status}`, link: `/purchase/orders?detail=${r.id}` })));
      }
      if (can(P.MASTERDATA_CUSTOMER_VIEW)) {
        const rows = await tx.select({ id: customer.id, code: customer.customerCode, name: customer.customerName, status: customer.status })
          .from(customer).where(and(eq(customer.tenantId, actor.tenantId), sql`(${ilike(customer.customerCode, pattern)} or ${ilike(customer.customerName, pattern)})`))
          .orderBy(customer.customerCode).limit(PER_GROUP);
        push('customer', '客户', rows.map((r) => ({ kind: 'customer', kindLabel: '客户', id: r.id, title: `${r.code} ${r.name}`, subtitle: `状态 ${r.status}`, link: '/masterdata' })));
      }
      if (can(P.MASTERDATA_SUPPLIER_VIEW)) {
        const rows = await tx.select({ id: supplier.id, code: supplier.supplierCode, name: supplier.supplierName, status: supplier.status })
          .from(supplier).where(and(eq(supplier.tenantId, actor.tenantId), sql`(${ilike(supplier.supplierCode, pattern)} or ${ilike(supplier.supplierName, pattern)})`))
          .orderBy(supplier.supplierCode).limit(PER_GROUP);
        push('supplier', '供应商', rows.map((r) => ({ kind: 'supplier', kindLabel: '供应商', id: r.id, title: `${r.code} ${r.name}`, subtitle: `状态 ${r.status}`, link: '/masterdata' })));
      }
      if (can(P.MASTERDATA_MATERIAL_VIEW)) {
        const rows = await tx.select({ id: material.id, code: material.materialCode, name: material.materialName, uom: material.uomCode })
          .from(material).where(and(eq(material.tenantId, actor.tenantId), sql`(${ilike(material.materialCode, pattern)} or ${ilike(material.materialName, pattern)})`))
          .orderBy(material.materialCode).limit(PER_GROUP);
        push('material', '物料', rows.map((r) => ({ kind: 'material', kindLabel: '物料', id: r.id, title: `${r.code} ${r.name}`, subtitle: `单位 ${r.uom}`, link: '/masterdata' })));
      }
      if (can(P.FINANCE_INVOICE_VIEW)) {
        const rows = await tx.select({ id: invoice.id, no: invoice.invoiceNo, type: invoice.invoiceType, party: invoice.partyName, total: invoice.totalAmount })
          .from(invoice).where(and(eq(invoice.tenantId, actor.tenantId), eq(invoice.status, 'ISSUED'), sql`(${ilike(invoice.invoiceNo, pattern)} or ${ilike(invoice.partyName, pattern)} or ${ilike(invoice.sourceOrderNo, pattern)})`))
          .orderBy(invoice.invoiceDate).limit(PER_GROUP);
        push('invoice', '发票', rows.map((r) => ({ kind: 'invoice', kindLabel: '发票', id: r.id, title: r.no, subtitle: `${r.party ?? '—'} · ${r.type === 'SALES' ? '销项' : '进项'} · ${r.total}`, link: `/finance?tab=invoices&keyword=${encodeURIComponent(r.no)}` })));
      }
      if (can('contract:view')) {
        const rows = await tx.select({ id: contract.id, code: contract.contractCode, title: contract.title, party: contract.partyName, status: contract.status })
          .from(contract).where(and(eq(contract.tenantId, actor.tenantId), sql`(${ilike(contract.contractCode, pattern)} or ${ilike(contract.title, pattern)} or ${ilike(contract.partyName, pattern)})`))
          .orderBy(contract.createdAt).limit(PER_GROUP);
        push('contract', '合同', rows.map((r) => ({ kind: 'contract', kindLabel: '合同', id: r.id, title: `${r.code} ${r.title}`, subtitle: `${r.party ?? '—'} · ${r.status}`, link: '/contracts' })));
      }
      if (can(P.WORKFLOW_TASK_APPROVE)) {
        const rows = await tx.select({ id: workflowTask.id, instanceId: workflowInstance.id, title: workflowInstance.title, no: workflowInstance.businessNo, node: workflowTask.nodeName })
          .from(workflowTask).innerJoin(workflowInstance, and(eq(workflowInstance.id, workflowTask.instanceId), eq(workflowInstance.tenantId, actor.tenantId)))
          .where(and(eq(workflowTask.tenantId, actor.tenantId), eq(workflowTask.assigneeId, actor.userId), eq(workflowTask.status, 'PENDING'),
            sql`(${ilike(workflowInstance.title, pattern)} or ${ilike(workflowInstance.businessNo, pattern)})`))
          .orderBy(workflowTask.createdAt).limit(PER_GROUP);
        push('task', '待我审批', rows.map((r) => ({ kind: 'task', kindLabel: '待我审批', id: r.id, title: r.title, subtitle: `${r.node}${r.no ? ` · ${r.no}` : ''}`, link: '/workflow' })));
      }

      const limited = groups.slice(0, MAX_GROUPS);
      return {
        keyword,
        groups: limited,
        total: limited.reduce((sum, g) => sum + g.items.length, 0),
      };
    });
  }
}

export type { SQL };

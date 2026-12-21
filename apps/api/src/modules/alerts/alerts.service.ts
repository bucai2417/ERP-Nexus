import { Inject, Injectable } from '@nestjs/common';
import { and, asc, eq, gte, inArray, isNotNull, lt, lte, sql } from 'drizzle-orm';
import { Decimal } from 'decimal.js';
import type { Database } from '../../db/client';
import {
  budget,
  contract,
  customer,
  inventoryBalance,
  inventoryBatch,
  inventoryTransaction,
  material,
  salesOrder,
  supplier,
  warehouse,
  workflowInstance,
  workflowTask,
} from '../../db/schema';
import { withTenant } from '../../db/tenant-tx';
import { DATABASE } from '../platform/database.token';

export type AlertSeverity = 'CRITICAL' | 'WARNING' | 'INFO';
export type AlertType =
  | 'LOW_STOCK'
  | 'BATCH_EXPIRING'
  | 'CONTRACT_EXPIRING'
  | 'BUDGET_OVERUSED'
  | 'APPROVAL_OVERDUE'
  | 'RECEIVABLE_OVERDUE'
  | 'SUPPLIER_RISK'
  | 'SALES_DROP'
  | 'STOCK_STALE'
  | 'CUSTOMER_CONCENTRATED';

export interface AlertItem {
  id: string;
  type: AlertType;
  typeLabel: string;
  severity: AlertSeverity;
  title: string;
  detail: string;
  link: string;
  occurredAt: string | null;
}

const TYPE_LABEL: Record<AlertType, string> = {
  LOW_STOCK: '库存预警',
  BATCH_EXPIRING: '批次临期',
  CONTRACT_EXPIRING: '合同到期',
  BUDGET_OVERUSED: '预算超支',
  APPROVAL_OVERDUE: '审批超时',
  RECEIVABLE_OVERDUE: '应收逾期',
  SUPPLIER_RISK: '供应商风险',
  SALES_DROP: '销售下滑',
  STOCK_STALE: '库存呆滞',
  CUSTOMER_CONCENTRATED: '客户集中',
};

const SEVERITY_ORDER: Record<AlertSeverity, number> = { CRITICAL: 0, WARNING: 1, INFO: 2 };
const CONTRACT_WARN_DAYS = 30;
const APPROVAL_OVERDUE_HOURS = 24;
const RECEIVABLE_OVERDUE_DAYS = 30;
const SALES_DROP_RATE = 20;
const STOCK_STALE_DAYS = 90;
const CUSTOMER_CONCENTRATION_RATE = 50;

function plain(value: string): string {
  return new Decimal(value).toFixed();
}

function addDays(dateStr: string, days: number): string {
  const d = new Date(`${dateStr}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function daysBetween(fromStr: string, toStr: string): number {
  return Math.round((Date.parse(`${toStr}T00:00:00Z`) - Date.parse(`${fromStr}T00:00:00Z`)) / 86400000);
}

@Injectable()
export class AlertsService {
  constructor(@Inject(DATABASE) private readonly database: Database) {}

  /** 跨模块聚合经营预警：库存低水位、合同到期、预算超支、审批超时、应收逾期、供应商风险、智能预警。 */
  async list(tenantId: string) {
    return withTenant(this.database, tenantId, (tx) => collectAlerts(tx, tenantId));
  }
}

/** 在调用方事务内计算全部预警（供预警接口、经营简报、AI 助手复用，避免各自开事务）。 */
export async function collectAlerts(tx: Database, tenantId: string) {
  {
    const now = new Date();
    const today = now.toISOString().slice(0, 10);
    const items: AlertItem[] = [];

      const lowRows = await tx
        .select({
          id: inventoryBalance.id,
          qty: inventoryBalance.qty,
          reservedQty: inventoryBalance.reservedQty,
          updatedAt: inventoryBalance.updatedAt,
          materialName: material.materialName,
          materialCode: material.materialCode,
          uomCode: material.uomCode,
          warehouseName: warehouse.warehouseName,
        })
        .from(inventoryBalance)
        .innerJoin(material, and(eq(material.tenantId, tenantId), eq(inventoryBalance.materialId, material.id)))
        .innerJoin(warehouse, and(eq(warehouse.tenantId, tenantId), eq(inventoryBalance.warehouseId, warehouse.id)))
        .where(and(eq(inventoryBalance.tenantId, tenantId), sql`${inventoryBalance.qty} <= ${inventoryBalance.reservedQty}`))
        .orderBy(asc(inventoryBalance.qty), asc(inventoryBalance.id))
        .limit(50);
      for (const row of lowRows) {
        const qty = new Decimal(row.qty);
        const critical = qty.lte(0);
        items.push({
          id: `LOW_STOCK:${row.id}`,
          type: 'LOW_STOCK',
          typeLabel: TYPE_LABEL.LOW_STOCK,
          severity: critical ? 'CRITICAL' : 'WARNING',
          title: `库存低水位：${row.materialName}`,
          detail: `${row.warehouseName} · 账面 ${plain(row.qty)} ${row.uomCode} · 预留 ${plain(row.reservedQty)}`,
          link: '/inventory',
          occurredAt: row.updatedAt ? new Date(row.updatedAt).toISOString() : null,
        });
      }

      const expiringBatches = await tx
        .select({
          id: inventoryBatch.id,
          batchNo: inventoryBatch.batchNo,
          expiryDate: inventoryBatch.expiryDate,
          quantity: inventoryBatch.quantity,
          materialName: material.materialName,
          materialCode: material.materialCode,
          warehouseName: warehouse.warehouseName,
        })
        .from(inventoryBatch)
        .innerJoin(material, and(eq(material.tenantId, tenantId), eq(inventoryBatch.materialId, material.id)))
        .innerJoin(warehouse, and(eq(warehouse.tenantId, tenantId), eq(inventoryBatch.warehouseId, warehouse.id)))
        .where(
          and(
            eq(inventoryBatch.tenantId, tenantId),
            sql`${inventoryBatch.quantity} > 0`,
            isNotNull(inventoryBatch.expiryDate),
            lte(inventoryBatch.expiryDate, addDays(today, 30)),
          ),
        )
        .orderBy(asc(inventoryBatch.expiryDate))
        .limit(50);
      for (const row of expiringBatches) {
        if (!row.expiryDate) continue;
        const daysLeft = daysBetween(today, row.expiryDate);
        const expired = daysLeft < 0;
        items.push({
          id: `BATCH_EXPIRING:${row.id}`,
          type: 'BATCH_EXPIRING',
          typeLabel: TYPE_LABEL.BATCH_EXPIRING,
          severity: expired ? 'CRITICAL' : daysLeft <= 7 ? 'WARNING' : 'INFO',
          title: `${expired ? '批次已过期' : '批次临期'}：${row.materialName}`,
          detail: `${row.batchNo} · ${row.warehouseName} · 结存 ${plain(row.quantity)} · ${row.expiryDate} ${expired ? `已过期 ${Math.abs(daysLeft)} 天` : `剩余 ${daysLeft} 天`}`,
          link: '/inventory',
          occurredAt: row.expiryDate,
        });
      }

      const contracts = await tx
        .select({
          id: contract.id,
          contractCode: contract.contractCode,
          title: contract.title,
          partyName: contract.partyName,
          endDate: contract.endDate,
          amount: contract.amount,
        })
        .from(contract)
        .where(
          and(
            eq(contract.tenantId, tenantId),
            eq(contract.status, 'ACTIVE'),
            isNotNull(contract.endDate),
            lte(contract.endDate, addDays(today, CONTRACT_WARN_DAYS)),
          ),
        )
        .orderBy(asc(contract.endDate))
        .limit(50);
      for (const row of contracts) {
        if (!row.endDate) continue;
        const daysLeft = daysBetween(today, row.endDate);
        const expired = daysLeft < 0;
        items.push({
          id: `CONTRACT_EXPIRING:${row.id}`,
          type: 'CONTRACT_EXPIRING',
          typeLabel: TYPE_LABEL.CONTRACT_EXPIRING,
          severity: expired ? 'CRITICAL' : daysLeft <= 7 ? 'WARNING' : 'INFO',
          title: expired ? `合同已到期：${row.title}` : `合同即将到期：${row.title}`,
          detail: `${row.contractCode}${row.partyName ? ` · ${row.partyName}` : ''} · ${row.endDate} ${expired ? `已到期 ${Math.abs(daysLeft)} 天` : `剩余 ${daysLeft} 天`}`,
          link: '/contracts',
          occurredAt: row.endDate,
        });
      }

      const budgets = await tx
        .select({
          id: budget.id,
          budgetCode: budget.budgetCode,
          budgetName: budget.budgetName,
          fiscalYear: budget.fiscalYear,
          totalAmount: budget.totalAmount,
          usedAmount: budget.usedAmount,
        })
        .from(budget)
        .where(and(eq(budget.tenantId, tenantId), inArray(budget.status, ['DRAFT', 'ACTIVE'])))
        .limit(100);
      for (const row of budgets) {
        const total = new Decimal(row.totalAmount);
        if (total.lte(0)) continue;
        const used = new Decimal(row.usedAmount);
        const rate = used.div(total).mul(100);
        if (rate.lt(80)) continue;
        const over = rate.gte(100);
        items.push({
          id: `BUDGET_OVERUSED:${row.id}`,
          type: 'BUDGET_OVERUSED',
          typeLabel: TYPE_LABEL.BUDGET_OVERUSED,
          severity: over ? 'CRITICAL' : 'WARNING',
          title: `${over ? '预算超支' : '预算接近上限'}：${row.budgetName}`,
          detail: `${row.budgetCode} · ${row.fiscalYear} 年 · 已用 ${plain(row.usedAmount)} / ${plain(row.totalAmount)}（${rate.toDecimalPlaces(1).toFixed(1)}%）`,
          link: '/budgets',
          occurredAt: null,
        });
      }

      const overdueCutoff = new Date(now.getTime() - APPROVAL_OVERDUE_HOURS * 3600 * 1000);
      const overdueTasks = await tx
        .select({
          id: workflowTask.id,
          instanceId: workflowTask.instanceId,
          nodeName: workflowTask.nodeName,
          createdAt: workflowTask.createdAt,
          instanceTitle: workflowInstance.title,
          businessNo: workflowInstance.businessNo,
        })
        .from(workflowTask)
        .innerJoin(
          workflowInstance,
          and(eq(workflowTask.instanceId, workflowInstance.id), eq(workflowTask.tenantId, workflowInstance.tenantId)),
        )
        .where(
          and(
            eq(workflowTask.tenantId, tenantId),
            eq(workflowTask.status, 'PENDING'),
            eq(workflowInstance.status, 'RUNNING'),
            lt(workflowTask.createdAt, overdueCutoff),
          ),
        )
        .orderBy(asc(workflowTask.createdAt))
        .limit(50);
      for (const row of overdueTasks) {
        const hours = Math.floor((now.getTime() - new Date(row.createdAt).getTime()) / 3600000);
        items.push({
          id: `APPROVAL_OVERDUE:${row.id}`,
          type: 'APPROVAL_OVERDUE',
          typeLabel: TYPE_LABEL.APPROVAL_OVERDUE,
          severity: hours >= 48 ? 'CRITICAL' : 'WARNING',
          title: `审批超时：${row.instanceTitle}`,
          detail: `${row.nodeName} · 已等待 ${hours} 小时（超过 ${APPROVAL_OVERDUE_HOURS} 小时）${row.businessNo ? ` · ${row.businessNo}` : ''}`,
          link: '/workflow',
          occurredAt: new Date(row.createdAt).toISOString(),
        });
      }

      const paidSubquery = sql<string>`coalesce((select sum(p.amount) from finance_payment p
        where p.tenant_id = ${salesOrder.tenantId} and p.source_type = 'SALES_ORDER' and p.source_id = ${salesOrder.id} and p.status = 'APPROVED'), 0)::text`;
      const receivableOrders = await tx
        .select({
          id: salesOrder.id,
          documentNo: salesOrder.documentNo,
          businessDate: salesOrder.businessDate,
          totalAmount: salesOrder.totalAmount,
          paidAmount: paidSubquery,
          customerName: customer.customerName,
        })
        .from(salesOrder)
        .leftJoin(customer, and(eq(customer.tenantId, tenantId), eq(salesOrder.customerId, customer.id)))
        .where(
          and(
            eq(salesOrder.tenantId, tenantId),
            inArray(salesOrder.status, ['APPROVED', 'COMPLETED']),
            lte(salesOrder.businessDate, addDays(today, -RECEIVABLE_OVERDUE_DAYS)),
          ),
        )
        .limit(200);
      for (const row of receivableOrders) {
        const outstanding = new Decimal(row.totalAmount).minus(row.paidAmount);
        if (outstanding.lte(0)) continue;
        const daysOverdue = daysBetween(row.businessDate, today);
        items.push({
          id: `RECEIVABLE_OVERDUE:${row.id}`,
          type: 'RECEIVABLE_OVERDUE',
          typeLabel: TYPE_LABEL.RECEIVABLE_OVERDUE,
          severity: daysOverdue >= 60 ? 'CRITICAL' : 'WARNING',
          title: `应收逾期：${row.documentNo}`,
          detail: `${row.customerName ?? '—'} · 未结 ${outstanding.toFixed(2)} CNY · 逾期 ${daysOverdue} 天`,
          link: '/finance',
          occurredAt: row.businessDate,
        });
      }

      const riskySuppliers = await tx
        .select({
          id: supplier.id,
          supplierCode: supplier.supplierCode,
          supplierName: supplier.supplierName,
          riskLevel: supplier.riskLevel,
        })
        .from(supplier)
        .where(
          and(eq(supplier.tenantId, tenantId), eq(supplier.status, 'ACTIVE'), inArray(supplier.riskLevel, ['HIGH', 'CRITICAL'])),
        )
        .limit(50);
      for (const row of riskySuppliers) {
        items.push({
          id: `SUPPLIER_RISK:${row.id}`,
          type: 'SUPPLIER_RISK',
          typeLabel: TYPE_LABEL.SUPPLIER_RISK,
          severity: row.riskLevel === 'CRITICAL' ? 'CRITICAL' : 'WARNING',
          title: `供应商风险：${row.supplierName}`,
          detail: `${row.supplierCode} · 风险等级 ${row.riskLevel === 'HIGH' ? '高' : '严重'}`,
          link: '/masterdata',
          occurredAt: null,
        });
      }

      items.push(...(await smartAlerts(tx, tenantId, today, now)));

      items.sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity] || a.type.localeCompare(b.type));

      const counts = { critical: 0, warning: 0, info: 0 };
      for (const item of items) {
        if (item.severity === 'CRITICAL') counts.critical += 1;
        else if (item.severity === 'WARNING') counts.warning += 1;
        else counts.info += 1;
      }

      return { generatedAt: now.toISOString(), total: items.length, counts, items };
  }
}

/**
 * 智能预警：基于统计规则的异常识别。
   * - 销售下滑：本月有效销售金额较上月下降 ≥ 20%（上月须有 ≥ 1 笔有效订单）
   * - 库存呆滞：某仓库+物料结存 > 0 且近 90 天没有任何出入库流水
   * - 客户集中：本月单一客户有效销售金额占比 ≥ 50% 且本月总额 > 0
   * 以上仅在数据量足够时触发，避免在数据稀疏期产生噪音。
   */
async function smartAlerts(tx: Database, tenantId: string, today: string, now: Date): Promise<AlertItem[]> {
    const items: AlertItem[] = [];
    const month = today.slice(0, 7);
    const previous = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5)) - 2, 1)).toISOString().slice(0, 7);
    const inMonth = (column: unknown, m: string) => sql`to_char(${column}, 'YYYY-MM') = ${m}`;
    const valid = inArray(salesOrder.status, ['APPROVED', 'COMPLETED']);

    const [salesCur] = await tx.select({ total: sql<string>`coalesce(sum(${salesOrder.totalAmount}), 0)::text`, n: sql<number>`count(*)::int` })
      .from(salesOrder).where(and(eq(salesOrder.tenantId, tenantId), valid, inMonth(salesOrder.businessDate, month)));
    const [salesPrev] = await tx.select({ total: sql<string>`coalesce(sum(${salesOrder.totalAmount}), 0)::text`, n: sql<number>`count(*)::int` })
      .from(salesOrder).where(and(eq(salesOrder.tenantId, tenantId), valid, inMonth(salesOrder.businessDate, previous)));
    if (salesPrev.n > 0) {
      const cur = new Decimal(salesCur.total);
      const prev = new Decimal(salesPrev.total);
      if (prev.gt(0)) {
        const drop = prev.minus(cur).div(prev).mul(100);
        if (drop.gte(SALES_DROP_RATE)) {
          items.push({
            id: `SALES_DROP:${month}`,
            type: 'SALES_DROP',
            typeLabel: TYPE_LABEL.SALES_DROP,
            severity: drop.gte(40) ? 'CRITICAL' : 'WARNING',
            title: `本月销售额环比下滑 ${drop.toDecimalPlaces(1).toFixed(1)}%`,
            detail: `${month} 有效销售 ${plain(salesCur.total)} CNY，上月 ${plain(salesPrev.total)} CNY（${salesPrev.n} 笔）`,
            link: '/reports',
            occurredAt: now.toISOString(),
          });
        }
      }
    }

    const byCustomer = await tx.select({ id: salesOrder.customerId, name: customer.customerName, total: sql<string>`sum(${salesOrder.totalAmount})::text` })
      .from(salesOrder).leftJoin(customer, and(eq(customer.tenantId, tenantId), eq(salesOrder.customerId, customer.id)))
      .where(and(eq(salesOrder.tenantId, tenantId), valid, inMonth(salesOrder.businessDate, month)))
      .groupBy(salesOrder.customerId, customer.customerName)
      .orderBy(sql`sum(${salesOrder.totalAmount}) desc`).limit(1);
    if (byCustomer.length && new Decimal(salesCur.total).gt(0)) {
      const top = byCustomer[0];
      const share = new Decimal(top.total).div(new Decimal(salesCur.total)).mul(100);
      if (share.gte(CUSTOMER_CONCENTRATION_RATE)) {
        items.push({
          id: `CUSTOMER_CONCENTRATED:${month}`,
          type: 'CUSTOMER_CONCENTRATED',
          typeLabel: TYPE_LABEL.CUSTOMER_CONCENTRATED,
          severity: share.gte(70) ? 'WARNING' : 'INFO',
          title: `客户集中：${top.name ?? '未知客户'} 占本月销售 ${share.toDecimalPlaces(1).toFixed(1)}%`,
          detail: `${month} 有效销售 ${plain(salesCur.total)} CNY，其中 ${plain(top.total)} CNY 来自单一客户`,
          link: '/sales/orders',
          occurredAt: now.toISOString(),
        });
      }
    }

    const staleCutoff = new Date(today + 'T00:00:00Z');
    staleCutoff.setUTCDate(staleCutoff.getUTCDate() - STOCK_STALE_DAYS);
    const stale = await tx
      .select({ id: inventoryBalance.id, qty: inventoryBalance.qty, materialName: material.materialName, materialCode: material.materialCode, warehouseName: warehouse.warehouseName, uomCode: material.uomCode })
      .from(inventoryBalance)
      .innerJoin(material, and(eq(material.tenantId, tenantId), eq(inventoryBalance.materialId, material.id)))
      .innerJoin(warehouse, and(eq(warehouse.tenantId, tenantId), eq(inventoryBalance.warehouseId, warehouse.id)))
      .where(and(
        eq(inventoryBalance.tenantId, tenantId),
        sql`${inventoryBalance.qty} > 0`,
        sql`not exists (select 1 from inventory_transaction t where t.tenant_id = ${inventoryBalance.tenantId}
          and t.warehouse_id = ${inventoryBalance.warehouseId} and t.material_id = ${inventoryBalance.materialId}
          and t.created_at >= ${staleCutoff.toISOString()})`,
      ))
      .orderBy(sql`${inventoryBalance.qty} desc`)
      .limit(20);
    for (const row of stale) {
      items.push({
        id: `STOCK_STALE:${row.id}`,
        type: 'STOCK_STALE',
        typeLabel: TYPE_LABEL.STOCK_STALE,
        severity: 'INFO',
        title: `库存呆滞：${row.materialName}`,
        detail: `${row.warehouseName} · 结存 ${plain(row.qty)} ${row.uomCode} · 近 ${STOCK_STALE_DAYS} 天无出入库`,
        link: '/inventory',
        occurredAt: null,
      });
    }
    return items;
}

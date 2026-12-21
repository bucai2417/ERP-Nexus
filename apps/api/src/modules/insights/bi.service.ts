import { Inject, Injectable } from '@nestjs/common';
import { and, desc, eq, gte, inArray, isNull, lte, sql } from 'drizzle-orm';
import { Decimal } from 'decimal.js';
import { PERMISSIONS as P } from '@nexus/shared';
import { businessDate, monthOf } from '../ai/metrics';
import type { Database } from '../../db/client';
import {
  customer, financePayment, inventoryBalance, material, purchaseOrder, salesOrder, supplier, warehouse,
} from '../../db/schema';
import { withTenant } from '../../db/tenant-tx';
import { FinanceService } from '../finance/finance.service';
import { InventoryService } from '../inventory/inventory.service';
import { DATABASE } from '../platform/database.token';

export interface BiActor {
  tenantId: string;
  userId: string;
  permissions: string[];
  legalEntityId: string | null;
}

const ORDER_STATUSES = ['DRAFT', 'PENDING_APPROVAL', 'APPROVED', 'REJECTED', 'COMPLETED', 'CANCELLED'];
const MONTHS = 12;

@Injectable()
export class BiService {
  constructor(
    @Inject(DATABASE) private readonly database: Database,
    private readonly financeService: FinanceService,
    private readonly inventoryService: InventoryService,
  ) {}

  async overview(actor: BiActor) {
    const can = (code: string) => actor.permissions.includes(code);
    const canSales = can(P.SALES_ORDER_VIEW);
    const canPurchase = can(P.PURCHASE_ORDER_VIEW);
    const canFinance = can(P.FINANCE_PAYMENT_VIEW);
    const canInventory = can(P.INVENTORY_STOCK_VIEW);

    const data = await withTenant(this.database, actor.tenantId, async (tx) => {
      const today = await businessDate(tx, actor.tenantId);
      const months = Array.from({ length: MONTHS }, (_, i) => monthOf(today, i - (MONTHS - 1)));
      const from = `${months[0]}-01`;
      const salesScope = and(
        eq(salesOrder.tenantId, actor.tenantId),
        actor.legalEntityId ? eq(salesOrder.legalEntityId, actor.legalEntityId) : isNull(salesOrder.legalEntityId),
      );
      const purchaseScope = and(
        eq(purchaseOrder.tenantId, actor.tenantId),
        actor.legalEntityId ? eq(purchaseOrder.legalEntityId, actor.legalEntityId) : isNull(purchaseOrder.legalEntityId),
      );

      const emptyTrend = () => new Map(months.map((month) => [month, new Decimal(0)]));
      const toTrend = (map: Map<string, Decimal>) =>
        months.map((month) => ({ month, amount: (map.get(month) ?? new Decimal(0)).toFixed(6) }));

      let sales: {
        trend: { month: string; amount: string }[];
        statusCounts: { status: string; count: number }[];
        topCustomers: { name: string; amount: string; orders: number }[];
      } | null = null;
      if (canSales) {
        const monthExpr = sql<string>`to_char(${salesOrder.businessDate}, 'YYYY-MM')`;
        const trendRows = await tx
          .select({ month: monthExpr, total: sql<string>`coalesce(sum(${salesOrder.totalAmount}), 0)::text` })
          .from(salesOrder)
          .where(and(salesScope, inArray(salesOrder.status, ['APPROVED', 'COMPLETED']), gte(salesOrder.businessDate, from), lte(salesOrder.businessDate, today)))
          .groupBy(monthExpr);
        const trendMap = emptyTrend();
        for (const row of trendRows) {
          if (trendMap.has(row.month)) trendMap.set(row.month, (trendMap.get(row.month) ?? new Decimal(0)).plus(row.total));
        }
        const statusRows = await tx
          .select({ status: salesOrder.status, count: sql<number>`count(*)::int` })
          .from(salesOrder)
          .where(salesScope)
          .groupBy(salesOrder.status);
        const topCustomers = await tx
          .select({
            name: customer.customerName,
            amount: sql<string>`coalesce(sum(${salesOrder.totalAmount}), 0)::text`,
            orders: sql<number>`count(*)::int`,
          })
          .from(salesOrder)
          .innerJoin(customer, and(eq(customer.id, salesOrder.customerId), eq(customer.tenantId, actor.tenantId)))
          .where(and(salesScope, inArray(salesOrder.status, ['APPROVED', 'COMPLETED']), gte(salesOrder.businessDate, from), lte(salesOrder.businessDate, today)))
          .groupBy(customer.id, customer.customerName)
          .orderBy(desc(sql`sum(${salesOrder.totalAmount})`))
          .limit(8);
        sales = {
          trend: toTrend(trendMap),
          statusCounts: ORDER_STATUSES.map((status) => ({
            status,
            count: Number(statusRows.find((row) => row.status === status)?.count ?? 0),
          })),
          topCustomers: topCustomers.map((row) => ({ name: row.name, amount: new Decimal(row.amount).toFixed(6), orders: Number(row.orders) })),
        };
      }

      let purchase: {
        trend: { month: string; amount: string }[];
        statusCounts: { status: string; count: number }[];
        topSuppliers: { name: string; amount: string; orders: number }[];
      } | null = null;
      if (canPurchase) {
        const monthExpr = sql<string>`to_char(${purchaseOrder.businessDate}, 'YYYY-MM')`;
        const trendRows = await tx
          .select({ month: monthExpr, total: sql<string>`coalesce(sum(${purchaseOrder.totalAmount}), 0)::text` })
          .from(purchaseOrder)
          .where(and(purchaseScope, inArray(purchaseOrder.status, ['APPROVED', 'COMPLETED']), gte(purchaseOrder.businessDate, from), lte(purchaseOrder.businessDate, today)))
          .groupBy(monthExpr);
        const trendMap = emptyTrend();
        for (const row of trendRows) {
          if (trendMap.has(row.month)) trendMap.set(row.month, (trendMap.get(row.month) ?? new Decimal(0)).plus(row.total));
        }
        const statusRows = await tx
          .select({ status: purchaseOrder.status, count: sql<number>`count(*)::int` })
          .from(purchaseOrder)
          .where(purchaseScope)
          .groupBy(purchaseOrder.status);
        const topSuppliers = await tx
          .select({
            name: supplier.supplierName,
            amount: sql<string>`coalesce(sum(${purchaseOrder.totalAmount}), 0)::text`,
            orders: sql<number>`count(*)::int`,
          })
          .from(purchaseOrder)
          .innerJoin(supplier, and(eq(supplier.id, purchaseOrder.supplierId), eq(supplier.tenantId, actor.tenantId)))
          .where(and(purchaseScope, inArray(purchaseOrder.status, ['APPROVED', 'COMPLETED']), gte(purchaseOrder.businessDate, from), lte(purchaseOrder.businessDate, today)))
          .groupBy(supplier.id, supplier.supplierName)
          .orderBy(desc(sql`sum(${purchaseOrder.totalAmount})`))
          .limit(8);
        purchase = {
          trend: toTrend(trendMap),
          statusCounts: ORDER_STATUSES.map((status) => ({
            status,
            count: Number(statusRows.find((row) => row.status === status)?.count ?? 0),
          })),
          topSuppliers: topSuppliers.map((row) => ({ name: row.name, amount: new Decimal(row.amount).toFixed(6), orders: Number(row.orders) })),
        };
      }

      let lowStock: {
        warehouseName: string | null;
        materialCode: string | null;
        materialName: string | null;
        qty: string;
        reservedQty: string;
        available: string;
      }[] = [];
      if (canInventory) {
        const rows = await tx
          .select({
            warehouseName: warehouse.warehouseName,
            materialCode: material.materialCode,
            materialName: material.materialName,
            qty: inventoryBalance.qty,
            reservedQty: inventoryBalance.reservedQty,
          })
          .from(inventoryBalance)
          .leftJoin(warehouse, and(eq(warehouse.id, inventoryBalance.warehouseId), eq(warehouse.tenantId, actor.tenantId)))
          .leftJoin(material, and(eq(material.id, inventoryBalance.materialId), eq(material.tenantId, actor.tenantId)))
          .where(and(eq(inventoryBalance.tenantId, actor.tenantId), sql`${inventoryBalance.qty} <= ${inventoryBalance.reservedQty}`))
          .orderBy(sql`${inventoryBalance.qty} - ${inventoryBalance.reservedQty}`)
          .limit(8);
        lowStock = rows.map((row) => ({
          ...row,
          available: new Decimal(row.qty).minus(row.reservedQty).toFixed(6),
        }));
      }

      let financeAging: {
        receivablesAging: { bucket: string; amount: string }[];
        payablesAging: { bucket: string; amount: string }[];
      } | null = null;
      if (canFinance) {
        const bucketLabels = ['0-30 天', '31-60 天', '61-90 天', '90 天以上'];
        const bucketOf = (days: number) => days <= 30 ? 0 : days <= 60 ? 1 : days <= 90 ? 2 : 3;
        const daysSince = (date: string) => Math.max(0, Math.floor((Date.parse(today) - Date.parse(date)) / 86400000));
        const aging = (orders: { id: string; businessDate: string; totalAmount: string }[], payments: { sourceId: string; amount: string }[]) => {
          const paid = new Map<string, Decimal>();
          for (const payment of payments) {
            paid.set(payment.sourceId, (paid.get(payment.sourceId) ?? new Decimal(0)).plus(payment.amount));
          }
          const buckets = bucketLabels.map(() => new Decimal(0));
          for (const order of orders) {
            const outstanding = new Decimal(order.totalAmount).minus(paid.get(order.id) ?? new Decimal(0));
            if (outstanding.gt(0)) {
              const index = bucketOf(daysSince(order.businessDate));
              buckets[index] = buckets[index].plus(outstanding);
            }
          }
          return bucketLabels.map((bucket, index) => ({ bucket, amount: buckets[index].toFixed(6) }));
        };
        const paymentScope = actor.legalEntityId
          ? eq(financePayment.legalEntityId, actor.legalEntityId)
          : isNull(financePayment.legalEntityId);
        const salesForAging = await tx
          .select({ id: salesOrder.id, businessDate: salesOrder.businessDate, totalAmount: salesOrder.totalAmount })
          .from(salesOrder)
          .where(and(salesScope, inArray(salesOrder.status, ['APPROVED', 'COMPLETED'])));
        const salesPayments = await tx
          .select({ sourceId: financePayment.sourceId, amount: financePayment.amount })
          .from(financePayment)
          .where(and(eq(financePayment.tenantId, actor.tenantId), eq(financePayment.sourceType, 'SALES_ORDER'), eq(financePayment.status, 'APPROVED'), paymentScope));
        const purchaseForAging = await tx
          .select({ id: purchaseOrder.id, businessDate: purchaseOrder.businessDate, totalAmount: purchaseOrder.totalAmount })
          .from(purchaseOrder)
          .where(and(purchaseScope, inArray(purchaseOrder.status, ['APPROVED', 'COMPLETED'])));
        const purchasePayments = await tx
          .select({ sourceId: financePayment.sourceId, amount: financePayment.amount })
          .from(financePayment)
          .where(and(eq(financePayment.tenantId, actor.tenantId), eq(financePayment.sourceType, 'PURCHASE_ORDER'), eq(financePayment.status, 'APPROVED'), paymentScope));
        financeAging = {
          receivablesAging: aging(salesForAging, salesPayments),
          payablesAging: aging(purchaseForAging, purchasePayments),
        };
      }

      return { today, months, from, sales, purchase, lowStock, financeAging };
    });

    const financeSummary = canFinance
      ? await this.financeService.getSummary(actor.tenantId, actor.legalEntityId)
      : null;
    const finance = financeSummary
      ? { ...financeSummary, ...(data.financeAging ?? { receivablesAging: [], payablesAging: [] }) }
      : null;

    let inventory: {
      totalValue: string;
      warehouseValues: { warehouseName: string; value: string; qty: string }[];
      lowStock: typeof data.lowStock;
      summary: Awaited<ReturnType<InventoryService['getSummary']>>;
    } | null = null;
    if (canInventory) {
      const valuation = await this.inventoryService.getValuation(actor.tenantId);
      const byWarehouse = new Map<string, { value: Decimal; qty: Decimal }>();
      for (const item of valuation.items) {
        const name = item.warehouseName ?? '未命名仓库';
        const current = byWarehouse.get(name) ?? { value: new Decimal(0), qty: new Decimal(0) };
        current.value = current.value.plus(item.value);
        current.qty = current.qty.plus(item.qty);
        byWarehouse.set(name, current);
      }
      inventory = {
        totalValue: valuation.totalValue,
        warehouseValues: [...byWarehouse.entries()]
          .map(([warehouseName, value]) => ({ warehouseName, value: value.value.toFixed(6), qty: value.qty.toFixed(6) }))
          .sort((a, b) => new Decimal(b.value).cmp(a.value)),
        lowStock: data.lowStock,
        summary: await this.inventoryService.getSummary(actor.tenantId),
      };
    }

    return {
      generatedAt: new Date().toISOString(),
      period: { from: data.from, to: data.today, months: data.months },
      sales: data.sales,
      purchase: data.purchase,
      finance,
      inventory,
    };
  }
}

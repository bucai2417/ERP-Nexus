import { Controller, Get, Inject, Req } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { PERMISSIONS as P } from '@nexus/shared';
import { and, desc, eq, inArray, isNull, sql } from 'drizzle-orm';
import { Decimal } from 'decimal.js';
import { RequirePermissions } from '../../common/permissions.decorator';
import type { Database } from '../../db/client';
import { goodsReceipt, goodsReceiptLine, invoice, purchaseOrder, purchaseOrderLine, supplier } from '../../db/schema';
import { withTenant } from '../../db/tenant-tx';
import { DATABASE } from '../platform/database.token';
import type { AuthenticatedRequest } from '../identity/session.guard';
import { has, orderMetric } from './metrics';

@ApiTags('reports')
@Controller('reports')
@RequirePermissions(P.REPORT_DASHBOARD_VIEW)
export class ReportsController {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  @Get('orders')
  summary(@Req() req: AuthenticatedRequest) {
    const actor = req.session!;
    return withTenant(this.db, actor.tenantId, async tx => ({
      sales: has(actor, [P.SALES_ORDER_VIEW]) ? await orderMetric(tx, actor, 'sales') : null,
      purchase: has(actor, [P.PURCHASE_ORDER_VIEW]) ? await orderMetric(tx, actor, 'purchase') : null,
    }));
  }

  /** 采购三单匹配：采购订单 / 收货 / 发票金额对比，容差 0.01。 */
  @Get('three-way-match')
  async threeWayMatch(@Req() req: AuthenticatedRequest) {
    const actor = req.session!;
    const empty = { generatedAt: new Date().toISOString(), total: 0, matched: 0, exceptionCount: 0, tolerance: '0.010000', items: [] };
    if (!has(actor, [P.PURCHASE_ORDER_VIEW])) return empty;
    return withTenant(this.db, actor.tenantId, async (tx) => {
      const scope = actor.legalEntityId
        ? eq(purchaseOrder.legalEntityId, actor.legalEntityId)
        : isNull(purchaseOrder.legalEntityId);
      const orders = await tx
        .select({
          id: purchaseOrder.id,
          documentNo: purchaseOrder.documentNo,
          supplierName: supplier.supplierName,
          businessDate: purchaseOrder.businessDate,
          currency: purchaseOrder.currency,
          orderStatus: purchaseOrder.status,
          totalAmount: purchaseOrder.totalAmount,
        })
        .from(purchaseOrder)
        .leftJoin(supplier, and(eq(supplier.id, purchaseOrder.supplierId), eq(supplier.tenantId, actor.tenantId)))
        .where(and(eq(purchaseOrder.tenantId, actor.tenantId), scope, inArray(purchaseOrder.status, ['APPROVED', 'COMPLETED'])))
        .orderBy(desc(purchaseOrder.businessDate), desc(purchaseOrder.createdAt))
        .limit(100);
      if (!orders.length) return { ...empty, generatedAt: new Date().toISOString() };
      const ids = orders.map((order) => order.id);
      const receiptRows = await tx
        .select({
          orderId: goodsReceipt.purchaseOrderId,
          amount: sql<string>`coalesce(sum(${goodsReceiptLine.quantity} * ${purchaseOrderLine.unitPrice}), 0)::text`,
        })
        .from(goodsReceiptLine)
        .innerJoin(goodsReceipt, and(eq(goodsReceipt.id, goodsReceiptLine.receiptId), eq(goodsReceipt.tenantId, actor.tenantId)))
        .innerJoin(purchaseOrderLine, and(eq(purchaseOrderLine.id, goodsReceiptLine.purchaseOrderLineId), eq(purchaseOrderLine.tenantId, actor.tenantId)))
        .where(and(eq(goodsReceiptLine.tenantId, actor.tenantId), inArray(goodsReceipt.purchaseOrderId, ids)))
        .groupBy(goodsReceipt.purchaseOrderId);
      const invoiceRows = await tx
        .select({
          orderId: invoice.sourceOrderId,
          amount: sql<string>`coalesce(sum(case when ${invoice.status} = 'ISSUED' then ${invoice.amount} else 0 end), 0)::text`,
          count: sql<number>`count(*) filter (where ${invoice.status} = 'ISSUED')::int`,
        })
        .from(invoice)
        .where(and(eq(invoice.tenantId, actor.tenantId), eq(invoice.invoiceType, 'PURCHASE'), inArray(invoice.sourceOrderId, ids)))
        .groupBy(invoice.sourceOrderId);
      const receiptMap = new Map(receiptRows.map((row) => [row.orderId, row.amount]));
      const invoiceMap = new Map(invoiceRows.map((row) => [row.orderId, row]));
      const tolerance = new Decimal('0.010000');
      const items = orders.map((order) => {
        const orderAmount = new Decimal(order.totalAmount);
        const received = new Decimal(receiptMap.get(order.id) ?? '0');
        const invoiceRow = invoiceMap.get(order.id);
        const invoiced = new Decimal(invoiceRow?.amount ?? '0');
        const invoiceCount = Number(invoiceRow?.count ?? 0);
        let status: 'MATCHED' | 'RECEIPT_PENDING' | 'RECEIPT_OVER' | 'INVOICE_PENDING' | 'INVOICE_VARIANCE' = 'MATCHED';
        if (received.lt(orderAmount.minus(tolerance))) status = 'RECEIPT_PENDING';
        else if (received.gt(orderAmount.plus(tolerance))) status = 'RECEIPT_OVER';
        else if (invoiceCount === 0) status = 'INVOICE_PENDING';
        else if (invoiced.minus(orderAmount).abs().gt(tolerance)) status = 'INVOICE_VARIANCE';
        return {
          id: order.id,
          documentNo: order.documentNo,
          supplierName: order.supplierName,
          businessDate: order.businessDate,
          currency: order.currency,
          orderStatus: order.orderStatus,
          orderAmount: orderAmount.toFixed(6),
          receivedAmount: received.toFixed(6),
          invoicedAmount: invoiced.toFixed(6),
          invoiceCount,
          receiptVariance: received.minus(orderAmount).toFixed(6),
          invoiceVariance: invoiced.minus(orderAmount).toFixed(6),
          status,
        };
      });
      const matched = items.filter((item) => item.status === 'MATCHED').length;
      return {
        generatedAt: new Date().toISOString(),
        total: items.length,
        matched,
        exceptionCount: items.length - matched,
        tolerance: tolerance.toFixed(6),
        items,
      };
    });
  }

  /** 增值税测算：按已开具发票的销项/进项税额汇总，按月份展示应纳/留抵。 */
  @Get('tax')
  tax(@Req() req: AuthenticatedRequest) {
    const actor = req.session!;
    return withTenant(this.db, actor.tenantId, async (tx) => {
      const rows = await tx
        .select({ invoiceType: invoice.invoiceType, taxAmount: invoice.taxAmount, invoiceDate: invoice.invoiceDate })
        .from(invoice)
        .where(and(eq(invoice.tenantId, actor.tenantId), eq(invoice.status, 'ISSUED')));
      let outputVat = new Decimal(0);
      let inputVat = new Decimal(0);
      const months = new Map<string, { output: Decimal; input: Decimal }>();
      for (const row of rows) {
        if (row.invoiceType === 'SALES') {
          outputVat = outputVat.plus(row.taxAmount);
          const key = row.invoiceDate.slice(0, 7);
          const bucket = months.get(key) ?? { output: new Decimal(0), input: new Decimal(0) };
          bucket.output = bucket.output.plus(row.taxAmount);
          months.set(key, bucket);
        } else {
          inputVat = inputVat.plus(row.taxAmount);
          const key = row.invoiceDate.slice(0, 7);
          const bucket = months.get(key) ?? { output: new Decimal(0), input: new Decimal(0) };
          bucket.input = bucket.input.plus(row.taxAmount);
          months.set(key, bucket);
        }
      }
      const net = outputVat.minus(inputVat);
      const monthly = [...months.entries()]
        .sort(([a], [b]) => a.localeCompare(b))
        .slice(-12)
        .map(([month, v]) => ({
          month,
          outputVat: v.output.toFixed(6),
          inputVat: v.input.toFixed(6),
          payable: v.output.minus(v.input).gt(0) ? v.output.minus(v.input).toFixed(6) : '0.000000',
        }));
      return {
        outputVat: outputVat.toFixed(6),
        inputVat: inputVat.toFixed(6),
        payable: net.gt(0) ? net.toFixed(6) : '0.000000',
        credit: net.lt(0) ? net.abs().toFixed(6) : '0.000000',
        monthly,
      };
    });
  }
}

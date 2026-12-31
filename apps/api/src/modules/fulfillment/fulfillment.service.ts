import { BadRequestException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { and, desc, eq, inArray, isNull, sql } from 'drizzle-orm';
import { Decimal } from 'decimal.js';
import type { DeliveryCreateInput, GoodsReceiptCreateInput } from '@nexus/shared';
import { ERROR_CODES } from '@nexus/shared';
import { nextDocumentNo } from '../../common/document-number';
import { emitAutomationEvent, type AutomationEvent } from '../../common/automation-bus';
import type { Database } from '../../db/client';
import {
  deliveryOrder,
  deliveryOrderLine,
  goodsReceipt,
  goodsReceiptLine,
  inventoryBalance,
  material,
  purchaseOrder,
  purchaseOrderLine,
  salesOrder,
  salesOrderLine,
} from '../../db/schema';
import { withTenant } from '../../db/tenant-tx';
import { postAutoJournal } from '../finance/ledger-posting';
import { assertOpenPeriod } from '../finance/accounting-period.service';
import { InventoryService } from '../inventory/inventory.service';
import { AuditService } from '../platform/audit.service';
import { DATABASE } from '../platform/database.token';
import { t } from '../../common/i18n';

export interface FulfillmentRequestMeta {
  requestId?: string | null;
  clientIp?: string | null;
}

@Injectable()
export class FulfillmentService {
  constructor(
    @Inject(DATABASE) private readonly database: Database,
    private readonly audit: AuditService,
    private readonly inventory: InventoryService,
  ) {}

  private legalCond(table: { tenantId: any; legalEntityId: any }, tenantId: string, legalEntityId: string | null) {
    return legalEntityId
      ? and(eq(table.tenantId, tenantId), eq(table.legalEntityId, legalEntityId))!
      : and(eq(table.tenantId, tenantId), isNull(table.legalEntityId))!;
  }

  private buildQuantities(
    inputLines: { lineId: string; quantity: string }[],
    lineMap: Map<string, { id: string; quantity: string }>,
    doneMap: Map<string, string>,
    actionLabel: string,
  ) {
    if (!inputLines.length) throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message: t('err.enter-at-least-one-line-with-a-quantity') });
    const qtyByLine = new Map<string, Decimal>();
    for (const item of inputLines) {
      const line = lineMap.get(item.lineId);
      if (!line) throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message: t('err.the-line-does-not-belong-to-this-order') });
      const qty = new Decimal(item.quantity);
      if (qty.lte(0) || qty.decimalPlaces() > 6) {
        throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message: t('err.the-quantity-must-be-greater-than-0-with-up-to') });
      }
      qtyByLine.set(item.lineId, (qtyByLine.get(item.lineId) ?? new Decimal(0)).plus(qty));
    }
    for (const [lineId, qty] of qtyByLine) {
      const line = lineMap.get(lineId)!;
      const done = new Decimal(doneMap.get(lineId) ?? '0');
      const outstanding = new Decimal(line.quantity).minus(done);
      if (qty.gt(outstanding)) {
        throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message: t('err.fulfillment.qtyExceeded', { action: actionLabel }) });
      }
    }
    return qtyByLine;
  }

  async receivePurchaseOrder(
    tenantId: string,
    actorId: string,
    legalEntityId: string | null,
    orderId: string,
    input: GoodsReceiptCreateInput,
    meta: FulfillmentRequestMeta,
  ) {
    let completedEvent: AutomationEvent | null = null;
    const result = await withTenant(this.database, tenantId, async (tx) => {
      await assertOpenPeriod(tx, tenantId, input.receiptDate, legalEntityId);
      const [order] = await tx
        .select()
        .from(purchaseOrder)
        .where(and(eq(purchaseOrder.tenantId, tenantId), eq(purchaseOrder.id, orderId), this.legalCond(purchaseOrder, tenantId, legalEntityId)))
        .for('update');
      if (!order) throw new NotFoundException({ code: ERROR_CODES.SYSTEM_NOT_FOUND, message: t('err.the-purchase-order-does-not-exist') });
      if (order.status !== 'APPROVED') {
        throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message: t('err.only-an-approved-purchase-order-can-be-receive') });
      }
      const lines = await tx
        .select()
        .from(purchaseOrderLine)
        .where(and(eq(purchaseOrderLine.tenantId, tenantId), eq(purchaseOrderLine.orderId, orderId)));
      const lineMap = new Map(lines.map((l) => [l.id, l]));
      const receivedRows = await tx
        .select({ lineId: goodsReceiptLine.purchaseOrderLineId, qty: sql<string>`sum(${goodsReceiptLine.quantity})::text` })
        .from(goodsReceiptLine)
        .innerJoin(goodsReceipt, and(eq(goodsReceipt.id, goodsReceiptLine.receiptId), eq(goodsReceipt.tenantId, tenantId)))
        .where(eq(goodsReceipt.purchaseOrderId, orderId))
        .groupBy(goodsReceiptLine.purchaseOrderLineId);
      const doneMap = new Map(receivedRows.map((r) => [r.lineId, r.qty ?? '0']));
      const qtyByLine = this.buildQuantities(input.lines, lineMap, doneMap, '收货');
      const inputByLine = new Map(input.lines.map((l) => [l.lineId, l]));

      const documentNo = await nextDocumentNo(tx, tenantId, 'GOODS_RECEIPT', 'GR');
      const [receipt] = await tx
        .insert(goodsReceipt)
        .values({
          tenantId,
          legalEntityId,
          documentNo,
          purchaseOrderId: orderId,
          warehouseId: input.warehouseId,
          receiptDate: input.receiptDate,
          remark: input.remark || null,
          createdBy: actorId,
        })
        .returning();

      const insertedLines: (typeof goodsReceiptLine.$inferSelect)[] = [];
      let seq = 0;
      for (const [lineId, qty] of qtyByLine) {
        const line = lineMap.get(lineId)!;
        seq += 1;
        const [rl] = await tx
          .insert(goodsReceiptLine)
          .values({
            tenantId,
            receiptId: receipt.id,
            lineNo: seq,
            purchaseOrderLineId: lineId,
            materialId: line.materialId,
            quantity: qty.toFixed(6),
          })
          .returning();
        insertedLines.push(rl);
        await this.inventory.postMovementInTx(
          tx,
          tenantId,
          actorId,
          {
            warehouseId: input.warehouseId,
            materialId: line.materialId,
            direction: 'IN',
            quantity: qty.toFixed(6),
            unitCost: line.unitPrice,
            businessType: 'PURCHASE_IN',
            businessDate: input.receiptDate,
            batchNo: inputByLine.get(lineId)?.batchNo || undefined,
            expiryDate: inputByLine.get(lineId)?.expiryDate || undefined,
            sourceType: 'PURCHASE_RECEIPT',
            sourceId: receipt.id,
            remark: `采购收货 ${documentNo}`,
          },
          meta,
        );
      }

      let journalAmount = new Decimal(0);
      let journalTax = new Decimal(0);
      for (const [lineId, qty] of qtyByLine) {
        const line = lineMap.get(lineId)!;
        const amount = qty.mul(line.unitPrice).toDecimalPlaces(6, Decimal.ROUND_HALF_UP);
        journalAmount = journalAmount.plus(amount);
        journalTax = journalTax.plus(amount.mul(line.taxRate).toDecimalPlaces(6, Decimal.ROUND_HALF_UP));
      }
      if (journalAmount.gt(0)) {
        await postAutoJournal(tx, tenantId, legalEntityId, {
          voucherDate: input.receiptDate,
          description: `采购收货 ${documentNo}（${order.documentNo}）`,
          sourceType: 'PURCHASE_RECEIPT',
          sourceId: receipt.id,
          sourceNo: documentNo,
          createdBy: actorId,
          lines: [
            { accountCode: '1405', summary: '采购入库', debit: journalAmount.toFixed(6) },
            ...(journalTax.gt(0) ? [{ accountCode: '2221', summary: '进项税额', debit: journalTax.toFixed(6) }] : []),
            { accountCode: '2202', summary: '应付账款', credit: journalAmount.plus(journalTax).toFixed(6) },
          ],
        });
      }

      let allDone = true;
      for (const line of lines) {
        const done = new Decimal(doneMap.get(line.id) ?? '0').plus(qtyByLine.get(line.id) ?? new Decimal(0));
        if (done.lt(new Decimal(line.quantity))) {
          allDone = false;
          break;
        }
      }
      let orderStatus = order.status;
      if (allDone) {
        orderStatus = 'COMPLETED';
        await tx
          .update(purchaseOrder)
          .set({ status: 'COMPLETED', version: sql`${purchaseOrder.version} + 1`, updatedAt: new Date() })
          .where(and(eq(purchaseOrder.tenantId, tenantId), eq(purchaseOrder.id, orderId), eq(purchaseOrder.status, 'APPROVED')));
        completedEvent = {
          tenantId,
          triggerType: 'PURCHASE_ORDER_COMPLETED',
          entityType: 'purchase-order',
          entityId: orderId,
          entityNo: order.documentNo,
          amount: order.totalAmount,
          ownerId: order.createdBy ?? null,
          link: '/purchase/orders',
        };
      }

      await this.audit.record(tx, {
        tenantId,
        userId: actorId,
        action: 'purchase.receipt.create',
        resourceType: 'goods_receipt',
        resourceId: receipt.id,
        payload: { documentNo, purchaseOrderId: orderId, warehouseId: input.warehouseId, lineCount: insertedLines.length, orderStatus },
        ...meta,
      });

      return { receipt: { ...receipt, lines: insertedLines }, orderStatus };
    });
    if (completedEvent) void emitAutomationEvent(completedEvent);
    return result;
  }

  async deliverSalesOrder(
    tenantId: string,
    actorId: string,
    legalEntityId: string | null,
    orderId: string,
    input: DeliveryCreateInput,
    meta: FulfillmentRequestMeta,
  ) {
    let completedEvent: AutomationEvent | null = null;
    const result = await withTenant(this.database, tenantId, async (tx) => {
      await assertOpenPeriod(tx, tenantId, input.deliveryDate, legalEntityId);
      const [order] = await tx
        .select()
        .from(salesOrder)
        .where(and(eq(salesOrder.tenantId, tenantId), eq(salesOrder.id, orderId), this.legalCond(salesOrder, tenantId, legalEntityId)))
        .for('update');
      if (!order) throw new NotFoundException({ code: ERROR_CODES.SYSTEM_NOT_FOUND, message: t('err.the-sales-order-does-not-exist') });
      if (order.status !== 'APPROVED') {
        throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message: t('err.only-an-approved-sales-order-can-be-delivered') });
      }
      const lines = await tx
        .select()
        .from(salesOrderLine)
        .where(and(eq(salesOrderLine.tenantId, tenantId), eq(salesOrderLine.orderId, orderId)));
      const lineMap = new Map(lines.map((l) => [l.id, l]));
      const deliveredRows = await tx
        .select({ lineId: deliveryOrderLine.salesOrderLineId, qty: sql<string>`sum(${deliveryOrderLine.quantity})::text` })
        .from(deliveryOrderLine)
        .innerJoin(deliveryOrder, and(eq(deliveryOrder.id, deliveryOrderLine.deliveryOrderId), eq(deliveryOrder.tenantId, tenantId)))
        .where(eq(deliveryOrder.salesOrderId, orderId))
        .groupBy(deliveryOrderLine.salesOrderLineId);
      const doneMap = new Map(deliveredRows.map((r) => [r.lineId, r.qty ?? '0']));
      const qtyByLine = this.buildQuantities(input.lines, lineMap, doneMap, '发货');
      const inputByLine = new Map(input.lines.map((l) => [l.lineId, l]));

      const documentNo = await nextDocumentNo(tx, tenantId, 'DELIVERY_ORDER', 'DO');
      const [delivery] = await tx
        .insert(deliveryOrder)
        .values({
          tenantId,
          legalEntityId,
          documentNo,
          salesOrderId: orderId,
          warehouseId: input.warehouseId,
          deliveryDate: input.deliveryDate,
          remark: input.remark || null,
          createdBy: actorId,
        })
        .returning();

      const insertedLines: (typeof deliveryOrderLine.$inferSelect)[] = [];
      let seq = 0;
      for (const [lineId, qty] of qtyByLine) {
        const line = lineMap.get(lineId)!;
        seq += 1;
        const [rl] = await tx
          .insert(deliveryOrderLine)
          .values({
            tenantId,
            deliveryOrderId: delivery.id,
            lineNo: seq,
            salesOrderLineId: lineId,
            materialId: line.materialId,
            quantity: qty.toFixed(6),
          })
          .returning();
        insertedLines.push(rl);
        await this.inventory.postMovementInTx(
          tx,
          tenantId,
          actorId,
          {
            warehouseId: input.warehouseId,
            materialId: line.materialId,
            direction: 'OUT',
            quantity: qty.toFixed(6),
            businessType: 'SALES_OUT',
            businessDate: input.deliveryDate,
            batchNo: inputByLine.get(lineId)?.batchNo || undefined,
            sourceType: 'DELIVERY',
            sourceId: delivery.id,
            remark: `销售发货 ${documentNo}`,
          },
          meta,
        );
        const [balance] = await tx.select({ reservedQty: inventoryBalance.reservedQty })
          .from(inventoryBalance)
          .where(and(
            eq(inventoryBalance.tenantId, tenantId),
            eq(inventoryBalance.warehouseId, input.warehouseId),
            eq(inventoryBalance.materialId, line.materialId),
          ));
        if (balance && new Decimal(balance.reservedQty).gte(qty)) {
          await this.inventory.releaseStockTx(tx, tenantId, actorId, {
            warehouseId: input.warehouseId, materialId: line.materialId, quantity: qty.toFixed(6),
            sourceType: 'DELIVERY', sourceId: delivery.id,
          }, meta);
        }
      }

      let journalAmount = new Decimal(0);
      let journalTax = new Decimal(0);
      for (const [lineId, qty] of qtyByLine) {
        const line = lineMap.get(lineId)!;
        const amount = qty.mul(line.unitPrice).toDecimalPlaces(6, Decimal.ROUND_HALF_UP);
        journalAmount = journalAmount.plus(amount);
        journalTax = journalTax.plus(amount.mul(line.taxRate).toDecimalPlaces(6, Decimal.ROUND_HALF_UP));
      }
      if (journalAmount.gt(0)) {
        await postAutoJournal(tx, tenantId, legalEntityId, {
          voucherDate: input.deliveryDate,
          description: `销售发货 ${documentNo}（${order.documentNo}）`,
          sourceType: 'DELIVERY',
          sourceId: delivery.id,
          sourceNo: documentNo,
          createdBy: actorId,
          lines: [
            { accountCode: '1122', summary: '应收账款', debit: journalAmount.plus(journalTax).toFixed(6) },
            { accountCode: '6001', summary: '主营业务收入', credit: journalAmount.toFixed(6) },
            ...(journalTax.gt(0) ? [{ accountCode: '2221', summary: '销项税额', credit: journalTax.toFixed(6) }] : []),
          ],
        });
      }

      let allDone = true;
      for (const line of lines) {
        const done = new Decimal(doneMap.get(line.id) ?? '0').plus(qtyByLine.get(line.id) ?? new Decimal(0));
        if (done.lt(new Decimal(line.quantity))) {
          allDone = false;
          break;
        }
      }
      let orderStatus = order.status;
      if (allDone) {
        orderStatus = 'COMPLETED';
        await tx
          .update(salesOrder)
          .set({ status: 'COMPLETED', version: sql`${salesOrder.version} + 1`, updatedAt: new Date() })
          .where(and(eq(salesOrder.tenantId, tenantId), eq(salesOrder.id, orderId), eq(salesOrder.status, 'APPROVED')));
        completedEvent = {
          tenantId,
          triggerType: 'SALES_ORDER_COMPLETED',
          entityType: 'sales-order',
          entityId: orderId,
          entityNo: order.documentNo,
          amount: order.totalAmount,
          ownerId: order.createdBy ?? null,
          link: '/sales/orders',
        };
      }

      await this.audit.record(tx, {
        tenantId,
        userId: actorId,
        action: 'sales.delivery.create',
        resourceType: 'delivery_order',
        resourceId: delivery.id,
        payload: { documentNo, salesOrderId: orderId, warehouseId: input.warehouseId, lineCount: insertedLines.length, orderStatus },
        ...meta,
      });

      return { delivery: { ...delivery, lines: insertedLines }, orderStatus };
    });
    if (completedEvent) void emitAutomationEvent(completedEvent);
    return result;
  }

  async listPurchaseReceipts(tenantId: string, legalEntityId: string | null, orderId: string) {
    return withTenant(this.database, tenantId, async (tx) => {
      const headers = await tx
        .select()
        .from(goodsReceipt)
        .where(and(eq(goodsReceipt.tenantId, tenantId), eq(goodsReceipt.purchaseOrderId, orderId), this.legalCond(goodsReceipt, tenantId, legalEntityId)))
        .orderBy(desc(goodsReceipt.createdAt));
      if (!headers.length) return [];
      const lines = await tx
        .select({
          id: goodsReceiptLine.id,
          receiptId: goodsReceiptLine.receiptId,
          lineNo: goodsReceiptLine.lineNo,
          quantity: goodsReceiptLine.quantity,
          materialId: goodsReceiptLine.materialId,
          materialCode: material.materialCode,
          materialName: material.materialName,
        })
        .from(goodsReceiptLine)
        .leftJoin(material, and(eq(material.id, goodsReceiptLine.materialId), eq(material.tenantId, tenantId)))
        .where(inArray(goodsReceiptLine.receiptId, headers.map((h) => h.id)))
        .orderBy(goodsReceiptLine.lineNo);
      return headers.map((h) => ({ ...h, lines: lines.filter((l) => l.receiptId === h.id) }));
    });
  }

  async listSalesDeliveries(tenantId: string, legalEntityId: string | null, orderId: string) {
    return withTenant(this.database, tenantId, async (tx) => {
      const headers = await tx
        .select()
        .from(deliveryOrder)
        .where(and(eq(deliveryOrder.tenantId, tenantId), eq(deliveryOrder.salesOrderId, orderId), this.legalCond(deliveryOrder, tenantId, legalEntityId)))
        .orderBy(desc(deliveryOrder.createdAt));
      if (!headers.length) return [];
      const lines = await tx
        .select({
          id: deliveryOrderLine.id,
          deliveryOrderId: deliveryOrderLine.deliveryOrderId,
          lineNo: deliveryOrderLine.lineNo,
          quantity: deliveryOrderLine.quantity,
          materialId: deliveryOrderLine.materialId,
          materialCode: material.materialCode,
          materialName: material.materialName,
        })
        .from(deliveryOrderLine)
        .leftJoin(material, and(eq(material.id, deliveryOrderLine.materialId), eq(material.tenantId, tenantId)))
        .where(inArray(deliveryOrderLine.deliveryOrderId, headers.map((h) => h.id)))
        .orderBy(deliveryOrderLine.lineNo);
      return headers.map((h) => ({ ...h, lines: lines.filter((l) => l.deliveryOrderId === h.id) }));
    });
  }
}

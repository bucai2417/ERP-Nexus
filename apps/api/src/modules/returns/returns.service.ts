import { BadRequestException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { and, desc, eq, inArray, isNull, sql } from 'drizzle-orm';
import { Decimal } from 'decimal.js';
import type { PurchaseReturnCreateInput, SalesReturnCreateInput } from '@nexus/shared';
import { ERROR_CODES } from '@nexus/shared';
import { nextDocumentNo } from '../../common/document-number';
import type { Database } from '../../db/client';
import {
  deliveryOrder,
  deliveryOrderLine,
  goodsReceipt,
  goodsReceiptLine,
  material,
  purchaseOrder,
  purchaseOrderLine,
  purchaseReturn,
  purchaseReturnLine,
  salesOrder,
  salesOrderLine,
  salesReturn,
  salesReturnLine,
} from '../../db/schema';
import { withTenant } from '../../db/tenant-tx';
import { postAutoJournal } from '../finance/ledger-posting';
import { assertOpenPeriod } from '../finance/accounting-period.service';
import { InventoryService } from '../inventory/inventory.service';
import { AuditService } from '../platform/audit.service';
import { DATABASE } from '../platform/database.token';
import { t } from '../../common/i18n';

export interface ReturnRequestMeta {
  requestId?: string | null;
  clientIp?: string | null;
}

interface ReturnLineInput {
  lineId: string;
  quantity: string;
}

const ZERO = new Decimal(0);

@Injectable()
export class ReturnsService {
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

  /** 汇总本次退货数量；超过「已履约 - 已退」的数量直接拒绝。 */
  private buildQuantities(
    inputLines: ReturnLineInput[],
    lineMap: Map<string, { id: string }>,
    doneMap: Map<string, string>,
    returnedMap: Map<string, string>,
  ) {
    if (!inputLines.length) throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message: t('err.enter-at-least-one-line-with-a-quantity') });
    const qtyByLine = new Map<string, Decimal>();
    for (const item of inputLines) {
      if (!lineMap.has(item.lineId)) {
        throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message: t('err.the-line-does-not-belong-to-this-order') });
      }
      const qty = new Decimal(item.quantity);
      if (qty.lte(0) || qty.decimalPlaces() > 6) {
        throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message: t('err.the-quantity-must-be-greater-than-0-with-up-to') });
      }
      qtyByLine.set(item.lineId, (qtyByLine.get(item.lineId) ?? ZERO).plus(qty));
    }
    for (const [lineId, qty] of qtyByLine) {
      const available = new Decimal(doneMap.get(lineId) ?? '0').minus(returnedMap.get(lineId) ?? '0');
      if (qty.gt(available)) {
        throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message: t('err.the-return-quantity-exceeds-the-returnable-qua') });
      }
    }
    return qtyByLine;
  }

  async createSalesReturn(
    tenantId: string,
    actorId: string,
    legalEntityId: string | null,
    orderId: string,
    input: SalesReturnCreateInput,
    meta: ReturnRequestMeta,
  ) {
    return withTenant(this.database, tenantId, async (tx) => {
      await assertOpenPeriod(tx, tenantId, input.returnDate, legalEntityId);
      const [order] = await tx
        .select()
        .from(salesOrder)
        .where(and(eq(salesOrder.tenantId, tenantId), eq(salesOrder.id, orderId), this.legalCond(salesOrder, tenantId, legalEntityId)))
        .for('update');
      if (!order) throw new NotFoundException({ code: ERROR_CODES.SYSTEM_NOT_FOUND, message: t('err.the-sales-order-does-not-exist') });
      if (!['APPROVED', 'COMPLETED'].includes(order.status)) {
        throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message: t('err.only-an-approved-or-completed-sales-order-can-') });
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
      const returnedRows = await tx
        .select({ lineId: salesReturnLine.salesOrderLineId, qty: sql<string>`sum(${salesReturnLine.quantity})::text` })
        .from(salesReturnLine)
        .innerJoin(salesReturn, and(eq(salesReturn.id, salesReturnLine.returnId), eq(salesReturn.tenantId, tenantId)))
        .where(eq(salesReturn.salesOrderId, orderId))
        .groupBy(salesReturnLine.salesOrderLineId);
      const qtyByLine = this.buildQuantities(
        input.lines,
        lineMap,
        new Map(deliveredRows.map((r) => [r.lineId, r.qty ?? '0'])),
        new Map(returnedRows.map((r) => [r.lineId, r.qty ?? '0'])),
      );
      const inputByLine = new Map(input.lines.map((l) => [l.lineId, l]));

      const documentNo = await nextDocumentNo(tx, tenantId, 'SALES_RETURN', 'SR');
      let amountTotal = ZERO;
      let taxTotal = ZERO;
      const lineValues: {
        lineNo: number;
        salesOrderLineId: string;
        materialId: string;
        quantity: string;
        unitPrice: string;
        taxRate: string;
        amount: string;
        taxAmount: string;
      }[] = [];
      let seq = 0;
      for (const [lineId, qty] of qtyByLine) {
        const line = lineMap.get(lineId)!;
        seq += 1;
        const amount = qty.mul(line.unitPrice).toDecimalPlaces(6, Decimal.ROUND_HALF_UP);
        const taxAmount = amount.mul(line.taxRate).toDecimalPlaces(6, Decimal.ROUND_HALF_UP);
        amountTotal = amountTotal.plus(amount);
        taxTotal = taxTotal.plus(taxAmount);
        lineValues.push({
          lineNo: seq,
          salesOrderLineId: lineId,
          materialId: line.materialId,
          quantity: qty.toFixed(6),
          unitPrice: line.unitPrice,
          taxRate: line.taxRate,
          amount: amount.toFixed(6),
          taxAmount: taxAmount.toFixed(6),
        });
      }
      const [ret] = await tx
        .insert(salesReturn)
        .values({
          tenantId,
          legalEntityId: order.legalEntityId,
          documentNo,
          salesOrderId: orderId,
          customerId: order.customerId,
          warehouseId: input.warehouseId,
          returnDate: input.returnDate,
          reason: input.reason || null,
          totalAmount: amountTotal.plus(taxTotal).toFixed(6),
          taxAmount: taxTotal.toFixed(6),
          remark: input.remark || null,
          createdBy: actorId,
        })
        .returning();
      const insertedLines = await tx
        .insert(salesReturnLine)
        .values(lineValues.map((v) => ({ tenantId, returnId: ret.id, ...v })))
        .returning();

      for (const line of insertedLines) {
        await this.inventory.postMovementInTx(
          tx,
          tenantId,
          actorId,
          {
            warehouseId: input.warehouseId,
            materialId: line.materialId,
            direction: 'IN',
            quantity: line.quantity,
            unitCost: line.unitPrice,
            businessType: 'SALES_RETURN',
            businessDate: input.returnDate,
            batchNo: inputByLine.get(line.salesOrderLineId)?.batchNo || undefined,
            sourceType: 'SALES_RETURN',
            sourceId: ret.id,
            remark: `销售退货 ${documentNo}`,
          },
          meta,
        );
      }

      if (amountTotal.gt(0) || taxTotal.gt(0)) {
        await postAutoJournal(tx, tenantId, order.legalEntityId, {
          voucherDate: input.returnDate,
          description: `销售退货 ${documentNo}（${order.documentNo}）`,
          sourceType: 'SALES_RETURN',
          sourceId: ret.id,
          sourceNo: documentNo,
          createdBy: actorId,
          lines: [
            ...(amountTotal.gt(0) ? [{ accountCode: '6001', summary: '冲减主营业务收入', debit: amountTotal.toFixed(6) }] : []),
            ...(taxTotal.gt(0) ? [{ accountCode: '2221', summary: '冲减销项税额', debit: taxTotal.toFixed(6) }] : []),
            { accountCode: '1122', summary: '冲减应收账款', credit: amountTotal.plus(taxTotal).toFixed(6) },
          ],
        });
      }

      await this.audit.record(tx, {
        tenantId,
        userId: actorId,
        action: 'sales.return.create',
        resourceType: 'sales_return',
        resourceId: ret.id,
        payload: {
          documentNo,
          salesOrderId: orderId,
          warehouseId: input.warehouseId,
          lineCount: insertedLines.length,
          totalAmount: amountTotal.plus(taxTotal).toFixed(6),
        },
        ...meta,
      });

      return { ...ret, lines: insertedLines };
    });
  }

  async createPurchaseReturn(
    tenantId: string,
    actorId: string,
    legalEntityId: string | null,
    orderId: string,
    input: PurchaseReturnCreateInput,
    meta: ReturnRequestMeta,
  ) {
    return withTenant(this.database, tenantId, async (tx) => {
      await assertOpenPeriod(tx, tenantId, input.returnDate, legalEntityId);
      const [order] = await tx
        .select()
        .from(purchaseOrder)
        .where(and(eq(purchaseOrder.tenantId, tenantId), eq(purchaseOrder.id, orderId), this.legalCond(purchaseOrder, tenantId, legalEntityId)))
        .for('update');
      if (!order) throw new NotFoundException({ code: ERROR_CODES.SYSTEM_NOT_FOUND, message: t('err.the-purchase-order-does-not-exist') });
      if (!['APPROVED', 'COMPLETED'].includes(order.status)) {
        throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message: t('err.only-an-approved-or-completed-purchase-order-c') });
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
      const returnedRows = await tx
        .select({ lineId: purchaseReturnLine.purchaseOrderLineId, qty: sql<string>`sum(${purchaseReturnLine.quantity})::text` })
        .from(purchaseReturnLine)
        .innerJoin(purchaseReturn, and(eq(purchaseReturn.id, purchaseReturnLine.returnId), eq(purchaseReturn.tenantId, tenantId)))
        .where(eq(purchaseReturn.purchaseOrderId, orderId))
        .groupBy(purchaseReturnLine.purchaseOrderLineId);
      const qtyByLine = this.buildQuantities(
        input.lines,
        lineMap,
        new Map(receivedRows.map((r) => [r.lineId, r.qty ?? '0'])),
        new Map(returnedRows.map((r) => [r.lineId, r.qty ?? '0'])),
      );
      const inputByLine = new Map(input.lines.map((l) => [l.lineId, l]));

      const documentNo = await nextDocumentNo(tx, tenantId, 'PURCHASE_RETURN', 'PRT');
      let amountTotal = ZERO;
      let taxTotal = ZERO;
      const lineValues: {
        lineNo: number;
        purchaseOrderLineId: string;
        materialId: string;
        quantity: string;
        unitPrice: string;
        taxRate: string;
        amount: string;
        taxAmount: string;
      }[] = [];
      let seq = 0;
      for (const [lineId, qty] of qtyByLine) {
        const line = lineMap.get(lineId)!;
        seq += 1;
        const amount = qty.mul(line.unitPrice).toDecimalPlaces(6, Decimal.ROUND_HALF_UP);
        const taxAmount = amount.mul(line.taxRate).toDecimalPlaces(6, Decimal.ROUND_HALF_UP);
        amountTotal = amountTotal.plus(amount);
        taxTotal = taxTotal.plus(taxAmount);
        lineValues.push({
          lineNo: seq,
          purchaseOrderLineId: lineId,
          materialId: line.materialId,
          quantity: qty.toFixed(6),
          unitPrice: line.unitPrice,
          taxRate: line.taxRate,
          amount: amount.toFixed(6),
          taxAmount: taxAmount.toFixed(6),
        });
      }
      const [ret] = await tx
        .insert(purchaseReturn)
        .values({
          tenantId,
          legalEntityId: order.legalEntityId,
          documentNo,
          purchaseOrderId: orderId,
          supplierId: order.supplierId,
          warehouseId: input.warehouseId,
          returnDate: input.returnDate,
          reason: input.reason || null,
          totalAmount: amountTotal.plus(taxTotal).toFixed(6),
          taxAmount: taxTotal.toFixed(6),
          remark: input.remark || null,
          createdBy: actorId,
        })
        .returning();
      const insertedLines = await tx
        .insert(purchaseReturnLine)
        .values(lineValues.map((v) => ({ tenantId, returnId: ret.id, ...v })))
        .returning();

      for (const line of insertedLines) {
        await this.inventory.postMovementInTx(
          tx,
          tenantId,
          actorId,
          {
            warehouseId: input.warehouseId,
            materialId: line.materialId,
            direction: 'OUT',
            quantity: line.quantity,
            unitCost: line.unitPrice,
            businessType: 'PURCHASE_RETURN',
            businessDate: input.returnDate,
            batchNo: inputByLine.get(line.purchaseOrderLineId)?.batchNo || undefined,
            sourceType: 'PURCHASE_RETURN',
            sourceId: ret.id,
            remark: `采购退货 ${documentNo}`,
          },
          meta,
        );
      }

      if (amountTotal.gt(0) || taxTotal.gt(0)) {
        await postAutoJournal(tx, tenantId, order.legalEntityId, {
          voucherDate: input.returnDate,
          description: `采购退货 ${documentNo}（${order.documentNo}）`,
          sourceType: 'PURCHASE_RETURN',
          sourceId: ret.id,
          sourceNo: documentNo,
          createdBy: actorId,
          lines: [
            { accountCode: '2202', summary: '冲减应付账款', debit: amountTotal.plus(taxTotal).toFixed(6) },
            ...(amountTotal.gt(0) ? [{ accountCode: '1405', summary: '冲减库存商品', credit: amountTotal.toFixed(6) }] : []),
            ...(taxTotal.gt(0) ? [{ accountCode: '2221', summary: '冲减进项税额', credit: taxTotal.toFixed(6) }] : []),
          ],
        });
      }

      await this.audit.record(tx, {
        tenantId,
        userId: actorId,
        action: 'purchase.return.create',
        resourceType: 'purchase_return',
        resourceId: ret.id,
        payload: {
          documentNo,
          purchaseOrderId: orderId,
          warehouseId: input.warehouseId,
          lineCount: insertedLines.length,
          totalAmount: amountTotal.plus(taxTotal).toFixed(6),
        },
        ...meta,
      });

      return { ...ret, lines: insertedLines };
    });
  }

  async listSalesReturns(tenantId: string, legalEntityId: string | null, orderId: string) {
    return withTenant(this.database, tenantId, async (tx) => {
      const headers = await tx
        .select()
        .from(salesReturn)
        .where(
          and(
            eq(salesReturn.tenantId, tenantId),
            eq(salesReturn.salesOrderId, orderId),
            this.legalCond(salesReturn, tenantId, legalEntityId),
          ),
        )
        .orderBy(desc(salesReturn.createdAt));
      if (!headers.length) return [];
      const lines = await tx
        .select({
          id: salesReturnLine.id,
          returnId: salesReturnLine.returnId,
          lineNo: salesReturnLine.lineNo,
          quantity: salesReturnLine.quantity,
          unitPrice: salesReturnLine.unitPrice,
          amount: salesReturnLine.amount,
          taxAmount: salesReturnLine.taxAmount,
          materialId: salesReturnLine.materialId,
          materialCode: material.materialCode,
          materialName: material.materialName,
        })
        .from(salesReturnLine)
        .leftJoin(material, and(eq(material.id, salesReturnLine.materialId), eq(material.tenantId, tenantId)))
        .where(inArray(salesReturnLine.returnId, headers.map((h) => h.id)))
        .orderBy(salesReturnLine.lineNo);
      return headers.map((h) => ({ ...h, lines: lines.filter((l) => l.returnId === h.id) }));
    });
  }

  async listPurchaseReturns(tenantId: string, legalEntityId: string | null, orderId: string) {
    return withTenant(this.database, tenantId, async (tx) => {
      const headers = await tx
        .select()
        .from(purchaseReturn)
        .where(
          and(
            eq(purchaseReturn.tenantId, tenantId),
            eq(purchaseReturn.purchaseOrderId, orderId),
            this.legalCond(purchaseReturn, tenantId, legalEntityId),
          ),
        )
        .orderBy(desc(purchaseReturn.createdAt));
      if (!headers.length) return [];
      const lines = await tx
        .select({
          id: purchaseReturnLine.id,
          returnId: purchaseReturnLine.returnId,
          lineNo: purchaseReturnLine.lineNo,
          quantity: purchaseReturnLine.quantity,
          unitPrice: purchaseReturnLine.unitPrice,
          amount: purchaseReturnLine.amount,
          taxAmount: purchaseReturnLine.taxAmount,
          materialId: purchaseReturnLine.materialId,
          materialCode: material.materialCode,
          materialName: material.materialName,
        })
        .from(purchaseReturnLine)
        .leftJoin(material, and(eq(material.id, purchaseReturnLine.materialId), eq(material.tenantId, tenantId)))
        .where(inArray(purchaseReturnLine.returnId, headers.map((h) => h.id)))
        .orderBy(purchaseReturnLine.lineNo);
      return headers.map((h) => ({ ...h, lines: lines.filter((l) => l.returnId === h.id) }));
    });
  }
}

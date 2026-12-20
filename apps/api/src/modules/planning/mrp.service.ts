import { Inject, Injectable } from '@nestjs/common';
import { and, eq, inArray, sql } from 'drizzle-orm';
import { Decimal } from 'decimal.js';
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
import { DATABASE } from '../platform/database.token';

const ZERO = new Decimal(0);

@Injectable()
export class MrpService {
  constructor(@Inject(DATABASE) private readonly database: Database) {}

  /**
   * MRP 供需平衡测算：
   * 需求 = 已批准/已完成销售订单未发数量；
   * 供给 = 可用库存（结存 - 预留）+ 采购在途（已批准采购订单未收数量）。
   */
  async getMaterialRequirements(tenantId: string) {
    return withTenant(this.database, tenantId, async (tx) => {
      const demand = new Map<string, Decimal>();
      const salesLines = await tx
        .select({ lineId: salesOrderLine.id, materialId: salesOrderLine.materialId, quantity: salesOrderLine.quantity })
        .from(salesOrderLine)
        .innerJoin(salesOrder, and(eq(salesOrder.id, salesOrderLine.orderId), eq(salesOrder.tenantId, tenantId)))
        .where(and(eq(salesOrder.tenantId, tenantId), inArray(salesOrder.status, ['APPROVED', 'COMPLETED'])));
      const deliveredRows = await tx
        .select({ lineId: deliveryOrderLine.salesOrderLineId, qty: sql<string>`sum(${deliveryOrderLine.quantity})::text` })
        .from(deliveryOrderLine)
        .innerJoin(deliveryOrder, and(eq(deliveryOrder.id, deliveryOrderLine.deliveryOrderId), eq(deliveryOrder.tenantId, tenantId)))
        .where(eq(deliveryOrder.tenantId, tenantId))
        .groupBy(deliveryOrderLine.salesOrderLineId);
      const delivered = new Map(deliveredRows.map((r) => [r.lineId, new Decimal(r.qty ?? '0')]));
      for (const line of salesLines) {
        const outstanding = new Decimal(line.quantity).minus(delivered.get(line.lineId) ?? ZERO);
        if (outstanding.gt(0)) demand.set(line.materialId, (demand.get(line.materialId) ?? ZERO).plus(outstanding));
      }

      const inTransit = new Map<string, Decimal>();
      const purchaseLines = await tx
        .select({ lineId: purchaseOrderLine.id, materialId: purchaseOrderLine.materialId, quantity: purchaseOrderLine.quantity })
        .from(purchaseOrderLine)
        .innerJoin(purchaseOrder, and(eq(purchaseOrder.id, purchaseOrderLine.orderId), eq(purchaseOrder.tenantId, tenantId)))
        .where(and(eq(purchaseOrder.tenantId, tenantId), eq(purchaseOrder.status, 'APPROVED')));
      const receivedRows = await tx
        .select({ lineId: goodsReceiptLine.purchaseOrderLineId, qty: sql<string>`sum(${goodsReceiptLine.quantity})::text` })
        .from(goodsReceiptLine)
        .innerJoin(goodsReceipt, and(eq(goodsReceipt.id, goodsReceiptLine.receiptId), eq(goodsReceipt.tenantId, tenantId)))
        .where(eq(goodsReceipt.tenantId, tenantId))
        .groupBy(goodsReceiptLine.purchaseOrderLineId);
      const received = new Map(receivedRows.map((r) => [r.lineId, new Decimal(r.qty ?? '0')]));
      for (const line of purchaseLines) {
        const outstanding = new Decimal(line.quantity).minus(received.get(line.lineId) ?? ZERO);
        if (outstanding.gt(0)) inTransit.set(line.materialId, (inTransit.get(line.materialId) ?? ZERO).plus(outstanding));
      }

      const available = new Map<string, Decimal>();
      const balances = await tx
        .select({ materialId: inventoryBalance.materialId, qty: inventoryBalance.qty, reservedQty: inventoryBalance.reservedQty })
        .from(inventoryBalance)
        .where(eq(inventoryBalance.tenantId, tenantId));
      for (const b of balances) {
        const free = new Decimal(b.qty).minus(b.reservedQty);
        if (free.gt(0)) available.set(b.materialId, (available.get(b.materialId) ?? ZERO).plus(free));
      }

      const ids = [...new Set([...demand.keys(), ...inTransit.keys(), ...available.keys()])];
      if (!ids.length) return { items: [], shortageItems: 0 };
      const materials = await tx
        .select({ id: material.id, materialCode: material.materialCode, materialName: material.materialName, uomCode: material.uomCode, standardPrice: material.standardPrice })
        .from(material)
        .where(and(eq(material.tenantId, tenantId), inArray(material.id, ids)));
      const materialMap = new Map(materials.map((m) => [m.id, m]));

      const items = ids.map((id) => {
        const d = demand.get(id) ?? ZERO;
        const a = available.get(id) ?? ZERO;
        const t = inTransit.get(id) ?? ZERO;
        const shortage = d.minus(a.plus(t));
        const mat = materialMap.get(id);
        return {
          materialId: id,
          materialCode: mat?.materialCode ?? null,
          materialName: mat?.materialName ?? null,
          uomCode: mat?.uomCode ?? null,
          standardPrice: mat?.standardPrice ?? '0',
          demand: d.toFixed(6),
          available: a.toFixed(6),
          inTransit: t.toFixed(6),
          shortage: (shortage.gt(0) ? shortage : ZERO).toFixed(6),
          suggestedPurchase: (shortage.gt(0) ? shortage : ZERO).toFixed(6),
        };
      });
      items.sort((x, y) => {
        const diff = new Decimal(y.shortage).comparedTo(new Decimal(x.shortage));
        if (diff !== 0) return diff;
        return (x.materialCode ?? '').localeCompare(y.materialCode ?? '');
      });
      return { items, shortageItems: items.filter((i) => new Decimal(i.shortage).gt(0)).length };
    });
  }
}

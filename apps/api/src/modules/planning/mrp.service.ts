import { Inject, Injectable } from '@nestjs/common';
import { and, eq, inArray, sql } from 'drizzle-orm';
import { Decimal } from 'decimal.js';
import type { Database } from '../../db/client';
import {
  bom,
  bomLine,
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

const Dec = Decimal.clone({ precision: 40, rounding: Decimal.ROUND_HALF_UP });
const ZERO = new Decimal(0);
const MAX_BOM_DEPTH = 5;

@Injectable()
export class MrpService {
  constructor(@Inject(DATABASE) private readonly database: Database) {}

  /**
   * MRP 供需平衡测算：
   * 需求 = 已批准/已完成销售订单未发数量，并按 BOM 递归展开下级物料；
   * 供给 = 可用库存（结存 - 预留 - 安全库存）+ 采购在途（已批准采购订单未收数量）；
   * 结果包含提前期与最小起订量建议。
   */
  async getMaterialRequirements(tenantId: string) {
    return withTenant(this.database, tenantId, async (tx) => {
      const materials = await tx.select({
        id: material.id, materialCode: material.materialCode, materialName: material.materialName,
        uomCode: material.uomCode, standardPrice: material.standardPrice,
        leadTimeDays: material.leadTimeDays, safetyStock: material.safetyStock, minOrderQty: material.minOrderQty,
      }).from(material).where(eq(material.tenantId, tenantId));
      const materialMap = new Map(materials.map((m) => [m.id, m]));
      const byName = new Map(materials.map((m) => [m.materialName, m.id]));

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

      // BOM 递归展开：按产品名匹配物料（BOM 表无 materialId 字段），深度上限防止环。
      const boms = await tx.select({ id: bom.id, productName: bom.productName, bomCode: bom.bomCode })
        .from(bom).where(and(eq(bom.tenantId, tenantId), eq(bom.status, 'ACTIVE')));
      const bomLines = boms.length
        ? await tx.select({ bomId: bomLine.bomId, materialId: bomLine.materialId, quantity: bomLine.quantity }).from(bomLine).where(eq(bomLine.tenantId, tenantId))
        : [];
      const bomByProduct = new Map<string, { bomCode: string; lines: { materialId: string; quantity: string }[] }>();
      for (const b of boms) {
        bomByProduct.set(b.productName, { bomCode: b.bomCode, lines: bomLines.filter((l) => l.bomId === b.id) });
      }
      let frontier = [...demand.entries()].map(([id, qty]) => ({ id, qty }));
      const seenDepth = new Map<string, number>();
      for (let depth = 0; depth < MAX_BOM_DEPTH && frontier.length; depth++) {
        const next: { id: string; qty: Decimal }[] = [];
        for (const item of frontier) {
          const mat = materialMap.get(item.id);
          if (!mat) continue;
          const structure = bomByProduct.get(mat.materialName);
          if (!structure) continue;
          for (const bl of structure.lines) {
            const need = item.qty.mul(bl.quantity);
            demand.set(bl.materialId, (demand.get(bl.materialId) ?? ZERO).plus(need));
            if ((seenDepth.get(bl.materialId) ?? 0) < depth + 1) {
              seenDepth.set(bl.materialId, depth + 1);
              next.push({ id: bl.materialId, qty: need });
            }
          }
        }
        frontier = next;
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

      const today = new Date();
      const items = ids.map((id) => {
        const d = demand.get(id) ?? ZERO;
        const a = available.get(id) ?? ZERO;
        const t = inTransit.get(id) ?? ZERO;
        const mat = materialMap.get(id);
        const safety = new Dec(mat?.safetyStock ?? '0');
        const effectiveAvailable = a.minus(safety);
        const shortage = d.minus(effectiveAvailable.plus(t));
        const rawSuggested = shortage.gt(0) ? shortage : ZERO;
        const minOrder = new Dec(mat?.minOrderQty ?? '0');
        let suggested = rawSuggested;
        if (minOrder.gt(0) && rawSuggested.gt(0)) {
          suggested = rawSuggested.div(minOrder).ceil().mul(minOrder);
        }
        const leadTimeDays = mat?.leadTimeDays ?? 0;
        const suggestedOrderDate = new Date(today.getTime() - leadTimeDays * 86400000).toISOString().slice(0, 10);
        return {
          materialId: id,
          materialCode: mat?.materialCode ?? null,
          materialName: mat?.materialName ?? null,
          uomCode: mat?.uomCode ?? null,
          standardPrice: mat?.standardPrice ?? '0',
          demand: d.toFixed(6),
          available: a.toFixed(6),
          safetyStock: safety.toFixed(6),
          inTransit: t.toFixed(6),
          shortage: (shortage.gt(0) ? shortage : ZERO).toFixed(6),
          suggestedPurchase: suggested.toFixed(6),
          leadTimeDays,
          minOrderQty: minOrder.toFixed(6),
          suggestedOrderDate,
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

import { BadRequestException, ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { idempotent } from '../../common/idempotency';
import { and, asc, desc, eq, ilike, inArray, or, sql } from 'drizzle-orm';
import { Decimal } from 'decimal.js';
import type { InventoryMovementInput, OpeningStockCreateInput, StockCountCreateInput, StockCountReviewInput, StockTransferCreateInput, WarehouseCreateInput } from '@nexus/shared';
import { ERROR_CODES } from '@nexus/shared';
import { nextDocumentNo } from '../../common/document-number';
import type { PageQuery } from '../../common/pagination';
import { isUniqueViolation } from '../../common/zod';
import type { Database } from '../../db/client';
import { inventoryBalance, inventoryBatch, inventorySerial, inventoryTransaction, material, qualityInspection, stockCount, stockCountLine, stockTransfer, stockTransferLine, warehouse, customer, deliveryOrder, goodsReceipt, purchaseOrder, purchaseReturn, salesOrder, salesReturn, supplier } from '../../db/schema';
import { withTenant } from '../../db/tenant-tx';
import { AuditService } from '../platform/audit.service';
import { DATABASE } from '../platform/database.token';
import { t } from '../../common/i18n';

export interface InventoryRequestMeta {
  requestId?: string | null;
  clientIp?: string | null;
}

export type InventoryQuery = PageQuery & { warehouseId?: string; materialId?: string };
export type StockCountQuery = PageQuery & { status?: string; warehouseId?: string };

/** 过账入参：在外部表单字段之上允许携带来源单据（用于批次追溯链路）。 */
export type MovementInput = InventoryMovementInput & { sourceType?: string | null; sourceId?: string | null };

const stockCountHeaderFields = {
  id: stockCount.id,
  documentNo: stockCount.documentNo,
  warehouseId: stockCount.warehouseId,
  warehouseName: warehouse.warehouseName,
  countDate: stockCount.countDate,
  remark: stockCount.remark,
  status: stockCount.status,
  createdBy: stockCount.createdBy,
  reviewedBy: stockCount.reviewedBy,
  reviewedAt: stockCount.reviewedAt,
  reviewNote: stockCount.reviewNote,
  version: stockCount.version,
  createdAt: stockCount.createdAt,
  lineCount: sql<number>`(select count(*)::int from stock_count_line l where l.tenant_id = ${stockCount.tenantId} and l.count_id = ${stockCount.id})`,
};

@Injectable()
export class InventoryService {
  constructor(
    @Inject(DATABASE) private readonly database: Database,
    private readonly audit: AuditService,
  ) {}

  async listWarehouses(tenantId: string, query: PageQuery) {
    return withTenant(this.database, tenantId, async (tx) => {
      const where = query.keyword
        ? and(
            eq(warehouse.tenantId, tenantId),
            or(ilike(warehouse.warehouseCode, `%${query.keyword}%`), ilike(warehouse.warehouseName, `%${query.keyword}%`)),
          )
        : eq(warehouse.tenantId, tenantId);
      const [countRow] = await tx.select({ count: sql<number>`count(*)::int` }).from(warehouse).where(where);
      const items = await tx
        .select()
        .from(warehouse)
        .where(where)
        .orderBy(warehouse.warehouseCode)
        .limit(query.size)
        .offset((query.page - 1) * query.size);
      return { items, total: countRow?.count ?? 0, page: query.page, size: query.size };
    });
  }

  async createWarehouse(tenantId: string, actorId: string, input: WarehouseCreateInput, meta: InventoryRequestMeta) {
    try {
      return await withTenant(this.database, tenantId, async (tx) => {
        const [row] = await tx
          .insert(warehouse)
          .values({
            tenantId,
            warehouseCode: input.warehouseCode,
            warehouseName: input.warehouseName,
            address: input.address || null,
            managerName: input.managerName || null,
          })
          .returning();
        await this.audit.record(tx, {
          tenantId,
          userId: actorId,
          action: 'inventory.warehouse.create',
          resourceType: 'warehouse',
          resourceId: row.id,
          payload: { warehouseCode: row.warehouseCode, warehouseName: row.warehouseName },
          ...meta,
        });
        return row;
      });
    } catch (err) {
      if (isUniqueViolation(err)) {
        throw new ConflictException({ code: ERROR_CODES.CONFLICT_DUPLICATE, message: t('err.the-warehouse-code-already-exists') });
      }
      throw err;
    }
  }

  async listBalances(tenantId: string, query: InventoryQuery) {
    return withTenant(this.database, tenantId, async (tx) => {
      const conditions = [eq(inventoryBalance.tenantId, tenantId)];
      if (query.warehouseId) conditions.push(eq(inventoryBalance.warehouseId, query.warehouseId));
      if (query.materialId) conditions.push(eq(inventoryBalance.materialId, query.materialId));
      if (query.keyword) {
        conditions.push(
          or(ilike(material.materialCode, `%${query.keyword}%`), ilike(material.materialName, `%${query.keyword}%`))!,
        );
      }
      const where = and(...conditions);
      const [countRow] = await tx
        .select({ count: sql<number>`count(*)::int` })
        .from(inventoryBalance)
        .leftJoin(material, eq(inventoryBalance.materialId, material.id))
        .where(where);
      const items = await tx
        .select({
          id: inventoryBalance.id,
          warehouseId: inventoryBalance.warehouseId,
          warehouseCode: warehouse.warehouseCode,
          warehouseName: warehouse.warehouseName,
          materialId: inventoryBalance.materialId,
          materialCode: material.materialCode,
          materialName: material.materialName,
          uomCode: material.uomCode,
          qty: inventoryBalance.qty,
          reservedQty: inventoryBalance.reservedQty,
          updatedAt: inventoryBalance.updatedAt,
        })
        .from(inventoryBalance)
        .leftJoin(warehouse, eq(inventoryBalance.warehouseId, warehouse.id))
        .leftJoin(material, eq(inventoryBalance.materialId, material.id))
        .where(where)
        .orderBy(warehouse.warehouseCode, material.materialCode)
        .limit(query.size)
        .offset((query.page - 1) * query.size);
      return { items, total: countRow?.count ?? 0, page: query.page, size: query.size };
    });
  }

  async listTransactions(tenantId: string, query: InventoryQuery) {
    return withTenant(this.database, tenantId, async (tx) => {
      const conditions = [eq(inventoryTransaction.tenantId, tenantId)];
      if (query.warehouseId) conditions.push(eq(inventoryTransaction.warehouseId, query.warehouseId));
      if (query.materialId) conditions.push(eq(inventoryTransaction.materialId, query.materialId));
      const where = and(...conditions);
      const [countRow] = await tx.select({ count: sql<number>`count(*)::int` }).from(inventoryTransaction).where(where);
      const items = await tx
        .select({
          id: inventoryTransaction.id,
          warehouseId: inventoryTransaction.warehouseId,
          warehouseName: warehouse.warehouseName,
          materialId: inventoryTransaction.materialId,
          materialCode: material.materialCode,
          materialName: material.materialName,
          businessType: inventoryTransaction.businessType,
          direction: inventoryTransaction.direction,
          quantity: inventoryTransaction.quantity,
          unitCost: inventoryTransaction.unitCost,
          batchNo: inventoryTransaction.batchNo,
          businessDate: inventoryTransaction.businessDate,
          remark: inventoryTransaction.remark,
          createdAt: inventoryTransaction.createdAt,
        })
        .from(inventoryTransaction)
        .leftJoin(warehouse, eq(inventoryTransaction.warehouseId, warehouse.id))
        .leftJoin(material, eq(inventoryTransaction.materialId, material.id))
        .where(where)
        .orderBy(desc(inventoryTransaction.createdAt))
        .limit(query.size)
        .offset((query.page - 1) * query.size);
      return { items, total: countRow?.count ?? 0, page: query.page, size: query.size };
    });
  }

  async listBatches(tenantId: string, query: InventoryQuery) {
    return withTenant(this.database, tenantId, async (tx) => {
      const conditions = [eq(inventoryBatch.tenantId, tenantId)];
      if (query.warehouseId) conditions.push(eq(inventoryBatch.warehouseId, query.warehouseId));
      if (query.materialId) conditions.push(eq(inventoryBatch.materialId, query.materialId));
      if (query.keyword) {
        conditions.push(
          or(
            ilike(inventoryBatch.batchNo, `%${query.keyword}%`),
            ilike(material.materialCode, `%${query.keyword}%`),
            ilike(material.materialName, `%${query.keyword}%`),
          )!,
        );
      }
      const where = and(...conditions);
      const [countRow] = await tx
        .select({ count: sql<number>`count(*)::int` })
        .from(inventoryBatch)
        .leftJoin(material, eq(inventoryBatch.materialId, material.id))
        .where(where);
      const items = await tx
        .select({
          id: inventoryBatch.id,
          warehouseId: inventoryBatch.warehouseId,
          warehouseName: warehouse.warehouseName,
          materialId: inventoryBatch.materialId,
          materialCode: material.materialCode,
          materialName: material.materialName,
          uomCode: material.uomCode,
          batchNo: inventoryBatch.batchNo,
          expiryDate: inventoryBatch.expiryDate,
          quantity: inventoryBatch.quantity,
          updatedAt: inventoryBatch.updatedAt,
        })
        .from(inventoryBatch)
        .leftJoin(warehouse, eq(inventoryBatch.warehouseId, warehouse.id))
        .leftJoin(material, eq(inventoryBatch.materialId, material.id))
        .where(where)
        .orderBy(sql`${inventoryBatch.expiryDate} asc nulls last`, inventoryBatch.batchNo)
        .limit(query.size)
        .offset((query.page - 1) * query.size);
      return { items, total: countRow?.count ?? 0, page: query.page, size: query.size };
    });
  }

  /** 批次追溯：按批次号列出全部出入库流水并关联来源单据与往来单位（正向 / 反向一屏出链）。 */
  async traceBatch(tenantId: string, batchNo: string) {
    const code = batchNo.trim();
    if (!code) throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message: t('err.enter-the-batch-number') });
    return withTenant(this.database, tenantId, async (tx) => {
      const events = await tx
        .select({
          id: inventoryTransaction.id,
          createdAt: inventoryTransaction.createdAt,
          businessDate: inventoryTransaction.businessDate,
          businessType: inventoryTransaction.businessType,
          direction: inventoryTransaction.direction,
          quantity: inventoryTransaction.quantity,
          warehouseId: inventoryTransaction.warehouseId,
          warehouseName: warehouse.warehouseName,
          materialId: inventoryTransaction.materialId,
          materialCode: material.materialCode,
          materialName: material.materialName,
          sourceType: inventoryTransaction.sourceType,
          sourceId: inventoryTransaction.sourceId,
          remark: inventoryTransaction.remark,
        })
        .from(inventoryTransaction)
        .leftJoin(warehouse, and(eq(warehouse.id, inventoryTransaction.warehouseId), eq(warehouse.tenantId, tenantId)))
        .leftJoin(material, and(eq(material.id, inventoryTransaction.materialId), eq(material.tenantId, tenantId)))
        .where(and(eq(inventoryTransaction.tenantId, tenantId), eq(inventoryTransaction.batchNo, code)))
        .orderBy(asc(inventoryTransaction.createdAt), asc(inventoryTransaction.id));

      const idsByType = new Map<string, Set<string>>();
      for (const e of events) {
        if (!e.sourceId || !e.sourceType) continue;
        const set = idsByType.get(e.sourceType) ?? new Set<string>();
        set.add(e.sourceId);
        idsByType.set(e.sourceType, set);
      }
      const sourceIds = (type: string) => [...(idsByType.get(type) ?? [])];
      interface SourceRef {
        sourceNo: string;
        orderId: string | null;
        orderNo: string | null;
        partyName: string | null;
      }
      const refs = new Map<string, SourceRef>();

      const receiptIds = sourceIds('PURCHASE_RECEIPT');
      if (receiptIds.length) {
        const rows = await tx
          .select({ id: goodsReceipt.id, sourceNo: goodsReceipt.documentNo, orderId: purchaseOrder.id, orderNo: purchaseOrder.documentNo, partyName: supplier.supplierName })
          .from(goodsReceipt)
          .leftJoin(purchaseOrder, and(eq(purchaseOrder.id, goodsReceipt.purchaseOrderId), eq(purchaseOrder.tenantId, tenantId)))
          .leftJoin(supplier, and(eq(supplier.id, purchaseOrder.supplierId), eq(supplier.tenantId, tenantId)))
          .where(and(eq(goodsReceipt.tenantId, tenantId), inArray(goodsReceipt.id, receiptIds)));
        for (const r of rows) refs.set(`PURCHASE_RECEIPT:${r.id}`, r);
      }
      const deliveryIds = sourceIds('DELIVERY');
      if (deliveryIds.length) {
        const rows = await tx
          .select({ id: deliveryOrder.id, sourceNo: deliveryOrder.documentNo, orderId: salesOrder.id, orderNo: salesOrder.documentNo, partyName: customer.customerName })
          .from(deliveryOrder)
          .leftJoin(salesOrder, and(eq(salesOrder.id, deliveryOrder.salesOrderId), eq(salesOrder.tenantId, tenantId)))
          .leftJoin(customer, and(eq(customer.id, salesOrder.customerId), eq(customer.tenantId, tenantId)))
          .where(and(eq(deliveryOrder.tenantId, tenantId), inArray(deliveryOrder.id, deliveryIds)));
        for (const r of rows) refs.set(`DELIVERY:${r.id}`, r);
      }
      const salesReturnIds = sourceIds('SALES_RETURN');
      if (salesReturnIds.length) {
        const rows = await tx
          .select({ id: salesReturn.id, sourceNo: salesReturn.documentNo, orderId: salesOrder.id, orderNo: salesOrder.documentNo, partyName: customer.customerName })
          .from(salesReturn)
          .leftJoin(salesOrder, and(eq(salesOrder.id, salesReturn.salesOrderId), eq(salesOrder.tenantId, tenantId)))
          .leftJoin(customer, and(eq(customer.id, salesReturn.customerId), eq(customer.tenantId, tenantId)))
          .where(and(eq(salesReturn.tenantId, tenantId), inArray(salesReturn.id, salesReturnIds)));
        for (const r of rows) refs.set(`SALES_RETURN:${r.id}`, r);
      }
      const purchaseReturnIds = sourceIds('PURCHASE_RETURN');
      if (purchaseReturnIds.length) {
        const rows = await tx
          .select({ id: purchaseReturn.id, sourceNo: purchaseReturn.documentNo, orderId: purchaseOrder.id, orderNo: purchaseOrder.documentNo, partyName: supplier.supplierName })
          .from(purchaseReturn)
          .leftJoin(purchaseOrder, and(eq(purchaseOrder.id, purchaseReturn.purchaseOrderId), eq(purchaseOrder.tenantId, tenantId)))
          .leftJoin(supplier, and(eq(supplier.id, purchaseReturn.supplierId), eq(supplier.tenantId, tenantId)))
          .where(and(eq(purchaseReturn.tenantId, tenantId), inArray(purchaseReturn.id, purchaseReturnIds)));
        for (const r of rows) refs.set(`PURCHASE_RETURN:${r.id}`, r);
      }
      const transferIds = sourceIds('STOCK_TRANSFER');
      if (transferIds.length) {
        const rows = await tx
          .select({ id: stockTransfer.id, sourceNo: stockTransfer.documentNo })
          .from(stockTransfer)
          .where(and(eq(stockTransfer.tenantId, tenantId), inArray(stockTransfer.id, transferIds)));
        for (const r of rows) refs.set(`STOCK_TRANSFER:${r.id}`, { sourceNo: r.sourceNo, orderId: null, orderNo: null, partyName: null });
      }
      const countIds = sourceIds('STOCK_COUNT');
      if (countIds.length) {
        const rows = await tx
          .select({ id: stockCount.id, sourceNo: stockCount.documentNo })
          .from(stockCount)
          .where(and(eq(stockCount.tenantId, tenantId), inArray(stockCount.id, countIds)));
        for (const r of rows) refs.set(`STOCK_COUNT:${r.id}`, { sourceNo: r.sourceNo, orderId: null, orderNo: null, partyName: null });
      }
      const inspectionIds = sourceIds('QUALITY_INSPECTION');
      if (inspectionIds.length) {
        const rows = await tx
          .select({ id: qualityInspection.id, sourceNo: qualityInspection.inspectionNo })
          .from(qualityInspection)
          .where(and(eq(qualityInspection.tenantId, tenantId), inArray(qualityInspection.id, inspectionIds)));
        for (const r of rows) refs.set(`QUALITY_INSPECTION:${r.id}`, { sourceNo: r.sourceNo, orderId: null, orderNo: null, partyName: null });
      }

      const stock = await tx
        .select({
          warehouseId: inventoryBatch.warehouseId,
          warehouseName: warehouse.warehouseName,
          materialId: inventoryBatch.materialId,
          materialCode: material.materialCode,
          materialName: material.materialName,
          quantity: inventoryBatch.quantity,
          expiryDate: inventoryBatch.expiryDate,
        })
        .from(inventoryBatch)
        .leftJoin(warehouse, and(eq(warehouse.id, inventoryBatch.warehouseId), eq(warehouse.tenantId, tenantId)))
        .leftJoin(material, and(eq(material.id, inventoryBatch.materialId), eq(material.tenantId, tenantId)))
        .where(and(eq(inventoryBatch.tenantId, tenantId), eq(inventoryBatch.batchNo, code)));

      let inbound = new Decimal(0);
      let outbound = new Decimal(0);
      for (const e of events) {
        if (e.direction === 'IN') inbound = inbound.plus(e.quantity);
        else outbound = outbound.plus(e.quantity);
      }
      return {
        batchNo: code,
        inbound: inbound.toFixed(6),
        outbound: outbound.toFixed(6),
        stock,
        events: events.map((e) => {
          const ref = e.sourceType && e.sourceId ? refs.get(`${e.sourceType}:${e.sourceId}`) : undefined;
          return {
            ...e,
            sourceNo: ref?.sourceNo ?? null,
            orderId: ref?.orderId ?? null,
            orderNo: ref?.orderNo ?? null,
            partyName: ref?.partyName ?? null,
          };
        }),
      };
    });
  }

  /** 移动加权平均存货估值：按流水顺序滚动计算每个仓库+物料的平均成本与结存价值。 */
  async getValuation(tenantId: string) {
    return withTenant(this.database, tenantId, async (tx) => {
      const txs = await tx
        .select({
          warehouseId: inventoryTransaction.warehouseId,
          materialId: inventoryTransaction.materialId,
          direction: inventoryTransaction.direction,
          quantity: inventoryTransaction.quantity,
          unitCost: inventoryTransaction.unitCost,
        })
        .from(inventoryTransaction)
        .where(eq(inventoryTransaction.tenantId, tenantId))
        .orderBy(asc(inventoryTransaction.createdAt), asc(inventoryTransaction.id));
      const state = new Map<string, { qty: Decimal; value: Decimal }>();
      for (const t of txs) {
        const key = `${t.warehouseId}:${t.materialId}`;
        const s = state.get(key) ?? { qty: new Decimal(0), value: new Decimal(0) };
        const q = new Decimal(t.quantity);
        if (t.direction === 'IN') {
          const cost = t.unitCost ? new Decimal(t.unitCost) : new Decimal(0);
          s.qty = s.qty.plus(q);
          s.value = s.value.plus(q.mul(cost));
        } else if (s.qty.gt(0)) {
          const avg = s.value.div(s.qty);
          s.value = s.value.minus(q.mul(avg));
          s.qty = s.qty.minus(q);
          if (s.qty.lte(0)) {
            s.qty = new Decimal(0);
            s.value = new Decimal(0);
          }
        }
        state.set(key, s);
      }
      const balances = await tx
        .select({
          id: inventoryBalance.id,
          warehouseId: inventoryBalance.warehouseId,
          warehouseName: warehouse.warehouseName,
          materialId: inventoryBalance.materialId,
          materialCode: material.materialCode,
          materialName: material.materialName,
          uomCode: material.uomCode,
          qty: inventoryBalance.qty,
        })
        .from(inventoryBalance)
        .leftJoin(warehouse, eq(inventoryBalance.warehouseId, warehouse.id))
        .leftJoin(material, eq(inventoryBalance.materialId, material.id))
        .where(eq(inventoryBalance.tenantId, tenantId))
        .orderBy(warehouse.warehouseCode, material.materialCode);
      let totalValue = new Decimal(0);
      const items = balances.map((b) => {
        const s = state.get(`${b.warehouseId}:${b.materialId}`);
        const qty = new Decimal(b.qty);
        const avgCost = s && s.qty.gt(0) ? s.value.div(s.qty) : new Decimal(0);
        const value = avgCost.mul(qty);
        totalValue = totalValue.plus(value);
        return { ...b, avgCost: avgCost.toFixed(6), value: value.toFixed(6) };
      });
      return { items, totalValue: totalValue.toFixed(6) };
    });
  }

  async createMovement(tenantId: string, actorId: string, input: InventoryMovementInput, meta: InventoryRequestMeta, key?: string) {
    return withTenant(this.database, tenantId, (tx) =>
      idempotent(tx, tenantId, key, ['inventory.movement', actorId, input], () => this.postMovementInTx(tx, tenantId, actorId, input, meta)),
    );
  }

  /**
   * 事务内计算指定仓库与物料当前的移动加权平均成本。
   * 只统计已存在的库存流水，不含本事务后续写入，用于出库成本核算。
   */
  async averageCostsInTx(
    tx: Database,
    tenantId: string,
    warehouseId: string,
    materialIds: string[],
  ): Promise<Map<string, Decimal>> {
    const result = new Map<string, Decimal>();
    if (!materialIds.length) return result;
    const txs = await tx
      .select({
        materialId: inventoryTransaction.materialId,
        direction: inventoryTransaction.direction,
        quantity: inventoryTransaction.quantity,
        unitCost: inventoryTransaction.unitCost,
      })
      .from(inventoryTransaction)
      .where(and(
        eq(inventoryTransaction.tenantId, tenantId),
        eq(inventoryTransaction.warehouseId, warehouseId),
        inArray(inventoryTransaction.materialId, materialIds),
      ))
      .orderBy(asc(inventoryTransaction.createdAt), asc(inventoryTransaction.id));
    const state = new Map<string, { qty: Decimal; value: Decimal }>();
    for (const t of txs) {
      const current = state.get(t.materialId) ?? { qty: new Decimal(0), value: new Decimal(0) };
      const q = new Decimal(t.quantity);
      if (t.direction === 'IN') {
        const cost = t.unitCost ? new Decimal(t.unitCost) : new Decimal(0);
        current.qty = current.qty.plus(q);
        current.value = current.value.plus(q.mul(cost));
      } else if (current.qty.gt(0)) {
        const avg = current.value.div(current.qty);
        current.value = current.value.minus(q.mul(avg));
        current.qty = current.qty.minus(q);
        if (current.qty.lte(0)) {
          current.qty = new Decimal(0);
          current.value = new Decimal(0);
        }
      }
      state.set(t.materialId, current);
    }
    for (const id of materialIds) {
      const s = state.get(id);
      result.set(id, s && s.qty.gt(0) ? s.value.div(s.qty) : new Decimal(0));
    }
    return result;
  }

  async postMovementInTx(tx: Database, tenantId: string, actorId: string, input: MovementInput, meta: InventoryRequestMeta) {
    const qty = new Decimal(input.quantity);
    if (qty.lte(0) || qty.decimalPlaces() > 6 || qty.gte('100000000000000')) {
      throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message: t('err.the-quantity-must-be-greater-than-0-with-up-to') });
    }
    if ((input.businessType === 'SALES_OUT' && input.direction !== 'OUT') ||
        (input.businessType === 'PURCHASE_IN' && input.direction !== 'IN') ||
        (input.businessType === 'SALES_RETURN' && input.direction !== 'IN') ||
        (input.businessType === 'PURCHASE_RETURN' && input.direction !== 'OUT') ||
        (input.businessType === 'PRODUCTION_ISSUE' && input.direction !== 'OUT') ||
        (input.businessType === 'PRODUCTION_IN' && input.direction !== 'IN') ||
        (input.businessType === 'QUALITY_IN' && input.direction !== 'IN')) {
      throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message: t('err.the-stock-direction-does-not-match-the-busines') });
    }
      const [wh] = await tx
        .select()
        .from(warehouse)
        .where(and(eq(warehouse.tenantId, tenantId), eq(warehouse.id, input.warehouseId)))
        .limit(1);
      if (!wh) throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message: t('err.the-warehouse-does-not-exist') });
      const [mat] = await tx
        .select()
        .from(material)
        .where(and(eq(material.tenantId, tenantId), eq(material.id, input.materialId)))
        .limit(1);
      if (!mat || mat.status !== 'ACTIVE' || wh.status !== 'ACTIVE') {
        throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message: t('err.the-material-does-not-exist-or-the-warehouse-o') });
      }
      if (mat.materialType === 'SERVICE') {
        throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message: t('err.service-items-do-not-support-stock-movements') });
      }
      const batchNo = (input.batchNo ?? '').trim();
      if (mat.trackingType !== 'NONE' && !batchNo) {
        throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message: t('err.batch-or-serial-tracked-materials-require-a-ba') });
      }

      await tx
        .insert(inventoryBalance)
        .values({ tenantId, warehouseId: input.warehouseId, materialId: input.materialId, qty: '0' })
        .onConflictDoNothing();

      const qtyText = qty.toFixed(6);
      let updatedRows: { id: string; qty: string }[] = [];
      if (input.direction === 'IN') {
        updatedRows = await tx
          .update(inventoryBalance)
          .set({ qty: sql`${inventoryBalance.qty} + ${qtyText}`, updatedAt: new Date() })
          .where(
            and(
              eq(inventoryBalance.tenantId, tenantId),
              eq(inventoryBalance.warehouseId, input.warehouseId),
              eq(inventoryBalance.materialId, input.materialId),
              sql`${inventoryBalance.qty} + ${qtyText} < 100000000000000`,
            ),
          )
          .returning({ id: inventoryBalance.id, qty: inventoryBalance.qty });
        if (!updatedRows.length) throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message: t('err.the-balance-after-the-inbound-movement-exceeds') });
      } else {
        updatedRows = await tx
          .update(inventoryBalance)
          .set({ qty: sql`${inventoryBalance.qty} - ${qtyText}`, updatedAt: new Date() })
          .where(
            and(
              eq(inventoryBalance.tenantId, tenantId),
              eq(inventoryBalance.warehouseId, input.warehouseId),
              eq(inventoryBalance.materialId, input.materialId),
              sql`${inventoryBalance.qty} - ${inventoryBalance.reservedQty} >= ${qtyText}`,
            ),
          )
          .returning({ id: inventoryBalance.id, qty: inventoryBalance.qty });
        if (updatedRows.length === 0) {
          throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message: t('err.insufficient-stock-cannot-issue') });
        }
      }

      if (batchNo) {
        if (input.direction === 'IN') {
          const expiry = input.expiryDate || null;
          await tx
            .insert(inventoryBatch)
            .values({ tenantId, warehouseId: input.warehouseId, materialId: input.materialId, batchNo, expiryDate: expiry, quantity: qtyText })
            .onConflictDoUpdate({
              target: [inventoryBatch.tenantId, inventoryBatch.warehouseId, inventoryBatch.materialId, inventoryBatch.batchNo],
              set: {
                quantity: sql`${inventoryBatch.quantity} + ${qtyText}`,
                ...(expiry ? { expiryDate: expiry } : {}),
                updatedAt: new Date(),
              },
            });
        } else {
          const [batchRow] = await tx
            .select({ id: inventoryBatch.id })
            .from(inventoryBatch)
            .where(
              and(
                eq(inventoryBatch.tenantId, tenantId),
                eq(inventoryBatch.warehouseId, input.warehouseId),
                eq(inventoryBatch.materialId, input.materialId),
                eq(inventoryBatch.batchNo, batchNo),
              ),
            )
            .for('update');
          if (!batchRow) throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message: t('err.insufficient-batch-stock-cannot-issue') });
          const [batchUpdated] = await tx
            .update(inventoryBatch)
            .set({ quantity: sql`${inventoryBatch.quantity} - ${qtyText}`, updatedAt: new Date() })
            .where(and(eq(inventoryBatch.id, batchRow.id), sql`${inventoryBatch.quantity} >= ${qtyText}`))
            .returning({ id: inventoryBatch.id });
          if (!batchUpdated) throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message: t('err.insufficient-batch-stock-cannot-issue') });
        }
      }

      if (mat.trackingType === 'SERIAL') {
        if (!qty.eq(1)) {
          throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message: t('err.serial-quantity-must-be-one') });
        }
        const today = input.businessDate ?? new Date().toISOString().slice(0, 10);
        if (input.direction === 'IN') {
          const [existing] = await tx
            .select({ id: inventorySerial.id, status: inventorySerial.status })
            .from(inventorySerial)
            .where(and(eq(inventorySerial.tenantId, tenantId), eq(inventorySerial.serialNo, batchNo)))
            .for('update');
          if (existing && existing.status === 'IN_STOCK') {
            throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message: t('err.serial-already-in-stock') });
          }
          await tx
            .insert(inventorySerial)
            .values({
              tenantId,
              warehouseId: input.warehouseId,
              materialId: input.materialId,
              serialNo: batchNo,
              batchNo,
              status: 'IN_STOCK',
              inboundDate: today,
              outboundDate: null,
              sourceType: input.sourceType ?? null,
              sourceId: input.sourceId ?? null,
            })
            .onConflictDoUpdate({
              target: [inventorySerial.tenantId, inventorySerial.serialNo],
              set: {
                warehouseId: input.warehouseId,
                materialId: input.materialId,
                batchNo,
                status: 'IN_STOCK',
                inboundDate: today,
                outboundDate: null,
                sourceType: input.sourceType ?? null,
                sourceId: input.sourceId ?? null,
                updatedAt: new Date(),
              },
            });
        } else {
          const [serialRow] = await tx
            .select({ id: inventorySerial.id })
            .from(inventorySerial)
            .where(and(
              eq(inventorySerial.tenantId, tenantId),
              eq(inventorySerial.serialNo, batchNo),
              eq(inventorySerial.warehouseId, input.warehouseId),
              eq(inventorySerial.materialId, input.materialId),
              eq(inventorySerial.status, 'IN_STOCK'),
            ))
            .for('update');
          if (!serialRow) {
            throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message: t('err.serial-not-found-or-not-in-stock') });
          }
          await tx
            .update(inventorySerial)
            .set({ status: 'OUT', outboundDate: today, updatedAt: new Date() })
            .where(and(eq(inventorySerial.id, serialRow.id), eq(inventorySerial.status, 'IN_STOCK')));
        }
      }

      const [txRow] = await tx
        .insert(inventoryTransaction)
        .values({
          tenantId,
          warehouseId: input.warehouseId,
          materialId: input.materialId,
          businessType: input.businessType ?? (input.direction === 'IN' ? 'PURCHASE_IN' : 'SALES_OUT'),
          direction: input.direction,
          quantity: qtyText,
          unitCost: input.unitCost !== undefined ? String(input.unitCost) : null,
          batchNo: batchNo || null,
          businessDate: input.businessDate ?? new Date().toISOString().slice(0, 10),
          sourceType: input.sourceType ?? null,
          sourceId: input.sourceId ?? null,
          remark: input.remark || null,
          operatorId: actorId,
        })
        .returning();

      await this.audit.record(tx, {
        tenantId,
        userId: actorId,
        action: 'inventory.movement.create',
        resourceType: 'inventory_transaction',
        resourceId: txRow.id,
        payload: {
          warehouseId: input.warehouseId,
          materialId: input.materialId,
          direction: input.direction,
          quantity: qtyText,
        },
        ...meta,
      });

      return { transaction: txRow, balance: updatedRows[0] };
  }

  /** 按可用量（qty - reservedQty）原子占用库存，条件更新防并发超占。 */
  async reserveStockTx(tx: Database, tenantId: string, actorId: string, input: {
    warehouseId: string; materialId: string; quantity: string; sourceType: string; sourceId: string;
  }, meta: InventoryRequestMeta) {
    const qty = new Decimal(input.quantity);
    if (!qty.isFinite() || qty.lte(0) || qty.decimalPlaces() > 6) {
      throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message: t('err.the-quantity-must-be-greater-than-0-with-up-to') });
    }
    const qtyText = qty.toFixed(6);
    const [row] = await tx.update(inventoryBalance)
      .set({ reservedQty: sql`${inventoryBalance.reservedQty} + ${qtyText}`, updatedAt: new Date() })
      .where(and(
        eq(inventoryBalance.tenantId, tenantId),
        eq(inventoryBalance.warehouseId, input.warehouseId),
        eq(inventoryBalance.materialId, input.materialId),
        sql`${inventoryBalance.qty} - ${inventoryBalance.reservedQty} >= ${qtyText}`,
      ))
      .returning({ id: inventoryBalance.id });
    if (!row) {
      throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message: t('err.insufficient-stock-cannot-issue') });
    }
    await tx.insert(inventoryTransaction).values({
      tenantId, warehouseId: input.warehouseId, materialId: input.materialId,
      businessType: 'RESERVE', direction: 'OUT', quantity: qtyText,
      businessDate: new Date().toISOString().slice(0, 10),
      sourceType: input.sourceType, sourceId: input.sourceId, operatorId: actorId,
    });
    await this.audit.record(tx, {
      tenantId, userId: actorId, action: 'inventory.reserve',
      resourceType: 'inventory_balance', resourceId: row.id,
      payload: { ...input }, ...meta,
    });
    return { id: row.id, quantity: qtyText };
  }

  /** 释放已占用库存；发货过账时同时扣减 qty 与 reservedQty，取消时仅释放 reservedQty。 */
  async releaseStockTx(tx: Database, tenantId: string, actorId: string, input: {
    warehouseId: string; materialId: string; quantity: string; sourceType: string; sourceId: string; consume?: boolean;
  }, meta: InventoryRequestMeta) {
    const qty = new Decimal(input.quantity);
    if (!qty.isFinite() || qty.lte(0) || qty.decimalPlaces() > 6) {
      throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message: t('err.the-quantity-must-be-greater-than-0-with-up-to') });
    }
    const qtyText = qty.toFixed(6);
    const [row] = await tx.update(inventoryBalance)
      .set({
        reservedQty: sql`greatest(${inventoryBalance.reservedQty} - ${qtyText}, 0)`,
        ...(input.consume ? { qty: sql`greatest(${inventoryBalance.qty} - ${qtyText}, 0)` } : {}),
        updatedAt: new Date(),
      })
      .where(and(
        eq(inventoryBalance.tenantId, tenantId),
        eq(inventoryBalance.warehouseId, input.warehouseId),
        eq(inventoryBalance.materialId, input.materialId),
        sql`${inventoryBalance.reservedQty} >= ${qtyText}`,
        ...(input.consume ? [sql`${inventoryBalance.qty} >= ${qtyText}`] : []),
      ))
      .returning({ id: inventoryBalance.id });
    if (!row) {
      throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message: t('err.insufficient-stock-cannot-issue') });
    }
    await tx.insert(inventoryTransaction).values({
      tenantId, warehouseId: input.warehouseId, materialId: input.materialId,
      businessType: input.consume ? 'SALES_OUT' : 'RELEASE_RESERVE',
      direction: 'OUT', quantity: qtyText,
      businessDate: new Date().toISOString().slice(0, 10),
      sourceType: input.sourceType, sourceId: input.sourceId, operatorId: actorId,
    });
    return { id: row.id, quantity: qtyText };
  }

  async createTransfer(tenantId: string, actorId: string, legalEntityId: string | null, input: StockTransferCreateInput, meta: InventoryRequestMeta) {
    if (input.fromWarehouseId === input.toWarehouseId) {
      throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message: t('err.the-source-and-destination-warehouses-cannot-b') });
    }
    return withTenant(this.database, tenantId, async (tx) => {
      const [from] = await tx.select().from(warehouse).where(and(eq(warehouse.tenantId, tenantId), eq(warehouse.id, input.fromWarehouseId)));
      const [to] = await tx.select().from(warehouse).where(and(eq(warehouse.tenantId, tenantId), eq(warehouse.id, input.toWarehouseId)));
      if (!from || !to || from.status !== 'ACTIVE' || to.status !== 'ACTIVE') {
        throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message: t('err.the-warehouse-does-not-exist-or-is-disabled') });
      }
      const documentNo = await nextDocumentNo(tx, tenantId, 'STOCK_TRANSFER', 'TR');
      const [transfer] = await tx
        .insert(stockTransfer)
        .values({
          tenantId,
          legalEntityId,
          documentNo,
          fromWarehouseId: input.fromWarehouseId,
          toWarehouseId: input.toWarehouseId,
          transferDate: input.transferDate,
          remark: input.remark || null,
          createdBy: actorId,
        })
        .returning();
      const inserted: (typeof stockTransferLine.$inferSelect)[] = [];
      let seq = 0;
      for (const line of input.lines) {
        seq += 1;
        const qty = new Decimal(line.quantity);
        const [rl] = await tx
          .insert(stockTransferLine)
          .values({ tenantId, transferId: transfer.id, lineNo: seq, materialId: line.materialId, quantity: qty.toFixed(6) })
          .returning();
        inserted.push(rl);
        await this.postMovementInTx(tx, tenantId, actorId, {
          warehouseId: input.fromWarehouseId,
          materialId: line.materialId,
          direction: 'OUT',
          quantity: qty.toFixed(6),
          businessType: 'OTHER',
          businessDate: input.transferDate,
          sourceType: 'STOCK_TRANSFER',
          sourceId: transfer.id,
          remark: `调拨出 ${documentNo}`,
        }, meta);
        await this.postMovementInTx(tx, tenantId, actorId, {
          warehouseId: input.toWarehouseId,
          materialId: line.materialId,
          direction: 'IN',
          quantity: qty.toFixed(6),
          businessType: 'OTHER',
          businessDate: input.transferDate,
          sourceType: 'STOCK_TRANSFER',
          sourceId: transfer.id,
          remark: `调拨入 ${documentNo}`,
        }, meta);
      }
      await this.audit.record(tx, {
        tenantId,
        userId: actorId,
        action: 'inventory.transfer.create',
        resourceType: 'stock_transfer',
        resourceId: transfer.id,
        payload: { documentNo, fromWarehouseId: input.fromWarehouseId, toWarehouseId: input.toWarehouseId, lineCount: inserted.length },
        ...meta,
      });
      return { ...transfer, lines: inserted };
    });
  }

  async createStockCount(tenantId: string, actorId: string, legalEntityId: string | null, input: StockCountCreateInput, meta: InventoryRequestMeta) {
    return withTenant(this.database, tenantId, async (tx) => {
      const [wh] = await tx.select().from(warehouse).where(and(eq(warehouse.tenantId, tenantId), eq(warehouse.id, input.warehouseId)));
      if (!wh || wh.status !== 'ACTIVE') {
        throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message: t('err.the-warehouse-does-not-exist-or-is-disabled') });
      }
      const balances = await tx
        .select({ materialId: inventoryBalance.materialId, qty: inventoryBalance.qty })
        .from(inventoryBalance)
        .where(and(eq(inventoryBalance.tenantId, tenantId), eq(inventoryBalance.warehouseId, input.warehouseId)));
      const sysMap = new Map(balances.map((b) => [b.materialId, new Decimal(b.qty)]));
      const documentNo = await nextDocumentNo(tx, tenantId, 'STOCK_COUNT', 'SC');
      const [count] = await tx
        .insert(stockCount)
        .values({
          tenantId,
          legalEntityId,
          documentNo,
          warehouseId: input.warehouseId,
          countDate: input.countDate,
          remark: input.remark || null,
          status: 'PENDING_APPROVAL',
          createdBy: actorId,
        })
        .returning();
      let seq = 0;
      let diffLineCount = 0;
      for (const line of input.lines) {
        seq += 1;
        const counted = new Decimal(line.countedQty);
        const system = sysMap.get(line.materialId) ?? new Decimal(0);
        const diff = counted.minus(system);
        if (!diff.isZero()) diffLineCount += 1;
        await tx.insert(stockCountLine).values({
          tenantId,
          countId: count.id,
          lineNo: seq,
          materialId: line.materialId,
          systemQty: system.toFixed(6),
          countedQty: counted.toFixed(6),
          diffQty: diff.toFixed(6),
        });
      }
      await this.audit.record(tx, {
        tenantId,
        userId: actorId,
        action: 'inventory.count.create',
        resourceType: 'stock_count',
        resourceId: count.id,
        payload: { documentNo, warehouseId: input.warehouseId, lineCount: input.lines.length, diffLineCount, status: 'PENDING_APPROVAL' },
        ...meta,
      });
      return this.loadStockCountDetail(tx, tenantId, count.id);
    });
  }

  async listStockCounts(tenantId: string, query: StockCountQuery) {
    return withTenant(this.database, tenantId, async (tx) => {
      const conditions = [eq(stockCount.tenantId, tenantId)];
      if (query.status && query.status !== 'ALL') conditions.push(eq(stockCount.status, query.status));
      if (query.warehouseId) conditions.push(eq(stockCount.warehouseId, query.warehouseId));
      if (query.keyword) {
        conditions.push(or(ilike(stockCount.documentNo, `%${query.keyword}%`), ilike(warehouse.warehouseName, `%${query.keyword}%`))!);
      }
      const where = and(...conditions);
      const [countRow] = await tx
        .select({ count: sql<number>`count(*)::int` })
        .from(stockCount)
        .leftJoin(warehouse, and(eq(warehouse.id, stockCount.warehouseId), eq(warehouse.tenantId, tenantId)))
        .where(where);
      const items = await tx
        .select(stockCountHeaderFields)
        .from(stockCount)
        .leftJoin(warehouse, and(eq(warehouse.id, stockCount.warehouseId), eq(warehouse.tenantId, tenantId)))
        .where(where)
        .orderBy(desc(stockCount.createdAt), desc(stockCount.id))
        .limit(query.size)
        .offset((query.page - 1) * query.size);
      return { items, total: countRow?.count ?? 0, page: query.page, size: query.size };
    });
  }

  async getStockCount(tenantId: string, id: string) {
    return withTenant(this.database, tenantId, tx => this.loadStockCountDetail(tx, tenantId, id));
  }

  async approveStockCount(tenantId: string, actorId: string, id: string, input: StockCountReviewInput, meta: InventoryRequestMeta) {
    return withTenant(this.database, tenantId, async (tx) => {
      const [count] = await tx.select().from(stockCount)
        .where(and(eq(stockCount.tenantId, tenantId), eq(stockCount.id, id))).for('update');
      if (!count) throw new NotFoundException({ code: ERROR_CODES.SYSTEM_NOT_FOUND, message: t('err.the-stock-count-does-not-exist') });
      if (count.status !== 'PENDING_APPROVAL') {
        throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message: t('err.only-a-stock-count-pending-approval-can-be-app') });
      }
      if (count.createdBy === actorId) {
        throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message: t('err.the-submitter-cannot-approve-their-own-stock-c') });
      }
      const lines = await tx.select().from(stockCountLine)
        .where(and(eq(stockCountLine.tenantId, tenantId), eq(stockCountLine.countId, id)))
        .orderBy(stockCountLine.lineNo);
      if (!lines.length) throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message: t('err.the-stock-count-has-no-lines-so-it-cannot-be-a') });
      let diffLineCount = 0;
      for (const line of lines) {
        const [balance] = await tx
          .select({ qty: inventoryBalance.qty })
          .from(inventoryBalance)
          .where(and(
            eq(inventoryBalance.tenantId, tenantId),
            eq(inventoryBalance.warehouseId, count.warehouseId),
            eq(inventoryBalance.materialId, line.materialId),
          ))
          .for('update');
        const system = new Decimal(balance?.qty ?? '0');
        const counted = new Decimal(line.countedQty);
        const diff = counted.minus(system);
        await tx.update(stockCountLine)
          .set({ systemQty: system.toFixed(6), diffQty: diff.toFixed(6) })
          .where(and(eq(stockCountLine.tenantId, tenantId), eq(stockCountLine.id, line.id)));
        if (!diff.isZero()) {
          diffLineCount += 1;
          await this.postMovementInTx(tx, tenantId, actorId, {
            warehouseId: count.warehouseId,
            materialId: line.materialId,
            direction: diff.gt(0) ? 'IN' : 'OUT',
            quantity: diff.abs().toFixed(6),
            businessType: 'ADJUSTMENT',
            businessDate: count.countDate,
            sourceType: 'STOCK_COUNT',
            sourceId: count.id,
            remark: `盘点调整 ${count.documentNo}`,
          }, meta);
        }
      }
      await tx.update(stockCount).set({
        status: 'APPROVED',
        reviewedBy: actorId,
        reviewedAt: new Date(),
        reviewNote: input.reason || null,
        version: sql`${stockCount.version} + 1`,
      }).where(and(eq(stockCount.tenantId, tenantId), eq(stockCount.id, id)));
      await this.audit.record(tx, {
        tenantId,
        userId: actorId,
        action: 'inventory.count.approve',
        resourceType: 'stock_count',
        resourceId: id,
        payload: { documentNo: count.documentNo, lineCount: lines.length, diffLineCount, reason: input.reason || null },
        ...meta,
      });
      return this.loadStockCountDetail(tx, tenantId, id);
    });
  }

  async rejectStockCount(tenantId: string, actorId: string, id: string, input: StockCountReviewInput, meta: InventoryRequestMeta) {
    return withTenant(this.database, tenantId, async (tx) => {
      const [count] = await tx.select().from(stockCount)
        .where(and(eq(stockCount.tenantId, tenantId), eq(stockCount.id, id))).for('update');
      if (!count) throw new NotFoundException({ code: ERROR_CODES.SYSTEM_NOT_FOUND, message: t('err.the-stock-count-does-not-exist') });
      if (count.status !== 'PENDING_APPROVAL') {
        throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message: t('err.only-a-stock-count-pending-approval-can-be-rej') });
      }
      if (count.createdBy === actorId) {
        throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message: t('err.the-submitter-cannot-approve-their-own-stock-c') });
      }
      const reason = input.reason?.trim();
      if (!reason) throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message: t('err.enter-the-rejection-reason') });
      await tx.update(stockCount).set({
        status: 'REJECTED',
        reviewedBy: actorId,
        reviewedAt: new Date(),
        reviewNote: reason,
        version: sql`${stockCount.version} + 1`,
      }).where(and(eq(stockCount.tenantId, tenantId), eq(stockCount.id, id)));
      await this.audit.record(tx, {
        tenantId,
        userId: actorId,
        action: 'inventory.count.reject',
        resourceType: 'stock_count',
        resourceId: id,
        payload: { documentNo: count.documentNo, reason },
        ...meta,
      });
      return this.loadStockCountDetail(tx, tenantId, id);
    });
  }

  private async loadStockCountDetail(tx: Database, tenantId: string, id: string) {
    const [header] = await tx
      .select(stockCountHeaderFields)
      .from(stockCount)
      .leftJoin(warehouse, and(eq(warehouse.id, stockCount.warehouseId), eq(warehouse.tenantId, tenantId)))
      .where(and(eq(stockCount.tenantId, tenantId), eq(stockCount.id, id)));
    if (!header) throw new NotFoundException({ code: ERROR_CODES.SYSTEM_NOT_FOUND, message: t('err.the-stock-count-does-not-exist') });
    const lines = await tx
      .select({
        id: stockCountLine.id,
        lineNo: stockCountLine.lineNo,
        materialId: stockCountLine.materialId,
        materialCode: material.materialCode,
        materialName: material.materialName,
        uomCode: material.uomCode,
        systemQty: stockCountLine.systemQty,
        countedQty: stockCountLine.countedQty,
        diffQty: stockCountLine.diffQty,
      })
      .from(stockCountLine)
      .leftJoin(material, and(eq(material.id, stockCountLine.materialId), eq(material.tenantId, tenantId)))
      .where(and(eq(stockCountLine.tenantId, tenantId), eq(stockCountLine.countId, id)))
      .orderBy(stockCountLine.lineNo);
    return { ...header, lines };
  }

  /** 期初建账：仅当仓库+物料没有任何库存流水时允许录入，避免重复建账覆盖。 */
  async createOpeningStock(tenantId: string, actorId: string, input: OpeningStockCreateInput, meta: InventoryRequestMeta) {
    return withTenant(this.database, tenantId, async (tx) => {
      let count = 0;
      for (const line of input.lines) {
        const [existing] = await tx
          .select({ id: inventoryTransaction.id })
          .from(inventoryTransaction)
          .where(
            and(
              eq(inventoryTransaction.tenantId, tenantId),
              eq(inventoryTransaction.warehouseId, input.warehouseId),
              eq(inventoryTransaction.materialId, line.materialId),
            ),
          )
          .limit(1);
        if (existing) {
          throw new BadRequestException({
            code: ERROR_CODES.VALIDATION_FAILED,
            message: '该仓库物料已存在库存流水，不能重复期初建账',
          });
        }
        await this.postMovementInTx(
          tx,
          tenantId,
          actorId,
          {
            warehouseId: input.warehouseId,
            materialId: line.materialId,
            direction: 'IN',
            quantity: line.quantity,
            unitCost: line.unitCost ? line.unitCost : undefined,
            businessType: 'OPENING',
            businessDate: input.openingDate,
            batchNo: line.batchNo || '',
            expiryDate: line.expiryDate || '',
            sourceType: 'OPENING',
            remark: '期初建账',
          },
          meta,
        );
        count += 1;
      }
      await this.audit.record(tx, {
        tenantId,
        userId: actorId,
        action: 'inventory.opening.create',
        resourceType: 'inventory_transaction',
        resourceId: input.warehouseId,
        payload: { warehouseId: input.warehouseId, lineCount: count, openingDate: input.openingDate },
        ...meta,
      });
      return { count };
    });
  }

  async getSummary(tenantId: string) {
    return withTenant(this.database, tenantId, async (tx) => {
      const [wh] = await tx.select({ count: sql<number>`count(*)::int` }).from(warehouse).where(eq(warehouse.tenantId, tenantId));
      const [bal] = await tx.select({ count: sql<number>`count(*)::int` }).from(inventoryBalance).where(eq(inventoryBalance.tenantId, tenantId));
      const [txCount] = await tx.select({ count: sql<number>`count(*)::int` }).from(inventoryTransaction).where(eq(inventoryTransaction.tenantId, tenantId));
      const quantityByUnit = await tx
        .select({ unit: material.uomCode, quantity: sql<string>`sum(${inventoryBalance.qty})::text` })
        .from(inventoryBalance)
        .innerJoin(material, and(eq(material.tenantId, tenantId), eq(inventoryBalance.materialId, material.id)))
        .where(eq(inventoryBalance.tenantId, tenantId))
        .groupBy(material.uomCode).orderBy(material.uomCode);
      const [low] = await tx.select({ count: sql<number>`count(*)::int` }).from(inventoryBalance)
        .where(and(eq(inventoryBalance.tenantId, tenantId), sql`${inventoryBalance.qty} <= ${inventoryBalance.reservedQty}`));
      return {
        warehouseCount: wh.count,
        balanceCount: bal.count,
        transactionCount: txCount.count,
        lowStockCount: low.count,
        quantityByUnit,
      };
    });
  }
}

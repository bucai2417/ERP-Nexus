import { BadRequestException, ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { and, desc, eq, ilike, or, sql } from 'drizzle-orm';
import {
  ERROR_CODES,
  type PurchaseRequisitionCreateInput,
  type PurchaseRequisitionReviewInput,
  type PurchaseRequisitionUpdateInput,
} from '@nexus/shared';
import { canAccessOwner, createdByScopeCondition, resolveDataScope } from '../../common/data-scope';
import { nextDocumentNo } from '../../common/document-number';
import { prepareOrderLines } from '../../common/order-lines';
import type { PageQuery } from '../../common/pagination';
import type { Database } from '../../db/client';
import {
  material, purchaseOrder, purchaseRequisition, purchaseRequisitionLine, supplier,
} from '../../db/schema';
import { withTenant } from '../../db/tenant-tx';
import { AuditService } from '../platform/audit.service';
import { DATABASE } from '../platform/database.token';
import { PurchaseOrderService } from './purchase-order.service';
import { occupyBudget } from '../finance/budget-occupation';
import { t } from '../../common/i18n';

export interface RequisitionRequestMeta {
  requestId?: string | null;
  clientIp?: string | null;
}

export type RequisitionQuery = PageQuery & { status?: string };

const supplierJoin = and(eq(purchaseRequisition.supplierId, supplier.id), eq(purchaseRequisition.tenantId, supplier.tenantId));
const requisitionFields = {
  id: purchaseRequisition.id,
  requisitionNo: purchaseRequisition.requisitionNo,
  supplierId: purchaseRequisition.supplierId,
  supplierName: supplier.supplierName,
  businessDate: purchaseRequisition.businessDate,
  currency: purchaseRequisition.currency,
  status: purchaseRequisition.status,
  totalAmount: purchaseRequisition.totalAmount,
  taxAmount: purchaseRequisition.taxAmount,
  reviewedBy: purchaseRequisition.reviewedBy,
  reviewedAt: purchaseRequisition.reviewedAt,
  reviewNote: purchaseRequisition.reviewNote,
  convertedOrderId: purchaseRequisition.convertedOrderId,
  version: purchaseRequisition.version,
  createdAt: purchaseRequisition.createdAt,
  updatedAt: purchaseRequisition.updatedAt,
};

@Injectable()
export class PurchaseRequisitionService {
  constructor(
    @Inject(DATABASE) private readonly database: Database,
    private readonly audit: AuditService,
    private readonly purchaseOrders: PurchaseOrderService,
  ) {}

  async listRequisitions(tenantId: string, query: RequisitionQuery, actor?: { userId: string; orgUnitId?: string | null }) {
    return withTenant(this.database, tenantId, async (tx) => {
      const conditions = [eq(purchaseRequisition.tenantId, tenantId)];
      if (query.status && query.status !== 'ALL') conditions.push(eq(purchaseRequisition.status, query.status));
      if (query.keyword) {
        conditions.push(or(
          ilike(purchaseRequisition.requisitionNo, `%${query.keyword}%`),
          ilike(supplier.supplierName, `%${query.keyword}%`),
        )!);
      }
      if (actor) {
        const scope = await resolveDataScope(tx, tenantId, actor.userId, actor.orgUnitId ?? null);
        const scopeCond = createdByScopeCondition(purchaseRequisition.createdBy, tenantId, scope);
        if (scopeCond) conditions.push(scopeCond);
      }
      const where = and(...conditions);
      const [countRow] = await tx
        .select({ count: sql<number>`count(*)::int` })
        .from(purchaseRequisition)
        .leftJoin(supplier, supplierJoin)
        .where(where);
      const items = await tx
        .select(requisitionFields)
        .from(purchaseRequisition)
        .leftJoin(supplier, supplierJoin)
        .where(where)
        .orderBy(desc(purchaseRequisition.createdAt), desc(purchaseRequisition.id))
        .limit(query.size)
        .offset((query.page - 1) * query.size);
      return { items, total: countRow?.count ?? 0, page: query.page, size: query.size };
    });
  }

  async getRequisition(tenantId: string, id: string, actor?: { userId: string; orgUnitId?: string | null }) {
    return withTenant(this.database, tenantId, async (tx) => {
      const detail = await this.loadDetail(tx, tenantId, id);
      if (actor) {
        const scope = await resolveDataScope(tx, tenantId, actor.userId, actor.orgUnitId ?? null);
        if (!(await canAccessOwner(tx, tenantId, scope, detail.createdBy ?? null))) {
          throw new NotFoundException({ code: ERROR_CODES.SYSTEM_NOT_FOUND, message: t('err.the-purchase-requisition-does-not-exist') });
        }
      }
      return detail;
    });
  }

  async createRequisition(
    tenantId: string,
    actorId: string,
    legalEntityId: string | null,
    input: PurchaseRequisitionCreateInput,
    meta: RequisitionRequestMeta,
  ) {
    return withTenant(this.database, tenantId, async (tx) => {
      await this.assertSupplier(tx, tenantId, input.supplierId);
      const { items, totalAmount, taxAmount } = await prepareOrderLines(tx, tenantId, input.lines);
      const requisitionNo = await nextDocumentNo(tx, tenantId, 'PURCHASE_REQUISITION', 'PR');
      const [row] = await tx
        .insert(purchaseRequisition)
        .values({
          tenantId,
          legalEntityId,
          requisitionNo,
          supplierId: input.supplierId,
          businessDate: input.businessDate,
          currency: input.currency ?? 'CNY',
          status: 'DRAFT',
          totalAmount,
          taxAmount,
          remark: input.remark || null,
          budgetId: input.budgetId ?? null,
          createdBy: actorId,
        })
        .returning({ id: purchaseRequisition.id });
      await tx.insert(purchaseRequisitionLine).values(items.map((line) => ({ tenantId, requisitionId: row.id, ...line })));
      if (input.budgetId) {
        await occupyBudget(tx, tenantId, legalEntityId, input.budgetId, totalAmount, `采购申请 ${requisitionNo}`, input.businessDate, actorId);
      }
      await this.audit.record(tx, {
        tenantId,
        userId: actorId,
        action: 'purchase.requisition.create',
        resourceType: 'purchase_requisition',
        resourceId: row.id,
        payload: { requisitionNo, supplierId: input.supplierId, totalAmount },
        ...meta,
      });
      return this.loadDetail(tx, tenantId, row.id);
    });
  }

  async updateDraft(
    tenantId: string,
    actorId: string,
    id: string,
    input: PurchaseRequisitionUpdateInput,
    orgUnitId: string | null,
    meta: RequisitionRequestMeta,
  ) {
    return withTenant(this.database, tenantId, async (tx) => {
      const header = await this.loadHeader(tx, tenantId, id, true);
      await this.assertScope(tx, tenantId, actorId, orgUnitId, header.createdBy);
      if (header.status !== 'DRAFT') {
        throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message: t('err.only-a-draft-purchase-requisition-can-be-edite') });
      }
      if (header.version !== input.version) {
        throw new ConflictException({ code: ERROR_CODES.CONFLICT_IDEMPOTENCY, message: t('err.the-purchase-requisition-was-modified-reopen-t') });
      }
      await this.assertSupplier(tx, tenantId, input.supplierId);
      const { items, totalAmount, taxAmount } = await prepareOrderLines(tx, tenantId, input.lines);
      await tx.update(purchaseRequisition).set({
        supplierId: input.supplierId,
        businessDate: input.businessDate,
        currency: input.currency ?? 'CNY',
        remark: input.remark || null,
        totalAmount,
        taxAmount,
        version: sql`${purchaseRequisition.version} + 1`,
        updatedAt: new Date(),
      }).where(and(eq(purchaseRequisition.tenantId, tenantId), eq(purchaseRequisition.id, id)));
      await tx.delete(purchaseRequisitionLine)
        .where(and(eq(purchaseRequisitionLine.tenantId, tenantId), eq(purchaseRequisitionLine.requisitionId, id)));
      await tx.insert(purchaseRequisitionLine).values(items.map((line) => ({ tenantId, requisitionId: id, ...line })));
      await this.audit.record(tx, {
        tenantId,
        userId: actorId,
        action: 'purchase.requisition.update',
        resourceType: 'purchase_requisition',
        resourceId: id,
        payload: { requisitionNo: header.requisitionNo, version: header.version + 1, totalAmount, taxAmount, lineCount: items.length },
        ...meta,
      });
      return this.loadDetail(tx, tenantId, id);
    });
  }

  async submitRequisition(tenantId: string, actorId: string, id: string, orgUnitId: string | null, meta: RequisitionRequestMeta) {
    return withTenant(this.database, tenantId, async (tx) => {
      const header = await this.loadHeader(tx, tenantId, id, true);
      await this.assertScope(tx, tenantId, actorId, orgUnitId, header.createdBy);
      if (header.status !== 'DRAFT') {
        throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message: t('err.only-a-draft-purchase-requisition-can-be-submi') });
      }
      await tx.update(purchaseRequisition).set({
        status: 'PENDING_APPROVAL', version: sql`${purchaseRequisition.version} + 1`, updatedAt: new Date(),
      }).where(and(eq(purchaseRequisition.tenantId, tenantId), eq(purchaseRequisition.id, id)));
      await this.audit.record(tx, {
        tenantId, userId: actorId, action: 'purchase.requisition.submit',
        resourceType: 'purchase_requisition', resourceId: id,
        payload: { requisitionNo: header.requisitionNo, status: 'PENDING_APPROVAL' }, ...meta,
      });
      return this.loadDetail(tx, tenantId, id);
    });
  }

  async approveRequisition(
    tenantId: string,
    actorId: string,
    id: string,
    input: PurchaseRequisitionReviewInput,
    orgUnitId: string | null,
    meta: RequisitionRequestMeta,
  ) {
    return this.review(tenantId, actorId, id, 'APPROVED', input, orgUnitId, meta);
  }

  async rejectRequisition(
    tenantId: string,
    actorId: string,
    id: string,
    input: PurchaseRequisitionReviewInput,
    orgUnitId: string | null,
    meta: RequisitionRequestMeta,
  ) {
    return this.review(tenantId, actorId, id, 'REJECTED', input, orgUnitId, meta);
  }

  async cancelRequisition(tenantId: string, actorId: string, id: string, orgUnitId: string | null, meta: RequisitionRequestMeta) {
    return withTenant(this.database, tenantId, async (tx) => {
      const header = await this.loadHeader(tx, tenantId, id, true);
      await this.assertScope(tx, tenantId, actorId, orgUnitId, header.createdBy);
      if (!['DRAFT', 'PENDING_APPROVAL'].includes(header.status)) {
        throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message: t('err.the-current-purchase-requisition-status-does-n') });
      }
      await tx.update(purchaseRequisition).set({
        status: 'CANCELLED', version: sql`${purchaseRequisition.version} + 1`, updatedAt: new Date(),
      }).where(and(eq(purchaseRequisition.tenantId, tenantId), eq(purchaseRequisition.id, id)));
      await this.audit.record(tx, {
        tenantId, userId: actorId, action: 'purchase.requisition.cancel',
        resourceType: 'purchase_requisition', resourceId: id,
        payload: { requisitionNo: header.requisitionNo, status: 'CANCELLED' }, ...meta,
      });
      return this.loadDetail(tx, tenantId, id);
    });
  }

  async convertRequisition(tenantId: string, actorId: string, id: string, orgUnitId: string | null, meta: RequisitionRequestMeta) {
    return withTenant(this.database, tenantId, async (tx) => {
      const header = await this.loadHeader(tx, tenantId, id, true);
      await this.assertScope(tx, tenantId, actorId, orgUnitId, header.createdBy);
      if (header.status !== 'APPROVED') {
        throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message: t('err.only-an-approved-purchase-requisition-can-be-c') });
      }
      const lines = await tx.select().from(purchaseRequisitionLine)
        .where(and(eq(purchaseRequisitionLine.tenantId, tenantId), eq(purchaseRequisitionLine.requisitionId, id)))
        .orderBy(purchaseRequisitionLine.lineNo);
      if (!lines.length) throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message: t('err.the-purchase-requisition-has-no-lines-so-it-ca') });
      const order = await this.purchaseOrders.createDraft(tx, tenantId, actorId, {
        supplierId: header.supplierId,
        businessDate: header.businessDate,
        currency: header.currency,
        remark: `由采购申请单 ${header.requisitionNo} 转入${header.remark ? `：${header.remark}` : ''}`.slice(0, 1000),
        lines: lines.map((line) => ({
          materialId: line.materialId,
          quantity: line.quantity,
          unitPrice: line.unitPrice,
          taxRate: line.taxRate,
          remark: line.remark ?? '',
        })),
      }, header.legalEntityId, meta);
      await tx.update(purchaseRequisition).set({
        status: 'CONVERTED',
        convertedOrderId: order.id,
        version: sql`${purchaseRequisition.version} + 1`,
        updatedAt: new Date(),
      }).where(and(eq(purchaseRequisition.tenantId, tenantId), eq(purchaseRequisition.id, id)));
      await this.audit.record(tx, {
        tenantId, userId: actorId, action: 'purchase.requisition.convert',
        resourceType: 'purchase_requisition', resourceId: id,
        payload: { requisitionNo: header.requisitionNo, orderId: order.id, orderNo: order.documentNo }, ...meta,
      });
      return this.loadDetail(tx, tenantId, id);
    });
  }

  private async review(
    tenantId: string,
    actorId: string,
    id: string,
    status: 'APPROVED' | 'REJECTED',
    input: PurchaseRequisitionReviewInput,
    orgUnitId: string | null,
    meta: RequisitionRequestMeta,
  ) {
    return withTenant(this.database, tenantId, async (tx) => {
      const header = await this.loadHeader(tx, tenantId, id, true);
      await this.assertScope(tx, tenantId, actorId, orgUnitId, header.createdBy);
      if (header.status !== 'PENDING_APPROVAL') {
        throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message: t('err.only-a-purchase-requisition-pending-approval-c') });
      }
      if (header.createdBy === actorId) {
        throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message: t('err.the-applicant-cannot-approve-their-own-purchas') });
      }
      const reason = input.reason?.trim() || null;
      if (status === 'REJECTED' && !reason) {
        throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message: t('err.enter-the-rejection-reason') });
      }
      await tx.update(purchaseRequisition).set({
        status,
        reviewedBy: actorId,
        reviewedAt: new Date(),
        reviewNote: reason,
        version: sql`${purchaseRequisition.version} + 1`,
        updatedAt: new Date(),
      }).where(and(eq(purchaseRequisition.tenantId, tenantId), eq(purchaseRequisition.id, id)));
      await this.audit.record(tx, {
        tenantId, userId: actorId, action: `purchase.requisition.${status === 'APPROVED' ? 'approve' : 'reject'}`,
        resourceType: 'purchase_requisition', resourceId: id,
        payload: { requisitionNo: header.requisitionNo, status, reason }, ...meta,
      });
      return this.loadDetail(tx, tenantId, id);
    });
  }

  private async assertSupplier(tx: Database, tenantId: string, supplierId: string) {
    const [row] = await tx.select({ id: supplier.id }).from(supplier).where(and(
      eq(supplier.tenantId, tenantId), eq(supplier.id, supplierId), eq(supplier.status, 'ACTIVE'),
    )).for('share');
    if (!row) throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message: t('err.the-supplier-does-not-exist-or-is-disabled') });
  }

  private async assertScope(tx: Database, tenantId: string, actorId: string, orgUnitId: string | null, createdBy: string | null) {
    const scope = await resolveDataScope(tx, tenantId, actorId, orgUnitId);
    if (!(await canAccessOwner(tx, tenantId, scope, createdBy))) {
      throw new NotFoundException({ code: ERROR_CODES.SYSTEM_NOT_FOUND, message: t('err.the-purchase-requisition-does-not-exist') });
    }
  }

  private async loadHeader(tx: Database, tenantId: string, id: string, lock = false) {
    const query = tx
      .select({
        ...requisitionFields,
        tenantId: purchaseRequisition.tenantId,
        legalEntityId: purchaseRequisition.legalEntityId,
        remark: purchaseRequisition.remark,
        createdBy: purchaseRequisition.createdBy,
      })
      .from(purchaseRequisition)
      .leftJoin(supplier, supplierJoin)
      .where(and(eq(purchaseRequisition.tenantId, tenantId), eq(purchaseRequisition.id, id)));
    const [header] = await (lock ? query.for('update', { of: purchaseRequisition }) : query);
    if (!header) throw new NotFoundException({ code: ERROR_CODES.SYSTEM_NOT_FOUND, message: t('err.the-purchase-requisition-does-not-exist') });
    return header;
  }

  private async loadDetail(tx: Database, tenantId: string, id: string) {
    const header = await this.loadHeader(tx, tenantId, id);
    const lines = await tx
      .select({
        id: purchaseRequisitionLine.id,
        lineNo: purchaseRequisitionLine.lineNo,
        materialId: purchaseRequisitionLine.materialId,
        materialCode: material.materialCode,
        materialName: material.materialName,
        uomCode: material.uomCode,
        quantity: purchaseRequisitionLine.quantity,
        unitPrice: purchaseRequisitionLine.unitPrice,
        taxRate: purchaseRequisitionLine.taxRate,
        amount: purchaseRequisitionLine.amount,
        taxAmount: purchaseRequisitionLine.taxAmount,
        remark: purchaseRequisitionLine.remark,
      })
      .from(purchaseRequisitionLine)
      .leftJoin(material, and(eq(material.id, purchaseRequisitionLine.materialId), eq(material.tenantId, tenantId)))
      .where(and(eq(purchaseRequisitionLine.tenantId, tenantId), eq(purchaseRequisitionLine.requisitionId, id)))
      .orderBy(purchaseRequisitionLine.lineNo);
    const convertedOrderNo = header.convertedOrderId
      ? (await tx.select({ documentNo: purchaseOrder.documentNo }).from(purchaseOrder)
          .where(and(eq(purchaseOrder.tenantId, tenantId), eq(purchaseOrder.id, header.convertedOrderId))).limit(1))[0]?.documentNo ?? null
      : null;
    return { ...header, convertedOrderNo, lines };
  }
}

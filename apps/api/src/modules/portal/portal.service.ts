import { BadRequestException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import { and, desc, eq, gt, isNull, or, sql } from 'drizzle-orm';
import type { PortalFeedbackInput, PortalTokenCreateInput } from '@nexus/shared';
import { ERROR_CODES } from '@nexus/shared';
import type { Database } from '../../db/client';
import { customer, portalRecord, portalToken, purchaseOrder, salesOrder, supplier } from '../../db/schema';
import { withTenant } from '../../db/tenant-tx';
import { AuditService } from '../platform/audit.service';
import { pushNotification } from '../platform/notification-sink';
import { DATABASE } from '../platform/database.token';
import { t } from '../../common/i18n';

export interface PortalRequestMeta {
  requestId?: string | null;
  clientIp?: string | null;
}

@Injectable()
export class PortalService {
  constructor(
    @Inject(DATABASE) private readonly database: Database,
    private readonly audit: AuditService,
  ) {}

  private async partyNameMap(tx: Database, tenantId: string, tokens: { partyType: string; partyId: string }[]) {
    const supplierIds = [...new Set(tokens.filter((t) => t.partyType === 'SUPPLIER').map((t) => t.partyId))];
    const customerIds = [...new Set(tokens.filter((t) => t.partyType === 'CUSTOMER').map((t) => t.partyId))];
    const names = new Map<string, string>();
    for (const id of supplierIds) {
      const [row] = await tx.select({ name: supplier.supplierName }).from(supplier).where(and(eq(supplier.tenantId, tenantId), eq(supplier.id, id))).limit(1);
      if (row) names.set(`SUPPLIER:${id}`, row.name);
    }
    for (const id of customerIds) {
      const [row] = await tx.select({ name: customer.customerName }).from(customer).where(and(eq(customer.tenantId, tenantId), eq(customer.id, id))).limit(1);
      if (row) names.set(`CUSTOMER:${id}`, row.name);
    }
    return names;
  }

  async listTokens(tenantId: string) {
    return withTenant(this.database, tenantId, async (tx) => {
      const rows = await tx
        .select()
        .from(portalToken)
        .where(eq(portalToken.tenantId, tenantId))
        .orderBy(desc(portalToken.createdAt), desc(portalToken.id));
      const names = await this.partyNameMap(tx, tenantId, rows);
      return { items: rows.map((r) => ({ ...r, partyName: names.get(`${r.partyType}:${r.partyId}`) ?? null })) };
    });
  }

  async createToken(tenantId: string, actorId: string, input: PortalTokenCreateInput, meta: PortalRequestMeta) {
    return withTenant(this.database, tenantId, async (tx) => {
      let partyName = '';
      if (input.partyType === 'SUPPLIER') {
        const [row] = await tx.select({ name: supplier.supplierName }).from(supplier).where(and(eq(supplier.tenantId, tenantId), eq(supplier.id, input.partyId))).limit(1);
        if (!row) throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message: t('err.the-supplier-does-not-exist') });
        partyName = row.name;
      } else {
        const [row] = await tx.select({ name: customer.customerName }).from(customer).where(and(eq(customer.tenantId, tenantId), eq(customer.id, input.partyId))).limit(1);
        if (!row) throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message: t('err.the-customer-does-not-exist') });
        partyName = row.name;
      }
      const token = randomBytes(24).toString('hex');
      const expiresAt = input.expiresAt ? new Date(input.expiresAt) : null;
      const [row] = await tx
        .insert(portalToken)
        .values({ tenantId, partyType: input.partyType, partyId: input.partyId, token, expiresAt, remark: input.remark || null })
        .returning();
      await this.audit.record(tx, {
        tenantId,
        userId: actorId,
        action: 'portal.token.create',
        resourceType: 'portal_token',
        resourceId: row.id,
        payload: { partyType: row.partyType, partyId: row.partyId, partyName, expiresAt: expiresAt ? expiresAt.toISOString() : null },
        ...meta,
      });
      return { ...row, partyName };
    });
  }

  async revokeToken(tenantId: string, actorId: string, id: string, meta: PortalRequestMeta) {
    return withTenant(this.database, tenantId, async (tx) => {
      const [row] = await tx.select().from(portalToken).where(and(eq(portalToken.tenantId, tenantId), eq(portalToken.id, id))).for('update');
      if (!row) throw new NotFoundException({ code: ERROR_CODES.SYSTEM_NOT_FOUND, message: t('err.the-portal-authorization-does-not-exist') });
      const [updated] = await tx
        .update(portalToken)
        .set({ status: 'REVOKED', updatedAt: new Date() })
        .where(eq(portalToken.id, id))
        .returning();
      await this.audit.record(tx, {
        tenantId,
        userId: actorId,
        action: 'portal.token.revoke',
        resourceType: 'portal_token',
        resourceId: id,
        payload: { partyType: row.partyType, partyId: row.partyId },
        ...meta,
      });
      return updated;
    });
  }

  private async resolve(token: string) {
    const missing = () => new NotFoundException({ code: ERROR_CODES.SYSTEM_NOT_FOUND, message: '门户链接无效或已过期' });
    if (!/^[0-9a-f]{48}$/.test(token)) throw missing();
    // 令牌本身不带租户上下文；受限函数仅解析有效令牌的租户，业务查询仍受 RLS 约束。
    const result = await this.database.execute(sql`select public.resolve_portal_tenant(${token}) as "tenantId"`);
    const tenantId = (result.rows[0] as { tenantId: string | null } | undefined)?.tenantId;
    if (!tenantId) throw missing();
    return withTenant(this.database, tenantId, async tx => {
      const [row] = await tx.select().from(portalToken).where(and(
        eq(portalToken.tenantId, tenantId), eq(portalToken.token, token), eq(portalToken.status, 'ACTIVE'),
        or(isNull(portalToken.expiresAt), gt(portalToken.expiresAt, new Date())),
      )).limit(1);
      if (!row) throw missing();
      return row;
    });
  }

  async getOverview(token: string) {
    const resolved = await this.resolve(token);
    return withTenant(this.database, resolved.tenantId, async (tx) => {
      const records = await tx
        .select()
        .from(portalRecord)
        .where(
          and(
            eq(portalRecord.tenantId, resolved.tenantId),
            eq(portalRecord.partyType, resolved.partyType),
            eq(portalRecord.partyId, resolved.partyId),
          ),
        )
        .orderBy(desc(portalRecord.createdAt), desc(portalRecord.id))
        .limit(100);
      if (resolved.partyType === 'SUPPLIER') {
        const [party] = await tx.select({ name: supplier.supplierName }).from(supplier).where(and(eq(supplier.tenantId, resolved.tenantId), eq(supplier.id, resolved.partyId))).limit(1);
        const rows = await tx
          .select({
            id: purchaseOrder.id,
            documentNo: purchaseOrder.documentNo,
            businessDate: purchaseOrder.businessDate,
            status: purchaseOrder.status,
            totalAmount: purchaseOrder.totalAmount,
            currency: purchaseOrder.currency,
          })
          .from(purchaseOrder)
          .where(and(eq(purchaseOrder.tenantId, resolved.tenantId), eq(purchaseOrder.supplierId, resolved.partyId)))
          .orderBy(desc(purchaseOrder.businessDate), desc(purchaseOrder.id))
          .limit(50);
        const confirmed = new Set(records.filter((r) => r.action === 'PO_CONFIRM' && r.orderId).map((r) => r.orderId));
        return {
          partyType: resolved.partyType,
          partyName: party?.name ?? '',
          orders: rows.map((o) => ({ ...o, confirmed: confirmed.has(o.id) })),
          records,
        };
      }
      const [party] = await tx.select({ name: customer.customerName }).from(customer).where(and(eq(customer.tenantId, resolved.tenantId), eq(customer.id, resolved.partyId))).limit(1);
      const rows = await tx
        .select({
          id: salesOrder.id,
          documentNo: salesOrder.documentNo,
          businessDate: salesOrder.businessDate,
          status: salesOrder.status,
          totalAmount: salesOrder.totalAmount,
          currency: salesOrder.currency,
        })
        .from(salesOrder)
        .where(and(eq(salesOrder.tenantId, resolved.tenantId), eq(salesOrder.customerId, resolved.partyId)))
        .orderBy(desc(salesOrder.businessDate), desc(salesOrder.id))
        .limit(50);
      return {
        partyType: resolved.partyType,
        partyName: party?.name ?? '',
        orders: rows.map((o) => ({ ...o, confirmed: false })),
        records,
      };
    });
  }

  async confirmPurchaseOrder(token: string, orderId: string, remark: string, meta: PortalRequestMeta) {
    const resolved = await this.resolve(token);
    if (resolved.partyType !== 'SUPPLIER') {
      throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message: t('err.only-a-supplier-portal-can-confirm-purchase-or') });
    }
    return withTenant(this.database, resolved.tenantId, async (tx) => {
      const [order] = await tx
        .select()
        .from(purchaseOrder)
        .where(
          and(
            eq(purchaseOrder.tenantId, resolved.tenantId),
            eq(purchaseOrder.id, orderId),
            eq(purchaseOrder.supplierId, resolved.partyId),
          ),
        )
        .for('update');
      if (!order) throw new NotFoundException({ code: ERROR_CODES.SYSTEM_NOT_FOUND, message: t('err.the-purchase-order-does-not-exist-or-is-not-au') });
      if (!['APPROVED', 'COMPLETED'].includes(order.status)) {
        throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message: t('err.only-an-approved-purchase-order-can-be-confirm') });
      }
      const [existing] = await tx
        .select()
        .from(portalRecord)
        .where(
          and(
            eq(portalRecord.tenantId, resolved.tenantId),
            eq(portalRecord.partyType, 'SUPPLIER'),
            eq(portalRecord.partyId, resolved.partyId),
            eq(portalRecord.action, 'PO_CONFIRM'),
            eq(portalRecord.orderId, orderId),
          ),
        )
        .limit(1);
      if (existing) return { ...existing, alreadyConfirmed: true };
      const [record] = await tx
        .insert(portalRecord)
        .values({
          tenantId: resolved.tenantId,
          partyType: 'SUPPLIER',
          partyId: resolved.partyId,
          action: 'PO_CONFIRM',
          orderType: 'PURCHASE_ORDER',
          orderId: order.id,
          orderNo: order.documentNo,
          remark: remark || null,
        })
        .returning();
      await this.audit.record(tx, {
        tenantId: resolved.tenantId,
        userId: resolved.partyId,
        action: 'portal.purchase_order.confirm',
        resourceType: 'purchase_order',
        resourceId: order.id,
        payload: { orderNo: order.documentNo, partyId: resolved.partyId, remark: remark || null },
        ...meta,
      });
      if (order.createdBy) {
        await pushNotification(tx, {
          tenantId: resolved.tenantId,
          userId: order.createdBy,
          type: 'PORTAL',
          title: `供应商已确认采购订单 ${order.documentNo}`,
          content: remark || null,
          link: '/purchase/orders',
        });
      }
      return { ...record, alreadyConfirmed: false };
    });
  }

  async confirmStatement(token: string, remark: string, meta: PortalRequestMeta) {
    const resolved = await this.resolve(token);
    return withTenant(this.database, resolved.tenantId, async (tx) => {
      const period = new Date().toISOString().slice(0, 7);
      const [record] = await tx
        .insert(portalRecord)
        .values({
          tenantId: resolved.tenantId,
          partyType: resolved.partyType,
          partyId: resolved.partyId,
          action: 'STATEMENT_CONFIRM',
          orderType: 'STATEMENT',
          orderNo: period,
          remark: remark || null,
        })
        .returning();
      await this.audit.record(tx, {
        tenantId: resolved.tenantId,
        userId: resolved.partyId,
        action: 'portal.statement.confirm',
        resourceType: 'statement',
        resourceId: resolved.partyId,
        payload: { period, partyType: resolved.partyType, remark: remark || null },
        ...meta,
      });
      return record;
    });
  }

  async submitFeedback(token: string, input: PortalFeedbackInput, meta: PortalRequestMeta) {
    const resolved = await this.resolve(token);
    return withTenant(this.database, resolved.tenantId, async (tx) => {
      const [record] = await tx
        .insert(portalRecord)
        .values({
          tenantId: resolved.tenantId,
          partyType: resolved.partyType,
          partyId: resolved.partyId,
          action: 'FEEDBACK',
          orderType: input.orderNo ? 'ORDER' : null,
          orderNo: input.orderNo || null,
          remark: input.content,
        })
        .returning();
      await this.audit.record(tx, {
        tenantId: resolved.tenantId,
        userId: resolved.partyId,
        action: 'portal.feedback.submit',
        resourceType: 'portal_record',
        resourceId: record.id,
        payload: { orderNo: input.orderNo || null, partyType: resolved.partyType },
        ...meta,
      });
      return record;
    });
  }
}

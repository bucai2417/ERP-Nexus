import { BadRequestException, ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { and, desc, eq, ilike, or, sql } from 'drizzle-orm';
import { ERROR_CODES, type QuotationCreateInput, type QuotationUpdateInput } from '@nexus/shared';
import { nextDocumentNo } from '../../common/document-number';
import { prepareOrderLines } from '../../common/order-lines';
import type { PageQuery } from '../../common/pagination';
import { canAccessOwner, createdByScopeCondition, resolveDataScope } from '../../common/data-scope';
import type { Database } from '../../db/client';
import { customer, material, quotation, quotationLine, salesOrder } from '../../db/schema';
import { withTenant } from '../../db/tenant-tx';
import { AuditService } from '../platform/audit.service';
import { DATABASE } from '../platform/database.token';
import { SalesOrderService } from './sales-order.service';
import { t } from '../../common/i18n';

export interface QuotationRequestMeta {
  requestId?: string | null;
  clientIp?: string | null;
}

export type QuotationQuery = PageQuery & { status?: string };

const customerJoin = and(eq(quotation.customerId, customer.id), eq(quotation.tenantId, customer.tenantId));
const quotationFields = {
  id: quotation.id,
  quotationNo: quotation.quotationNo,
  customerId: quotation.customerId,
  customerName: customer.customerName,
  businessDate: quotation.businessDate,
  validUntil: quotation.validUntil,
  currency: quotation.currency,
  status: quotation.status,
  totalAmount: quotation.totalAmount,
  taxAmount: quotation.taxAmount,
  convertedOrderId: quotation.convertedOrderId,
  version: quotation.version,
  createdAt: quotation.createdAt,
  updatedAt: quotation.updatedAt,
};

@Injectable()
export class QuotationService {
  constructor(
    @Inject(DATABASE) private readonly database: Database,
    private readonly audit: AuditService,
    private readonly salesOrders: SalesOrderService,
  ) {}

  async listQuotations(tenantId: string, query: QuotationQuery, actor?: { userId: string; orgUnitId?: string | null }) {
    return withTenant(this.database, tenantId, async (tx) => {
      const conditions = [eq(quotation.tenantId, tenantId)];
      if (query.status && query.status !== 'ALL') conditions.push(eq(quotation.status, query.status));
      if (query.keyword) {
        conditions.push(or(
          ilike(quotation.quotationNo, `%${query.keyword}%`),
          ilike(customer.customerName, `%${query.keyword}%`),
        )!);
      }
      if (actor) {
        const scope = await resolveDataScope(tx, tenantId, actor.userId, actor.orgUnitId ?? null);
        const scopeCond = createdByScopeCondition(quotation.createdBy, tenantId, scope);
        if (scopeCond) conditions.push(scopeCond);
      }
      const where = and(...conditions);
      const [countRow] = await tx
        .select({ count: sql<number>`count(*)::int` })
        .from(quotation)
        .leftJoin(customer, customerJoin)
        .where(where);
      const items = await tx
        .select(quotationFields)
        .from(quotation)
        .leftJoin(customer, customerJoin)
        .where(where)
        .orderBy(desc(quotation.createdAt), desc(quotation.id))
        .limit(query.size)
        .offset((query.page - 1) * query.size);
      return { items, total: countRow?.count ?? 0, page: query.page, size: query.size };
    });
  }

  async getQuotation(tenantId: string, id: string, actor?: { userId: string; orgUnitId?: string | null }) {
    return withTenant(this.database, tenantId, async (tx) => {
      const detail = await this.loadDetail(tx, tenantId, id);
      if (actor) {
        const scope = await resolveDataScope(tx, tenantId, actor.userId, actor.orgUnitId ?? null);
        if (!(await canAccessOwner(tx, tenantId, scope, detail.createdBy ?? null))) {
          throw new NotFoundException({ code: ERROR_CODES.SYSTEM_NOT_FOUND, message: t('err.the-quotation-does-not-exist') });
        }
      }
      return detail;
    });
  }

  async createQuotation(
    tenantId: string,
    actorId: string,
    legalEntityId: string | null,
    input: QuotationCreateInput,
    meta: QuotationRequestMeta,
  ) {
    return withTenant(this.database, tenantId, async (tx) => {
      await this.assertCustomer(tx, tenantId, input.customerId);
      this.assertDates(input.businessDate, input.validUntil || null);
      const { items, totalAmount, taxAmount } = await prepareOrderLines(tx, tenantId, input.lines);
      const quotationNo = await nextDocumentNo(tx, tenantId, 'SALES_QUOTATION', 'QT');
      const [row] = await tx
        .insert(quotation)
        .values({
          tenantId,
          legalEntityId,
          quotationNo,
          customerId: input.customerId,
          businessDate: input.businessDate,
          validUntil: input.validUntil || null,
          currency: input.currency ?? 'CNY',
          status: 'DRAFT',
          totalAmount,
          taxAmount,
          remark: input.remark || null,
          createdBy: actorId,
        })
        .returning({ id: quotation.id });
      await tx.insert(quotationLine).values(items.map((line) => ({ tenantId, quotationId: row.id, ...line })));
      await this.audit.record(tx, {
        tenantId,
        userId: actorId,
        action: 'sales.quotation.create',
        resourceType: 'sales_quotation',
        resourceId: row.id,
        payload: { quotationNo, customerId: input.customerId, totalAmount },
        ...meta,
      });
      return this.loadDetail(tx, tenantId, row.id);
    });
  }

  async updateDraft(
    tenantId: string,
    actorId: string,
    id: string,
    input: QuotationUpdateInput,
    orgUnitId: string | null,
    meta: QuotationRequestMeta,
  ) {
    return withTenant(this.database, tenantId, async (tx) => {
      const header = await this.loadHeader(tx, tenantId, id, true);
      const scope = await resolveDataScope(tx, tenantId, actorId, orgUnitId);
      if (!(await canAccessOwner(tx, tenantId, scope, header.createdBy))) {
        throw new NotFoundException({ code: ERROR_CODES.SYSTEM_NOT_FOUND, message: t('err.the-quotation-does-not-exist') });
      }
      if (header.status !== 'DRAFT') {
        throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message: t('err.only-a-draft-quotation-can-be-edited') });
      }
      if (header.version !== input.version) {
        throw new ConflictException({ code: ERROR_CODES.CONFLICT_IDEMPOTENCY, message: t('err.the-quotation-was-modified-reopen-the-detail-p') });
      }
      await this.assertCustomer(tx, tenantId, input.customerId);
      this.assertDates(input.businessDate, input.validUntil || null);
      const { items, totalAmount, taxAmount } = await prepareOrderLines(tx, tenantId, input.lines);
      await tx.update(quotation).set({
        customerId: input.customerId,
        businessDate: input.businessDate,
        validUntil: input.validUntil || null,
        currency: input.currency ?? 'CNY',
        remark: input.remark || null,
        totalAmount,
        taxAmount,
        version: sql`${quotation.version} + 1`,
        updatedAt: new Date(),
      }).where(and(eq(quotation.tenantId, tenantId), eq(quotation.id, id)));
      await tx.delete(quotationLine).where(and(eq(quotationLine.tenantId, tenantId), eq(quotationLine.quotationId, id)));
      await tx.insert(quotationLine).values(items.map((line) => ({ tenantId, quotationId: id, ...line })));
      await this.audit.record(tx, {
        tenantId,
        userId: actorId,
        action: 'sales.quotation.update',
        resourceType: 'sales_quotation',
        resourceId: id,
        payload: { quotationNo: header.quotationNo, version: header.version + 1, totalAmount, taxAmount, lineCount: items.length },
        ...meta,
      });
      return this.loadDetail(tx, tenantId, id);
    });
  }

  async sendQuotation(tenantId: string, actorId: string, id: string, orgUnitId: string | null, meta: QuotationRequestMeta) {
    return this.transition(tenantId, actorId, id, 'send', orgUnitId, meta);
  }

  async cancelQuotation(tenantId: string, actorId: string, id: string, orgUnitId: string | null, meta: QuotationRequestMeta) {
    return this.transition(tenantId, actorId, id, 'cancel', orgUnitId, meta);
  }

  async acceptQuotation(tenantId: string, actorId: string, id: string, orgUnitId: string | null, meta: QuotationRequestMeta) {
    return withTenant(this.database, tenantId, async (tx) => {
      const header = await this.loadHeader(tx, tenantId, id, true);
      requireQuotationScope(await resolveDataScope(tx, tenantId, actorId, orgUnitId), tx, tenantId, header.createdBy);
      if (!['DRAFT', 'SENT'].includes(header.status)) {
        throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message: t('err.only-a-draft-or-sent-quotation-can-be-converte') });
      }
      const lines = await tx.select().from(quotationLine)
        .where(and(eq(quotationLine.tenantId, tenantId), eq(quotationLine.quotationId, id)))
        .orderBy(quotationLine.lineNo);
      if (!lines.length) throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message: t('err.the-quotation-has-no-lines-so-it-cannot-be-con') });
      const order = await this.salesOrders.createDraft(tx, tenantId, actorId, {
        customerId: header.customerId,
        businessDate: header.businessDate,
        currency: header.currency,
        remark: `由报价单 ${header.quotationNo} 转入${header.remark ? `：${header.remark}` : ''}`.slice(0, 1000),
        lines: lines.map((line) => ({
          materialId: line.materialId,
          quantity: line.quantity,
          unitPrice: line.unitPrice,
          taxRate: line.taxRate,
          remark: line.remark ?? '',
        })),
      }, header.legalEntityId, meta);
      await tx.update(quotation).set({
        status: 'ACCEPTED',
        convertedOrderId: order.id,
        version: sql`${quotation.version} + 1`,
        updatedAt: new Date(),
      }).where(and(eq(quotation.tenantId, tenantId), eq(quotation.id, id)));
      await this.audit.record(tx, {
        tenantId,
        userId: actorId,
        action: 'sales.quotation.accept',
        resourceType: 'sales_quotation',
        resourceId: id,
        payload: { quotationNo: header.quotationNo, orderId: order.id, orderNo: order.documentNo },
        ...meta,
      });
      return this.loadDetail(tx, tenantId, id);
    });
  }

  private async transition(
    tenantId: string,
    actorId: string,
    id: string,
    action: 'send' | 'cancel',
    orgUnitId: string | null,
    meta: QuotationRequestMeta,
  ) {
    return withTenant(this.database, tenantId, async (tx) => {
      const header = await this.loadHeader(tx, tenantId, id, true);
      requireQuotationScope(await resolveDataScope(tx, tenantId, actorId, orgUnitId), tx, tenantId, header.createdBy);
      const allowed = action === 'send' ? ['DRAFT'] : ['DRAFT', 'SENT'];
      if (!allowed.includes(header.status)) {
        throw new BadRequestException({
          code: ERROR_CODES.VALIDATION_FAILED,
          message: action === 'send' ? '只有草稿报价单可以发送' : '当前报价单状态不允许取消',
        });
      }
      const status = action === 'send' ? 'SENT' : 'CANCELLED';
      await tx.update(quotation).set({
        status,
        version: sql`${quotation.version} + 1`,
        updatedAt: new Date(),
      }).where(and(eq(quotation.tenantId, tenantId), eq(quotation.id, id)));
      await this.audit.record(tx, {
        tenantId,
        userId: actorId,
        action: `sales.quotation.${action}`,
        resourceType: 'sales_quotation',
        resourceId: id,
        payload: { quotationNo: header.quotationNo, status },
        ...meta,
      });
      return this.loadDetail(tx, tenantId, id);
    });
  }

  private async assertCustomer(tx: Database, tenantId: string, customerId: string) {
    const [cust] = await tx.select({ id: customer.id }).from(customer).where(and(
      eq(customer.tenantId, tenantId), eq(customer.id, customerId), eq(customer.status, 'ACTIVE'),
    )).for('share');
    if (!cust) throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message: t('err.the-customer-does-not-exist-or-is-disabled') });
  }

  private assertDates(businessDate: string, validUntil: string | null) {
    if (validUntil && validUntil < businessDate) {
      throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message: t('err.the-quotation-validity-date-cannot-be-earlier-') });
    }
  }

  private async loadHeader(tx: Database, tenantId: string, id: string, lock = false) {
    const query = tx
      .select({
        ...quotationFields,
        tenantId: quotation.tenantId,
        legalEntityId: quotation.legalEntityId,
        remark: quotation.remark,
        createdBy: quotation.createdBy,
        version: quotation.version,
      })
      .from(quotation)
      .leftJoin(customer, customerJoin)
      .where(and(eq(quotation.tenantId, tenantId), eq(quotation.id, id)));
    const [header] = await (lock ? query.for('update', { of: quotation }) : query);
    if (!header) throw new NotFoundException({ code: ERROR_CODES.SYSTEM_NOT_FOUND, message: t('err.the-quotation-does-not-exist') });
    return header;
  }

  private async loadDetail(tx: Database, tenantId: string, id: string) {
    const header = await this.loadHeader(tx, tenantId, id);
    const lines = await tx
      .select({
        id: quotationLine.id,
        lineNo: quotationLine.lineNo,
        materialId: quotationLine.materialId,
        materialCode: material.materialCode,
        materialName: material.materialName,
        uomCode: material.uomCode,
        quantity: quotationLine.quantity,
        unitPrice: quotationLine.unitPrice,
        taxRate: quotationLine.taxRate,
        amount: quotationLine.amount,
        taxAmount: quotationLine.taxAmount,
        remark: quotationLine.remark,
      })
      .from(quotationLine)
      .leftJoin(material, and(eq(material.id, quotationLine.materialId), eq(material.tenantId, tenantId)))
      .where(and(eq(quotationLine.tenantId, tenantId), eq(quotationLine.quotationId, id)))
      .orderBy(quotationLine.lineNo);
    const convertedOrderNo = header.convertedOrderId
      ? (await tx.select({ documentNo: salesOrder.documentNo }).from(salesOrder)
          .where(and(eq(salesOrder.tenantId, tenantId), eq(salesOrder.id, header.convertedOrderId))).limit(1))[0]?.documentNo ?? null
      : null;
    return { ...header, convertedOrderNo, lines };
  }
}

async function requireQuotationScope(
  scope: Awaited<ReturnType<typeof resolveDataScope>>,
  tx: Database,
  tenantId: string,
  createdBy: string | null,
) {
  if (!(await canAccessOwner(tx, tenantId, scope, createdBy))) {
    throw new NotFoundException({ code: ERROR_CODES.SYSTEM_NOT_FOUND, message: t('err.the-quotation-does-not-exist') });
  }
}

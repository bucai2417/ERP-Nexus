import { ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { and, desc, eq, sql } from 'drizzle-orm';
import { Decimal } from 'decimal.js';
import {
  ERROR_CODES,
  REPORT_SUBSCRIPTION_TYPE_LABEL,
  type ReportSubscriptionCreateInput,
  type ReportSubscriptionType,
  type ReportSubscriptionUpdateInput,
} from '@nexus/shared';
import { isUniqueViolation } from '../../common/zod';
import type { Database } from '../../db/client';
import {
  inventoryBalance,
  invoice,
  purchaseOrder,
  reportSubscription,
  salesOrder,
  tenant,
  userAccount,
  warehouse,
} from '../../db/schema';
import { withTenant } from '../../db/tenant-tx';
import { AuditService } from '../platform/audit.service';
import { pushNotification } from '../platform/notification-sink';
import { DATABASE } from '../platform/database.token';
import { t } from '../../common/i18n';

export interface SubscriptionRequestMeta {
  requestId?: string | null;
  clientIp?: string | null;
}

type Subscription = typeof reportSubscription.$inferSelect;

function invalid(): never {
  throw new NotFoundException({ code: ERROR_CODES.SYSTEM_NOT_FOUND, message: t('err.the-report-subscription-does-not-exist') });
}

@Injectable()
export class SubscriptionService {
  constructor(
    @Inject(DATABASE) private readonly database: Database,
    private readonly audit: AuditService,
  ) {}

  async list(tenantId: string) {
    return withTenant(this.database, tenantId, async (tx) => {
      const items = await tx
        .select({
          id: reportSubscription.id,
          tenantId: reportSubscription.tenantId,
          name: reportSubscription.name,
          reportType: reportSubscription.reportType,
          intervalMinutes: reportSubscription.intervalMinutes,
          enabled: reportSubscription.enabled,
          lastRunAt: reportSubscription.lastRunAt,
          createdBy: reportSubscription.createdBy,
          createdByName: userAccount.displayName,
          createdAt: reportSubscription.createdAt,
          updatedAt: reportSubscription.updatedAt,
        })
        .from(reportSubscription)
        .leftJoin(userAccount, eq(userAccount.id, reportSubscription.createdBy))
        .where(eq(reportSubscription.tenantId, tenantId))
        .orderBy(desc(reportSubscription.createdAt));
      return { items };
    });
  }

  async create(tenantId: string, actorId: string, input: ReportSubscriptionCreateInput, meta: SubscriptionRequestMeta) {
    return withTenant(this.database, tenantId, async (tx) => {
      const [row] = await tx
        .insert(reportSubscription)
        .values({
          tenantId,
          name: input.name,
          reportType: input.reportType,
          intervalMinutes: input.intervalMinutes ?? 1440,
          enabled: input.enabled ?? true,
          createdBy: actorId,
        })
        .returning()
        .catch((error: unknown) => {
          if (isUniqueViolation(error)) {
            throw new ConflictException({ code: ERROR_CODES.CONFLICT_DUPLICATE, message: t('err.a-report-subscription-with-the-same-name-alrea') });
          }
          throw error;
        });
      await this.audit.record(tx, {
        tenantId,
        userId: actorId,
        action: 'report.subscription.create',
        resourceType: 'report_subscription',
        resourceId: row.id,
        payload: { name: row.name, reportType: row.reportType, intervalMinutes: row.intervalMinutes },
        ...meta,
      });
      return row;
    });
  }

  async update(tenantId: string, actorId: string, id: string, input: ReportSubscriptionUpdateInput, meta: SubscriptionRequestMeta) {
    return withTenant(this.database, tenantId, async (tx) => {
      const [row] = await tx
        .update(reportSubscription)
        .set({
          ...(input.name !== undefined ? { name: input.name } : {}),
          ...(input.intervalMinutes !== undefined ? { intervalMinutes: input.intervalMinutes } : {}),
          ...(input.enabled !== undefined ? { enabled: input.enabled } : {}),
          updatedAt: new Date(),
        })
        .where(and(eq(reportSubscription.tenantId, tenantId), eq(reportSubscription.id, id)))
        .returning()
        .catch((error: unknown) => {
          if (isUniqueViolation(error)) {
            throw new ConflictException({ code: ERROR_CODES.CONFLICT_DUPLICATE, message: t('err.a-report-subscription-with-the-same-name-alrea') });
          }
          throw error;
        });
      if (!row) invalid();
      await this.audit.record(tx, {
        tenantId,
        userId: actorId,
        action: 'report.subscription.update',
        resourceType: 'report_subscription',
        resourceId: id,
        payload: { name: row.name, intervalMinutes: row.intervalMinutes, enabled: row.enabled },
        ...meta,
      });
      return row;
    });
  }

  async remove(tenantId: string, actorId: string, id: string, meta: SubscriptionRequestMeta) {
    return withTenant(this.database, tenantId, async (tx) => {
      const [row] = await tx
        .delete(reportSubscription)
        .where(and(eq(reportSubscription.tenantId, tenantId), eq(reportSubscription.id, id)))
        .returning();
      if (!row) invalid();
      await this.audit.record(tx, {
        tenantId,
        userId: actorId,
        action: 'report.subscription.delete',
        resourceType: 'report_subscription',
        resourceId: id,
        payload: { name: row.name },
        ...meta,
      });
      return { ok: true as const };
    });
  }

  /** 手动触发某个订阅：立即生成摘要并发送站内通知。 */
  async runById(tenantId: string, actorId: string, id: string) {
    return withTenant(this.database, tenantId, async (tx) => {
      const [sub] = await tx
        .select()
        .from(reportSubscription)
        .where(and(eq(reportSubscription.tenantId, tenantId), eq(reportSubscription.id, id)))
        .limit(1);
      if (!sub) invalid();
      const sent = await this.deliver(tx, tenantId, sub, actorId);
      await tx.update(reportSubscription).set({ lastRunAt: new Date(), updatedAt: new Date() }).where(eq(reportSubscription.id, id));
      return sent;
    });
  }

  /** 调度任务入口：遍历租户，执行到期（启用且距上次运行超过周期）的订阅。 */
  async runDue(): Promise<{ tenants: number; ran: number; skipped: number }> {
    const tenants = await this.database.select({ id: tenant.id }).from(tenant);
    let ran = 0;
    let skipped = 0;
    const now = Date.now();
    for (const t of tenants) {
      await withTenant(this.database, t.id, async (tx) => {
        const subs = await tx
          .select()
          .from(reportSubscription)
          .where(and(eq(reportSubscription.tenantId, t.id), eq(reportSubscription.enabled, true)));
        for (const sub of subs) {
          const due = !sub.lastRunAt || now - sub.lastRunAt.getTime() >= sub.intervalMinutes * 60 * 1000;
          if (!due) {
            skipped += 1;
            continue;
          }
          await this.deliver(tx, t.id, sub, null);
          await tx.update(reportSubscription).set({ lastRunAt: new Date() }).where(eq(reportSubscription.id, sub.id));
          ran += 1;
        }
      });
    }
    return { tenants: tenants.length, ran, skipped };
  }

  private async deliver(tx: Database, tenantId: string, sub: Subscription, actorId: string | null) {
    const month = new Date().toISOString().slice(0, 7);
    const type = sub.reportType as ReportSubscriptionType;
    const content = await this.buildContent(tx, tenantId, type, month);
    const title = `【报表订阅】${REPORT_SUBSCRIPTION_TYPE_LABEL[type] ?? type} · ${month}`;
    if (sub.createdBy) {
      await pushNotification(tx, {
        tenantId,
        userId: sub.createdBy,
        type: 'REPORT_SUBSCRIPTION',
        title,
        content,
        link: '/reports',
      });
    }
    await this.audit.record(tx, {
      tenantId,
      userId: actorId,
      action: 'report.subscription.run',
      resourceType: 'report_subscription',
      resourceId: sub.id,
      payload: { name: sub.name, reportType: sub.reportType },
    });
    return { ok: true as const, title, content, sentAt: new Date().toISOString() };
  }

  private async buildContent(tx: Database, tenantId: string, type: ReportSubscriptionType, month: string): Promise<string> {
    if (type === 'SALES_SUMMARY') {
      const orders = await tx
        .select({ status: salesOrder.status, totalAmount: salesOrder.totalAmount, businessDate: salesOrder.businessDate })
        .from(salesOrder)
        .where(eq(salesOrder.tenantId, tenantId));
      let draft = 0;
      let pending = 0;
      let approved = 0;
      let monthTotal = new Decimal(0);
      for (const o of orders) {
        if (o.status === 'DRAFT') draft += 1;
        else if (o.status === 'PENDING_APPROVAL') pending += 1;
        else if (o.status === 'APPROVED' || o.status === 'COMPLETED') {
          approved += 1;
          if (o.businessDate.slice(0, 7) === month) monthTotal = monthTotal.plus(o.totalAmount);
        }
      }
      return `销售订单共 ${orders.length} 张：草稿 ${draft}、审批中 ${pending}、已批准/完成 ${approved}；${month} 月已批准/完成销售额（未税）${monthTotal.toFixed(2)} CNY。`;
    }
    if (type === 'PURCHASE_SUMMARY') {
      const orders = await tx
        .select({ status: purchaseOrder.status, totalAmount: purchaseOrder.totalAmount, businessDate: purchaseOrder.businessDate })
        .from(purchaseOrder)
        .where(eq(purchaseOrder.tenantId, tenantId));
      let draft = 0;
      let pending = 0;
      let approved = 0;
      let monthTotal = new Decimal(0);
      for (const o of orders) {
        if (o.status === 'DRAFT') draft += 1;
        else if (o.status === 'PENDING_APPROVAL') pending += 1;
        else if (o.status === 'APPROVED' || o.status === 'COMPLETED') {
          approved += 1;
          if (o.businessDate.slice(0, 7) === month) monthTotal = monthTotal.plus(o.totalAmount);
        }
      }
      return `采购订单共 ${orders.length} 张：草稿 ${draft}、审批中 ${pending}、已批准/完成 ${approved}；${month} 月已批准/完成采购额（未税）${monthTotal.toFixed(2)} CNY。`;
    }
    if (type === 'INVENTORY_SUMMARY') {
      const [wh] = await tx.select({ count: sql<number>`count(*)::int` }).from(warehouse).where(eq(warehouse.tenantId, tenantId));
      const [bal] = await tx.select({ count: sql<number>`count(*)::int` }).from(inventoryBalance).where(eq(inventoryBalance.tenantId, tenantId));
      const [low] = await tx
        .select({ count: sql<number>`count(*)::int` })
        .from(inventoryBalance)
        .where(and(eq(inventoryBalance.tenantId, tenantId), sql`${inventoryBalance.qty} <= ${inventoryBalance.reservedQty}`));
      return `仓库 ${wh.count} 个、库存结存记录 ${bal.count} 条、低库存预警（可用量 ≤ 0）${low.count} 条。`;
    }
    const invoices = await tx
      .select({ invoiceType: invoice.invoiceType, taxAmount: invoice.taxAmount })
      .from(invoice)
      .where(and(eq(invoice.tenantId, tenantId), eq(invoice.status, 'ISSUED')));
    let output = new Decimal(0);
    let input = new Decimal(0);
    for (const row of invoices) {
      if (row.invoiceType === 'SALES') output = output.plus(row.taxAmount);
      else input = input.plus(row.taxAmount);
    }
    const net = output.minus(input);
    return `已开具发票 ${invoices.length} 张：销项税额 ${output.toFixed(2)}、进项税额 ${input.toFixed(2)}；${net.gte(0) ? `应纳增值税 ${net.toFixed(2)}` : `期末留抵 ${net.abs().toFixed(2)}`}。`;
  }
}

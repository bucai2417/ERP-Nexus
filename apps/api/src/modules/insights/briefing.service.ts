import { Inject, Injectable } from '@nestjs/common';
import { and, eq, inArray, sql } from 'drizzle-orm';
import { Decimal } from 'decimal.js';
import { PERMISSIONS as P, type BriefingMetric, type BriefingPoint, type BusinessBriefing } from '@nexus/shared';
import type { Database } from '../../db/client';
import { financePayment, invoice, tenant, userTenantMembership, workflowTask } from '../../db/schema';
import { withTenant } from '../../db/tenant-tx';
import { resolvePermissions } from '../identity/access';
import { collectAlerts } from '../alerts/alerts.service';
import { orderMetric } from '../ai/metrics';
import { DATABASE } from '../platform/database.token';
import { pushNotification } from '../platform/notification-sink';
import { t } from '../../common/i18n';

interface Actor {
  tenantId: string;
  userId: string;
  permissions: string[];
  legalEntityId: string | null;
}

const Money = Decimal.clone({ precision: 40 });
const clean = (v: string) => v.replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, '');

function monthOf(month: string, offset: number) {
  const date = new Date(`${month}-01T00:00:00Z`);
  date.setUTCMonth(date.getUTCMonth() + offset);
  return date.toISOString().slice(0, 7);
}

/** 环比变化率（%）；上一期为 0 时无法定义，返回 null。 */
function changeRate(current: Decimal, previous: Decimal | null): string | null {
  if (previous === null || previous.isZero()) return null;
  return current.minus(previous).div(previous.abs()).mul(100).toDecimalPlaces(1).toFixed(1);
}

function metric(label: string, unit: string, current: Decimal, previous: Decimal | null): BriefingMetric {
  return {
    label,
    unit,
    current: clean(current.toFixed(6)),
    previous: previous === null ? null : clean(previous.toFixed(6)),
    changeRate: changeRate(current, previous),
  };
}

/**
 * 经营简报：按需计算的只读快照（本月 vs 上月：销售/采购/开票/回款），叠加预警与待办。
 * 订单口径与报表中心一致（已批准/完成、未税、按业务日期）；每项仅在用户有对应权限时纳入。
 */
@Injectable()
export class BriefingService {
  constructor(@Inject(DATABASE) private readonly database: Database) {}

  async build(actor: Actor): Promise<BusinessBriefing> {
    return withTenant(this.database, actor.tenantId, async (tx) => {
      const can = (code: string) => actor.permissions.includes(code);
      const period = (await orderMetric(tx, actor, 'sales')).month;
      const previousPeriod = monthOf(period, -1);
      const metrics: BriefingMetric[] = [];
      const highlights: BriefingPoint[] = [];
      const risks: BriefingPoint[] = [];

      const sumMonth = (amounts: { month: string; currency: string; total: string }[], month: string) =>
        amounts.filter((r) => r.month === month).reduce((acc, r) => acc.plus(r.total), new Money(0));
      const hasMonth = (amounts: { month: string }[], month: string) => amounts.some((r) => r.month === month);

      if (can(P.SALES_ORDER_VIEW)) {
        const m = await orderMetric(tx, actor, 'sales');
        const current = sumMonth(m.amounts, period);
        const previous = hasMonth(m.amounts, previousPeriod) ? sumMonth(m.amounts, previousPeriod) : null;
        metrics.push(metric(t('briefing.metric.sales'), 'CNY', current, previous));
        const rate = changeRate(current, previous);
        if (rate !== null) {
          const value = Number(rate);
          if (value >= 20) highlights.push({ severity: 'INFO', title: t('briefing.highlight.salesUp'), detail: t('briefing.highlight.salesUpDetail', { period, previous: previousPeriod, rate }), link: '/reports' });
          else if (value <= -20) risks.push({ severity: 'WARNING', title: t('briefing.risk.salesDown'), detail: t('briefing.risk.salesDownDetail', { period, previous: previousPeriod, rate: Math.abs(value) }), link: '/reports' });
        }
      }
      if (can(P.PURCHASE_ORDER_VIEW)) {
        const m = await orderMetric(tx, actor, 'purchase');
        metrics.push(metric(t('briefing.metric.purchase'), 'CNY', sumMonth(m.amounts, period), hasMonth(m.amounts, previousPeriod) ? sumMonth(m.amounts, previousPeriod) : null));
      }
      if (can(P.FINANCE_INVOICE_VIEW)) {
        const legal = actor.legalEntityId ? eq(invoice.legalEntityId, actor.legalEntityId) : sql`${invoice.legalEntityId} is null`;
        const run = async (month: string) => {
          const [row] = await tx.select({ total: sql<string>`coalesce(sum(${invoice.totalAmount}), 0)::text` })
            .from(invoice)
            .where(and(eq(invoice.tenantId, actor.tenantId), legal, eq(invoice.status, 'ISSUED'), sql`to_char(${invoice.invoiceDate}, 'YYYY-MM') = ${month}`));
          return new Money(row?.total ?? '0');
        };
        const [current, previous] = await Promise.all([run(period), run(previousPeriod)]);
        metrics.push(metric(t('briefing.metric.invoice'), 'CNY', current, previous));
      }
      if (can(P.FINANCE_PAYMENT_VIEW)) {
        const legal = actor.legalEntityId ? eq(financePayment.legalEntityId, actor.legalEntityId) : sql`${financePayment.legalEntityId} is null`;
        const run = async (month: string) => {
          const [row] = await tx.select({ total: sql<string>`coalesce(sum(${financePayment.amount}), 0)::text` })
            .from(financePayment)
            .where(and(eq(financePayment.tenantId, actor.tenantId), legal, eq(financePayment.status, 'APPROVED'), sql`to_char(${financePayment.paymentDate}, 'YYYY-MM') = ${month}`));
          return new Money(row?.total ?? '0');
        };
        const [current, previous] = await Promise.all([run(period), run(previousPeriod)]);
        metrics.push(metric(t('briefing.metric.payment'), 'CNY', current, previous));
      }

      const todos: BriefingPoint[] = [];
      if (can(P.WORKFLOW_TASK_APPROVE)) {
        const [pending] = await tx.select({ n: sql<number>`count(*)::int` }).from(workflowTask)
          .where(and(eq(workflowTask.tenantId, actor.tenantId), eq(workflowTask.assigneeId, actor.userId), eq(workflowTask.status, 'PENDING')));
        if (pending.n) todos.push({ severity: 'INFO', title: t('briefing.todo.approval', { count: pending.n }), detail: t('briefing.todo.approvalDetail'), link: '/workflow' });
      }

      if (can(P.ALERT_VIEW)) {
        const alerts = await collectAlerts(tx, actor.tenantId);
        for (const item of alerts.items.filter((a) => a.severity !== 'INFO').slice(0, 8)) {
          risks.push({ severity: item.severity, title: item.title, detail: item.detail, link: item.link });
        }
      }

      const summary = this.summarize(period, metrics, highlights, risks, todos);
      return { generatedAt: new Date().toISOString(), period, metrics, highlights, risks, todos, summary };
    });
  }

  private summarize(period: string, metrics: BriefingMetric[], highlights: BriefingPoint[], risks: BriefingPoint[], todos: BriefingPoint[]) {
    if (!metrics.length) return t('briefing.noPermission');
    const parts = [t('briefing.summary.title', { period })];
    for (const m of metrics) {
      const trend = m.changeRate === null ? (m.previous === null ? t('briefing.trend.noData') : t('briefing.trend.zero')) : `${Number(m.changeRate) >= 0 ? '↑' : '↓'} ${Math.abs(Number(m.changeRate))}%`;
      parts.push(`${m.label} ${m.current} ${m.unit}（${trend}）`);
    }
    if (highlights.length) parts.push(t('briefing.summary.highlights', { items: highlights.map((h) => h.title).join(t('briefing.summary.listSep')) }));
    if (risks.length) parts.push(t('briefing.summary.risks', { count: risks.length, items: risks.slice(0, 3).map((r) => r.title).join(t('briefing.summary.listSep')), more: risks.length > 3 ? t('briefing.summary.risksMore') : '' }));
    if (todos.length) parts.push(t('briefing.summary.todos', { items: todos.map((item) => item.title).join(t('briefing.summary.listSep')) }));
    return parts.join(t('briefing.summary.sep')).slice(0, 900);
  }

  /** 调度任务入口：为每个租户中有报表权限的成员推送简报通知（复用通知中心与消息通道）。 */
  async pushDailyBriefings() {
    const tenants = await this.database.select({ id: tenant.id }).from(tenant);
    let notified = 0;
    for (const tenantRow of tenants) {
      const members = await this.database.select({ userId: userTenantMembership.userId, legalEntityId: userTenantMembership.defaultLegalEntityId })
        .from(userTenantMembership)
        .where(and(eq(userTenantMembership.tenantId, tenantRow.id), eq(userTenantMembership.membershipStatus, 'ACTIVE')));
      for (const member of members) {
        const actor = await withTenant(this.database, tenantRow.id, async (tx) => {
          const resolved = await resolvePermissions(tx, tenantRow.id, member.userId);
          return resolved ? { tenantId: tenantRow.id, userId: member.userId, permissions: resolved.permissions, legalEntityId: member.legalEntityId } : null;
        });
        if (!actor || !actor.permissions.includes(P.REPORT_DASHBOARD_VIEW)) continue;
        const briefing = await this.build(actor);
        await withTenant(this.database, tenantRow.id, (tx) => pushNotification(tx, {
          tenantId: tenantRow.id,
          userId: member.userId,
          type: 'BRIEFING',
          title: t('briefing.notificationTitle', { period: briefing.period }),
          content: briefing.summary,
          link: '/',
        }));
        notified += 1;
      }
    }
    return { tenants: tenants.length, notified };
  }
}

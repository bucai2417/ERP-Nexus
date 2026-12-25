import { and, eq, gte, inArray, isNull, lte, sql } from 'drizzle-orm';
import { Decimal } from 'decimal.js';
import { type AgentMetric, type AgentTool, type OrderMetric, PERMISSIONS as P } from '@nexus/shared';
import type { Database } from '../../db/client';
import { customer, inventoryBalance, material, purchaseOrder, salesOrder, supplier, tenant, workflowInstance, workflowTask } from '../../db/schema';
import { collectAlerts } from '../alerts/alerts.service';
import { searchKnowledge } from './knowledge.service';
import { t } from '../../common/i18n';

export type Principal = { tenantId: string; userId: string; permissions: string[]; legalEntityId: string | null };
export const reader = 'nexus-insights-v1';
export const toolRights: Record<Exclude<AgentTool, 'draft'>, string[]> = {
  tasks: [P.WORKFLOW_TASK_APPROVE], sales: [P.SALES_ORDER_VIEW], purchase: [P.PURCHASE_ORDER_VIEW],
  stock: [P.INVENTORY_STOCK_VIEW], catalog: [P.MASTERDATA_CUSTOMER_VIEW, P.MASTERDATA_SUPPLIER_VIEW, P.MASTERDATA_MATERIAL_VIEW],
  forecast: [P.SALES_ORDER_VIEW], briefing: [P.REPORT_DASHBOARD_VIEW], risks: [P.ALERT_VIEW], knowledge: [],
};
export const draftRights = (kind: 'sales' | 'purchase') => [P.MASTERDATA_MATERIAL_VIEW, ...(kind === 'sales'
  ? [P.SALES_ORDER_VIEW, P.SALES_ORDER_CREATE, P.MASTERDATA_CUSTOMER_VIEW]
  : [P.PURCHASE_ORDER_VIEW, P.PURCHASE_ORDER_CREATE, P.MASTERDATA_SUPPLIER_VIEW])];
export function has(actor: Principal, permissions: string[]) {
  return permissions.every(code => actor.permissions.includes(code));
}
export async function businessDate(tx: Database, tenantId: string) {
  const [row] = await tx.select({ today: sql<string>`to_char(current_timestamp at time zone ${tenant.timezone}, 'YYYY-MM-DD')` }).from(tenant).where(eq(tenant.id, tenantId));
  return row.today;
}
export function monthOf(today: string, offset: number) {
  const date = new Date(`${today.slice(0, 7)}-01T00:00:00Z`);
  date.setUTCMonth(date.getUTCMonth() + offset);
  return date.toISOString().slice(0, 7);
}
export async function orderMetric(tx: Database, actor: Principal, kind: 'sales' | 'purchase'): Promise<OrderMetric> {
  const table = kind === 'sales' ? salesOrder : purchaseOrder;
  const scope = and(eq(table.tenantId, actor.tenantId), actor.legalEntityId ? eq(table.legalEntityId, actor.legalEntityId) : isNull(table.legalEntityId));
  const date = await businessDate(tx, actor.tenantId);
  const [stats] = await tx.select({
    count: sql<number>`count(*)::int`, drafts: sql<number>`count(*) filter (where ${table.status} = 'DRAFT')::int`,
    pending: sql<number>`count(*) filter (where ${table.status} = 'PENDING_APPROVAL')::int`,
    approved: sql<number>`count(*) filter (where ${table.status} in ('APPROVED','COMPLETED'))::int`,
  }).from(table).where(scope);
  const month = sql<string>`to_char(${table.businessDate}, 'YYYY-MM')`;
  const amounts = await tx.select({ month, currency: table.currency, total: sql<string>`sum(${table.totalAmount})::text` })
    .from(table).where(and(scope, inArray(table.status, ['APPROVED','COMPLETED']), gte(table.businessDate, `${monthOf(date,-5)}-01`), lte(table.businessDate, date)))
    .groupBy(month, table.currency).orderBy(month, table.currency);
  return { ...stats, month: date.slice(0,7), amounts };
}
const clean = (v: string) => v.replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, '');
const row = (label: string, value: string | number) => ({ label, value: String(value) });
const guide = [
  { words: /审批|待办|撤回|approval|approve|withdraw/i, titleKey: 'ai.guide.approval.title', bodyKey: 'ai.guide.approval.body', href: '/workflow' },
  { words: /库存|入库|出库|仓库|stock|inventory|inbound|outbound|warehouse/i, titleKey: 'ai.guide.inventory.title', bodyKey: 'ai.guide.inventory.body', href: '/inventory' },
  { words: /采购|供应商|purchase|procure|supplier/i, titleKey: 'ai.guide.purchase.title', bodyKey: 'ai.guide.purchase.body', href: '/purchase/orders' },
  { words: /销售|下单|客户|sales|sell|order|customer/i, titleKey: 'ai.guide.sales.title', bodyKey: 'ai.guide.sales.body', href: '/sales/orders' },
];

export async function queryMetric(tx: Database, actor: Principal, tool: Exclude<AgentTool, 'draft'>, question: string): Promise<AgentMetric> {
  if (tool === 'briefing') {
    const sales = await orderMetric(tx, actor, 'sales');
    const Money = Decimal.clone({ precision: 40 });
    const sumOf = (month: string) => sales.amounts.filter(r => r.month === month).reduce((acc, r) => acc.plus(r.total), new Money(0));
    const cur = sumOf(sales.month), prev = sumOf(monthOf(sales.month, -1));
    const rate = prev.isZero() ? null : cur.minus(prev).div(prev.abs()).mul(100).toDecimalPlaces(1).toFixed(1);
    const purchase = await orderMetric(tx, actor, 'purchase');
    return { tool, label: t('ai.metric.briefing.label', { month: sales.month }), source: t('ai.metric.briefing.source'), href: '/', rows: [
      row(t('ai.metric.briefing.row.sales'), clean(cur.toFixed(6))), row(t('ai.metric.briefing.row.prevSales'), clean(prev.toFixed(6))), row(t('ai.metric.briefing.row.salesRate'), rate === null ? t('ai.metric.briefing.row.noPrev') : `${rate}%`),
      row(t('ai.metric.briefing.row.purchase'), clean(purchase.amounts.filter(r => r.month === purchase.month).reduce((a, r) => a.plus(r.total), new Money(0)).toFixed(6))),
      row(t('ai.metric.briefing.row.pendingOrders'), sales.pending + purchase.pending), row(t('ai.metric.briefing.row.myTasks'), (await tx.select({ n: sql<number>`count(*)::int` }).from(workflowTask).where(and(
        eq(workflowTask.tenantId, actor.tenantId), eq(workflowTask.assigneeId, actor.userId), eq(workflowTask.status,'PENDING'))))[0].n),
    ], note: rate === null ? t('ai.metric.briefing.note.noPrev') : Number(rate) < -20 ? t('ai.metric.briefing.note.drop', { rate: Math.abs(Number(rate)) }) : t('ai.metric.briefing.note.normal') };
  }
  if (tool === 'risks') {
    const alerts = await collectAlerts(tx, actor.tenantId);
    const top = alerts.items.filter(a => a.severity !== 'INFO').slice(0, 8);
    return { tool, label: t('ai.metric.risks.label'), source: t('ai.metric.risks.source'), href: '/alerts', rows: top.map(a => row(a.typeLabel, a.title)),
      note: alerts.total ? t('ai.metric.risks.note', { total: alerts.total, critical: alerts.counts.critical }) : t('ai.metric.risks.note.none') };
  }
  if (tool === 'knowledge') {
    const hits = await searchKnowledge(tx, actor.tenantId, question || t('ai.metric.knowledge.label'), 3);
    if (!hits.length) {
      const article = guide.find(item => item.words.test(question));
      return { tool, label: article ? t(article.titleKey) : t('ai.metric.knowledge.label'), source: t('ai.metric.knowledge.source'), href: article?.href ?? '/', rows: [],
        note: article ? t(article.bodyKey) : t('ai.metric.knowledge.note') };
    }
    return {
      tool, label: t('ai.metric.knowledge.label'), source: t('ai.metric.knowledge.source'), href: '/ai',
      rows: hits.map(h => row(`${h.title} · ${h.category}`, `${h.content.slice(0, 80)}${h.content.length > 80 ? '…' : ''}`)),
      note: t('ai.metric.knowledge.hits', { total: hits.length }),
    };
  }
  if (tool === 'tasks') {
    const [pending] = await tx.select({ count: sql<number>`count(*)::int` }).from(workflowTask).where(and(
      eq(workflowTask.tenantId, actor.tenantId), eq(workflowTask.assigneeId, actor.userId), eq(workflowTask.status,'PENDING')));
    const [mine] = await tx.select({ count: sql<number>`count(*)::int` }).from(workflowInstance).where(and(
      eq(workflowInstance.tenantId, actor.tenantId), eq(workflowInstance.initiatorId, actor.userId), eq(workflowInstance.status,'RUNNING')));
    return { tool, label: t('ai.metric.tasks.label'), source: t('ai.metric.tasks.source'), href: '/workflow', rows: [row(t('ai.metric.tasks.row.pending'),pending.count), row(t('ai.metric.tasks.row.mine'),mine.count)],
      note: pending.count ? t('ai.metric.tasks.note.has') : t('ai.metric.tasks.note.none') };
  }
  if (tool === 'catalog') {
    const rows = [];
    for (const [table, label] of [[customer, t('ai.metric.catalog.row.customer')], [supplier, t('ai.metric.catalog.row.supplier')], [material, t('ai.metric.catalog.row.material')]] as const) {
      const [result] = await tx.select({ count: sql<number>`count(*)::int` }).from(table).where(and(eq(table.tenantId, actor.tenantId), eq(table.status,'ACTIVE')));
      rows.push(row(label, result.count));
    }
    return { tool, label: t('ai.metric.catalog.label'), source: t('ai.metric.catalog.source'), href: '/masterdata', rows, note: t('ai.metric.catalog.note') };
  }
  if (tool === 'stock') {
    const units = await tx.select({ unit: material.uomCode, qty: sql<string>`sum(${inventoryBalance.qty} - ${inventoryBalance.reservedQty})::text` })
      .from(inventoryBalance).innerJoin(material, and(eq(material.tenantId, actor.tenantId), eq(inventoryBalance.materialId, material.id)))
      .where(eq(inventoryBalance.tenantId, actor.tenantId)).groupBy(material.uomCode).orderBy(material.uomCode).limit(12);
    const [empty] = await tx.select({ n: sql<number>`count(*)::int` }).from(inventoryBalance)
      .where(and(eq(inventoryBalance.tenantId, actor.tenantId), sql`${inventoryBalance.qty} <= ${inventoryBalance.reservedQty}`));
    return { tool, label: t('ai.metric.stock.label'), source: t('ai.metric.stock.source'), href: '/inventory',
      rows: [...units.map(u => row(u.unit, clean(u.qty))), row(t('ai.metric.stock.row.empty'), empty.n)],
      note: !units.length ? t('ai.metric.stock.note.none') : t('ai.metric.stock.note.has') + (empty.n ? t('ai.metric.stock.note.emptyHint') : '') };
  }
  const kind = tool === 'purchase' ? 'purchase' : 'sales';
  const stats = await orderMetric(tx, actor, kind);
  const label = t(kind === 'sales' ? 'ai.metric.order.kind.sales' : 'ai.metric.order.kind.purchase');
  const href = `/${kind}/orders`;
  const source = t('ai.metric.order.source', { kind: label });
  if (tool === 'forecast') {
    const rows = [];
    const Money = Decimal.clone({ precision: 40 });
    for (const currency of new Set(stats.amounts.map(r => r.currency))) {
      const previous = [-1,-2,-3].map(n => stats.amounts.find(r => r.currency === currency && r.month === monthOf(stats.month, n)));
      if (previous.every(r => r !== undefined)) rows.push(row(currency, previous.reduce((sum,r) => sum.plus(r!.total), new Money(0)).div(3).toFixed(6)));
    }
    return { tool, label: t('ai.metric.forecast.label', { month: stats.month }), source, href, rows, note: rows.length
      ? t('ai.metric.forecast.note.has') : t('ai.metric.forecast.note.none') };
  }
  const month = /上月|上个月|last month|previous month/i.test(question) ? monthOf(stats.month, -1) : stats.month;
  const values = stats.amounts.filter(r => r.month === month);
  return { tool, label: t('ai.metric.overview.label', { kind: label }), source, href,
    rows: [row(t('ai.metric.overview.row.all'), stats.count), row(t('ai.metric.overview.row.draft'),stats.drafts), row(t('ai.metric.overview.row.pending'),stats.pending), row(t('ai.metric.overview.row.approved'),stats.approved), ...values.map(v => row(`${month} · ${v.currency}`, clean(v.total)))],
    note: t('ai.metric.overview.note.counts') + (values.length ? t('ai.metric.overview.note.amounts') : t('ai.metric.overview.note.noAmounts', { month })) + (stats.pending ? t('ai.metric.overview.note.followUp') : '') };
}

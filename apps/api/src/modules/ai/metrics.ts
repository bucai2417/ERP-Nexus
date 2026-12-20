import { and, eq, gte, inArray, isNull, lte, sql } from 'drizzle-orm';
import { Decimal } from 'decimal.js';
import { type AgentMetric, type AgentTool, type OrderMetric, PERMISSIONS as P } from '@nexus/shared';
import type { Database } from '../../db/client';
import { customer, inventoryBalance, material, purchaseOrder, salesOrder, supplier, tenant, workflowInstance, workflowTask } from '../../db/schema';
import { collectAlerts } from '../alerts/alerts.service';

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
  { words: /审批|待办|撤回/, title: '如何提交审批', body: '在审批中心发布对应业务类型的流程，选择有审批权限且不是提交人的处理人。订单从订单详情提交；审批中，发起人可在“我发起的”撤回。', href: '/workflow' },
  { words: /库存|入库|出库|仓库/, title: '如何出入库', body: '先创建仓库和非跟踪物料，再进入库存管理选择入库或出库。出库受可用量限制；订单审批不会自动变动库存。', href: '/inventory' },
  { words: /采购|供应商/, title: '如何采购', body: '在主数据中心维护供应商和物料，然后创建采购订单。可输入“起草采购订单 供应商编码 物料编码 数量”。确认草稿不会自动提交审批。', href: '/purchase/orders' },
  { words: /销售|下单|客户/, title: '如何销售', body: '在主数据中心维护客户和物料，再创建销售订单。也可输入“起草销售订单 客户编码 物料编码 数量”。确认后请核对并手动提交审批。', href: '/sales/orders' },
];

export async function queryMetric(tx: Database, actor: Principal, tool: Exclude<AgentTool, 'draft'>, question: string): Promise<AgentMetric> {
  if (tool === 'briefing') {
    const sales = await orderMetric(tx, actor, 'sales');
    const Money = Decimal.clone({ precision: 40 });
    const sumOf = (month: string) => sales.amounts.filter(r => r.month === month).reduce((acc, r) => acc.plus(r.total), new Money(0));
    const cur = sumOf(sales.month), prev = sumOf(monthOf(sales.month, -1));
    const rate = prev.isZero() ? null : cur.minus(prev).div(prev.abs()).mul(100).toDecimalPlaces(1).toFixed(1);
    const purchase = await orderMetric(tx, actor, 'purchase');
    return { tool, label: `${sales.month} 经营简报`, source: '销售/采购订单 · 已批准或完成 · 未税', href: '/', rows: [
      row('本月销售额', clean(cur.toFixed(6))), row('上月销售额', clean(prev.toFixed(6))), row('销售额环比', rate === null ? '上月无数据' : `${rate}%`),
      row('本月采购额', clean(purchase.amounts.filter(r => r.month === purchase.month).reduce((a, r) => a.plus(r.total), new Money(0)).toFixed(6))),
      row('审批中订单', sales.pending + purchase.pending), row('待我审批', (await tx.select({ n: sql<number>`count(*)::int` }).from(workflowTask).where(and(
        eq(workflowTask.tenantId, actor.tenantId), eq(workflowTask.assigneeId, actor.userId), eq(workflowTask.status,'PENDING'))))[0].n),
    ], note: rate === null ? '上月没有有效销售，暂无法计算环比。' : Number(rate) < -20 ? `销售额环比下降 ${Math.abs(Number(rate))}%，建议核查订单与客户。` : '环比按上月有效订单金额计算，仅作参考。' };
  }
  if (tool === 'risks') {
    const alerts = await collectAlerts(tx, actor.tenantId);
    const top = alerts.items.filter(a => a.severity !== 'INFO').slice(0, 8);
    return { tool, label: '经营风险', source: '预警中心实时计算', href: '/alerts', rows: top.map(a => row(a.typeLabel, a.title)),
      note: alerts.total ? `共 ${alerts.total} 条预警，其中严重 ${alerts.counts.critical} 条。` : '当前没有预警。' };
  }
  if (tool === 'knowledge') {
    const article = guide.find(item => item.words.test(question));
    return { tool, label: article?.title ?? '操作指南', source: '本地操作手册 v1', href: article?.href ?? '/', rows: [],
      note: article?.body ?? '可查询审批、销售、采购、库存、主数据，或询问“如何提交订单审批”。输入“起草销售订单 客户编码 物料编码 数量”可预览一张订单。' };
  }
  if (tool === 'tasks') {
    const [pending] = await tx.select({ count: sql<number>`count(*)::int` }).from(workflowTask).where(and(
      eq(workflowTask.tenantId, actor.tenantId), eq(workflowTask.assigneeId, actor.userId), eq(workflowTask.status,'PENDING')));
    const [mine] = await tx.select({ count: sql<number>`count(*)::int` }).from(workflowInstance).where(and(
      eq(workflowInstance.tenantId, actor.tenantId), eq(workflowInstance.initiatorId, actor.userId), eq(workflowInstance.status,'RUNNING')));
    return { tool, label: '我的审批', source: '个人任务与审批实例', href: '/workflow', rows: [row('待我审批',pending.count), row('我发起且审批中',mine.count)],
      note: pending.count ? '建议先处理积压的审批任务。' : '目前没有待处理的审批。' };
  }
  if (tool === 'catalog') {
    const rows = [];
    for (const [table, label] of [[customer,'客户'], [supplier,'供应商'], [material,'物料']] as const) {
      const [result] = await tx.select({ count: sql<number>`count(*)::int` }).from(table).where(and(eq(table.tenantId, actor.tenantId), eq(table.status,'ACTIVE')));
      rows.push(row(label, result.count));
    }
    return { tool, label: '主数据概览', source: '主数据中心', href: '/masterdata', rows, note: '仅统计启用的档案，不含联系人或账户资料。' };
  }
  if (tool === 'stock') {
    const units = await tx.select({ unit: material.uomCode, qty: sql<string>`sum(${inventoryBalance.qty} - ${inventoryBalance.reservedQty})::text` })
      .from(inventoryBalance).innerJoin(material, and(eq(material.tenantId, actor.tenantId), eq(inventoryBalance.materialId, material.id)))
      .where(eq(inventoryBalance.tenantId, actor.tenantId)).groupBy(material.uomCode).orderBy(material.uomCode).limit(12);
    const [empty] = await tx.select({ n: sql<number>`count(*)::int` }).from(inventoryBalance)
      .where(and(eq(inventoryBalance.tenantId, actor.tenantId), sql`${inventoryBalance.qty} <= ${inventoryBalance.reservedQty}`));
    return { tool, label:'可用库存', source:'库存余额 − 预留量', href:'/inventory',
      rows: [...units.map(u => row(u.unit, clean(u.qty))), row('可用量为零的仓库物料组合', empty.n)],
      note: !units.length ? '还没有库存流水。' : `按单位分别汇总，最多展示 12 种。${empty.n ? '建议核对缺货项与待交付订单。' : ''}` };
  }
  const kind = tool === 'purchase' ? 'purchase' : 'sales';
  const stats = await orderMetric(tx, actor, kind);
  const label = kind === 'sales' ? '销售' : '采购';
  const href = `/${kind}/orders`;
  const source = `${label}订单 · 已批准或已完成 · 未税`;
  if (tool === 'forecast') {
    const rows = [];
    const Money = Decimal.clone({ precision: 40 });
    for (const currency of new Set(stats.amounts.map(r => r.currency))) {
      const previous = [-1,-2,-3].map(n => stats.amounts.find(r => r.currency === currency && r.month === monthOf(stats.month, n)));
      if (previous.every(r => r !== undefined)) rows.push(row(currency, previous.reduce((sum,r) => sum.plus(r!.total), new Money(0)).div(3).toFixed(6)));
    }
    return { tool, label:`${stats.month} 销售预测`, source, href, rows, note: rows.length
      ? '预测值为前三个完整月份的移动平均，仅作参考，不计作实际收入。' : '缺少连续三个完整月份的同币种有效订单，暂不生成预测。' };
  }
  const month = /上月|上个月/.test(question) ? monthOf(stats.month, -1) : stats.month;
  const values = stats.amounts.filter(r => r.month === month);
  return { tool, label: `${label}概览`, source, href,
    rows: [row('全部订单', stats.count), row('草稿',stats.drafts), row('审批中',stats.pending), row('已批准或完成',stats.approved), ...values.map(v => row(`${month} · ${v.currency}`, clean(v.total)))],
    note: `数量为全部期间；${values.length ? '金额按业务日期分币种合计。' : `${month} 暂无有效订单金额。`}${stats.pending ? '建议跟进审批中订单。' : ''}` };
}

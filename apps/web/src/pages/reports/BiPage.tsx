import { ReloadOutlined } from '@ant-design/icons';
import { useQuery } from '@tanstack/react-query';
import { Button, Empty, Result, Space, Spin, Table, Tabs, Tag, Typography } from 'antd';
import { useState, type MouseEvent, type ReactNode } from 'react';
import { PERMISSIONS } from '@nexus/shared';
import { usePermissions } from '../../hooks/usePermissions';
import {
  alertsApi, biApi, financeApi, reportsApi, workflowApi,
  type BiRankRow, type BiStatusCount, type BiTrendPoint,
} from '../../services/api';

const { Title, Text } = Typography;

const STATUS_META: Record<string, { label: string; color: string }> = {
  DRAFT: { label: '草稿', color: '#cbd5e1' },
  PENDING_APPROVAL: { label: '审批中', color: '#818cf8' },
  APPROVED: { label: '已批准', color: '#34d399' },
  REJECTED: { label: '已驳回', color: '#fb7185' },
  COMPLETED: { label: '已完成', color: '#22c55e' },
  CANCELLED: { label: '已取消', color: '#94a3b8' },
};

const SALES_COLOR = '#6366f1';
const PURCHASE_COLOR = '#06b6d4';

const MATCH_STATUS: Record<string, { label: string; color: string }> = {
  MATCHED: { label: '已匹配', color: 'green' },
  RECEIPT_PENDING: { label: '未收齐', color: 'blue' },
  RECEIPT_OVER: { label: '超收', color: 'orange' },
  INVOICE_PENDING: { label: '未开票', color: 'default' },
  INVOICE_VARIANCE: { label: '发票差异', color: 'red' },
};

function shortMoney(value: string | number): string {
  const n = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(n)) return '—';
  if (Math.abs(n) >= 100000000) return `${(n / 100000000).toFixed(2)}亿`;
  if (Math.abs(n) >= 10000) return `${(n / 10000).toFixed(1)}万`;
  return n.toLocaleString('zh-CN', { maximumFractionDigits: 2 });
}

function money(value: string | number): string {
  return Number(value).toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function share(value: number, total: number): string {
  return total > 0 ? `${((value / total) * 100).toFixed(1)}%` : '0%';
}

function monthValue(trend: BiTrendPoint[], month: string): number {
  return Number(trend.find((point) => point.month === month)?.amount ?? 0);
}

function changeRate(current: number, previous: number): number | null {
  if (previous === 0) return null;
  return ((current - previous) / Math.abs(previous)) * 100;
}

function TrendChart({ months, sales, purchase }: {
  months: string[];
  sales: BiTrendPoint[] | null;
  purchase: BiTrendPoint[] | null;
}) {
  const [active, setActive] = useState<number | null>(null);
  const salesByMonth = new Map((sales ?? []).map((p) => [p.month, Number(p.amount)]));
  const purchaseByMonth = new Map((purchase ?? []).map((p) => [p.month, Number(p.amount)]));
  const salesValues = months.map((m) => salesByMonth.get(m) ?? 0);
  const purchaseValues = months.map((m) => purchaseByMonth.get(m) ?? 0);
  const rawMax = Math.max(
    ...(sales ? salesValues : []),
    ...(purchase ? purchaseValues : []),
    1,
  );
  const magnitude = 10 ** Math.floor(Math.log10(rawMax));
  const step = magnitude / 2;
  const max = Math.ceil((rawMax * 1.08) / step) * step || 1;

  const W = 780;
  const H = 300;
  const L = 56;
  const R = 20;
  const T = 20;
  const B = 36;
  const iw = W - L - R;
  const ih = H - T - B;
  const x = (i: number) => L + (months.length > 1 ? (i / (months.length - 1)) * iw : iw / 2);
  const y = (v: number) => T + ih - (v / max) * ih;
  const linePath = (values: number[]) => values.map((v, i) => `${i === 0 ? 'M' : 'L'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ');
  const areaPath = (values: number[]) => `${linePath(values)} L ${x(months.length - 1)},${T + ih} L ${x(0)},${T + ih} Z`;
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((ratio) => max * ratio);
  const showLabel = (i: number) => months.length <= 8 || i % 2 === 0 || i === months.length - 1;

  const onMove = (event: MouseEvent<SVGSVGElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    const sx = ((event.clientX - rect.left) / rect.width) * W;
    const idx = Math.round(((sx - L) / iw) * (months.length - 1));
    setActive(Math.max(0, Math.min(months.length - 1, idx)));
  };
  const activeMonth = active === null ? null : months[active];

  return (
    <div className="nx-bi-chart-wrap">
      <svg className="nx-bi-chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="销售与采购趋势"
        onMouseMove={onMove} onMouseLeave={() => setActive(null)}>
        <defs>
          <linearGradient id="biSalesArea" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={SALES_COLOR} stopOpacity="0.28" />
            <stop offset="100%" stopColor={SALES_COLOR} stopOpacity="0.02" />
          </linearGradient>
          <linearGradient id="biPurchaseArea" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={PURCHASE_COLOR} stopOpacity="0.15" />
            <stop offset="100%" stopColor={PURCHASE_COLOR} stopOpacity="0.01" />
          </linearGradient>
        </defs>
        {ticks.map((tick) => (
          <g key={tick}>
            <line x1={L} x2={W - R} y1={y(tick)} y2={y(tick)} stroke="#eef2f7" strokeDasharray="4 5" />
            <text x={L - 8} y={y(tick) + 4} textAnchor="end" fontSize="10" fill="#94a3b8">{shortMoney(tick)}</text>
          </g>
        ))}
        {months.map((month, i) => showLabel(i) && (
          <text key={month} x={x(i)} y={H - 12} textAnchor="middle" fontSize="10" fill="#94a3b8">
            {Number(month.slice(5))}月
          </text>
        ))}
        {purchase && <path d={areaPath(purchaseValues)} fill="url(#biPurchaseArea)" />}
        {sales && <path d={areaPath(salesValues)} fill="url(#biSalesArea)" />}
        {purchase && <path d={linePath(purchaseValues)} fill="none" stroke={PURCHASE_COLOR} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />}
        {sales && <path d={linePath(salesValues)} fill="none" stroke={SALES_COLOR} strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />}
        {active !== null && (
          <g>
            <line x1={x(active)} x2={x(active)} y1={T} y2={T + ih} stroke="#c7d2fe" strokeDasharray="3 4" />
            {sales && <circle cx={x(active)} cy={y(salesValues[active])} r="4.5" fill="#fff" stroke={SALES_COLOR} strokeWidth="2.5" />}
            {purchase && <circle cx={x(active)} cy={y(purchaseValues[active])} r="4.5" fill="#fff" stroke={PURCHASE_COLOR} strokeWidth="2.5" />}
          </g>
        )}
      </svg>
      {active !== null && activeMonth && (
        <div className="nx-bi-tooltip" style={{ left: `${(x(active) / W) * 100}%` }}>
          <div style={{ fontWeight: 700, color: '#0f172a' }}>{activeMonth}</div>
          {sales && <div><span style={{ color: '#4F46E5', fontWeight: 600 }}>● 销售</span> {money(salesValues[active])}</div>}
          {purchase && <div><span style={{ color: '#0891B2', fontWeight: 600 }}>● 采购</span> {money(purchaseValues[active])}</div>}
        </div>
      )}
    </div>
  );
}

function SegmentDonut({ segments, centerLabel }: {
  segments: { label: string; count: number; color: string }[];
  centerLabel: string;
}) {
  const total = segments.reduce((sum, row) => sum + row.count, 0);
  const R = 50;
  const C = 2 * Math.PI * R;
  let offset = 0;
  const arcs = segments.filter((row) => row.count > 0).map((row) => {
    const length = total > 0 ? (row.count / total) * C : 0;
    const arc = { ...row, dash: `${length} ${C - length}`, offset: -offset };
    offset += length;
    return arc;
  });
  return (
    <div className="nx-bi-donut">
      <svg width="140" height="140" viewBox="0 0 140 140" role="img" aria-label={centerLabel}>
        <circle cx="70" cy="70" r={R} fill="none" stroke="#eef2f7" strokeWidth="16" />
        {arcs.map((arc) => (
          <circle key={arc.label} cx="70" cy="70" r={R} fill="none" stroke={arc.color} strokeWidth="16"
            strokeDasharray={arc.dash} strokeDashoffset={arc.offset} transform="rotate(-90 70 70)">
            <title>{`${arc.label}：${arc.count}`}</title>
          </circle>
        ))}
        <text x="70" y="68" textAnchor="middle" fontSize="22" fontWeight="700" fill="#0f172a">{total}</text>
        <text x="70" y="86" textAnchor="middle" fontSize="11" fill="#94a3b8">{centerLabel}</text>
      </svg>
      <div className="nx-bi-legend">
        {segments.map((row) => (
          <div key={row.label} className="nx-bi-legend-row">
            <span className="nx-bi-legend-dot" style={{ background: row.color }} />
            <span style={{ flex: 1 }}>{row.label}</span>
            <span className="num" style={{ fontWeight: 600, color: '#0f172a' }}>{row.count}</span>
            <span className="num" style={{ width: 42, textAlign: 'right', color: '#94a3b8' }}>{share(row.count, total)}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

function DonutChart({ statuses }: { statuses: BiStatusCount[] }) {
  return (
    <SegmentDonut
      centerLabel="订单总数"
      segments={statuses.map((row) => ({
        label: STATUS_META[row.status]?.label ?? row.status,
        count: row.count,
        color: STATUS_META[row.status]?.color ?? '#cbd5e1',
      }))}
    />
  );
}

function RankBars({ rows, color, emptyText }: { rows: { name: string; amount: string; extra?: string }[]; color: string; emptyText: string }) {
  if (!rows.length) return <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={emptyText} />;
  const max = Math.max(...rows.map((row) => Number(row.amount)), 1);
  return (
    <div>
      {rows.map((row, index) => (
        <div className="nx-bi-rank-row" key={`${row.name}-${index}`}>
          <span className="nx-bi-rank-index">{index + 1}</span>
          <div style={{ minWidth: 0 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, fontSize: 13 }}>
              <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{row.name}</span>
              <span className="num" style={{ fontWeight: 600, flexShrink: 0 }}>{shortMoney(Number(row.amount))}</span>
            </div>
            <div className="nx-bi-rank-bar">
              <div className="nx-bi-rank-fill" style={{ width: `${Math.max((Number(row.amount) / max) * 100, 2)}%`, background: color, animationDelay: `${index * 45}ms` }} />
            </div>
            {row.extra && <div style={{ fontSize: 11, color: '#94a3b8', marginTop: 4 }}>{row.extra}</div>}
          </div>
          <span />
        </div>
      ))}
    </div>
  );
}

function AgingBars({ rows, color }: { rows: { bucket: string; amount: string }[]; color: string }) {
  const max = Math.max(...rows.map((row) => Number(row.amount)), 1);
  return (
    <div>
      {rows.map((row) => (
        <div key={row.bucket} style={{ marginBottom: 12 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, marginBottom: 4 }}>
            <span style={{ color: '#64748b' }}>{row.bucket}</span>
            <span className="num" style={{ fontWeight: 600 }}>{shortMoney(Number(row.amount))}</span>
          </div>
          <div className="nx-bi-progress" style={{ margin: 0 }}>
            <div style={{ width: `${Math.max((Number(row.amount) / max) * 100, 2)}%`, background: color }} />
          </div>
        </div>
      ))}
    </div>
  );
}

function Kpi({ label, value, sub, tone }: { label: string; value: string; sub?: string; tone?: string }) {
  return (
    <div className="nx-bi-kpi">
      <div className="nx-bi-kpi-label">{label}</div>
      <div className="nx-bi-kpi-value num">{value}</div>
      <div className="nx-bi-kpi-sub" style={tone ? { color: tone } : undefined}>{sub ?? ' '}</div>
    </div>
  );
}

function LowStockTable({ rows }: { rows: { warehouseName: string | null; materialCode: string | null; materialName: string | null; qty: string; reservedQty: string; available: string }[] }) {
  return (
    <Table
      size="small"
      rowKey={(row) => `${row.warehouseName ?? ''}-${row.materialCode ?? ''}`}
      pagination={false}
      dataSource={rows}
      locale={{ emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="库存状况良好，暂无低库存项" /> }}
      columns={[
        { title: '仓库', dataIndex: 'warehouseName', render: (v: string | null) => v || '—' },
        { title: '物料编码', dataIndex: 'materialCode', render: (v: string | null) => v || '—' },
        { title: '物料名称', dataIndex: 'materialName', render: (v: string | null) => v || '—' },
        { title: '结存数量', dataIndex: 'qty', align: 'right' as const, className: 'num', render: money },
        { title: '预留数量', dataIndex: 'reservedQty', align: 'right' as const, className: 'num', render: money },
        {
          title: '可用数量',
          dataIndex: 'available',
          align: 'right' as const,
          className: 'num',
          render: (v: string) => <span style={{ color: Number(v) < 0 ? '#dc2626' : '#d97706', fontWeight: 600 }}>{money(v)}</span>,
        },
      ]}
    />
  );
}

function ChartCard({ title, extra, children, className }: {
  title: string;
  extra?: ReactNode;
  children: ReactNode;
  className: string;
}) {
  return (
    <section className={`nx-bi-card ${className}`}>
      <div className="nx-bi-card-title">
        <span>{title}</span>
        {extra}
      </div>
      {children}
    </section>
  );
}

export function BiPage() {
  const { me, can } = usePermissions();
  const allowed = can(PERMISSIONS.REPORT_DASHBOARD_VIEW);
  const canAlerts = can(PERMISSIONS.ALERT_VIEW);
  const canLedger = can(PERMISSIONS.FINANCE_LEDGER_VIEW);
  const [tab, setTab] = useState('overview');
  const q = useQuery({ queryKey: ['bi', 'overview'], queryFn: biApi.overview, enabled: allowed, staleTime: 0 });
  const data = q.data;
  const currentPeriod = data?.period.to.slice(0, 7);
  const tax = useQuery({ queryKey: ['bi', 'tax'], queryFn: reportsApi.tax, enabled: allowed && tab === 'finance', staleTime: 0 });
  const ledgerReady = allowed && tab === 'finance' && canLedger && !!currentPeriod;
  const income = useQuery({
    queryKey: ['bi', 'income', currentPeriod],
    queryFn: () => financeApi.incomeStatement(currentPeriod),
    enabled: ledgerReady,
    staleTime: 0,
  });
  const balance = useQuery({
    queryKey: ['bi', 'balance', currentPeriod],
    queryFn: () => financeApi.balanceSheet(currentPeriod),
    enabled: ledgerReady,
    staleTime: 0,
  });
  const alerts = useQuery({
    queryKey: ['bi', 'alerts'],
    queryFn: alertsApi.list,
    enabled: allowed && tab === 'operations' && canAlerts,
    staleTime: 0,
  });
  const workflow = useQuery({
    queryKey: ['bi', 'workflow-summary'],
    queryFn: workflowApi.summary,
    enabled: allowed && tab === 'operations',
    staleTime: 0,
  });
  const match = useQuery({
    queryKey: ['bi', 'three-way-match'],
    queryFn: reportsApi.threeWayMatch,
    enabled: allowed && tab === 'purchase',
    staleTime: 0,
  });

  if (me.isLoading) return <Spin />;
  if (!allowed) return <Result status="403" title="没有 BI 分析查看权限" />;
  if (q.isError) {
    return (
      <Result status="error" title="BI 数据加载失败"
        subTitle={q.error instanceof Error ? q.error.message : undefined}
        extra={<Button onClick={() => void q.refetch()}>重试</Button>} />
    );
  }
  if (!data) return <Spin />;

  const months = data.period.months;
  const lastMonth = months[months.length - 1];
  const previousMonth = months[months.length - 2];
  const salesCurrent = data.sales ? monthValue(data.sales.trend, lastMonth) : 0;
  const salesPrevious = data.sales ? monthValue(data.sales.trend, previousMonth) : 0;
  const purchaseCurrent = data.purchase ? monthValue(data.purchase.trend, lastMonth) : 0;
  const purchasePrevious = data.purchase ? monthValue(data.purchase.trend, previousMonth) : 0;
  const salesRate = data.sales ? changeRate(salesCurrent, salesPrevious) : null;
  const purchaseRate = data.purchase ? changeRate(purchaseCurrent, purchasePrevious) : null;
  const sales12 = data.sales ? data.sales.trend.reduce((sum, point) => sum + Number(point.amount), 0) : 0;
  const purchase12 = data.purchase ? data.purchase.trend.reduce((sum, point) => sum + Number(point.amount), 0) : 0;
  const topCustomer = data.sales?.topCustomers[0];
  const topSupplier = data.purchase?.topSuppliers[0];

  const insights: string[] = [];
  if (data.sales) {
    insights.push(salesRate === null
      ? '本月销售额与上月无可比数据'
      : `本月销售额 ${shortMoney(salesCurrent)}，环比${salesRate >= 0 ? '增长' : '下降'} ${Math.abs(salesRate).toFixed(1)}%`);
  }
  if (topCustomer && sales12 > 0) {
    insights.push(`第一大客户 ${topCustomer.name} 近 12 个月贡献 ${share(Number(topCustomer.amount), sales12)} 销售额`);
  }
  if (data.finance) {
    insights.push(`应收未收 ${shortMoney(Number(data.finance.receivableOutstanding))}，回款率 ${data.finance.collectionRate}%`);
  }
  if (data.inventory?.lowStock.length) {
    insights.push(`有 ${data.inventory.lowStock.length} 个仓库物料组合可用量为零或为负`);
  }

  const kpis = (
    <div className="nx-bi-kpis">
      {data.sales && (
        <Kpi label="本月销售额（未税）" value={shortMoney(salesCurrent)}
          sub={salesRate === null ? '上月无有效销售' : `环比 ${salesRate >= 0 ? '↑' : '↓'} ${Math.abs(salesRate).toFixed(1)}%`}
          tone={salesRate === null ? undefined : salesRate >= 0 ? '#15803d' : '#b91c1c'} />
      )}
      {data.purchase && (
        <Kpi label="本月采购额（未税）" value={shortMoney(purchaseCurrent)}
          sub={purchaseRate === null ? '上月无有效采购' : `环比 ${purchaseRate >= 0 ? '↑' : '↓'} ${Math.abs(purchaseRate).toFixed(1)}%`}
          tone={purchaseRate === null ? undefined : purchaseRate >= 0 ? '#15803d' : '#b91c1c'} />
      )}
      {data.finance && (
        <Kpi label="应收账款回款率" value={`${data.finance.collectionRate}%`}
          sub={`未收 ${shortMoney(Number(data.finance.receivableOutstanding))} · 未付 ${shortMoney(Number(data.finance.payableOutstanding))}`} />
      )}
      {data.inventory && (
        <Kpi label="库存估值（移动加权）" value={shortMoney(Number(data.inventory.totalValue))}
          sub={`${data.inventory.summary.warehouseCount} 个仓库 · 低库存 ${data.inventory.summary.lowStockCount} 项`} />
      )}
    </div>
  );

  const overviewTab = (
    <div>
      {kpis}
      <div className="nx-bi-grid">
        <ChartCard className="nx-bi-span-8" title="销售 / 采购 12 个月趋势"
          extra={
            <Space size={14}>
              <span style={{ fontSize: 12, color: '#64748b', fontWeight: 400 }}><span style={{ color: SALES_COLOR }}>●</span> 销售（未税）</span>
              <span style={{ fontSize: 12, color: '#64748b', fontWeight: 400 }}><span style={{ color: PURCHASE_COLOR }}>●</span> 采购（未税）</span>
            </Space>
          }>
          {data.sales || data.purchase
            ? <TrendChart months={months} sales={data.sales?.trend ?? null} purchase={data.purchase?.trend ?? null} />
            : <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="当前账号没有销售或采购查看权限" />}
        </ChartCard>
        <ChartCard className="nx-bi-span-4" title="资金与应收应付">
          {data.finance ? (
            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13 }}>
                <span style={{ color: '#64748b' }}>应收回款进度</span>
                <strong className="num" style={{ color: SALES_COLOR }}>{data.finance.collectionRate}%</strong>
              </div>
              <div className="nx-bi-progress">
                <div style={{ width: `${Math.min(100, Math.max(0, Number(data.finance.collectionRate)))}%`, background: 'linear-gradient(90deg, #6366f1, #a5b4fc)' }} />
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                {[
                  ['应收总额', data.finance.receivableTotal, '#0f172a'],
                  ['已收金额', data.finance.receivedTotal, '#15803d'],
                  ['应收未收', data.finance.receivableOutstanding, '#b45309'],
                  ['应付未付', data.finance.payableOutstanding, '#be123c'],
                ].map(([label, value, color]) => (
                  <div key={label}>
                    <div style={{ fontSize: 11, color: '#94a3b8' }}>{label}</div>
                    <div className="num" style={{ fontSize: 17, fontWeight: 650, color }}>{shortMoney(Number(value))}</div>
                  </div>
                ))}
              </div>
              {data.finance.mixedCurrency && <Text type="secondary" style={{ fontSize: 11 }}>含多币种，未做汇率折算。</Text>}
              <div className="nx-bi-insight-list">
                <div className="nx-bi-insight">应付合计 {shortMoney(Number(data.finance.payableTotal))}，已付 {shortMoney(Number(data.finance.paidTotal))}</div>
              </div>
            </div>
          ) : <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="无财务台账查看权限" />}
        </ChartCard>
        <ChartCard className="nx-bi-span-4" title="销售订单状态结构">
          {data.sales ? <DonutChart statuses={data.sales.statusCounts} /> : <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="无销售订单查看权限" />}
        </ChartCard>
        <ChartCard className="nx-bi-span-4" title="采购订单状态结构">
          {data.purchase ? <DonutChart statuses={data.purchase.statusCounts} /> : <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="无采购订单查看权限" />}
        </ChartCard>
        <ChartCard className="nx-bi-span-4" title="库存估值分布">
          {data.inventory ? (
            <RankBars
              rows={data.inventory.warehouseValues.map((row) => ({ name: row.warehouseName, amount: row.value, extra: `数量 ${money(row.qty)}` }))}
              color="linear-gradient(90deg, #0ea5e9, #67e8f9)"
              emptyText="暂无库存估值数据"
            />
          ) : <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="无库存查看权限" />}
        </ChartCard>
        <ChartCard className="nx-bi-span-6" title="大客户排行（近 12 个月）"
          extra={<Text type="secondary" style={{ fontSize: 12, fontWeight: 400 }}>按已批准 / 完成订单未税金额</Text>}>
          {data.sales ? (
            <RankBars
              rows={data.sales.topCustomers.map((row: BiRankRow) => ({ name: row.name, amount: row.amount, extra: `${row.orders} 笔订单` }))}
              color="linear-gradient(90deg, #6366f1, #a5b4fc)"
              emptyText="暂无销售订单数据"
            />
          ) : <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="无销售订单查看权限" />}
        </ChartCard>
        <ChartCard className="nx-bi-span-6" title="供应商排行（近 12 个月）"
          extra={<Text type="secondary" style={{ fontSize: 12, fontWeight: 400 }}>按已批准 / 完成订单未税金额</Text>}>
          {data.purchase ? (
            <RankBars
              rows={data.purchase.topSuppliers.map((row: BiRankRow) => ({ name: row.name, amount: row.amount, extra: `${row.orders} 笔订单` }))}
              color="linear-gradient(90deg, #06b6d4, #67e8f9)"
              emptyText="暂无采购订单数据"
            />
          ) : <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="无采购订单查看权限" />}
        </ChartCard>
        <ChartCard className="nx-bi-span-12" title="低库存与可用量为负的仓库物料"
          extra={<Tag color={data.inventory?.lowStock.length ? 'orange' : 'green'} bordered={false}>{data.inventory ? `${data.inventory.lowStock.length} 项` : '—'}</Tag>}>
          {data.inventory ? <LowStockTable rows={data.inventory.lowStock} /> : <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="无库存查看权限" />}
        </ChartCard>
      </div>
    </div>
  );

  const salesValidOrders = data.sales
    ? data.sales.statusCounts.filter((row) => ['APPROVED', 'COMPLETED'].includes(row.status)).reduce((sum, row) => sum + row.count, 0)
    : 0;
  const salesTab = (
    <div>
      <div className="nx-bi-kpis">
        <Kpi label="本月销售额（未税）" value={shortMoney(salesCurrent)}
          sub={salesRate === null ? '上月无有效销售' : `环比 ${salesRate >= 0 ? '↑' : '↓'} ${Math.abs(salesRate).toFixed(1)}%`}
          tone={salesRate === null ? undefined : salesRate >= 0 ? '#15803d' : '#b91c1c'} />
        <Kpi label="近 12 个月累计销售额" value={shortMoney(sales12)} sub="已批准 / 完成订单" />
        <Kpi label="有效订单数" value={String(salesValidOrders)} sub="已批准 / 已完成" />
        <Kpi label="Top1 客户贡献" value={topCustomer ? share(Number(topCustomer.amount), sales12) : '—'} sub={topCustomer?.name ?? '暂无客户'} />
      </div>
      <div className="nx-bi-grid">
        <ChartCard className="nx-bi-span-8" title="销售 12 个月趋势"
          extra={<span style={{ fontSize: 12, color: '#64748b', fontWeight: 400 }}><span style={{ color: SALES_COLOR }}>●</span> 未税销售额</span>}>
          <TrendChart months={months} sales={data.sales?.trend ?? []} purchase={null} />
        </ChartCard>
        <ChartCard className="nx-bi-span-4" title="销售订单状态结构">
          <DonutChart statuses={data.sales?.statusCounts ?? []} />
        </ChartCard>
        <ChartCard className="nx-bi-span-12" title="大客户排行（近 12 个月）">
          <RankBars
            rows={(data.sales?.topCustomers ?? []).map((row: BiRankRow) => ({ name: row.name, amount: row.amount, extra: `${row.orders} 笔订单` }))}
            color="linear-gradient(90deg, #6366f1, #a5b4fc)"
            emptyText="暂无销售订单数据"
          />
        </ChartCard>
      </div>
    </div>
  );

  const purchaseValidOrders = data.purchase
    ? data.purchase.statusCounts.filter((row) => ['APPROVED', 'COMPLETED'].includes(row.status)).reduce((sum, row) => sum + row.count, 0)
    : 0;
  const purchaseTab = (
    <div>
      <div className="nx-bi-kpis">
        <Kpi label="本月采购额（未税）" value={shortMoney(purchaseCurrent)}
          sub={purchaseRate === null ? '上月无有效采购' : `环比 ${purchaseRate >= 0 ? '↑' : '↓'} ${Math.abs(purchaseRate).toFixed(1)}%`}
          tone={purchaseRate === null ? undefined : purchaseRate >= 0 ? '#15803d' : '#b91c1c'} />
        <Kpi label="近 12 个月累计采购额" value={shortMoney(purchase12)} sub="已批准 / 完成订单" />
        <Kpi label="有效订单数" value={String(purchaseValidOrders)} sub="已批准 / 已完成" />
        <Kpi label="Top1 供应商贡献" value={topSupplier ? share(Number(topSupplier.amount), purchase12) : '—'} sub={topSupplier?.name ?? '暂无供应商'} />
      </div>
      <div className="nx-bi-grid">
        <ChartCard className="nx-bi-span-8" title="采购 12 个月趋势"
          extra={<span style={{ fontSize: 12, color: '#64748b', fontWeight: 400 }}><span style={{ color: PURCHASE_COLOR }}>●</span> 未税采购额</span>}>
          <TrendChart months={months} sales={null} purchase={data.purchase?.trend ?? []} />
        </ChartCard>
        <ChartCard className="nx-bi-span-4" title="采购订单状态结构">
          <DonutChart statuses={data.purchase?.statusCounts ?? []} />
        </ChartCard>
        <ChartCard className="nx-bi-span-12" title="供应商排行（近 12 个月）">
          <RankBars
            rows={(data.purchase?.topSuppliers ?? []).map((row: BiRankRow) => ({ name: row.name, amount: row.amount, extra: `${row.orders} 笔订单` }))}
            color="linear-gradient(90deg, #06b6d4, #67e8f9)"
            emptyText="暂无采购订单数据"
          />
        </ChartCard>
        <ChartCard className="nx-bi-span-12" title="采购三单匹配（订单 / 收货 / 发票）"
          extra={match.data ? (
            <Tag color={match.data.exceptionCount ? 'orange' : 'green'} bordered={false}>
              {match.data.matched}/{match.data.total} 已匹配 · 容差 {money(match.data.tolerance)}
            </Tag>
          ) : undefined}>
          {match.data?.items.length ? (
            <Table
              size="small"
              rowKey="id"
              pagination={{ pageSize: 8, showSizeChanger: false }}
              dataSource={match.data.items}
              scroll={{ x: 'max-content' }}
              columns={[
                { title: '采购订单', dataIndex: 'documentNo', width: 140 },
                { title: '供应商', dataIndex: 'supplierName', render: (v: string | null) => v || '—' },
                { title: '业务日期', dataIndex: 'businessDate', width: 100 },
                { title: '订单金额', dataIndex: 'orderAmount', align: 'right' as const, className: 'num', render: money },
                { title: '收货金额', dataIndex: 'receivedAmount', align: 'right' as const, className: 'num', render: money },
                { title: '收货差异', dataIndex: 'receiptVariance', align: 'right' as const, className: 'num', render: (v: string) => <span style={{ color: Number(v) < 0 ? '#b45309' : Number(v) > 0 ? '#be123c' : '#94a3b8' }}>{money(v)}</span> },
                { title: '开票金额', dataIndex: 'invoicedAmount', align: 'right' as const, className: 'num', render: money },
                { title: '发票差异', dataIndex: 'invoiceVariance', align: 'right' as const, className: 'num', render: (v: string) => <span style={{ color: Math.abs(Number(v)) > 0.01 ? '#dc2626' : '#94a3b8' }}>{money(v)}</span> },
                {
                  title: '匹配状态',
                  dataIndex: 'status',
                  width: 100,
                  render: (v: string) => {
                    const meta = MATCH_STATUS[v] ?? { label: v, color: 'default' };
                    return <Tag color={meta.color} bordered={false}>{meta.label}</Tag>;
                  },
                },
              ]}
            />
          ) : <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={match.isLoading ? '加载中…' : '暂无已批准 / 完成的采购订单'} />}
        </ChartCard>
      </div>
    </div>
  );

  const inventoryTab = (
    <div>
      {data.inventory ? (
        <>
          <div className="nx-bi-kpis">
            <Kpi label="库存估值（移动加权）" value={shortMoney(Number(data.inventory.totalValue))} sub="按仓库滚动平均成本" />
            <Kpi label="仓库数" value={String(data.inventory.summary.warehouseCount)} sub="启用及历史仓库" />
            <Kpi label="库存记录 / 累计流水" value={`${data.inventory.summary.balanceCount} / ${data.inventory.summary.transactionCount}`} />
            <Kpi label="低库存组合" value={String(data.inventory.summary.lowStockCount)} tone={data.inventory.summary.lowStockCount ? '#d97706' : undefined} sub="可用量 ≤ 0" />
          </div>
          <div className="nx-bi-grid">
            <ChartCard className="nx-bi-span-8" title="各仓库库存估值">
              <RankBars
                rows={data.inventory.warehouseValues.map((row) => ({ name: row.warehouseName, amount: row.value, extra: `数量 ${money(row.qty)}` }))}
                color="linear-gradient(90deg, #0ea5e9, #67e8f9)"
                emptyText="暂无库存估值数据"
              />
            </ChartCard>
            <ChartCard className="nx-bi-span-4" title="按单位结存">
              {data.inventory.summary.quantityByUnit.length ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  {data.inventory.summary.quantityByUnit.map((row) => (
                    <div key={row.unit} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '8px 0', borderBottom: '1px solid #f1f5f9' }}>
                      <span style={{ color: '#64748b' }}>{row.unit}</span>
                      <b className="num">{money(row.quantity)}</b>
                    </div>
                  ))}
                </div>
              ) : <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无库存结存" />}
            </ChartCard>
            <ChartCard className="nx-bi-span-12" title="低库存与可用量为负的仓库物料"
              extra={<Tag color={data.inventory.lowStock.length ? 'orange' : 'green'} bordered={false}>{data.inventory.lowStock.length} 项</Tag>}>
              <LowStockTable rows={data.inventory.lowStock} />
            </ChartCard>
          </div>
        </>
      ) : <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="无库存查看权限" />}
    </div>
  );

  const financeTab = (
    <div>
      {data.finance ? (
        <>
          <div className="nx-bi-kpis">
            <Kpi label="应收总额" value={shortMoney(Number(data.finance.receivableTotal))} sub={`已收 ${shortMoney(Number(data.finance.receivedTotal))}`} />
            <Kpi label="应收未收" value={shortMoney(Number(data.finance.receivableOutstanding))} sub={`回款率 ${data.finance.collectionRate}%`} tone="#b45309" />
            <Kpi label="应付总额" value={shortMoney(Number(data.finance.payableTotal))} sub={`已付 ${shortMoney(Number(data.finance.paidTotal))}`} />
            <Kpi label="应付未付" value={shortMoney(Number(data.finance.payableOutstanding))} tone="#be123c" />
          </div>
          <div className="nx-bi-grid">
            <ChartCard className="nx-bi-span-6" title="应收账款账龄">
              <AgingBars rows={data.finance.receivablesAging} color="linear-gradient(90deg, #6366f1, #a5b4fc)" />
            </ChartCard>
            <ChartCard className="nx-bi-span-6" title="应付账款账龄">
              <AgingBars rows={data.finance.payablesAging} color="linear-gradient(90deg, #f59e0b, #fcd34d)" />
            </ChartCard>
            <ChartCard className="nx-bi-span-6" title="增值税月度测算">
              {tax.data ? (
                <>
                  <div style={{ display: 'flex', gap: 18, flexWrap: 'wrap', marginBottom: 10, fontSize: 12 }}>
                    <span>销项 <b className="num">{shortMoney(Number(tax.data.outputVat))}</b></span>
                    <span>进项 <b className="num">{shortMoney(Number(tax.data.inputVat))}</b></span>
                    <span>{tax.data.credit !== '0.000000' ? '留抵' : '应纳'} <b className="num">{shortMoney(Number(tax.data.credit !== '0.000000' ? tax.data.credit : tax.data.payable))}</b></span>
                  </div>
                  <Table
                    size="small"
                    rowKey="month"
                    pagination={false}
                    dataSource={tax.data.monthly.slice(-6)}
                    locale={{ emptyText: '暂无已开具发票' }}
                    columns={[
                      { title: '月份', dataIndex: 'month', width: 80 },
                      { title: '销项税额', dataIndex: 'outputVat', align: 'right' as const, className: 'num', render: shortMoney },
                      { title: '进项税额', dataIndex: 'inputVat', align: 'right' as const, className: 'num', render: shortMoney },
                      { title: '应纳', dataIndex: 'payable', align: 'right' as const, className: 'num', render: shortMoney },
                    ]}
                  />
                </>
              ) : <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={tax.isLoading ? '加载中…' : '暂无税务数据'} />}
            </ChartCard>
            <ChartCard className="nx-bi-span-6" title={`财务快报（${currentPeriod}）`}>
              {!canLedger ? (
                <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="无总账查看权限" />
              ) : income.data && balance.data ? (
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 14 }}>
                  {[
                    ['营业收入', income.data.totalRevenue, '#0f172a'],
                    ['营业费用', income.data.totalExpense, '#b45309'],
                    ['净利润', income.data.netProfit, Number(income.data.netProfit) >= 0 ? '#15803d' : '#b91c1c'],
                    ['资产总计', balance.data.totalAssets, '#0f172a'],
                    ['负债合计', balance.data.totalLiabilities, '#b45309'],
                    ['所有者权益', balance.data.totalEquity, '#4f46e5'],
                  ].map(([label, value, color]) => (
                    <div key={label}>
                      <div style={{ fontSize: 11, color: '#94a3b8' }}>{label}</div>
                      <div className="num" style={{ fontSize: 18, fontWeight: 650, color }}>{shortMoney(Number(value))}</div>
                    </div>
                  ))}
                  <div style={{ gridColumn: '1 / -1' }}>
                    <Tag color={balance.data.balanced ? 'green' : 'red'} bordered={false}>{balance.data.balanced ? '资产负债表平衡' : '资产负债表不平衡'}</Tag>
                  </div>
                </div>
              ) : <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={income.isLoading || balance.isLoading ? '加载中…' : '暂无财务报表数据'} />}
            </ChartCard>
          </div>
        </>
      ) : <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="无财务台账查看权限" />}
    </div>
  );

  const operationsTab = (
    <div>
      <div className="nx-bi-kpis">
        <Kpi label="待我审批" value={workflow.data ? String(workflow.data.pendingTaskCount) : '—'} sub="当前账号待处理任务" />
        <Kpi label="我发起审批中" value={workflow.data ? String(workflow.data.myInstanceRunning) : '—'} sub={`累计发起 ${workflow.data?.myInstanceTotal ?? '—'}`} />
        <Kpi label="预警总数" value={alerts.data ? String(alerts.data.total) : canAlerts ? '—' : '无权限'} sub="实时经营预警" />
        <Kpi label="严重预警" value={alerts.data ? String(alerts.data.counts.critical) : canAlerts ? '—' : '无权限'} tone={alerts.data?.counts.critical ? '#dc2626' : undefined} />
      </div>
      <div className="nx-bi-grid">
        <ChartCard className="nx-bi-span-4" title="我的审批概览">
          {workflow.data ? (
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
              {[
                ['已通过', workflow.data.myInstanceApproved],
                ['已驳回', workflow.data.myInstanceRejected],
                ['已撤回', workflow.data.myInstanceWithdrawn],
                ['受托待办', workflow.data.delegatedTaskCount],
              ].map(([label, value]) => (
                <div key={String(label)}>
                  <div style={{ fontSize: 11, color: '#94a3b8' }}>{label}</div>
                  <div className="num" style={{ fontSize: 20, fontWeight: 650 }}>{value}</div>
                </div>
              ))}
            </div>
          ) : <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无审批数据" />}
        </ChartCard>
        <ChartCard className="nx-bi-span-4" title="预警级别分布">
          {alerts.data ? (
            <SegmentDonut
              centerLabel="预警总数"
              segments={[
                { label: '严重', count: alerts.data.counts.critical, color: '#ef4444' },
                { label: '警告', count: alerts.data.counts.warning, color: '#f59e0b' },
                { label: '提示', count: alerts.data.counts.info, color: '#3b82f6' },
              ]}
            />
          ) : <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={canAlerts ? '暂无预警数据' : '无预警查看权限'} />}
        </ChartCard>
        <ChartCard className="nx-bi-span-4" title="审批与风险说明">
          <div className="nx-bi-insight-list">
            <div className="nx-bi-insight">审批中心待办与发起记录来自当前账号权限范围。</div>
            <div className="nx-bi-insight">预警由低库存、批次效期、合同到期、预算超支、逾期应收、供应商风险与审批超时实时计算。</div>
            <div className="nx-bi-insight">可前往「审批中心」或「预警中心」处理具体事项。</div>
          </div>
        </ChartCard>
        <ChartCard className="nx-bi-span-12" title="当前预警明细">
          {alerts.data?.items.length ? (
            <Table
              size="small"
              rowKey="id"
              pagination={false}
              dataSource={alerts.data.items.slice(0, 10)}
              scroll={{ x: 760 }}
              columns={[
                {
                  title: '级别',
                  dataIndex: 'severity',
                  width: 80,
                  render: (v: string) => <Tag color={v === 'CRITICAL' ? 'red' : v === 'WARNING' ? 'orange' : 'blue'} bordered={false}>{v === 'CRITICAL' ? '严重' : v === 'WARNING' ? '警告' : '提示'}</Tag>,
                },
                { title: '类型', dataIndex: 'typeLabel', width: 120 },
                { title: '标题', dataIndex: 'title' },
                { title: '详情', dataIndex: 'detail', ellipsis: true },
              ]}
            />
          ) : <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={canAlerts ? '当前没有预警' : '无预警查看权限'} />}
        </ChartCard>
      </div>
    </div>
  );

  const tabItems = [
    { key: 'overview', label: '经营总览', children: overviewTab },
    ...(data.sales ? [{ key: 'sales', label: '销售分析', children: salesTab }] : []),
    ...(data.purchase ? [{ key: 'purchase', label: '采购分析', children: purchaseTab }] : []),
    ...(data.inventory ? [{ key: 'inventory', label: '库存分析', children: inventoryTab }] : []),
    ...(data.finance ? [{ key: 'finance', label: '财务分析', children: financeTab }] : []),
    { key: 'operations', label: '运营与风险', children: operationsTab },
  ];

  return (
    <div>
      <div className="nx-bi-hero">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 16, flexWrap: 'wrap' }}>
          <div>
            <div className="nx-bi-hero-eyebrow">BUSINESS INTELLIGENCE</div>
            <Title level={3} style={{ margin: 0, color: '#0F172A', fontWeight: 750, letterSpacing: -0.4 }}>BI 分析中心</Title>
            <Text style={{ color: '#475569', fontSize: 13 }}>
              近 12 个月经营趋势与结构分析 · {data.period.from} 至 {data.period.to}
            </Text>
          </div>
          <Space>
            <Tag color="geekblue" bordered={false} style={{ margin: 0, borderRadius: 999, padding: '3px 10px' }}>
              数据截至 {data.period.to}
            </Tag>
            <Button className="nx-hero-btn" icon={<ReloadOutlined />} loading={q.isFetching} onClick={() => void q.refetch()}>
              刷新数据
            </Button>
          </Space>
        </div>
        <div className="nx-bi-insight-list" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '6px 20px' }}>
          {insights.map((text) => (
            <div key={text} className="nx-bi-insight">{text}</div>
          ))}
        </div>
      </div>

      <Tabs activeKey={tab} onChange={setTab} items={tabItems} destroyOnHidden={false} />
    </div>
  );
}

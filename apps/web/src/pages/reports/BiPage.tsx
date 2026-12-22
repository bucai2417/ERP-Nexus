import { useI18n } from '../../i18n';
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

const STATUS_COLOR: Record<string, string> = {
  DRAFT: '#cbd5e1',
  PENDING_APPROVAL: '#818cf8',
  APPROVED: '#34d399',
  REJECTED: '#fb7185',
  COMPLETED: '#22c55e',
  CANCELLED: '#94a3b8',
};

const SALES_COLOR = '#6366f1';
const PURCHASE_COLOR = '#06b6d4';

const MATCH_COLOR: Record<string, string> = {
  MATCHED: 'green',
  RECEIPT_PENDING: 'blue',
  RECEIPT_OVER: 'orange',
  INVOICE_PENDING: 'default',
  INVOICE_VARIANCE: 'red',
};

function currentLocale(): string {
  return typeof localStorage !== 'undefined' && localStorage.getItem('nx_locale') === 'en-US' ? 'en-US' : 'zh-CN';
}

function shortMoney(value: string | number): string {
  const n = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(n)) return '—';
  const locale = currentLocale();
  if (locale.startsWith('zh')) {
    if (Math.abs(n) >= 100000000) return `${(n / 100000000).toFixed(2)}亿`;
    if (Math.abs(n) >= 10000) return `${(n / 10000).toFixed(1)}万`;
  } else {
    if (Math.abs(n) >= 1000000000) return `${(n / 1000000000).toFixed(2)}B`;
    if (Math.abs(n) >= 1000000) return `${(n / 1000000).toFixed(1)}M`;
    if (Math.abs(n) >= 1000) return `${(n / 1000).toFixed(1)}K`;
  }
  return n.toLocaleString(locale, { maximumFractionDigits: 2 });
}

function money(value: string | number): string {
  return Number(value).toLocaleString(currentLocale(), { minimumFractionDigits: 2, maximumFractionDigits: 2 });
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
  const { t } = useI18n();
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
      <svg className="nx-bi-chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={t('bi.trendAria')}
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
            {t('reports.monthLabel', { n: Number(month.slice(5)) })}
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
          {sales && <div><span style={{ color: '#4F46E5', fontWeight: 600 }}>● {t('bi.sales')}</span> {money(salesValues[active])}</div>}
          {purchase && <div><span style={{ color: '#0891B2', fontWeight: 600 }}>● {t('bi.purchase')}</span> {money(purchaseValues[active])}</div>}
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
  const { t } = useI18n();
  return (
    <SegmentDonut
      centerLabel={t('bi.orderTotal')}
      segments={statuses.map((row) => ({
        label: STATUS_COLOR[row.status] ? t('orderStatus.' + row.status) : row.status,
        count: row.count,
        color: STATUS_COLOR[row.status] ?? '#cbd5e1',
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
  const { t } = useI18n();
  return (
    <Table
      size="small"
      rowKey={(row) => `${row.warehouseName ?? ''}-${row.materialCode ?? ''}`}
      pagination={false}
      dataSource={rows}
      locale={{ emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={t('bi.lowStockEmpty')} /> }}
      columns={[
        { title: t('inventory.column.warehouse'), dataIndex: 'warehouseName', render: (v: string | null) => v || '—' },
        { title: t('inventory.column.materialCode'), dataIndex: 'materialCode', render: (v: string | null) => v || '—' },
        { title: t('inventory.column.materialName'), dataIndex: 'materialName', render: (v: string | null) => v || '—' },
        { title: t('inventory.column.balanceQty'), dataIndex: 'qty', align: 'right' as const, className: 'num', render: money },
        { title: t('bi.column.reservedQty'), dataIndex: 'reservedQty', align: 'right' as const, className: 'num', render: money },
        {
          title: t('bi.column.available'),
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
  const { t } = useI18n();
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
  if (!allowed) return <Result status="403" title={t('bi.noPermission')} />;
  if (q.isError) {
    return (
      <Result status="error" title={t('bi.loadFailed')}
        subTitle={q.error instanceof Error ? q.error.message : undefined}
        extra={<Button onClick={() => void q.refetch()}>{t('bi.retry')}</Button>} />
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
      ? t('bi.insight.noCompare')
      : t('bi.insight.salesRate', { amount: shortMoney(salesCurrent), direction: t(salesRate >= 0 ? 'bi.insight.up' : 'bi.insight.down'), rate: Math.abs(salesRate).toFixed(1) }));
  }
  if (topCustomer && sales12 > 0) {
    insights.push(t('bi.insight.topCustomer', { name: topCustomer.name, share: share(Number(topCustomer.amount), sales12) }));
  }
  if (data.finance) {
    insights.push(t('bi.insight.receivable', { amount: shortMoney(Number(data.finance.receivableOutstanding)), rate: data.finance.collectionRate }));
  }
  if (data.inventory?.lowStock.length) {
    insights.push(t('bi.insight.lowStock', { n: data.inventory.lowStock.length }));
  }

  const kpis = (
    <div className="nx-bi-kpis">
      {data.sales && (
        <Kpi label={t('bi.kpi.salesMonth')} value={shortMoney(salesCurrent)}
          sub={salesRate === null ? t('bi.kpi.noPrevSales') : t('bi.kpi.mom', { arrow: salesRate >= 0 ? '↑' : '↓', rate: Math.abs(salesRate).toFixed(1) })}
          tone={salesRate === null ? undefined : salesRate >= 0 ? '#15803d' : '#b91c1c'} />
      )}
      {data.purchase && (
        <Kpi label={t('bi.kpi.purchaseMonth')} value={shortMoney(purchaseCurrent)}
          sub={purchaseRate === null ? t('bi.kpi.noPrevPurchase') : t('bi.kpi.mom', { arrow: purchaseRate >= 0 ? '↑' : '↓', rate: Math.abs(purchaseRate).toFixed(1) })}
          tone={purchaseRate === null ? undefined : purchaseRate >= 0 ? '#15803d' : '#b91c1c'} />
      )}
      {data.finance && (
        <Kpi label={t('bi.kpi.collectionRate')} value={`${data.finance.collectionRate}%`}
          sub={t('bi.kpi.receivablePayable', { unpaid: shortMoney(Number(data.finance.receivableOutstanding)), payable: shortMoney(Number(data.finance.payableOutstanding)) })} />
      )}
      {data.inventory && (
        <Kpi label={t('bi.kpi.inventoryValue')} value={shortMoney(Number(data.inventory.totalValue))}
          sub={t('bi.kpi.warehouseLowStock', { warehouses: data.inventory.summary.warehouseCount, lowStock: data.inventory.summary.lowStockCount })} />
      )}
    </div>
  );

  const overviewTab = (
    <div>
      {kpis}
      <div className="nx-bi-grid">
        <ChartCard className="nx-bi-span-8" title={t('bi.card.trend')}
          extra={
            <Space size={14}>
              <span style={{ fontSize: 12, color: '#64748b', fontWeight: 400 }}><span style={{ color: SALES_COLOR }}>●</span> {t('bi.card.salesExclTax')}</span>
              <span style={{ fontSize: 12, color: '#64748b', fontWeight: 400 }}><span style={{ color: PURCHASE_COLOR }}>●</span> {t('bi.card.purchaseExclTax')}</span>
            </Space>
          }>
          {data.sales || data.purchase
            ? <TrendChart months={months} sales={data.sales?.trend ?? null} purchase={data.purchase?.trend ?? null} />
            : <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={t('bi.noSalesOrPurchase')} />}
        </ChartCard>
        <ChartCard className="nx-bi-span-4" title={t('bi.card.funds')}>
          {data.finance ? (
            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13 }}>
                <span style={{ color: '#64748b' }}>{t('bi.receivableProgress')}</span>
                <strong className="num" style={{ color: SALES_COLOR }}>{data.finance.collectionRate}%</strong>
              </div>
              <div className="nx-bi-progress">
                <div style={{ width: `${Math.min(100, Math.max(0, Number(data.finance.collectionRate)))}%`, background: 'linear-gradient(90deg, #6366f1, #a5b4fc)' }} />
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                {[
                  [t('bi.fin.receivableTotal'), data.finance.receivableTotal, '#0f172a'],
                  [t('bi.fin.receivedTotal'), data.finance.receivedTotal, '#15803d'],
                  [t('bi.fin.receivableOutstanding'), data.finance.receivableOutstanding, '#b45309'],
                  [t('bi.fin.payableOutstanding'), data.finance.payableOutstanding, '#be123c'],
                ].map(([label, value, color]) => (
                  <div key={label}>
                    <div style={{ fontSize: 11, color: '#94a3b8' }}>{label}</div>
                    <div className="num" style={{ fontSize: 17, fontWeight: 650, color }}>{shortMoney(Number(value))}</div>
                  </div>
                ))}
              </div>
              {data.finance.mixedCurrency && <Text type="secondary" style={{ fontSize: 11 }}>{t('bi.mixedCurrency')}</Text>}
              <div className="nx-bi-insight-list">
                <div className="nx-bi-insight">{t('bi.payableInsight', { total: shortMoney(Number(data.finance.payableTotal)), paid: shortMoney(Number(data.finance.paidTotal)) })}</div>
              </div>
            </div>
          ) : <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={t('bi.noLedgerPermission')} />}
        </ChartCard>
        <ChartCard className="nx-bi-span-4" title={t('bi.card.salesStatus')}>
          {data.sales ? <DonutChart statuses={data.sales.statusCounts} /> : <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={t('bi.noSalesPermission')} />}
        </ChartCard>
        <ChartCard className="nx-bi-span-4" title={t('bi.card.purchaseStatus')}>
          {data.purchase ? <DonutChart statuses={data.purchase.statusCounts} /> : <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={t('bi.noPurchasePermission')} />}
        </ChartCard>
        <ChartCard className="nx-bi-span-4" title={t('bi.card.inventoryValue')}>
          {data.inventory ? (
            <RankBars
              rows={data.inventory.warehouseValues.map((row) => ({ name: row.warehouseName, amount: row.value, extra: t('bi.qtyExtra', { qty: money(row.qty) }) }))}
              color="linear-gradient(90deg, #0ea5e9, #67e8f9)"
              emptyText={t('bi.noInventoryValue')}
            />
          ) : <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={t('bi.noInventoryPermission')} />}
        </ChartCard>
        <ChartCard className="nx-bi-span-6" title={t('bi.card.topCustomers')}
          extra={<Text type="secondary" style={{ fontSize: 12, fontWeight: 400 }}>{t('bi.rankBasis')}</Text>}>
          {data.sales ? (
            <RankBars
              rows={data.sales.topCustomers.map((row: BiRankRow) => ({ name: row.name, amount: row.amount, extra: t('bi.ordersExtra', { n: row.orders }) }))}
              color="linear-gradient(90deg, #6366f1, #a5b4fc)"
              emptyText={t('bi.noSalesData')}
            />
          ) : <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={t('bi.noSalesPermission')} />}
        </ChartCard>
        <ChartCard className="nx-bi-span-6" title={t('bi.card.topSuppliers')}
          extra={<Text type="secondary" style={{ fontSize: 12, fontWeight: 400 }}>{t('bi.rankBasis')}</Text>}>
          {data.purchase ? (
            <RankBars
              rows={data.purchase.topSuppliers.map((row: BiRankRow) => ({ name: row.name, amount: row.amount, extra: t('bi.ordersExtra', { n: row.orders }) }))}
              color="linear-gradient(90deg, #06b6d4, #67e8f9)"
              emptyText={t('bi.noPurchaseData')}
            />
          ) : <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={t('bi.noPurchasePermission')} />}
        </ChartCard>
        <ChartCard className="nx-bi-span-12" title={t('bi.card.lowStock')}
          extra={<Tag color={data.inventory?.lowStock.length ? 'orange' : 'green'} bordered={false}>{data.inventory ? t('bi.itemsCount', { n: data.inventory.lowStock.length }) : '—'}</Tag>}>
          {data.inventory ? <LowStockTable rows={data.inventory.lowStock} /> : <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={t('bi.noInventoryPermission')} />}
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
        <Kpi label={t('bi.kpi.salesMonth')} value={shortMoney(salesCurrent)}
          sub={salesRate === null ? t('bi.kpi.noPrevSales') : t('bi.kpi.mom', { arrow: salesRate >= 0 ? '↑' : '↓', rate: Math.abs(salesRate).toFixed(1) })}
          tone={salesRate === null ? undefined : salesRate >= 0 ? '#15803d' : '#b91c1c'} />
        <Kpi label={t('bi.kpi.sales12')} value={shortMoney(sales12)} sub={t('bi.kpi.approvedCompletedOrders')} />
        <Kpi label={t('bi.kpi.validOrders')} value={String(salesValidOrders)} sub={t('bi.kpi.approvedCompleted')} />
        <Kpi label={t('bi.kpi.topCustomerShare')} value={topCustomer ? share(Number(topCustomer.amount), sales12) : '—'} sub={topCustomer?.name ?? t('bi.noCustomer')} />
      </div>
      <div className="nx-bi-grid">
        <ChartCard className="nx-bi-span-8" title={t('bi.card.salesTrend')}
          extra={<span style={{ fontSize: 12, color: '#64748b', fontWeight: 400 }}><span style={{ color: SALES_COLOR }}>●</span> {t('bi.salesAmountExclTax')}</span>}>
          <TrendChart months={months} sales={data.sales?.trend ?? []} purchase={null} />
        </ChartCard>
        <ChartCard className="nx-bi-span-4" title={t('bi.card.salesStatus')}>
          <DonutChart statuses={data.sales?.statusCounts ?? []} />
        </ChartCard>
        <ChartCard className="nx-bi-span-12" title={t('bi.card.topCustomers')}>
          <RankBars
            rows={(data.sales?.topCustomers ?? []).map((row: BiRankRow) => ({ name: row.name, amount: row.amount, extra: t('bi.ordersExtra', { n: row.orders }) }))}
            color="linear-gradient(90deg, #6366f1, #a5b4fc)"
            emptyText={t('bi.noSalesData')}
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
        <Kpi label={t('bi.kpi.purchaseMonth')} value={shortMoney(purchaseCurrent)}
          sub={purchaseRate === null ? t('bi.kpi.noPrevPurchase') : t('bi.kpi.mom', { arrow: purchaseRate >= 0 ? '↑' : '↓', rate: Math.abs(purchaseRate).toFixed(1) })}
          tone={purchaseRate === null ? undefined : purchaseRate >= 0 ? '#15803d' : '#b91c1c'} />
        <Kpi label={t('bi.kpi.purchase12')} value={shortMoney(purchase12)} sub={t('bi.kpi.approvedCompletedOrders')} />
        <Kpi label={t('bi.kpi.validOrders')} value={String(purchaseValidOrders)} sub={t('bi.kpi.approvedCompleted')} />
        <Kpi label={t('bi.kpi.topSupplierShare')} value={topSupplier ? share(Number(topSupplier.amount), purchase12) : '—'} sub={topSupplier?.name ?? t('bi.noSupplier')} />
      </div>
      <div className="nx-bi-grid">
        <ChartCard className="nx-bi-span-8" title={t('bi.card.purchaseTrend')}
          extra={<span style={{ fontSize: 12, color: '#64748b', fontWeight: 400 }}><span style={{ color: PURCHASE_COLOR }}>●</span> {t('bi.purchaseAmountExclTax')}</span>}>
          <TrendChart months={months} sales={null} purchase={data.purchase?.trend ?? []} />
        </ChartCard>
        <ChartCard className="nx-bi-span-4" title={t('bi.card.purchaseStatus')}>
          <DonutChart statuses={data.purchase?.statusCounts ?? []} />
        </ChartCard>
        <ChartCard className="nx-bi-span-12" title={t('bi.card.topSuppliers')}>
          <RankBars
            rows={(data.purchase?.topSuppliers ?? []).map((row: BiRankRow) => ({ name: row.name, amount: row.amount, extra: t('bi.ordersExtra', { n: row.orders }) }))}
            color="linear-gradient(90deg, #06b6d4, #67e8f9)"
            emptyText={t('bi.noPurchaseData')}
          />
        </ChartCard>
        <ChartCard className="nx-bi-span-12" title={t('bi.card.threeWayMatch')}
          extra={match.data ? (
            <Tag color={match.data.exceptionCount ? 'orange' : 'green'} bordered={false}>
              {t('bi.matchSummary', { matched: match.data.matched, total: match.data.total, tolerance: money(match.data.tolerance) })}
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
                { title: t('bi.column.purchaseOrder'), dataIndex: 'documentNo', width: 140 },
                { title: t('bi.column.supplier'), dataIndex: 'supplierName', render: (v: string | null) => v || '—' },
                { title: t('inventory.column.businessDate'), dataIndex: 'businessDate', width: 100 },
                { title: t('bi.column.orderAmount'), dataIndex: 'orderAmount', align: 'right' as const, className: 'num', render: money },
                { title: t('bi.column.receivedAmount'), dataIndex: 'receivedAmount', align: 'right' as const, className: 'num', render: money },
                { title: t('bi.column.receiptVariance'), dataIndex: 'receiptVariance', align: 'right' as const, className: 'num', render: (v: string) => <span style={{ color: Number(v) < 0 ? '#b45309' : Number(v) > 0 ? '#be123c' : '#94a3b8' }}>{money(v)}</span> },
                { title: t('bi.column.invoicedAmount'), dataIndex: 'invoicedAmount', align: 'right' as const, className: 'num', render: money },
                { title: t('bi.column.invoiceVariance'), dataIndex: 'invoiceVariance', align: 'right' as const, className: 'num', render: (v: string) => <span style={{ color: Math.abs(Number(v)) > 0.01 ? '#dc2626' : '#94a3b8' }}>{money(v)}</span> },
                {
                  title: t('bi.column.matchStatus'),
                  dataIndex: 'status',
                  width: 100,
                  render: (v: string) => {
                    const color = MATCH_COLOR[v] ?? 'default';
                    return <Tag color={color} bordered={false}>{MATCH_COLOR[v] ? t('bi.match.' + v) : v}</Tag>;
                  },
                },
              ]}
            />
          ) : <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={t(match.isLoading ? 'bi.loading' : 'bi.noMatchedOrders')} />}
        </ChartCard>
      </div>
    </div>
  );

  const inventoryTab = (
    <div>
      {data.inventory ? (
        <>
          <div className="nx-bi-kpis">
            <Kpi label={t('bi.kpi.inventoryValue')} value={shortMoney(Number(data.inventory.totalValue))} sub={t('bi.kpi.rollingCost')} />
            <Kpi label={t('bi.kpi.warehouses')} value={String(data.inventory.summary.warehouseCount)} sub={t('bi.kpi.warehousesSub')} />
            <Kpi label={t('bi.kpi.recordsMovements')} value={`${data.inventory.summary.balanceCount} / ${data.inventory.summary.transactionCount}`} />
            <Kpi label={t('bi.kpi.lowStockCombos')} value={String(data.inventory.summary.lowStockCount)} tone={data.inventory.summary.lowStockCount ? '#d97706' : undefined} sub={t('bi.kpi.availableLEZero')} />
          </div>
          <div className="nx-bi-grid">
            <ChartCard className="nx-bi-span-8" title={t('bi.card.warehouseValues')}>
              <RankBars
                rows={data.inventory.warehouseValues.map((row) => ({ name: row.warehouseName, amount: row.value, extra: t('bi.qtyExtra', { qty: money(row.qty) }) }))}
                color="linear-gradient(90deg, #0ea5e9, #67e8f9)"
                emptyText={t('bi.noInventoryValue')}
              />
            </ChartCard>
            <ChartCard className="nx-bi-span-4" title={t('bi.card.byUom')}>
              {data.inventory.summary.quantityByUnit.length ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  {data.inventory.summary.quantityByUnit.map((row) => (
                    <div key={row.unit} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '8px 0', borderBottom: '1px solid #f1f5f9' }}>
                      <span style={{ color: '#64748b' }}>{row.unit}</span>
                      <b className="num">{money(row.quantity)}</b>
                    </div>
                  ))}
                </div>
              ) : <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={t('bi.noBalances')} />}
            </ChartCard>
            <ChartCard className="nx-bi-span-12" title={t('bi.card.lowStock')}
              extra={<Tag color={data.inventory.lowStock.length ? 'orange' : 'green'} bordered={false}>{t('bi.itemsCount', { n: data.inventory.lowStock.length })}</Tag>}>
              <LowStockTable rows={data.inventory.lowStock} />
            </ChartCard>
          </div>
        </>
      ) : <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={t('bi.noInventoryPermission')} />}
    </div>
  );

  const financeTab = (
    <div>
      {data.finance ? (
        <>
          <div className="nx-bi-kpis">
            <Kpi label={t('bi.kpi.receivableTotal')} value={shortMoney(Number(data.finance.receivableTotal))} sub={t('bi.kpi.received', { amount: shortMoney(Number(data.finance.receivedTotal)) })} />
            <Kpi label={t('bi.kpi.receivableOutstanding')} value={shortMoney(Number(data.finance.receivableOutstanding))} sub={t('bi.kpi.collectionRateSub', { rate: data.finance.collectionRate })} tone="#b45309" />
            <Kpi label={t('bi.kpi.payableTotal')} value={shortMoney(Number(data.finance.payableTotal))} sub={t('bi.kpi.paid', { amount: shortMoney(Number(data.finance.paidTotal)) })} />
            <Kpi label={t('bi.kpi.payableOutstanding')} value={shortMoney(Number(data.finance.payableOutstanding))} tone="#be123c" />
          </div>
          <div className="nx-bi-grid">
            <ChartCard className="nx-bi-span-6" title={t('bi.card.receivableAging')}>
              <AgingBars rows={data.finance.receivablesAging} color="linear-gradient(90deg, #6366f1, #a5b4fc)" />
            </ChartCard>
            <ChartCard className="nx-bi-span-6" title={t('bi.card.payableAging')}>
              <AgingBars rows={data.finance.payablesAging} color="linear-gradient(90deg, #f59e0b, #fcd34d)" />
            </ChartCard>
            <ChartCard className="nx-bi-span-6" title={t('bi.card.vat')}>
              {tax.data ? (
                <>
                  <div style={{ display: 'flex', gap: 18, flexWrap: 'wrap', marginBottom: 10, fontSize: 12 }}>
                    <span>{t('bi.tax.outputShort')} <b className="num">{shortMoney(Number(tax.data.outputVat))}</b></span>
                    <span>{t('bi.tax.inputShort')} <b className="num">{shortMoney(Number(tax.data.inputVat))}</b></span>
                    <span>{t(tax.data.credit !== '0.000000' ? 'bi.tax.creditShort' : 'bi.tax.payableShort')} <b className="num">{shortMoney(Number(tax.data.credit !== '0.000000' ? tax.data.credit : tax.data.payable))}</b></span>
                  </div>
                  <Table
                    size="small"
                    rowKey="month"
                    pagination={false}
                    dataSource={tax.data.monthly.slice(-6)}
                    locale={{ emptyText: t('bi.tax.noInvoices') }}
                    columns={[
                      { title: t('reports.tax.month'), dataIndex: 'month', width: 80 },
                      { title: t('reports.tax.output'), dataIndex: 'outputVat', align: 'right' as const, className: 'num', render: shortMoney },
                      { title: t('reports.tax.input'), dataIndex: 'inputVat', align: 'right' as const, className: 'num', render: shortMoney },
                      { title: t('reports.tax.payableCol'), dataIndex: 'payable', align: 'right' as const, className: 'num', render: shortMoney },
                    ]}
                  />
                </>
              ) : <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={t(tax.isLoading ? 'bi.loading' : 'bi.tax.noData')} />}
            </ChartCard>
            <ChartCard className="nx-bi-span-6" title={t('bi.card.financialBrief', { period: currentPeriod ?? '' })}>
              {!canLedger ? (
                <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={t('bi.noLedgerPermission2')} />
              ) : income.data && balance.data ? (
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 14 }}>
                  {[
                    [t('bi.fin.revenue'), income.data.totalRevenue, '#0f172a'],
                    [t('bi.fin.expense'), income.data.totalExpense, '#b45309'],
                    [t('bi.fin.netProfit'), income.data.netProfit, Number(income.data.netProfit) >= 0 ? '#15803d' : '#b91c1c'],
                    [t('bi.fin.totalAssets'), balance.data.totalAssets, '#0f172a'],
                    [t('bi.fin.totalLiabilities'), balance.data.totalLiabilities, '#b45309'],
                    [t('bi.fin.totalEquity'), balance.data.totalEquity, '#4f46e5'],
                  ].map(([label, value, color]) => (
                    <div key={label}>
                      <div style={{ fontSize: 11, color: '#94a3b8' }}>{label}</div>
                      <div className="num" style={{ fontSize: 18, fontWeight: 650, color }}>{shortMoney(Number(value))}</div>
                    </div>
                  ))}
                  <div style={{ gridColumn: '1 / -1' }}>
                    <Tag color={balance.data.balanced ? 'green' : 'red'} bordered={false}>{t(balance.data.balanced ? 'bi.fin.balanced' : 'bi.fin.unbalanced')}</Tag>
                  </div>
                </div>
              ) : <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={t(income.isLoading || balance.isLoading ? 'bi.loading' : 'bi.noStatements')} />}
            </ChartCard>
          </div>
        </>
      ) : <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={t('bi.noLedgerPermission')} />}
    </div>
  );

  const operationsTab = (
    <div>
      <div className="nx-bi-kpis">
        <Kpi label={t('bi.kpi.myApprovals')} value={workflow.data ? String(workflow.data.pendingTaskCount) : '—'} sub={t('bi.kpi.myApprovalsSub')} />
        <Kpi label={t('bi.kpi.myRunning')} value={workflow.data ? String(workflow.data.myInstanceRunning) : '—'} sub={t('bi.kpi.myTotal', { n: workflow.data?.myInstanceTotal ?? '—' })} />
        <Kpi label={t('bi.kpi.alertTotal')} value={alerts.data ? String(alerts.data.total) : canAlerts ? '—' : t('bi.noPermissionShort')} sub={t('bi.kpi.alertRealtime')} />
        <Kpi label={t('bi.kpi.alertCritical')} value={alerts.data ? String(alerts.data.counts.critical) : canAlerts ? '—' : t('bi.noPermissionShort')} tone={alerts.data?.counts.critical ? '#dc2626' : undefined} />
      </div>
      <div className="nx-bi-grid">
        <ChartCard className="nx-bi-span-4" title={t('bi.card.myApprovals')}>
          {workflow.data ? (
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
              {[
                [t('bi.wf.approved'), workflow.data.myInstanceApproved],
                [t('bi.wf.rejected'), workflow.data.myInstanceRejected],
                [t('bi.wf.withdrawn'), workflow.data.myInstanceWithdrawn],
                [t('bi.wf.delegated'), workflow.data.delegatedTaskCount],
              ].map(([label, value]) => (
                <div key={String(label)}>
                  <div style={{ fontSize: 11, color: '#94a3b8' }}>{label}</div>
                  <div className="num" style={{ fontSize: 20, fontWeight: 650 }}>{value}</div>
                </div>
              ))}
            </div>
          ) : <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={t('bi.noApprovalData')} />}
        </ChartCard>
        <ChartCard className="nx-bi-span-4" title={t('bi.card.alertLevels')}>
          {alerts.data ? (
            <SegmentDonut
              centerLabel={t('bi.alertTotalCenter')}
              segments={[
                { label: t('bi.level.CRITICAL'), count: alerts.data.counts.critical, color: '#ef4444' },
                { label: t('bi.level.WARNING'), count: alerts.data.counts.warning, color: '#f59e0b' },
                { label: t('bi.level.INFO'), count: alerts.data.counts.info, color: '#3b82f6' },
              ]}
            />
          ) : <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={t(canAlerts ? 'bi.noAlertData' : 'bi.noAlertPermission')} />}
        </ChartCard>
        <ChartCard className="nx-bi-span-4" title={t('bi.card.approvalRisk')}>
          <div className="nx-bi-insight-list">
            <div className="nx-bi-insight">{t('bi.note.approval')}</div>
            <div className="nx-bi-insight">{t('bi.note.alerts')}</div>
            <div className="nx-bi-insight">{t('bi.note.goto')}</div>
          </div>
        </ChartCard>
        <ChartCard className="nx-bi-span-12" title={t('bi.card.alertDetails')}>
          {alerts.data?.items.length ? (
            <Table
              size="small"
              rowKey="id"
              pagination={false}
              dataSource={alerts.data.items.slice(0, 10)}
              scroll={{ x: 760 }}
              columns={[
                {
                  title: t('bi.column.level'),
                  dataIndex: 'severity',
                  width: 80,
                  render: (v: string) => <Tag color={v === 'CRITICAL' ? 'red' : v === 'WARNING' ? 'orange' : 'blue'} bordered={false}>{t('bi.level.' + v)}</Tag>,
                },
                { title: t('bi.column.type'), dataIndex: 'typeLabel', width: 120 },
                { title: t('bi.column.title'), dataIndex: 'title' },
                { title: t('bi.column.detail'), dataIndex: 'detail', ellipsis: true },
              ]}
            />
          ) : <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={t(canAlerts ? 'bi.noAlertsNow' : 'bi.noAlertPermission')} />}
        </ChartCard>
      </div>
    </div>
  );

  const tabItems = [
    { key: 'overview', label: t('bi.tab.overview'), children: overviewTab },
    ...(data.sales ? [{ key: 'sales', label: t('bi.tab.sales'), children: salesTab }] : []),
    ...(data.purchase ? [{ key: 'purchase', label: t('bi.tab.purchase'), children: purchaseTab }] : []),
    ...(data.inventory ? [{ key: 'inventory', label: t('bi.tab.inventory'), children: inventoryTab }] : []),
    ...(data.finance ? [{ key: 'finance', label: t('bi.tab.finance'), children: financeTab }] : []),
    { key: 'operations', label: t('bi.tab.operations'), children: operationsTab },
  ];

  return (
    <div>
      <div className="nx-bi-hero">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 16, flexWrap: 'wrap' }}>
          <div>
            <div className="nx-bi-hero-eyebrow">BUSINESS INTELLIGENCE</div>
            <Title level={3} style={{ margin: 0, color: '#0F172A', fontWeight: 750, letterSpacing: -0.4 }}>{t('bi.title')}</Title>
            <Text style={{ color: '#475569', fontSize: 13 }}>
              {t('bi.headerSub', { from: data.period.from, to: data.period.to })}
            </Text>
          </div>
          <Space>
            <Tag color="geekblue" bordered={false} style={{ margin: 0, borderRadius: 999, padding: '3px 10px' }}>
              {t('bi.dataAsOf', { to: data.period.to })}
            </Tag>
            <Button className="nx-hero-btn" icon={<ReloadOutlined />} loading={q.isFetching} onClick={() => void q.refetch()}>
              {t('bi.refresh')}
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

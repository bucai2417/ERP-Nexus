import {
  ArrowRightOutlined,
  AuditOutlined,
  CheckCircleOutlined,
  DollarOutlined,
  InboxOutlined,
  LineChartOutlined,
  ProfileOutlined,
  RiseOutlined,
  RobotOutlined,
  ShoppingCartOutlined,
  ThunderboltOutlined,
  WarningOutlined,
} from '@ant-design/icons';
import { useQuery } from '@tanstack/react-query';
import { Button, Card, Col, Empty, Row, Space, Table, Tag } from 'antd';
import { useNavigate } from 'react-router-dom';
import { PERMISSIONS } from '@nexus/shared';
import {
  alertsApi,
  authApi,
  briefingApi,
  financeApi,
  inventoryApi,
  reportsApi,
  salesApi,
  workflowApi,
  type BriefingData,
  type BriefingPoint,
  type OrderMetricData,
  type SalesOrderListItem,
} from '../services/api';
import { statusToneStyle } from '../theme';
import { useI18n } from '../i18n';

function decimalText(value: string) {
  const [whole, rest] = value.split('.');
  const fraction = rest?.replace(/0+$/, '');
  return whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',') + (fraction ? `.${fraction}` : '');
}

function lastMonths(endMonth: string, count = 6): string[] {
  const [y, m] = endMonth.split('-').map(Number);
  const arr: string[] = [];
  for (let i = count - 1; i >= 0; i--) {
    const d = new Date(Date.UTC(y, m - 1 - i, 1));
    arr.push(`${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`);
  }
  return arr;
}

function monthSum(amounts: OrderMetricData['amounts'], month: string): number {
  return amounts.filter((a) => a.month === month).reduce((sum, a) => sum + Number(a.total), 0);
}

function shortValue(n: number, locale: string): string {
  if (n === 0) return '0';
  if (locale === 'zh-CN' && Math.abs(n) >= 10000) return `${(n / 10000).toFixed(n >= 100000 ? 0 : 1)}万`;
  return n.toLocaleString(locale, { maximumFractionDigits: 2 });
}

const ORDER_STATUS_TONE: Record<string, string> = {
  DRAFT: 'neutral',
  PENDING_APPROVAL: 'info',
  APPROVED: 'success',
  REJECTED: 'danger',
  COMPLETED: 'success',
  CANCELLED: 'neutral',
};

function MiniBars({ metric }: { metric: OrderMetricData }) {
  const { t, locale } = useI18n();
  const months = lastMonths(metric.month, 6);
  const values = months.map((m) => monthSum(metric.amounts, m));
  const max = Math.max(...values, 1);
  if (!values.some((v) => v > 0)) {
    return <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={t('dashboard.salesTrend.empty')} />;
  }
  return (
    <div className="nx-bars">
      {months.map((m, i) => (
        <div className="nx-bars-col" key={m}>
          <span className="nx-bars-value">{values[i] > 0 ? shortValue(values[i], locale) : ''}</span>
          <div
            className={`nx-bars-bar${values[i] === 0 ? ' muted' : ''}`}
            style={{ height: `${values[i] > 0 ? Math.max((values[i] / max) * 100, 6) : 2}%` }}
          />
          <span className="nx-bars-label">{t('dashboard.month', { m: Number(m.slice(5)) })}</span>
        </div>
      ))}
    </div>
  );
}

function StatCard({
  icon,
  tint,
  label,
  value,
  suffix,
  sub,
}: {
  icon: React.ReactNode;
  tint: { background: string; color: string };
  label: string;
  value: string | number;
  suffix?: string;
  sub?: string;
}) {
  return (
    <div className="nx-stat">
      <div className="nx-stat-top">
        <span className="nx-stat-label">{label}</span>
        <span className="nx-stat-icon" style={tint}>
          {icon}
        </span>
      </div>
      <div className="nx-stat-value">
        {value}
        {suffix ? <small>{suffix}</small> : null}
      </div>
      <div className="nx-stat-sub">{sub ?? ' '}</div>
    </div>
  );
}

function BriefingPointList({
  title,
  variant,
  points,
  empty,
  colorOf,
}: {
  title: string;
  variant: 'is-highlight' | 'is-risk' | 'is-action';
  points: BriefingPoint[];
  empty: string;
  colorOf: (p: BriefingPoint) => string;
}) {
  const navigate = useNavigate();
  return (
    <div className={`nx-briefing-col ${variant}`} style={{ minWidth: 0 }}>
      <div style={{ fontSize: 12, fontWeight: 650, color: '#475569', marginBottom: 8 }}>{title}</div>
      {points.length === 0 ? (
        <div style={{ fontSize: 12, color: '#94A3B8', padding: '6px 0' }}>{empty}</div>
      ) : (
        points.slice(0, 4).map((p) => (
          <div
            key={p.title}
            onClick={() => navigate(p.link)}
            style={{
              padding: '6px 4px',
              cursor: 'pointer',
              borderBottom: '1px solid rgba(226, 232, 240, 0.7)',
              borderRadius: 6,
            }}
            title={p.detail}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <span style={{ width: 6, height: 6, borderRadius: 999, background: colorOf(p), flexShrink: 0 }} />
              <span style={{ fontSize: 13, color: '#0F172A', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {p.title}
              </span>
            </div>
          </div>
        ))
      )}
    </div>
  );
}

function BriefingCard({ data }: { data: BriefingData }) {
  const navigate = useNavigate();
  const { t } = useI18n();
  const fmt = (v: string) => decimalText(Number(v).toFixed(2));
  const tone = (rate: string | null) => (rate === null ? '#94A3B8' : Number(rate) >= 0 ? '#15803D' : '#B91C1C');
  const pointColor = (p: BriefingPoint) => ({ CRITICAL: '#DC2626', WARNING: '#D97706', INFO: '#4F46E5' })[p.severity];
  return (
    <Card
      size="small"
      className="nx-briefing-card"
      style={{ marginTop: 16 }}
      title={
        <span style={{ fontWeight: 650, color: '#0F172A' }}>
          <ThunderboltOutlined style={{ color: '#4F46E5', marginRight: 7 }} />
          {t('dashboard.briefing.title', { period: data.period })}
        </span>
      }
      extra={<a className="nx-link" onClick={() => navigate('/reports')}>{t('dashboard.briefing.viewReports')}</a>}
    >
      <Row gutter={[12, 12]}>
        {data.metrics.map((m) => (
          <Col xs={12} md={6} key={m.label}>
            <div className="nx-briefing-metric">
              <div style={{ fontSize: 12, color: '#64748B' }}>{m.label}</div>
              <div className="num" style={{ fontSize: 20, fontWeight: 750, color: '#0F172A', marginTop: 3 }}>
                {fmt(m.current)} <span style={{ fontSize: 12, fontWeight: 450, color: '#94A3B8' }}>{m.unit}</span>
              </div>
              <div className="num" style={{ fontSize: 12, color: tone(m.changeRate), marginTop: 3, fontWeight: 500 }}>
                {m.changeRate === null
                  ? m.previous === null ? t('dashboard.briefing.noPrevData') : t('dashboard.briefing.prevZero')
                  : t('dashboard.briefing.mom', { arrow: Number(m.changeRate) >= 0 ? '↑' : '↓', rate: Math.abs(Number(m.changeRate)) })}
              </div>
            </div>
          </Col>
        ))}
      </Row>
      <Row gutter={[12, 12]} style={{ marginTop: 12 }}>
        <Col xs={24} md={8}>
          <BriefingPointList title={t('dashboard.briefing.highlights')} variant="is-highlight" points={data.highlights} empty={t('dashboard.briefing.noHighlights')} colorOf={() => '#15803D'} />
        </Col>
        <Col xs={24} md={8}>
          <BriefingPointList title={t('dashboard.briefing.risks')} variant="is-risk" points={data.risks} empty={t('dashboard.briefing.noRisks')} colorOf={pointColor} />
        </Col>
        <Col xs={24} md={8}>
     <BriefingPointList title={t('dashboard.briefing.todos')} variant="is-action" points={data.todos} empty={t('dashboard.briefing.noTodos')} colorOf={() => '#4F46E5'} />
        </Col>
      </Row>
    </Card>
  );
}

export function Dashboard() {
  const navigate = useNavigate();
  const { t, locale } = useI18n();
  const me = useQuery({ queryKey: ['me'], queryFn: authApi.me });
  const permissions = new Set(me.data?.user.permissions ?? []);
  const isAdmin = (me.data?.user.roles ?? []).includes('ADMIN');
  const can = (code: string) => isAdmin || permissions.has(code);
  const canReports = can(PERMISSIONS.REPORT_DASHBOARD_VIEW);
  const canFinance = can(PERMISSIONS.FINANCE_PAYMENT_VIEW);
  const canInventory = can(PERMISSIONS.INVENTORY_STOCK_VIEW);
  const canSales = can(PERMISSIONS.SALES_ORDER_VIEW);
  const canAlerts = can(PERMISSIONS.ALERT_VIEW);
  const canAi = can(PERMISSIONS.AI_ASSISTANT_USE);

  const summary = useQuery({ queryKey: ['workflow', 'summary'], queryFn: workflowApi.summary });
  const myTasks = useQuery({
    queryKey: ['workflow', 'my-tasks', 'dashboard'],
    queryFn: () => workflowApi.myTasks({ page: 1, size: 6 }),
  });
  const reports = useQuery({ queryKey: ['overview', 'orders'], queryFn: reportsApi.orders, enabled: canReports });
  const finance = useQuery({ queryKey: ['finance', 'summary'], queryFn: financeApi.summary, enabled: canFinance });
  const inventory = useQuery({ queryKey: ['inventory', 'summary'], queryFn: inventoryApi.summary, enabled: canInventory });
  const recentOrders = useQuery({
    queryKey: ['overview', 'recent-sales'],
    queryFn: () => salesApi.orders({ page: 1, size: 5 }),
    enabled: canSales,
  });
  const alerts = useQuery({ queryKey: ['alerts', 'dashboard'], queryFn: alertsApi.list, enabled: canAlerts });
  const briefing = useQuery({ queryKey: ['briefing'], queryFn: briefingApi.get, staleTime: 60000 });

  const displayName = me.data?.user.displayName ?? '';
  const hour = new Date().getHours();
  const greeting = hour < 12
    ? t('dashboard.greeting.morning')
    : hour < 18
      ? t('dashboard.greeting.afternoon')
      : t('dashboard.greeting.evening');
  const todayText = new Date().toLocaleDateString(locale, {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    weekday: 'long',
  });

  const canPurchase = can(PERMISSIONS.PURCHASE_ORDER_VIEW);
  const canMasterdata =
    can(PERMISSIONS.MASTERDATA_CUSTOMER_VIEW) ||
    can(PERMISSIONS.MASTERDATA_SUPPLIER_VIEW) ||
    can(PERMISSIONS.MASTERDATA_MATERIAL_VIEW);
  const canFinanceAny =
    canFinance ||
    can(PERMISSIONS.FINANCE_LEDGER_VIEW) ||
    can(PERMISSIONS.FINANCE_INVOICE_VIEW) ||
    can(PERMISSIONS.FINANCE_PERIOD_VIEW);

  const sales = reports.data?.sales;
  const salesMonth = sales ? monthSum(sales.amounts, sales.month) : null;
  const lowStockCount = inventory.data?.lowStockCount ?? 0;
  const alertItems = alerts.data?.items ?? [];
  const severityColor: Record<string, string> = { CRITICAL: '#DC2626', WARNING: '#D97706', INFO: '#4F46E5' };

  const quickTiles = [
    ...(canSales
      ? [{ label: t('dashboard.quick.sales'), sub: t('dashboard.quick.salesSub'), path: '/sales/orders', icon: <ShoppingCartOutlined />, bg: '#EEF2FF', color: '#4F46E5' }]
      : []),
    ...(canPurchase
      ? [{ label: t('dashboard.quick.purchase'), sub: t('dashboard.quick.purchaseSub'), path: '/purchase/orders', icon: <InboxOutlined />, bg: '#ECFEFF', color: '#0891B2' }]
      : []),
    ...(canInventory
      ? [{ label: t('dashboard.quick.inventory'), sub: t('dashboard.quick.inventorySub'), path: '/inventory', icon: <InboxOutlined />, bg: '#ECFDF5', color: '#059669' }]
      : []),
    ...(canFinanceAny
      ? [{ label: t('dashboard.quick.finance'), sub: t('dashboard.quick.financeSub'), path: '/finance', icon: <DollarOutlined />, bg: '#F5F3FF', color: '#7C3AED' }]
      : []),
    { label: t('dashboard.quick.workflow'), sub: t('dashboard.quick.workflowSub'), path: '/workflow', icon: <AuditOutlined />, bg: '#FFFBEB', color: '#D97706' },
    ...(canMasterdata
      ? [{ label: t('dashboard.quick.masterdata'), sub: t('dashboard.quick.masterdataSub'), path: '/masterdata', icon: <ProfileOutlined />, bg: '#F0F9FF', color: '#0284C7' }]
      : []),
    ...(canReports
      ? [{ label: t('dashboard.quick.bi'), sub: t('dashboard.quick.biSub'), path: '/bi', icon: <LineChartOutlined />, bg: '#EEF2FF', color: '#4338CA' }]
      : []),
    ...(canAlerts
      ? [{ label: t('dashboard.quick.alerts'), sub: t('dashboard.quick.alertsSub'), path: '/alerts', icon: <WarningOutlined />, bg: '#FEF2F2', color: '#DC2626' }]
      : []),
  ].slice(0, 8);

  return (
    <div>
      <div className="nx-hero">
        <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 16, flexWrap: 'wrap' }}>
          <div>
            <div className="nx-hero-eyebrow">{t('dashboard.eyebrow')}</div>
            <h1 className="nx-hero-title">
              {greeting}，{displayName || t('dashboard.welcomeBack')}
            </h1>
            <div className="nx-hero-desc">
              {todayText} · {t('dashboard.heroDesc')}
            </div>
          </div>
          <Space wrap>
            {canReports && (
              <Button className="nx-hero-btn" icon={<LineChartOutlined />} onClick={() => navigate('/bi')}>
                {t('dashboard.bi')}
              </Button>
            )}
            {canAi && (
              <Button className="nx-hero-btn-primary" icon={<RobotOutlined />} onClick={() => navigate('/ai')}>
                {t('dashboard.askAi')}
              </Button>
            )}
          </Space>
        </div>
        <div className="nx-hero-chips">
          <span className="nx-hero-chip" style={{ cursor: 'pointer' }} onClick={() => navigate('/workflow')}>
            <span style={{ width: 6, height: 6, borderRadius: 999, background: '#4F46E5' }} />
            {t('dashboard.chip.pending')} <strong className="num">{summary.data?.pendingTaskCount ?? 0}</strong> {t('dashboard.chip.pendingUnit')}
          </span>
          {canAlerts && (
      <span className="nx-hero-chip" style={{ cursor: 'pointer' }} onClick={() => navigate('/alerts')}>
              <span
                style={{
                  width: 6,
                  height: 6,
                  borderRadius: 999,
                  background: (alerts.data?.counts.critical ?? 0) > 0 ? '#DC2626' : '#10B981',
                }}
              />
              {t('dashboard.chip.alerts')} <strong className="num">{alerts.data?.total ?? 0}</strong> {t('dashboard.chip.alertsUnit')}
            </span>
          )}
          {canFinance && finance.data && (
            <span className="nx-hero-chip" style={{ cursor: 'pointer' }} onClick={() => navigate('/finance')}>
              <span style={{ width: 6, height: 6, borderRadius: 999, background: '#06B6D4' }} />
              {t('dashboard.chip.collectionRate')} <strong className="num">{finance.data.collectionRate}%</strong>
            </span>
          )}
        </div>
      </div>

      <div className="nx-metrics">
        {canReports && (
          <StatCard
            icon={<RiseOutlined />}
            tint={{ background: '#EEF2FF', color: '#4F46E5' }}
            label={t('dashboard.stat.sales')}
            value={salesMonth === null ? '—' : decimalText(salesMonth.toFixed(2))}
            suffix="CNY"
            sub={t('dashboard.stat.salesSub')}
          />
        )}
        {canFinance && (
          <StatCard
            icon={<CheckCircleOutlined />}
            tint={{ background: '#ECFDF5', color: '#059669' }}
            label={t('dashboard.stat.collection')}
            value={finance.data ? `${finance.data.collectionRate}%` : '—'}
            sub={finance.data ? t('dashboard.stat.collectionSub', { amount: decimalText(finance.data.receivedTotal) }) : undefined}
          />
        )}
        <StatCard
          icon={<AuditOutlined />}
          tint={{ background: '#F5F3FF', color: '#7C3AED' }}
          label={t('dashboard.stat.pending')}
          value={summary.data?.pendingTaskCount ?? '—'}
          sub={t('dashboard.stat.pendingSub')}
        />
        {canInventory && (
          <StatCard
            icon={<WarningOutlined />}
            tint={{ background: '#FFFBEB', color: '#D97706' }}
            label={t('dashboard.stat.lowStock')}
            value={lowStockCount}
            sub={t('dashboard.stat.lowStockSub')}
          />
        )}
      </div>

      {quickTiles.length > 0 && (
        <Card size="small" style={{ marginBottom: 16 }} title={<span style={{ fontWeight: 650 }}>{t('dashboard.quick.title')}</span>}>
          <div className="nx-quick-grid">
            {quickTiles.map((item) => (
              <div key={item.path} className="nx-quick-tile" onClick={() => navigate(item.path)}>
                <span className="nx-quick-icon" style={{ background: item.bg, color: item.color }}>
                  {item.icon}
                </span>
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div style={{ fontSize: 13.5, fontWeight: 650, color: '#0F172A' }}>{item.label}</div>
                  <div style={{ fontSize: 12, color: '#64748B', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                    {item.sub}
                  </div>
                </div>
                <ArrowRightOutlined style={{ fontSize: 11, color: '#94A3B8' }} />
              </div>
            ))}
          </div>
        </Card>
      )}

      {briefing.data && briefing.data.metrics.length > 0 && <BriefingCard data={briefing.data} />}

      <Row gutter={[16, 16]} style={{ marginTop: 16 }}>
        {canReports && (
        <Col xs={24} lg={16}>
          <Card
            size="small"
            title={<span style={{ fontWeight: 650 }}>{t('dashboard.salesTrend')}</span>}
            extra={
              <a className="nx-link" onClick={() => navigate('/reports')}>
                {t('dashboard.briefing.viewReports')}
              </a>
            }
          >
            {sales ? <MiniBars metric={sales} /> : <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={t('common.loading')} />}
          </Card>
        </Col>
        )}
        <Col xs={24} lg={canReports ? 8 : 24}>
          <Card
            size="small"
            style={{ height: '100%' }}
            title={<span style={{ fontWeight: 650 }}>{t('dashboard.myApprovals')}</span>}
            extra={
              <a className="nx-link" onClick={() => navigate('/workflow')}>
                {t('common.viewAll')}
              </a>
            }
          >
            {myTasks.data && myTasks.data.total > 0 ? (
              <div style={{ display: 'flex', flexDirection: 'column' }}>
                {myTasks.data.items.map((task) => (
                  <div
                    key={task.id}
                    className="nx-list-row"
                    onClick={() => navigate('/workflow')}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0, flex: 1 }}>
                      <span style={{ width: 8, height: 8, borderRadius: 999, background: '#6366F1', flexShrink: 0 }} />
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <div style={{ fontSize: 13, fontWeight: 550, color: '#0F172A', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {task.instance.title}
                        </div>
                        <div style={{ fontSize: 12, color: '#94A3B8' }}>
                          {task.nodeName} · {task.instance.initiatorName ?? ''}
                        </div>
                      </div>
                    </div>
                    <Tag style={{ margin: 0, border: 'none', background: '#EEF2FF', color: '#4338CA' }}>{t('dashboard.myApprovals.pending')}</Tag>
                  </div>
                ))}
                <div style={{ fontSize: 12, marginTop: 8, paddingLeft: 10 }}>
                  <a className="nx-link" onClick={() => navigate('/workflow')}>
                    {t('dashboard.myApprovals.viewAll', { n: myTasks.data.total })}
                  </a>
                </div>
              </div>
            ) : (
              <Empty description={myTasks.isLoading ? t('common.loading') : t('dashboard.myApprovals.empty')} image={Empty.PRESENTED_IMAGE_SIMPLE} />
            )}
          </Card>
        </Col>
      </Row>

      {(canSales || canAlerts) && (
      <Row gutter={[16, 16]} style={{ marginTop: 16 }}>
        {canSales && (
        <Col xs={24} lg={canSales && canAlerts ? 16 : 24}>
          <Card
            size="small"
            className="nx-table"
            title={<span style={{ fontWeight: 650 }}>{t('dashboard.recentOrders')}</span>}
            extra={
              <a className="nx-link" onClick={() => navigate('/sales/orders')}>
                {t('common.viewAll')}
              </a>
            }
          >
            <Table<SalesOrderListItem>
              size="small"
              rowKey="id"
              loading={recentOrders.isLoading}
              pagination={false}
              columns={[
                {
                  title: t('dashboard.recentOrders.orderNo'),
                  dataIndex: 'documentNo',
                  width: 150,
                  render: (v: string) => <a onClick={() => navigate('/sales/orders')}>{v}</a>,
                },
                { title: t('dashboard.recentOrders.customer'), dataIndex: 'customerName', ellipsis: true, render: (v: string | null) => v ?? '—' },
                { title: t('common.amount'), dataIndex: 'totalAmount', width: 120, align: 'right', className: 'num', render: decimalText },
                {
                  title: t('common.status'),
                  dataIndex: 'status',
                  width: 96,
                  render: (v: string) => {
                    const tone = ORDER_STATUS_TONE[v] ?? 'neutral';
                    return <Tag style={{ margin: 0, border: 'none', ...statusToneStyle[tone] }}>{t(`orderStatus.${v}`)}</Tag>;
                  },
                },
                { title: t('dashboard.recentOrders.businessDate'), dataIndex: 'businessDate', width: 110 },
              ]}
              dataSource={recentOrders.data?.items ?? []}
              locale={{ emptyText: <Empty description={t('dashboard.recentOrders.empty')} image={Empty.PRESENTED_IMAGE_SIMPLE} /> }}
            />
          </Card>
        </Col>
        )}
        {canAlerts && (
        <Col xs={24} lg={canSales ? 8 : 24}>
          <Card
            size="small"
            title={<span style={{ fontWeight: 650 }}>{t('dashboard.riskAlerts')}</span>}
            extra={
              <a className="nx-link" onClick={() => navigate('/alerts')}>
                {t('common.viewAll')}
              </a>
            }
            style={{ height: '100%' }}
          >
            {alertItems.length > 0 ? (
              <div>
                {alertItems.slice(0, 4).map((a) => (
                  <div
                    key={a.id}
                    className="nx-list-row"
                    onClick={() => navigate(a.link)}
                  >
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div style={{ fontSize: 13, fontWeight: 550, color: '#0F172A', display: 'flex', alignItems: 'center', gap: 8 }}>
                        <span
                          style={{
                            width: 7,
                            height: 7,
                            borderRadius: 999,
                            background: severityColor[a.severity] ?? '#4F46E5',
                            flexShrink: 0,
                          }}
                        />
                        <span style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {a.title}
                        </span>
                      </div>
                      <div
                        style={{
                          fontSize: 12,
                          color: '#64748B',
                          marginLeft: 15,
                          marginTop: 2,
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        {a.typeLabel} · {a.detail}
                      </div>
                    </div>
                  </div>
                ))}
                <div style={{ fontSize: 12, marginTop: 8, padding: '0 10px', display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                  <a className="nx-link" onClick={() => navigate('/alerts')}>
                    {t('dashboard.riskAlerts.viewAll', { n: alerts.data?.total ?? 0 })}
                  </a>
                  <span className="num" style={{ color: '#94A3B8' }}>
                    {t('dashboard.riskAlerts.critical')} {alerts.data?.counts.critical ?? 0} · {t('dashboard.riskAlerts.warning')} {alerts.data?.counts.warning ?? 0}
                  </span>
                </div>
              </div>
            ) : (
              <div style={{ textAlign: 'center', padding: '22px 0', color: '#64748B' }}>
                <CheckCircleOutlined style={{ fontSize: 26, color: '#16A34A' }} />
                <div style={{ marginTop: 8, fontSize: 13 }}>{t('dashboard.riskAlerts.healthy')}</div>
                <div style={{ marginTop: 4, fontSize: 12, color: '#94A3B8' }}>
                  {t('dashboard.riskAlerts.currentStock')}
                  {canInventory && inventory.data?.quantityByUnit.length
                    ? inventory.data.quantityByUnit.map((u) => `${decimalText(u.quantity)} ${u.unit}`).join(' / ')
                    : '—'}
                </div>
              </div>
            )}
          </Card>
        </Col>
        )}
      </Row>
      )}
    </div>
  );
}

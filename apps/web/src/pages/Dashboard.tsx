import {
  AuditOutlined,
  CheckCircleOutlined,
  RiseOutlined,
  RobotOutlined,
  ThunderboltOutlined,
  WarningOutlined,
} from '@ant-design/icons';
import { useQuery } from '@tanstack/react-query';
import { Button, Card, Col, Empty, Row, Table, Tag, Typography } from 'antd';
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

const { Title, Text } = Typography;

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

function shortValue(n: number): string {
  if (n === 0) return '0';
  if (Math.abs(n) >= 10000) return `${(n / 10000).toFixed(n >= 100000 ? 0 : 1)}万`;
  return n.toLocaleString('zh-CN', { maximumFractionDigits: 2 });
}

const ORDER_STATUS: Record<string, { label: string; tone: string }> = {
  DRAFT: { label: '草稿', tone: 'neutral' },
  PENDING_APPROVAL: { label: '审批中', tone: 'info' },
  APPROVED: { label: '已批准', tone: 'success' },
  REJECTED: { label: '已驳回', tone: 'danger' },
  COMPLETED: { label: '已完成', tone: 'success' },
  CANCELLED: { label: '已取消', tone: 'neutral' },
};

function MiniBars({ metric }: { metric: OrderMetricData }) {
  const months = lastMonths(metric.month, 6);
  const values = months.map((m) => monthSum(metric.amounts, m));
  const max = Math.max(...values, 1);
  if (!values.some((v) => v > 0)) {
    return <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="近 6 个月暂无已批准/完成销售订单" />;
  }
  return (
    <div className="nx-bars">
      {months.map((m, i) => (
        <div className="nx-bars-col" key={m}>
          <span className="nx-bars-value">{values[i] > 0 ? shortValue(values[i]) : ''}</span>
          <div
            className={`nx-bars-bar${values[i] === 0 ? ' muted' : ''}`}
            style={{ height: `${values[i] > 0 ? Math.max((values[i] / max) * 100, 6) : 2}%` }}
          />
          <span className="nx-bars-label">{Number(m.slice(5))}月</span>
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

function BriefingPointList({ title, points, empty, colorOf }: {
  title: string;
  points: BriefingPoint[];
  empty: string;
  colorOf: (p: BriefingPoint) => string;
}) {
  const navigate = useNavigate();
  return (
    <div style={{ minWidth: 0 }}>
      <div style={{ fontSize: 12, color: '#94A3B8', marginBottom: 6 }}>{title}</div>
      {points.length === 0 ? (
        <div style={{ fontSize: 12, color: '#94A3B8' }}>{empty}</div>
      ) : (
        points.slice(0, 4).map((p) => (
          <div
            key={p.title}
            onClick={() => navigate(p.link)}
            style={{ padding: '5px 0', cursor: 'pointer', borderBottom: '1px solid #F1F5F9' }}
            title={p.detail}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <span style={{ width: 6, height: 6, borderRadius: 999, background: colorOf(p), flexShrink: 0 }} />
              <span style={{ fontSize: 13, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{p.title}</span>
            </div>
          </div>
        ))
      )}
    </div>
  );
}

function BriefingCard({ data }: { data: BriefingData }) {
  const navigate = useNavigate();
  const fmt = (v: string) => decimalText(Number(v).toFixed(2));
  const tone = (rate: string | null) => (rate === null ? '#94A3B8' : Number(rate) >= 0 ? '#15803D' : '#B91C1C');
  const pointColor = (p: BriefingPoint) => ({ CRITICAL: '#DC2626', WARNING: '#D97706', INFO: '#3557D6' })[p.severity];
  return (
    <Card
      size="small"
      style={{ marginTop: 16 }}
      title={
        <span style={{ fontWeight: 600 }}>
          <ThunderboltOutlined style={{ color: '#4F5BE8', marginRight: 6 }} />
          {data.period} 经营简报
        </span>
      }
      extra={<a className="nx-link" onClick={() => navigate('/reports')}>查看报表 →</a>}
    >
      <Row gutter={[16, 16]}>
        {data.metrics.map((m) => (
          <Col xs={12} md={6} key={m.label}>
            <div style={{ fontSize: 12, color: '#94A3B8' }}>{m.label}</div>
            <div style={{ fontSize: 20, fontWeight: 700, color: '#0F172A', marginTop: 2 }}>
              {fmt(m.current)} <span style={{ fontSize: 12, fontWeight: 400, color: '#94A3B8' }}>{m.unit}</span>
            </div>
            <div style={{ fontSize: 12, color: tone(m.changeRate), marginTop: 2 }}>
              {m.changeRate === null
                ? m.previous === null ? '上月无数据' : '上月为 0'
                : `环比 ${Number(m.changeRate) >= 0 ? '↑' : '↓'} ${Math.abs(Number(m.changeRate))}%`}
            </div>
          </Col>
        ))}
      </Row>
      <Row gutter={[24, 12]} style={{ marginTop: 8 }}>
        <Col xs={24} md={8}>
          <BriefingPointList title="亮点" points={data.highlights} empty="暂无明显亮点" colorOf={() => '#15803D'} />
        </Col>
        <Col xs={24} md={8}>
          <BriefingPointList title="风险" points={data.risks} empty="暂无风险预警" colorOf={pointColor} />
        </Col>
        <Col xs={24} md={8}>
          <BriefingPointList title="待办" points={data.todos} empty="暂无待办" colorOf={() => '#3557D6'} />
        </Col>
      </Row>
    </Card>
  );
}

export function Dashboard() {
  const navigate = useNavigate();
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
  const greeting = hour < 12 ? '早上好' : hour < 18 ? '下午好' : '晚上好';
  const todayText = new Date().toLocaleDateString('zh-CN', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    weekday: 'long',
  });

  const sales = reports.data?.sales;
  const salesMonth = sales ? monthSum(sales.amounts, sales.month) : null;
  const lowStockCount = inventory.data?.lowStockCount ?? 0;
  const alertItems = alerts.data?.items ?? [];
  const severityColor: Record<string, string> = { CRITICAL: '#DC2626', WARNING: '#D97706', INFO: '#3557D6' };

  return (
    <div>
      <div className="nx-heading" style={{ alignItems: 'flex-end' }}>
        <div>
          <Title level={3} style={{ margin: 0, fontWeight: 700, letterSpacing: -0.5 }}>
            {greeting}，{displayName}
          </Title>
          <Text type="secondary" style={{ fontSize: 13 }}>
            {todayText} · 这里是您的经营驾驶舱
          </Text>
        </div>
        {canAi && (
          <Button
            type="primary"
            icon={<RobotOutlined />}
            onClick={() => navigate('/ai')}
            style={{ borderRadius: 10, background: 'linear-gradient(135deg,#4F5BE8,#6D77F5)', boxShadow: '0 6px 16px rgba(79,91,232,0.25)' }}
          >
            问 AI 助手
          </Button>
        )}
      </div>

      <div className="nx-metrics">
        {canReports && (
          <StatCard
            icon={<RiseOutlined />}
            tint={{ background: '#EEF1FF', color: '#4F5BE8' }}
            label="本月销售额"
            value={salesMonth === null ? '—' : decimalText(salesMonth.toFixed(2))}
            suffix="CNY"
            sub="已批准/完成订单（未税）"
          />
        )}
        {canFinance && (
          <StatCard
            icon={<CheckCircleOutlined />}
            tint={{ background: '#E7F7EE', color: '#16A34A' }}
            label="回款率"
            value={finance.data ? `${finance.data.collectionRate}%` : '—'}
            sub={finance.data ? `已收 ${decimalText(finance.data.receivedTotal)} CNY` : undefined}
          />
        )}
        <StatCard
          icon={<AuditOutlined />}
          tint={{ background: '#F1EBFF', color: '#7C3AED' }}
          label="待审批单据"
          value={summary.data?.pendingTaskCount ?? '—'}
          sub="待我处理的审批任务"
        />
        {canInventory && (
          <StatCard
            icon={<WarningOutlined />}
            tint={{ background: '#FFF6E6', color: '#D97706' }}
            label="库存预警"
            value={lowStockCount}
            sub="可用量不大于预留的物料"
          />
        )}
      </div>

      {briefing.data && briefing.data.metrics.length > 0 && <BriefingCard data={briefing.data} />}

      <Row gutter={[16, 16]} style={{ marginTop: 16 }}>
        {canReports && (
        <Col xs={24} lg={16}>
          <Card
            size="small"
            title={<span style={{ fontWeight: 600 }}>近 6 个月销售趋势</span>}
            extra={
              <a className="nx-link" onClick={() => navigate('/reports')}>
                查看报表 →
              </a>
            }
          >
            {sales ? <MiniBars metric={sales} /> : <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="加载中…" />}
          </Card>
        </Col>
        )}
        <Col xs={24} lg={canReports ? 8 : 24}>
          <Card
            size="small"
            style={{ height: '100%' }}
            title={<span style={{ fontWeight: 600 }}>待我审批</span>}
            extra={
              <a className="nx-link" onClick={() => navigate('/workflow')}>
                全部 →
              </a>
            }
          >
            {myTasks.data && myTasks.data.total > 0 ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                {myTasks.data.items.map((t) => (
                  <div
                    key={t.id}
                    onClick={() => navigate('/workflow')}
                    style={{
                      padding: '9px 4px',
                      borderBottom: '1px solid #F1F5F9',
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      gap: 10,
                    }}
                  >
                    <span style={{ width: 8, height: 8, borderRadius: 999, background: '#818CF8', flexShrink: 0 }} />
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div style={{ fontSize: 13, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {t.instance.title}
                      </div>
                      <div style={{ fontSize: 12, color: '#94A3B8' }}>
                        {t.nodeName} · {t.instance.initiatorName ?? ''}
                      </div>
                    </div>
                    <Tag style={{ margin: 0, border: 'none', background: '#EEF1FF', color: '#4F5BE8' }}>待处理</Tag>
                  </div>
                ))}
                <div style={{ fontSize: 12, marginTop: 8 }}>
                  <a className="nx-link" onClick={() => navigate('/workflow')}>
                    查看全部 {myTasks.data.total} 条待办
                  </a>
                </div>
              </div>
            ) : (
              <Empty description={myTasks.isLoading ? '加载中…' : '暂无待办'} image={Empty.PRESENTED_IMAGE_SIMPLE} />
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
            title={<span style={{ fontWeight: 600 }}>最近销售订单</span>}
            extra={
              <a className="nx-link" onClick={() => navigate('/sales/orders')}>
                全部 →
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
                  title: '订单号',
                  dataIndex: 'documentNo',
                  render: (v: string) => <a onClick={() => navigate('/sales/orders')}>{v}</a>,
                },
                { title: '客户', dataIndex: 'customerName', render: (v: string | null) => v ?? '—' },
                { title: '金额', dataIndex: 'totalAmount', align: 'right', className: 'num', render: decimalText },
                {
                  title: '状态',
                  dataIndex: 'status',
                  render: (v: string) => {
                    const m = ORDER_STATUS[v] ?? { label: v, tone: 'neutral' };
                    return <Tag style={{ margin: 0, border: 'none', ...statusToneStyle[m.tone] }}>{m.label}</Tag>;
                  },
                },
                { title: '业务日期', dataIndex: 'businessDate' },
              ]}
              dataSource={recentOrders.data?.items ?? []}
              locale={{ emptyText: <Empty description="暂无销售订单" image={Empty.PRESENTED_IMAGE_SIMPLE} /> }}
            />
          </Card>
        </Col>
        )}
        {canAlerts && (
        <Col xs={24} lg={canSales ? 8 : 24}>
          <Card
            size="small"
            title={<span style={{ fontWeight: 600 }}>风险预警</span>}
            extra={
              <a className="nx-link" onClick={() => navigate('/alerts')}>
                全部 →
              </a>
            }
            style={{ height: '100%' }}
          >
            {alertItems.length > 0 ? (
              <div>
                {alertItems.slice(0, 4).map((a) => (
                  <div
                    key={a.id}
                    style={{ padding: '8px 0', borderBottom: '1px solid #F1F5F9', cursor: 'pointer' }}
                    onClick={() => navigate(a.link)}
                  >
                    <div style={{ fontSize: 13, display: 'flex', alignItems: 'center', gap: 8 }}>
                      <span
                        style={{
                          width: 7,
                          height: 7,
                          borderRadius: 999,
                          background: severityColor[a.severity],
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
                        color: '#94A3B8',
                        marginLeft: 15,
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {a.typeLabel} · {a.detail}
                    </div>
                  </div>
                ))}
                <div style={{ fontSize: 12, marginTop: 8, display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                  <a className="nx-link" onClick={() => navigate('/alerts')}>
                    查看全部 {alerts.data?.total ?? 0} 条预警 →
                  </a>
                  <span style={{ color: '#94A3B8' }}>
                    严重 {alerts.data?.counts.critical ?? 0} · 警告 {alerts.data?.counts.warning ?? 0}
                  </span>
                </div>
              </div>
            ) : (
              <div style={{ textAlign: 'center', padding: '22px 0', color: '#64748B' }}>
                <CheckCircleOutlined style={{ fontSize: 26, color: '#16A34A' }} />
                <div style={{ marginTop: 8, fontSize: 13 }}>经营健康，暂无预警</div>
                <div style={{ marginTop: 4, fontSize: 12, color: '#94A3B8' }}>
                  当前结存：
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

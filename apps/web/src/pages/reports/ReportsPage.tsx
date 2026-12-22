import { ReloadOutlined } from '@ant-design/icons';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Button, Card, Col, Empty, Result, Row, Table, Tag, Typography } from 'antd';
import { PERMISSIONS } from '@nexus/shared';
import { authApi, inventoryApi, planningApi, reportsApi, type MrpItem, type OrderMetricData } from '../../services/api';
import { SubscriptionCard } from './SubscriptionCard';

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

function BarChart({
  metric,
  tone,
}: {
  metric: OrderMetricData;
  tone: 'indigo' | 'violet';
}) {
  const months = lastMonths(metric.month, 6);
  const values = months.map((m) => monthSum(metric.amounts, m));
  const max = Math.max(...values, 1);
  const hasData = values.some((v) => v > 0);
  const multiCurrency = new Set(metric.amounts.map((a) => a.currency)).size > 1;

  if (!hasData) {
    return <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="近 6 个月暂无已批准/完成的订单金额" />;
  }
  return (
    <div>
      <div className="nx-bars">
        {months.map((m, i) => {
          const v = values[i];
          const pct = v > 0 ? Math.max((v / max) * 100, 6) : 2;
          return (
            <div className="nx-bars-col" key={m} title={`${m}：${v}`}>
              <span className="nx-bars-value">{v > 0 ? shortValue(v) : ''}</span>
              <div
                className={`nx-bars-bar${v === 0 ? ' muted' : ''}`}
                style={{
                  height: `${pct}%`,
                  ...(tone === 'violet' && v > 0
                    ? { background: 'linear-gradient(180deg, #a78bfa 0%, #7c3aed 100%)' }
                    : {}),
                }}
              />
              <span className="nx-bars-label">{Number(m.slice(5))}月</span>
            </div>
          );
        })}
      </div>
      {multiCurrency && (
        <div style={{ fontSize: 12, color: '#94A3B8', marginTop: 4 }}>含多币种，未做汇率折算，仅供趋势参考。</div>
      )}
    </div>
  );
}

function StatusDistribution({ metric }: { metric: OrderMetricData }) {
  const other = Math.max(metric.count - metric.drafts - metric.pending - metric.approved, 0);
  const segments = [
    { label: '草稿', count: metric.drafts, color: '#CBD5E1' },
    { label: '审批中', count: metric.pending, color: '#818CF8' },
    { label: '已批准 / 完成', count: metric.approved, color: '#34D399' },
    { label: '其他', count: other, color: '#FCA5A5' },
  ];
  const total = Math.max(metric.count, 1);
  return (
    <div>
      <div style={{ display: 'flex', height: 12, borderRadius: 999, overflow: 'hidden', background: '#F1F5F9' }}>
        {segments.map((seg) =>
          seg.count > 0 ? (
            <div
              key={seg.label}
              title={`${seg.label}：${seg.count}`}
              style={{ width: `${(seg.count / total) * 100}%`, background: seg.color }}
            />
          ) : null,
        )}
      </div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px 18px', marginTop: 14 }}>
        {segments.map((seg) => (
          <div key={seg.label} style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13 }}>
            <span style={{ width: 8, height: 8, borderRadius: 999, background: seg.color, display: 'inline-block' }} />
            <Text type="secondary">{seg.label}</Text>
            <span className="num" style={{ fontWeight: 600 }}>
              {seg.count}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

export function ReportsPage() {
  const qc = useQueryClient();
  const me = useQuery({ queryKey: ['me'], queryFn: authApi.me });
  const allowed = new Set(me.data?.user.permissions ?? []).has(PERMISSIONS.REPORT_DASHBOARD_VIEW);
  const canMrp = new Set(me.data?.user.permissions ?? []).has('manufacturing:view');

  const reports = useQuery({ queryKey: ['overview', 'orders'], queryFn: reportsApi.orders, enabled: allowed });
  const inventory = useQuery({ queryKey: ['inventory', 'summary'], queryFn: inventoryApi.summary, enabled: allowed });
  const tax = useQuery({ queryKey: ['reports', 'tax'], queryFn: reportsApi.tax, enabled: allowed });
  const mrp = useQuery({ queryKey: ['reports', 'mrp'], queryFn: planningApi.mrp, enabled: allowed && canMrp });

  if (me.isLoading) return null;
  if (!allowed) return <Result status="403" title="没有报表查看权限" />;
  if (reports.isError) {
    return (
      <Result
        status="error"
        title="报表加载失败"
        subTitle={reports.error instanceof Error ? reports.error.message : undefined}
        extra={<Button onClick={() => void reports.refetch()}>重试</Button>}
      />
    );
  }

  const salesData = reports.data?.sales;
  const purchaseData = reports.data?.purchase;
  const salesMonth = salesData ? monthSum(salesData.amounts, salesData.month) : 0;
  const purchaseMonth = purchaseData ? monthSum(purchaseData.amounts, purchaseData.month) : 0;

  return (
    <div>
      <div className="nx-heading">
        <div>
          <Title level={4}>报表中心</Title>
          <Text type="secondary" style={{ fontSize: 13 }}>销售、采购、库存、税务测算与 MRP 供需平衡综合报表</Text>
        </div>
        <Button
          icon={<ReloadOutlined />}
          onClick={() => {
            void qc.invalidateQueries({ queryKey: ['overview'] });
            void qc.invalidateQueries({ queryKey: ['inventory', 'summary'] });
          }}
        >
          刷新
        </Button>
      </div>

      <div className="nx-metrics">
        <div className="nx-stat">
          <div className="nx-stat-top">
            <span className="nx-stat-label">销售订单总数</span>
            <span className="nx-stat-icon" style={{ background: '#EEF2FF', color: '#4F46E5' }}>¥</span>
          </div>
          <div className="nx-stat-value">{salesData ? salesData.count : '—'}</div>
          <div className="nx-stat-sub">
            草稿 {salesData?.drafts ?? 0} · 审批中 {salesData?.pending ?? 0}
          </div>
        </div>
        <div className="nx-stat">
          <div className="nx-stat-top">
            <span className="nx-stat-label">{salesData?.month ?? '本月'} 销售额（未税）</span>
            <span className="nx-stat-icon" style={{ background: '#E7F7EE', color: '#16A34A' }}>↑</span>
          </div>
          <div className="nx-stat-value">
            {decimalText(salesMonth.toFixed(2))}
            <small>CNY</small>
          </div>
          <div className="nx-stat-sub">已批准/完成订单</div>
        </div>
        <div className="nx-stat">
          <div className="nx-stat-top">
            <span className="nx-stat-label">采购订单总数</span>
            <span className="nx-stat-icon" style={{ background: '#F1EBFF', color: '#7C3AED' }}>⇄</span>
          </div>
          <div className="nx-stat-value">{purchaseData ? purchaseData.count : '—'}</div>
          <div className="nx-stat-sub">
            草稿 {purchaseData?.drafts ?? 0} · 审批中 {purchaseData?.pending ?? 0}
          </div>
        </div>
        <div className="nx-stat">
          <div className="nx-stat-top">
            <span className="nx-stat-label">{purchaseData?.month ?? '本月'} 采购额（未税）</span>
            <span className="nx-stat-icon" style={{ background: '#FFF6E6', color: '#D97706' }}>↓</span>
          </div>
          <div className="nx-stat-value">
            {decimalText(purchaseMonth.toFixed(2))}
            <small>CNY</small>
          </div>
          <div className="nx-stat-sub">已批准/完成订单</div>
        </div>
      </div>

      <Row gutter={[16, 16]}>
        <Col xs={24} lg={12}>
          <Card
            size="small"
            title={<span style={{ fontWeight: 600 }}>近 6 个月销售额</span>}
            extra={<Tag color="geekblue" bordered={false}>未税</Tag>}
          >
            {salesData ? <BarChart metric={salesData} tone="indigo" /> : <Empty description="无销售订单查看权限" image={Empty.PRESENTED_IMAGE_SIMPLE} />}
          </Card>
        </Col>
        <Col xs={24} lg={12}>
          <Card
            size="small"
            title={<span style={{ fontWeight: 600 }}>近 6 个月采购额</span>}
            extra={<Tag color="purple" bordered={false}>未税</Tag>}
          >
            {purchaseData ? <BarChart metric={purchaseData} tone="violet" /> : <Empty description="无采购订单查看权限" image={Empty.PRESENTED_IMAGE_SIMPLE} />}
          </Card>
        </Col>
        <Col xs={24} lg={12}>
          <Card size="small" title={<span style={{ fontWeight: 600 }}>销售订单状态分布</span>}>
            {salesData ? <StatusDistribution metric={salesData} /> : <Empty description="无数据" image={Empty.PRESENTED_IMAGE_SIMPLE} />}
          </Card>
        </Col>
        <Col xs={24} lg={12}>
          <Card size="small" title={<span style={{ fontWeight: 600 }}>采购订单状态分布</span>}>
            {purchaseData ? <StatusDistribution metric={purchaseData} /> : <Empty description="无数据" image={Empty.PRESENTED_IMAGE_SIMPLE} />}
          </Card>
        </Col>
        <Col xs={24}>
          <Card size="small" title={<span style={{ fontWeight: 600 }}>库存概览</span>}>
            <Row gutter={16}>
              <Col xs={12} md={6}>
                <Text type="secondary">仓库数</Text>
                <div className="num" style={{ fontSize: 22, fontWeight: 600 }}>{inventory.data?.warehouseCount ?? '—'}</div>
              </Col>
              <Col xs={12} md={6}>
                <Text type="secondary">库存记录</Text>
                <div className="num" style={{ fontSize: 22, fontWeight: 600 }}>{inventory.data?.balanceCount ?? '—'}</div>
              </Col>
              <Col xs={12} md={6}>
                <Text type="secondary">累计流水</Text>
                <div className="num" style={{ fontSize: 22, fontWeight: 600 }}>{inventory.data?.transactionCount ?? '—'}</div>
              </Col>
              <Col xs={12} md={6}>
                <Text type="secondary">库存预警（可用量 ≤ 0）</Text>
                <div className="num" style={{ fontSize: 22, fontWeight: 600, color: (inventory.data?.lowStockCount ?? 0) > 0 ? '#D97706' : undefined }}>
                  {inventory.data?.lowStockCount ?? '—'}
                </div>
              </Col>
            </Row>
          </Card>
        </Col>
        <Col xs={24} lg={canMrp ? 12 : 24}>
          <Card
            size="small"
            title={<span style={{ fontWeight: 600 }}>税务测算（增值税）</span>}
            extra={<Tag color="blue" bordered={false}>已开具发票</Tag>}
          >
            {tax.data ? (
              <>
                <Row gutter={16}>
                  <Col span={8}>
                    <Text type="secondary">销项税额</Text>
                    <div className="num" style={{ fontSize: 20, fontWeight: 600 }}>{decimalText(tax.data.outputVat)}</div>
                  </Col>
                  <Col span={8}>
                    <Text type="secondary">进项税额</Text>
                    <div className="num" style={{ fontSize: 20, fontWeight: 600 }}>{decimalText(tax.data.inputVat)}</div>
                  </Col>
                  <Col span={8}>
                    <Text type="secondary">{tax.data.credit !== '0.000000' ? '期末留抵' : '应纳增值税'}</Text>
                    <div className="num" style={{ fontSize: 20, fontWeight: 600, color: '#4F46E5' }}>
                      {decimalText(tax.data.credit !== '0.000000' ? tax.data.credit : tax.data.payable)}
                    </div>
                  </Col>
                </Row>
                <Table
                  size="small"
                  style={{ marginTop: 10 }}
                  rowKey="month"
                  pagination={false}
                  dataSource={tax.data.monthly}
                  locale={{ emptyText: '暂无已开具发票' }}
                  columns={[
                    { title: '月份', dataIndex: 'month', width: 90 },
                    { title: '销项税额', dataIndex: 'outputVat', align: 'right' as const, className: 'num', render: decimalText },
                    { title: '进项税额', dataIndex: 'inputVat', align: 'right' as const, className: 'num', render: decimalText },
                    { title: '应纳', dataIndex: 'payable', align: 'right' as const, className: 'num', render: decimalText },
                  ]}
                />
              </>
            ) : (
              <Empty description={tax.isLoading ? '加载中…' : '暂无数据'} image={Empty.PRESENTED_IMAGE_SIMPLE} />
            )}
          </Card>
        </Col>
        {canMrp && (
        <Col xs={24} lg={12}>
          <Card
            size="small"
            title={<span style={{ fontWeight: 600 }}>MRP 供需平衡</span>}
            extra={
              <Tag color={mrp.data && mrp.data.shortageItems > 0 ? 'orange' : 'green'} bordered={false}>
                {mrp.data ? `缺口物料 ${mrp.data.shortageItems} 项` : '—'}
              </Tag>
            }
          >
            {canMrp && mrp.data ? (
              <Table<MrpItem>
                size="small"
                rowKey="materialId"
                pagination={false}
                dataSource={mrp.data.items}
                scroll={{ x: 520 }}
                locale={{ emptyText: '暂无需求或库存数据' }}
                columns={[
                  { title: '物料', render: (_: unknown, r: MrpItem) => `${r.materialCode ?? ''} ${r.materialName ?? ''}`.trim() || '—' },
                  { title: '需求', dataIndex: 'demand', align: 'right' as const, className: 'num', render: decimalText },
                  { title: '可用', dataIndex: 'available', align: 'right' as const, className: 'num', render: decimalText },
                  { title: '在途', dataIndex: 'inTransit', align: 'right' as const, className: 'num', render: decimalText },
                  {
                    title: '缺口',
                    dataIndex: 'shortage',
                    align: 'right' as const,
                    className: 'num',
                    render: (v: string) => (
                      <span style={{ color: v !== '0.000000' ? '#DC2626' : undefined, fontWeight: v !== '0.000000' ? 600 : 400 }}>
                        {decimalText(v)}
                      </span>
                    ),
                  },
                ]}
              />
            ) : (
              <Empty description={mrp.isLoading ? '加载中…' : '暂无数据'} image={Empty.PRESENTED_IMAGE_SIMPLE} />
            )}
          </Card>
        </Col>
        )}
        <Col xs={24}>
          <SubscriptionCard />
        </Col>
      </Row>
    </div>
  );
}

import {
  AlertOutlined,
  CheckCircleOutlined,
  ExclamationCircleOutlined,
  InfoCircleOutlined,
  ReloadOutlined,
  WarningOutlined,
} from '@ant-design/icons';
import { useQuery } from '@tanstack/react-query';
import { Button, Empty, Result, Segmented, Select, Spin, Tag, Typography } from 'antd';
import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { PERMISSIONS } from '@nexus/shared';
import { usePermissions } from '../hooks/usePermissions';
import { alertsApi, type AlertItem, type AlertSeverity } from '../services/api';
import { statusToneStyle } from '../theme';

const { Title, Text } = Typography;

const SEVERITY_META: Record<AlertSeverity, { label: string; tone: string; color: string; background: string }> = {
  CRITICAL: { label: '严重', tone: 'danger', color: '#B91C1C', background: '#FEECEC' },
  WARNING: { label: '警告', tone: 'warning', color: '#B45309', background: '#FFF6E6' },
  INFO: { label: '提示', tone: 'info', color: '#3557D6', background: '#EAF0FF' },
};

const SEVERITY_ICON: Record<AlertSeverity, React.ReactNode> = {
  CRITICAL: <ExclamationCircleOutlined />,
  WARNING: <WarningOutlined />,
  INFO: <InfoCircleOutlined />,
};

const TYPE_OPTIONS = [
  { value: 'ALL', label: '全部类型' },
  { value: 'LOW_STOCK', label: '库存预警' },
  { value: 'BATCH_EXPIRING', label: '批次临期' },
  { value: 'CONTRACT_EXPIRING', label: '合同到期' },
  { value: 'BUDGET_OVERUSED', label: '预算超支' },
  { value: 'APPROVAL_OVERDUE', label: '审批超时' },
  { value: 'RECEIVABLE_OVERDUE', label: '应收逾期' },
  { value: 'SUPPLIER_RISK', label: '供应商风险' },
  { value: 'SALES_DROP', label: '销售下滑' },
  { value: 'STOCK_STALE', label: '库存呆滞' },
  { value: 'CUSTOMER_CONCENTRATED', label: '客户集中' },
];

function formatTime(value: string | null): string {
  if (!value) return '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value;
  return d.toLocaleString('zh-CN', { hour12: false, month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
}

export function AlertsPage() {
  const navigate = useNavigate();
  const { me, can } = usePermissions();
  const allowed = can(PERMISSIONS.ALERT_VIEW);
  const [severity, setSeverity] = useState<'ALL' | AlertSeverity>('ALL');
  const [type, setType] = useState('ALL');
  const alerts = useQuery({ queryKey: ['alerts'], queryFn: alertsApi.list, refetchInterval: 60000, enabled: allowed });

  const items = useMemo(() => {
    const list = alerts.data?.items ?? [];
    return list.filter((i) => (severity === 'ALL' || i.severity === severity) && (type === 'ALL' || i.type === type));
  }, [alerts.data, severity, type]);

  const counts = alerts.data?.counts;
  const metrics: { key: 'ALL' | AlertSeverity; label: string; value: number; tint: { background: string; color: string }; icon: React.ReactNode }[] = [
    { key: 'ALL', label: '全部预警', value: alerts.data?.total ?? 0, tint: { background: '#EEF2FF', color: '#4F46E5' }, icon: <AlertOutlined /> },
    { key: 'CRITICAL', label: '严重', value: counts?.critical ?? 0, tint: { background: '#FEECEC', color: '#DC2626' }, icon: <ExclamationCircleOutlined /> },
    { key: 'WARNING', label: '警告', value: counts?.warning ?? 0, tint: { background: '#FFF6E6', color: '#D97706' }, icon: <WarningOutlined /> },
    { key: 'INFO', label: '提示', value: counts?.info ?? 0, tint: { background: '#EAF0FF', color: '#3557D6' }, icon: <InfoCircleOutlined /> },
  ];

  if (me.isLoading) return null;
  if (!allowed) return <Result status="403" title="没有预警中心查看权限" />;

  return (
    <div>
      <div className="nx-heading" style={{ alignItems: 'flex-end' }}>
        <div>
          <Title level={4} style={{ margin: 0, fontWeight: 700 }}>
            预警中心
          </Title>
          <Text type="secondary">跨模块聚合经营风险：库存低水位、合同到期、预算超支、审批超时、应收逾期与供应商风险。</Text>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          {alerts.data && (
            <Text type="secondary" style={{ fontSize: 12 }}>
              更新于 {formatTime(alerts.data.generatedAt)}
            </Text>
          )}
          <Button icon={<ReloadOutlined />} loading={alerts.isFetching} onClick={() => alerts.refetch()}>
            刷新
          </Button>
        </div>
      </div>

      <div className="nx-metrics" style={{ marginBottom: 16 }}>
        {metrics.map((m) => (
          <div
            key={m.key}
            className="nx-stat"
            onClick={() => setSeverity(m.key)}
            style={{
              cursor: 'pointer',
              ...(severity === m.key ? { boxShadow: '0 0 0 2px #4F46E5 inset', background: '#F8FAFF' } : null),
            }}
          >
            <div className="nx-stat-top">
              <span className="nx-stat-label">{m.label}</span>
              <span className="nx-stat-icon" style={m.tint}>
                {m.icon}
              </span>
            </div>
            <div className="nx-stat-value">{alerts.isLoading ? '—' : m.value}</div>
            <div className="nx-stat-sub">{m.key === 'ALL' ? '点击卡片按级别筛选' : '点击仅看该级别'}</div>
          </div>
        ))}
      </div>

      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 12,
          marginBottom: 14,
        }}
      >
        <Segmented
          value={severity}
          onChange={(v) => setSeverity(v as 'ALL' | AlertSeverity)}
          options={[
            { value: 'ALL', label: '全部级别' },
            { value: 'CRITICAL', label: '严重' },
            { value: 'WARNING', label: '警告' },
            { value: 'INFO', label: '提示' },
          ]}
        />
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <Select value={type} onChange={setType} options={TYPE_OPTIONS} style={{ width: 160 }} />
          <Text type="secondary" style={{ fontSize: 13 }}>
            共 {items.length} 条
          </Text>
        </div>
      </div>

      {alerts.isLoading ? (
        <div style={{ textAlign: 'center', padding: '64px 0' }}>
          <Spin />
        </div>
      ) : items.length === 0 ? (
        <div style={{ background: '#fff', borderRadius: 14, border: '1px solid #EEF0F6', padding: '48px 0' }}>
          {alerts.data && alerts.data.total > 0 ? (
            <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="当前筛选条件下暂无预警" />
          ) : (
            <div style={{ textAlign: 'center', color: '#64748B' }}>
              <CheckCircleOutlined style={{ fontSize: 34, color: '#16A34A' }} />
              <div style={{ marginTop: 10, fontSize: 14, fontWeight: 600, color: '#0F172A' }}>暂无预警，经营状态良好</div>
              <div style={{ marginTop: 4, fontSize: 12, color: '#94A3B8' }}>
                库存、合同、预算、审批、应收与供应商风险均在正常范围内
              </div>
            </div>
          )}
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {items.map((item: AlertItem) => {
            const sev = SEVERITY_META[item.severity];
            return (
              <div
                key={item.id}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 14,
                  padding: '14px 16px',
                  background: '#fff',
                  borderRadius: 14,
                  border: '1px solid #EEF0F6',
                  boxShadow: '0 1px 2px rgba(15,23,42,0.03)',
                }}
              >
                <span
                  style={{
                    width: 36,
                    height: 36,
                    borderRadius: 10,
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    fontSize: 16,
                    background: sev.background,
                    color: sev.color,
                    flexShrink: 0,
                  }}
                >
                  {SEVERITY_ICON[item.severity]}
                </span>
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                    <Tag style={{ margin: 0, border: 'none', ...statusToneStyle[sev.tone] }}>{sev.label}</Tag>
                    <Tag style={{ margin: 0, border: 'none', background: '#F1F5F9', color: '#475569' }}>{item.typeLabel}</Tag>
                    <span style={{ fontWeight: 600, fontSize: 14, color: '#0F172A' }}>{item.title}</span>
                  </div>
                  <div style={{ marginTop: 5, fontSize: 13, color: '#475569' }}>{item.detail}</div>
                  {item.occurredAt && (
                    <div style={{ marginTop: 3, fontSize: 12, color: '#94A3B8' }}>{formatTime(item.occurredAt)}</div>
                  )}
                </div>
                <Button type="link" onClick={() => navigate(item.link)}>
                  去处理 →
                </Button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

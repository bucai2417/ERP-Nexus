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
import { useI18n } from '../i18n';

const { Title, Text } = Typography;

const SEVERITY_META: Record<AlertSeverity, { tone: string; color: string; background: string }> = {
  CRITICAL: { tone: 'danger', color: '#B91C1C', background: '#FEF2F2' },
  WARNING: { tone: 'warning', color: '#B45309', background: '#FFFBEB' },
  INFO: { tone: 'info', color: '#1D4ED8', background: '#EFF4FF' },
};

const SEVERITY_ICON: Record<AlertSeverity, React.ReactNode> = {
  CRITICAL: <ExclamationCircleOutlined />,
  WARNING: <WarningOutlined />,
  INFO: <InfoCircleOutlined />,
};

const ALERT_TYPES = [
  'ALL',
  'LOW_STOCK',
  'BATCH_EXPIRING',
  'CONTRACT_EXPIRING',
  'BUDGET_OVERUSED',
  'APPROVAL_OVERDUE',
  'RECEIVABLE_OVERDUE',
  'SUPPLIER_RISK',
  'SALES_DROP',
  'STOCK_STALE',
  'CUSTOMER_CONCENTRATED',
];

function formatTime(value: string | null, locale: string): string {
  if (!value) return '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value;
  return d.toLocaleString(locale, { hour12: false, month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
}

export function AlertsPage() {
  const navigate = useNavigate();
  const { t, locale } = useI18n();
  const { me, can } = usePermissions();
  const allowed = can(PERMISSIONS.ALERT_VIEW);
  const [severity, setSeverity] = useState<'ALL' | AlertSeverity>('ALL');
  const [type, setType] = useState('ALL');
  const alerts = useQuery({ queryKey: ['alerts'], queryFn: alertsApi.list, refetchInterval: 60000, enabled: allowed });

  const items = useMemo(() => {
    const list = alerts.data?.items ?? [];
    return list.filter((i) => (severity === 'ALL' || i.severity === severity) && (type === 'ALL' || i.type === type));
  }, [alerts.data, severity, type]);

  const typeOptions = useMemo(() => ALERT_TYPES.map((value) => ({ value, label: t(`alerts.type.${value}`) })), [t]);
  const counts = alerts.data?.counts;
  const metrics: { key: 'ALL' | AlertSeverity; label: string; value: number; tint: { background: string; color: string }; icon: React.ReactNode }[] = [
    { key: 'ALL', label: t('alerts.card.all'), value: alerts.data?.total ?? 0, tint: { background: '#EFF4FF', color: '#2563EB' }, icon: <AlertOutlined /> },
    { key: 'CRITICAL', label: t('alerts.card.critical'), value: counts?.critical ?? 0, tint: { background: '#FEF2F2', color: '#DC2626' }, icon: <ExclamationCircleOutlined /> },
    { key: 'WARNING', label: t('alerts.card.warning'), value: counts?.warning ?? 0, tint: { background: '#FFFBEB', color: '#D97706' }, icon: <WarningOutlined /> },
    { key: 'INFO', label: t('alerts.card.info'), value: counts?.info ?? 0, tint: { background: '#EFF4FF', color: '#1D4ED8' }, icon: <InfoCircleOutlined /> },
  ];

  if (me.isLoading) return null;
  if (!allowed) return <Result status="403" title={t('alerts.noPermission')} />;

  return (
    <div>
      <div className="nx-heading" style={{ alignItems: 'flex-end' }}>
        <div>
          <Title level={4} style={{ margin: 0, fontWeight: 700 }}>
            {t('alerts.title')}
          </Title>
          <Text type="secondary">{t('alerts.subtitle')}</Text>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          {alerts.data && (
            <Text type="secondary" style={{ fontSize: 12 }}>
              {t('alerts.updatedAt', { time: formatTime(alerts.data.generatedAt, locale) })}
            </Text>
          )}
          <Button icon={<ReloadOutlined />} loading={alerts.isFetching} onClick={() => alerts.refetch()}>
            {t('alerts.refresh')}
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
              ...(severity === m.key ? { boxShadow: '0 0 0 2px #2563EB inset', background: '#F5F8FF' } : null),
            }}
          >
            <div className="nx-stat-top">
              <span className="nx-stat-label">{m.label}</span>
              <span className="nx-stat-icon" style={m.tint}>
                {m.icon}
              </span>
            </div>
            <div className="nx-stat-value">{alerts.isLoading ? '—' : m.value}</div>
            <div className="nx-stat-sub">{m.key === 'ALL' ? t('alerts.cardHint.all') : t('alerts.cardHint.one')}</div>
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
            { value: 'ALL', label: t('alerts.filter.allSeverities') },
            { value: 'CRITICAL', label: t('alerts.severity.CRITICAL') },
            { value: 'WARNING', label: t('alerts.severity.WARNING') },
            { value: 'INFO', label: t('alerts.severity.INFO') },
          ]}
        />
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <Select value={type} onChange={setType} options={typeOptions} style={{ width: 160 }} />
          <Text type="secondary" style={{ fontSize: 13 }}>
            {t('common.total', { n: items.length })}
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
            <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={t('alerts.emptyFiltered')} />
          ) : (
            <div style={{ textAlign: 'center', color: '#64748B' }}>
         <CheckCircleOutlined style={{ fontSize: 34, color: '#16A34A' }} />
              <div style={{ marginTop: 10, fontSize: 14, fontWeight: 600, color: '#0F172A' }}>{t('alerts.emptyHealthy')}</div>
              <div style={{ marginTop: 4, fontSize: 12, color: '#94A3B8' }}>{t('alerts.emptyHealthySub')}</div>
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
                    <Tag style={{ margin: 0, border: 'none', ...statusToneStyle[sev.tone] }}>{t(`alerts.severity.${item.severity}`)}</Tag>
                    <Tag style={{ margin: 0, border: 'none', background: '#F3F4F6', color: '#475569' }}>{item.typeLabel}</Tag>
                    <span style={{ fontWeight: 600, fontSize: 14, color: '#0F172A' }}>{item.title}</span>
                  </div>
                  <div style={{ marginTop: 5, fontSize: 13, color: '#475569' }}>{item.detail}</div>
                  {item.occurredAt && (
                    <div style={{ marginTop: 3, fontSize: 12, color: '#94A3B8' }}>{formatTime(item.occurredAt, locale)}</div>
                  )}
                </div>
                <Button type="link" onClick={() => navigate(item.link)}>
                  {t('alerts.handle')}
                </Button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

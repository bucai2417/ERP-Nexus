import { useQuery } from '@tanstack/react-query';
import { Alert, Button, Card, Empty, Input, Progress, Select, Space, Table, Tag, Typography } from 'antd';
import { DownloadOutlined, SearchOutlined, SettingOutlined } from '@ant-design/icons';
import { useMemo, useState } from 'react';
import { aiApi, ApiError, type AiUsageDay, type AiUsageModelRow, type AiUsageUser } from '../../services/api';
import { useI18n } from '../../i18n';
import { dateStamp, downloadCsvFile } from './exportUtils';

const { Text } = Typography;
const DAY_OPTIONS = [7, 14, 30, 90];

function formatNumber(value: number) {
  return value.toLocaleString('en-US');
}

function formatUsd(micros: number) {
  return `$${(micros / 1_000_000).toFixed(4)}`;
}

const QUOTA_TAG_COLOR: Record<string, string> = {
  ok: 'green', warning: 'orange', critical: 'red', exceeded: 'red',
};

export function AiUsagePanel({ onOpenAgent }: { onOpenAgent?: () => void }) {
  const { t } = useI18n();
  const [days, setDays] = useState(7);
  const [userId, setUserId] = useState('all');
  const [keyword, setKeyword] = useState('');
  const usageQuery = useQuery({
    queryKey: ['ai', 'usage', days, userId],
    queryFn: () => aiApi.usage(days, userId === 'all' ? undefined : userId),
  });
  const data = usageQuery.data;
  const kw = keyword.trim().toLowerCase();
  const byModel = useMemo(() => {
    const rows = data?.byModel ?? [];
    if (!kw) return rows;
    return rows.filter(row => row.model.toLowerCase().includes(kw)
      || (row.providerName ?? '').toLowerCase().includes(kw));
  }, [data?.byModel, kw]);
  const byUser = useMemo(() => {
    const rows = data?.byUser ?? [];
    if (!kw) return rows;
    return rows.filter(row => (row.displayName ?? '').toLowerCase().includes(kw)
      || (row.loginName ?? '').toLowerCase().includes(kw)
      || row.userId.toLowerCase().includes(kw));
  }, [data?.byUser, kw]);

  const userOptions = [
    { value: 'all', label: t('ai.usage.allUsers') },
    ...(data?.users ?? []).map(user => ({
      value: user.userId,
      label: user.displayName || user.loginName || user.userId,
    })),
  ];

  const exportCsv = () => {
    if (!data) return;
    const rows: unknown[][] = [];
    rows.push([t('ai.usage.byModel')]);
    rows.push([
      t('ai.usage.provider'), t('ai.usage.model'), t('ai.usage.requests'),
      t('ai.usage.inputTokens'), t('ai.usage.outputTokens'), t('ai.usage.totalTokens'), t('ai.usage.costCol'),
    ]);
    for (const row of data.byModel) {
      rows.push([
        row.providerName || (row.providerId ? '' : 'ENV'), row.model, row.requests,
        row.inputTokens, row.outputTokens, row.totalTokens, (row.costMicros / 1_000_000).toFixed(4),
      ]);
    }
    rows.push([]);
    rows.push([t('ai.usage.byDate')]);
    rows.push([
      t('ai.usage.date'), t('ai.usage.requests'), t('ai.usage.inputTokens'),
      t('ai.usage.outputTokens'), t('ai.usage.totalTokens'),
    ]);
    for (const row of [...data.byDate].reverse()) {
      rows.push([row.date, row.requests, row.inputTokens, row.outputTokens, row.totalTokens]);
    }
    rows.push([]);
    rows.push([t('ai.usage.byUser')]);
    rows.push([
      t('ai.usage.user'), t('ai.usage.requests'), t('ai.usage.inputTokens'),
      t('ai.usage.outputTokens'), t('ai.usage.totalTokens'), t('ai.usage.todayTokens'),
    ]);
    for (const row of data.byUser) {
      rows.push([
        row.displayName || row.loginName || row.userId, row.requests,
        row.inputTokens, row.outputTokens, row.totalTokens, row.todayTokens,
      ]);
    }
    downloadCsvFile(`ai-usage-${data.days}d-${dateStamp()}.csv`, rows);
  };

  const quotaLevel = data?.quota?.level ?? 'ok';
  const quota = data?.quota ?? { limit: data?.dailyTokenLimit ?? 0, used: data?.today.totalTokens ?? 0, remaining: 0, ratio: 0, level: quotaLevel };
  const quotaPercent = data && data.dailyTokenLimit > 0
    ? Math.min(100, Math.round((data.today.totalTokens / data.dailyTokenLimit) * 100))
    : 0;
  const quotaStatus: 'exception' | 'active' | 'normal' = quotaPercent >= 90
    ? 'exception'
    : quotaPercent >= 70
      ? 'active'
      : 'normal';
  const stats = data
    ? [
        { label: t('ai.usage.requests'), value: formatNumber(data.totals.requests) },
        { label: t('ai.usage.inputTokens'), value: formatNumber(data.totals.inputTokens) },
        { label: t('ai.usage.outputTokens'), value: formatNumber(data.totals.outputTokens) },
        { label: t('ai.usage.totalTokens'), value: formatNumber(data.totals.totalTokens) },
        { label: t('ai.usage.todayTokens'), value: formatNumber(data.today.totalTokens) },
        { label: t('ai.usage.cost'), value: formatUsd(data.costMicros) },
      ]
    : [];
  return (
    <Card
      size="small"
      title={(
        <Space>
          {t('ai.usage.title')}
          {data && (
            <Tag bordered={false} color={data.scope === 'tenant' ? 'geekblue' : 'default'}>
              {t(data.scope === 'tenant' ? 'ai.usage.scopeTenant' : 'ai.usage.scopeSelf')}
            </Tag>
          )}
        </Space>
      )}
      extra={(
        <Space wrap>
          <Text type="secondary" style={{ fontSize: 12 }}>{t('ai.usage.hint')}</Text>
          <Input
            allowClear
            size="small"
            prefix={<SearchOutlined style={{ color: '#94A3B8' }} />}
            placeholder={t('ai.usage.searchPlaceholder')}
            value={keyword}
            onChange={(e) => setKeyword(e.target.value)}
            style={{ width: 170 }}
          />
          {data?.scope === 'tenant' && (
            <Select
              size="small"
              value={userId}
              style={{ width: 150 }}
              onChange={setUserId}
              options={userOptions}
              aria-label={t('ai.usage.filterUser')}
            />
          )}
          <Select
            size="small"
            value={days}
            style={{ width: 110 }}
            options={DAY_OPTIONS.map((value) => ({ value, label: t('ai.usage.daysOption', { days: value }) }))}
            onChange={setDays}
          />
          <Button size="small" icon={<DownloadOutlined />} disabled={!data} onClick={exportCsv}>
            {t('ai.usage.exportCsv')}
          </Button>
        </Space>
      )}
    >
      {usageQuery.isError && (
        <Alert
          type="error"
          showIcon
          style={{ marginBottom: 12 }}
          message={usageQuery.error instanceof ApiError ? usageQuery.error.message : t('ai.config.failed')}
        />
      )}
      {data && (
        <>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 12, marginBottom: 16 }}>
            {stats.map((item) => (
              <div
                key={item.label}
                style={{ border: '1px solid #E2E8F0', borderRadius: 8, padding: '10px 12px', background: '#F8FAFC' }}
              >
                <div style={{ fontSize: 12, color: '#64748B' }}>{item.label}</div>
                <div className="num" style={{ fontSize: 20, fontWeight: 600, marginTop: 2 }}>{item.value}</div>
              </div>
            ))}
          </div>
          <div style={{ marginBottom: 16 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 4, alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <Space size={8}>
                <Text type="secondary">{t('ai.usage.todayQuota')}</Text>
                <Tag bordered={false} color={QUOTA_TAG_COLOR[quotaLevel] ?? 'default'} style={{ margin: 0 }}>
                  {t(`ai.usage.quotaLevel.${quotaLevel}`)}
                </Tag>
                {onOpenAgent && (
                  <Button
                    size="small"
                    type="link"
                    icon={<SettingOutlined />}
                    style={{ padding: 0, height: 'auto' }}
                    onClick={onOpenAgent}
                  >
                    {t('ai.usage.adjustQuota')}
                  </Button>
                )}
              </Space>
              <Text className="num">{formatNumber(data.today.totalTokens)} / {formatNumber(data.dailyTokenLimit)}</Text>
            </div>
            <Progress percent={quotaPercent} status={quotaStatus} />
            {quotaLevel !== 'ok' && (
              <div style={{ fontSize: 12, color: quotaLevel === 'warning' ? '#D97706' : '#DC2626', marginTop: 4 }}>
                {quotaLevel === 'exceeded'
                  ? t('ai.quota.exceeded', { used: quota.used, limit: quota.limit, remaining: quota.remaining, percent: quotaPercent })
                  : quotaLevel === 'critical'
                    ? t('ai.quota.critical', { used: quota.used, limit: quota.limit, remaining: quota.remaining, percent: quotaPercent })
                    : t('ai.quota.warning', { used: quota.used, limit: quota.limit, remaining: quota.remaining, percent: quotaPercent })}
              </div>
            )}
            {data.filterUserId && (
              <div style={{ fontSize: 12, color: '#64748B', marginTop: 4 }}>{t('ai.usage.userFilterQuotaHint')}</div>
            )}
          </div>
          <Card size="small" title={t('ai.usage.byModel')} style={{ marginBottom: 12 }}>
            <Text type="secondary" style={{ fontSize: 12, display: 'block', marginBottom: 8 }}>{t('ai.usage.costHint')}</Text>
            <Table<AiUsageModelRow>
              size="small"
              rowKey={(row) => `${row.providerId ?? 'env'}::${row.model}`}
              pagination={{ pageSize: 10, showSizeChanger: false }}
              scroll={{ x: 760 }}
              dataSource={byModel}
              locale={{ emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={t('common.empty')} /> }}
              columns={[
                {
                  title: t('ai.usage.provider'),
                  key: 'provider',
                  width: 160,
                  render: (_: unknown, row) => (
                    <span>{row.providerName || (row.providerId ? '—' : 'ENV')}</span>
                  ),
                },
                { title: t('ai.usage.model'), dataIndex: 'model', render: (value: string) => <span style={{ fontWeight: 600 }}>{value}</span> },
                { title: t('ai.usage.requests'), dataIndex: 'requests', align: 'right', className: 'num', width: 80, render: formatNumber },
                { title: t('ai.usage.inputTokens'), dataIndex: 'inputTokens', align: 'right', className: 'num', render: formatNumber },
                { title: t('ai.usage.outputTokens'), dataIndex: 'outputTokens', align: 'right', className: 'num', render: formatNumber },
                { title: t('ai.usage.totalTokens'), dataIndex: 'totalTokens', align: 'right', className: 'num', render: formatNumber },
                {
                  title: t('ai.usage.costCol'),
                  dataIndex: 'costMicros',
                  align: 'right',
                  className: 'num',
                  width: 110,
                  render: (value: number) => formatUsd(value),
                },
              ]}
            />
          </Card>
          <Card size="small" title={t('ai.usage.byDate')} style={{ marginBottom: 12 }}>
            <Table<AiUsageDay>
              size="small"
              rowKey="date"
              pagination={false}
              scroll={{ x: 520 }}
              dataSource={[...data.byDate].reverse()}
              locale={{ emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={t('common.empty')} /> }}
              columns={[
                { title: t('ai.usage.date'), dataIndex: 'date', width: 110 },
                { title: t('ai.usage.requests'), dataIndex: 'requests', align: 'right', className: 'num', render: (value: number) => formatNumber(value) },
                { title: t('ai.usage.inputTokens'), dataIndex: 'inputTokens', align: 'right', className: 'num', render: (value: number) => formatNumber(value) },
                { title: t('ai.usage.outputTokens'), dataIndex: 'outputTokens', align: 'right', className: 'num', render: (value: number) => formatNumber(value) },
                { title: t('ai.usage.totalTokens'), dataIndex: 'totalTokens', align: 'right', className: 'num', render: (value: number) => formatNumber(value) },
              ]}
            />
          </Card>
          <Card size="small" title={t('ai.usage.byUser')}>
            <Table<AiUsageUser>
              size="small"
              rowKey="userId"
              pagination={{ pageSize: 10, showSizeChanger: false }}
              scroll={{ x: 640 }}
              dataSource={byUser}
              locale={{ emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={t('common.empty')} /> }}
              columns={[
                {
                  title: t('ai.usage.user'),
                  key: 'user',
                  render: (_: unknown, row) => (
                    <div>
                      <div style={{ fontWeight: 600 }}>{row.displayName || row.loginName || row.userId}</div>
                      {row.loginName && row.loginName !== row.displayName && (
                        <Text type="secondary" style={{ fontSize: 11 }}>{row.loginName}</Text>
                      )}
                    </div>
                  ),
                },
                { title: t('ai.usage.requests'), dataIndex: 'requests', align: 'right', className: 'num', width: 90, render: (value: number) => formatNumber(value) },
                { title: t('ai.usage.inputTokens'), dataIndex: 'inputTokens', align: 'right', className: 'num', render: (value: number) => formatNumber(value) },
                { title: t('ai.usage.outputTokens'), dataIndex: 'outputTokens', align: 'right', className: 'num', render: (value: number) => formatNumber(value) },
                { title: t('ai.usage.totalTokens'), dataIndex: 'totalTokens', align: 'right', className: 'num', render: (value: number) => formatNumber(value) },
                { title: t('ai.usage.todayTokens'), dataIndex: 'todayTokens', align: 'right', className: 'num', render: (value: number) => formatNumber(value) },
              ]}
            />
          </Card>
        </>
      )}
    </Card>
  );
}

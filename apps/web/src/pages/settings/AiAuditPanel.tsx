import { useQuery } from '@tanstack/react-query';
import { Alert, Button, Card, Empty, Input, Select, Space, Table, Tag, Typography } from 'antd';
import { DownloadOutlined, SearchOutlined } from '@ant-design/icons';
import { useMemo, useState } from 'react';
import { useI18n } from '../../i18n';
import {
  aiApi, ApiError, type AiAuditFailureRow, type AiAuditToolRow, type AiAuditUserRow,
} from '../../services/api';
import { dateStamp, downloadCsvFile } from './exportUtils';

const { Text } = Typography;
const DAY_OPTIONS = [1, 7, 30, 90];

function formatNumber(value: number) {
  return value.toLocaleString('en-US');
}

function formatPercent(rate: number) {
  return `${(rate * 100).toFixed(2)}%`;
}

function formatUsd(micros: number) {
  return `$${(micros / 1_000_000).toFixed(4)}`;
}

export function AiAuditPanel() {
  const { t } = useI18n();
  const [days, setDays] = useState(7);
  const [keyword, setKeyword] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'error' | 'denied'>('all');
  const auditQuery = useQuery({
    queryKey: ['ai', 'audit', days],
    queryFn: () => aiApi.audit(days),
  });
  const data = auditQuery.data;
  const totals = data?.totals;
  const kw = keyword.trim().toLowerCase();

  const byTool = useMemo(() => {
    const rows = data?.byTool ?? [];
    if (!kw) return rows;
    return rows.filter(row => row.toolName.toLowerCase().includes(kw) || row.source.toLowerCase().includes(kw));
  }, [data?.byTool, kw]);
  const byUser = useMemo(() => {
    const rows = data?.byUser ?? [];
    if (!kw) return rows;
    return rows.filter(row => (row.displayName ?? '').toLowerCase().includes(kw)
      || (row.loginName ?? '').toLowerCase().includes(kw)
      || row.userId.toLowerCase().includes(kw));
  }, [data?.byUser, kw]);
  const recentFailures = useMemo(() => {
    const rows = data?.recentFailures ?? [];
    return rows.filter((row) => {
      if (statusFilter !== 'all' && row.status !== statusFilter) return false;
      if (!kw) return true;
      return (row.displayName ?? '').toLowerCase().includes(kw)
        || (row.loginName ?? '').toLowerCase().includes(kw)
        || row.userId.toLowerCase().includes(kw)
        || row.toolName.toLowerCase().includes(kw)
        || (row.argsPreview ?? '').toLowerCase().includes(kw)
        || (row.resultSummary ?? '').toLowerCase().includes(kw);
    });
  }, [data?.recentFailures, kw, statusFilter]);

  const exportTools = () => {
    const rows: unknown[][] = [
      [
        t('ai.auditPanel.colTool'), t('ai.auditPanel.colSource'), t('ai.auditPanel.colCalls'),
        t('ai.auditPanel.colFailures'), t('ai.auditPanel.failureRate'),
        t('ai.auditPanel.colConfirm'), t('ai.auditPanel.colAvgDuration'),
      ],
      ...byTool.map(row => [
        row.toolName, row.source, row.calls, row.failures,
        formatPercent(row.failureRate), row.confirmRequests, row.avgDurationMs,
      ]),
    ];
    downloadCsvFile(`ai-audit-tools-${days}d-${dateStamp()}.csv`, rows);
  };

  const exportUsers = () => {
    const rows: unknown[][] = [
      [
        t('ai.auditPanel.colUser'), t('ai.auditPanel.colRequests'), t('ai.auditPanel.colFailures'),
        t('ai.auditPanel.failureRate'), t('ai.auditPanel.avgDuration'), t('ai.auditPanel.colToolCalls'),
        t('ai.auditPanel.colToolFailures'), t('ai.auditPanel.toolFailureRate'),
        t('ai.auditPanel.colTokens'), t('ai.auditPanel.colUsageRequests'),
      ],
      ...byUser.map(row => [
        row.displayName || row.loginName || row.userId, row.requests, row.failures,
        formatPercent(row.failureRate), row.avgDurationMs, row.toolCalls,
        row.toolFailures, formatPercent(row.toolFailureRate), row.tokens, row.usageRequests,
      ]),
    ];
    downloadCsvFile(`ai-audit-users-${days}d-${dateStamp()}.csv`, rows);
  };

  const exportFailures = () => {
    const rows: unknown[][] = [
      [
        t('ai.auditPanel.colTime'), t('ai.auditPanel.colUser'), t('ai.auditPanel.colTool'),
        t('ai.auditPanel.colStatus'), t('ai.auditPanel.colArgs'), t('ai.auditPanel.colResult'),
      ],
      ...recentFailures.map(row => [
        new Date(row.createdAt).toLocaleString('zh-CN', { hour12: false }),
        row.displayName || row.loginName || row.userId,
        row.toolName, row.status, row.argsPreview, row.resultSummary,
      ]),
    ];
    downloadCsvFile(`ai-audit-failures-${days}d-${dateStamp()}.csv`, rows);
  };

  const statCards = totals ? [
    { label: t('ai.auditPanel.requests'), value: formatNumber(totals.requests) },
    { label: t('ai.auditPanel.failures'), value: `${formatNumber(totals.failures)}（${formatPercent(totals.failureRate)}）` },
    { label: t('ai.auditPanel.avgDuration'), value: `${formatNumber(totals.avgDurationMs)} ms` },
    { label: t('ai.auditPanel.toolCalls'), value: formatNumber(totals.toolCalls) },
    { label: t('ai.auditPanel.toolFailures'), value: `${formatNumber(totals.toolFailures)}（${formatPercent(totals.toolFailureRate)}）` },
    { label: t('ai.auditPanel.confirms'), value: formatNumber(totals.confirmRequests) },
    { label: t('ai.auditPanel.tokens'), value: formatNumber(totals.tokens) },
    { label: t('ai.auditPanel.cost'), value: formatUsd(totals.costMicros) },
  ] : [];

  return (
    <Card
      size="small"
      title={t('ai.auditPanel.title')}
      extra={(
        <Space wrap>
          <Text type="secondary" style={{ fontSize: 12 }}>{t('ai.auditPanel.hint')}</Text>
          <Input
            allowClear
            size="small"
            prefix={<SearchOutlined style={{ color: '#94A3B8' }} />}
            placeholder={t('ai.auditPanel.searchPlaceholder')}
            value={keyword}
            onChange={(e) => setKeyword(e.target.value)}
            style={{ width: 190 }}
          />
          <Select
            size="small"
            value={days}
            style={{ width: 110 }}
            onChange={setDays}
            options={DAY_OPTIONS.map(value => ({ value, label: t('ai.usage.daysOption', { days: value }) }))}
          />
        </Space>
      )}
    >
      {auditQuery.isError && (
        <Alert
          type="error"
          showIcon
          style={{ marginBottom: 12 }}
          message={auditQuery.error instanceof ApiError ? auditQuery.error.message : t('ai.config.failed')}
        />
      )}
      {data && totals && (
        <>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 10, marginBottom: 16 }}>
            {statCards.map(item => (
              <div key={item.label} className="nx-ai-stat-card">
                <div style={{ fontSize: 12, color: '#64748B' }}>{item.label}</div>
                <div className="num" style={{ fontSize: 18, fontWeight: 600, marginTop: 2 }}>{item.value}</div>
              </div>
            ))}
          </div>
          <Text type="secondary" style={{ fontSize: 12, display: 'block', marginBottom: 12 }}>{t('ai.auditPanel.costHint')}</Text>

          <Card size="small" title={t('extAgent.channelStats')} style={{ marginBottom: 12 }}>
            <Space size={10} wrap>
              {(data.byChannel ?? []).map(row => (
                <Tag key={row.channel} bordered={false} color={row.channel === 'mcp' ? 'purple' : row.channel === 'schedule' ? 'gold' : 'blue'}>
                  {t(`extAgent.channelName.${row.channel}`)} · {formatNumber(row.calls)} / {t('ai.auditPanel.colFailures')} {formatNumber(row.failures)}（{formatPercent(row.failureRate)}）
                </Tag>
              ))}
            </Space>
          </Card>

          <Card
            size="small"
            title={t('ai.auditPanel.byTool')}
            style={{ marginBottom: 12 }}
            extra={(
              <Button size="small" icon={<DownloadOutlined />} disabled={!byTool.length} onClick={exportTools}>
                {t('ai.auditPanel.exportCsv')}
              </Button>
            )}
          >
            <Table<AiAuditToolRow>
              size="small"
              rowKey="toolName"
              pagination={false}
              scroll={{ x: 640 }}
              dataSource={byTool}
              locale={{ emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={t('ai.auditPanel.empty')} /> }}
              columns={[
                { title: t('ai.auditPanel.colTool'), dataIndex: 'toolName', render: (value: string) => <span style={{ fontWeight: 600 }}>{value}</span> },
                {
                  title: t('ai.auditPanel.colSource'),
                  dataIndex: 'source',
                  width: 110,
                  render: (value: string) => (
                    <Tag bordered={false} color={value === 'openapi' ? 'blue' : 'green'} style={{ margin: 0 }}>{value}</Tag>
                  ),
                },
                {
                  title: t('extAgent.channel'),
                  dataIndex: 'channels',
                  width: 150,
                  render: (value: string[] = []) => (
                    <Space size={4} wrap>
                      {(value.length ? value : ['web']).map(ch => (
                        <Tag key={ch} bordered={false} color={ch === 'mcp' ? 'purple' : ch === 'schedule' ? 'gold' : 'default'}>
                          {t(`extAgent.channelName.${ch}`)}
                        </Tag>
                      ))}
                    </Space>
                  ),
                },
                { title: t('ai.auditPanel.colCalls'), dataIndex: 'calls', align: 'right', className: 'num', width: 90, render: formatNumber },
                {
                  title: t('ai.auditPanel.colFailures'),
                  dataIndex: 'failures',
                  align: 'right',
                  width: 150,
                  render: (value: number, row) => (
                    <span className="num">{formatNumber(value)}（{formatPercent(row.failureRate)}）</span>
                  ),
                },
                { title: t('ai.auditPanel.colConfirm'), dataIndex: 'confirmRequests', align: 'right', className: 'num', width: 100, render: formatNumber },
                {
                  title: t('ai.auditPanel.colAvgDuration'),
                  dataIndex: 'avgDurationMs',
                  align: 'right',
                  width: 120,
                  render: (value: number) => <span className="num">{formatNumber(value)} ms</span>,
                },
              ]}
            />
          </Card>

          <Card
            size="small"
            title={t('ai.auditPanel.byUser')}
            style={{ marginBottom: 12 }}
            extra={(
              <Button size="small" icon={<DownloadOutlined />} disabled={!byUser.length} onClick={exportUsers}>
                {t('ai.auditPanel.exportCsv')}
              </Button>
            )}
          >
            <Table<AiAuditUserRow>
              size="small"
              rowKey="userId"
              pagination={{ pageSize: 10, showSizeChanger: false }}
              scroll={{ x: 900 }}
              dataSource={byUser}
              locale={{ emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={t('ai.auditPanel.empty')} /> }}
              columns={[
                {
                  title: t('ai.auditPanel.colUser'),
                  key: 'user',
                  width: 160,
                  render: (_: unknown, row) => (
                    <div>
                      <div style={{ fontWeight: 600 }}>{row.displayName || row.loginName || row.userId}</div>
                      {row.loginName && row.loginName !== row.displayName && (
                        <Text type="secondary" style={{ fontSize: 11 }}>{row.loginName}</Text>
                      )}
                    </div>
                  ),
                },
                { title: t('ai.auditPanel.colRequests'), dataIndex: 'requests', align: 'right', className: 'num', width: 90, render: formatNumber },
                {
                  title: t('ai.auditPanel.colFailures'),
                  key: 'failures',
                  align: 'right',
                  width: 150,
                  render: (_: unknown, row) => (
                    <span className="num">{formatNumber(row.failures)}（{formatPercent(row.failureRate)}）</span>
                  ),
                },
                {
                  title: t('ai.auditPanel.avgDuration'),
                  dataIndex: 'avgDurationMs',
                  align: 'right',
                  width: 110,
                  render: (value: number) => <span className="num">{formatNumber(value)} ms</span>,
                },
                { title: t('ai.auditPanel.colToolCalls'), dataIndex: 'toolCalls', align: 'right', className: 'num', width: 100, render: formatNumber },
                {
                  title: t('ai.auditPanel.colToolFailures'),
                  key: 'toolFailures',
                  align: 'right',
                  width: 150,
                  render: (_: unknown, row) => (
                    <span className="num">{formatNumber(row.toolFailures)}（{formatPercent(row.toolFailureRate)}）</span>
                  ),
                },
                { title: t('ai.auditPanel.colTokens'), dataIndex: 'tokens', align: 'right', className: 'num', width: 110, render: formatNumber },
                { title: t('ai.auditPanel.colUsageRequests'), dataIndex: 'usageRequests', align: 'right', className: 'num', width: 100, render: formatNumber },
              ]}
            />
          </Card>

          <Card
            size="small"
            title={t('ai.auditPanel.recentFailures')}
            extra={(
              <Space size={8}>
                <Select
                  size="small"
                  value={statusFilter}
                  style={{ width: 120 }}
                  onChange={setStatusFilter}
                  options={[
                    { value: 'all', label: t('ai.auditPanel.statusAll') },
                    { value: 'error', label: t('ai.auditPanel.statusError') },
                    { value: 'denied', label: t('ai.auditPanel.statusDenied') },
                  ]}
                />
                <Button size="small" icon={<DownloadOutlined />} disabled={!recentFailures.length} onClick={exportFailures}>
                  {t('ai.auditPanel.exportCsv')}
                </Button>
              </Space>
            )}
          >
            <Table<AiAuditFailureRow>
              size="small"
              rowKey="id"
              pagination={{ pageSize: 10, showSizeChanger: false }}
              scroll={{ x: 900 }}
              dataSource={recentFailures}
              locale={{ emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={t('ai.auditPanel.empty')} /> }}
              columns={[
                {
                  title: t('ai.auditPanel.colTime'),
                  dataIndex: 'createdAt',
                  width: 150,
                  render: (value: string) => (
                    <span className="num" style={{ fontSize: 12 }}>
                      {new Date(value).toLocaleString('zh-CN', { hour12: false })}
                    </span>
                  ),
                },
                {
                  title: t('ai.auditPanel.colUser'),
                  key: 'user',
                  width: 130,
                  render: (_: unknown, row) => row.displayName || row.loginName || row.userId,
                },
                { title: t('ai.auditPanel.colTool'), dataIndex: 'toolName', width: 160 },
                {
                  title: t('ai.auditPanel.colStatus'),
                  dataIndex: 'status',
                  width: 100,
                  render: (value: string) => (
                    <Tag bordered={false} color={value === 'denied' ? 'red' : 'orange'} style={{ margin: 0 }}>{value}</Tag>
                  ),
                },
                {
                  title: t('ai.auditPanel.colArgs'),
                  dataIndex: 'argsPreview',
                  width: 200,
                  render: (value: string) => (
                    <Text code style={{ fontSize: 11 }} ellipsis={{ tooltip: value }}>{value}</Text>
                  ),
                },
                {
                  title: t('ai.auditPanel.colResult'),
                  dataIndex: 'resultSummary',
                  render: (value: string) => value
                    ? <Text ellipsis={{ tooltip: value }} style={{ maxWidth: 260 }}>{value}</Text>
                    : <Text type="secondary">—</Text>,
                },
              ]}
            />
          </Card>
        </>
      )}
    </Card>
  );
}

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Alert, App, Button, Card, Checkbox, Descriptions, Drawer, Empty, Input, InputNumber, Popconfirm, Progress,
  Select, Space, Statistic, Table, Tabs, Tag, Timeline, Tooltip, Typography,
} from 'antd';
import {
  CheckCircleOutlined, ClockCircleOutlined, ReloadOutlined, SearchOutlined, WarningOutlined,
} from '@ant-design/icons';
import dayjs from 'dayjs';
import { useEffect, useState, type ReactNode } from 'react';
import { PERMISSIONS } from '@nexus/shared';
import { useI18n } from '../../i18n';
import {
  ApiError, adminTokenApi, auditApi, backupApi, backupPolicyApi, databaseAdminApi, opsApi,
  type AdminTokenRow, type OpsAnomalyRow, type OpsLogRow, type OpsTraceResult,
} from '../../services/api';
import { usePermissions } from '../../hooks/usePermissions';

const { Text } = Typography;
const cardStyle = { marginBottom: 12, borderRadius: 10, borderColor: '#E9EEF5' };

function MetricCard({ title, value, suffix, tone }: { title: string; value: number | string; suffix?: string; tone?: 'danger' | 'warning' }) {
  return (
    <Card size="small" style={{ ...cardStyle, background: '#FFFFFF' }}>
      <Statistic
        title={<span style={{ fontSize: 12, color: '#64748B' }}>{title}</span>}
        value={value}
        suffix={suffix}
        valueStyle={{
          fontSize: 20, fontWeight: 600,
          color: tone === 'danger' ? '#CF1322' : tone === 'warning' ? '#D46B08' : '#1E293B',
        }}
      />
    </Card>
  );
}

function GroupCard({ title, extra, children }: { title: string; extra?: ReactNode; children: ReactNode }) {
  return (
    <Card size="small" style={cardStyle} title={<span style={{ fontSize: 13, fontWeight: 600 }}>{title}</span>} extra={extra}>
      {children}
    </Card>
  );
}

function levelColor(level: string) {
  return level === 'error' ? 'red' : level === 'warn' ? 'orange' : 'blue';
}

function statusColor(code: number | null) {
  if (!code) return 'default';
  if (code >= 500) return 'red';
  if (code >= 400) return 'orange';
  return 'green';
}

function isNotFound(err: unknown): boolean {
  return err instanceof ApiError && err.status === 404;
}

function formatBytes(n: number): string {
  if (!Number.isFinite(n) || n <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let i = 0;
  let v = n;
  while (v >= 1024 && i < units.length - 1) { v /= 1024; i += 1; }
  return `${v.toFixed(i === 0 ? 0 : 2)} ${units[i]}`;
}

export function OpsTab() {
  const { t } = useI18n();
  const { message } = App.useApp();
  const qc = useQueryClient();
  const { can } = usePermissions();
  const canManage = can(PERMISSIONS.PLATFORM_TENANT_MANAGE);

  const [activeTab, setActiveTab] = useState(() => {
    const section = new URLSearchParams(window.location.search).get('section');
    return section === 'database' ? 'database' : 'overview';
  });
  const [logFilter, setLogFilter] = useState<Record<string, string | number | undefined>>({ page: 1, size: 20 });
  const [anomalyFilter, setAnomalyFilter] = useState<Record<string, string | number | undefined>>({ page: 1, size: 20 });
  const [days, setDays] = useState(7);
  const [traceId, setTraceId] = useState<string | null>(null);
  const [legacyMode, setLegacyMode] = useState(false);
  const [tokenIncludeRevoked, setTokenIncludeRevoked] = useState(false);
  const [tokenUnusedDays, setTokenUnusedDays] = useState(30);
  const [tokenIncludeNeverExpires, setTokenIncludeNeverExpires] = useState(false);
  const [dbUrlInput, setDbUrlInput] = useState('');
  const [dbNote, setDbNote] = useState('');
  const [importContent, setImportContent] = useState('');
  const [limitGb, setLimitGb] = useState<number | null>(null);
  const [warnThreshold, setWarnThreshold] = useState(80);
  const [policyEnabled, setPolicyEnabled] = useState(false);
  const [policyHours, setPolicyHours] = useState(24);
  const [policyKeep, setPolicyKeep] = useState(14);

  const legacyAudit = useQuery({
    queryKey: ['ops', 'legacy-audit', legacyMode, logFilter.page],
    queryFn: () => auditApi.events({ page: Number(logFilter.page ?? 1), size: 20 }),
    enabled: legacyMode && activeTab === 'logs',
  });

  const markLegacy = (err: unknown) => {
    if (isNotFound(err)) setLegacyMode(true);
  };

  const overview = useQuery({
    queryKey: ['ops', 'overview'], queryFn: async () => {
      try { return await opsApi.overview(); }
      catch (err) { markLegacy(err); return null; }
    }, enabled: activeTab === 'overview' && !legacyMode, refetchInterval: 30_000,
  });
  const logs = useQuery({
    queryKey: ['ops', 'logs', logFilter], queryFn: async () => {
      try { return await opsApi.logs(logFilter); }
      catch (err) { markLegacy(err); return null; }
    }, enabled: activeTab === 'logs' && !legacyMode, refetchInterval: 15_000,
  });
  const calls = useQuery({
    queryKey: ['ops', 'calls', days], queryFn: async () => {
      try { return await opsApi.calls(days); }
      catch (err) { markLegacy(err); return null; }
    }, enabled: activeTab === 'calls' && !legacyMode,
  });
  const anomalies = useQuery({
    queryKey: ['ops', 'anomalies', anomalyFilter], queryFn: async () => {
      try { return await opsApi.anomalies(anomalyFilter); }
      catch (err) { markLegacy(err); return null; }
    }, enabled: activeTab === 'anomalies' && !legacyMode, refetchInterval: 30_000,
  });
  const trace = useQuery({
    queryKey: ['ops', 'trace', traceId], queryFn: () => opsApi.trace(traceId!),
    enabled: Boolean(traceId) && !legacyMode,
  });

  const invalidate = () => { void qc.invalidateQueries({ queryKey: ['ops'] }); };
  const scanMutation = useMutation({
    mutationFn: opsApi.scan,
    onSuccess: (r) => { invalidate(); void message.success(t('ops.scanDone', { n: r.count })); },
  });
  const ackMutation = useMutation({
    mutationFn: (id: string) => opsApi.acknowledge(id),
    onSuccess: () => { invalidate(); void message.success(t('ops.ackDone')); },
  });
  const adminTokens = useQuery({
    queryKey: ['ops', 'admin-tokens', tokenIncludeRevoked],
    queryFn: () => adminTokenApi.list({ includeRevoked: String(tokenIncludeRevoked) }),
    enabled: activeTab === 'tokens' && canManage && !legacyMode,
  });
  const revokeTokenMutation = useMutation({
    mutationFn: (id: string) => adminTokenApi.revoke(id),
    onSuccess: () => { invalidate(); void message.success(t('ops.tokens.revoked')); },
  });
  const revokeStaleMutation = useMutation({
    mutationFn: () => adminTokenApi.revokeStale(tokenUnusedDays, tokenIncludeNeverExpires),
    onSuccess: (r) => { invalidate(); void message.success(t('ops.tokens.staleDone', { n: r.count })); },
  });
  const dbStatus = useQuery({
    queryKey: ['ops', 'db-status'], queryFn: databaseAdminApi.status,
    enabled: activeTab === 'database' && canManage && !legacyMode,
  });
  const dbDiagnostics = useQuery({
    queryKey: ['ops', 'db-diagnostics'], queryFn: databaseAdminApi.diagnostics,
    enabled: activeTab === 'database' && canManage && !legacyMode,
  });
  const dbSizes = useQuery({
    queryKey: ['ops', 'db-sizes'], queryFn: () => databaseAdminApi.sizes(),
    enabled: activeTab === 'database' && canManage && !legacyMode,
  });
  const capacityPolicy = useQuery({
    queryKey: ['ops', 'db-capacity-policy'], queryFn: databaseAdminApi.capacityPolicy,
    enabled: activeTab === 'database' && canManage && !legacyMode,
  });
  useEffect(() => {
    const p = capacityPolicy.data;
    if (!p) return;
    setLimitGb(p.limitBytes ? Math.round((p.limitBytes / (1024 ** 3)) * 100) / 100 : null);
    setWarnThreshold(p.warnThresholdPct);
  }, [capacityPolicy.data]);
  const saveCapacity = useMutation({
    mutationFn: () => databaseAdminApi.setCapacityPolicy({
      limitBytes: limitGb && limitGb > 0 ? Math.round(limitGb * 1024 ** 3) : null,
      warnThresholdPct: warnThreshold,
    }),
    onSuccess: async () => {
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['ops', 'db-capacity-policy'] }),
        qc.invalidateQueries({ queryKey: ['ops', 'db-sizes'] }),
      ]);
      void message.success(t('ops.db.capacitySaved'));
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : t('ops.db.capacitySaveFailed')),
  });
  const backupList = useQuery({
    queryKey: ['ops', 'db-backups'], queryFn: backupApi.list,
    enabled: activeTab === 'database' && canManage && !legacyMode,
  });
  const backupPolicy = useQuery({
    queryKey: ['ops', 'backup-policy'], queryFn: backupPolicyApi.get,
    enabled: activeTab === 'database' && canManage && !legacyMode,
  });
  useEffect(() => {
    const p = backupPolicy.data;
    if (!p) return;
    setPolicyEnabled(p.enabled);
    setPolicyHours(p.intervalHours);
    setPolicyKeep(p.keepCount);
  }, [backupPolicy.data]);
  const policySave = useMutation({
    mutationFn: () => backupPolicyApi.set({ enabled: policyEnabled, intervalHours: policyHours, keepCount: policyKeep }),
    onSuccess: () => { void qc.invalidateQueries({ queryKey: ['ops', 'backup-policy'] }); invalidate(); void message.success(t('ops.db.policyDone')); },
  });
  const importBackup = useMutation({
    mutationFn: (content: string) => backupPolicyApi.importFile(content, dbNote.trim() || undefined),
    onSuccess: () => { setImportContent(''); invalidate(); void message.success(t('ops.db.importDone')); },
  });
  const dbTest = useMutation({ mutationFn: (url: string) => databaseAdminApi.test(url) });
  const dbApply = useMutation({
    mutationFn: (url: string) => databaseAdminApi.apply(url),
    onSuccess: (r) => {
      setDbUrlInput('');
      invalidate();
      void message.info(r.hint);
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : t('ops.db.testFail')),
  });
  const dbBackup = useMutation({
    mutationFn: (note?: string) => databaseAdminApi.backup(note),
    onSuccess: () => { invalidate(); void message.success(t('ops.db.backupDone')); },
  });
  const backupRestore = useMutation({
    mutationFn: (id: string) => backupApi.restore(id),
    onSuccess: (r) => { invalidate(); void message.success(t('ops.db.restoreDone', { n: r.restoredRows })); },
  });

  const updateLog = (patch: Record<string, string | number | undefined>) => {
    setLogFilter(prev => ({ ...prev, ...patch, page: patch.page ?? 1 }));
  };
  const updateAnomaly = (patch: Record<string, string | number | undefined>) => {
    setAnomalyFilter(prev => ({ ...prev, ...patch, page: patch.page ?? 1 }));
  };

  const renderLegacyNotice = () => (
    <Alert
      type="warning"
      showIcon
      style={{ marginBottom: 12 }}
      message={t('ops.legacyNotice')}
      description={t('ops.legacyHint')}
    />
  );

  const renderOverview = () => {
    if (legacyMode) return renderLegacyNotice();
    const o = overview.data;
    if (!o) return null;
    return (
      <div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(170px, 1fr))', gap: 8, marginBottom: 12 }}>
          <MetricCard title={t('ops.metric.requests24h')} value={o.runtime.tenantRequests24h} />
          <MetricCard title={t('ops.metric.errors24h')} value={o.runtime.tenantErrors24h} tone={o.runtime.tenantErrors24h ? 'danger' : undefined} />
          <MetricCard title={t('ops.metric.avgDuration')} value={o.runtime.avgDurationMs} suffix="ms" />
          <MetricCard title={t('ops.metric.p95Duration')} value={o.runtime.p95DurationMs} suffix="ms" tone={o.runtime.p95DurationMs > 3000 ? 'warning' : undefined} />
          <MetricCard title={t('ops.metric.openAnomalies')} value={o.anomalies.open} tone={o.anomalies.critical ? 'danger' : o.anomalies.open ? 'warning' : undefined} />
          <MetricCard title={t('ops.metric.criticalAnomalies')} value={o.anomalies.critical} tone={o.anomalies.critical ? 'danger' : undefined} />
          <MetricCard title={t('ops.metric.activeUsers')} value={o.runtime.activeUsers24h} />
          <MetricCard title={t('ops.metric.lastHour')} value={o.runtime.requestsLastHour} />
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: 12 }}>
          <GroupCard title={t('ops.card.runtime')}>
            <Descriptions size="small" column={1} colon={false}>
              <Descriptions.Item label={t('ops.metric.uptime')}>{Math.floor(o.runtime.uptimeSeconds / 3600)}h {Math.floor(o.runtime.uptimeSeconds % 3600 / 60)}m</Descriptions.Item>
              <Descriptions.Item label={t('ops.metric.lastHour')}>{o.runtime.requestsLastHour} / {t('ops.metric.errors24h')} {o.runtime.errorsLastHour}</Descriptions.Item>
              <Descriptions.Item label="Node / Memory">{o.runtime.node} · {(o.runtime.memory.heapUsed / 1048576).toFixed(0)} MB</Descriptions.Item>
            </Descriptions>
          </GroupCard>
          <GroupCard title={t('ops.card.calls')}>
            <Descriptions size="small" column={1} colon={false}>
              <Descriptions.Item label={t('ops.metric.toolCalls')}>{o.calls.toolCalls24h} ({t('ops.metric.toolFailures')}: {o.calls.toolFailures24h})</Descriptions.Item>
              <Descriptions.Item label={t('ops.metric.confirmPending')}>{o.calls.confirmPending24h}</Descriptions.Item>
              <Descriptions.Item label={t('ops.metric.automationRuns')}>{o.calls.automationRuns24h} ({t('ops.calls.failures')}: {o.calls.automationFailures24h})</Descriptions.Item>
              <Descriptions.Item label={t('ops.metric.aiTaskRuns')}>{o.calls.aiTaskRuns24h} ({t('ops.calls.failures')}: {o.calls.aiTaskFailures24h})</Descriptions.Item>
            </Descriptions>
          </GroupCard>
          <GroupCard title={t('ops.card.queues')}>
            <Descriptions size="small" column={1} colon={false}>
              <Descriptions.Item label={t('ops.metric.outboxPending')}>{o.queues.outboxPending}</Descriptions.Item>
              <Descriptions.Item label={t('ops.metric.outboxFailed')}>{o.queues.outboxFailed + o.queues.outboxDead}</Descriptions.Item>
              <Descriptions.Item label={t('ops.metric.deadLetters')}>{o.queues.automationDeadLetters}</Descriptions.Item>
              <Descriptions.Item label={t('ops.metric.notifyFailed')}>{o.queues.notificationFailed}</Descriptions.Item>
            </Descriptions>
          </GroupCard>
          <GroupCard title={t('ops.card.jobs')}>
            <Descriptions size="small" column={1} colon={false}>
              <Descriptions.Item label={t('ops.metric.enabledJobs')}>{o.jobs.enabled} ({t('ops.metric.jobRuns24h')}: {o.jobs.runs24h})</Descriptions.Item>
              <Descriptions.Item label={t('ops.metric.activeAiTasks')}>{o.jobs.activeAiTasks} / {t('ops.metric.pausedAiTasks')}: {o.jobs.pausedAiTasks}</Descriptions.Item>
            </Descriptions>
          </GroupCard>
          <GroupCard title={t('ops.card.security')}>
            <Descriptions size="small" column={1} colon={false}>
              <Descriptions.Item label={t('ops.metric.apiTokens')}>{o.security.activeApiTokens}</Descriptions.Item>
              <Descriptions.Item label={t('ops.metric.externalAgents')}>{o.security.externalAgentsEnabled}</Descriptions.Item>
              <Descriptions.Item label={t('ops.metric.lastBackup')}>
                {o.security.lastBackupAt ? dayjs(o.security.lastBackupAt).format('YYYY-MM-DD HH:mm') : '-'}
              </Descriptions.Item>
            </Descriptions>
          </GroupCard>
          <GroupCard title={t('ops.card.audit')}>
            <Descriptions size="small" column={1} colon={false}>
              <Descriptions.Item label={t('ops.metric.auditEvents')}>{o.audit.events24h}</Descriptions.Item>
              <Descriptions.Item label={t('ops.metric.sensitiveEvents')}>{o.audit.sensitiveEvents24h}</Descriptions.Item>
            </Descriptions>
          </GroupCard>
        </div>
      </div>
    );
  };

  const renderLogs = () => legacyMode ? (
    <div>
      {renderLegacyNotice()}
      <GroupCard title={t('ops.tab.logs')} extra={<Button size="small" icon={<ReloadOutlined />} onClick={() => void legacyAudit.refetch()} />}>
        <Table
          size="small" rowKey="id" loading={legacyAudit.isFetching} dataSource={legacyAudit.data?.items ?? []}
          pagination={{
            current: Number(logFilter.page ?? 1), pageSize: 20, showSizeChanger: false,
            total: legacyAudit.data?.total ?? 0, onChange: p => updateLog({ page: p }),
          }}
          columns={[
            { title: t('ops.time'), dataIndex: 'occurredAt', width: 145, render: (v: string) => dayjs(v).format('MM-DD HH:mm:ss') },
            { title: t('audit.column.action'), dataIndex: 'action', ellipsis: true },
            { title: t('audit.column.resourceType'), dataIndex: 'resourceType', width: 140 },
            { title: t('audit.column.operator'), dataIndex: 'userName', width: 110 },
            { title: t('ops.requestId'), dataIndex: 'requestId', width: 150, ellipsis: true },
          ]}
        />
      </GroupCard>
    </div>
  ) : (
    <GroupCard
      title={t('ops.tab.logs')}
      extra={<Space size={6}>
        <Input.Search placeholder={t('ops.keyword')} allowClear style={{ width: 220 }}
          onSearch={v => updateLog({ keyword: v.trim() || undefined })} />
        <Select allowClear placeholder={t('ops.level')} style={{ width: 100 }}
          onChange={v => updateLog({ level: v })}
          options={['info', 'warn', 'error'].map(v => ({ value: v, label: v }))} />
        <Select allowClear placeholder={t('ops.status')} style={{ width: 100 }}
          onChange={v => updateLog({ status: v })}
          options={['200', '400', '401', '403', '404', '500'].map(v => ({ value: v, label: v }))} />
        <Tooltip title={t('ops.requestIdHint')}>
          <Input prefix={<SearchOutlined />} placeholder={t('ops.requestId')} style={{ width: 180 }} allowClear
            onChange={e => updateLog({ requestId: e.target.value.trim() || undefined })} />
        </Tooltip>
        <Input placeholder={t('ops.from')} style={{ width: 155 }} allowClear
          onChange={e => updateLog({ from: e.target.value.trim() || undefined })} onPressEnter={e => updateLog({ from: (e.target as HTMLInputElement).value.trim() || undefined })} />
        <Input placeholder={t('ops.to')} style={{ width: 155 }} allowClear
          onChange={e => updateLog({ to: e.target.value.trim() || undefined })} onPressEnter={e => updateLog({ to: (e.target as HTMLInputElement).value.trim() || undefined })} />
        <Button size="small" icon={<ReloadOutlined />} onClick={() => void logs.refetch()} />
      </Space>}
    >
      <Text type="secondary" style={{ fontSize: 11.5, display: 'block', marginBottom: 8 }}>{t('ops.requestIdHint')}</Text>
      <Table<OpsLogRow>
        size="small" rowKey="id" loading={logs.isFetching} dataSource={logs.data?.items ?? []}
        scroll={{ x: 960 }}
        pagination={{
          current: Number(logFilter.page ?? 1), pageSize: 20, showSizeChanger: false,
          total: logs.data?.total ?? 0, onChange: p => updateLog({ page: p }),
        }}
        columns={[
          { title: t('ops.time'), dataIndex: 'occurredAt', width: 145, render: (v: string) => dayjs(v).format('MM-DD HH:mm:ss') },
          { title: t('ops.level'), dataIndex: 'level', width: 70, render: (v: string) => <Tag color={levelColor(v)} bordered={false}>{v.toUpperCase()}</Tag> },
          { title: t('ops.status'), dataIndex: 'statusCode', width: 70, render: (v: number | null) => v ? <Tag color={statusColor(v)} bordered={false}>{v}</Tag> : '-' },
          { title: t('ops.method'), dataIndex: 'method', width: 70, render: (v: string | null) => v ?? '-' },
          { title: t('ops.route'), dataIndex: 'route', width: 220, ellipsis: true, render: (v: string | null) => <code>{v ?? '-'}</code> },
          { title: t('ops.duration'), dataIndex: 'durationMs', width: 85, render: (v: number | null) => v === null ? '-' : `${v}ms` },
          { title: t('ops.user'), dataIndex: 'userName', width: 110, ellipsis: true, render: (v: string | null) => v ?? '-' },
          { title: t('ops.requestId'), dataIndex: 'requestId', width: 150, render: (v: string) => <Button size="small" type="link" style={{ padding: 0, fontSize: 11 }} onClick={() => setTraceId(v)}>{v.slice(0, 14)}…</Button> },
          { title: t('ops.message'), dataIndex: 'message', ellipsis: true, render: (v: string | null) => v ?? '-' },
        ]}
      />
    </GroupCard>
  );

  const renderCalls = () => {
    if (legacyMode) return renderLegacyNotice();
    const c = calls.data;
    return (
      <div>
        <div className="nx-page-toolbar" style={{ marginBottom: 12 }}>
          <Space size={8}>
            <span style={{ fontSize: 12, color: '#475569' }}>{t('ops.calls.days')}</span>
            <Select value={days} onChange={setDays} style={{ width: 100 }}
              options={[1, 7, 14, 30].map(v => ({ value: v, label: `${v}d` }))} />
          </Space>
          <div className="nx-toolbar-spacer" />
          <Button size="small" icon={<ReloadOutlined />} onClick={() => void calls.refetch()}>{t('ops.refresh')}</Button>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))', gap: 12 }}>
          <GroupCard title={t('ops.calls.tools')}>
            <Table size="small" rowKey="name" pagination={false} dataSource={c?.byTool ?? []} scroll={{ x: 560 }}
              columns={[
                { title: t('ops.calls.tool'), dataIndex: 'name', ellipsis: true, render: (v: string) => <code>{v}</code> },
                { title: t('ops.calls.calls'), dataIndex: 'calls', width: 65 },
                { title: t('ops.calls.confirms'), dataIndex: 'confirms', width: 65 },
                { title: t('ops.calls.failureRate'), dataIndex: 'failureRate', width: 85, render: (v: number) => `${(v * 100).toFixed(1)}%` },
                { title: t('ops.calls.avgMs'), dataIndex: 'avgDurationMs', width: 85 },
              ]} />
          </GroupCard>
          <GroupCard title={t('ops.calls.routes')}>
            <Table size="small" rowKey={(r) => `${r.method}-${r.route ?? ''}`} pagination={false} dataSource={c?.byRoute ?? []} scroll={{ x: 560 }}
              columns={[
                { title: t('ops.route'), dataIndex: 'route', ellipsis: true, render: (v: string | null) => <code>{v ?? '-'}</code> },
                { title: t('ops.calls.calls'), dataIndex: 'calls', width: 65 },
                { title: t('ops.calls.failures'), dataIndex: 'errors', width: 65 },
                { title: t('ops.calls.avgMs'), dataIndex: 'avgDurationMs', width: 85 },
                { title: t('ops.calls.maxMs'), dataIndex: 'maxDurationMs', width: 85 },
              ]} />
          </GroupCard>
          <GroupCard title={t('ops.calls.automation')}>
            <Table size="small" rowKey="actionType" pagination={false} dataSource={c?.byAutomation ?? []}
              columns={[
                { title: t('ops.calls.action'), dataIndex: 'actionType' },
                { title: t('ops.calls.calls'), dataIndex: 'calls', width: 70 },
                { title: t('ops.calls.failureRate'), dataIndex: 'failureRate', width: 90, render: (v: number) => `${(v * 100).toFixed(1)}%` },
              ]} />
          </GroupCard>
          <GroupCard title={t('ops.calls.channels')}>
            <Table size="small" rowKey="channel" pagination={false} dataSource={c?.byChannel ?? []}
              columns={[
                { title: t('ops.calls.channels'), dataIndex: 'channel', render: (v: string) => <Tag bordered={false} color="blue">{v}</Tag> },
                { title: t('ops.calls.calls'), dataIndex: 'calls' },
                { title: t('ops.calls.failures'), dataIndex: 'failures' },
              ]} />
          </GroupCard>
        </div>
      </div>
    );
  };

  const renderAnomalies = () => legacyMode ? renderLegacyNotice() : (
    <GroupCard
      title={t('ops.tab.anomalies')}
      extra={<Space size={6}>
        <Select allowClear placeholder={t('ops.anomalies.severity')} style={{ width: 120 }}
          onChange={v => updateAnomaly({ severity: v })}
          options={['critical', 'warning', 'info'].map(v => ({ value: v, label: v }))} />
        <Select allowClear placeholder={t('ops.anomalies.rule')} style={{ width: 180 }}
          onChange={v => updateAnomaly({ ruleCode: v })}
          options={Object.entries(anomalies.data?.rules ?? {}).map(([value, label]) => ({ value, label }))} />
        <Select allowClear placeholder={t('ops.anomalies.pending')} style={{ width: 120 }}
          onChange={v => updateAnomaly({ acknowledged: v })}
          options={[{ value: 'false', label: t('ops.anomalies.pending') }, { value: 'true', label: t('ops.anomalies.acknowledged') }]} />
        {canManage && <Button size="small" type="primary" icon={<WarningOutlined />} loading={scanMutation.isPending}
          onClick={() => scanMutation.mutate()}>{t('ops.scan')}</Button>}
      </Space>}
    >
      <Alert type="info" showIcon style={{ marginBottom: 10, padding: '6px 10px', fontSize: 12 }} message={t('ops.anomalies.hint')} />
      <Table<OpsAnomalyRow>
        size="small" rowKey="id" loading={anomalies.isFetching} dataSource={anomalies.data?.items ?? []}
        scroll={{ x: 920 }}
        pagination={{
          current: Number(anomalyFilter.page ?? 1), pageSize: 20, showSizeChanger: false,
          total: anomalies.data?.total ?? 0, onChange: p => updateAnomaly({ page: p }),
        }}
        columns={[
          { title: t('ops.time'), dataIndex: 'occurredAt', width: 140, render: (v: string) => dayjs(v).format('MM-DD HH:mm:ss') },
          { title: t('ops.anomalies.severity'), dataIndex: 'severity', width: 90, render: (v: string) => <Tag color={v === 'critical' ? 'red' : v === 'warning' ? 'orange' : 'blue'} bordered={false}>{v}</Tag> },
          { title: t('ops.anomalies.rule'), dataIndex: 'ruleCode', width: 150, render: (v: string) => anomalies.data?.rules[v] ?? v },
          { title: t('ops.message'), dataIndex: 'detail', ellipsis: true, render: (v: string | null, row) => v ?? row.title },
          { title: t('ops.status'), dataIndex: 'acknowledged', width: 95, render: (v: boolean) => v
            ? <Tag color="default" bordered={false}><CheckCircleOutlined /> {t('ops.anomalies.acknowledged')}</Tag>
            : <Tag color="orange" bordered={false}>{t('ops.anomalies.pending')}</Tag> },
          { title: t('ops.requestId'), dataIndex: 'requestId', width: 140, render: (v: string | null) => v
            ? <Button size="small" type="link" style={{ padding: 0, fontSize: 11 }} onClick={() => setTraceId(v)}>{v.slice(0, 14)}…</Button> : '-' },
          {
            title: t('common.action'), key: 'action', width: 100,
            render: (_, row) => canManage && !row.acknowledged
              ? <Button size="small" type="link" loading={ackMutation.isPending} onClick={() => ackMutation.mutate(row.id)}>{t('ops.ack')}</Button>
              : null,
          },
        ]}
      />
    </GroupCard>
  );

  const renderTokens = () => {
    const stats = adminTokens.data?.stats;
    return (
      <GroupCard
        title={t('ops.tokens.title')}
        extra={
          <Space size={8} wrap>
            <span style={{ fontSize: 12, color: '#64748B' }}>{t('ops.tokens.unusedDays')}</span>
            <InputNumber size="small" min={1} max={365} value={tokenUnusedDays}
              onChange={v => setTokenUnusedDays(Number(v ?? 30))} style={{ width: 72 }} />
            <Checkbox checked={tokenIncludeNeverExpires} onChange={e => setTokenIncludeNeverExpires(e.target.checked)}>
              {t('ops.tokens.includeNeverExpires')}
            </Checkbox>
            <Button size="small" danger icon={<WarningOutlined />} loading={revokeStaleMutation.isPending}
              disabled={!canManage} onClick={() => revokeStaleMutation.mutate()}>
              {t('ops.tokens.revokeStale')}
            </Button>
            <Button size="small" icon={<ReloadOutlined />} onClick={() => void adminTokens.refetch()}>{t('ops.refresh')}</Button>
          </Space>
        }
      >
        <Alert type="info" showIcon style={{ marginBottom: 10, padding: '6px 10px' }} message={t('ops.tokens.hint')} />
        <Space size={16} wrap style={{ marginBottom: 10 }}>
          <Text style={{ fontSize: 12 }}>{t('ops.tokens.active')}: <b>{stats?.active ?? 0}</b></Text>
          <Text style={{ fontSize: 12 }}>{t('ops.tokens.neverExpires')}: <b>{stats?.neverExpires ?? 0}</b></Text>
          <Text style={{ fontSize: 12 }}>{t('ops.tokens.expired')}: <b>{stats?.expired ?? 0}</b></Text>
          <Text style={{ fontSize: 12 }}>{t('ops.tokens.neverUsed')}: <b>{stats?.neverUsed ?? 0}</b></Text>
          <Checkbox checked={tokenIncludeRevoked} onChange={e => setTokenIncludeRevoked(e.target.checked)}>
            {t('ops.tokens.showRevoked')}
          </Checkbox>
        </Space>
        <Table<AdminTokenRow>
          size="small" rowKey="id" loading={adminTokens.isFetching} dataSource={adminTokens.data?.items ?? []}
          scroll={{ x: 960 }}
          pagination={{ pageSize: 20, showSizeChanger: false }}
          columns={[
            { title: t('extAgent.tokenName'), dataIndex: 'name', width: 140, ellipsis: true },
            { title: t('ops.tokens.owner'), dataIndex: 'userName', width: 120, render: (v: string | null, row) => v ?? row.loginName ?? '-' },
            { title: t('extAgent.tokenPrefix'), dataIndex: 'tokenPrefix', width: 140, render: (v: string) => <code>{v}…</code> },
            {
              title: t('extAgent.expiresAt'), dataIndex: 'neverExpires', width: 120,
              render: (never: boolean, row) => never
                ? <Tag color="gold" bordered={false}>{t('extAgent.neverExpires')}</Tag>
                : row.expiresAt ? dayjs(row.expiresAt).format('YYYY-MM-DD') : '-',
            },
            { title: t('ops.tokens.lastUsed'), dataIndex: 'lastUsedAt', width: 140, render: (v: string | null) => v ? dayjs(v).format('MM-DD HH:mm') : '-' },
            { title: t('extAgent.status'), dataIndex: 'revokedAt', width: 90,
              render: (v: string | null, row) => v
                ? <Tag color="default" bordered={false}>{t('extAgent.revoked')}</Tag>
                : row.expiresAt && new Date(row.expiresAt).getTime() < Date.now()
                  ? <Tag color="orange" bordered={false}>{t('ops.tokens.expired')}</Tag>
                  : <Tag color="green" bordered={false}>{t('extAgent.active')}</Tag> },
            {
              title: t('common.action'), key: 'action', width: 100,
              render: (_, row) => canManage && !row.revokedAt
                ? <Popconfirm title={t('extAgent.revokeConfirm')} onConfirm={() => revokeTokenMutation.mutate(row.id)}>
                    <Button size="small" danger type="link">{t('extAgent.revoke')}</Button>
                  </Popconfirm>
                : null,
            },
          ]}
        />
      </GroupCard>
    );
  };

  const renderDatabase = () => {
    const s = dbStatus.data;
    const d = dbDiagnostics.data;
    const sizes = dbSizes.data;
    return (
      <div>
        <GroupCard title={t('ops.db.status')} extra={<Button size="small" icon={<ReloadOutlined />} onClick={() => {
          void dbStatus.refetch(); void dbDiagnostics.refetch(); void dbSizes.refetch();
          void capacityPolicy.refetch(); void backupList.refetch();
        }}>{t('ops.refresh')}</Button>}>
          <Alert
            type={s?.productionReady ? 'success' : 'warning'} showIcon
            style={{ marginBottom: 10, padding: '7px 10px' }}
            message={s?.productionReady ? t('ops.db.ready') : t('ops.db.fallbackNotice')}
          />
          <Space size={16} wrap style={{ marginBottom: 10 }}>
            <Text style={{ fontSize: 12 }}>{t('ops.db.driver')}: <b>{s?.driver ?? '-'}</b></Text>
            <Text style={{ fontSize: 12 }}>{t('ops.db.sessionDriver')}: <b>{s?.sessionDriver ?? '-'}</b></Text>
            <Text style={{ fontSize: 12 }}>{t('ops.db.poolMax')}: <b>{s?.poolMax ?? '-'}</b></Text>
            <Text style={{ fontSize: 12 }}>{t('ops.db.migrations')}: <b>{s?.migrationCount ?? '-'}</b></Text>
            {s?.latencyMs !== null && s?.latencyMs !== undefined && (
              <Text style={{ fontSize: 12 }}>{t('ops.db.latency')}: <b>{s.latencyMs} ms</b></Text>
            )}
          </Space>
          <Table
            size="small" rowKey="name" pagination={false} dataSource={d?.checks ?? []}
            columns={[
              { title: t('ops.db.check'), dataIndex: 'name', width: 180 },
              { title: t('ops.db.result'), dataIndex: 'ok', width: 100, render: (ok: boolean) =>
                <Tag color={ok ? 'green' : 'orange'} bordered={false}>{ok ? t('ops.db.pass') : t('ops.db.fail')}</Tag> },
              { title: t('ops.db.detail'), dataIndex: 'detail' },
            ]}
          />
        </GroupCard>

        <GroupCard title={t('ops.db.sizesTitle')} extra={<Text style={{ fontSize: 12, color: '#64748B' }}>
          {s?.serverVersion ? `${t('ops.db.serverVersion')}: ${s.serverVersion.split(' on ')[0]}` : ''}
        </Text>}>
          <div style={{ fontSize: 12, color: '#64748B', marginBottom: 10 }}>{t('ops.db.sizesHint')}</div>
          {(sizes?.warning || sizes?.exceeded) && (
            <Alert
              type={sizes.exceeded ? 'error' : 'warning'} showIcon
              style={{ marginBottom: 10, padding: '7px 10px' }}
              message={sizes.exceeded ? t('ops.db.limitExceeded') : t('ops.db.limitWarning', { pct: sizes.warnThresholdPct })}
            />
          )}
          <Space size={12} wrap style={{ marginBottom: 10 }}>
            <MetricCard title={t('ops.db.dbTotal')} value={sizes?.totalSize ?? formatBytes(Number(s?.databaseSize ?? 0))} />
            <MetricCard title={t('ops.db.dbLimit')} value={sizes?.limitBytes ? formatBytes(sizes.limitBytes) : t('ops.db.unlimited')} />
            <MetricCard title={t('ops.db.remaining')} value={sizes?.remainingBytes !== null && sizes?.remainingBytes !== undefined ? formatBytes(sizes.remainingBytes) : '—'} />
            <MetricCard title={t('ops.db.tableTotal')} value={formatBytes(sizes?.relationBytes ?? 0)} />
            <MetricCard title={t('ops.db.backupTotal')} value={formatBytes(sizes?.backupDirBytes ?? 0)} />
            {s?.connections && (
              <MetricCard title={t('ops.db.connections')} value={`${s.connections.active} / ${s.connections.total}`} />
            )}
          </Space>
          {sizes?.usagePct !== null && sizes?.usagePct !== undefined && (
            <div style={{ marginBottom: 14 }}>
              <div style={{ fontSize: 12, color: '#64748B', marginBottom: 4 }}>
                {t('ops.db.usage')}: <b>{sizes.usagePct}%</b> · {formatBytes(sizes.databaseSize)} / {formatBytes(sizes.limitBytes!)}
              </div>
              <Progress
                percent={sizes.usagePct} showInfo={false} strokeWidth={8}
                status={sizes.exceeded ? 'exception' : sizes.warning ? 'active' : 'normal'}
                strokeColor={sizes.exceeded ? '#CF1322' : sizes.warning ? '#FA8C16' : '#2563EB'}
              />
            </div>
          )}
          <div style={{ marginBottom: 12, padding: '10px 12px', background: '#F8FAFC', borderRadius: 8 }}>
            <Space wrap size={10} align="center">
              <Text style={{ fontSize: 12 }}>{t('ops.db.limitConfig')}:</Text>
              <InputNumber size="small" min={0.001} max={1024 * 1024} step={1} precision={3}
                value={limitGb} onChange={v => setLimitGb(v === null ? null : Number(v))}
                addonAfter="GB" style={{ width: 160 }} />
              <Text style={{ fontSize: 12 }}>{t('ops.db.warnThreshold')}:</Text>
              <InputNumber size="small" min={1} max={100} value={warnThreshold}
                onChange={v => setWarnThreshold(Number(v ?? 80))} addonAfter="%" style={{ width: 110 }} />
              <Button size="small" type="primary" loading={saveCapacity.isPending}
                onClick={() => saveCapacity.mutate()}>{t('ops.db.capacitySave')}</Button>
              <Button size="small" onClick={() => { setLimitGb(null); saveCapacity.mutate(); }}
                disabled={limitGb === null}>{t('ops.db.capacityClear')}</Button>
            </Space>
            <div style={{ fontSize: 11.5, color: '#94A3B8', marginTop: 6 }}>{t('ops.db.capacityHint')}</div>
          </div>
          <Table
            size="small" rowKey="tableName" loading={dbSizes.isFetching} dataSource={sizes?.items ?? []}
            scroll={{ x: 720 }} pagination={{ pageSize: 15, showSizeChanger: true, showTotal: (n) => t('ops.db.tableCount', { n }) }}
            columns={[
              { title: t('ops.db.tableName'), dataIndex: 'tableName', ellipsis: true, width: 240, sorter: (a, b) => a.tableName.localeCompare(b.tableName) },
              { title: t('ops.db.estimatedRows'), dataIndex: 'estimatedRows', width: 120, align: 'right', sorter: (a, b) => a.estimatedRows - b.estimatedRows,
                render: (v: number) => v.toLocaleString() },
              { title: t('ops.db.tableBytes'), dataIndex: 'tableBytes', width: 120, align: 'right', sorter: (a, b) => a.tableBytes - b.tableBytes,
                render: (v: number) => formatBytes(v) },
              { title: t('ops.db.indexBytes'), dataIndex: 'indexBytes', width: 120, align: 'right', sorter: (a, b) => a.indexBytes - b.indexBytes,
                render: (v: number) => formatBytes(v) },
              { title: t('ops.db.totalBytes'), dataIndex: 'totalBytes', width: 130, align: 'right', defaultSortOrder: 'descend', sorter: (a, b) => a.totalBytes - b.totalBytes,
                render: (v: number, row) => <Tooltip title={row.totalSize}><b>{formatBytes(v)}</b></Tooltip> },
            ]}
          />
        </GroupCard>

        <div id="database-setup-card">
          <GroupCard title={t('ops.db.configTitle')}>
            <div style={{ fontSize: 12, color: '#64748B', marginBottom: 8 }}>{t('ops.db.configHint')}</div>
            <Input.Password
              placeholder="postgresql://user:password@host:5432/nexus?sslmode=require"
              value={dbUrlInput} onChange={e => setDbUrlInput(e.target.value)}
              autoComplete="off" style={{ marginBottom: 10 }}
            />
            <Space wrap>
              <Button size="small" disabled={!dbUrlInput.trim()} loading={dbTest.isPending}
                onClick={() => dbTest.mutate(dbUrlInput.trim())}>{t('ops.db.test')}</Button>
              <Popconfirm
                title={t('ops.db.applyConfirm')}
                onConfirm={() => dbApply.mutate(dbUrlInput.trim())}
                disabled={!dbUrlInput.trim()}
              >
                <Button size="small" type="primary" loading={dbApply.isPending} disabled={!dbUrlInput.trim()}>
                  {t('ops.db.apply')}
                </Button>
              </Popconfirm>
            </Space>
            {dbTest.data && (
              <Alert
                style={{ marginTop: 10, padding: '6px 10px' }}
                type={dbTest.data.ok ? 'success' : 'error'} showIcon
                message={dbTest.data.ok
                  ? t('ops.db.testOk', { ms: dbTest.data.latencyMs ?? 0 })
                  : dbTest.data.error ?? t('ops.db.testFail')}
              />
            )}
          </GroupCard>
        </div>

        <GroupCard title={t('ops.db.policyTitle')} extra={
          <Button size="small" type="primary" loading={policySave.isPending} onClick={() => policySave.mutate()}>
            {t('ops.db.policySave')}
          </Button>}>
          <Space wrap size={12} style={{ marginBottom: 6 }}>
            <Checkbox checked={policyEnabled} onChange={e => setPolicyEnabled(e.target.checked)}>{t('ops.db.policyEnable')}</Checkbox>
            <Text style={{ fontSize: 12 }}>{t('ops.db.policyInterval')}:</Text>
            <InputNumber size="small" min={1} max={720} value={policyHours} onChange={v => setPolicyHours(Number(v ?? 24))} />
            <Text style={{ fontSize: 12 }}>{t('ops.db.policyHours')}</Text>
            <Text style={{ fontSize: 12 }}>{t('ops.db.policyKeep')}:</Text>
            <InputNumber size="small" min={1} max={100} value={policyKeep} onChange={v => setPolicyKeep(Number(v ?? 14))} />
          </Space>
          {backupPolicy.data?.lastRunAt && (
            <div style={{ fontSize: 11.5, color: '#94A3B8' }}>
              {t('ops.db.policyLast')}: {dayjs(backupPolicy.data.lastRunAt).format('YYYY-MM-DD HH:mm')} · {backupPolicy.data.lastStatus}
              {backupPolicy.data.lastError ? ` · ${backupPolicy.data.lastError}` : ''}
            </div>
          )}
        </GroupCard>

        <GroupCard title={t('ops.db.backupTitle')}>
          <div style={{ fontSize: 12, color: '#64748B', marginBottom: 10 }}>{t('ops.db.backupHint')}</div>
          <Space wrap style={{ marginBottom: 10 }}>
            <Input size="small" placeholder={t('ops.db.backupNote')} value={dbNote}
              onChange={e => setDbNote(e.target.value)} style={{ width: 240 }} />
            <Button size="small" type="primary" loading={dbBackup.isPending}
              onClick={() => dbBackup.mutate(dbNote.trim() || undefined)}>{t('ops.db.createBackup')}</Button>
          </Space>
          <Table
            size="small" rowKey="id" loading={backupList.isFetching} dataSource={backupList.data?.items ?? []}
            scroll={{ x: 760 }} pagination={{ pageSize: 10, showSizeChanger: false }}
            columns={[
              { title: t('ops.db.backupFile'), dataIndex: 'fileName', ellipsis: true,
                render: (v: string, row) => <a href={backupApi.downloadUrl(row.id)}>{v.split('/').pop()}</a> },
              { title: t('ops.db.backupSize'), dataIndex: 'size', width: 100,
                render: (v: number) => `${(v / 1024).toFixed(1)} KB` },
              { title: t('ops.db.backupNote'), dataIndex: 'note', width: 140, ellipsis: true, render: (v: string | null) => v ?? '-' },
              { title: t('ops.time'), dataIndex: 'createdAt', width: 140, render: (v: string) => dayjs(v).format('MM-DD HH:mm:ss') },
              {
                title: t('common.actions'), key: 'action', width: 90,
                render: (_, row) => <Popconfirm title={t('ops.db.restoreConfirm')}
                  onConfirm={() => backupRestore.mutate(row.id)}>
                  <Button size="small" type="link" loading={backupRestore.isPending}>{t('ops.db.restore')}</Button>
                </Popconfirm>,
              },
            ]}
          />
          <div style={{ marginTop: 12, paddingTop: 10, borderTop: '1px solid #F1F5F9' }}>
            <div style={{ fontSize: 12, color: '#64748B', marginBottom: 6 }}>{t('ops.db.importHint')}</div>
            <Input.TextArea
              size="small" rows={3} value={importContent} onChange={e => setImportContent(e.target.value)}
              placeholder={t('ops.db.importPlaceholder')} style={{ fontFamily: 'monospace', fontSize: 11 }}
            />
            <Button size="small" style={{ marginTop: 6 }} disabled={!importContent.trim()}
              loading={importBackup.isPending} onClick={() => importBackup.mutate(importContent.trim())}>
              {t('ops.db.importBtn')}
            </Button>
          </div>
        </GroupCard>
      </div>
    );
  };

  const renderTrace = () => {
    const d = trace.data;
    const timeline = d?.timeline ?? [];
    return (
      <Drawer open={Boolean(traceId)} onClose={() => setTraceId(null)} width={640} title={t('ops.traceTitle')}>
        <Text type="secondary" style={{ fontSize: 12 }}>{t('ops.requestId')}: <code>{traceId}</code></Text>
        {trace.isLoading ? <div style={{ marginTop: 20 }}><ClockCircleOutlined /> …</div> : timeline.length === 0 ? (
          <Empty style={{ marginTop: 40 }} image={Empty.PRESENTED_IMAGE_SIMPLE} description={t('ops.traceEmpty')} />
        ) : (
          <Timeline style={{ marginTop: 16 }} items={timeline.map((item, idx) => ({
            key: idx,
            color: item.kind === 'anomaly' ? 'red' : item.kind === 'audit' ? 'green' : item.kind === 'tool' ? 'blue' : 'gray',
            children: (
              <div>
                <Space size={6}>
                  <Tag bordered={false} color={item.kind === 'anomaly' ? 'red' : item.kind === 'audit' ? 'green' : item.kind === 'tool' ? 'blue' : 'default'}>{item.kind}</Tag>
                  <span style={{ fontSize: 11.5, color: '#94A3B8' }}>{dayjs(item.at).format('HH:mm:ss.SSS')}</span>
                </Space>
                <pre style={{
                  margin: '6px 0 0', padding: '6px 8px', background: '#F8FAFC', borderRadius: 6,
                  fontSize: 11, whiteSpace: 'pre-wrap', wordBreak: 'break-all', maxHeight: 160, overflow: 'auto',
                }}>{JSON.stringify(item.data, null, 2)}</pre>
              </div>
            ),
          }))} />
        )}
        {d && (
          <Space style={{ marginTop: 12 }} size={12}>
            <Text type="secondary" style={{ fontSize: 11.5 }}>
              {t('ops.trace.logs')}: {d.logs.length} · {t('ops.trace.audits')}: {d.audits.length} · {t('ops.trace.toolCalls')}: {d.toolCalls.length} · {t('ops.trace.anomalies')}: {d.anomalies.length}
            </Text>
          </Space>
        )}
      </Drawer>
    );
  };

  return (
    <div>
      <Tabs
        size="small"
        activeKey={activeTab}
        onChange={setActiveTab}
        style={{ marginBottom: 4 }}
        items={[
          { key: 'overview', label: t('ops.tab.overview'), children: renderOverview() },
          { key: 'logs', label: t('ops.tab.logs'), children: renderLogs() },
          { key: 'calls', label: t('ops.tab.calls'), children: renderCalls() },
          { key: 'anomalies', label: t('ops.tab.anomalies'), children: renderAnomalies() },
          ...(canManage ? [{ key: 'tokens', label: t('ops.tab.tokens'), children: renderTokens() }] : []),
          ...(canManage ? [{ key: 'database', label: t('ops.tab.database'), children: renderDatabase() }] : []),
        ]}
      />
      {renderTrace()}
    </div>
  );
}

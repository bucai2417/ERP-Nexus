import { useState, type ReactNode } from 'react';
import { useI18n } from '../../../i18n';
import { ApiError, aiApi, devPortalApi, type AdminTokenItem, type AdminTokenUsage } from '../../../services/api';
import { usePermissions } from '../../../hooks/usePermissions';
import { PERMISSIONS } from '@nexus/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Alert, App, Button, Card, Descriptions, Form, Input, InputNumber, Modal, Popconfirm, Space, Table, Tag, Typography } from 'antd';

const { Paragraph, Text } = Typography;
const cardStyle = { marginBottom: 12, borderRadius: 10, borderColor: '#E9EEF5' };

function GroupCard({ title, extra, children }: { title: string; extra?: ReactNode; children: ReactNode }) {
  return (
    <Card size="small" style={cardStyle} title={<span style={{ fontSize: 13, fontWeight: 600 }}>{title}</span>} extra={extra}>
      {children}
    </Card>
  );
}

function CreateTokenModal({ onClose }: { onClose: () => void }) {
  const { t } = useI18n();
  const { message } = App.useApp();
  const qc = useQueryClient();
  const [created, setCreated] = useState<string | null>(null);
  const [form] = Form.useForm();
  const create = useMutation({
    mutationFn: aiApi.createSelfToken,
    onSuccess: async (res) => {
      setCreated(res.token);
      await qc.invalidateQueries({ queryKey: ['dev-tokens'] });
      await qc.invalidateQueries({ queryKey: ['admin-tokens'] });
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : t('dev.createFailed')),
  });

  return (
    <Modal open title={t('dev.createTitle')} width={560} footer={null} onCancel={onClose} destroyOnHidden>
      <Alert type="info" showIcon style={{ marginBottom: 12 }} message={t('dev.createHint')} />
      {created ? (
        <div>
          <Text strong>{t('dev.tokenOnce')}</Text>
          <Paragraph copyable code style={{ marginTop: 8, wordBreak: 'break-all' }}>{created}</Paragraph>
          <Button type="primary" onClick={onClose}>{t('common.close')}</Button>
        </div>
      ) : (
        <Form form={form} layout="vertical" initialValues={{ expiresAt: 0, rateLimitPerMinute: 0, dailyQuota: 0 }} onFinish={(v) => create.mutate(v)}>
          <Form.Item name="name" label={t('dev.tokenName')} rules={[{ required: true, max: 100 }]}>
            <Input maxLength={100} placeholder={t('dev.tokenNamePlaceholder')} />
          </Form.Item>
          <Form.Item name="expiresAt" label={t('dev.expiresAt')} extra={t('dev.expiresZeroHint')}>
            <InputNumber min={0} max={90} style={{ width: '100%' }} addonAfter={t('dev.days')} />
          </Form.Item>
          <Form.Item name="rateLimitPerMinute" label={t('dev.rpm')} extra={t('dev.quotaZeroHint')}>
            <InputNumber min={0} max={100000} style={{ width: '100%' }} />
          </Form.Item>
          <Form.Item name="dailyQuota" label={t('dev.dailyQuota')} extra={t('dev.quotaZeroHint')}>
            <InputNumber min={0} max={10000000} style={{ width: '100%' }} />
          </Form.Item>
          <Space>
            <Button onClick={onClose}>{t('common.cancel')}</Button>
            <Button type="primary" htmlType="submit" loading={create.isPending}>{t('dev.create')}</Button>
          </Space>
        </Form>
      )}
    </Modal>
  );
}

function UsageDrawer({ token, onClose }: { token: AdminTokenItem; onClose: () => void }) {
  const { t } = useI18n();
  const [days, setDays] = useState(7);
  const usage = useQuery({
    queryKey: ['dev-token-usage', token.id, days],
    queryFn: () => devPortalApi.tokenUsage(token.id, days),
  });
  return (
    <Modal open title={t('dev.usageTitle', { name: token.name })} width={820} footer={null} onCancel={onClose} destroyOnHidden>
      <Space style={{ marginBottom: 12 }}>
        <span style={{ fontSize: 12, color: '#64748B' }}>{t('dev.days')}</span>
        {[7, 30, 90].map(d => (
          <Button key={d} size="small" type={days === d ? 'primary' : 'default'} onClick={() => setDays(d)}>{d}</Button>
        ))}
      </Space>
      {usage.data && (
        <>
          <Descriptions size="small" bordered column={4} style={{ marginBottom: 12 }}>
            <Descriptions.Item label={t('dev.totalCalls')}>{usage.data.totals.calls}</Descriptions.Item>
            <Descriptions.Item label={t('dev.totalErrors')}>{usage.data.totals.errors}</Descriptions.Item>
            <Descriptions.Item label={t('dev.avgDuration')}>{usage.data.totals.avgDurationMs} ms</Descriptions.Item>
            <Descriptions.Item label={t('dev.allTimeCalls')}>{usage.data.callCount}</Descriptions.Item>
          </Descriptions>
          <Table<AdminTokenUsage['routes'][number]>
            size="small"
            rowKey={(r) => `${r.method}-${r.route}-${r.statusCode}`}
            dataSource={usage.data.routes}
            pagination={false}
            scroll={{ y: 320 }}
            columns={[
              { title: t('dev.route'), dataIndex: 'route' },
              { title: t('dev.method'), dataIndex: 'method', width: 90 },
              { title: t('dev.status'), dataIndex: 'statusCode', width: 90 },
              { title: t('dev.calls'), dataIndex: 'calls', width: 90 },
              { title: t('dev.avgDuration'), dataIndex: 'avgDurationMs', width: 120, render: (v: number) => `${v} ms` },
            ]}
          />
        </>
      )}
    </Modal>
  );
}

export function DeveloperCenterTab() {
  const { t } = useI18n();
  const { message } = App.useApp();
  const qc = useQueryClient();
  const { can } = usePermissions();
  const canManage = can(PERMISSIONS.PLATFORM_TENANT_MANAGE);
  const [createOpen, setCreateOpen] = useState(false);
  const [usageToken, setUsageToken] = useState<AdminTokenItem | null>(null);
  const [includeRevoked, setIncludeRevoked] = useState(false);
  const list = useQuery({
    queryKey: ['dev-tokens', includeRevoked],
    queryFn: () => devPortalApi.listTokens(includeRevoked),
    enabled: canManage,
  });
  const selfTokens = useQuery({
    queryKey: ['dev-self-tokens'],
    queryFn: aiApi.selfTokens,
  });
  const revoke = useMutation({
    mutationFn: devPortalApi.revokeToken,
    onSuccess: async () => {
      message.success(t('dev.revoked'));
      await qc.invalidateQueries({ queryKey: ['dev-tokens'] });
      await qc.invalidateQueries({ queryKey: ['dev-self-tokens'] });
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : t('dev.actionFailed')),
  });
  const revokeStale = useMutation({
    mutationFn: () => devPortalApi.revokeStale(30),
    onSuccess: async (res) => {
      message.success(t('dev.staleRevoked', { count: res.count }));
      await qc.invalidateQueries({ queryKey: ['dev-tokens'] });
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : t('dev.actionFailed')),
  });
  const origin = typeof window !== 'undefined' ? window.location.origin : 'http://localhost:5173';
  const curl = `curl -X GET "${origin}/api/v1/sales/orders?page=1&size=20" \\\n  -H "Authorization: Bearer nxpat_你的Token" \\\n  -H "X-Nexus-Locale: zh-CN"`;
  const curlPost = `curl -X POST "${origin}/api/v1/sales/orders" \\\n  -H "Authorization: Bearer nxpat_你的Token" \\\n  -H "Content-Type: application/json" \\\n  -d '{"customerId":"...","lines":[]}'`;

  return (
    <div>
      <Alert type="info" showIcon style={{ marginBottom: 12 }} message={t('dev.intro')} />
      <GroupCard title={t('dev.docTitle')} extra={<Button size="small" href="/api/docs" target="_blank">{t('dev.openDocs')}</Button>}>
        <Paragraph style={{ marginBottom: 8, color: '#64748B', fontSize: 12 }}>{t('dev.docHint')}</Paragraph>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
          <Card size="small" style={{ background: '#F8FAFC', borderColor: '#E9EEF5' }}>
            <Text strong style={{ fontSize: 12 }}>GET · {t('dev.sampleGet')}</Text>
            <Paragraph copyable code style={{ marginTop: 6, marginBottom: 0, fontSize: 11, whiteSpace: 'pre-wrap' }}>{curl}</Paragraph>
          </Card>
          <Card size="small" style={{ background: '#F8FAFC', borderColor: '#E9EEF5' }}>
            <Text strong style={{ fontSize: 12 }}>POST · {t('dev.samplePost')}</Text>
            <Paragraph copyable code style={{ marginTop: 6, marginBottom: 0, fontSize: 11, whiteSpace: 'pre-wrap' }}>{curlPost}</Paragraph>
          </Card>
        </div>
      </GroupCard>

      <GroupCard
        title={t('dev.selfTokens')}
        extra={<Button size="small" type="primary" onClick={() => setCreateOpen(true)}>{t('dev.create')}</Button>}
      >
        <Table
          size="small"
          rowKey="id"
          dataSource={selfTokens.data ?? []}
          loading={selfTokens.isLoading}
          pagination={false}
          columns={[
            { title: t('dev.tokenName'), dataIndex: 'name' },
            { title: t('dev.tokenPrefix'), dataIndex: 'tokenPrefix', width: 150 },
            { title: t('dev.rpm'), dataIndex: 'rateLimitPerMinute', width: 100, render: (v: number | null) => v || t('dev.unlimited') },
            { title: t('dev.dailyQuota'), dataIndex: 'dailyQuota', width: 100, render: (v: number | null) => v || t('dev.unlimited') },
            { title: t('dev.calls'), dataIndex: 'callCount', width: 90 },
            { title: t('dev.expiresAt'), dataIndex: 'neverExpires', width: 110, render: (v: boolean) => <Tag bordered={false}>{v ? t('dev.neverExpires') : t('dev.hasExpiry')}</Tag> },
            { title: t('common.actions'), width: 110, render: (_, r) => (
              <Popconfirm title={t('dev.revokeConfirm')} onConfirm={() => revoke.mutate(r.id)}>
                <Button size="small" type="link" danger disabled={Boolean(r.revokedAt)}>{t('dev.revoke')}</Button>
              </Popconfirm>
            ) },
          ]}
        />
      </GroupCard>

      {canManage && (
        <GroupCard
          title={t('dev.tenantTokens')}
          extra={<Space>
            <Button size="small" onClick={() => setIncludeRevoked(v => !v)}>{includeRevoked ? t('dev.hideRevoked') : t('dev.showRevoked')}</Button>
            <Button size="small" danger loading={revokeStale.isPending} onClick={() => revokeStale.mutate()}>{t('dev.revokeStale')}</Button>
          </Space>}
        >
          <Table<AdminTokenItem>
            size="small"
            rowKey="id"
            dataSource={list.data?.items ?? []}
            loading={list.isLoading}
            pagination={false}
            scroll={{ x: 'max-content' }}
            columns={[
              { title: t('dev.tokenName'), dataIndex: 'name' },
              { title: t('dev.owner'), width: 150, render: (_, r) => r.userName ?? r.loginName ?? '-' },
              { title: t('dev.tokenPrefix'), dataIndex: 'tokenPrefix', width: 150 },
              { title: t('dev.rpm'), dataIndex: 'rateLimitPerMinute', width: 100, render: (v: number | null) => v || t('dev.unlimited') },
              { title: t('dev.dailyQuota'), dataIndex: 'dailyQuota', width: 100, render: (v: number | null) => v || t('dev.unlimited') },
              { title: t('dev.calls'), dataIndex: 'callCount', width: 90 },
              { title: t('dev.lastUsed'), dataIndex: 'lastUsedAt', width: 160, render: (v: string | null) => v ? new Date(v).toLocaleString('zh-CN', { hour12: false }) : '-' },
              { title: t('common.actions'), width: 170, render: (_, r) => (
                <Space size={0}>
                  <Button size="small" type="link" onClick={() => setUsageToken(r)}>{t('dev.usage')}</Button>
                  <Popconfirm title={t('dev.revokeConfirm')} onConfirm={() => revoke.mutate(r.id)}>
                    <Button size="small" type="link" danger disabled={Boolean(r.revokedAt)}>{t('dev.revoke')}</Button>
                  </Popconfirm>
                </Space>
              ) },
            ]}
          />
        </GroupCard>
      )}
      {createOpen && <CreateTokenModal onClose={() => setCreateOpen(false)} />}
      {usageToken && <UsageDrawer token={usageToken} onClose={() => setUsageToken(null)} />}
    </div>
  );
}

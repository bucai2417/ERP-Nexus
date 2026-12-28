import { useI18n } from '../../i18n';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Alert, Button, Form, Input, Modal, Popconfirm, Space, Switch, Table, Tabs, Tag, Typography, message } from 'antd';
import { useState } from 'react';
import { PERMISSIONS } from '@nexus/shared';
import { usePermissions } from '../../hooks/usePermissions';
import { ApiError, outboxApi, type OutboxSubscriptionItem } from '../../services/api';

export function OutboxTab() {
  const { t, locale } = useI18n();
  const permissions = usePermissions();
  const qc = useQueryClient();
  const canManage = permissions.can(PERMISSIONS.PLATFORM_TENANT_MANAGE);
  const [open, setOpen] = useState(false);
  const [form] = Form.useForm();

  const invalidate = () => qc.invalidateQueries({ queryKey: ['outbox'] });
  const subs = useQuery({ queryKey: ['outbox', 'subscriptions'], queryFn: outboxApi.subscriptions, enabled: canManage });
  const deliveries = useQuery({ queryKey: ['outbox', 'deliveries'], queryFn: outboxApi.deliveries, enabled: canManage });

  const create = useMutation({
    mutationFn: (values: Record<string, unknown>) => outboxApi.createSubscription({
      name: String(values.name), eventPattern: String(values.eventPattern || '*'),
      targetUrl: String(values.targetUrl), secret: values.secret ? String(values.secret) : undefined,
      enabled: values.enabled !== false,
    }),
    onSuccess: async () => { setOpen(false); form.resetFields(); await invalidate(); },
    onError: (err) => message.error(err instanceof ApiError ? err.message : t('outbox.failed')),
  });

  const toggle = useMutation({
    mutationFn: (row: OutboxSubscriptionItem) => outboxApi.updateSubscription(row.id, { enabled: !row.enabled }),
    onSuccess: invalidate,
    onError: (err) => message.error(err instanceof ApiError ? err.message : t('outbox.failed')),
  });

  const remove = useMutation({
    mutationFn: (id: string) => outboxApi.deleteSubscription(id),
    onSuccess: invalidate,
    onError: (err) => message.error(err instanceof ApiError ? err.message : t('outbox.failed')),
  });

  if (!canManage) return <Alert type="warning" showIcon message={t('outbox.noPermission')} />;

  return (
    <div className="nx-subtabs-wrap">
      <Alert type="info" showIcon message={t('outbox.guide')} />
      <Tabs
        className="nx-subtabs"
        items={[
          { key: 'subscriptions', label: t('outbox.subscriptions'), children: (
            <div>
              <Space style={{ marginBottom: 12 }}>
                <Button type="primary" onClick={() => setOpen(true)}>{t('outbox.create')}</Button>
              </Space>
              <Table
        rowKey="id" size="small" pagination={false}
        dataSource={subs.data?.items ?? []}
        scroll={{ x: 'max-content' }}
        columns={[
          { title: t('outbox.name'), dataIndex: 'name', width: 160 },
          { title: t('outbox.pattern'), dataIndex: 'eventPattern', width: 140 },
          { title: t('outbox.url'), dataIndex: 'targetUrl', ellipsis: true },
          { title: t('outbox.secret'), dataIndex: 'hasSecret', width: 90, render: (v: boolean) => v ? <Tag color="blue">{t('outbox.configured')}</Tag> : '—' },
          { title: t('outbox.enabled'), dataIndex: 'enabled', width: 90, render: (v: boolean, row) => <Switch size="small" checked={v} onChange={() => toggle.mutate(row)} /> },
          { title: t('outbox.actions'), width: 90, render: (_, row) => (
            <Popconfirm title={t('outbox.deleteConfirm')} onConfirm={() => remove.mutate(row.id)}>
              <Button size="small" danger type="link">{t('common.delete')}</Button>
            </Popconfirm>
          ) },
        ]}
      />
            </div>
          ) },
          { key: 'deliveries', label: t('outbox.deliveries'), children: (
      <Table
        rowKey="id" size="small" pagination={false}
        dataSource={deliveries.data?.items ?? []}
        scroll={{ x: 'max-content' }}
        columns={[
          { title: t('outbox.status'), dataIndex: 'status', width: 110, render: (v: string) => <Tag color={v === 'DELIVERED' ? 'green' : v === 'DEAD' ? 'red' : 'orange'}>{v}</Tag> },
          { title: t('outbox.httpStatus'), dataIndex: 'lastStatus', width: 90, render: (v: number | null) => v ?? '—' },
          { title: t('outbox.attempts'), dataIndex: 'attempts', width: 80 },
          { title: t('outbox.lastError'), dataIndex: 'lastError', ellipsis: true, render: (v: string | null) => v ?? '—' },
          { title: t('outbox.createdAt'), dataIndex: 'createdAt', width: 170, render: (v: string) => new Date(v).toLocaleString(locale, { hour12: false }) },
        ]}
      />
          ) },
        ]}
      />
      <Modal open={open} title={t('outbox.create')} onCancel={() => setOpen(false)} onOk={() => form.submit()}
        confirmLoading={create.isPending} destroyOnHidden>
        <Alert type="warning" showIcon message={t('outbox.urlWarning')} style={{ marginBottom: 14 }} />
        <Form form={form} layout="vertical" onFinish={(v) => create.mutate(v)} initialValues={{ eventPattern: '*', enabled: true }}>
          <Form.Item name="name" label={t('outbox.name')} rules={[{ required: true }]}><Input maxLength={120} /></Form.Item>
          <Form.Item name="eventPattern" label={t('outbox.pattern')} rules={[{ required: true }]}><Input maxLength={120} /></Form.Item>
          <Form.Item name="targetUrl" label={t('outbox.url')} rules={[{ required: true, type: 'url' }]}><Input maxLength={500} /></Form.Item>
          <Form.Item name="secret" label={t('outbox.secretInput')}><Input.Password autoComplete="new-password" maxLength={500} /></Form.Item>
          <Form.Item name="enabled" label={t('outbox.enabled')} valuePropName="checked"><Switch /></Form.Item>
        </Form>
      </Modal>
    </div>
  );
}

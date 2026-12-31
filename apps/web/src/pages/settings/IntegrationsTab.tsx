import { useI18n } from '../../i18n';
import { ApiOutlined } from '@ant-design/icons';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Alert, App, Button, Form, Input, Modal, Popconfirm, Space, Switch, Table, Tag } from 'antd';
import { useState } from 'react';
import { ApiError, integrationApi, type IntegrationItem } from '../../services/api';
import { statusToneStyle } from '../../theme';

function ConfigModal({ item, onClose }: { item: IntegrationItem; onClose: () => void }) {
  const { message } = App.useApp();
  const { t } = useI18n();
  const qc = useQueryClient();
  const [form] = Form.useForm();
  const save = useMutation({
    mutationFn: async (values: Record<string, unknown>) => {
      const config: Record<string, unknown> = {};
      const secrets: Record<string, string> = {};
      for (const f of item.fields) {
        const v = values[f.key];
        if (f.secret) {
          if (typeof v === 'string' && v.trim() !== '') secrets[f.key] = v.trim();
        } else {
          config[f.key] = v === undefined || v === null ? '' : String(v).trim();
        }
      }
      return integrationApi.update(item.provider, { enabled: Boolean(values.enabled), config, secrets });
    },
    onSuccess: async () => {
      message.success(t('int.saved', { name: item.name }));
      await qc.invalidateQueries({ queryKey: ['integrations'] });
      onClose();
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : t('int.saveFailed')),
  });
  const initial: Record<string, unknown> = { enabled: item.enabled };
  for (const f of item.fields) {
    if (!f.secret) initial[f.key] = item.config[f.key] ?? '';
  }
  return (
    <Modal
      open
      title={t('int.modalTitle', { name: item.name })}
      width={620}
      footer={null}
      onCancel={onClose}
      destroyOnHidden
    >
      <div className="nx-modal-lead">
        <span className="nx-modal-lead-icon"><ApiOutlined /></span>
        <div className="nx-modal-lead-body">
          <div className="nx-modal-lead-title">{t('int.leadTitle', { name: item.name })}</div>
          {t('int.leadDesc')}
        </div>
      </div>
      <Alert type="warning" showIcon style={{ marginBottom: 12 }} message={t('int.shellNotice')} />
      <Form form={form} layout="vertical" initialValues={initial} onFinish={(v) => save.mutate(v)}>
        <div className="nx-modal-section" style={{ marginTop: 14 }}>
          <div className="nx-modal-section-title">
            {t('int.sectionConnection')}
            <span className="nx-modal-section-extra">{item.provider}</span>
          </div>
          {item.fields.map((f) => (
            <Form.Item
              key={f.key}
              name={f.key}
              label={f.label}
              extra={
                f.secret
                  ? item.configuredSecrets.includes(f.key)
                    ? t('int.secretSaved')
                    : t('int.secretMissing')
                  : undefined
              }
            >
              {f.secret ? (
                <Input.Password
                  placeholder={item.configuredSecrets.includes(f.key) ? t('int.secretPlaceholderSaved') : t('int.secretPlaceholderMissing')}
                  autoComplete="new-password"
                  maxLength={500}
                />
              ) : (
                <Input placeholder={f.placeholder ?? ''} maxLength={500} />
              )}
            </Form.Item>
          ))}
        </div>
        <div className="nx-modal-section">
          <div className="nx-modal-section-title">{t('int.sectionStatus')}</div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <Form.Item name="enabled" valuePropName="checked" noStyle>
              <Switch />
            </Form.Item>
            <span style={{ fontSize: 12.5, color: '#64748B' }}>{t('int.enabledHint')}</span>
          </div>
        </div>
        <div className="nx-modal-actions">
          <Button onClick={onClose}>{t('common.cancel')}</Button>
          <Button type="primary" loading={save.isPending} onClick={() => form.submit()}>
            {t('int.ok')}
          </Button>
        </div>
      </Form>
    </Modal>
  );
}

export function IntegrationsTab() {
  const { message } = App.useApp();
  const { t } = useI18n();
  const qc = useQueryClient();
  const [configuring, setConfiguring] = useState<IntegrationItem | null>(null);
  const list = useQuery({ queryKey: ['integrations'], queryFn: integrationApi.list });

  const test = useMutation({
    mutationFn: (provider: string) => integrationApi.test(provider),
    onSuccess: async (res, provider) => {
      if (res.ok) message.success(`${provider}：${res.message}`);
      else message.error(`${provider}：${res.message}`);
      await qc.invalidateQueries({ queryKey: ['integrations'] });
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : t('int.testFailed')),
  });
  const reset = useMutation({
    mutationFn: (provider: string) => integrationApi.reset(provider),
    onSuccess: async () => {
      message.success(t('int.reset'));
      await qc.invalidateQueries({ queryKey: ['integrations'] });
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : t('int.resetFailed')),
  });

  return (
    <div>
      <Alert type="warning" showIcon style={{ marginBottom: 12 }} message={t('int.shellNotice')} />
      <div className="nx-page-toolbar" style={{ color: '#94A3B8', fontSize: 12 }}>
        {t('int.hint')}
      </div>
      <Table<IntegrationItem>
        className="nx-table"
        size="small"
        rowKey="provider"
        loading={list.isLoading}
        dataSource={list.data?.items ?? []}
        pagination={false}
        scroll={{ x: 'max-content' }}
        columns={[
          {
            title: t('int.column.name'),
            dataIndex: 'name',
            width: 170,
            render: (v: string, r) => (
              <div>
                <div style={{ fontWeight: 600 }}>{v}</div>
                <div style={{ fontSize: 12, color: '#94A3B8' }}>{r.provider}</div>
              </div>
            ),
          },
          { title: t('int.column.description'), dataIndex: 'description' },
          {
            title: t('int.column.status'),
            dataIndex: 'enabled',
            width: 84,
            render: (v: boolean) => (
              <Tag bordered={false} style={{ margin: 0, ...statusToneStyle[v ? 'success' : 'neutral'] }}>
                {t(v ? 'int.statusEnabled' : 'int.statusDisabled')}
              </Tag>
            ),
          },
          {
            title: t('int.column.config'),
            width: 240,
            render: (_, r) => {
              const url = typeof r.config.baseUrl === 'string' ? r.config.baseUrl : '';
              const secretTotal = r.fields.filter((f) => f.secret).length;
              return (
                <div style={{ fontSize: 12 }}>
                  <div>{url || t('int.noUrl')}</div>
                  <div style={{ color: '#94A3B8' }}>
                    {t('int.credentials', { configured: r.configuredSecrets.length, total: secretTotal })}
                  </div>
                </div>
              );
            },
          },
          {
            title: t('int.column.lastTest'),
            width: 190,
            render: (_, r) =>
              r.lastTestAt ? (
                <div style={{ fontSize: 12 }}>
                  <div>{new Date(r.lastTestAt).toLocaleString('zh-CN', { hour12: false })}</div>
                  <div style={{ color: r.lastTestStatus?.includes('成功') ? '#16A34A' : '#DC2626' }}>{r.lastTestStatus}</div>
                </div>
              ) : (
                t('int.notTested')
              ),
          },
          {
            title: t('common.actions'),
            width: 210,
            render: (_, r) => (
              <Space size={0}>
                <Button size="small" type="link" onClick={() => setConfiguring(r)}>{t('int.configure')}</Button>
                <Button
                  size="small"
                  type="link"
                  loading={test.isPending && test.variables === r.provider}
                  onClick={() => test.mutate(r.provider)}
                >
                  {t('int.testConnection')}
                </Button>
                <Popconfirm title={t('int.resetConfirm', { name: r.name })} okText={t('int.resetAction')} onConfirm={() => reset.mutate(r.provider)}>
                  <Button size="small" type="link" danger>{t('int.resetAction')}</Button>
                </Popconfirm>
              </Space>
            ),
          },
        ]}
      />
      {configuring && <ConfigModal item={configuring} onClose={() => setConfiguring(null)} />}
    </div>
  );
}

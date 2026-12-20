import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { App, Button, Form, Input, Modal, Popconfirm, Space, Switch, Table, Tag } from 'antd';
import { useState } from 'react';
import { ApiError, integrationApi, type IntegrationItem } from '../../services/api';
import { statusToneStyle } from '../../theme';

function ConfigModal({ item, onClose }: { item: IntegrationItem; onClose: () => void }) {
  const { message } = App.useApp();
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
      message.success(`${item.name} 配置已保存`);
      await qc.invalidateQueries({ queryKey: ['integrations'] });
      onClose();
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : '保存失败'),
  });
  const initial: Record<string, unknown> = { enabled: item.enabled };
  for (const f of item.fields) {
    if (!f.secret) initial[f.key] = item.config[f.key] ?? '';
  }
  return (
    <Modal
      open
      title={`配置 · ${item.name}`}
      width={560}
      okText="保存"
      onOk={form.submit}
      confirmLoading={save.isPending}
      onCancel={onClose}
      destroyOnHidden
    >
      <Form form={form} layout="vertical" initialValues={initial} onFinish={(v) => save.mutate(v)}>
        {item.fields.map((f) => (
          <Form.Item
            key={f.key}
            name={f.key}
            label={f.label}
            extra={
              f.secret
                ? item.configuredSecrets.includes(f.key)
                  ? '已配置密钥（服务端加密存储，不回显）；留空保持不变，填写则覆盖；清除请使用「重置」。'
                  : '未配置'
                : undefined
            }
          >
            {f.secret ? (
              <Input.Password
                placeholder={item.configuredSecrets.includes(f.key) ? '已配置（留空保持不变）' : '未配置'}
                autoComplete="new-password"
                maxLength={500}
              />
            ) : (
              <Input placeholder={f.placeholder ?? ''} maxLength={500} />
            )}
          </Form.Item>
        ))}
        <Form.Item name="enabled" label="启用" valuePropName="checked">
          <Switch />
        </Form.Item>
      </Form>
    </Modal>
  );
}

export function IntegrationsTab() {
  const { message } = App.useApp();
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
    onError: (err) => message.error(err instanceof ApiError ? err.message : '测试失败'),
  });
  const reset = useMutation({
    mutationFn: (provider: string) => integrationApi.reset(provider),
    onSuccess: async () => {
      message.success('集成配置已重置');
      await qc.invalidateQueries({ queryKey: ['integrations'] });
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : '重置失败'),
  });

  return (
    <div>
      <div style={{ marginBottom: 12, color: '#94A3B8', fontSize: 12 }}>
        第三方凭据接入框架：配置保存在服务端并以 AES-256-GCM 加密存储，密钥字段保存后不回显；「测试连接」向接口根地址发起探测。
      </div>
      <Table<IntegrationItem>
        size="small"
        rowKey="provider"
        loading={list.isLoading}
        dataSource={list.data?.items ?? []}
        pagination={false}
        scroll={{ x: 'max-content' }}
        columns={[
          {
            title: '集成',
            dataIndex: 'name',
            width: 170,
            render: (v: string, r) => (
              <div>
                <div style={{ fontWeight: 600 }}>{v}</div>
                <div style={{ fontSize: 12, color: '#94A3B8' }}>{r.provider}</div>
              </div>
            ),
          },
          { title: '说明', dataIndex: 'description' },
          {
            title: '状态',
            dataIndex: 'enabled',
            width: 84,
            render: (v: boolean) => (
              <Tag bordered={false} style={{ margin: 0, ...statusToneStyle[v ? 'success' : 'neutral'] }}>
                {v ? '已启用' : '未启用'}
              </Tag>
            ),
          },
          {
            title: '配置',
            width: 240,
            render: (_, r) => {
              const url = typeof r.config.baseUrl === 'string' ? r.config.baseUrl : '';
              const secretTotal = r.fields.filter((f) => f.secret).length;
              return (
                <div style={{ fontSize: 12 }}>
                  <div>{url || '未配置地址'}</div>
                  <div style={{ color: '#94A3B8' }}>
                    凭据 {r.configuredSecrets.length}/{secretTotal} 项已配置
                  </div>
                </div>
              );
            },
          },
          {
            title: '最近测试',
            width: 190,
            render: (_, r) =>
              r.lastTestAt ? (
                <div style={{ fontSize: 12 }}>
                  <div>{new Date(r.lastTestAt).toLocaleString('zh-CN', { hour12: false })}</div>
                  <div style={{ color: r.lastTestStatus?.includes('成功') ? '#16A34A' : '#DC2626' }}>{r.lastTestStatus}</div>
                </div>
              ) : (
                '尚未测试'
              ),
          },
          {
            title: '操作',
            width: 210,
            render: (_, r) => (
              <Space size={0}>
                <Button size="small" type="link" onClick={() => setConfiguring(r)}>配置</Button>
                <Button
                  size="small"
                  type="link"
                  loading={test.isPending && test.variables === r.provider}
                  onClick={() => test.mutate(r.provider)}
                >
                  测试连接
                </Button>
                <Popconfirm title={`确认重置 ${r.name} 的配置与凭据？`} okText="重置" onConfirm={() => reset.mutate(r.provider)}>
                  <Button size="small" type="link" danger>重置</Button>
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

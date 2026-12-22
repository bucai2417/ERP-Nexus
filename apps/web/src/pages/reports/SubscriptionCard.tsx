import { useI18n } from '../../i18n';
import { PlusOutlined } from '@ant-design/icons';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { App, Button, Card, Form, Input, InputNumber, Modal, Popconfirm, Select, Space, Switch, Table, Tag } from 'antd';
import { useState } from 'react';
import {
  ApiError, REPORT_SUBSCRIPTION_TYPE_LABEL, subscriptionApi, type ReportSubscriptionItem,
} from '../../services/api';
import { statusToneStyle } from '../../theme';

const TYPES = Object.keys(REPORT_SUBSCRIPTION_TYPE_LABEL);

type Translate = (key: string, params?: Record<string, string | number>) => string;

function intervalText(minutes: number, t: Translate) {
  if (minutes % 1440 === 0) return `${minutes / 1440} ${t('sub.unit.day')}`;
  if (minutes % 60 === 0) return `${minutes / 60} ${t('sub.unit.hour')}`;
  return `${minutes} ${t('sub.unit.minute')}`;
}

function timeText(v: string | null, locale: string, t: Translate) {
  return v ? new Date(v).toLocaleString(locale, { hour12: false }) : t('sub.neverPushed');
}

function SubscriptionModal({ onClose }: { onClose: () => void }) {
  const { message } = App.useApp();
  const { t, locale } = useI18n();
  const qc = useQueryClient();
  const [form] = Form.useForm();
  const create = useMutation({
    mutationFn: (values: { name: string; reportType: string; intervalMinutes: number }) =>
      subscriptionApi.create({ ...values, enabled: true }),
    onSuccess: async () => {
      message.success(t('sub.created'));
      await qc.invalidateQueries({ queryKey: ['subscriptions'] });
      onClose();
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : t('sub.createFailed')),
  });
  return (
    <Modal
      open
      title={t('sub.newTitle')}
      okText={t('sub.create')}
      onOk={form.submit}
      confirmLoading={create.isPending}
      onCancel={onClose}
      destroyOnHidden
    >
      <Form
        form={form}
        layout="vertical"
        initialValues={{ reportType: 'SALES_SUMMARY', intervalMinutes: 1440 }}
        onFinish={(v) => create.mutate(v)}
      >
        <Form.Item name="name" label={t('sub.name')} rules={[{ required: true, whitespace: true, message: t('sub.required') }]}>
          <Input maxLength={100} placeholder={t('sub.namePlaceholder')} />
        </Form.Item>
        <Form.Item name="reportType" label={t('sub.reportType')} rules={[{ required: true }]}>
          <Select options={TYPES.map((code) => ({ value: code, label: t('subType.' + code) }))} />
        </Form.Item>
        <Form.Item
          name="intervalMinutes"
          label={t('sub.interval')}
          rules={[{ required: true }]}
          extra={t('sub.intervalExtra')}
        >
          <InputNumber min={5} max={10080} style={{ width: '100%' }} />
        </Form.Item>
      </Form>
    </Modal>
  );
}

export function SubscriptionCard() {
  const { message } = App.useApp();
  const { t, locale } = useI18n();
  const qc = useQueryClient();
  const [creating, setCreating] = useState(false);
  const subs = useQuery({ queryKey: ['subscriptions'], queryFn: subscriptionApi.list });

  const toggle = useMutation({
    mutationFn: ({ id, enabled }: { id: string; enabled: boolean }) => subscriptionApi.update(id, { enabled }),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ['subscriptions'] });
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : t('sub.updateFailed')),
  });
  const run = useMutation({
    mutationFn: (id: string) => subscriptionApi.run(id),
    onSuccess: async (res) => {
      message.success(t('sub.pushed', { title: res.title }));
      await qc.invalidateQueries({ queryKey: ['subscriptions'] });
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : t('sub.pushFailed')),
  });
  const remove = useMutation({
    mutationFn: (id: string) => subscriptionApi.remove(id),
    onSuccess: async () => {
      message.success(t('sub.deleted'));
      await qc.invalidateQueries({ queryKey: ['subscriptions'] });
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : t('sub.deleteFailed')),
  });

  return (
    <Card
      size="small"
      title={<span style={{ fontWeight: 600 }}>{t('sub.title')}</span>}
      extra={
        <Space>
          <Tag color="blue" bordered={false}>{t('sub.tag')}</Tag>
          <Button type="primary" size="small" icon={<PlusOutlined />} onClick={() => setCreating(true)}>
            {t('sub.new')}
          </Button>
        </Space>
      }
    >
      <Table<ReportSubscriptionItem>
        size="small"
        rowKey="id"
        loading={subs.isLoading}
        dataSource={subs.data?.items ?? []}
        pagination={false}
        locale={{ emptyText: t('sub.empty') }}
        scroll={{ x: 760 }}
        columns={[
          { title: t('sub.name'), dataIndex: 'name' },
          { title: t('sub.reportType'), dataIndex: 'reportType', width: 110, render: (v: string) => (TYPES.includes(v) ? t('subType.' + v) : v) },
          { title: t('sub.column.interval'), dataIndex: 'intervalMinutes', width: 100, render: (v: number) => intervalText(v, t) },
          {
            title: t('common.status'),
            dataIndex: 'enabled',
            width: 80,
            render: (v: boolean, r) => (
              <Space size={6}>
                <Switch
                  size="small"
                  checked={v}
                  loading={toggle.isPending && toggle.variables?.id === r.id}
                  onChange={(checked) => toggle.mutate({ id: r.id, enabled: checked })}
                />
                <Tag bordered={false} style={{ margin: 0, ...statusToneStyle[v ? 'success' : 'neutral'] }}>
                  {t(v ? 'sub.statusEnabled' : 'sub.statusDisabled')}
                </Tag>
              </Space>
            ),
          },
          { title: t('sub.column.lastRun'), dataIndex: 'lastRunAt', width: 165, render: (v: string | null) => timeText(v, locale, t) },
          { title: t('sub.column.createdBy'), dataIndex: 'createdByName', width: 90, render: (v: string | null) => v ?? '—' },
          {
            title: t('common.actions'),
            width: 150,
            render: (_, r) => (
              <Space size={0}>
                <Button size="small" type="link" loading={run.isPending && run.variables === r.id} onClick={() => run.mutate(r.id)}>
                  {t('sub.pushNow')}
                </Button>
                <Popconfirm title={t('sub.deleteConfirm', { name: r.name })} okText={t('common.delete')} onConfirm={() => remove.mutate(r.id)}>
                  <Button size="small" type="link" danger>
                    {t('common.delete')}
                  </Button>
                </Popconfirm>
              </Space>
            ),
          },
        ]}
      />
      {creating && <SubscriptionModal onClose={() => setCreating(false)} />}
    </Card>
  );
}

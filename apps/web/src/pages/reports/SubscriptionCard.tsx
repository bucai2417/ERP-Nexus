import { PlusOutlined } from '@ant-design/icons';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { App, Button, Card, Form, Input, InputNumber, Modal, Popconfirm, Select, Space, Switch, Table, Tag } from 'antd';
import { useState } from 'react';
import {
  ApiError, REPORT_SUBSCRIPTION_TYPE_LABEL, subscriptionApi, type ReportSubscriptionItem,
} from '../../services/api';
import { statusToneStyle } from '../../theme';

const TYPES = Object.keys(REPORT_SUBSCRIPTION_TYPE_LABEL);

function intervalText(minutes: number) {
  if (minutes % 1440 === 0) return `${minutes / 1440} 天`;
  if (minutes % 60 === 0) return `${minutes / 60} 小时`;
  return `${minutes} 分钟`;
}

function timeText(v: string | null) {
  return v ? new Date(v).toLocaleString('zh-CN', { hour12: false }) : '尚未推送';
}

function SubscriptionModal({ onClose }: { onClose: () => void }) {
  const { message } = App.useApp();
  const qc = useQueryClient();
  const [form] = Form.useForm();
  const create = useMutation({
    mutationFn: (values: { name: string; reportType: string; intervalMinutes: number }) =>
      subscriptionApi.create({ ...values, enabled: true }),
    onSuccess: async () => {
      message.success('报表订阅已创建');
      await qc.invalidateQueries({ queryKey: ['subscriptions'] });
      onClose();
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : '创建失败'),
  });
  return (
    <Modal
      open
      title="新建报表订阅"
      okText="创建"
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
        <Form.Item name="name" label="订阅名称" rules={[{ required: true, whitespace: true, message: '必填' }]}>
          <Input maxLength={100} placeholder="如 每日销售日报" />
        </Form.Item>
        <Form.Item name="reportType" label="报表类型" rules={[{ required: true }]}>
          <Select options={TYPES.map((t) => ({ value: t, label: REPORT_SUBSCRIPTION_TYPE_LABEL[t] }))} />
        </Form.Item>
        <Form.Item
          name="intervalMinutes"
          label="推送间隔（分钟）"
          rules={[{ required: true }]}
          extra="最小 5 分钟；到期后由调度任务「报表订阅定时推送」生成摘要并发送站内通知（同时写入已启用的消息通道队列）"
        >
          <InputNumber min={5} max={10080} style={{ width: '100%' }} />
        </Form.Item>
      </Form>
    </Modal>
  );
}

export function SubscriptionCard() {
  const { message } = App.useApp();
  const qc = useQueryClient();
  const [creating, setCreating] = useState(false);
  const subs = useQuery({ queryKey: ['subscriptions'], queryFn: subscriptionApi.list });

  const toggle = useMutation({
    mutationFn: ({ id, enabled }: { id: string; enabled: boolean }) => subscriptionApi.update(id, { enabled }),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ['subscriptions'] });
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : '更新失败'),
  });
  const run = useMutation({
    mutationFn: (id: string) => subscriptionApi.run(id),
    onSuccess: async (res) => {
      message.success(`已推送：${res.title}`);
      await qc.invalidateQueries({ queryKey: ['subscriptions'] });
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : '推送失败'),
  });
  const remove = useMutation({
    mutationFn: (id: string) => subscriptionApi.remove(id),
    onSuccess: async () => {
      message.success('报表订阅已删除');
      await qc.invalidateQueries({ queryKey: ['subscriptions'] });
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : '删除失败'),
  });

  return (
    <Card
      size="small"
      title={<span style={{ fontWeight: 600 }}>报表订阅</span>}
      extra={
        <Space>
          <Tag color="blue" bordered={false}>到期自动推送站内通知</Tag>
          <Button type="primary" size="small" icon={<PlusOutlined />} onClick={() => setCreating(true)}>
            新建订阅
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
        locale={{ emptyText: '暂无订阅，点击「新建订阅」按周期接收经营摘要' }}
        scroll={{ x: 760 }}
        columns={[
          { title: '订阅名称', dataIndex: 'name' },
          { title: '报表类型', dataIndex: 'reportType', width: 110, render: (v: string) => REPORT_SUBSCRIPTION_TYPE_LABEL[v] ?? v },
          { title: '推送间隔', dataIndex: 'intervalMinutes', width: 100, render: (v: number) => intervalText(v) },
          {
            title: '状态',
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
                  {v ? '启用' : '停用'}
                </Tag>
              </Space>
            ),
          },
          { title: '上次推送', dataIndex: 'lastRunAt', width: 165, render: timeText },
          { title: '创建人', dataIndex: 'createdByName', width: 90, render: (v: string | null) => v ?? '—' },
          {
            title: '操作',
            width: 150,
            render: (_, r) => (
              <Space size={0}>
                <Button size="small" type="link" loading={run.isPending && run.variables === r.id} onClick={() => run.mutate(r.id)}>
                  立即推送
                </Button>
                <Popconfirm title={`确认删除订阅 ${r.name}？`} okText="删除" onConfirm={() => remove.mutate(r.id)}>
                  <Button size="small" type="link" danger>
                    删除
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

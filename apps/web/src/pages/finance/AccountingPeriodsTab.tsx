import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Alert, App, Button, Form, Input, InputNumber, Modal, Result, Space, Table, Tag } from 'antd';
import { useState } from 'react';
import { PERMISSIONS } from '@nexus/shared';
import { usePermissions } from '../../hooks/usePermissions';
import { ApiError, financeApi, type AccountingPeriodItem } from '../../services/api';

export function AccountingPeriodsTab() {
  const { me, can } = usePermissions();
  const { message } = App.useApp();
  const qc = useQueryClient();
  const [year, setYear] = useState(new Date().getFullYear());
  const [action, setAction] = useState<{ period: string; close: boolean }>();
  const [form] = Form.useForm<{ reason: string }>();
  const allowed = can(PERMISSIONS.FINANCE_PERIOD_VIEW);
  const query = useQuery({ queryKey: ['finance', 'periods', year], queryFn: () => financeApi.periods(year), enabled: allowed });
  const save = useMutation({
    mutationFn: ({ reason }: { reason: string }) => action!.close
      ? financeApi.closePeriod(action!.period, reason) : financeApi.reopenPeriod(action!.period, reason),
    onSuccess: async () => {
      message.success(action!.close ? '会计期间已关闭' : '会计期间已重新开放');
      setAction(undefined);
      form.resetFields();
      await qc.invalidateQueries({ queryKey: ['finance'] });
    },
    onError: err => message.error(err instanceof ApiError ? err.message : '操作失败'),
  });
  if (me.isLoading) return null;
  if (!allowed) return <Result status="403" title="没有会计期间查看权限" />;
  return <>
    <Alert type="info" showIcon style={{ marginBottom: 12 }} message="租户统一按自然月关账；关闭后禁止该月记账、收发货、退货及收付款过账。反结账需要独立授权和原因。未关闭月份默认开放。" />
    <Space style={{ marginBottom: 12 }}>
      <span>会计年度</span>
      <InputNumber aria-label="会计年度" min={1000} max={9999} precision={0} value={year} onChange={value => { if (value) setYear(value); }} />
      {query.isError && <Button onClick={() => void query.refetch()}>加载失败，重试</Button>}
    </Space>
    <Table<AccountingPeriodItem> rowKey="period" size="small" pagination={false} loading={query.isFetching} dataSource={query.data?.items ?? []} columns={[
      { title: '期间', dataIndex: 'period' },
      { title: '状态', dataIndex: 'status', render: value => <Tag color={value === 'OPEN' ? 'green' : 'orange'}>{value === 'OPEN' ? '开放' : '已关闭'}</Tag> },
      { title: '已过账凭证', dataIndex: 'entryCount', align: 'right' },
      { title: '借方发生额', dataIndex: 'totalDebit', align: 'right', className: 'num' },
      { title: '贷方发生额', dataIndex: 'totalCredit', align: 'right', className: 'num' },
      { title: '最近原因', dataIndex: 'reason', render: value => value ?? '—' },
      { title: '关闭时间', dataIndex: 'closedAt', render: value => value ? new Date(value).toLocaleString('zh-CN') : '—' },
      { title: '反结账时间', dataIndex: 'reopenedAt', render: value => value ? new Date(value).toLocaleString('zh-CN') : '—' },
      { title: '操作', render: (_, row) => row.status === 'OPEN'
        ? can(PERMISSIONS.FINANCE_PERIOD_MANAGE) && <Button type="link" onClick={() => { form.resetFields(); setAction({ period: row.period, close: true }); }}>关账</Button>
        : can(PERMISSIONS.FINANCE_PERIOD_REOPEN) && <Button type="link" onClick={() => { form.resetFields(); setAction({ period: row.period, close: false }); }}>反结账</Button> },
    ]} scroll={{ x: 'max-content' }} />
    <Modal open={!!action} title={`${action?.close ? '关账' : '反结账'} · ${action?.period ?? ''}`} okText="确认" cancelText="取消" onOk={form.submit}
      onCancel={() => setAction(undefined)} confirmLoading={save.isPending} closable={!save.isPending} maskClosable={!save.isPending} cancelButtonProps={{ disabled: save.isPending }}>
      <Form form={form} layout="vertical" disabled={save.isPending} onFinish={values => save.mutate(values)}>
        <Form.Item label="操作原因" name="reason" rules={[{ required: true, whitespace: true, message: '请填写原因' }]}><Input.TextArea maxLength={500} rows={3} /></Form.Item>
      </Form>
    </Modal>
  </>;
}

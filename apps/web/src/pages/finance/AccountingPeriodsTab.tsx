import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Alert, App, Button, Form, Input, InputNumber, Modal, Popconfirm, Result, Space, Table, Tag } from 'antd';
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
  const [reversePeriod, setReversePeriod] = useState<string>();
  const [form] = Form.useForm<{ reason: string }>();
  const [reverseForm] = Form.useForm<{ reason: string }>();
  const allowed = can(PERMISSIONS.FINANCE_PERIOD_VIEW);
  const canManage = can(PERMISSIONS.FINANCE_PERIOD_MANAGE);
  const canReopen = can(PERMISSIONS.FINANCE_PERIOD_REOPEN);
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
  const carry = useMutation({
    mutationFn: (period: string) => financeApi.carryForward(period),
    onSuccess: async (result) => {
      message.success(`期间 ${result.period} 已结转损益，凭证 ${result.voucherNo}，净利润 ${result.netProfit}`);
      await qc.invalidateQueries({ queryKey: ['finance'] });
    },
    onError: err => message.error(err instanceof ApiError ? err.message : '结转失败'),
  });
  const reverseCarry = useMutation({
    mutationFn: ({ period, reason }: { period: string; reason: string }) => financeApi.reverseCarryForward(period, reason),
    onSuccess: async (result) => {
      message.success(`已反结转 ${result.period}，生成反向凭证 ${result.voucherNo}`);
      setReversePeriod(undefined);
      reverseForm.resetFields();
      await qc.invalidateQueries({ queryKey: ['finance'] });
    },
    onError: err => message.error(err instanceof ApiError ? err.message : '反结转失败'),
  });
  if (me.isLoading) return null;
  if (!allowed) return <Result status="403" title="没有会计期间查看权限" />;
  return <>
    <Alert type="info" showIcon style={{ marginBottom: 12 }} message="租户统一按自然月关账；关闭后禁止该月记账、收发货、退货及收付款过账。反结账需要独立授权和原因。期末损益结转把当月已过账的收入与费用结转至本年利润，结转后该月不能再记账。" />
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
      {
        title: '损益结转',
        dataIndex: 'carriedForward',
        render: (value: boolean, row) => value
          ? <Tag color="blue">已结转 · 净利润 {row.netProfit ?? '—'}</Tag>
          : <span style={{ color: '#94A3B8' }}>未结转</span>,
      },
      { title: '最近原因', dataIndex: 'reason', render: value => value ?? '—' },
      { title: '关闭时间', dataIndex: 'closedAt', render: value => value ? new Date(value).toLocaleString('zh-CN') : '—' },
      { title: '反结账时间', dataIndex: 'reopenedAt', render: value => value ? new Date(value).toLocaleString('zh-CN') : '—' },
      {
        title: '操作',
        render: (_, row) => (
          <Space size={0}>
            {row.status === 'OPEN'
              ? canManage && <Button type="link" onClick={() => { form.resetFields(); setAction({ period: row.period, close: true }); }}>关账</Button>
              : canReopen && <Button type="link" onClick={() => { form.resetFields(); setAction({ period: row.period, close: false }); }}>反结账</Button>}
            {row.status === 'OPEN' && !row.carriedForward && canManage && (
              <Popconfirm
                title={`确认对 ${row.period} 执行期末损益结转？`}
                description="结转后该期间不能再记账，如需调整请先反结转。"
                okText="结转损益"
                cancelText="返回"
                onConfirm={() => carry.mutate(row.period)}
              >
                <Button type="link" loading={carry.isPending && carry.variables === row.period}>结转损益</Button>
              </Popconfirm>
            )}
            {row.status === 'OPEN' && row.carriedForward && canReopen && (
              <Button type="link" onClick={() => { reverseForm.resetFields(); setReversePeriod(row.period); }}>反结转损益</Button>
            )}
          </Space>
        ),
      },
    ]} scroll={{ x: 'max-content' }} />
    <Modal open={!!action} title={`${action?.close ? '关账' : '反结账'} · ${action?.period ?? ''}`} okText="确认" cancelText="取消" onOk={form.submit}
      onCancel={() => setAction(undefined)} confirmLoading={save.isPending} closable={!save.isPending} maskClosable={!save.isPending}
      cancelButtonProps={{ disabled: save.isPending }} destroyOnHidden>
      <Form form={form} layout="vertical" disabled={save.isPending} onFinish={values => save.mutate(values)}>
        <Form.Item label="操作原因" name="reason" rules={[{ required: true, whitespace: true, message: '请填写原因' }]}><Input.TextArea maxLength={500} rows={3} /></Form.Item>
      </Form>
    </Modal>
    <Modal open={!!reversePeriod} title={`反结转损益 · ${reversePeriod ?? ''}`} okText="生成反向凭证" cancelText="取消"
      onOk={() => reverseForm.validateFields().then(values => reverseCarry.mutate({ period: reversePeriod!, reason: values.reason }))}
      onCancel={() => setReversePeriod(undefined)} confirmLoading={reverseCarry.isPending} closable={!reverseCarry.isPending}
      maskClosable={!reverseCarry.isPending} cancelButtonProps={{ disabled: reverseCarry.isPending }} destroyOnHidden>
      <Alert type="warning" showIcon style={{ marginBottom: 12 }} message="反结转会删除结转记录并生成一张反向凭证，损益科目余额恢复到结转前；不会修改任何业务单据。" />
      <Form form={reverseForm} layout="vertical" disabled={reverseCarry.isPending}>
        <Form.Item label="操作原因" name="reason" rules={[{ required: true, whitespace: true, message: '请填写原因' }]}><Input.TextArea maxLength={500} rows={3} /></Form.Item>
      </Form>
    </Modal>
  </>;
}

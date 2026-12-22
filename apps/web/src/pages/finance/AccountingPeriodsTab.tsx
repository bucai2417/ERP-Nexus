import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Alert, App, Button, Form, Input, InputNumber, Modal, Popconfirm, Result, Space, Table, Tag } from 'antd';
import { useState } from 'react';
import { PERMISSIONS } from '@nexus/shared';
import { usePermissions } from '../../hooks/usePermissions';
import { useI18n } from '../../i18n';
import { ApiError, financeApi, type AccountingPeriodItem } from '../../services/api';

export function AccountingPeriodsTab() {
  const { t, locale } = useI18n();
  const { me, can } = usePermissions();
  const { message } = App.useApp();
  const qc = useQueryClient();
  const [year, setYear] = useState(new Date().getFullYear());
  const [action, setAction] = useState<{ period: string; close: boolean }>();
  const [reversePeriod, setReversePeriod] = useState<string>();
  const [reverseYearOpen, setReverseYearOpen] = useState(false);
  const [yearForm] = Form.useForm<{ reason: string }>();
  const [form] = Form.useForm<{ reason: string }>();
  const [reverseForm] = Form.useForm<{ reason: string }>();
  const allowed = can(PERMISSIONS.FINANCE_PERIOD_VIEW);
  const canManage = can(PERMISSIONS.FINANCE_PERIOD_MANAGE);
  const canReopen = can(PERMISSIONS.FINANCE_PERIOD_REOPEN);
  const query = useQuery({ queryKey: ['finance', 'periods', year], queryFn: () => financeApi.periods(year), enabled: allowed });
  const yearQuery = useQuery({ queryKey: ['finance', 'year-closing', year], queryFn: () => financeApi.yearClosing(year), enabled: allowed });
  const save = useMutation({
    mutationFn: ({ reason }: { reason: string }) => action!.close
      ? financeApi.closePeriod(action!.period, reason) : financeApi.reopenPeriod(action!.period, reason),
    onSuccess: async () => {
      message.success(action!.close ? t('periods.closed') : t('periods.reopened'));
      setAction(undefined);
      form.resetFields();
      await qc.invalidateQueries({ queryKey: ['finance'] });
    },
    onError: err => message.error(err instanceof ApiError ? err.message : t('periods.failed')),
  });
  const carry = useMutation({
    mutationFn: (period: string) => financeApi.carryForward(period),
    onSuccess: async (result) => {
      message.success(t('periods.carry.success', { period: result.period, no: result.voucherNo, profit: result.netProfit }));
      await qc.invalidateQueries({ queryKey: ['finance'] });
    },
    onError: err => message.error(err instanceof ApiError ? err.message : t('periods.carry.failed')),
  });
  const reverseCarry = useMutation({
    mutationFn: ({ period, reason }: { period: string; reason: string }) => financeApi.reverseCarryForward(period, reason),
    onSuccess: async (result) => {
      message.success(t('periods.reverseCarry.success', { period: result.period, no: result.voucherNo }));
      setReversePeriod(undefined);
      reverseForm.resetFields();
      await qc.invalidateQueries({ queryKey: ['finance'] });
    },
    onError: err => message.error(err instanceof ApiError ? err.message : t('periods.reverseCarry.failed')),
  });
  const closeYear = useMutation({
    mutationFn: () => financeApi.closeYear(year),
    onSuccess: async (result) => {
      message.success(t('periods.yearClose.success', { year: result.year, no: result.voucherNo, profit: result.netProfit }));
      await qc.invalidateQueries({ queryKey: ['finance'] });
    },
    onError: err => message.error(err instanceof ApiError ? err.message : t('periods.yearClose.failed')),
  });
  const reverseYear = useMutation({
    mutationFn: (reason: string) => financeApi.reverseYearClose(year, reason),
    onSuccess: async (result) => {
      message.success(t('periods.yearClose.reverseSuccess', { year: result.year, no: result.voucherNo }));
      setReverseYearOpen(false);
      yearForm.resetFields();
      await qc.invalidateQueries({ queryKey: ['finance'] });
    },
    onError: err => message.error(err instanceof ApiError ? err.message : t('periods.yearClose.reverseFailed')),
  });
  if (me.isLoading) return null;
  if (!allowed) return <Result status="403" title={t('periods.noPermission')} />;
  const dateText = (value: string) => (value ? new Date(value).toLocaleString(locale) : '—');
  return <>
    <Alert type="info" showIcon style={{ marginBottom: 12 }} message={t('periods.notice')} />
    <Space style={{ marginBottom: 12 }}>
      <span>{t('periods.year')}</span>
      <InputNumber aria-label={t('periods.year')} min={1000} max={9999} precision={0} value={year} onChange={value => { if (value) setYear(value); }} />
      {query.isError && <Button onClick={() => void query.refetch()}>{t('periods.retry')}</Button>}
    </Space>
    <Alert
      type="warning"
      showIcon
      style={{ marginBottom: 12 }}
      message={t('periods.yearClose.title')}
      description={t('periods.yearClose.hint')}
      action={
        <Space>
          <Tag color={yearQuery.data?.closed ? 'blue' : 'default'}>
            {yearQuery.data?.closed
              ? t('periods.yearClose.status.closed', { amount: yearQuery.data.netProfit ?? '—' })
              : t('periods.yearClose.status.open')}
          </Tag>
          {!yearQuery.data?.closed && canManage && (
            <Popconfirm
              title={t('periods.yearClose.confirm', { year })}
              description={t('periods.yearClose.confirmDesc')}
              okText={t('periods.yearClose.action')}
              cancelText={t('common.cancel')}
              onConfirm={() => closeYear.mutate()}
            >
              <Button type="primary" loading={closeYear.isPending}>{t('periods.yearClose.action')}</Button>
            </Popconfirm>
          )}
          {yearQuery.data?.closed && canReopen && (
            <Button onClick={() => { yearForm.resetFields(); setReverseYearOpen(true); }}>{t('periods.yearClose.reverse')}</Button>
          )}
        </Space>
      }
    />
    <Table<AccountingPeriodItem> rowKey="period" size="small" pagination={false} loading={query.isFetching} dataSource={query.data?.items ?? []} columns={[
      { title: t('periods.column.period'), dataIndex: 'period' },
      { title: t('periods.column.status'), dataIndex: 'status', render: value => <Tag color={value === 'OPEN' ? 'green' : 'orange'}>{t(`periods.status.${value}`)}</Tag> },
      { title: t('periods.column.entryCount'), dataIndex: 'entryCount', align: 'right' },
      { title: t('periods.column.totalDebit'), dataIndex: 'totalDebit', align: 'right', className: 'num' },
      { title: t('periods.column.totalCredit'), dataIndex: 'totalCredit', align: 'right', className: 'num' },
      {
        title: t('periods.column.carry'),
        dataIndex: 'carriedForward',
        render: (value: boolean, row) => value
          ? <Tag color="blue">{t('periods.carry.done', { amount: row.netProfit ?? '—' })}</Tag>
          : <span style={{ color: '#94A3B8' }}>{t('periods.carry.none')}</span>,
      },
      { title: t('periods.column.reason'), dataIndex: 'reason', render: value => value ?? '—' },
      { title: t('periods.column.closedAt'), dataIndex: 'closedAt', render: (value: string) => dateText(value) },
      { title: t('periods.column.reopenedAt'), dataIndex: 'reopenedAt', render: (value: string) => dateText(value) },
      {
        title: t('common.actions'),
        render: (_, row) => (
          <Space size={0}>
            {row.status === 'OPEN'
              ? canManage && <Button type="link" onClick={() => { form.resetFields(); setAction({ period: row.period, close: true }); }}>{t('periods.action.close')}</Button>
              : canReopen && <Button type="link" onClick={() => { form.resetFields(); setAction({ period: row.period, close: false }); }}>{t('periods.action.reopen')}</Button>}
            {row.status === 'OPEN' && !row.carriedForward && canManage && (
              <Popconfirm
                title={t('periods.carry.confirm', { period: row.period })}
                description={t('periods.carry.confirmDesc')}
                okText={t('periods.action.carry')}
                cancelText={t('common.cancel')}
                onConfirm={() => carry.mutate(row.period)}
              >
                <Button type="link" loading={carry.isPending && carry.variables === row.period}>{t('periods.action.carry')}</Button>
              </Popconfirm>
            )}
            {row.status === 'OPEN' && row.carriedForward && canReopen && (
              <Button type="link" onClick={() => { reverseForm.resetFields(); setReversePeriod(row.period); }}>{t('periods.action.reverseCarry')}</Button>
            )}
          </Space>
        ),
      },
    ]} scroll={{ x: 'max-content' }} />
    <Modal open={!!action} title={t('periods.modal.title', { label: action?.close ? t('periods.action.close') : t('periods.action.reopen'), period: action?.period ?? '' })} okText={t('common.confirm')} cancelText={t('common.cancel')} onOk={form.submit}
      onCancel={() => setAction(undefined)} confirmLoading={save.isPending} closable={!save.isPending} maskClosable={!save.isPending}
      cancelButtonProps={{ disabled: save.isPending }} destroyOnHidden>
      <Form form={form} layout="vertical" disabled={save.isPending} onFinish={values => save.mutate(values)}>
        <Form.Item label={t('periods.reason')} name="reason" rules={[{ required: true, whitespace: true, message: t('periods.reasonRequired') }]}><Input.TextArea maxLength={500} rows={3} /></Form.Item>
      </Form>
    </Modal>
    <Modal open={!!reversePeriod} title={t('periods.modal.title', { label: t('periods.action.reverseCarry'), period: reversePeriod ?? '' })} okText={t('periods.reverseCarry.ok')} cancelText={t('common.cancel')}
      onOk={() => reverseForm.validateFields().then(values => reverseCarry.mutate({ period: reversePeriod!, reason: values.reason }))}
      onCancel={() => setReversePeriod(undefined)} confirmLoading={reverseCarry.isPending} closable={!reverseCarry.isPending}
      maskClosable={!reverseCarry.isPending} cancelButtonProps={{ disabled: reverseCarry.isPending }} destroyOnHidden>
      <Alert type="warning" showIcon style={{ marginBottom: 12 }} message={t('periods.reverseCarry.notice')} />
      <Form form={reverseForm} layout="vertical" disabled={reverseCarry.isPending}>
        <Form.Item label={t('periods.reason')} name="reason" rules={[{ required: true, whitespace: true, message: t('periods.reasonRequired') }]}><Input.TextArea maxLength={500} rows={3} /></Form.Item>
      </Form>
    </Modal>
    <Modal open={reverseYearOpen} title={t('periods.yearClose.reverseConfirm', { year })} okText={t('periods.yearClose.ok')} cancelText={t('common.cancel')}
      onOk={() => yearForm.validateFields().then(values => reverseYear.mutate(values.reason))}
      onCancel={() => setReverseYearOpen(false)} confirmLoading={reverseYear.isPending} closable={!reverseYear.isPending}
      maskClosable={!reverseYear.isPending} cancelButtonProps={{ disabled: reverseYear.isPending }} destroyOnHidden>
      <Alert type="warning" showIcon style={{ marginBottom: 12 }} message={t('periods.yearClose.reverseDesc')} />
      <Form form={yearForm} layout="vertical" disabled={reverseYear.isPending}>
        <Form.Item label={t('periods.reason')} name="reason" rules={[{ required: true, whitespace: true, message: t('periods.reasonRequired') }]}><Input.TextArea maxLength={500} rows={3} /></Form.Item>
      </Form>
    </Modal>
  </>;
}

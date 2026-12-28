import { PlusOutlined } from '@ant-design/icons';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Alert, App, Button, Card, Empty, Form, Input, Modal, Select, Space, Table, Tag, Typography } from 'antd';
import { useState } from 'react';
import { usePermissions } from '../../hooks/usePermissions';
import { useI18n } from '../../i18n';
import { ApiError, extendedApi } from '../../services/api';
import { statusToneStyle } from '../../theme';

const { Title, Text } = Typography;

function decimalText(value: string) {
  const sign = value.startsWith('-') ? '-' : '';
  const raw = sign ? value.slice(1) : value;
  const [whole, rest] = raw.split('.');
  const fraction = rest?.replace(/0+$/, '');
  return sign + whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',') + (fraction ? `.${fraction}` : '');
}

function currentPeriod() {
  return new Intl.DateTimeFormat('sv-SE').format(new Date()).slice(0, 7);
}

export function ManufacturingOverheadPage() {
  const { t } = useI18n();
  const { message } = App.useApp();
  const { can } = usePermissions();
  const qc = useQueryClient();
  const [period, setPeriod] = useState(currentPeriod());
  const [creating, setCreating] = useState(false);
  const [allocating, setAllocating] = useState<Record<string, unknown> | null>(null);
  const [allocatingByHours, setAllocatingByHours] = useState<Record<string, unknown> | null>(null);

  const canView = can('manufacturing:view');
  const canManage = can('manufacturing:manage');
  const canLedger = can('finance:ledger:manage');

  const list = useQuery({
    queryKey: ['extended', 'manufacturing-overheads', period],
    queryFn: () => extendedApi.manufacturingOverheads(period),
    enabled: canView,
  });

  return (
    <div>
      <div className="nx-heading">
        <div>
          <Title level={4}>{t('ext.mfgOverheadTitle')}</Title>
          <Text type="secondary" style={{ fontSize: 13 }}>{t('ext.mfgOverheadSub')}</Text>
        </div>
        <Space>
          <Input aria-label={t('ext.mfgOverheadPeriod')} type="month" value={period} onChange={(e) => setPeriod(e.target.value)} />
          {canManage && canLedger && (
            <Button type="primary" icon={<PlusOutlined />} onClick={() => setCreating(true)}>{t('ext.mfgOverheadCreate')}</Button>
          )}
        </Space>
      </div>
      <Card size="small" className="nx-table">
        {list.isError && <Alert type="error" showIcon message={list.error instanceof ApiError ? list.error.message : t('ext.loadFailed')} />}
        <Table<Record<string, unknown>>
          size="small"
          rowKey="id"
          loading={list.isFetching}
          dataSource={list.data?.items ?? []}
          pagination={false}
          locale={{ emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={t('ext.mfgOverheadEmpty')} /> }}
          columns={[
            { title: t('ext.mfgOverheadPeriod'), dataIndex: 'period', width: 90 },
            { title: t('ext.mfgOverheadDesc'), dataIndex: 'description', ellipsis: true },
            { title: t('ext.mfgOverheadAmount'), dataIndex: 'amount', align: 'right', className: 'num', render: (v: string) => decimalText(String(v)) },
            { title: t('ext.mfgOverheadAllocated'), dataIndex: 'allocatedAmount', align: 'right', className: 'num', render: (v: string) => decimalText(String(v)) },
            {
              title: t('ext.mfgOverheadStatus'), dataIndex: 'status', width: 110,
              render: (v: string) => (
                <Tag style={{ margin: 0, border: 'none', ...statusToneStyle[v === 'ALLOCATED' ? 'success' : 'warning'] }}>
                  {t(v === 'ALLOCATED' ? 'ext.mfgOverheadStatus-allocated' : 'ext.mfgOverheadStatus-collected')}
                </Tag>
              ),
            },
            {
              title: t('common.actions'), width: 170,
              render: (_: unknown, row: Record<string, unknown>) => canManage && canLedger && row.status !== 'ALLOCATED' ? (
                <Space size={0}>
                  <Button size="small" type="link" onClick={() => setAllocating(row)}>{t('ext.mfgOverheadAllocate')}</Button>
                  <Button size="small" type="link" onClick={() => setAllocatingByHours(row)}>{t('ext.mfgOverheadAllocateByHours')}</Button>
                </Space>
              ) : null,
            },
          ]}
        />
      </Card>
      {creating && <CreateOverheadModal period={period} onClose={() => setCreating(false)} />}
      {allocating && <AllocateOverheadModal overhead={allocating} onClose={() => setAllocating(null)} />}
      {allocatingByHours && <AllocateByHoursModal overhead={allocatingByHours} onClose={() => setAllocatingByHours(null)} />}
    </div>
  );
}

function CreateOverheadModal({ period, onClose }: { period: string; onClose: () => void }) {
  const { message } = App.useApp();
  const { t } = useI18n();
  const qc = useQueryClient();
  const [form] = Form.useForm();
  const create = useMutation({
    mutationFn: (values: { period: string; description: string; amount: string }) => extendedApi.createManufacturingOverhead(values),
    onSuccess: async () => {
      message.success(t('ext.mfgOverheadSaved'));
      await qc.invalidateQueries({ queryKey: ['extended', 'manufacturing-overheads'] });
      onClose();
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : t('ext.saveFailed')),
  });
  return (
    <Modal open title={t('ext.mfgOverheadCreate')} okText={t('common.save')} cancelText={t('common.cancel')} onOk={form.submit}
      confirmLoading={create.isPending} onCancel={onClose} destroyOnHidden>
      <Form form={form} layout="vertical" initialValues={{ period }} onFinish={(values) => create.mutate(values)}>
        <Form.Item name="period" label={t('ext.mfgOverheadPeriod')} rules={[{ required: true, message: t('ext.mfgOverheadPeriod') }]}>
          <Input type="month" />
        </Form.Item>
        <Form.Item name="description" label={t('ext.mfgOverheadDesc')} rules={[{ required: true, whitespace: true, message: t('ext.mfgOverheadDesc') }]}>
          <Input maxLength={300} />
        </Form.Item>
        <Form.Item name="amount" label={t('ext.mfgOverheadAmount')} rules={[
          { required: true, message: t('ext.mfgOverheadAmount') },
          { pattern: /^(?=.*[1-9])\d{1,14}(\.\d{1,6})?$/, message: t('ext.mfgOverheadAmount') },
        ]}>
          <Input className="num" inputMode="decimal" />
        </Form.Item>
      </Form>
    </Modal>
  );
}

function AllocateOverheadModal({ overhead, onClose }: { overhead: Record<string, unknown>; onClose: () => void }) {
  const { message } = App.useApp();
  const { t } = useI18n();
  const qc = useQueryClient();
  const [orderId, setOrderId] = useState<string>();
  const [amount, setAmount] = useState('');
  const orders = useQuery({
    queryKey: ['extended', 'production-orders', 'options'],
    queryFn: () => extendedApi.list('production-orders', { page: 1, size: 100 }),
  });
  const options = (orders.data?.items ?? [])
    .filter((o) => o.status === 'IN_PROGRESS')
    .map((o) => ({ value: String(o.id), label: `${String(o.productionNo ?? '')} · ${String(o.productName ?? '')}` }));
  const allocate = useMutation({
    mutationFn: () => extendedApi.allocateManufacturingOverhead(String(overhead.id), {
      allocations: [{ productionOrderId: String(orderId), amount: amount.trim() }],
    }),
    onSuccess: async (res) => {
      message.success(t('ext.mfgOverheadAllocatedMsg', { amount: decimalText(res.allocatedAmount) }));
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['extended', 'manufacturing-overheads'] }),
        qc.invalidateQueries({ queryKey: ['extended', 'production-orders'] }),
        qc.invalidateQueries({ queryKey: ['finance'] }),
      ]);
      onClose();
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : t('ext.saveFailed')),
  });
  const remaining = Number(overhead.amount ?? 0) - Number(overhead.allocatedAmount ?? 0);
  const valid = Boolean(orderId) && /^(?=.*[1-9])\d{1,14}(\.\d{1,6})?$/.test(amount.trim()) && Number(amount) <= remaining;
  return (
    <Modal open title={`${t('ext.mfgOverheadAllocate')} · ${String(overhead.period ?? '')}`} onCancel={onClose} destroyOnHidden
      okText={t('ext.mfgOverheadAllocate')} cancelText={t('common.back')}
      okButtonProps={{ loading: allocate.isPending, disabled: !valid }} onOk={() => allocate.mutate()}>
      <div style={{ marginBottom: 12 }}>{t('ext.mfgOverheadRemaining')}: <b className="num">{decimalText(remaining.toFixed(6))}</b></div>
      <Form layout="vertical">
        <Form.Item label={t('ext.mfgOverheadOrder')} required>
          <Select showSearch optionFilterProp="label" value={orderId} options={options} loading={orders.isLoading} onChange={setOrderId} />
        </Form.Item>
        <Form.Item label={t('ext.mfgOverheadAmount')} required>
          <Input className="num" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
        </Form.Item>
      </Form>
    </Modal>
  );
}

type ByHoursAllocation = { productionOrderId: string; productionNo: string; productName: string; workHours: string; amount: string };

function AllocateByHoursModal({ overhead, onClose }: { overhead: Record<string, unknown>; onClose: () => void }) {
  const { message } = App.useApp();
  const { t } = useI18n();
  const qc = useQueryClient();
  const [businessDate, setBusinessDate] = useState('');
  const overheadId = String(overhead.id);
  const preview = useQuery({
    queryKey: ['extended', 'manufacturing-overheads', overheadId, 'by-hours-preview'],
    queryFn: () => extendedApi.allocateManufacturingOverheadByHours(overheadId, { dryRun: true }),
  });
  const allocate = useMutation({
    mutationFn: () => extendedApi.allocateManufacturingOverheadByHours(overheadId, {
      dryRun: false, businessDate: businessDate || undefined,
    }),
    onSuccess: async (res) => {
      message.success(t('ext.mfgOverheadByHoursDone', { amount: decimalText(res.allocatedAmount) }));
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['extended', 'manufacturing-overheads'] }),
        qc.invalidateQueries({ queryKey: ['extended', 'production-orders'] }),
        qc.invalidateQueries({ queryKey: ['finance'] }),
      ]);
      onClose();
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : t('ext.saveFailed')),
  });
  const rows = preview.data?.allocations ?? [];
  const fallbackRemaining = (Number(overhead.amount ?? 0) - Number(overhead.allocatedAmount ?? 0)).toFixed(6);
  return (
    <Modal open title={`${t('ext.mfgOverheadAllocateByHours')} · ${String(overhead.period ?? '')}`} onCancel={onClose} destroyOnHidden
      okText={t('ext.mfgOverheadAllocateByHours')} cancelText={t('common.back')}
      okButtonProps={{ loading: allocate.isPending, disabled: preview.isLoading || preview.isError || rows.length === 0 }}
      onOk={() => allocate.mutate()}>
      <Alert type="info" showIcon style={{ marginBottom: 12 }} message={t('ext.mfgOverheadByHoursHint')} />
      {preview.isError && (
        <Alert type="error" showIcon style={{ marginBottom: 12 }}
          message={preview.error instanceof ApiError ? preview.error.message : t('ext.loadFailed')} />
      )}
      <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 12 }}>
        <span>{t('ext.mfgOverheadRemaining')}: <b className="num">{decimalText(preview.data?.remaining ?? fallbackRemaining)}</b></span>
        <span>{t('ext.mfgOverheadTotalHours')}: <b className="num">{decimalText(preview.data?.totalHours ?? '0')}</b></span>
      </div>
      <Table<ByHoursAllocation>
        size="small"
        rowKey="productionOrderId"
        loading={preview.isFetching}
        dataSource={rows}
        pagination={false}
        columns={[
          {
            title: t('ext.mfgOverheadOrder'), dataIndex: 'productionNo',
            render: (_: unknown, row: ByHoursAllocation) => `${row.productionNo} · ${row.productName}`,
          },
          { title: t('ext.mfgOverheadHours'), dataIndex: 'workHours', align: 'right', className: 'num', render: (v: string) => decimalText(String(v)) },
          { title: t('ext.mfgOverheadAllocatedAmount'), dataIndex: 'amount', align: 'right', className: 'num', render: (v: string) => decimalText(String(v)) },
        ]}
      />
      <Form layout="vertical" style={{ marginTop: 12 }}>
        <Form.Item label={t('ext.mfgOverheadBusinessDate')}>
          <Input type="date" value={businessDate} onChange={(e) => setBusinessDate(e.target.value)} />
        </Form.Item>
      </Form>
    </Modal>
  );
}

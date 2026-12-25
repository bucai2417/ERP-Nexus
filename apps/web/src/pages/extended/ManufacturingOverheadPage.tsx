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
              title: t('common.actions'), width: 90,
              render: (_: unknown, row: Record<string, unknown>) => canManage && canLedger && row.status !== 'ALLOCATED' ? (
                <Button size="small" type="link" onClick={() => setAllocating(row)}>{t('ext.mfgOverheadAllocate')}</Button>
              ) : null,
            },
          ]}
        />
      </Card>
      {creating && <CreateOverheadModal period={period} onClose={() => setCreating(false)} />}
      {allocating && <AllocateOverheadModal overhead={allocating} onClose={() => setAllocating(null)} />}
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

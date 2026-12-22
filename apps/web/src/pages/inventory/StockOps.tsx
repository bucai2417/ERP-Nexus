import { useI18n } from '../../i18n';
import { PlusOutlined } from '@ant-design/icons';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { App, Button, Form, Input, Modal, Select, Table, Typography } from 'antd';
import { useState } from 'react';
import { ApiError, inventoryApi, masterdataApi, type InventoryBalanceItem } from '../../services/api';

const { Text } = Typography;

function today() {
  return new Intl.DateTimeFormat('sv-SE').format(new Date());
}

export function TransferModal({ onClose }: { onClose: () => void }) {
  const { message } = App.useApp();
  const { t } = useI18n();
  const qc = useQueryClient();
  const [form] = Form.useForm();
  const warehouses = useQuery({ queryKey: ['inventory', 'warehouses', 'ops'], queryFn: () => inventoryApi.warehouses({ page: 1, size: 100 }) });
  const materials = useQuery({ queryKey: ['masterdata', 'materials', 'ops'], queryFn: () => masterdataApi.materials({ page: 1, size: 100 }) });
  const activeWarehouses = (warehouses.data?.items ?? []).filter((w) => w.status === 'ACTIVE');
  const activeMaterials = (materials.data?.items ?? []).filter((m) => m.status === 'ACTIVE' && m.materialType !== 'SERVICE' && m.trackingType === 'NONE');

  const create = useMutation({
    mutationFn: (values: Record<string, unknown>) => {
      if (values.fromWarehouseId === values.toWarehouseId) throw new Error(t('stockops.transfer.sameWarehouse'));
      const lines = (values.lines as Record<string, unknown>[])
        .map((l) => ({ materialId: l.materialId as string, quantity: String(l.quantity ?? '').trim() }))
        .filter((l) => l.materialId && l.quantity);
      if (!lines.length) throw new Error(t('stockops.transfer.linesRequired'));
      if (lines.some((l) => !/^(?=.*[1-9])\d{1,14}(\.\d{1,6})?$/.test(l.quantity))) throw new Error(t('stockops.transfer.quantityPattern'));
      return inventoryApi.createTransfer({
        fromWarehouseId: values.fromWarehouseId,
        toWarehouseId: values.toWarehouseId,
        transferDate: values.transferDate,
        remark: values.remark ?? '',
        lines,
      });
    },
    onSuccess: async (res) => {
      message.success(t('stockops.transfer.posted', { no: res.documentNo }));
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['inventory'] }),
        qc.invalidateQueries({ queryKey: ['overview'] }),
      ]);
      onClose();
    },
    onError: (err) => message.error(err instanceof ApiError || err instanceof Error ? err.message : t('stockops.transfer.failed')),
  });

  const whOptions = activeWarehouses.map((w) => ({ value: w.id, label: `${w.warehouseCode} · ${w.warehouseName}` }));
  return (
    <Modal open title={t('stockops.transfer.title')} width={760} okText={t('stockops.transfer.ok')} confirmLoading={create.isPending} onOk={form.submit} onCancel={onClose} destroyOnHidden>
      <Form form={form} layout="vertical" initialValues={{ transferDate: today(), lines: [{}] }} onFinish={(v) => create.mutate(v)}>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          <Form.Item name="fromWarehouseId" label={t('stockops.transfer.from')} rules={[{ required: true, message: t('stockops.required') }]} style={{ flex: 1, minWidth: 180 }}>
            <Select options={whOptions} placeholder={t('stockops.transfer.selectWarehouse')} />
          </Form.Item>
          <Form.Item name="toWarehouseId" label={t('stockops.transfer.to')} rules={[{ required: true, message: t('stockops.required') }]} style={{ flex: 1, minWidth: 180 }}>
            <Select options={whOptions} placeholder={t('stockops.transfer.selectWarehouse')} />
          </Form.Item>
          <Form.Item name="transferDate" label={t('stockops.transfer.date')} rules={[{ required: true }]} style={{ width: 160 }}>
            <Input type="date" />
          </Form.Item>
        </div>
        <Form.Item name="remark" label={t('common.remark')}><Input maxLength={1000} /></Form.Item>
        <Form.List name="lines">
          {(fields, { add, remove }) => (
            <>
              <div style={{ fontWeight: 600, marginBottom: 8 }}>{t('stockops.transfer.lines')}</div>
              {fields.map((field) => (
                <div key={field.key} style={{ display: 'flex', gap: 8, marginBottom: 6 }}>
                  <Form.Item name={[field.name, 'materialId']} rules={[{ required: true, message: t('stockops.materialRequired') }]} style={{ flex: 1, marginBottom: 0 }}>
                    <Select
                      showSearch
                      optionFilterProp="label"
                      placeholder={t('stockops.transfer.selectMaterial')}
                      options={activeMaterials.map((m) => ({ value: m.id, label: `${m.materialCode} ${m.materialName} · ${m.uomCode}` }))}
                    />
                  </Form.Item>
                  <Form.Item name={[field.name, 'quantity']} rules={[{ required: true, message: t('stockops.quantityRequired') }]} style={{ width: 140, marginBottom: 0 }}>
                    <Input className="num" inputMode="decimal" placeholder={t('stockops.transfer.quantity')} />
                  </Form.Item>
                  <Button type="text" danger disabled={fields.length === 1} onClick={() => remove(field.name)}>{t('stockops.transfer.remove')}</Button>
                </div>
              ))}
              <Button type="dashed" block icon={<PlusOutlined />} onClick={() => add({})}>{t('stockops.transfer.addLine')}</Button>
            </>
          )}
        </Form.List>
      </Form>
    </Modal>
  );
}

export function StockCountModal({ onClose }: { onClose: () => void }) {
  const { message } = App.useApp();
  const { t } = useI18n();
  const qc = useQueryClient();
  const [warehouseId, setWarehouseId] = useState<string>();
  const [countDate, setCountDate] = useState(today());
  const [remark, setRemark] = useState('');
  const [counts, setCounts] = useState<Record<string, string>>({});
  const warehouses = useQuery({ queryKey: ['inventory', 'warehouses', 'ops'], queryFn: () => inventoryApi.warehouses({ page: 1, size: 100 }) });
  const balances = useQuery({
    queryKey: ['inventory', 'balances', 'count', warehouseId],
    queryFn: () => inventoryApi.balances({ page: 1, size: 100, warehouseId }),
    enabled: Boolean(warehouseId),
  });
  const activeWarehouses = (warehouses.data?.items ?? []).filter((w) => w.status === 'ACTIVE');
  const items = balances.data?.items ?? [];

  const submit = useMutation({
    mutationFn: () => {
      if (!warehouseId) throw new Error(t('stockops.count.selectWarehouse'));
      if (!items.length) throw new Error(t('stockops.count.noBalance'));
      const lines = items.map((b) => ({ materialId: b.materialId, countedQty: counts[b.materialId] ?? b.qty }));
      if (lines.some((l) => !/^\d{1,14}(\.\d{1,6})?$/.test(String(l.countedQty).trim()))) throw new Error(t('stockops.count.quantityPattern'));
      return inventoryApi.createStockCount({ warehouseId, countDate, remark, lines });
    },
    onSuccess: async (res) => {
      message.success(t('stockops.count.submitted', { no: res.documentNo }));
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['inventory'] }),
        qc.invalidateQueries({ queryKey: ['overview'] }),
      ]);
      onClose();
    },
    onError: (err) => message.error(err instanceof ApiError || err instanceof Error ? err.message : t('stockops.count.failed')),
  });

  return (
    <Modal open title={t('stockops.count.title')} width={760} okText={t('stockops.count.ok')} confirmLoading={submit.isPending} onOk={() => submit.mutate()} onCancel={onClose} destroyOnHidden>
      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginBottom: 10 }}>
        <div style={{ flex: 1, minWidth: 200 }}>
          <div style={{ fontSize: 13, marginBottom: 4 }}>{t('stockops.count.warehouse')}</div>
          <Select
            style={{ width: '100%' }}
            placeholder={t('stockops.transfer.selectWarehouse')}
            value={warehouseId}
            onChange={(v) => { setWarehouseId(v); setCounts({}); }}
            options={activeWarehouses.map((w) => ({ value: w.id, label: `${w.warehouseCode} · ${w.warehouseName}` }))}
          />
        </div>
        <div style={{ width: 160 }}>
          <div style={{ fontSize: 13, marginBottom: 4 }}>{t('stockops.count.date')}</div>
          <Input type="date" value={countDate} onChange={(e) => setCountDate(e.target.value)} />
        </div>
        <div style={{ flex: 1, minWidth: 160 }}>
          <div style={{ fontSize: 13, marginBottom: 4 }}>{t('common.remark')}</div>
          <Input value={remark} onChange={(e) => setRemark(e.target.value)} maxLength={1000} placeholder={t('stockops.count.optional')} />
        </div>
      </div>
      <Text type="secondary" style={{ display: 'block', marginBottom: 8 }}>
        {t('stockops.count.hint')}
      </Text>
      <Table<InventoryBalanceItem>
        size="small"
        rowKey="materialId"
        loading={balances.isFetching}
        dataSource={items}
        pagination={false}
        locale={{ emptyText: warehouseId ? t('stockops.count.emptyBalance') : t('stockops.count.selectWarehouse') }}
        columns={[
          { title: t('inventory.column.material'), render: (_, r) => `${r.materialCode ?? ''} ${r.materialName ?? ''}` },
          { title: t('inventory.column.unit'), dataIndex: 'uomCode', width: 70 },
          { title: t('stockcount.column.systemQty'), dataIndex: 'qty', width: 110, align: 'right', className: 'num' },
          {
            title: t('stockcount.column.countedQty'),
            width: 150,
            render: (_, r) => (
              <Input
                className="num"
                inputMode="decimal"
                placeholder={r.qty}
                value={counts[r.materialId] ?? ''}
                onChange={(e) => setCounts((prev) => ({ ...prev, [r.materialId]: e.target.value }))}
              />
            ),
          },
        ]}
      />
    </Modal>
  );
}

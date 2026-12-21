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
  const qc = useQueryClient();
  const [form] = Form.useForm();
  const warehouses = useQuery({ queryKey: ['inventory', 'warehouses', 'ops'], queryFn: () => inventoryApi.warehouses({ page: 1, size: 100 }) });
  const materials = useQuery({ queryKey: ['masterdata', 'materials', 'ops'], queryFn: () => masterdataApi.materials({ page: 1, size: 100 }) });
  const activeWarehouses = (warehouses.data?.items ?? []).filter((w) => w.status === 'ACTIVE');
  const activeMaterials = (materials.data?.items ?? []).filter((m) => m.status === 'ACTIVE' && m.materialType !== 'SERVICE' && m.trackingType === 'NONE');

  const create = useMutation({
    mutationFn: (values: Record<string, unknown>) => {
      if (values.fromWarehouseId === values.toWarehouseId) throw new Error('调出仓库与调入仓库不能相同');
      const lines = (values.lines as Record<string, unknown>[])
        .map((l) => ({ materialId: l.materialId as string, quantity: String(l.quantity ?? '').trim() }))
        .filter((l) => l.materialId && l.quantity);
      if (!lines.length) throw new Error('请至少填写一行调拨明细');
      if (lines.some((l) => !/^(?=.*[1-9])\d{1,14}(\.\d{1,6})?$/.test(l.quantity))) throw new Error('调拨数量须大于 0，最多 6 位小数');
      return inventoryApi.createTransfer({
        fromWarehouseId: values.fromWarehouseId,
        toWarehouseId: values.toWarehouseId,
        transferDate: values.transferDate,
        remark: values.remark ?? '',
        lines,
      });
    },
    onSuccess: async (res) => {
      message.success(`调拨单 ${res.documentNo} 已过账`);
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['inventory'] }),
        qc.invalidateQueries({ queryKey: ['overview'] }),
      ]);
      onClose();
    },
    onError: (err) => message.error(err instanceof ApiError || err instanceof Error ? err.message : '调拨失败'),
  });

  const whOptions = activeWarehouses.map((w) => ({ value: w.id, label: `${w.warehouseCode} · ${w.warehouseName}` }));
  return (
    <Modal open title="库存调拨" width={760} okText="确认调拨" confirmLoading={create.isPending} onOk={form.submit} onCancel={onClose} destroyOnHidden>
      <Form form={form} layout="vertical" initialValues={{ transferDate: today(), lines: [{}] }} onFinish={(v) => create.mutate(v)}>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          <Form.Item name="fromWarehouseId" label="调出仓库" rules={[{ required: true, message: '必填' }]} style={{ flex: 1, minWidth: 180 }}>
            <Select options={whOptions} placeholder="选择仓库" />
          </Form.Item>
          <Form.Item name="toWarehouseId" label="调入仓库" rules={[{ required: true, message: '必填' }]} style={{ flex: 1, minWidth: 180 }}>
            <Select options={whOptions} placeholder="选择仓库" />
          </Form.Item>
          <Form.Item name="transferDate" label="调拨日期" rules={[{ required: true }]} style={{ width: 160 }}>
            <Input type="date" />
          </Form.Item>
        </div>
        <Form.Item name="remark" label="备注"><Input maxLength={1000} /></Form.Item>
        <Form.List name="lines">
          {(fields, { add, remove }) => (
            <>
              <div style={{ fontWeight: 600, marginBottom: 8 }}>调拨明细</div>
              {fields.map((field) => (
                <div key={field.key} style={{ display: 'flex', gap: 8, marginBottom: 6 }}>
                  <Form.Item name={[field.name, 'materialId']} rules={[{ required: true, message: '物料' }]} style={{ flex: 1, marginBottom: 0 }}>
                    <Select
                      showSearch
                      optionFilterProp="label"
                      placeholder="选择物料"
                      options={activeMaterials.map((m) => ({ value: m.id, label: `${m.materialCode} ${m.materialName} · ${m.uomCode}` }))}
                    />
                  </Form.Item>
                  <Form.Item name={[field.name, 'quantity']} rules={[{ required: true, message: '数量' }]} style={{ width: 140, marginBottom: 0 }}>
                    <Input className="num" inputMode="decimal" placeholder="数量" />
                  </Form.Item>
                  <Button type="text" danger disabled={fields.length === 1} onClick={() => remove(field.name)}>删除</Button>
                </div>
              ))}
              <Button type="dashed" block icon={<PlusOutlined />} onClick={() => add({})}>添加明细</Button>
            </>
          )}
        </Form.List>
      </Form>
    </Modal>
  );
}

export function StockCountModal({ onClose }: { onClose: () => void }) {
  const { message } = App.useApp();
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
      if (!warehouseId) throw new Error('请选择仓库');
      if (!items.length) throw new Error('该仓库暂无库存余额可盘点');
      const lines = items.map((b) => ({ materialId: b.materialId, countedQty: counts[b.materialId] ?? b.qty }));
      if (lines.some((l) => !/^\d{1,14}(\.\d{1,6})?$/.test(String(l.countedQty).trim()))) throw new Error('实盘数量须为非负数字，最多 6 位小数');
      return inventoryApi.createStockCount({ warehouseId, countDate, remark, lines });
    },
    onSuccess: async (res) => {
      message.success(`盘点单 ${res.documentNo} 已提交，等待审批`);
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['inventory'] }),
        qc.invalidateQueries({ queryKey: ['overview'] }),
      ]);
      onClose();
    },
    onError: (err) => message.error(err instanceof ApiError || err instanceof Error ? err.message : '盘点失败'),
  });

  return (
    <Modal open title="库存盘点" width={760} okText="提交盘点单" confirmLoading={submit.isPending} onOk={() => submit.mutate()} onCancel={onClose} destroyOnHidden>
      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginBottom: 10 }}>
        <div style={{ flex: 1, minWidth: 200 }}>
          <div style={{ fontSize: 13, marginBottom: 4 }}>盘点仓库</div>
          <Select
            style={{ width: '100%' }}
            placeholder="选择仓库"
            value={warehouseId}
            onChange={(v) => { setWarehouseId(v); setCounts({}); }}
            options={activeWarehouses.map((w) => ({ value: w.id, label: `${w.warehouseCode} · ${w.warehouseName}` }))}
          />
        </div>
        <div style={{ width: 160 }}>
          <div style={{ fontSize: 13, marginBottom: 4 }}>盘点日期</div>
          <Input type="date" value={countDate} onChange={(e) => setCountDate(e.target.value)} />
        </div>
        <div style={{ flex: 1, minWidth: 160 }}>
          <div style={{ fontSize: 13, marginBottom: 4 }}>备注</div>
          <Input value={remark} onChange={(e) => setRemark(e.target.value)} maxLength={1000} placeholder="可选" />
        </div>
      </div>
      <Text type="secondary" style={{ display: 'block', marginBottom: 8 }}>
        填写实际盘点数量（留空视为与账面一致）；提交后生成待审批盘点单，审批通过后才按差异生成盘盈/盘亏调整流水。
      </Text>
      <Table<InventoryBalanceItem>
        size="small"
        rowKey="materialId"
        loading={balances.isFetching}
        dataSource={items}
        pagination={false}
        locale={{ emptyText: warehouseId ? '该仓库暂无库存余额' : '请选择仓库' }}
        columns={[
          { title: '物料', render: (_, r) => `${r.materialCode ?? ''} ${r.materialName ?? ''}` },
          { title: '单位', dataIndex: 'uomCode', width: 70 },
          { title: '账面数量', dataIndex: 'qty', width: 110, align: 'right', className: 'num' },
          {
            title: '实盘数量',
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

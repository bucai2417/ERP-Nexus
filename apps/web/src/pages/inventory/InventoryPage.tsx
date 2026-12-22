import { ArrowDownOutlined, ArrowUpOutlined, BankOutlined, InboxOutlined, PlusOutlined, ReloadOutlined, SwapOutlined } from '@ant-design/icons';
import { PERMISSIONS as P, type InventoryMovementInput, type WarehouseCreateInput } from '@nexus/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Alert, App, Button, Card, Empty, Form, Input, InputNumber, Modal, Result, Select, Space, Table, Tabs, Tag, Typography } from 'antd';
import { useState } from 'react';
import { authApi, inventoryApi, masterdataApi, type InventoryBalanceItem, type InventoryBatchItem, type InventoryTransactionItem, type InventoryValuationItem, type WarehouseItem } from '../../services/api';
import { BatchTracePanel } from './BatchTrace';
import { StockCountsPanel } from './StockCountsPanel';
import { StockCountModal, TransferModal } from './StockOps';

const labels = { PURCHASE_IN: '采购入库', SALES_OUT: '销售出库', SALES_RETURN: '销售退货', PURCHASE_RETURN: '采购退货', ADJUSTMENT: '盘点调整', OPENING: '期初建账', OTHER: '其他', PRODUCTION_ISSUE: '生产领料', PRODUCTION_IN: '生产入库' };
const fmt = (v: string) => v.replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, '');
const time = (v: string) => new Date(v).toLocaleString('zh-CN', { hour12: false });
const today = () => new Intl.DateTimeFormat('sv-SE').format(new Date());

function WarehouseModal({ close }: { close: () => void }) {
  const { message } = App.useApp();
  const qc = useQueryClient();
  const [form] = Form.useForm<WarehouseCreateInput>();
  const save = useMutation({
    mutationFn: inventoryApi.createWarehouse,
    onSuccess: () => {
      message.success('已新建仓库');
      void qc.invalidateQueries({ queryKey: ['inventory'] });
      close();
    },
    onError: e => message.error(e.message),
  });
  return <Modal open title="新建仓库" onOk={form.submit} okText="保存仓库" onCancel={close} confirmLoading={save.isPending}>
    <Form form={form} layout="vertical" onFinish={values => save.mutate(values)}>
      <Form.Item name="warehouseCode" label="仓库编码" rules={[{ required: true, whitespace: true }]}><Input maxLength={50} /></Form.Item>
      <Form.Item name="warehouseName" label="仓库名称" rules={[{ required: true, whitespace: true }]}><Input maxLength={200} /></Form.Item>
      <Form.Item name="address" label="地址"><Input maxLength={500} /></Form.Item>
      <Form.Item name="managerName" label="负责人"><Input maxLength={100} /></Form.Item>
    </Form>
  </Modal>;
}

function MovementModal({ direction, close }: { direction: 'IN' | 'OUT'; close: () => void }) {
  const { message } = App.useApp();
  const qc = useQueryClient();
  const [form] = Form.useForm<InventoryMovementInput>();
  const [key] = useState(() => crypto.randomUUID());
  const [whSearch, setWhSearch] = useState('');
  const [matSearch, setMatSearch] = useState('');
  const warehouses = useQuery({ queryKey: ['inventory', 'warehouses', 'picker', whSearch], queryFn: () => inventoryApi.warehouses({ keyword: whSearch, size: 50 }) });
  const materials = useQuery({ queryKey: ['masterdata', 'materials', 'picker', matSearch], queryFn: () => masterdataApi.materials({ keyword: matSearch, size: 50 }) });
  const incoming = direction === 'IN';
  const label = incoming ? '入库' : '出库';
  const save = useMutation({
    mutationFn: (data: InventoryMovementInput) => inventoryApi.createMovement({ ...data, direction, unitCost: data.unitCost ?? undefined }, key),
    onSuccess: result => {
      message.success(`${label}成功，当前结存 ${fmt(result.balance.qty)}`);
      void qc.invalidateQueries({ queryKey: ['inventory'] });
      void qc.invalidateQueries({ queryKey: ['overview'] });
      close();
    },
  });
  return <Modal open title={`库存${label}`} confirmLoading={save.isPending} okText={`确认${label}`} onOk={form.submit} onCancel={close} maskClosable={false}>
    <Form form={form} layout="vertical" onFinish={values => save.mutate(values)} initialValues={{ businessDate: today(), businessType: 'OTHER' }}>
      <Form.Item name="warehouseId" label="仓库" rules={[{ required: true, message: '请选择仓库' }]}>
        <Select showSearch filterOption={false} onSearch={setWhSearch} placeholder="搜索仓库名称或编码" loading={warehouses.isFetching}
          options={warehouses.data?.items.filter(w => w.status === 'ACTIVE').map(w => ({ value: w.id, label: `${w.warehouseCode} · ${w.warehouseName}` }))} />
      </Form.Item>
      <Form.Item name="materialId" label="物料" rules={[{ required: true, message: '请选择物料' }]}>
        <Select showSearch filterOption={false} onSearch={setMatSearch} placeholder="搜索物料（批次/序列号物料须填写批次号）" loading={materials.isFetching}
          options={materials.data?.items.filter(m => m.status === 'ACTIVE' && m.materialType !== 'SERVICE')
            .map(m => ({ value: m.id, label: `${m.materialCode} · ${m.materialName} / ${m.uomCode}${m.trackingType !== 'NONE' ? `（${m.trackingType === 'BATCH' ? '批次' : '序列号'}）` : ''}` }))} />
      </Form.Item>
      <div className="nx-fields">
        <Form.Item name="quantity" label="数量" rules={[{ required: true, message: '请输入正数' }, { pattern: /^(?=.*[1-9])\d{1,14}(\.\d{1,6})?$/, message: '数量须大于 0，最多六位小数' }]}>
          <InputNumber stringMode controls={false} style={{ width: '100%' }} />
        </Form.Item>
        <Form.Item name="unitCost" label="单位成本"><InputNumber stringMode min="0" controls={false} style={{ width: '100%' }} /></Form.Item>
        <Form.Item name="businessType" label="业务类型"><Select options={Object.entries(labels).filter(([code]) => code !== (incoming ? 'SALES_OUT' : 'PURCHASE_IN') && code !== 'SALES_RETURN' && code !== 'PURCHASE_RETURN' && code !== 'PRODUCTION_ISSUE' && code !== 'PRODUCTION_IN').map(([value, text]) => ({ value, label: text }))} /></Form.Item>
        <Form.Item name="businessDate" label="业务日期" rules={[{ required: true }]}><Input type="date" /></Form.Item>
        <Form.Item name="batchNo" label="批次号 / 序列号"><Input maxLength={100} placeholder="批次物料必填" /></Form.Item>
        {incoming && <Form.Item name="expiryDate" label="有效期（可选）"><Input type="date" /></Form.Item>}
      </div>
      <Form.Item name="remark" label="备注"><Input maxLength={1000} placeholder="记录入库来源或出库用途" /></Form.Item>
      {(save.error || warehouses.error || materials.error) && <Alert type="error" showIcon message={(save.error || warehouses.error || materials.error)?.message} />}
    </Form>
  </Modal>;
}

function OpeningModal({ close }: { close: () => void }) {
  const { message } = App.useApp();
  const qc = useQueryClient();
  const [form] = Form.useForm<{ warehouseId: string; openingDate: string; lines: string }>();
  const [whSearch, setWhSearch] = useState('');
  const warehouses = useQuery({ queryKey: ['inventory', 'warehouses', 'picker', whSearch], queryFn: () => inventoryApi.warehouses({ keyword: whSearch, size: 50 }) });
  const materials = useQuery({ queryKey: ['masterdata', 'materials', 'opening'], queryFn: () => masterdataApi.materials({ page: 1, size: 500 }) });
  const save = useMutation({
    mutationFn: (values: { warehouseId: string; openingDate: string; lines: string }) => {
      const byCode = new Map((materials.data?.items ?? []).map((m) => [m.materialCode, m.id]));
      const lines = values.lines.split(/\r?\n/).map((l) => l.trim()).filter(Boolean).map((l, idx) => {
        const [code, qty, cost = '', batchNo = '', expiryDate = ''] = l.split(',').map((x) => x.trim());
        const materialId = byCode.get(code ?? '');
        if (!materialId) throw new Error(`第 ${idx + 1} 行物料编码不存在：${code ?? ''}`);
        return { materialId, quantity: qty ?? '', unitCost: cost, batchNo, expiryDate };
      });
      if (!lines.length) throw new Error('请至少录入一行期初库存');
      return inventoryApi.createOpening({ warehouseId: values.warehouseId, openingDate: values.openingDate, lines });
    },
    onSuccess: (res) => {
      message.success(`期初建账完成，共 ${res.count} 行`);
      void qc.invalidateQueries({ queryKey: ['inventory'] });
      close();
    },
    onError: (e) => message.error(e instanceof Error ? e.message : '期初建账失败'),
  });
  return <Modal open title="期初建账（库存）" okText="确认建账" confirmLoading={save.isPending} onOk={form.submit} onCancel={close} destroyOnHidden>
    <Form form={form} layout="vertical" initialValues={{ openingDate: today() }} onFinish={(v) => save.mutate(v)}>
      <Form.Item name="warehouseId" label="仓库" rules={[{ required: true, message: '请选择仓库' }]}>
        <Select showSearch filterOption={false} onSearch={setWhSearch} placeholder="搜索仓库" loading={warehouses.isFetching}
          options={warehouses.data?.items.filter(w => w.status === 'ACTIVE').map(w => ({ value: w.id, label: `${w.warehouseCode} · ${w.warehouseName}` }))} />
      </Form.Item>
      <Form.Item name="openingDate" label="建账日期" rules={[{ required: true }]}><Input type="date" /></Form.Item>
      <Form.Item name="lines" label="期初明细" rules={[{ required: true, message: '请录入期初明细' }]}
        extra="每行一条，逗号分隔：物料编码,数量,单位成本(可选),批次号(可选),有效期(可选)；仅限该仓库尚无库存流水的物料">
        <Input.TextArea rows={5} placeholder={'M001,100,12.5\nM002,50'} />
      </Form.Item>
    </Form>
  </Modal>;
}

type Tab = 'balances' | 'transactions' | 'warehouses' | 'batches' | 'valuation' | 'trace' | 'counts';
export function InventoryPage() {
  const qc = useQueryClient();
  const me = useQuery({ queryKey: ['me'], queryFn: authApi.me });
  const permissions = new Set(me.data?.user.permissions);
  const view = permissions.has(P.INVENTORY_STOCK_VIEW);
  const [tab, setTab] = useState<Tab>('balances');
  const [page, setPage] = useState(1);
  const [keyword, setKeyword] = useState('');
  const [modal, setModal] = useState<'IN' | 'OUT' | 'warehouse' | 'transfer' | 'count' | 'opening' | null>(null);
  const pageQuery = { page, size: 20, keyword };
  const summary = useQuery({ queryKey: ['inventory', 'summary'], queryFn: inventoryApi.summary, enabled: view });
  const balances = useQuery({ queryKey: ['inventory', 'balances', pageQuery], queryFn: () => inventoryApi.balances(pageQuery), enabled: view && tab === 'balances' });
  const tx = useQuery({ queryKey: ['inventory', 'transactions', page], queryFn: () => inventoryApi.transactions({ page, size: 20 }), enabled: view && tab === 'transactions' });
  const warehouses = useQuery({ queryKey: ['inventory', 'warehouses', pageQuery], queryFn: () => inventoryApi.warehouses(pageQuery), enabled: view && tab === 'warehouses' });
  const batches = useQuery({ queryKey: ['inventory', 'batches', pageQuery], queryFn: () => inventoryApi.batches(pageQuery), enabled: view && tab === 'batches' });
  const valuation = useQuery({ queryKey: ['inventory', 'valuation'], queryFn: inventoryApi.valuation, enabled: view && tab === 'valuation' });
  const current = tab === 'valuation' || tab === 'trace' || tab === 'counts' ? null : { balances, transactions: tx, warehouses, batches }[tab];
  if (!view) return <Result status="403" title="没有库存查看权限" />;
  const data = summary.data;
  const common = {
    size: 'small' as const, rowKey: 'id', loading: current?.isFetching, scroll: { x: 790 },
    pagination: { current: page, pageSize: 20, showSizeChanger: false, total: current?.data?.total, showTotal: (n: number) => `共 ${n} 条`, onChange: setPage },
    locale: { emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={keyword ? '没有匹配记录' : tab === 'warehouses' ? '暂无仓库' : tab === 'batches' ? '暂无批次记录' : '暂无库存记录'} /> },
  };
  return <div>
    <div className="nx-heading">
      <div>
        <Typography.Title level={4}>库存管理</Typography.Title>
        <Typography.Text type="secondary" style={{ fontSize: 13 }}>实时库存结存、出入库流水、盘点调拨、批次效期追溯与移动加权成本核算</Typography.Text>
      </div>
      <Space wrap>
        {permissions.has(P.INVENTORY_WAREHOUSE_MANAGE) && <Button icon={<PlusOutlined />} onClick={() => setModal('warehouse')}>新建仓库</Button>}
        {permissions.has(P.INVENTORY_STOCK_MANAGE) && permissions.has(P.MASTERDATA_MATERIAL_VIEW) && <>
          <Button icon={<ArrowUpOutlined />} onClick={() => setModal('OUT')}>出库</Button>
          <Button type="primary" icon={<ArrowDownOutlined />} onClick={() => setModal('IN')}>入库</Button>
          <Button onClick={() => setModal('transfer')}>调拨</Button>
          <Button onClick={() => setModal('count')}>盘点</Button>
          <Button onClick={() => setModal('opening')}>期初建账</Button>
        </>}
      </Space>
    </div>
    <div className="nx-metrics">
      <div className="nx-stat">
        <div className="nx-stat-top">
          <span className="nx-stat-label">仓库数</span>
          <span className="nx-stat-icon" style={{ background: '#EEF2FF', color: '#4F46E5' }}><BankOutlined /></span>
        </div>
        <div className="nx-stat-value num">{data?.warehouseCount ?? '—'}</div>
        <div className="nx-stat-sub">当前法人启用与停用仓库</div>
      </div>
      <div className="nx-stat">
        <div className="nx-stat-top">
          <span className="nx-stat-label">仓库物料组合</span>
          <span className="nx-stat-icon" style={{ background: '#ECFEFF', color: '#0891B2' }}><InboxOutlined /></span>
        </div>
        <div className="nx-stat-value num">{data?.balanceCount ?? '—'}</div>
        <div className="nx-stat-sub">有效库存结存条目</div>
      </div>
      <div className="nx-stat">
        <div className="nx-stat-top">
          <span className="nx-stat-label">累计流水</span>
          <span className="nx-stat-icon" style={{ background: '#F5F3FF', color: '#7C3AED' }}><SwapOutlined /></span>
        </div>
        <div className="nx-stat-value num">{data?.transactionCount ?? '—'}</div>
        <div className="nx-stat-sub">全部出入库与盘点记录</div>
      </div>
      <div className="nx-stat">
        <div className="nx-stat-top">
          <span className="nx-stat-label">库存结存 · 分单位</span>
          <span className="nx-stat-icon" style={{ background: '#ECFDF5', color: '#059669' }}><ArrowDownOutlined /></span>
        </div>
        <div className="nx-stat-value num" style={{ fontSize: 19, lineHeight: 1.35 }}>
          {data?.quantityByUnit.map(x => `${fmt(x.quantity)} ${x.unit}`).join(' / ') || '—'}
        </div>
        <div className="nx-stat-sub">低库存预警 {data?.lowStockCount ?? 0} 项</div>
      </div>
    </div>
    <Card size="small" className="nx-table">
      <Tabs activeKey={tab} onChange={v => { setTab(v as Tab); setPage(1); setKeyword(''); }} items={[
        { key: 'balances', label: '库存余额' }, { key: 'transactions', label: '库存流水' }, { key: 'counts', label: '盘点单' }, { key: 'batches', label: '批次管理' }, { key: 'trace', label: '批次追溯' }, { key: 'valuation', label: '成本核算' }, { key: 'warehouses', label: '仓库' },
      ]} tabBarExtraContent={<Button icon={<ReloadOutlined />} type="text" aria-label="刷新库存" onClick={() => qc.invalidateQueries({queryKey: ['inventory']})} />} />
      {tab !== 'transactions' && tab !== 'valuation' && tab !== 'trace' && tab !== 'counts' && <Input.Search key={tab} placeholder={`搜索${tab === 'balances' ? '物料' : tab === 'warehouses' ? '仓库' : '批次 / 物料'}编码 / 名称`} allowClear style={{ maxWidth: 300, marginBottom: 16 }} onSearch={v => { setPage(1); setKeyword(v.trim()); }} />}
      {(current?.error || summary.error || valuation.error) && <Alert type="error" message={(current?.error || summary.error || valuation.error)?.message} />}
      {tab === 'balances' && <Table<InventoryBalanceItem> {...common} dataSource={balances.data?.items} columns={[
        { title: '仓库', dataIndex: 'warehouseName' }, { title: '物料编码', dataIndex: 'materialCode' }, { title: '物料名称', dataIndex: 'materialName' },
        { title: '单位', dataIndex: 'uomCode' }, { title: '库存数量', dataIndex: 'qty', align: 'right', className: 'num', render: fmt },
        { title: '预留', dataIndex: 'reservedQty', align: 'right', className: 'num', render: fmt }, { title: '更新时间', dataIndex: 'updatedAt', render: time },
      ]} />}
      {tab === 'transactions' && <Table<InventoryTransactionItem> {...common} dataSource={tx.data?.items} columns={[
        { title: '记账时间', dataIndex: 'createdAt', render: time }, { title: '仓库', dataIndex: 'warehouseName' },
        { title: '物料', render: (_, r) => `${r.materialCode} · ${r.materialName}` }, { title: '业务类型', dataIndex: 'businessType', render: (v: keyof typeof labels) => labels[v] ?? v },
        { title: '方向', dataIndex: 'direction', render: v => <Tag bordered={false} color={v === 'IN' ? 'green' : 'blue'}>{v === 'IN' ? '入库' : '出库'}</Tag> },
        { title: '数量', dataIndex: 'quantity', align: 'right', render: fmt }, { title: '单位成本', dataIndex: 'unitCost', align: 'right', render: v => v ? fmt(v) : '—' },
        { title: '业务日期', dataIndex: 'businessDate' }, { title: '备注', dataIndex: 'remark', ellipsis: true },
      ]} />}
      {tab === 'batches' && <Table<InventoryBatchItem> {...common} dataSource={batches.data?.items} columns={[
        { title: '仓库', dataIndex: 'warehouseName' }, { title: '物料编码', dataIndex: 'materialCode' }, { title: '物料名称', dataIndex: 'materialName' },
        { title: '批次号 / 序列号', dataIndex: 'batchNo' }, { title: '有效期', dataIndex: 'expiryDate', render: (v: string | null) => v || '—' },
        { title: '结存数量', dataIndex: 'quantity', align: 'right', className: 'num', render: fmt }, { title: '单位', dataIndex: 'uomCode' },
        { title: '更新时间', dataIndex: 'updatedAt', render: time },
      ]} />}
      {tab === 'valuation' && <>
        <Alert type="info" showIcon style={{ marginBottom: 12 }} message={`移动加权平均存货估值合计：${valuation.data ? fmt(valuation.data.totalValue) : '—'} CNY（按仓库 + 物料滚动计算平均成本）`} />
        <Table<InventoryValuationItem> size="small" rowKey="id" loading={valuation.isFetching} dataSource={valuation.data?.items} pagination={false} scroll={{ x: 790 }}
          locale={{ emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无库存结存" /> }}
          columns={[
            { title: '仓库', dataIndex: 'warehouseName' }, { title: '物料编码', dataIndex: 'materialCode' }, { title: '物料名称', dataIndex: 'materialName' },
            { title: '数量', dataIndex: 'qty', align: 'right', className: 'num', render: fmt }, { title: '单位', dataIndex: 'uomCode' },
            { title: '平均成本', dataIndex: 'avgCost', align: 'right', className: 'num', render: fmt }, { title: '结存价值', dataIndex: 'value', align: 'right', className: 'num', render: fmt },
          ]} />
      </>}
      {tab === 'trace' && <BatchTracePanel />}
      {tab === 'counts' && <StockCountsPanel />}
      {tab === 'warehouses' && <Table<WarehouseItem> {...common} dataSource={warehouses.data?.items} columns={[
        { title: '仓库编码', dataIndex: 'warehouseCode' }, { title: '仓库名称', dataIndex: 'warehouseName' }, { title: '地址', dataIndex: 'address', render: v => v || '—' },
        { title: '负责人', dataIndex: 'managerName', render: v => v || '—' }, { title: '状态', dataIndex: 'status', render: v => <Tag color={v === 'ACTIVE' ? 'green' : 'default'} bordered={false}>{v === 'ACTIVE' ? '启用' : '停用'}</Tag> },
      ]} />}
    </Card>
    {modal === 'warehouse' && <WarehouseModal close={() => setModal(null)} />}
    {modal === 'transfer' && <TransferModal onClose={() => setModal(null)} />}
    {modal === 'count' && <StockCountModal onClose={() => setModal(null)} />}
    {modal === 'opening' && <OpeningModal close={() => setModal(null)} />}
    {(modal === 'IN' || modal === 'OUT') && <MovementModal direction={modal} close={() => setModal(null)} />}
  </div>;
}

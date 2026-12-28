import { ArrowDownOutlined, ArrowUpOutlined, BankOutlined, InboxOutlined, PlusOutlined, ReloadOutlined, SwapOutlined } from '@ant-design/icons';
import { PERMISSIONS as P, type InventoryMovementInput, type WarehouseCreateInput } from '@nexus/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Alert, App, Button, Card, Empty, Form, Input, InputNumber, Modal, Result, Select, Space, Table, Tabs, Tag, Typography } from 'antd';
import { useState } from 'react';
import { authApi, inventoryApi, masterdataApi, type InventoryBalanceItem, type InventoryBatchItem, type InventoryTransactionItem, type InventoryValuationItem, type WarehouseItem } from '../../services/api';
import { useI18n } from '../../i18n';
import { BatchTracePanel } from './BatchTrace';
import { StockCountsPanel } from './StockCountsPanel';
import { StockCountModal, TransferModal } from './StockOps';

const MOVEMENT_CODES = ['PURCHASE_IN', 'SALES_OUT', 'SALES_RETURN', 'PURCHASE_RETURN', 'ADJUSTMENT', 'OPENING', 'OTHER', 'PRODUCTION_ISSUE', 'PRODUCTION_IN'];
const fmt = (v: string) => v.replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, '');
const time = (v: string, locale: string) => new Date(v).toLocaleString(locale, { hour12: false });
const today = () => new Intl.DateTimeFormat('sv-SE').format(new Date());

function WarehouseModal({ close }: { close: () => void }) {
  const { message } = App.useApp();
  const { t } = useI18n();
  const qc = useQueryClient();
  const [form] = Form.useForm<WarehouseCreateInput>();
  const save = useMutation({
    mutationFn: inventoryApi.createWarehouse,
    onSuccess: () => {
      message.success(t('inventory.warehouse.created'));
      void qc.invalidateQueries({ queryKey: ['inventory'] });
      close();
    },
    onError: e => message.error(e.message),
  });
  return <Modal open title={t('inventory.warehouse.title')} onOk={form.submit} okText={t('inventory.warehouse.ok')} onCancel={close} confirmLoading={save.isPending}>
    <Form form={form} layout="vertical" onFinish={values => save.mutate(values)}>
      <Form.Item name="warehouseCode" label={t('inventory.warehouse.code')} rules={[{ required: true, whitespace: true }]}><Input maxLength={50} /></Form.Item>
      <Form.Item name="warehouseName" label={t('inventory.warehouse.name')} rules={[{ required: true, whitespace: true }]}><Input maxLength={200} /></Form.Item>
      <Form.Item name="address" label={t('inventory.warehouse.address')}><Input maxLength={500} /></Form.Item>
      <Form.Item name="managerName" label={t('inventory.warehouse.manager')}><Input maxLength={100} /></Form.Item>
    </Form>
  </Modal>;
}

function MovementModal({ direction, close }: { direction: 'IN' | 'OUT'; close: () => void }) {
  const { message } = App.useApp();
  const { t } = useI18n();
  const qc = useQueryClient();
  const [form] = Form.useForm<InventoryMovementInput>();
  const [key] = useState(() => crypto.randomUUID());
  const [whSearch, setWhSearch] = useState('');
  const [matSearch, setMatSearch] = useState('');
  const warehouses = useQuery({ queryKey: ['inventory', 'warehouses', 'picker', whSearch], queryFn: () => inventoryApi.warehouses({ keyword: whSearch, size: 50 }) });
  const materials = useQuery({ queryKey: ['masterdata', 'materials', 'picker', matSearch], queryFn: () => masterdataApi.materials({ keyword: matSearch, size: 50 }) });
  const incoming = direction === 'IN';
  const label = t(`inventory.direction.${direction}`);
  const save = useMutation({
    mutationFn: (data: InventoryMovementInput) => inventoryApi.createMovement({ ...data, direction, unitCost: data.unitCost ?? undefined }, key),
    onSuccess: result => {
      message.success(t('inventory.move.success', { label, qty: fmt(result.balance.qty) }));
      void qc.invalidateQueries({ queryKey: ['inventory'] });
      void qc.invalidateQueries({ queryKey: ['overview'] });
      close();
    },
  });
  return <Modal open title={t('inventory.move.title', { label })} confirmLoading={save.isPending} okText={t('inventory.move.ok', { label })} onOk={form.submit} onCancel={close} maskClosable={false}>
    <Form form={form} layout="vertical" onFinish={values => save.mutate(values)} initialValues={{ businessDate: today(), businessType: 'OTHER' }}>
      <Form.Item name="warehouseId" label={t('inventory.move.warehouse')} rules={[{ required: true, message: t('inventory.move.warehouseRequired') }]}>
        <Select showSearch filterOption={false} onSearch={setWhSearch} placeholder={t('inventory.move.warehousePlaceholder')} loading={warehouses.isFetching}
          options={warehouses.data?.items.filter(w => w.status === 'ACTIVE').map(w => ({ value: w.id, label: `${w.warehouseCode} · ${w.warehouseName}` }))} />
      </Form.Item>
      <Form.Item name="materialId" label={t('inventory.move.material')} rules={[{ required: true, message: t('inventory.move.materialRequired') }]}>
        <Select showSearch filterOption={false} onSearch={setMatSearch} placeholder={t('inventory.move.materialPlaceholder')} loading={materials.isFetching}
          options={materials.data?.items.filter(m => m.status === 'ACTIVE' && m.materialType !== 'SERVICE')
            .map(m => ({ value: m.id, label: `${m.materialCode} · ${m.materialName} / ${m.uomCode}${m.trackingType !== 'NONE' ? `（${t(`inventory.move.tracking.${m.trackingType}`)}）` : ''}` }))} />
      </Form.Item>
      <div className="nx-fields">
        <Form.Item name="quantity" label={t('inventory.move.quantity')} rules={[{ required: true, message: t('inventory.move.quantityRequired') }, { pattern: /^(?=.*[1-9])\d{1,14}(\.\d{1,6})?$/, message: t('inventory.move.quantityPattern') }]}>
          <InputNumber stringMode controls={false} style={{ width: '100%' }} />
        </Form.Item>
        <Form.Item name="unitCost" label={t('inventory.move.unitCost')}><InputNumber stringMode min="0" controls={false} style={{ width: '100%' }} /></Form.Item>
        <Form.Item name="businessType" label={t('inventory.move.businessType')}><Select options={MOVEMENT_CODES.filter(code => code !== (incoming ? 'SALES_OUT' : 'PURCHASE_IN') && code !== 'SALES_RETURN' && code !== 'PURCHASE_RETURN' && code !== 'PRODUCTION_ISSUE' && code !== 'PRODUCTION_IN').map(value => ({ value, label: t(`inventory.movement.${value}`) }))} /></Form.Item>
        <Form.Item name="businessDate" label={t('inventory.move.businessDate')} rules={[{ required: true }]}><Input type="date" /></Form.Item>
        <Form.Item name="batchNo" label={t('inventory.move.batchNo')}><Input maxLength={100} placeholder={t('inventory.move.batchNoPlaceholder')} /></Form.Item>
        {incoming && <Form.Item name="expiryDate" label={t('inventory.move.expiryDate')}><Input type="date" /></Form.Item>}
      </div>
      <Form.Item name="remark" label={t('common.remark')}><Input maxLength={1000} placeholder={t('inventory.move.remarkPlaceholder')} /></Form.Item>
      {(save.error || warehouses.error || materials.error) && <Alert type="error" showIcon message={(save.error || warehouses.error || materials.error)?.message} />}
    </Form>
  </Modal>;
}

function OpeningModal({ close }: { close: () => void }) {
  const { message } = App.useApp();
  const { t } = useI18n();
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
        if (!materialId) throw new Error(t('inventory.opening.unknownCode', { line: idx + 1, code: code ?? '' }));
        return { materialId, quantity: qty ?? '', unitCost: cost, batchNo, expiryDate };
      });
      if (!lines.length) throw new Error(t('inventory.opening.noLines'));
      return inventoryApi.createOpening({ warehouseId: values.warehouseId, openingDate: values.openingDate, lines });
    },
    onSuccess: (res) => {
      message.success(t('inventory.opening.success', { n: res.count }));
      void qc.invalidateQueries({ queryKey: ['inventory'] });
      close();
    },
    onError: (e) => message.error(e instanceof Error ? e.message : t('inventory.opening.failed')),
  });
  return <Modal open title={t('inventory.opening.title')} okText={t('inventory.opening.ok')} confirmLoading={save.isPending} onOk={form.submit} onCancel={close} destroyOnHidden>
    <Form form={form} layout="vertical" initialValues={{ openingDate: today() }} onFinish={(v) => save.mutate(v)}>
      <Form.Item name="warehouseId" label={t('inventory.move.warehouse')} rules={[{ required: true, message: t('inventory.move.warehouseRequired') }]}>
        <Select showSearch filterOption={false} onSearch={setWhSearch} placeholder={t('inventory.opening.warehousePlaceholder')} loading={warehouses.isFetching}
          options={warehouses.data?.items.filter(w => w.status === 'ACTIVE').map(w => ({ value: w.id, label: `${w.warehouseCode} · ${w.warehouseName}` }))} />
      </Form.Item>
      <Form.Item name="openingDate" label={t('inventory.opening.date')} rules={[{ required: true }]}><Input type="date" /></Form.Item>
      <Form.Item name="lines" label={t('inventory.opening.lines')} rules={[{ required: true, message: t('inventory.opening.linesRequired') }]}
        extra={t('inventory.opening.linesExtra')}>
        <Input.TextArea rows={5} placeholder={'M001,100,12.5\nM002,50'} />
      </Form.Item>
    </Form>
  </Modal>;
}

type Tab = 'balances' | 'transactions' | 'warehouses' | 'batches' | 'valuation' | 'trace' | 'counts';
export function InventoryPage() {
  const { t, locale } = useI18n();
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
  if (!view) return <Result status="403" title={t('inventory.noPermission')} />;
  const data = summary.data;
  const common = {
    size: 'small' as const, rowKey: 'id', loading: current?.isFetching, scroll: { x: 790 },
    pagination: { current: page, pageSize: 20, showSizeChanger: false, total: current?.data?.total, showTotal: (n: number) => t('common.total', { n }), onChange: setPage },
    locale: { emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={keyword ? t('inventory.empty.noMatch') : tab === 'warehouses' ? t('inventory.empty.noWarehouse') : tab === 'batches' ? t('inventory.empty.noBatch') : t('inventory.empty')} /> },
  };
  return <div>
    <div className="nx-heading">
      <div>
        <Typography.Title level={4}>{t('inventory.title')}</Typography.Title>
        <Typography.Text type="secondary" style={{ fontSize: 13 }}>{t('inventory.subtitle')}</Typography.Text>
      </div>
      <Space wrap>
        {permissions.has(P.INVENTORY_WAREHOUSE_MANAGE) && <Button icon={<PlusOutlined />} onClick={() => setModal('warehouse')}>{t('inventory.action.warehouse')}</Button>}
        {permissions.has(P.INVENTORY_STOCK_MANAGE) && permissions.has(P.MASTERDATA_MATERIAL_VIEW) && <>
          <Button icon={<ArrowUpOutlined />} onClick={() => setModal('OUT')}>{t('inventory.action.out')}</Button>
          <Button type="primary" icon={<ArrowDownOutlined />} onClick={() => setModal('IN')}>{t('inventory.action.in')}</Button>
          <Button onClick={() => setModal('transfer')}>{t('inventory.action.transfer')}</Button>
          <Button onClick={() => setModal('count')}>{t('inventory.action.count')}</Button>
          <Button onClick={() => setModal('opening')}>{t('inventory.action.opening')}</Button>
        </>}
      </Space>
    </div>
    <div className="nx-metrics">
      <div className="nx-stat">
        <div className="nx-stat-top">
          <span className="nx-stat-label">{t('inventory.stat.warehouses')}</span>
          <span className="nx-stat-icon" style={{ background: '#EFF4FF', color: '#2563EB' }}><BankOutlined /></span>
        </div>
        <div className="nx-stat-value num">{data?.warehouseCount ?? '—'}</div>
        <div className="nx-stat-sub">{t('inventory.stat.warehousesSub')}</div>
      </div>
      <div className="nx-stat">
        <div className="nx-stat-top">
          <span className="nx-stat-label">{t('inventory.stat.combinations')}</span>
          <span className="nx-stat-icon" style={{ background: '#F0F9FF', color: '#0891B2' }}><InboxOutlined /></span>
        </div>
        <div className="nx-stat-value num">{data?.balanceCount ?? '—'}</div>
        <div className="nx-stat-sub">{t('inventory.stat.combinationsSub')}</div>
      </div>
      <div className="nx-stat">
        <div className="nx-stat-top">
          <span className="nx-stat-label">{t('inventory.stat.transactions')}</span>
          <span className="nx-stat-icon" style={{ background: '#F3F4F6', color: '#475569' }}><SwapOutlined /></span>
        </div>
        <div className="nx-stat-value num">{data?.transactionCount ?? '—'}</div>
        <div className="nx-stat-sub">{t('inventory.stat.transactionsSub')}</div>
      </div>
      <div className="nx-stat">
        <div className="nx-stat-top">
          <span className="nx-stat-label">{t('inventory.stat.valuation')}</span>
          <span className="nx-stat-icon" style={{ background: '#ECFDF5', color: '#059669' }}><ArrowDownOutlined /></span>
        </div>
        <div className="nx-stat-value num" style={{ fontSize: 19, lineHeight: 1.35 }}>
          {data?.quantityByUnit.map(x => `${fmt(x.quantity)} ${x.unit}`).join(' / ') || '—'}
        </div>
        <div className="nx-stat-sub">{t('inventory.stat.lowStock', { n: data?.lowStockCount ?? 0 })}</div>
      </div>
    </div>
    <Card size="small" className="nx-table">
      <Tabs className="nx-subtabs" activeKey={tab} onChange={v => { setTab(v as Tab); setPage(1); setKeyword(''); }} items={[
        { key: 'balances', label: t('inventory.tab.balances') }, { key: 'transactions', label: t('inventory.tab.transactions') }, { key: 'counts', label: t('inventory.tab.counts') }, { key: 'batches', label: t('inventory.tab.batches') }, { key: 'trace', label: t('inventory.tab.trace') }, { key: 'valuation', label: t('inventory.tab.valuation') }, { key: 'warehouses', label: t('inventory.tab.warehouses') },
      ]} tabBarExtraContent={<Button icon={<ReloadOutlined />} type="text" aria-label={t('inventory.refresh')} onClick={() => qc.invalidateQueries({queryKey: ['inventory']})} />} />
      {tab !== 'transactions' && tab !== 'valuation' && tab !== 'trace' && tab !== 'counts' && <Input.Search key={tab} placeholder={t(`inventory.search.${tab === 'balances' ? 'balances' : tab === 'warehouses' ? 'warehouses' : 'batches'}`)} allowClear style={{ maxWidth: 300, marginBottom: 16 }} onSearch={v => { setPage(1); setKeyword(v.trim()); }} />}
      {(current?.error || summary.error || valuation.error) && <Alert type="error" message={(current?.error || summary.error || valuation.error)?.message} />}
      {tab === 'balances' && <Table<InventoryBalanceItem> {...common} dataSource={balances.data?.items} columns={[
        { title: t('inventory.column.warehouse'), dataIndex: 'warehouseName' }, { title: t('inventory.column.materialCode'), dataIndex: 'materialCode' }, { title: t('inventory.column.materialName'), dataIndex: 'materialName' },
        { title: t('inventory.column.unit'), dataIndex: 'uomCode' }, { title: t('inventory.column.qty'), dataIndex: 'qty', align: 'right', className: 'num', render: fmt },
        { title: t('inventory.column.reserved'), dataIndex: 'reservedQty', align: 'right', className: 'num', render: fmt }, { title: t('inventory.column.updatedAt'), dataIndex: 'updatedAt', render: (v: string) => time(v, locale) },
      ]} />}
      {tab === 'transactions' && <Table<InventoryTransactionItem> {...common} dataSource={tx.data?.items} columns={[
        { title: t('inventory.column.createdAt'), dataIndex: 'createdAt', render: (v: string) => time(v, locale) }, { title: t('inventory.column.warehouse'), dataIndex: 'warehouseName' },
        { title: t('inventory.column.material'), render: (_, r) => `${r.materialCode} · ${r.materialName}` }, { title: t('inventory.column.businessType'), dataIndex: 'businessType', render: (v: string) => t(`inventory.movement.${v}`) },
        { title: t('inventory.column.direction'), dataIndex: 'direction', render: v => <Tag bordered={false} color={v === 'IN' ? 'green' : 'blue'}>{t(`inventory.direction.${v}`)}</Tag> },
        { title: t('inventory.column.quantity'), dataIndex: 'quantity', align: 'right', render: fmt }, { title: t('inventory.column.unitCost'), dataIndex: 'unitCost', align: 'right', render: v => v ? fmt(v) : '—' },
        { title: t('inventory.column.businessDate'), dataIndex: 'businessDate' }, { title: t('common.remark'), dataIndex: 'remark', ellipsis: true },
      ]} />}
      {tab === 'batches' && <Table<InventoryBatchItem> {...common} dataSource={batches.data?.items} columns={[
        { title: t('inventory.column.warehouse'), dataIndex: 'warehouseName' }, { title: t('inventory.column.materialCode'), dataIndex: 'materialCode' }, { title: t('inventory.column.materialName'), dataIndex: 'materialName' },
        { title: t('inventory.column.batchNo'), dataIndex: 'batchNo' }, { title: t('inventory.column.expiryDate'), dataIndex: 'expiryDate', render: (v: string | null) => v || '—' },
        { title: t('inventory.column.balanceQty'), dataIndex: 'quantity', align: 'right', className: 'num', render: fmt }, { title: t('inventory.column.unit'), dataIndex: 'uomCode' },
        { title: t('inventory.column.updatedAt'), dataIndex: 'updatedAt', render: (v: string) => time(v, locale) },
      ]} />}
      {tab === 'valuation' && <>
        <Alert type="info" showIcon style={{ marginBottom: 12 }} message={t('inventory.valuation.total', { amount: valuation.data ? fmt(valuation.data.totalValue) : '—' })} />
        <Table<InventoryValuationItem> size="small" rowKey="id" loading={valuation.isFetching} dataSource={valuation.data?.items} pagination={false} scroll={{ x: 790 }}
          locale={{ emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={t('inventory.valuation.empty')} /> }}
          columns={[
            { title: t('inventory.column.warehouse'), dataIndex: 'warehouseName' }, { title: t('inventory.column.materialCode'), dataIndex: 'materialCode' }, { title: t('inventory.column.materialName'), dataIndex: 'materialName' },
            { title: t('inventory.column.quantity'), dataIndex: 'qty', align: 'right', className: 'num', render: fmt }, { title: t('inventory.column.unit'), dataIndex: 'uomCode' },
            { title: t('inventory.column.avgCost'), dataIndex: 'avgCost', align: 'right', className: 'num', render: fmt }, { title: t('inventory.column.value'), dataIndex: 'value', align: 'right', className: 'num', render: fmt },
          ]} />
      </>}
      {tab === 'trace' && <BatchTracePanel />}
      {tab === 'counts' && <StockCountsPanel />}
      {tab === 'warehouses' && <Table<WarehouseItem> {...common} dataSource={warehouses.data?.items} columns={[
        { title: t('inventory.column.warehouseCode'), dataIndex: 'warehouseCode' }, { title: t('inventory.column.warehouseName'), dataIndex: 'warehouseName' }, { title: t('inventory.column.address'), dataIndex: 'address', render: v => v || '—' },
        { title: t('inventory.column.manager'), dataIndex: 'managerName', render: v => v || '—' }, { title: t('inventory.column.status'), dataIndex: 'status', render: v => <Tag color={v === 'ACTIVE' ? 'green' : 'default'} bordered={false}>{t(`inventory.status.${v}`)}</Tag> },
      ]} />}
    </Card>
    {modal === 'warehouse' && <WarehouseModal close={() => setModal(null)} />}
    {modal === 'transfer' && <TransferModal onClose={() => setModal(null)} />}
    {modal === 'count' && <StockCountModal onClose={() => setModal(null)} />}
    {modal === 'opening' && <OpeningModal close={() => setModal(null)} />}
    {(modal === 'IN' || modal === 'OUT') && <MovementModal direction={modal} close={() => setModal(null)} />}
  </div>;
}

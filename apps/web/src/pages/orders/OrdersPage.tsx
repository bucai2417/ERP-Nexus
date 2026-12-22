import { EditOutlined, PlusOutlined, PrinterOutlined } from '@ant-design/icons';
import { PERMISSIONS } from '@nexus/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Alert, App, Button, Card, Descriptions, Drawer, Empty, Flex, Input, Modal, Popconfirm, Result,
  Select, Space, Spin, Table, Tag, Tooltip, Typography,
} from 'antd';
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { AttachmentsPanel } from '../../components/AttachmentsPanel';
import { ChangeLogPanel } from '../../components/ChangeLogPanel';
import { PrintModal } from '../../components/PrintModal';
import {
  ApiError, authApi, inventoryApi, purchaseApi, salesApi,
  type FulfillmentRecord, type PagedResult, type PurchaseOrderDetail, type PurchaseOrderListItem,
  type ReturnRecord, type SalesOrderDetail, type SalesOrderListItem,
} from '../../services/api';
import { statusToneStyle } from '../../theme';
import { CreateOrderModal, type OrderFormValues } from './CreateOrderModal';

const orderTypes = {
  sales: {
    title: '销售订单', api: salesApi, businessType: 'SALES_ORDER',
    partnerLabel: '客户', source: 'customers', partnerId: 'customerId',
    view: PERMISSIONS.SALES_ORDER_VIEW, create: PERMISSIONS.SALES_ORDER_CREATE,
    partnerView: PERMISSIONS.MASTERDATA_CUSTOMER_VIEW,
    fulfillLabel: '销售发货', fulfillPerm: PERMISSIONS.SALES_DELIVERY_MANAGE, returnLabel: '销售退货',
  },
  purchase: {
    title: '采购订单', api: purchaseApi, businessType: 'PURCHASE_ORDER',
    partnerLabel: '供应商', source: 'suppliers', partnerId: 'supplierId',
    view: PERMISSIONS.PURCHASE_ORDER_VIEW, create: PERMISSIONS.PURCHASE_ORDER_CREATE,
    partnerView: PERMISSIONS.MASTERDATA_SUPPLIER_VIEW,
    fulfillLabel: '采购收货', fulfillPerm: PERMISSIONS.PURCHASE_RECEIPT_MANAGE, returnLabel: '采购退货',
  },
} as const;

type OrderItem = SalesOrderListItem | PurchaseOrderListItem;
type OrderDetail = SalesOrderDetail | PurchaseOrderDetail;
type OrderLine = OrderDetail['lines'][number];
type Action = 'submit' | 'cancel' | 'complete';
const successText = { submit: '已提交审批', cancel: '订单已取消', complete: '订单已完成' };
const statuses = [
  { value: 'DRAFT', label: '草稿', tone: 'neutral' },
  { value: 'PENDING_APPROVAL', label: '审批中', tone: 'info' },
  { value: 'APPROVED', label: '已批准', tone: 'success' },
  { value: 'REJECTED', label: '已驳回', tone: 'danger' },
  { value: 'COMPLETED', label: '已完成', tone: 'success' },
  { value: 'CANCELLED', label: '已取消', tone: 'neutral' },
];
const orderSortFields = ['documentNo', 'businessDate', 'totalAmount', 'status', 'createdAt'] as const;

function statusTag(status: string) {
  const meta = statuses.find((item) => item.value === status);
  return <Tag bordered={false} style={{ margin: 0, ...statusToneStyle[meta?.tone ?? 'neutral'] }}>{meta?.label ?? status}</Tag>;
}

function partnerName(order: OrderItem) {
  return ('customerName' in order ? order.customerName : order.supplierName) || '—';
}

// 只分组整数部分，保留后端返回的全部有效小数位。
function decimalText(value: string) {
  const [whole, fraction = ''] = value.split('.');
  const decimals = fraction.replace(/0+$/, '');
  return whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',') + (decimals ? `.${decimals}` : '');
}

function errorText(error: unknown, fallback: string) {
  return error instanceof ApiError && error.status < 500 ? error.message : `${fallback}，请稍后重试`;
}

function toMicro(value: string) {
  const [whole, fraction = ''] = value.split('.');
  return BigInt(whole || '0') * 1000000n + BigInt((fraction + '000000').slice(0, 6));
}

function doneQty(line: OrderLine): string {
  return 'deliveredQty' in line ? line.deliveredQty : line.receivedQty;
}

function outstandingOf(line: OrderLine): string {
  const diff = toMicro(line.quantity) - toMicro(doneQty(line));
  if (diff <= 0n) return '0';
  const whole = diff / 1000000n;
  const fraction = (diff % 1000000n).toString().padStart(6, '0').replace(/0+$/, '');
  return `${whole}${fraction ? `.${fraction}` : ''}`;
}

function returnableMicro(line: OrderLine): bigint {
  const diff = toMicro(doneQty(line)) - toMicro(line.returnedQty ?? '0');
  return diff > 0n ? diff : 0n;
}

function microText(micro: bigint): string {
  if (micro <= 0n) return '0';
  const whole = micro / 1000000n;
  const fraction = (micro % 1000000n).toString().padStart(6, '0').replace(/0+$/, '');
  return `${whole}${fraction ? `.${fraction}` : ''}`;
}

function returnableOf(line: OrderLine): string {
  return microText(returnableMicro(line));
}

function hasReturnable(order: OrderDetail): boolean {
  return order.lines.some((line) => returnableMicro(line) > 0n);
}

function OrderDetails({ order, partnerLabel }: { order: OrderDetail; partnerLabel: string }) {
  return (
    <Flex vertical gap={16}>
      <Descriptions size="small" column={{ xs: 1, sm: 2 }} bordered>
        <Descriptions.Item label="订单号">{order.documentNo}</Descriptions.Item>
        <Descriptions.Item label="状态">{statusTag(order.status)}</Descriptions.Item>
        <Descriptions.Item label={partnerLabel}>{partnerName(order)}</Descriptions.Item>
        <Descriptions.Item label="业务日期">{order.businessDate}</Descriptions.Item>
        <Descriptions.Item label="未税金额"><span className="num">{decimalText(order.totalAmount)} {order.currency}</span></Descriptions.Item>
        <Descriptions.Item label="税额"><span className="num">{decimalText(order.taxAmount)} {order.currency}</span></Descriptions.Item>
        <Descriptions.Item label="订单备注" span={2}>{order.remark || '—'}</Descriptions.Item>
      </Descriptions>
      <Table<OrderLine>
        size="small" rowKey="id" pagination={false} dataSource={order.lines} scroll={{ x: 'max-content' }}
        columns={[
          { title: '行号', dataIndex: 'lineNo', width: 56 },
          { title: '物料', render: (_, line) => [line.materialCode, line.materialName].filter(Boolean).join(' ') || '—' },
          { title: '规格', dataIndex: 'spec', render: (v) => v || '—' },
          { title: '单位', dataIndex: 'uomCode', render: (v) => v || '—' },
          { title: '数量', dataIndex: 'quantity', align: 'right', className: 'num', render: decimalText },
          { title: '已发/已收', align: 'right', className: 'num', render: (_, line) => decimalText(doneQty(line) ?? '0') },
          { title: '已退', align: 'right', className: 'num', render: (_, line) => decimalText(line.returnedQty ?? '0') },
          { title: '未完成', align: 'right', className: 'num', render: (_, line) => decimalText(outstandingOf(line)) },
          { title: '单价', dataIndex: 'unitPrice', align: 'right', className: 'num', render: decimalText },
          { title: '税率', dataIndex: 'taxRate', align: 'right', className: 'num', render: decimalText },
          { title: '未税金额', dataIndex: 'amount', align: 'right', className: 'num', render: decimalText },
          { title: '税额', dataIndex: 'taxAmount', align: 'right', className: 'num', render: decimalText },
          { title: '行备注', dataIndex: 'remark', render: (v) => v || '—' },
        ]}
      />
    </Flex>
  );
}

function today() {
  return new Intl.DateTimeFormat('sv-SE').format(new Date());
}

function FulfillModal({
  kind,
  order,
  onClose,
}: {
  kind: 'sales' | 'purchase';
  order: OrderDetail;
  onClose: () => void;
}) {
  const { message } = App.useApp();
  const cache = useQueryClient();
  const isDelivery = kind === 'sales';
  const label = isDelivery ? '销售发货' : '采购收货';
  const config = orderTypes[kind];
  const warehouses = useQuery({
    queryKey: ['inventory', 'warehouses', 'fulfill'],
    queryFn: () => inventoryApi.warehouses({ page: 1, size: 100 }),
  });
  const activeWarehouses = (warehouses.data?.items ?? []).filter((w) => w.status === 'ACTIVE');
  const [warehouseId, setWarehouseId] = useState<string>();
  const [date, setDate] = useState(today());
  const [remark, setRemark] = useState('');
  const [quantities, setQuantities] = useState<Record<string, string>>(() =>
    Object.fromEntries(order.lines.map((line) => [line.id, outstandingOf(line) === '0' ? '' : outstandingOf(line)])),
  );
  const [batchNos, setBatchNos] = useState<Record<string, string>>({});
  const [expiries, setExpiries] = useState<Record<string, string>>({});

  const submit = useMutation({
    mutationFn: async (): Promise<{ delivery?: FulfillmentRecord; receipt?: FulfillmentRecord; orderStatus: string }> => {
      const lines = Object.entries(quantities)
        .map(([lineId, quantity]) => ({
          lineId,
          quantity: quantity.trim(),
          batchNo: (batchNos[lineId] ?? '').trim(),
          ...(isDelivery ? {} : { expiryDate: (expiries[lineId] ?? '').trim() }),
        }))
        .filter((l) => l.quantity !== '');
      if (!warehouseId) throw new Error('请选择仓库');
      if (!lines.length) throw new Error('请至少填写一行本次数量');
      if (lines.some((l) => !/^(?=.*[1-9])\d{1,14}(\.\d{1,6})?$/.test(l.quantity))) {
        throw new Error('数量须大于 0，最多 6 位小数');
      }
      const body: Record<string, unknown> = {
        warehouseId,
        remark,
        lines,
        ...(isDelivery ? { deliveryDate: date } : { receiptDate: date }),
      };
      return kind === 'sales' ? await salesApi.deliver(order.id, body) : await purchaseApi.receive(order.id, body);
    },
    onSuccess: async (result) => {
      const docNo = result.delivery?.documentNo ?? result.receipt?.documentNo ?? '';
      message.success(`${label} ${docNo} 已过账${result.orderStatus === 'COMPLETED' ? '，订单已完成' : ''}`);
      await Promise.all([
        cache.invalidateQueries({ queryKey: [kind] }),
        cache.invalidateQueries({ queryKey: ['inventory'] }),
        cache.invalidateQueries({ queryKey: ['overview'] }),
      ]);
      onClose();
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : err instanceof Error ? err.message : '操作失败'),
  });

  return (
    <Modal
      open
      title={`${label} · ${order.documentNo}`}
      width={760}
      okText={`确认${label}`}
      confirmLoading={submit.isPending}
      onOk={() => submit.mutate()}
      onCancel={onClose}
      maskClosable={false}
      destroyOnHidden
    >
      <Flex vertical gap={12}>
        <Typography.Text type="secondary">
          {isDelivery
            ? '确认后按所选仓库扣减可用库存（不能动用预留量），全部发完时订单自动变为已完成。'
            : '确认后按所选仓库增加库存并记录采购入库流水，全部收完时订单自动变为已完成。'}
        </Typography.Text>
        <Flex gap={10} wrap>
          <div style={{ width: 300 }}>
            <div style={{ fontSize: 13, marginBottom: 4 }}>仓库</div>
            <Select
              style={{ width: '100%' }}
              placeholder="选择仓库"
              value={warehouseId}
              onChange={setWarehouseId}
              loading={warehouses.isLoading}
              options={activeWarehouses.map((w) => ({ value: w.id, label: `${w.warehouseCode} · ${w.warehouseName}` }))}
            />
          </div>
          <div style={{ width: 170 }}>
            <div style={{ fontSize: 13, marginBottom: 4 }}>日期</div>
            <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          </div>
          <div style={{ flex: 1, minWidth: 180 }}>
            <div style={{ fontSize: 13, marginBottom: 4 }}>备注</div>
            <Input value={remark} maxLength={1000} onChange={(e) => setRemark(e.target.value)} placeholder="可选" />
          </div>
        </Flex>
        {!warehouses.isLoading && activeWarehouses.length === 0 && (
          <Alert type="warning" showIcon message="暂无可用的启用仓库，请先到库存管理新建仓库" />
        )}
        <Table<OrderLine>
          size="small"
          rowKey="id"
          pagination={false}
          dataSource={order.lines}
          columns={[
            { title: '物料', render: (_, line) => [line.materialCode, line.materialName].filter(Boolean).join(' ') || '—' },
            { title: '订购', dataIndex: 'quantity', align: 'right', className: 'num', render: decimalText },
            { title: isDelivery ? '已发' : '已收', align: 'right', className: 'num', render: (_, line) => decimalText(doneQty(line) ?? '0') },
            { title: '未完成', align: 'right', className: 'num', render: (_, line) => decimalText(outstandingOf(line)) },
            {
              title: `本次${isDelivery ? '发货' : '收货'}`,
              width: 150,
              render: (_, line) => (
                <Input
                  className="num"
                  inputMode="decimal"
                  disabled={outstandingOf(line) === '0'}
                  placeholder={outstandingOf(line) === '0' ? '已完成' : '数量'}
                  value={quantities[line.id] ?? ''}
                  onChange={(e) => setQuantities((prev) => ({ ...prev, [line.id]: e.target.value }))}
                />
              ),
            },
            {
              title: '批次号 / 序列号',
              width: 160,
              render: (_, line) => (
                <Input
                  maxLength={100}
                  disabled={outstandingOf(line) === '0'}
                  placeholder="批次物料必填"
                  value={batchNos[line.id] ?? ''}
                  onChange={(e) => setBatchNos((prev) => ({ ...prev, [line.id]: e.target.value }))}
                />
              ),
            },
            ...(isDelivery
              ? []
              : [
                  {
                    title: '有效期',
                    width: 150,
                    render: (_: unknown, line: OrderLine) => (
                      <Input
                        type="date"
                        disabled={outstandingOf(line) === '0'}
                        value={expiries[line.id] ?? ''}
                        onChange={(e) => setExpiries((prev) => ({ ...prev, [line.id]: e.target.value }))}
                      />
                    ),
                  },
                ]),
          ]}
        />
      </Flex>
    </Modal>
  );
}

function ReturnHistory({ kind, orderId }: { kind: 'sales' | 'purchase'; orderId: string }) {
  const records = useQuery<ReturnRecord[]>({
    queryKey: [kind, 'returns', orderId],
    queryFn: () => (kind === 'sales' ? salesApi.returns(orderId) : purchaseApi.returns(orderId)),
  });
  if (!records.data?.length) return null;
  return (
    <Flex vertical gap={8}>
      <Typography.Text strong>退货记录</Typography.Text>
      <Table<ReturnRecord>
        size="small"
        rowKey="id"
        pagination={false}
        dataSource={records.data}
        scroll={{ x: 'max-content' }}
        columns={[
          { title: '退货单号', dataIndex: 'documentNo' },
          { title: '退货日期', dataIndex: 'returnDate' },
          { title: '原因', dataIndex: 'reason', render: (v: string | null) => v || '—' },
          { title: '价税合计', dataIndex: 'totalAmount', align: 'right', className: 'num', render: decimalText },
          {
            title: '明细',
            render: (_: unknown, r: ReturnRecord) =>
              r.lines.map((l) => `${l.materialName ?? '物料'} × ${decimalText(l.quantity)}`).join('、'),
          },
        ]}
      />
    </Flex>
  );
}

function ReturnModal({
  kind,
  order,
  onClose,
}: {
  kind: 'sales' | 'purchase';
  order: OrderDetail;
  onClose: () => void;
}) {
  const { message } = App.useApp();
  const cache = useQueryClient();
  const isSales = kind === 'sales';
  const label = orderTypes[kind].returnLabel;
  const warehouses = useQuery({
    queryKey: ['inventory', 'warehouses', 'return'],
    queryFn: () => inventoryApi.warehouses({ page: 1, size: 100 }),
  });
  const activeWarehouses = (warehouses.data?.items ?? []).filter((w) => w.status === 'ACTIVE');
  const [warehouseId, setWarehouseId] = useState<string>();
  const [date, setDate] = useState(today());
  const [reason, setReason] = useState('');
  const [remark, setRemark] = useState('');
  const [quantities, setQuantities] = useState<Record<string, string>>({});
  const [batchNos, setBatchNos] = useState<Record<string, string>>({});

  const submit = useMutation({
    mutationFn: async (): Promise<ReturnRecord> => {
      const lines = Object.entries(quantities)
        .map(([lineId, quantity]) => ({
          lineId,
          quantity: quantity.trim(),
          batchNo: (batchNos[lineId] ?? '').trim(),
        }))
        .filter((l) => l.quantity !== '');
      if (!warehouseId) throw new Error('请选择仓库');
      if (!lines.length) throw new Error('请至少填写一行本次退货数量');
      if (lines.some((l) => !/^(?=.*[1-9])\d{1,14}(\.\d{1,6})?$/.test(l.quantity))) {
        throw new Error('数量须大于 0，最多 6 位小数');
      }
      for (const l of lines) {
        const line = order.lines.find((x) => x.id === l.lineId);
        if (line && toMicro(l.quantity) > returnableMicro(line)) throw new Error('退货数量不能超过可退数量');
      }
      const body = { warehouseId, returnDate: date, reason, remark, lines };
      return isSales ? await salesApi.createReturn(order.id, body) : await purchaseApi.createReturn(order.id, body);
    },
    onSuccess: async (ret) => {
      message.success(`${label} ${ret.documentNo} 已过账`);
      await Promise.all([
        cache.invalidateQueries({ queryKey: [kind] }),
        cache.invalidateQueries({ queryKey: ['inventory'] }),
        cache.invalidateQueries({ queryKey: ['overview'] }),
        cache.invalidateQueries({ queryKey: ['finance'] }),
      ]);
      onClose();
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : err instanceof Error ? err.message : '操作失败'),
  });

  return (
    <Modal
      open
      title={`${label} · ${order.documentNo}`}
      width={780}
      okText={`确认${label}`}
      confirmLoading={submit.isPending}
      onOk={() => submit.mutate()}
      onCancel={onClose}
      maskClosable={false}
      destroyOnHidden
    >
      <Flex vertical gap={12}>
        <Typography.Text type="secondary">
          {isSales
            ? '确认后按所选仓库回补库存并生成冲减收入/应收的红字凭证，退货数量不得超过已发未退数量。'
            : '确认后按所选仓库扣减库存并生成冲回应付/库存的红字凭证，退货数量不得超过已收未退数量。'}
        </Typography.Text>
        <Flex gap={10} wrap>
          <div style={{ width: 250 }}>
            <div style={{ fontSize: 13, marginBottom: 4 }}>仓库</div>
            <Select
              style={{ width: '100%' }}
              placeholder="选择仓库"
              value={warehouseId}
              onChange={setWarehouseId}
              loading={warehouses.isLoading}
              options={activeWarehouses.map((w) => ({ value: w.id, label: `${w.warehouseCode} · ${w.warehouseName}` }))}
            />
          </div>
          <div style={{ width: 150 }}>
            <div style={{ fontSize: 13, marginBottom: 4 }}>退货日期</div>
            <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          </div>
          <div style={{ flex: 1, minWidth: 160 }}>
            <div style={{ fontSize: 13, marginBottom: 4 }}>退货原因</div>
            <Input value={reason} maxLength={300} onChange={(e) => setReason(e.target.value)} placeholder="如：质量问题 / 型号不符" />
          </div>
        </Flex>
        <Input value={remark} maxLength={1000} onChange={(e) => setRemark(e.target.value)} placeholder="备注（可选）" />
        {!warehouses.isLoading && activeWarehouses.length === 0 && (
          <Alert type="warning" showIcon message="暂无可用的启用仓库，请先到库存管理新建仓库" />
        )}
        <Table<OrderLine>
          size="small"
          rowKey="id"
          pagination={false}
          dataSource={order.lines}
          columns={[
            { title: '物料', render: (_, line) => [line.materialCode, line.materialName].filter(Boolean).join(' ') || '—' },
            { title: isSales ? '已发' : '已收', align: 'right', className: 'num', render: (_, line) => decimalText(doneQty(line) ?? '0') },
            { title: '已退', align: 'right', className: 'num', render: (_, line) => decimalText(line.returnedQty ?? '0') },
            { title: '可退', align: 'right', className: 'num', render: (_, line) => decimalText(returnableOf(line)) },
            {
              title: '本次退货',
              width: 140,
              render: (_, line) => (
                <Input
                  className="num"
                  inputMode="decimal"
                  disabled={returnableMicro(line) === 0n}
                  placeholder={returnableMicro(line) === 0n ? '无可退数量' : '数量'}
                  value={quantities[line.id] ?? ''}
                  onChange={(e) => setQuantities((prev) => ({ ...prev, [line.id]: e.target.value }))}
                />
              ),
            },
            {
              title: '批次号 / 序列号',
              width: 160,
              render: (_, line) => (
                <Input
                  maxLength={100}
                  disabled={returnableMicro(line) === 0n}
                  placeholder="批次物料必填"
                  value={batchNos[line.id] ?? ''}
                  onChange={(e) => setBatchNos((prev) => ({ ...prev, [line.id]: e.target.value }))}
                />
              ),
            },
          ]}
        />
      </Flex>
    </Modal>
  );
}

export function OrdersPage({ kind }: { kind: keyof typeof orderTypes }) {
  const config = orderTypes[kind];
  const { title, partnerLabel, api } = config;
  const documentEntityType = (kind === 'sales' ? 'sales-order' : 'purchase-order') as 'sales-order' | 'purchase-order';
  const { message } = App.useApp();
  const cache = useQueryClient();
  const me = useQuery({ queryKey: ['me'], queryFn: authApi.me, retry: false });
  const permissions = new Set(me.data?.user.permissions);
  const canView = permissions.has(config.view);
  const canCreate = permissions.has(config.create);
  const canPick = permissions.has(config.partnerView) && permissions.has(PERMISSIONS.MASTERDATA_MATERIAL_VIEW);
  const canComplete = kind === 'sales' && permissions.has(PERMISSIONS.SALES_ORDER_APPROVE);
  const canFulfill = permissions.has(config.fulfillPerm);
  const [searchParams, setSearchParams] = useSearchParams();
  const pageParam = Number(searchParams.get('page'));
  const page = Number.isInteger(pageParam) && pageParam > 0 ? pageParam : 1;
  const keyword = searchParams.get('keyword') ?? '';
  const statusParam = searchParams.get('status');
  const status = statuses.some((item) => item.value === statusParam) ? statusParam! : undefined;
  const detailId = searchParams.get('detail') ?? '';
  const sortParam = searchParams.get('sort') ?? '';
  const sort = orderSortFields.includes(sortParam as (typeof orderSortFields)[number])
    ? sortParam as (typeof orderSortFields)[number] : 'createdAt';
  const sortOrder: 'asc' | 'desc' = searchParams.get('order') === 'asc' ? 'asc' : 'desc';
  const sortOrderFor = (field: (typeof orderSortFields)[number]): 'ascend' | 'descend' | null =>
    sort === field ? (sortOrder === 'asc' ? 'ascend' : 'descend') : null;
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const setQuery = (patch: Record<string, string | undefined>) => {
    setSelectedIds([]);
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      for (const [key, value] of Object.entries(patch)) {
        if (value === undefined || value === '') next.delete(key);
        else next.set(key, value);
      }
      return next;
    });
  };
  const setPage = (value: number) => setQuery({ page: value > 1 ? String(value) : undefined });
  const setDetailId = (value: string) => setQuery({ detail: value || undefined });
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<OrderDetail | null>(null);
  const [fulfillOrder, setFulfillOrder] = useState<OrderDetail | null>(null);
  const [returnOrder, setReturnOrder] = useState<OrderDetail | null>(null);
  const [printOpen, setPrintOpen] = useState(false);

  const filters = { page, size: 20, keyword, status, sort, order: sortOrder };
  const list = useQuery<PagedResult<OrderItem>>({
    queryKey: [kind, 'orders', filters],
    queryFn: () => api.orders(filters),
    enabled: canView,
    staleTime: 0,
  });
  const detail = useQuery<OrderDetail>({
    queryKey: [kind, 'order', detailId],
    queryFn: () => api.order(detailId),
    enabled: canView && !!detailId,
    staleTime: 0,
  });
  const refreshList = () => Promise.all([cache.invalidateQueries({ queryKey: [kind] }), cache.invalidateQueries({ queryKey: ['overview'] })]);
  const create = useMutation({
    mutationFn: ({ partner, lines, ...header }: OrderFormValues): Promise<OrderDetail> => api.createOrder({
      ...header,
      [config.partnerId]: partner.value,
      lines: lines.map(({ material, ...fields }) => ({ materialId: material.value, ...fields })),
    }),
    onSuccess: (order) => {
      message.success(`${title}已保存为草稿`);
      setCreating(false);
      setDetailId(order.id);
      return refreshList();
    },
    onError: (error) => message.error(errorText(error, '创建订单失败')),
  });
  const edit = useMutation({
    mutationFn: ({ order, values: { partner, lines, ...header } }: { order: OrderDetail; values: OrderFormValues }): Promise<OrderDetail> => api.updateOrder(order.id, {
      ...header,
      version: order.version,
      [config.partnerId]: partner.value,
      lines: lines.map(({ material, ...fields }) => ({ materialId: material.value, ...fields })),
    }),
    onSuccess: async (order) => {
      message.success(`${title}草稿已更新`);
      setEditing(null);
      cache.setQueryData([kind, 'order', order.id], order);
      await Promise.all([
        refreshList(),
        cache.invalidateQueries({ queryKey: ['changelog', documentEntityType, order.id] }),
      ]);
    },
    onError: (error) => message.error(errorText(error, '保存草稿失败')),
  });
  const update = useMutation({
    mutationFn: async ({ id, action }: { id: string; action: Action }) => {
      if (action === 'submit') return api.submitOrder(id);
      if (action === 'cancel') return api.cancelOrder(id);
      if (canComplete) return salesApi.completeOrder(id);
      throw new Error('无权完成订单');
    },
    onSuccess: async (order, { action }) => {
      message.success(successText[action]);
      cache.setQueryData([kind, 'order', order.id], order);
      if (status && page > 1 && list.data?.items.length === 1 && list.data.items[0].id === order.id) setPage(page - 1);
      await Promise.all([
        refreshList(),
        action === 'submit' && cache.invalidateQueries({ queryKey: ['workflow'] }),
      ]);
    },
    onError: (error) => message.error(errorText(error, '订单操作失败')),
  });
  const batch = useMutation({
    mutationFn: ({ ids, action }: { ids: string[]; action: 'submit' | 'cancel' }) => api.batchAction({ ids, action }),
    onSuccess: async (result, { action }) => {
      const actionLabel = action === 'submit' ? '提交审批' : '取消订单';
      if (result.failed === 0) message.success(`批量${actionLabel}成功 ${result.succeeded} 张`);
      else message.warning(`批量${actionLabel}：成功 ${result.succeeded} 张，失败 ${result.failed} 张（${result.items.filter((item) => !item.ok).slice(0, 2).map((item) => item.message).join('；')}）`);
      setSelectedIds([]);
      await Promise.all([
        refreshList(),
        action === 'submit' ? cache.invalidateQueries({ queryKey: ['workflow'] }) : Promise.resolve(),
      ]);
    },
    onError: (error) => message.error(errorText(error, '批量操作失败')),
  });

  if (me.isLoading) return <Spin />;
  if (!canView) return <Result status="403" title="无权限" subTitle={`当前账号没有${title}查看权限。`} />;

  function actions(order: OrderItem, inDrawer = false) {
    const { id, documentNo } = order;
    const busy = update.isPending || edit.isPending || batch.isPending;
    const pending = (action: Action) => update.isPending && update.variables?.id === id && update.variables.action === action;
    if (order.status === 'DRAFT' && canCreate) {
      return (
        <Space>
          {inDrawer && detail.data && (
            <Tooltip title={canPick ? undefined : `编辑订单需要${partnerLabel}和物料的查看权限`}>
              <Button icon={<EditOutlined />} disabled={busy || !canPick || detail.isFetching || detail.isError}
                onClick={() => setEditing(detail.data!)}>编辑草稿</Button>
            </Tooltip>
          )}
          <Button type={inDrawer ? 'primary' : 'link'} size={inDrawer ? 'middle' : 'small'}
            disabled={busy} loading={pending('submit')} onClick={() => update.mutate({ id, action: 'submit' })}>
            提交审批
          </Button>
          {inDrawer && (
            <Popconfirm title={`确认取消订单 ${documentNo}？`} okText="取消订单" cancelText="返回"
              onConfirm={() => update.mutate({ id, action: 'cancel' })}>
              <Button danger disabled={busy} loading={pending('cancel')}>取消订单</Button>
            </Popconfirm>
          )}
        </Space>
      );
    }
    if (inDrawer && order.status === 'APPROVED') {
      return (
        <Space wrap>
          {canFulfill && detail.data && (
            <Button type="primary" onClick={() => setFulfillOrder(detail.data)}>
              {config.fulfillLabel}
            </Button>
          )}
          {canFulfill && detail.data && hasReturnable(detail.data) && (
            <Button onClick={() => setReturnOrder(detail.data)}>{config.returnLabel}</Button>
          )}
          {canComplete && (
            <Popconfirm title={`确认完成订单 ${documentNo}？`} okText="完成订单" cancelText="返回"
              onConfirm={() => update.mutate({ id, action: 'complete' })}>
              <Button disabled={busy} loading={pending('complete')}>完成订单</Button>
            </Popconfirm>
          )}
        </Space>
      );
    }
    if (inDrawer && order.status === 'COMPLETED') {
      return canFulfill && detail.data && hasReturnable(detail.data) ? (
        <Space wrap>
          <Button onClick={() => setReturnOrder(detail.data)}>{config.returnLabel}</Button>
        </Space>
      ) : null;
    }
    return null;
  }

  return (
    <Flex vertical gap={16}>
      <div className="nx-heading" style={{ marginBottom: 0 }}>
        <div>
          <Typography.Title level={4} style={{ margin: 0 }}>{title}</Typography.Title>
          <Typography.Text type="secondary" style={{ fontSize: 13 }}>
            {kind === 'sales' ? '销售接单、工作流审批、发货出库、退货红冲与财务应收全链路管理' : '采购下单、工作流审批、收货入库、退货冲减与财务应付全链路管理'}
          </Typography.Text>
        </div>
        {canCreate && (
          <Tooltip title={canPick ? undefined : `新建订单需要${partnerLabel}和物料的查看权限`}>
            <Button type="primary" icon={<PlusOutlined />} disabled={!canPick || create.isPending} onClick={() => setCreating(true)}>
              新建{title}
            </Button>
          </Tooltip>
        )}
      </div>
      <Card size="small" className="nx-table">
        <Flex wrap gap={8} style={{ marginBottom: 12 }}>
          <Input.Search key={keyword} defaultValue={keyword} allowClear aria-label={`搜索订单号或${partnerLabel}`} placeholder={`搜索订单号 / ${partnerLabel}`}
            style={{ width: 280, maxWidth: '100%' }} onSearch={(v) => setQuery({ keyword: v.trim() || undefined, page: undefined })} />
          <Select allowClear aria-label="订单状态" placeholder="全部状态" style={{ width: 136 }}
            value={status} options={statuses} onChange={(v) => setQuery({ status: v ?? undefined, page: undefined })} />
          {selectedIds.length > 0 && (
            <Space wrap>
              <Typography.Text type="secondary">已选 {selectedIds.length} 张草稿</Typography.Text>
              <Button size="small" loading={batch.isPending && batch.variables?.action === 'submit'}
                onClick={() => batch.mutate({ ids: selectedIds, action: 'submit' })}>批量提交审批</Button>
              <Popconfirm title={`确认取消选中的 ${selectedIds.length} 张订单？`} okText="批量取消" cancelText="返回"
                onConfirm={() => batch.mutate({ ids: selectedIds, action: 'cancel' })}>
                <Button size="small" danger loading={batch.isPending && batch.variables?.action === 'cancel'}>批量取消</Button>
              </Popconfirm>
              <Button size="small" type="link" disabled={batch.isPending} onClick={() => setSelectedIds([])}>清空选择</Button>
            </Space>
          )}
        </Flex>
        {list.isError ? (
          <Alert type="error" showIcon message={errorText(list.error, '订单列表加载失败')}
            action={<Button size="small" loading={list.isFetching} onClick={() => void list.refetch()}>重试</Button>} />
        ) : (
          <Table<OrderItem>
            size="small" rowKey="id" loading={list.isFetching} dataSource={list.data?.items} scroll={{ x: 'max-content' }}
            rowSelection={canCreate ? {
              selectedRowKeys: selectedIds,
              onChange: (keys) => setSelectedIds(keys.map(String)),
              getCheckboxProps: (record) => ({ disabled: batch.isPending || record.status !== 'DRAFT' }),
            } : undefined}
            onChange={(_, __, sorter) => {
              const active = Array.isArray(sorter) ? sorter[0] : sorter;
              if (active?.order && active.columnKey) {
                setQuery({ sort: String(active.columnKey), order: active.order === 'ascend' ? 'asc' : 'desc', page: undefined });
              } else {
                setQuery({ sort: undefined, order: undefined, page: undefined });
              }
            }}
            locale={{ emptyText: (
              <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={keyword || status ? '未找到符合条件的订单' : `暂无${title}`}>
                {keyword || status
                  ? <Button size="small" onClick={() => setQuery({ keyword: undefined, status: undefined, page: undefined })}>清除筛选</Button>
                  : canCreate && canPick ? <Button size="small" type="primary" onClick={() => setCreating(true)}>新建{title}</Button> : null}
              </Empty>
            ) }}
            pagination={{ current: page, pageSize: filters.size, showSizeChanger: false, total: list.data?.total, onChange: setPage }}
            columns={[
              { title: '订单号', dataIndex: 'documentNo', key: 'documentNo', sorter: true, sortOrder: sortOrderFor('documentNo'), render: (v, row) => (
                <Button type="link" size="small" onClick={() => setDetailId(row.id)}>{v}</Button>
              ) },
              { title: partnerLabel, render: (_, row) => partnerName(row) },
              { title: '业务日期', dataIndex: 'businessDate', key: 'businessDate', sorter: true, sortOrder: sortOrderFor('businessDate') },
              { title: '币种', dataIndex: 'currency' },
              { title: '未税金额', dataIndex: 'totalAmount', key: 'totalAmount', sorter: true, sortOrder: sortOrderFor('totalAmount'), align: 'right', className: 'num', render: decimalText },
              { title: '状态', dataIndex: 'status', key: 'status', sorter: true, sortOrder: sortOrderFor('status'), render: statusTag },
              { title: '创建时间', dataIndex: 'createdAt', key: 'createdAt', sorter: true, sortOrder: sortOrderFor('createdAt'), render: (v) => new Date(v).toLocaleString('zh-CN', { hour12: false }) },
              { title: '操作', fixed: 'right', render: (_, row) => (
                <Space size={0}>
                  <Button type="link" size="small" onClick={() => setDetailId(row.id)}>查看</Button>
                  {actions(row)}
                </Space>
              ) },
            ]}
          />
        )}
      </Card>
      {creating && canCreate && canPick && (
        <CreateOrderModal title={title} partnerLabel={partnerLabel} source={config.source}
          saving={create.isPending} onSave={create.mutate} onClose={() => setCreating(false)} />
      )}
      {editing && canCreate && canPick && (
        <CreateOrderModal key={editing.id} title={title} partnerLabel={partnerLabel} source={config.source}
          documentNo={editing.documentNo} saving={edit.isPending}
          initialValues={{
            partner: {
              value: 'customerId' in editing ? editing.customerId : editing.supplierId,
              label: partnerName(editing),
            },
            businessDate: editing.businessDate,
            currency: editing.currency,
            remark: editing.remark ?? '',
            lines: editing.lines.map(({ materialId, materialCode, materialName, uomCode, quantity, unitPrice, taxRate, remark }) => ({
              material: { value: materialId, label: [materialCode, materialName, uomCode].filter(Boolean).join(' · ') || materialId },
              quantity, unitPrice, taxRate, remark: remark ?? '',
            })),
          }}
          onSave={(values) => edit.mutate({ order: editing, values })} onClose={() => setEditing(null)} />
      )}
      <Drawer
        open={!!detailId}
        title={`${title}详情`}
        width={940}
        onClose={() => setDetailId('')}
        destroyOnHidden
        extra={detail.data ? (
          <Button icon={<PrinterOutlined />} onClick={() => setPrintOpen(true)}>打印</Button>
        ) : undefined}
      >
        {detail.isError ? (
          <Alert type="error" showIcon message={errorText(detail.error, '订单详情加载失败')}
            action={<Button size="small" loading={detail.isFetching} onClick={() => void detail.refetch()}>重试</Button>} />
        ) : (
          <Spin spinning={detail.isFetching}>
            {detail.data && (
              <Flex vertical gap={16}>
                <OrderDetails order={detail.data} partnerLabel={partnerLabel} />
                <ReturnHistory kind={kind} orderId={detailId} />
                <ChangeLogPanel entityType={documentEntityType} entityId={detail.data.id} />
                <AttachmentsPanel entityType={documentEntityType} entityId={detail.data.id} />
                {detail.data.status === 'DRAFT' && canCreate && (
                  <Typography.Text type="secondary">
                    提交人不能自审。请在{permissions.has(PERMISSIONS.WORKFLOW_DEFINITION_MANAGE)
                      ? <Link to="/workflow">审批中心</Link> : '审批中心'}为{title}（{config.businessType}）指定其他审批人并发布流程。
                  </Typography.Text>
                )}
                {actions(detail.data, true)}
              </Flex>
            )}
          </Spin>
        )}
      </Drawer>
      {printOpen && detail.data && (
        <PrintModal entityType={documentEntityType} entityId={detail.data.id} onClose={() => setPrintOpen(false)} />
      )}
      {fulfillOrder && (
        <FulfillModal kind={kind} order={fulfillOrder} onClose={() => setFulfillOrder(null)} />
      )}
      {returnOrder && (
        <ReturnModal kind={kind} order={returnOrder} onClose={() => setReturnOrder(null)} />
      )}
    </Flex>
  );
}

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
import { useI18n } from '../../i18n';
import {
  ApiError, authApi, inventoryApi, purchaseApi, salesApi,
  type FulfillmentRecord, type PagedResult, type PurchaseOrderDetail, type PurchaseOrderListItem,
  type ReturnRecord, type SalesOrderDetail, type SalesOrderListItem,
} from '../../services/api';
import { statusToneStyle } from '../../theme';
import { CreateOrderModal, type OrderFormValues } from './CreateOrderModal';

const orderTypes = {
  sales: {
    api: salesApi, businessType: 'SALES_ORDER',
    source: 'customers', partnerId: 'customerId',
    view: PERMISSIONS.SALES_ORDER_VIEW, create: PERMISSIONS.SALES_ORDER_CREATE,
    partnerView: PERMISSIONS.MASTERDATA_CUSTOMER_VIEW,
    fulfillPerm: PERMISSIONS.SALES_DELIVERY_MANAGE,
  },
  purchase: {
    api: purchaseApi, businessType: 'PURCHASE_ORDER',
    source: 'suppliers', partnerId: 'supplierId',
    view: PERMISSIONS.PURCHASE_ORDER_VIEW, create: PERMISSIONS.PURCHASE_ORDER_CREATE,
    partnerView: PERMISSIONS.MASTERDATA_SUPPLIER_VIEW,
    fulfillPerm: PERMISSIONS.PURCHASE_RECEIPT_MANAGE,
  },
} as const;

type Translate = (key: string, params?: Record<string, string | number>) => string;

type OrderItem = SalesOrderListItem | PurchaseOrderListItem;
type OrderDetail = SalesOrderDetail | PurchaseOrderDetail;
type OrderLine = OrderDetail['lines'][number];
type Action = 'submit' | 'cancel' | 'complete';
const successKey = { submit: 'orders.success.submit', cancel: 'orders.success.cancel', complete: 'orders.success.complete' } as const;
const STATUS_CODES = ['DRAFT', 'PENDING_APPROVAL', 'APPROVED', 'REJECTED', 'COMPLETED', 'CANCELLED'] as const;
const STATUS_TONE: Record<string, string> = {
  DRAFT: 'neutral',
  PENDING_APPROVAL: 'info',
  APPROVED: 'success',
  REJECTED: 'danger',
  COMPLETED: 'success',
  CANCELLED: 'neutral',
};
const orderSortFields = ['documentNo', 'businessDate', 'totalAmount', 'status', 'createdAt'] as const;

function statusTag(status: string, t: Translate) {
  return <Tag bordered={false} style={{ margin: 0, ...statusToneStyle[STATUS_TONE[status] ?? 'neutral'] }}>{t(`orderStatus.${status}`)}</Tag>;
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

function errorText(error: unknown, fallback: string, t: Translate) {
  return error instanceof ApiError && error.status < 500 ? error.message : t('orders.retryLater', { text: fallback });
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

function OrderDetails({ order, partnerLabel, t }: { order: OrderDetail; partnerLabel: string; t: Translate }) {
  return (
    <Flex vertical gap={16}>
      <Descriptions size="small" column={{ xs: 1, sm: 2 }} bordered>
        <Descriptions.Item label={t('orders.detail.orderNo')}>{order.documentNo}</Descriptions.Item>
        <Descriptions.Item label={t('orders.detail.status')}>{statusTag(order.status, t)}</Descriptions.Item>
        <Descriptions.Item label={partnerLabel}>{partnerName(order)}</Descriptions.Item>
        <Descriptions.Item label={t('orders.detail.businessDate')}>{order.businessDate}</Descriptions.Item>
        <Descriptions.Item label={t('orders.detail.amount')}><span className="num">{decimalText(order.totalAmount)} {order.currency}</span></Descriptions.Item>
        <Descriptions.Item label={t('orders.detail.tax')}><span className="num">{decimalText(order.taxAmount)} {order.currency}</span></Descriptions.Item>
        <Descriptions.Item label={t('orders.detail.remark')} span={2}>{order.remark || '—'}</Descriptions.Item>
      </Descriptions>
      <Table<OrderLine>
        size="small" rowKey="id" pagination={false} dataSource={order.lines} scroll={{ x: 'max-content' }}
        columns={[
          { title: t('orders.line.lineNo'), dataIndex: 'lineNo', width: 56 },
          { title: t('orders.line.material'), render: (_, line) => [line.materialCode, line.materialName].filter(Boolean).join(' ') || '—' },
          { title: t('orders.line.spec'), dataIndex: 'spec', render: (v) => v || '—' },
          { title: t('orders.line.unit'), dataIndex: 'uomCode', render: (v) => v || '—' },
          { title: t('orders.line.quantity'), dataIndex: 'quantity', align: 'right', className: 'num', render: decimalText },
          { title: t('orders.line.done'), align: 'right', className: 'num', render: (_, line) => decimalText(doneQty(line) ?? '0') },
          { title: t('orders.line.returned'), align: 'right', className: 'num', render: (_, line) => decimalText(line.returnedQty ?? '0') },
          { title: t('orders.line.outstanding'), align: 'right', className: 'num', render: (_, line) => decimalText(outstandingOf(line)) },
          { title: t('orders.line.unitPrice'), dataIndex: 'unitPrice', align: 'right', className: 'num', render: decimalText },
          { title: t('orders.line.taxRate'), dataIndex: 'taxRate', align: 'right', className: 'num', render: decimalText },
          { title: t('orders.line.amount'), dataIndex: 'amount', align: 'right', className: 'num', render: decimalText },
          { title: t('orders.line.taxAmount'), dataIndex: 'taxAmount', align: 'right', className: 'num', render: decimalText },
          { title: t('orders.line.remark'), dataIndex: 'remark', render: (v) => v || '—' },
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
  const { t } = useI18n();
  const cache = useQueryClient();
  const isDelivery = kind === 'sales';
  const label = t(`orders.${kind}.fulfill`);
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
      if (!warehouseId) throw new Error(t('orders.fulfill.warehouseRequired'));
      if (!lines.length) throw new Error(t('orders.fulfill.noLines'));
      if (lines.some((l) => !/^(?=.*[1-9])\d{1,14}(\.\d{1,6})?$/.test(l.quantity))) {
        throw new Error(t('orders.fulfill.qtyPattern'));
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
      message.success(t(result.orderStatus === 'COMPLETED' ? 'orders.fulfill.successCompleted' : 'orders.fulfill.success', { label, no: docNo }));
      await Promise.all([
        cache.invalidateQueries({ queryKey: [kind] }),
        cache.invalidateQueries({ queryKey: ['inventory'] }),
        cache.invalidateQueries({ queryKey: ['overview'] }),
      ]);
      onClose();
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : err instanceof Error ? err.message : t('orders.fulfill.failed')),
  });

  return (
    <Modal
      open
      title={t('orders.fulfill.title', { label, no: order.documentNo })}
      width={760}
      okText={t('orders.fulfill.ok', { label })}
      confirmLoading={submit.isPending}
      onOk={() => submit.mutate()}
      onCancel={onClose}
      maskClosable={false}
      destroyOnHidden
    >
      <Flex vertical gap={12}>
        <Typography.Text type="secondary">
          {t(isDelivery ? 'orders.fulfill.noticeDelivery' : 'orders.fulfill.noticeReceipt')}
        </Typography.Text>
        <Flex gap={10} wrap>
          <div style={{ width: 300, maxWidth: '100%' }}>
            <div style={{ fontSize: 13, marginBottom: 4 }}>{t('orders.fulfill.warehouse')}</div>
            <Select
              style={{ width: '100%' }}
              placeholder={t('orders.fulfill.warehousePlaceholder')}
              value={warehouseId}
              onChange={setWarehouseId}
              loading={warehouses.isLoading}
              options={activeWarehouses.map((w) => ({ value: w.id, label: `${w.warehouseCode} · ${w.warehouseName}` }))}
            />
          </div>
          <div style={{ width: 170, maxWidth: '100%' }}>
            <div style={{ fontSize: 13, marginBottom: 4 }}>{t('orders.fulfill.date')}</div>
            <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          </div>
          <div style={{ flex: 1, minWidth: 140 }}>
            <div style={{ fontSize: 13, marginBottom: 4 }}>{t('common.remark')}</div>
            <Input value={remark} maxLength={1000} onChange={(e) => setRemark(e.target.value)} placeholder={t('orders.fulfill.optional')} />
          </div>
        </Flex>
        {!warehouses.isLoading && activeWarehouses.length === 0 && (
          <Alert type="warning" showIcon message={t('orders.fulfill.noWarehouse')} />
        )}
        <Table<OrderLine>
          size="small"
          rowKey="id"
          pagination={false}
          dataSource={order.lines}
          columns={[
            { title: t('orders.line.material'), render: (_, line) => [line.materialCode, line.materialName].filter(Boolean).join(' ') || '—' },
            { title: t('orders.fulfill.ordered'), dataIndex: 'quantity', align: 'right', className: 'num', render: decimalText },
            { title: t(isDelivery ? 'orders.fulfill.doneDelivery' : 'orders.fulfill.doneReceipt'), align: 'right', className: 'num', render: (_, line) => decimalText(doneQty(line) ?? '0') },
            { title: t('orders.line.outstanding'), align: 'right', className: 'num', render: (_, line) => decimalText(outstandingOf(line)) },
            {
              title: t('orders.fulfill.thisTime', { label }),
              width: 150,
              render: (_, line) => (
                <Input
                  className="num"
                  inputMode="decimal"
                  disabled={outstandingOf(line) === '0'}
                  placeholder={outstandingOf(line) === '0' ? t('orders.fulfill.completed') : t('orders.line.quantity')}
                  value={quantities[line.id] ?? ''}
                  onChange={(e) => setQuantities((prev) => ({ ...prev, [line.id]: e.target.value }))}
                />
              ),
            },
            {
              title: t('orders.fulfill.batchNo'),
              width: 160,
              render: (_, line) => (
                <Input
                  maxLength={100}
                  disabled={outstandingOf(line) === '0'}
                  placeholder={t('orders.fulfill.batchPlaceholder')}
                  value={batchNos[line.id] ?? ''}
                  onChange={(e) => setBatchNos((prev) => ({ ...prev, [line.id]: e.target.value }))}
                />
              ),
            },
            ...(isDelivery
              ? []
              : [
                  {
                    title: t('orders.fulfill.expiryDate'),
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
  const { t } = useI18n();
  const records = useQuery<ReturnRecord[]>({
    queryKey: [kind, 'returns', orderId],
    queryFn: () => (kind === 'sales' ? salesApi.returns(orderId) : purchaseApi.returns(orderId)),
  });
  if (!records.data?.length) return null;
  return (
    <Flex vertical gap={8}>
      <Typography.Text strong>{t('orders.return.history')}</Typography.Text>
      <Table<ReturnRecord>
        size="small"
        rowKey="id"
        pagination={false}
        dataSource={records.data}
        scroll={{ x: 'max-content' }}
        columns={[
          { title: t('orders.return.docNo'), dataIndex: 'documentNo' },
          { title: t('orders.return.returnDate'), dataIndex: 'returnDate' },
          { title: t('orders.return.reason'), dataIndex: 'reason', render: (v: string | null) => v || '—' },
          { title: t('orders.return.total'), dataIndex: 'totalAmount', align: 'right', className: 'num', render: decimalText },
          {
            title: t('orders.return.lines'),
            render: (_: unknown, r: ReturnRecord) =>
              r.lines.map((l) => `${l.materialName ?? t('orders.return.defaultMaterial')} × ${decimalText(l.quantity)}`).join('、'),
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
  const { t } = useI18n();
  const cache = useQueryClient();
  const isSales = kind === 'sales';
  const label = t(`orders.${kind}.return`);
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
      if (!warehouseId) throw new Error(t('orders.fulfill.warehouseRequired'));
      if (!lines.length) throw new Error(t('orders.return.noLines'));
      if (lines.some((l) => !/^(?=.*[1-9])\d{1,14}(\.\d{1,6})?$/.test(l.quantity))) {
        throw new Error(t('orders.fulfill.qtyPattern'));
      }
      for (const l of lines) {
        const line = order.lines.find((x) => x.id === l.lineId);
        if (line && toMicro(l.quantity) > returnableMicro(line)) throw new Error(t('orders.return.exceed'));
      }
      const body = { warehouseId, returnDate: date, reason, remark, lines };
      return isSales ? await salesApi.createReturn(order.id, body) : await purchaseApi.createReturn(order.id, body);
    },
    onSuccess: async (ret) => {
      message.success(t('orders.fulfill.success', { label, no: ret.documentNo }));
      await Promise.all([
        cache.invalidateQueries({ queryKey: [kind] }),
        cache.invalidateQueries({ queryKey: ['inventory'] }),
        cache.invalidateQueries({ queryKey: ['overview'] }),
        cache.invalidateQueries({ queryKey: ['finance'] }),
      ]);
      onClose();
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : err instanceof Error ? err.message : t('orders.fulfill.failed')),
  });

  return (
    <Modal
      open
      title={t('orders.fulfill.title', { label, no: order.documentNo })}
      width={780}
      okText={t('orders.fulfill.ok', { label })}
      confirmLoading={submit.isPending}
      onOk={() => submit.mutate()}
      onCancel={onClose}
      maskClosable={false}
      destroyOnHidden
    >
      <Flex vertical gap={12}>
        <Typography.Text type="secondary">
          {t(isSales ? 'orders.return.noticeSales' : 'orders.return.noticePurchase')}
        </Typography.Text>
        <Flex gap={10} wrap>
          <div style={{ width: 250 }}>
            <div style={{ fontSize: 13, marginBottom: 4 }}>{t('orders.fulfill.warehouse')}</div>
            <Select
              style={{ width: '100%' }}
              placeholder={t('orders.fulfill.warehousePlaceholder')}
              value={warehouseId}
              onChange={setWarehouseId}
              loading={warehouses.isLoading}
              options={activeWarehouses.map((w) => ({ value: w.id, label: `${w.warehouseCode} · ${w.warehouseName}` }))}
            />
          </div>
          <div style={{ width: 150 }}>
            <div style={{ fontSize: 13, marginBottom: 4 }}>{t('orders.return.returnDate')}</div>
            <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          </div>
          <div style={{ flex: 1, minWidth: 160 }}>
            <div style={{ fontSize: 13, marginBottom: 4 }}>{t('orders.return.reason')}</div>
            <Input value={reason} maxLength={300} onChange={(e) => setReason(e.target.value)} placeholder={t('orders.return.reasonPlaceholder')} />
          </div>
        </Flex>
        <Input value={remark} maxLength={1000} onChange={(e) => setRemark(e.target.value)} placeholder={t('orders.return.remarkPlaceholder')} />
        {!warehouses.isLoading && activeWarehouses.length === 0 && (
          <Alert type="warning" showIcon message={t('orders.fulfill.noWarehouse')} />
        )}
        <Table<OrderLine>
          size="small"
          rowKey="id"
          pagination={false}
          dataSource={order.lines}
          columns={[
            { title: t('orders.line.material'), render: (_, line) => [line.materialCode, line.materialName].filter(Boolean).join(' ') || '—' },
            { title: t(isSales ? 'orders.fulfill.doneDelivery' : 'orders.fulfill.doneReceipt'), align: 'right', className: 'num', render: (_, line) => decimalText(doneQty(line) ?? '0') },
            { title: t('orders.line.returned'), align: 'right', className: 'num', render: (_, line) => decimalText(line.returnedQty ?? '0') },
            { title: t('orders.return.returnable'), align: 'right', className: 'num', render: (_, line) => decimalText(returnableOf(line)) },
            {
              title: t('orders.return.thisReturn'),
              width: 140,
              render: (_, line) => (
                <Input
                  className="num"
                  inputMode="decimal"
                  disabled={returnableMicro(line) === 0n}
                  placeholder={returnableMicro(line) === 0n ? t('orders.return.noReturnable') : t('orders.line.quantity')}
                  value={quantities[line.id] ?? ''}
                  onChange={(e) => setQuantities((prev) => ({ ...prev, [line.id]: e.target.value }))}
                />
              ),
            },
            {
              title: t('orders.fulfill.batchNo'),
              width: 160,
              render: (_, line) => (
                <Input
                  maxLength={100}
                  disabled={returnableMicro(line) === 0n}
                  placeholder={t('orders.fulfill.batchPlaceholder')}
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
  const { t, locale } = useI18n();
  const { api } = config;
  const title = t(`orders.${kind}.title`);
  const label = t(`orders.${kind}.label`);
  const partnerLabel = t(`orders.${kind}.partner`);
  const fulfillLabel = t(`orders.${kind}.fulfill`);
  const returnLabel = t(`orders.${kind}.return`);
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
  const status = STATUS_CODES.some((value) => value === statusParam) ? statusParam! : undefined;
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
  const statusOptions = STATUS_CODES.map((value) => ({ value, label: t(`orderStatus.${value}`) }));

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
      message.success(t(`orders.${kind}.created`));
      setCreating(false);
      setDetailId(order.id);
      return refreshList();
    },
    onError: (error) => message.error(errorText(error, t('orders.create.createFailed'), t)),
  });
  const edit = useMutation({
    mutationFn: ({ order, values: { partner, lines, ...header } }: { order: OrderDetail; values: OrderFormValues }): Promise<OrderDetail> => api.updateOrder(order.id, {
      ...header,
      version: order.version,
      [config.partnerId]: partner.value,
      lines: lines.map(({ material, ...fields }) => ({ materialId: material.value, ...fields })),
    }),
    onSuccess: async (order) => {
      message.success(t(`orders.${kind}.updated`));
      setEditing(null);
      cache.setQueryData([kind, 'order', order.id], order);
      await Promise.all([
        refreshList(),
        cache.invalidateQueries({ queryKey: ['changelog', documentEntityType, order.id] }),
      ]);
    },
    onError: (error) => message.error(errorText(error, t('orders.create.updateFailed'), t)),
  });
  const update = useMutation({
    mutationFn: async ({ id, action }: { id: string; action: Action }) => {
      if (action === 'submit') return api.submitOrder(id);
      if (action === 'cancel') return api.cancelOrder(id);
      if (canComplete) return salesApi.completeOrder(id);
      throw new Error(t('orders.action.noCompletePerm'));
    },
    onSuccess: async (order, { action }) => {
      message.success(t(successKey[action]));
      cache.setQueryData([kind, 'order', order.id], order);
      if (status && page > 1 && list.data?.items.length === 1 && list.data.items[0].id === order.id) setPage(page - 1);
      await Promise.all([
        refreshList(),
        action === 'submit' && cache.invalidateQueries({ queryKey: ['workflow'] }),
      ]);
    },
    onError: (error) => message.error(errorText(error, t('orders.create.actionFailed'), t)),
  });
  const batch = useMutation({
    mutationFn: ({ ids, action }: { ids: string[]; action: 'submit' | 'cancel' }) => api.batchAction({ ids, action }),
    onSuccess: async (result, { action }) => {
      const actionLabel = action === 'submit' ? t('orders.create.batchSubmitLabel') : t('orders.create.batchCancelLabel');
      if (result.failed === 0) message.success(t('orders.create.batchSuccess', { label: actionLabel, n: result.succeeded }));
      else message.warning(t('orders.create.batchPartial', {
        label: actionLabel,
        ok: result.succeeded,
        fail: result.failed,
        messages: result.items.filter((item) => !item.ok).slice(0, 2).map((item) => item.message).join('；'),
      }));
      setSelectedIds([]);
      await Promise.all([
        refreshList(),
        action === 'submit' ? cache.invalidateQueries({ queryKey: ['workflow'] }) : Promise.resolve(),
      ]);
    },
    onError: (error) => message.error(errorText(error, t('orders.create.batchFailed'), t)),
  });

  if (me.isLoading) return <Spin />;
  if (!canView) return <Result status="403" title={t('orders.noPermission')} subTitle={t(`orders.${kind}.noPermissionSub`)} />;

  function actions(order: OrderItem, inDrawer = false) {
    const { id, documentNo } = order;
    const busy = update.isPending || edit.isPending || batch.isPending;
    const pending = (action: Action) => update.isPending && update.variables?.id === id && update.variables.action === action;
    if (order.status === 'DRAFT' && canCreate) {
      return (
        <Space>
          {inDrawer && detail.data && (
            <Tooltip title={canPick ? undefined : t('orders.action.editNeedPerm', { partner: partnerLabel })}>
              <Button icon={<EditOutlined />} disabled={busy || !canPick || detail.isFetching || detail.isError}
                onClick={() => setEditing(detail.data!)}>{t('orders.action.editDraft')}</Button>
            </Tooltip>
          )}
          <Button type={inDrawer ? 'primary' : 'link'} size={inDrawer ? 'middle' : 'small'}
            disabled={busy} loading={pending('submit')} onClick={() => update.mutate({ id, action: 'submit' })}>
            {t('orders.action.submit')}
          </Button>
          {inDrawer && (
            <Popconfirm title={t('orders.action.cancelConfirm', { no: documentNo })} okText={t('orders.action.cancel')} cancelText={t('common.back')}
              onConfirm={() => update.mutate({ id, action: 'cancel' })}>
              <Button danger disabled={busy} loading={pending('cancel')}>{t('orders.action.cancel')}</Button>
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
              {fulfillLabel}
            </Button>
          )}
          {canFulfill && detail.data && hasReturnable(detail.data) && (
            <Button onClick={() => setReturnOrder(detail.data)}>{returnLabel}</Button>
          )}
          {canComplete && (
            <Popconfirm title={t('orders.action.completeConfirm', { no: documentNo })} okText={t('orders.action.complete')} cancelText={t('common.back')}
              onConfirm={() => update.mutate({ id, action: 'complete' })}>
              <Button disabled={busy} loading={pending('complete')}>{t('orders.action.complete')}</Button>
            </Popconfirm>
          )}
        </Space>
      );
    }
    if (inDrawer && order.status === 'COMPLETED') {
      return canFulfill && detail.data && hasReturnable(detail.data) ? (
        <Space wrap>
          <Button onClick={() => setReturnOrder(detail.data)}>{returnLabel}</Button>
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
            {t(`orders.${kind}.subtitle`)}
          </Typography.Text>
        </div>
        {canCreate && (
          <Tooltip title={canPick ? undefined : t('orders.create.newNeedPerm', { partner: partnerLabel })}>
            <Button type="primary" icon={<PlusOutlined />} disabled={!canPick || create.isPending} onClick={() => setCreating(true)}>
              {t(`orders.${kind}.newButton`)}
            </Button>
          </Tooltip>
        )}
      </div>
      <Card size="small" className="nx-table">
        <Flex wrap gap={8} style={{ marginBottom: 12 }}>
          <Input.Search key={keyword} defaultValue={keyword} allowClear aria-label={t('orders.list.searchAria', { partner: partnerLabel })} placeholder={t('orders.list.search', { partner: partnerLabel })}
            style={{ width: 280, maxWidth: '100%' }} onSearch={(v) => setQuery({ keyword: v.trim() || undefined, page: undefined })} />
          <Select allowClear aria-label={t('orders.list.statusAria')} placeholder={t('orders.list.allStatus')} style={{ width: 136 }}
            value={status} options={statusOptions} onChange={(v) => setQuery({ status: v ?? undefined, page: undefined })} />
          {selectedIds.length > 0 && (
            <Space wrap>
              <Typography.Text type="secondary">{t('orders.list.selected', { n: selectedIds.length })}</Typography.Text>
              <Button size="small" loading={batch.isPending && batch.variables?.action === 'submit'}
                onClick={() => batch.mutate({ ids: selectedIds, action: 'submit' })}>{t('orders.list.batchSubmit')}</Button>
              <Popconfirm title={t('orders.list.batchCancelConfirm', { n: selectedIds.length })} okText={t('orders.list.batchCancel')} cancelText={t('common.back')}
                onConfirm={() => batch.mutate({ ids: selectedIds, action: 'cancel' })}>
                <Button size="small" danger loading={batch.isPending && batch.variables?.action === 'cancel'}>{t('orders.list.batchCancel')}</Button>
              </Popconfirm>
              <Button size="small" type="link" disabled={batch.isPending} onClick={() => setSelectedIds([])}>{t('orders.list.clearSelection')}</Button>
            </Space>
          )}
        </Flex>
        {list.isError ? (
          <Alert type="error" showIcon message={errorText(list.error, t('orders.list.loadFailed'), t)}
            action={<Button size="small" loading={list.isFetching} onClick={() => void list.refetch()}>{t('orders.list.retry')}</Button>} />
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
              <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={keyword || status ? t('orders.list.notFound') : t(`orders.${kind}.empty`)}>
                {keyword || status
                  ? <Button size="small" onClick={() => setQuery({ keyword: undefined, status: undefined, page: undefined })}>{t('orders.list.clearFilter')}</Button>
                  : canCreate && canPick ? <Button size="small" type="primary" onClick={() => setCreating(true)}>{t(`orders.${kind}.newButton`)}</Button> : null}
              </Empty>
            ) }}
            pagination={{ current: page, pageSize: filters.size, showSizeChanger: false, total: list.data?.total, onChange: setPage }}
            columns={[
              { title: t('orders.list.columnOrderNo'), dataIndex: 'documentNo', key: 'documentNo', sorter: true, sortOrder: sortOrderFor('documentNo'), render: (v, row) => (
                <Button type="link" size="small" onClick={() => setDetailId(row.id)}>{v}</Button>
              ) },
              { title: partnerLabel, render: (_, row) => partnerName(row) },
              { title: t('orders.detail.businessDate'), dataIndex: 'businessDate', key: 'businessDate', sorter: true, sortOrder: sortOrderFor('businessDate') },
              { title: t('orders.list.columnCurrency'), dataIndex: 'currency' },
              { title: t('orders.list.columnAmount'), dataIndex: 'totalAmount', key: 'totalAmount', sorter: true, sortOrder: sortOrderFor('totalAmount'), align: 'right', className: 'num', render: decimalText },
              { title: t('orders.list.columnStatus'), dataIndex: 'status', key: 'status', sorter: true, sortOrder: sortOrderFor('status'), render: (v: string) => statusTag(v, t) },
              { title: t('orders.list.columnCreatedAt'), dataIndex: 'createdAt', key: 'createdAt', sorter: true, sortOrder: sortOrderFor('createdAt'), render: (v) => new Date(v).toLocaleString(locale, { hour12: false }) },
              { title: t('common.actions'), fixed: 'right', render: (_, row) => (
                <Space size={0}>
                  <Button type="link" size="small" onClick={() => setDetailId(row.id)}>{t('orders.list.view')}</Button>
                  {actions(row)}
                </Space>
              ) },
            ]}
          />
        )}
      </Card>
      {creating && canCreate && canPick && (
        <CreateOrderModal title={label} partnerLabel={partnerLabel} source={config.source}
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
        title={t(`orders.${kind}.detailTitle`)}
        width={940}
        onClose={() => setDetailId('')}
        destroyOnHidden
        extra={detail.data ? (
          <Button icon={<PrinterOutlined />} onClick={() => setPrintOpen(true)}>{t('orders.drawer.print')}</Button>
        ) : undefined}
      >
        {detail.isError ? (
          <Alert type="error" showIcon message={errorText(detail.error, t('orders.drawer.detailFailed'), t)}
            action={<Button size="small" loading={detail.isFetching} onClick={() => void detail.refetch()}>{t('orders.list.retry')}</Button>} />
        ) : (
          <Spin spinning={detail.isFetching}>
            {detail.data && (
              <Flex vertical gap={16}>
                <OrderDetails order={detail.data} partnerLabel={partnerLabel} t={t} />
                <ReturnHistory kind={kind} orderId={detailId} />
                <ChangeLogPanel entityType={documentEntityType} entityId={detail.data.id} />
                <AttachmentsPanel entityType={documentEntityType} entityId={detail.data.id} />
                {detail.data.status === 'DRAFT' && canCreate && (
                  <Typography.Text type="secondary">
                    {t('orders.drawer.approvalBefore')}{permissions.has(PERMISSIONS.WORKFLOW_DEFINITION_MANAGE)
                      ? <Link to="/workflow">{t('orders.drawer.approvalLink')}</Link> : t('orders.drawer.approvalLink')}
                    {t('orders.drawer.approvalAfter', { title: label, type: config.businessType })}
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

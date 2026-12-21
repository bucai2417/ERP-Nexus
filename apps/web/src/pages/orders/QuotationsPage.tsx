import { EditOutlined, PlusOutlined } from '@ant-design/icons';
import { PERMISSIONS } from '@nexus/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Alert, App, Button, Card, Descriptions, Drawer, Empty, Flex, Input, Popconfirm, Result,
  Select, Space, Spin, Table, Tag, Tooltip, Typography,
} from 'antd';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ApiError, authApi, salesApi,
  type PagedResult, type QuotationDetail, type QuotationListItem,
} from '../../services/api';
import { statusToneStyle } from '../../theme';
import { CreateOrderModal, type OrderFormValues } from './CreateOrderModal';

const statuses = [
  { value: 'DRAFT', label: '草稿', tone: 'neutral' },
  { value: 'SENT', label: '已发送', tone: 'info' },
  { value: 'ACCEPTED', label: '已接受', tone: 'success' },
  { value: 'REJECTED', label: '已拒绝', tone: 'danger' },
  { value: 'CANCELLED', label: '已取消', tone: 'neutral' },
];

function statusTag(status: string) {
  const meta = statuses.find((item) => item.value === status);
  return <Tag bordered={false} style={{ margin: 0, ...statusToneStyle[meta?.tone ?? 'neutral'] }}>{meta?.label ?? status}</Tag>;
}

function decimalText(value: string) {
  const [whole, fraction = ''] = value.split('.');
  const decimals = fraction.replace(/0+$/, '');
  return whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',') + (decimals ? `.${decimals}` : '');
}

function errorText(error: unknown, fallback: string) {
  return error instanceof ApiError && error.status < 500 ? error.message : `${fallback}，请稍后重试`;
}

export function QuotationsPage() {
  const { message } = App.useApp();
  const cache = useQueryClient();
  const me = useQuery({ queryKey: ['me'], queryFn: authApi.me, retry: false });
  const permissions = new Set(me.data?.user.permissions);
  const canView = permissions.has(PERMISSIONS.SALES_ORDER_VIEW);
  const canManage = permissions.has(PERMISSIONS.SALES_ORDER_CREATE);
  const canPick = permissions.has(PERMISSIONS.MASTERDATA_CUSTOMER_VIEW) && permissions.has(PERMISSIONS.MASTERDATA_MATERIAL_VIEW);
  const [page, setPage] = useState(1);
  const [keyword, setKeyword] = useState('');
  const [status, setStatus] = useState<string>();
  const [detailId, setDetailId] = useState('');
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<QuotationDetail | null>(null);

  const filters = { page, size: 20, keyword, status };
  const list = useQuery<PagedResult<QuotationListItem>>({
    queryKey: ['sales', 'quotations', filters],
    queryFn: () => salesApi.quotations(filters),
    enabled: canView,
    staleTime: 0,
  });
  const detail = useQuery<QuotationDetail>({
    queryKey: ['sales', 'quotation', detailId],
    queryFn: () => salesApi.quotation(detailId),
    enabled: canView && !!detailId,
    staleTime: 0,
  });
  const refresh = () => Promise.all([
    cache.invalidateQueries({ queryKey: ['sales', 'quotations'] }),
    cache.invalidateQueries({ queryKey: ['overview'] }),
  ]);
  const create = useMutation({
    mutationFn: ({ partner, lines, ...header }: OrderFormValues): Promise<QuotationDetail> => salesApi.createQuotation({
      ...header,
      customerId: partner.value,
      lines: lines.map(({ material, ...fields }) => ({ materialId: material.value, ...fields })),
    }),
    onSuccess: (quote) => {
      message.success('报价单已保存为草稿');
      setCreating(false);
      setDetailId(quote.id);
      return refresh();
    },
    onError: (error) => message.error(errorText(error, '创建报价单失败')),
  });
  const edit = useMutation({
    mutationFn: ({ quote, values: { partner, lines, ...header } }: { quote: QuotationDetail; values: OrderFormValues }): Promise<QuotationDetail> =>
      salesApi.updateQuotation(quote.id, {
        ...header,
        version: quote.version,
        customerId: partner.value,
        lines: lines.map(({ material, ...fields }) => ({ materialId: material.value, ...fields })),
      }),
    onSuccess: async (quote) => {
      message.success('报价单草稿已更新');
      setEditing(null);
      cache.setQueryData(['sales', 'quotation', quote.id], quote);
      await refresh();
    },
    onError: (error) => message.error(errorText(error, '保存报价单失败')),
  });
  const action = useMutation({
    mutationFn: ({ id, act }: { id: string; act: 'send' | 'accept' | 'cancel' }): Promise<QuotationDetail> =>
      act === 'send' ? salesApi.sendQuotation(id) : act === 'accept' ? salesApi.acceptQuotation(id) : salesApi.cancelQuotation(id),
    onSuccess: async (quote, { act }) => {
      if (act === 'send') message.success('报价单已标记为已发送');
      else if (act === 'cancel') message.success('报价单已取消');
      else message.success(quote.convertedOrderNo ? `已生成销售订单草稿 ${quote.convertedOrderNo}` : '已生成销售订单草稿');
      cache.setQueryData(['sales', 'quotation', quote.id], quote);
      await Promise.all([
        refresh(),
        act === 'accept' ? cache.invalidateQueries({ queryKey: ['sales', 'orders'] }) : Promise.resolve(),
      ]);
    },
    onError: (error) => message.error(errorText(error, '报价单操作失败')),
  });

  if (me.isLoading) return <Spin />;
  if (!canView) return <Result status="403" title="无权限" subTitle="当前账号没有销售报价单查看权限。" />;

  function actions(quote: QuotationListItem, inDrawer = false) {
    const busy = action.isPending || edit.isPending;
    const pending = (act: 'send' | 'accept' | 'cancel') =>
      action.isPending && action.variables?.id === quote.id && action.variables.act === act;
    const acceptButton = (
      <Popconfirm title={`确认将报价单 ${quote.quotationNo} 转为销售订单草稿？`} okText="转销售订单" cancelText="返回"
        onConfirm={() => action.mutate({ id: quote.id, act: 'accept' })}>
        <Button type={inDrawer ? 'primary' : 'link'} size={inDrawer ? 'middle' : 'small'} disabled={busy} loading={pending('accept')}>
          转销售订单
        </Button>
      </Popconfirm>
    );
    const cancelButton = inDrawer && (
      <Popconfirm title={`确认取消报价单 ${quote.quotationNo}？`} okText="取消报价单" cancelText="返回"
        onConfirm={() => action.mutate({ id: quote.id, act: 'cancel' })}>
        <Button danger disabled={busy} loading={pending('cancel')}>取消报价单</Button>
      </Popconfirm>
    );
    if (!canManage) return null;
    if (quote.status === 'DRAFT') {
      return (
        <Space wrap size={inDrawer ? undefined : 0}>
          {inDrawer && detail.data && (
            <Tooltip title={canPick ? undefined : '编辑报价单需要客户和物料的查看权限'}>
              <Button icon={<EditOutlined />} disabled={busy || !canPick} onClick={() => setEditing(detail.data!)}>编辑草稿</Button>
            </Tooltip>
          )}
          <Button type={inDrawer ? 'default' : 'link'} size={inDrawer ? 'middle' : 'small'} disabled={busy}
            loading={pending('send')} onClick={() => action.mutate({ id: quote.id, act: 'send' })}>发送</Button>
          {acceptButton}
          {cancelButton}
        </Space>
      );
    }
    if (quote.status === 'SENT') {
      return <Space wrap>{acceptButton}{cancelButton}</Space>;
    }
    return null;
  }

  return (
    <Flex vertical gap={16}>
      <Flex align="center" justify="space-between" wrap gap={8}>
        <Typography.Title level={4} style={{ margin: 0 }}>销售报价单</Typography.Title>
        {canManage && (
          <Tooltip title={canPick ? undefined : '新建报价单需要客户和物料的查看权限'}>
            <Button type="primary" icon={<PlusOutlined />} disabled={!canPick || create.isPending} onClick={() => setCreating(true)}>
              新建报价单
            </Button>
          </Tooltip>
        )}
      </Flex>
      <Card size="small">
        <Flex wrap gap={8} style={{ marginBottom: 12 }}>
          <Input.Search allowClear aria-label="搜索报价单号或客户" placeholder="搜索报价单号 / 客户" style={{ width: 280, maxWidth: '100%' }}
            onSearch={(v) => { setPage(1); setKeyword(v.trim()); }} />
          <Select allowClear aria-label="报价单状态" placeholder="全部状态" style={{ width: 136 }}
            value={status} options={statuses} onChange={(v) => { setPage(1); setStatus(v); }} />
        </Flex>
        {list.isError ? (
          <Alert type="error" showIcon message={errorText(list.error, '报价单列表加载失败')}
            action={<Button size="small" loading={list.isFetching} onClick={() => void list.refetch()}>重试</Button>} />
        ) : (
          <Table<QuotationListItem>
            size="small" rowKey="id" loading={list.isFetching} dataSource={list.data?.items} scroll={{ x: 'max-content' }}
            locale={{ emptyText: (
              <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={keyword || status ? '未找到符合条件的报价单' : '暂无销售报价单'}>
                {keyword || status
                  ? <Button size="small" onClick={() => { setKeyword(''); setStatus(undefined); setPage(1); }}>清除筛选</Button>
                  : canManage && canPick ? <Button size="small" type="primary" onClick={() => setCreating(true)}>新建报价单</Button> : null}
              </Empty>
            ) }}
            pagination={{ current: page, pageSize: filters.size, showSizeChanger: false, total: list.data?.total, onChange: setPage }}
            columns={[
              { title: '报价单号', dataIndex: 'quotationNo', render: (v, row) => (
                <Button type="link" size="small" onClick={() => setDetailId(row.id)}>{v}</Button>
              ) },
              { title: '客户', render: (_, row) => row.customerName || '—' },
              { title: '报价日期', dataIndex: 'businessDate' },
              { title: '有效期', dataIndex: 'validUntil', render: (v) => v || '—' },
              { title: '币种', dataIndex: 'currency' },
              { title: '未税金额', dataIndex: 'totalAmount', align: 'right', className: 'num', render: decimalText },
              { title: '状态', dataIndex: 'status', render: statusTag },
              { title: '创建时间', dataIndex: 'createdAt', render: (v) => new Date(v).toLocaleString('zh-CN', { hour12: false }) },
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
      {creating && canManage && canPick && (
        <CreateOrderModal title="销售报价单" partnerLabel="客户" source="customers"
          saving={create.isPending} onSave={create.mutate} onClose={() => setCreating(false)} />
      )}
      {editing && canManage && canPick && (
        <CreateOrderModal key={editing.id} title="销售报价单" partnerLabel="客户" source="customers"
          documentNo={editing.quotationNo} saving={edit.isPending}
          initialValues={{
            partner: { value: editing.customerId, label: editing.customerName || editing.customerId },
            businessDate: editing.businessDate,
            currency: editing.currency,
            remark: editing.remark ?? '',
            lines: editing.lines.map(({ materialId, materialCode, materialName, uomCode, quantity, unitPrice, taxRate, remark }) => ({
              material: { value: materialId, label: [materialCode, materialName, uomCode].filter(Boolean).join(' · ') || materialId },
              quantity, unitPrice, taxRate, remark: remark ?? '',
            })),
          }}
          onSave={(values) => edit.mutate({ quote: editing, values })} onClose={() => setEditing(null)} />
      )}
      <Drawer open={!!detailId} title="销售报价单详情" width={940} onClose={() => setDetailId('')} destroyOnHidden>
        {detail.isError ? (
          <Alert type="error" showIcon message={errorText(detail.error, '报价单详情加载失败')}
            action={<Button size="small" loading={detail.isFetching} onClick={() => void detail.refetch()}>重试</Button>} />
        ) : (
          <Spin spinning={detail.isFetching}>
            {detail.data && (
              <Flex vertical gap={16}>
                <Descriptions size="small" column={{ xs: 1, sm: 2 }} bordered>
                  <Descriptions.Item label="报价单号">{detail.data.quotationNo}</Descriptions.Item>
                  <Descriptions.Item label="状态">{statusTag(detail.data.status)}</Descriptions.Item>
                  <Descriptions.Item label="客户">{detail.data.customerName || '—'}</Descriptions.Item>
                  <Descriptions.Item label="报价日期">{detail.data.businessDate}</Descriptions.Item>
                  <Descriptions.Item label="有效期">{detail.data.validUntil || '—'}</Descriptions.Item>
                  <Descriptions.Item label="未税金额"><span className="num">{decimalText(detail.data.totalAmount)} {detail.data.currency}</span></Descriptions.Item>
                  <Descriptions.Item label="税额"><span className="num">{decimalText(detail.data.taxAmount)} {detail.data.currency}</span></Descriptions.Item>
                  <Descriptions.Item label="关联销售订单">
                    {detail.data.convertedOrderId
                      ? <Link to={`/sales/orders?detail=${detail.data.convertedOrderId}`}>{detail.data.convertedOrderNo || detail.data.convertedOrderId}</Link>
                      : '—'}
                  </Descriptions.Item>
                  <Descriptions.Item label="报价备注" span={2}>{detail.data.remark || '—'}</Descriptions.Item>
                </Descriptions>
                <Table<QuotationDetail['lines'][number]>
                  size="small" rowKey="id" pagination={false} dataSource={detail.data.lines} scroll={{ x: 'max-content' }}
                  columns={[
                    { title: '行号', dataIndex: 'lineNo', width: 56 },
                    { title: '物料', render: (_, line) => [line.materialCode, line.materialName].filter(Boolean).join(' ') || '—' },
                    { title: '单位', dataIndex: 'uomCode', render: (v) => v || '—' },
                    { title: '数量', dataIndex: 'quantity', align: 'right', className: 'num', render: decimalText },
                    { title: '单价', dataIndex: 'unitPrice', align: 'right', className: 'num', render: decimalText },
                    { title: '税率', dataIndex: 'taxRate', align: 'right', className: 'num', render: decimalText },
                    { title: '未税金额', dataIndex: 'amount', align: 'right', className: 'num', render: decimalText },
                    { title: '税额', dataIndex: 'taxAmount', align: 'right', className: 'num', render: decimalText },
                    { title: '行备注', dataIndex: 'remark', render: (v) => v || '—' },
                  ]}
                />
                {actions(detail.data, true)}
              </Flex>
            )}
          </Spin>
        )}
      </Drawer>
    </Flex>
  );
}

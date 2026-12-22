import { EditOutlined, PlusOutlined } from '@ant-design/icons';
import { PERMISSIONS } from '@nexus/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Alert, App, Button, Card, Descriptions, Drawer, Empty, Flex, Input, Popconfirm, Result,
  Select, Space, Spin, Table, Tag, Tooltip, Typography,
} from 'antd';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useI18n } from '../../i18n';
import {
  ApiError, authApi, salesApi,
  type PagedResult, type QuotationDetail, type QuotationListItem,
} from '../../services/api';
import { statusToneStyle } from '../../theme';
import { CreateOrderModal, type OrderFormValues } from './CreateOrderModal';

const STATUS_CODES = ['DRAFT', 'SENT', 'ACCEPTED', 'REJECTED', 'CANCELLED'] as const;
const STATUS_TONE: Record<string, string> = {
  DRAFT: 'neutral',
  SENT: 'info',
  ACCEPTED: 'success',
  REJECTED: 'danger',
  CANCELLED: 'neutral',
};

type Translate = (key: string, params?: Record<string, string | number>) => string;

function statusTag(status: string, t: Translate) {
  return <Tag bordered={false} style={{ margin: 0, ...statusToneStyle[STATUS_TONE[status] ?? 'neutral'] }}>{t(`quotation.status.${status}`)}</Tag>;
}

function decimalText(value: string) {
  const [whole, fraction = ''] = value.split('.');
  const decimals = fraction.replace(/0+$/, '');
  return whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',') + (decimals ? `.${decimals}` : '');
}

function errorText(error: unknown, fallback: string, t: Translate) {
  return error instanceof ApiError && error.status < 500 ? error.message : t('orders.retryLater', { text: fallback });
}

export function QuotationsPage() {
  const { message } = App.useApp();
  const { t, locale } = useI18n();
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
  const statusOptions = STATUS_CODES.map((value) => ({ value, label: t(`quotation.status.${value}`) }));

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
      message.success(t('quotation.created'));
      setCreating(false);
      setDetailId(quote.id);
      return refresh();
    },
    onError: (error) => message.error(errorText(error, t('quotation.createFailed'), t)),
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
      message.success(t('quotation.updated'));
      setEditing(null);
      cache.setQueryData(['sales', 'quotation', quote.id], quote);
      await refresh();
    },
    onError: (error) => message.error(errorText(error, t('quotation.updateFailed'), t)),
  });
  const action = useMutation({
    mutationFn: ({ id, act }: { id: string; act: 'send' | 'accept' | 'cancel' }): Promise<QuotationDetail> =>
      act === 'send' ? salesApi.sendQuotation(id) : act === 'accept' ? salesApi.acceptQuotation(id) : salesApi.cancelQuotation(id),
    onSuccess: async (quote, { act }) => {
      if (act === 'send') message.success(t('quotation.sent'));
      else if (act === 'cancel') message.success(t('quotation.cancelled'));
      else message.success(quote.convertedOrderNo ? t('quotation.accepted', { no: quote.convertedOrderNo }) : t('quotation.acceptedPlain'));
      cache.setQueryData(['sales', 'quotation', quote.id], quote);
      await Promise.all([
        refresh(),
        act === 'accept' ? cache.invalidateQueries({ queryKey: ['sales', 'orders'] }) : Promise.resolve(),
      ]);
    },
    onError: (error) => message.error(errorText(error, t('quotation.actionFailed'), t)),
  });

  if (me.isLoading) return <Spin />;
  if (!canView) return <Result status="403" title={t('orders.noPermission')} subTitle={t('quotation.noPermissionSub')} />;

  function actions(quote: QuotationListItem, inDrawer = false) {
    const busy = action.isPending || edit.isPending;
    const pending = (act: 'send' | 'accept' | 'cancel') =>
      action.isPending && action.variables?.id === quote.id && action.variables.act === act;
    const acceptButton = (
      <Popconfirm title={t('quotation.acceptConfirm', { no: quote.quotationNo })} okText={t('quotation.convert')} cancelText={t('common.back')}
        onConfirm={() => action.mutate({ id: quote.id, act: 'accept' })}>
        <Button type={inDrawer ? 'primary' : 'link'} size={inDrawer ? 'middle' : 'small'} disabled={busy} loading={pending('accept')}>
          {t('quotation.convert')}
        </Button>
      </Popconfirm>
    );
    const cancelButton = inDrawer && (
      <Popconfirm title={t('quotation.cancelConfirm', { no: quote.quotationNo })} okText={t('quotation.cancel')} cancelText={t('common.back')}
        onConfirm={() => action.mutate({ id: quote.id, act: 'cancel' })}>
        <Button danger disabled={busy} loading={pending('cancel')}>{t('quotation.cancel')}</Button>
      </Popconfirm>
    );
    if (!canManage) return null;
    if (quote.status === 'DRAFT') {
      return (
        <Space wrap size={inDrawer ? undefined : 0}>
          {inDrawer && detail.data && (
            <Tooltip title={canPick ? undefined : t('quotation.editNeedPerm')}>
              <Button icon={<EditOutlined />} disabled={busy || !canPick} onClick={() => setEditing(detail.data!)}>{t('quotation.editDraft')}</Button>
            </Tooltip>
          )}
          <Button type={inDrawer ? 'default' : 'link'} size={inDrawer ? 'middle' : 'small'} disabled={busy}
            loading={pending('send')} onClick={() => action.mutate({ id: quote.id, act: 'send' })}>{t('quotation.send')}</Button>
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
        <Typography.Title level={4} style={{ margin: 0 }}>{t('quotation.title')}</Typography.Title>
        {canManage && (
          <Tooltip title={canPick ? undefined : t('quotation.newNeedPerm')}>
            <Button type="primary" icon={<PlusOutlined />} disabled={!canPick || create.isPending} onClick={() => setCreating(true)}>
              {t('quotation.new')}
            </Button>
          </Tooltip>
        )}
      </Flex>
      <Card size="small">
        <Flex wrap gap={8} style={{ marginBottom: 12 }}>
          <Input.Search allowClear aria-label={t('quotation.searchAria')} placeholder={t('quotation.search')} style={{ width: 280, maxWidth: '100%' }}
            onSearch={(v) => { setPage(1); setKeyword(v.trim()); }} />
          <Select allowClear aria-label={t('quotation.statusAria')} placeholder={t('quotation.allStatus')} style={{ width: 136 }}
            value={status} options={statusOptions} onChange={(v) => { setPage(1); setStatus(v); }} />
        </Flex>
        {list.isError ? (
          <Alert type="error" showIcon message={errorText(list.error, t('quotation.listFailed'), t)}
            action={<Button size="small" loading={list.isFetching} onClick={() => void list.refetch()}>{t('quotation.retry')}</Button>} />
        ) : (
          <Table<QuotationListItem>
            size="small" rowKey="id" loading={list.isFetching} dataSource={list.data?.items} scroll={{ x: 'max-content' }}
            locale={{ emptyText: (
              <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={keyword || status ? t('quotation.notFound') : t('quotation.empty')}>
                {keyword || status
                  ? <Button size="small" onClick={() => { setKeyword(''); setStatus(undefined); setPage(1); }}>{t('quotation.clearFilter')}</Button>
                  : canManage && canPick ? <Button size="small" type="primary" onClick={() => setCreating(true)}>{t('quotation.new')}</Button> : null}
              </Empty>
            ) }}
            pagination={{ current: page, pageSize: filters.size, showSizeChanger: false, total: list.data?.total, onChange: setPage }}
            columns={[
              { title: t('quotation.column.no'), dataIndex: 'quotationNo', render: (v, row) => (
                <Button type="link" size="small" onClick={() => setDetailId(row.id)}>{v}</Button>
              ) },
              { title: t('quotation.column.customer'), render: (_, row) => row.customerName || '—' },
              { title: t('quotation.column.date'), dataIndex: 'businessDate' },
              { title: t('quotation.column.validUntil'), dataIndex: 'validUntil', render: (v) => v || '—' },
              { title: t('quotation.column.currency'), dataIndex: 'currency' },
              { title: t('quotation.column.amount'), dataIndex: 'totalAmount', align: 'right', className: 'num', render: decimalText },
              { title: t('quotation.column.status'), dataIndex: 'status', render: (v: string) => statusTag(v, t) },
              { title: t('quotation.column.createdAt'), dataIndex: 'createdAt', render: (v) => new Date(v).toLocaleString(locale, { hour12: false }) },
              { title: t('common.actions'), fixed: 'right', render: (_, row) => (
                <Space size={0}>
                  <Button type="link" size="small" onClick={() => setDetailId(row.id)}>{t('quotation.view')}</Button>
                  {actions(row)}
                </Space>
              ) },
            ]}
          />
        )}
      </Card>
      {creating && canManage && canPick && (
        <CreateOrderModal title={t('quotation.label')} partnerLabel={t('quotation.column.customer')} source="customers"
          saving={create.isPending} onSave={create.mutate} onClose={() => setCreating(false)} />
      )}
      {editing && canManage && canPick && (
        <CreateOrderModal key={editing.id} title={t('quotation.label')} partnerLabel={t('quotation.column.customer')} source="customers"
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
      <Drawer open={!!detailId} title={t('quotation.detailTitle')} width={940} onClose={() => setDetailId('')} destroyOnHidden>
        {detail.isError ? (
          <Alert type="error" showIcon message={errorText(detail.error, t('quotation.detailFailed'), t)}
            action={<Button size="small" loading={detail.isFetching} onClick={() => void detail.refetch()}>{t('quotation.retry')}</Button>} />
        ) : (
          <Spin spinning={detail.isFetching}>
            {detail.data && (
              <Flex vertical gap={16}>
                <Descriptions size="small" column={{ xs: 1, sm: 2 }} bordered>
                  <Descriptions.Item label={t('quotation.detail.no')}>{detail.data.quotationNo}</Descriptions.Item>
                  <Descriptions.Item label={t('quotation.detail.status')}>{statusTag(detail.data.status, t)}</Descriptions.Item>
                  <Descriptions.Item label={t('quotation.detail.customer')}>{detail.data.customerName || '—'}</Descriptions.Item>
                  <Descriptions.Item label={t('quotation.detail.date')}>{detail.data.businessDate}</Descriptions.Item>
                  <Descriptions.Item label={t('quotation.detail.validUntil')}>{detail.data.validUntil || '—'}</Descriptions.Item>
                  <Descriptions.Item label={t('quotation.detail.amount')}><span className="num">{decimalText(detail.data.totalAmount)} {detail.data.currency}</span></Descriptions.Item>
                  <Descriptions.Item label={t('quotation.detail.tax')}><span className="num">{decimalText(detail.data.taxAmount)} {detail.data.currency}</span></Descriptions.Item>
                  <Descriptions.Item label={t('quotation.detail.linkedOrder')}>
                    {detail.data.convertedOrderId
                      ? <Link to={`/sales/orders?detail=${detail.data.convertedOrderId}`}>{detail.data.convertedOrderNo || detail.data.convertedOrderId}</Link>
                      : '—'}
                  </Descriptions.Item>
                  <Descriptions.Item label={t('quotation.detail.remark')} span={2}>{detail.data.remark || '—'}</Descriptions.Item>
                </Descriptions>
                <Table<QuotationDetail['lines'][number]>
                  size="small" rowKey="id" pagination={false} dataSource={detail.data.lines} scroll={{ x: 'max-content' }}
                  columns={[
                    { title: t('orders.line.lineNo'), dataIndex: 'lineNo', width: 56 },
                    { title: t('orders.line.material'), render: (_, line) => [line.materialCode, line.materialName].filter(Boolean).join(' ') || '—' },
                    { title: t('orders.line.unit'), dataIndex: 'uomCode', render: (v) => v || '—' },
                    { title: t('orders.line.quantity'), dataIndex: 'quantity', align: 'right', className: 'num', render: decimalText },
                    { title: t('orders.line.unitPrice'), dataIndex: 'unitPrice', align: 'right', className: 'num', render: decimalText },
                    { title: t('orders.line.taxRate'), dataIndex: 'taxRate', align: 'right', className: 'num', render: decimalText },
                    { title: t('orders.line.amount'), dataIndex: 'amount', align: 'right', className: 'num', render: decimalText },
                    { title: t('orders.line.taxAmount'), dataIndex: 'taxAmount', align: 'right', className: 'num', render: decimalText },
                    { title: t('orders.line.remark'), dataIndex: 'remark', render: (v) => v || '—' },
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

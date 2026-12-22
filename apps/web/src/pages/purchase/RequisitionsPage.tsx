import { EditOutlined, PlusOutlined } from '@ant-design/icons';
import { PERMISSIONS } from '@nexus/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Alert, App, Button, Card, Descriptions, Drawer, Empty, Flex, Input, Modal, Popconfirm,
  Result, Select, Space, Spin, Table, Tag, Tooltip, Typography,
} from 'antd';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useI18n } from '../../i18n';
import {
  ApiError, authApi, purchaseApi,
  type PagedResult, type PurchaseRequisitionDetail, type PurchaseRequisitionListItem,
} from '../../services/api';
import { statusToneStyle } from '../../theme';
import { CreateOrderModal, type OrderFormValues } from '../orders/CreateOrderModal';

const STATUS_CODES = ['DRAFT', 'PENDING_APPROVAL', 'APPROVED', 'REJECTED', 'CONVERTED', 'CANCELLED'] as const;
const STATUS_TONE: Record<string, string> = {
  DRAFT: 'neutral',
  PENDING_APPROVAL: 'warning',
  APPROVED: 'success',
  REJECTED: 'danger',
  CONVERTED: 'info',
  CANCELLED: 'neutral',
};

type Translate = (key: string, params?: Record<string, string | number>) => string;

function statusTag(status: string, t: Translate) {
  return <Tag bordered={false} style={{ margin: 0, ...statusToneStyle[STATUS_TONE[status] ?? 'neutral'] }}>{t(`requisition.status.${status}`)}</Tag>;
}

function decimalText(value: string) {
  const [whole, fraction = ''] = value.split('.');
  const decimals = fraction.replace(/0+$/, '');
  return whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',') + (decimals ? `.${decimals}` : '');
}

function errorText(error: unknown, fallback: string, t: Translate) {
  return error instanceof ApiError && error.status < 500 ? error.message : t('orders.retryLater', { text: fallback });
}

export function RequisitionsPage() {
  const { message } = App.useApp();
  const { t, locale } = useI18n();
  const cache = useQueryClient();
  const me = useQuery({ queryKey: ['me'], queryFn: authApi.me, retry: false });
  const myId = me.data?.user.userId;
  const permissions = new Set(me.data?.user.permissions);
  const canView = permissions.has(PERMISSIONS.PURCHASE_ORDER_VIEW);
  const canManage = permissions.has(PERMISSIONS.PURCHASE_ORDER_CREATE);
  const canApprove = permissions.has(PERMISSIONS.PURCHASE_ORDER_APPROVE);
  const canPick = permissions.has(PERMISSIONS.MASTERDATA_SUPPLIER_VIEW) && permissions.has(PERMISSIONS.MASTERDATA_MATERIAL_VIEW);
  const [page, setPage] = useState(1);
  const [keyword, setKeyword] = useState('');
  const [status, setStatus] = useState<string>();
  const [detailId, setDetailId] = useState('');
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<PurchaseRequisitionDetail | null>(null);
  const [rejecting, setRejecting] = useState<PurchaseRequisitionDetail | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const statusOptions = STATUS_CODES.map((value) => ({ value, label: t(`requisition.status.${value}`) }));

  const filters = { page, size: 20, keyword, status };
  const list = useQuery<PagedResult<PurchaseRequisitionListItem>>({
    queryKey: ['purchase', 'requisitions', filters],
    queryFn: () => purchaseApi.requisitions(filters),
    enabled: canView,
    staleTime: 0,
  });
  const detail = useQuery<PurchaseRequisitionDetail>({
    queryKey: ['purchase', 'requisition', detailId],
    queryFn: () => purchaseApi.requisition(detailId),
    enabled: canView && !!detailId,
    staleTime: 0,
  });
  const refresh = () => Promise.all([
    cache.invalidateQueries({ queryKey: ['purchase', 'requisitions'] }),
    cache.invalidateQueries({ queryKey: ['overview'] }),
  ]);
  const create = useMutation({
    mutationFn: ({ partner, lines, ...header }: OrderFormValues): Promise<PurchaseRequisitionDetail> => purchaseApi.createRequisition({
      ...header,
      supplierId: partner.value,
      lines: lines.map(({ material, ...fields }) => ({ materialId: material.value, ...fields })),
    }),
    onSuccess: (row) => {
      message.success(t('requisition.created'));
      setCreating(false);
      setDetailId(row.id);
      return refresh();
    },
    onError: (error) => message.error(errorText(error, t('requisition.createFailed'), t)),
  });
  const edit = useMutation({
    mutationFn: ({ row, values: { partner, lines, ...header } }: { row: PurchaseRequisitionDetail; values: OrderFormValues }): Promise<PurchaseRequisitionDetail> =>
      purchaseApi.updateRequisition(row.id, {
        ...header,
        version: row.version,
        supplierId: partner.value,
        lines: lines.map(({ material, ...fields }) => ({ materialId: material.value, ...fields })),
      }),
    onSuccess: async (row) => {
      message.success(t('requisition.updated'));
      setEditing(null);
      cache.setQueryData(['purchase', 'requisition', row.id], row);
      await refresh();
    },
    onError: (error) => message.error(errorText(error, t('requisition.updateFailed'), t)),
  });
  const action = useMutation({
    mutationFn: ({ id, act, reason }: { id: string; act: 'submit' | 'approve' | 'reject' | 'cancel' | 'convert'; reason?: string }): Promise<PurchaseRequisitionDetail> => {
      if (act === 'submit') return purchaseApi.submitRequisition(id);
      if (act === 'approve') return purchaseApi.approveRequisition(id, reason ?? '');
      if (act === 'reject') return purchaseApi.rejectRequisition(id, reason ?? '');
      if (act === 'cancel') return purchaseApi.cancelRequisition(id);
      return purchaseApi.convertRequisition(id);
    },
    onSuccess: async (row, { act }) => {
      if (act === 'convert') message.success(row.convertedOrderNo ? t('requisition.msg.convert', { no: row.convertedOrderNo }) : t('requisition.msg.convertPlain'));
      else message.success(t(`requisition.msg.${act}`));
      setRejecting(null);
      setRejectReason('');
      cache.setQueryData(['purchase', 'requisition', row.id], row);
      await Promise.all([
        refresh(),
        act === 'convert' ? cache.invalidateQueries({ queryKey: ['purchase', 'orders'] }) : Promise.resolve(),
      ]);
    },
    onError: (error) => message.error(errorText(error, t('requisition.actionFailed'), t)),
  });

  if (me.isLoading) return <Spin />;
  if (!canView) return <Result status="403" title={t('orders.noPermission')} subTitle={t('requisition.noPermissionSub')} />;

  const selfReview = detail.data?.createdBy === myId;
  const busy = action.isPending || edit.isPending;
  const pending = (act: 'submit' | 'approve' | 'reject' | 'cancel' | 'convert') =>
    action.isPending && action.variables?.act === act;

  return (
    <Flex vertical gap={16}>
      <Flex align="center" justify="space-between" wrap gap={8}>
        <Typography.Title level={4} style={{ margin: 0 }}>{t('requisition.title')}</Typography.Title>
        {canManage && (
          <Tooltip title={canPick ? undefined : t('requisition.newNeedPerm')}>
            <Button type="primary" icon={<PlusOutlined />} disabled={!canPick || create.isPending} onClick={() => setCreating(true)}>
              {t('requisition.new')}
            </Button>
          </Tooltip>
        )}
      </Flex>
      <Card size="small">
        <Flex wrap gap={8} style={{ marginBottom: 12 }}>
          <Input.Search allowClear aria-label={t('requisition.searchAria')} placeholder={t('requisition.search')} style={{ width: 280, maxWidth: '100%' }}
            onSearch={(v) => { setPage(1); setKeyword(v.trim()); }} />
          <Select allowClear aria-label={t('requisition.statusAria')} placeholder={t('requisition.allStatus')} style={{ width: 160 }}
            value={status} options={statusOptions} onChange={(v) => { setPage(1); setStatus(v); }} />
        </Flex>
        {list.isError ? (
          <Alert type="error" showIcon message={errorText(list.error, t('requisition.listFailed'), t)}
            action={<Button size="small" loading={list.isFetching} onClick={() => void list.refetch()}>{t('requisition.retry')}</Button>} />
        ) : (
          <Table<PurchaseRequisitionListItem>
            size="small" rowKey="id" loading={list.isFetching} dataSource={list.data?.items} scroll={{ x: 'max-content' }}
            locale={{ emptyText: (
              <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={keyword || status ? t('requisition.notFound') : t('requisition.empty')}>
                {keyword || status
                  ? <Button size="small" onClick={() => { setKeyword(''); setStatus(undefined); setPage(1); }}>{t('requisition.clearFilter')}</Button>
                  : canManage && canPick ? <Button size="small" type="primary" onClick={() => setCreating(true)}>{t('requisition.new')}</Button> : null}
              </Empty>
            ) }}
            pagination={{ current: page, pageSize: filters.size, showSizeChanger: false, total: list.data?.total, onChange: setPage }}
            columns={[
              { title: t('requisition.column.no'), dataIndex: 'requisitionNo', render: (v, row) => (
                <Button type="link" size="small" onClick={() => setDetailId(row.id)}>{v}</Button>
              ) },
              { title: t('requisition.column.supplier'), render: (_, row) => row.supplierName || '—' },
              { title: t('requisition.column.date'), dataIndex: 'businessDate' },
              { title: t('requisition.column.currency'), dataIndex: 'currency' },
              { title: t('requisition.column.amount'), dataIndex: 'totalAmount', align: 'right', className: 'num', render: decimalText },
              { title: t('requisition.column.status'), dataIndex: 'status', render: (v: string) => statusTag(v, t) },
              { title: t('requisition.column.createdAt'), dataIndex: 'createdAt', render: (v) => new Date(v).toLocaleString(locale, { hour12: false }) },
              { title: t('common.actions'), fixed: 'right', render: (_, row) => (
                <Button type="link" size="small" onClick={() => setDetailId(row.id)}>{t('requisition.view')}</Button>
              ) },
            ]}
          />
        )}
      </Card>
      {creating && canManage && canPick && (
        <CreateOrderModal title={t('requisition.label')} partnerLabel={t('requisition.column.supplier')} source="suppliers"
          saving={create.isPending} onSave={create.mutate} onClose={() => setCreating(false)} />
      )}
      {editing && canManage && canPick && (
        <CreateOrderModal key={editing.id} title={t('requisition.label')} partnerLabel={t('requisition.column.supplier')} source="suppliers"
          documentNo={editing.requisitionNo} saving={edit.isPending}
          initialValues={{
            partner: { value: editing.supplierId, label: editing.supplierName || editing.supplierId },
            businessDate: editing.businessDate,
            currency: editing.currency,
            remark: editing.remark ?? '',
            lines: editing.lines.map(({ materialId, materialCode, materialName, uomCode, quantity, unitPrice, taxRate, remark }) => ({
              material: { value: materialId, label: [materialCode, materialName, uomCode].filter(Boolean).join(' · ') || materialId },
              quantity, unitPrice, taxRate, remark: remark ?? '',
            })),
          }}
          onSave={(values) => edit.mutate({ row: editing, values })} onClose={() => setEditing(null)} />
      )}
      <Drawer open={!!detailId} title={t('requisition.detailTitle')} width={940} onClose={() => setDetailId('')} destroyOnHidden>
        {detail.isError ? (
          <Alert type="error" showIcon message={errorText(detail.error, t('requisition.detailFailed'), t)}
            action={<Button size="small" loading={detail.isFetching} onClick={() => void detail.refetch()}>{t('requisition.retry')}</Button>} />
        ) : (
          <Spin spinning={detail.isFetching}>
            {detail.data && (
              <Flex vertical gap={16}>
                <Descriptions size="small" column={{ xs: 1, sm: 2 }} bordered>
                  <Descriptions.Item label={t('requisition.detail.no')}>{detail.data.requisitionNo}</Descriptions.Item>
                  <Descriptions.Item label={t('requisition.detail.status')}>{statusTag(detail.data.status, t)}</Descriptions.Item>
                  <Descriptions.Item label={t('requisition.detail.supplier')}>{detail.data.supplierName || '—'}</Descriptions.Item>
                  <Descriptions.Item label={t('requisition.detail.date')}>{detail.data.businessDate}</Descriptions.Item>
                  <Descriptions.Item label={t('requisition.detail.amount')}><span className="num">{decimalText(detail.data.totalAmount)} {detail.data.currency}</span></Descriptions.Item>
                  <Descriptions.Item label={t('requisition.detail.tax')}><span className="num">{decimalText(detail.data.taxAmount)} {detail.data.currency}</span></Descriptions.Item>
                  <Descriptions.Item label={t('requisition.detail.linkedOrder')}>
                    {detail.data.convertedOrderId
                      ? <Link to={`/purchase/orders?detail=${detail.data.convertedOrderId}`}>{detail.data.convertedOrderNo || detail.data.convertedOrderId}</Link>
                      : '—'}
                  </Descriptions.Item>
                  <Descriptions.Item label={t('requisition.detail.reviewedAt')}>{detail.data.reviewedAt ? new Date(detail.data.reviewedAt).toLocaleString(locale, { hour12: false }) : '—'}</Descriptions.Item>
                  <Descriptions.Item label={t('requisition.detail.remark')} span={2}>{detail.data.remark || '—'}</Descriptions.Item>
                  {detail.data.reviewNote && <Descriptions.Item label={t('requisition.detail.reviewNote')} span={2}>{detail.data.reviewNote}</Descriptions.Item>}
                </Descriptions>
                <Table<PurchaseRequisitionDetail['lines'][number]>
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
                <Space wrap>
                  {detail.data.status === 'DRAFT' && canManage && (
                    <>
                      <Button icon={<EditOutlined />} disabled={busy || !canPick} onClick={() => setEditing(detail.data!)}>{t('requisition.editDraft')}</Button>
                      <Button type="primary" disabled={busy} loading={pending('submit')} onClick={() => action.mutate({ id: detail.data!.id, act: 'submit' })}>{t('requisition.submit')}</Button>
                      <Popconfirm title={t('requisition.cancelConfirm', { no: detail.data.requisitionNo })} okText={t('requisition.cancel')} cancelText={t('common.back')}
                        onConfirm={() => action.mutate({ id: detail.data!.id, act: 'cancel' })}>
                        <Button danger disabled={busy} loading={pending('cancel')}>{t('requisition.cancel')}</Button>
                      </Popconfirm>
                    </>
                  )}
                  {detail.data.status === 'PENDING_APPROVAL' && canApprove && (
                    <Tooltip title={selfReview ? t('requisition.selfReview') : undefined}>
                      <Space wrap>
                        <Popconfirm title={t('requisition.approveConfirm')} okText={t('requisition.approve')} cancelText={t('common.back')} disabled={selfReview}
                          onConfirm={() => action.mutate({ id: detail.data!.id, act: 'approve' })}>
                          <Button type="primary" disabled={selfReview || busy} loading={pending('approve')}>{t('requisition.approve')}</Button>
                        </Popconfirm>
                        <Button danger disabled={selfReview || busy} loading={pending('reject')}
                          onClick={() => { setRejecting(detail.data); setRejectReason(''); }}>{t('requisition.reject')}</Button>
                      </Space>
                    </Tooltip>
                  )}
                  {detail.data.status === 'APPROVED' && canManage && (
                    <Popconfirm title={t('requisition.convertConfirm')} okText={t('requisition.convert')} cancelText={t('common.back')}
                      onConfirm={() => action.mutate({ id: detail.data!.id, act: 'convert' })}>
                      <Button type="primary" disabled={busy} loading={pending('convert')}>{t('requisition.convert')}</Button>
                    </Popconfirm>
                  )}
                  {detail.data.status === 'PENDING_APPROVAL' && selfReview && (
                    <Typography.Text type="secondary">{t('requisition.selfReviewHint')}</Typography.Text>
                  )}
                </Space>
              </Flex>
            )}
          </Spin>
        )}
      </Drawer>
      <Modal
        open={!!rejecting}
        title={t('requisition.rejectTitle', { no: rejecting?.requisitionNo ?? '' })}
        okText={t('requisition.rejectOk')}
        okButtonProps={{ danger: true, disabled: !rejectReason.trim() }}
        confirmLoading={pending('reject')}
        onOk={() => rejecting && action.mutate({ id: rejecting.id, act: 'reject', reason: rejectReason.trim() })}
        onCancel={() => { setRejecting(null); setRejectReason(''); }}
        destroyOnHidden
      >
        <Input.TextArea rows={3} maxLength={500} value={rejectReason}
          onChange={(event) => setRejectReason(event.target.value)} placeholder={t('requisition.rejectPlaceholder')} />
      </Modal>
    </Flex>
  );
}

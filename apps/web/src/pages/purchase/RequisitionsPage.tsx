import { EditOutlined, PlusOutlined } from '@ant-design/icons';
import { PERMISSIONS } from '@nexus/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Alert, App, Button, Card, Descriptions, Drawer, Empty, Flex, Input, Modal, Popconfirm,
  Result, Select, Space, Spin, Table, Tag, Tooltip, Typography,
} from 'antd';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ApiError, authApi, purchaseApi,
  type PagedResult, type PurchaseRequisitionDetail, type PurchaseRequisitionListItem,
} from '../../services/api';
import { statusToneStyle } from '../../theme';
import { CreateOrderModal, type OrderFormValues } from '../orders/CreateOrderModal';

const statuses = [
  { value: 'DRAFT', label: '草稿', tone: 'neutral' },
  { value: 'PENDING_APPROVAL', label: '待审批', tone: 'warning' },
  { value: 'APPROVED', label: '已通过', tone: 'success' },
  { value: 'REJECTED', label: '已驳回', tone: 'danger' },
  { value: 'CONVERTED', label: '已转采购订单', tone: 'info' },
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

export function RequisitionsPage() {
  const { message } = App.useApp();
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
      message.success('采购申请单已保存为草稿');
      setCreating(false);
      setDetailId(row.id);
      return refresh();
    },
    onError: (error) => message.error(errorText(error, '创建采购申请单失败')),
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
      message.success('采购申请单草稿已更新');
      setEditing(null);
      cache.setQueryData(['purchase', 'requisition', row.id], row);
      await refresh();
    },
    onError: (error) => message.error(errorText(error, '保存采购申请单失败')),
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
      const text: Record<typeof act, string> = {
        submit: '采购申请单已提交审批',
        approve: '采购申请单已审批通过',
        reject: '采购申请单已驳回',
        cancel: '采购申请单已取消',
        convert: row.convertedOrderNo ? `已转采购订单草稿 ${row.convertedOrderNo}` : '已转采购订单草稿',
      };
      message.success(text[act]);
      setRejecting(null);
      setRejectReason('');
      cache.setQueryData(['purchase', 'requisition', row.id], row);
      await Promise.all([
        refresh(),
        act === 'convert' ? cache.invalidateQueries({ queryKey: ['purchase', 'orders'] }) : Promise.resolve(),
      ]);
    },
    onError: (error) => message.error(errorText(error, '采购申请单操作失败')),
  });

  if (me.isLoading) return <Spin />;
  if (!canView) return <Result status="403" title="无权限" subTitle="当前账号没有采购申请单查看权限。" />;

  const selfReview = detail.data?.createdBy === myId;
  const busy = action.isPending || edit.isPending;
  const pending = (act: 'submit' | 'approve' | 'reject' | 'cancel' | 'convert') =>
    action.isPending && action.variables?.act === act;

  return (
    <Flex vertical gap={16}>
      <Flex align="center" justify="space-between" wrap gap={8}>
        <Typography.Title level={4} style={{ margin: 0 }}>采购申请单</Typography.Title>
        {canManage && (
          <Tooltip title={canPick ? undefined : '新建采购申请单需要供应商和物料的查看权限'}>
            <Button type="primary" icon={<PlusOutlined />} disabled={!canPick || create.isPending} onClick={() => setCreating(true)}>
              新建采购申请单
            </Button>
          </Tooltip>
        )}
      </Flex>
      <Card size="small">
        <Flex wrap gap={8} style={{ marginBottom: 12 }}>
          <Input.Search allowClear aria-label="搜索采购申请单号或供应商" placeholder="搜索申请单号 / 供应商" style={{ width: 280, maxWidth: '100%' }}
            onSearch={(v) => { setPage(1); setKeyword(v.trim()); }} />
          <Select allowClear aria-label="采购申请单状态" placeholder="全部状态" style={{ width: 160 }}
            value={status} options={statuses} onChange={(v) => { setPage(1); setStatus(v); }} />
        </Flex>
        {list.isError ? (
          <Alert type="error" showIcon message={errorText(list.error, '采购申请单列表加载失败')}
            action={<Button size="small" loading={list.isFetching} onClick={() => void list.refetch()}>重试</Button>} />
        ) : (
          <Table<PurchaseRequisitionListItem>
            size="small" rowKey="id" loading={list.isFetching} dataSource={list.data?.items} scroll={{ x: 'max-content' }}
            locale={{ emptyText: (
              <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={keyword || status ? '未找到符合条件的采购申请单' : '暂无采购申请单'}>
                {keyword || status
                  ? <Button size="small" onClick={() => { setKeyword(''); setStatus(undefined); setPage(1); }}>清除筛选</Button>
                  : canManage && canPick ? <Button size="small" type="primary" onClick={() => setCreating(true)}>新建采购申请单</Button> : null}
              </Empty>
            ) }}
            pagination={{ current: page, pageSize: filters.size, showSizeChanger: false, total: list.data?.total, onChange: setPage }}
            columns={[
              { title: '申请单号', dataIndex: 'requisitionNo', render: (v, row) => (
                <Button type="link" size="small" onClick={() => setDetailId(row.id)}>{v}</Button>
              ) },
              { title: '供应商', render: (_, row) => row.supplierName || '—' },
              { title: '申请日期', dataIndex: 'businessDate' },
              { title: '币种', dataIndex: 'currency' },
              { title: '未税金额', dataIndex: 'totalAmount', align: 'right', className: 'num', render: decimalText },
              { title: '状态', dataIndex: 'status', render: statusTag },
              { title: '创建时间', dataIndex: 'createdAt', render: (v) => new Date(v).toLocaleString('zh-CN', { hour12: false }) },
              { title: '操作', fixed: 'right', render: (_, row) => (
                <Button type="link" size="small" onClick={() => setDetailId(row.id)}>查看</Button>
              ) },
            ]}
          />
        )}
      </Card>
      {creating && canManage && canPick && (
        <CreateOrderModal title="采购申请单" partnerLabel="供应商" source="suppliers"
          saving={create.isPending} onSave={create.mutate} onClose={() => setCreating(false)} />
      )}
      {editing && canManage && canPick && (
        <CreateOrderModal key={editing.id} title="采购申请单" partnerLabel="供应商" source="suppliers"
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
      <Drawer open={!!detailId} title="采购申请单详情" width={940} onClose={() => setDetailId('')} destroyOnHidden>
        {detail.isError ? (
          <Alert type="error" showIcon message={errorText(detail.error, '采购申请单详情加载失败')}
            action={<Button size="small" loading={detail.isFetching} onClick={() => void detail.refetch()}>重试</Button>} />
        ) : (
          <Spin spinning={detail.isFetching}>
            {detail.data && (
              <Flex vertical gap={16}>
                <Descriptions size="small" column={{ xs: 1, sm: 2 }} bordered>
                  <Descriptions.Item label="申请单号">{detail.data.requisitionNo}</Descriptions.Item>
                  <Descriptions.Item label="状态">{statusTag(detail.data.status)}</Descriptions.Item>
                  <Descriptions.Item label="供应商">{detail.data.supplierName || '—'}</Descriptions.Item>
                  <Descriptions.Item label="申请日期">{detail.data.businessDate}</Descriptions.Item>
                  <Descriptions.Item label="未税金额"><span className="num">{decimalText(detail.data.totalAmount)} {detail.data.currency}</span></Descriptions.Item>
                  <Descriptions.Item label="税额"><span className="num">{decimalText(detail.data.taxAmount)} {detail.data.currency}</span></Descriptions.Item>
                  <Descriptions.Item label="关联采购订单">
                    {detail.data.convertedOrderId
                      ? <Link to={`/purchase/orders?detail=${detail.data.convertedOrderId}`}>{detail.data.convertedOrderNo || detail.data.convertedOrderId}</Link>
                      : '—'}
                  </Descriptions.Item>
                  <Descriptions.Item label="审批时间">{detail.data.reviewedAt ? new Date(detail.data.reviewedAt).toLocaleString('zh-CN', { hour12: false }) : '—'}</Descriptions.Item>
                  <Descriptions.Item label="申请备注" span={2}>{detail.data.remark || '—'}</Descriptions.Item>
                  {detail.data.reviewNote && <Descriptions.Item label="审批意见" span={2}>{detail.data.reviewNote}</Descriptions.Item>}
                </Descriptions>
                <Table<PurchaseRequisitionDetail['lines'][number]>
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
                <Space wrap>
                  {detail.data.status === 'DRAFT' && canManage && (
                    <>
                      <Button icon={<EditOutlined />} disabled={busy || !canPick} onClick={() => setEditing(detail.data!)}>编辑草稿</Button>
                      <Button type="primary" disabled={busy} loading={pending('submit')} onClick={() => action.mutate({ id: detail.data!.id, act: 'submit' })}>提交审批</Button>
                      <Popconfirm title={`确认取消采购申请单 ${detail.data.requisitionNo}？`} okText="取消申请单" cancelText="返回"
                        onConfirm={() => action.mutate({ id: detail.data!.id, act: 'cancel' })}>
                        <Button danger disabled={busy} loading={pending('cancel')}>取消申请单</Button>
                      </Popconfirm>
                    </>
                  )}
                  {detail.data.status === 'PENDING_APPROVAL' && canApprove && (
                    <Tooltip title={selfReview ? '申请人不能审批自己的采购申请单' : undefined}>
                      <Space wrap>
                        <Popconfirm title="确认审批通过该采购申请单？" okText="审批通过" cancelText="返回" disabled={selfReview}
                          onConfirm={() => action.mutate({ id: detail.data!.id, act: 'approve' })}>
                          <Button type="primary" disabled={selfReview || busy} loading={pending('approve')}>审批通过</Button>
                        </Popconfirm>
                        <Button danger disabled={selfReview || busy} loading={pending('reject')}
                          onClick={() => { setRejecting(detail.data); setRejectReason(''); }}>驳回</Button>
                      </Space>
                    </Tooltip>
                  )}
                  {detail.data.status === 'APPROVED' && canManage && (
                    <Popconfirm title="确认将该采购申请单转为采购订单草稿？" okText="转采购订单" cancelText="返回"
                      onConfirm={() => action.mutate({ id: detail.data!.id, act: 'convert' })}>
                      <Button type="primary" disabled={busy} loading={pending('convert')}>转采购订单</Button>
                    </Popconfirm>
                  )}
                  {detail.data.status === 'PENDING_APPROVAL' && selfReview && (
                    <Typography.Text type="secondary">该申请由你提交，需由其他有审批权限的成员审批。</Typography.Text>
                  )}
                </Space>
              </Flex>
            )}
          </Spin>
        )}
      </Drawer>
      <Modal
        open={!!rejecting}
        title={`驳回采购申请单 ${rejecting?.requisitionNo ?? ''}`}
        okText="确认驳回"
        okButtonProps={{ danger: true, disabled: !rejectReason.trim() }}
        confirmLoading={pending('reject')}
        onOk={() => rejecting && action.mutate({ id: rejecting.id, act: 'reject', reason: rejectReason.trim() })}
        onCancel={() => { setRejecting(null); setRejectReason(''); }}
        destroyOnHidden
      >
        <Input.TextArea rows={3} maxLength={500} value={rejectReason}
          onChange={(event) => setRejectReason(event.target.value)} placeholder="请填写驳回原因（必填）" />
      </Modal>
    </Flex>
  );
}

import { useI18n } from '../../i18n';
import { CheckOutlined, CloseOutlined, ReloadOutlined } from '@ant-design/icons';
import { PERMISSIONS } from '@nexus/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Alert, App, Button, Descriptions, Drawer, Empty, Flex, Input, Modal, Popconfirm,
  Select, Space, Spin, Table, Tag, Tooltip, Typography,
} from 'antd';
import { useState } from 'react';
import {
  ApiError, authApi, inventoryApi,
  type StockCountDetail, type StockCountListItem, type StockCountLineItem,
} from '../../services/api';
import { statusToneStyle } from '../../theme';

type Translate = (key: string, params?: Record<string, string | number>) => string;

const STATUS_TONE: Record<string, string> = {
  PENDING_APPROVAL: 'warning',
  APPROVED: 'success',
  REJECTED: 'danger',
};

const fmt = (value: string) => value.replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, '');
const time = (value: string | null | undefined, locale: string) =>
  value ? new Date(value).toLocaleString(locale, { hour12: false }) : '—';

function statusTag(status: string, t: Translate) {
  const tone = STATUS_TONE[status] ?? 'neutral';
  return <Tag bordered={false} style={{ margin: 0, ...statusToneStyle[tone] }}>{STATUS_TONE[status] ? t('stockcount.status.' + status) : status}</Tag>;
}

export function StockCountsPanel() {
  const { message } = App.useApp();
  const { t, locale } = useI18n();
  const qc = useQueryClient();
  const me = useQuery({ queryKey: ['me'], queryFn: authApi.me });
  const permissions = new Set(me.data?.user.permissions ?? []);
  const myId = me.data?.user.userId;
  const canView = permissions.has(PERMISSIONS.INVENTORY_STOCK_VIEW);
  const canManage = permissions.has(PERMISSIONS.INVENTORY_STOCK_MANAGE);
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState<string>();
  const [detailId, setDetailId] = useState('');
  const [rejecting, setRejecting] = useState<StockCountDetail | null>(null);
  const [reason, setReason] = useState('');

  const list = useQuery({
    queryKey: ['inventory', 'stock-counts', page, status],
    queryFn: () => inventoryApi.stockCounts({ page, size: 20, status }),
    enabled: canView,
  });
  const detail = useQuery({
    queryKey: ['inventory', 'stock-count', detailId],
    queryFn: () => inventoryApi.stockCount(detailId),
    enabled: !!detailId,
  });
  const refresh = () => Promise.all([
    qc.invalidateQueries({ queryKey: ['inventory'] }),
    qc.invalidateQueries({ queryKey: ['overview'] }),
  ]);
  const approve = useMutation({
    mutationFn: (id: string) => inventoryApi.approveStockCount(id),
    onSuccess: async (count) => {
      message.success(t('stockcount.approved', { no: count.documentNo }));
      qc.setQueryData(['inventory', 'stock-count', count.id], count);
      await refresh();
    },
    onError: (error) => message.error(error instanceof ApiError ? error.message : t('stockcount.approveFailed')),
  });
  const reject = useMutation({
    mutationFn: ({ id, text }: { id: string; text: string }) => inventoryApi.rejectStockCount(id, text),
    onSuccess: async (count) => {
      message.success(t('stockcount.rejected', { no: count.documentNo }));
      setRejecting(null);
      setReason('');
      qc.setQueryData(['inventory', 'stock-count', count.id], count);
      await refresh();
    },
    onError: (error) => message.error(error instanceof ApiError ? error.message : t('stockcount.rejectFailed')),
  });

  const selfReview = detail.data?.createdBy === myId;
  return (
    <div>
      <div style={{ display: 'flex', gap: 8, marginBottom: 12, flexWrap: 'wrap' }}>
        <Select
          allowClear
          aria-label={t('stockcount.filterStatus')}
          placeholder={t('stockcount.allStatus')}
          style={{ width: 140 }}
          value={status}
          options={Object.keys(STATUS_TONE).map((value) => ({ value, label: t('stockcount.status.' + value) }))}
          onChange={(value) => { setPage(1); setStatus(value); }}
        />
        <div style={{ flex: 1 }} />
        <Button icon={<ReloadOutlined />} type="text" aria-label={t('stockcount.refresh')} onClick={() => void qc.invalidateQueries({ queryKey: ['inventory', 'stock-counts'] })} />
      </div>
      {list.error && <Alert type="error" showIcon message={list.error instanceof ApiError ? list.error.message : t('stockcount.loadFailed')} />}
      <Table<StockCountListItem>
        size="small"
        rowKey="id"
        loading={list.isFetching}
        dataSource={list.data?.items ?? []}
        scroll={{ x: 760 }}
        locale={{ emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={t('stockcount.empty')} /> }}
        pagination={{ current: page, pageSize: 20, showSizeChanger: false, total: list.data?.total, onChange: setPage }}
        columns={[
          { title: t('stockcount.column.no'), dataIndex: 'documentNo', width: 150 },
          { title: t('inventory.column.warehouse'), dataIndex: 'warehouseName', render: (value: string | null) => value || '—' },
          { title: t('stockcount.column.countDate'), dataIndex: 'countDate', width: 110 },
          { title: t('stockcount.column.lines'), dataIndex: 'lineCount', width: 80, align: 'right' },
          { title: t('common.status'), dataIndex: 'status', width: 90, render: (v: string) => statusTag(v, t) },
          { title: t('stockcount.column.createdAt'), dataIndex: 'createdAt', width: 160, render: (v: string) => time(v, locale) },
          { title: t('stockcount.column.reviewedAt'), dataIndex: 'reviewedAt', width: 160, render: (v: string) => time(v, locale) },
          {
            title: t('common.actions'),
            width: 90,
            render: (_, row) => <Button type="link" size="small" onClick={() => setDetailId(row.id)}>{t('common.view')}</Button>,
          },
        ]}
      />
      <Drawer open={!!detailId} title={t('stockcount.detail.title')} width={860} onClose={() => setDetailId('')} destroyOnHidden>
        {detail.isError ? (
          <Alert type="error" showIcon message={detail.error instanceof ApiError ? detail.error.message : t('stockcount.detail.loadFailed')} />
        ) : (
          <Spin spinning={detail.isFetching}>
            {detail.data && (
              <Flex vertical gap={16}>
                <Descriptions size="small" column={{ xs: 1, sm: 2 }} bordered>
                  <Descriptions.Item label={t('stockcount.column.no')}>{detail.data.documentNo}</Descriptions.Item>
                  <Descriptions.Item label={t('common.status')}>{statusTag(detail.data.status, t)}</Descriptions.Item>
                  <Descriptions.Item label={t('inventory.column.warehouse')}>{detail.data.warehouseName || '—'}</Descriptions.Item>
                  <Descriptions.Item label={t('stockcount.column.countDate')}>{detail.data.countDate}</Descriptions.Item>
                  <Descriptions.Item label={t('stockcount.column.createdAt')}>{time(detail.data.createdAt, locale)}</Descriptions.Item>
                  <Descriptions.Item label={t('stockcount.column.reviewedAt')}>{time(detail.data.reviewedAt, locale)}</Descriptions.Item>
                  <Descriptions.Item label={t('common.remark')} span={2}>{detail.data.remark || '—'}</Descriptions.Item>
                  {detail.data.reviewNote && <Descriptions.Item label={t('stockcount.detail.reviewNote')} span={2}>{detail.data.reviewNote}</Descriptions.Item>}
                </Descriptions>
                <Table<StockCountLineItem>
                  size="small"
                  rowKey="id"
                  pagination={false}
                  dataSource={detail.data.lines}
                  scroll={{ x: 'max-content' }}
                  columns={[
                    { title: t('stockcount.column.lineNo'), dataIndex: 'lineNo', width: 56 },
                    { title: t('inventory.column.material'), render: (_, line) => [line.materialCode, line.materialName].filter(Boolean).join(' ') || '—' },
                    { title: t('inventory.column.unit'), dataIndex: 'uomCode', render: (value: string | null) => value || '—' },
                    { title: t('stockcount.column.systemQty'), dataIndex: 'systemQty', align: 'right', className: 'num', render: fmt },
                    { title: t('stockcount.column.countedQty'), dataIndex: 'countedQty', align: 'right', className: 'num', render: fmt },
                    { title: t('stockcount.column.diffQty'), dataIndex: 'diffQty', align: 'right', className: 'num', render: fmt },
                  ]}
                />
                {detail.data.status === 'PENDING_APPROVAL' && canManage && (
                  <Space wrap>
                    <Tooltip title={selfReview ? t('stockcount.selfReview') : undefined}>
                      <Popconfirm
                        title={t('stockcount.approveConfirm')}
                        okText={t('stockcount.approveOk')}
                        cancelText={t('common.back')}
                        disabled={selfReview}
                        onConfirm={() => approve.mutate(detail.data!.id)}
                      >
                        <Button type="primary" icon={<CheckOutlined />} disabled={selfReview} loading={approve.isPending}>{t('stockcount.approveOk')}</Button>
                      </Popconfirm>
                    </Tooltip>
                    <Tooltip title={selfReview ? t('stockcount.selfReview') : undefined}>
                      <Button danger icon={<CloseOutlined />} disabled={selfReview || reject.isPending}
                        onClick={() => { setRejecting(detail.data); setReason(''); }}>{t('stockcount.reject')}</Button>
                    </Tooltip>
                  </Space>
                )}
                {detail.data.status === 'PENDING_APPROVAL' && selfReview && (
                  <Typography.Text type="secondary">{t('stockcount.selfSubmitHint')}</Typography.Text>
                )}
              </Flex>
            )}
          </Spin>
        )}
      </Drawer>
      <Modal
        open={!!rejecting}
        title={t('stockcount.rejectTitle', { no: rejecting?.documentNo ?? '' })}
        okText={t('stockcount.rejectOk')}
        okButtonProps={{ danger: true, disabled: !reason.trim() }}
        confirmLoading={reject.isPending}
        onOk={() => rejecting && reject.mutate({ id: rejecting.id, text: reason.trim() })}
        onCancel={() => { setRejecting(null); setReason(''); }}
        destroyOnHidden
      >
        <Input.TextArea
          rows={3}
          maxLength={500}
          value={reason}
          onChange={(event) => setReason(event.target.value)}
          placeholder={t('stockcount.rejectReason')}
        />
      </Modal>
    </div>
  );
}

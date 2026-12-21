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

const STATUS: Record<string, { label: string; tone: string }> = {
  PENDING_APPROVAL: { label: '待审批', tone: 'warning' },
  APPROVED: { label: '已通过', tone: 'success' },
  REJECTED: { label: '已驳回', tone: 'danger' },
};

const fmt = (value: string) => value.replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, '');
const time = (value: string | null | undefined) =>
  value ? new Date(value).toLocaleString('zh-CN', { hour12: false }) : '—';

function statusTag(status: string) {
  const meta = STATUS[status] ?? { label: status, tone: 'neutral' };
  return <Tag bordered={false} style={{ margin: 0, ...statusToneStyle[meta.tone] }}>{meta.label}</Tag>;
}

export function StockCountsPanel() {
  const { message } = App.useApp();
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
      message.success(`盘点单 ${count.documentNo} 已审批通过`);
      qc.setQueryData(['inventory', 'stock-count', count.id], count);
      await refresh();
    },
    onError: (error) => message.error(error instanceof ApiError ? error.message : '审批失败'),
  });
  const reject = useMutation({
    mutationFn: ({ id, text }: { id: string; text: string }) => inventoryApi.rejectStockCount(id, text),
    onSuccess: async (count) => {
      message.success(`盘点单 ${count.documentNo} 已驳回`);
      setRejecting(null);
      setReason('');
      qc.setQueryData(['inventory', 'stock-count', count.id], count);
      await refresh();
    },
    onError: (error) => message.error(error instanceof ApiError ? error.message : '驳回失败'),
  });

  const selfReview = detail.data?.createdBy === myId;
  return (
    <div>
      <div style={{ display: 'flex', gap: 8, marginBottom: 12, flexWrap: 'wrap' }}>
        <Select
          allowClear
          aria-label="盘点单状态"
          placeholder="全部状态"
          style={{ width: 140 }}
          value={status}
          options={Object.entries(STATUS).map(([value, meta]) => ({ value, label: meta.label }))}
          onChange={(value) => { setPage(1); setStatus(value); }}
        />
        <div style={{ flex: 1 }} />
        <Button icon={<ReloadOutlined />} type="text" aria-label="刷新盘点单" onClick={() => void qc.invalidateQueries({ queryKey: ['inventory', 'stock-counts'] })} />
      </div>
      {list.error && <Alert type="error" showIcon message={list.error instanceof ApiError ? list.error.message : '盘点单加载失败'} />}
      <Table<StockCountListItem>
        size="small"
        rowKey="id"
        loading={list.isFetching}
        dataSource={list.data?.items ?? []}
        scroll={{ x: 760 }}
        locale={{ emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无盘点单" /> }}
        pagination={{ current: page, pageSize: 20, showSizeChanger: false, total: list.data?.total, onChange: setPage }}
        columns={[
          { title: '盘点单号', dataIndex: 'documentNo', width: 150 },
          { title: '仓库', dataIndex: 'warehouseName', render: (value: string | null) => value || '—' },
          { title: '盘点日期', dataIndex: 'countDate', width: 110 },
          { title: '明细行', dataIndex: 'lineCount', width: 80, align: 'right' },
          { title: '状态', dataIndex: 'status', width: 90, render: statusTag },
          { title: '提交时间', dataIndex: 'createdAt', width: 160, render: time },
          { title: '审批时间', dataIndex: 'reviewedAt', width: 160, render: time },
          {
            title: '操作',
            width: 90,
            render: (_, row) => <Button type="link" size="small" onClick={() => setDetailId(row.id)}>查看</Button>,
          },
        ]}
      />
      <Drawer open={!!detailId} title="盘点单详情" width={860} onClose={() => setDetailId('')} destroyOnHidden>
        {detail.isError ? (
          <Alert type="error" showIcon message={detail.error instanceof ApiError ? detail.error.message : '盘点单详情加载失败'} />
        ) : (
          <Spin spinning={detail.isFetching}>
            {detail.data && (
              <Flex vertical gap={16}>
                <Descriptions size="small" column={{ xs: 1, sm: 2 }} bordered>
                  <Descriptions.Item label="盘点单号">{detail.data.documentNo}</Descriptions.Item>
                  <Descriptions.Item label="状态">{statusTag(detail.data.status)}</Descriptions.Item>
                  <Descriptions.Item label="仓库">{detail.data.warehouseName || '—'}</Descriptions.Item>
                  <Descriptions.Item label="盘点日期">{detail.data.countDate}</Descriptions.Item>
                  <Descriptions.Item label="提交时间">{time(detail.data.createdAt)}</Descriptions.Item>
                  <Descriptions.Item label="审批时间">{time(detail.data.reviewedAt)}</Descriptions.Item>
                  <Descriptions.Item label="备注" span={2}>{detail.data.remark || '—'}</Descriptions.Item>
                  {detail.data.reviewNote && <Descriptions.Item label="审核意见" span={2}>{detail.data.reviewNote}</Descriptions.Item>}
                </Descriptions>
                <Table<StockCountLineItem>
                  size="small"
                  rowKey="id"
                  pagination={false}
                  dataSource={detail.data.lines}
                  scroll={{ x: 'max-content' }}
                  columns={[
                    { title: '行号', dataIndex: 'lineNo', width: 56 },
                    { title: '物料', render: (_, line) => [line.materialCode, line.materialName].filter(Boolean).join(' ') || '—' },
                    { title: '单位', dataIndex: 'uomCode', render: (value: string | null) => value || '—' },
                    { title: '账面数量', dataIndex: 'systemQty', align: 'right', className: 'num', render: fmt },
                    { title: '实盘数量', dataIndex: 'countedQty', align: 'right', className: 'num', render: fmt },
                    { title: '差异数量', dataIndex: 'diffQty', align: 'right', className: 'num', render: fmt },
                  ]}
                />
                {detail.data.status === 'PENDING_APPROVAL' && canManage && (
                  <Space wrap>
                    <Tooltip title={selfReview ? '盘点申请人不能审批自己的盘点单' : undefined}>
                      <Popconfirm
                        title="确认通过该盘点单并按当前结存生成调整流水？"
                        okText="审批通过"
                        cancelText="返回"
                        disabled={selfReview}
                        onConfirm={() => approve.mutate(detail.data!.id)}
                      >
                        <Button type="primary" icon={<CheckOutlined />} disabled={selfReview} loading={approve.isPending}>审批通过</Button>
                      </Popconfirm>
                    </Tooltip>
                    <Tooltip title={selfReview ? '盘点申请人不能审批自己的盘点单' : undefined}>
                      <Button danger icon={<CloseOutlined />} disabled={selfReview || reject.isPending}
                        onClick={() => { setRejecting(detail.data); setReason(''); }}>驳回</Button>
                    </Tooltip>
                  </Space>
                )}
                {detail.data.status === 'PENDING_APPROVAL' && selfReview && (
                  <Typography.Text type="secondary">该盘点单由你提交，需由其他有库存管理权限的成员审批。</Typography.Text>
                )}
              </Flex>
            )}
          </Spin>
        )}
      </Drawer>
      <Modal
        open={!!rejecting}
        title={`驳回盘点单 ${rejecting?.documentNo ?? ''}`}
        okText="确认驳回"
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
          placeholder="请填写驳回原因（必填）"
        />
      </Modal>
    </div>
  );
}

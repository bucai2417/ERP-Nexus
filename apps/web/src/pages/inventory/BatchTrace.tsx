import { useQuery } from '@tanstack/react-query';
import { Alert, Empty, Input, Space, Table, Tag } from 'antd';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { inventoryApi, type BatchTraceEvent } from '../../services/api';

const BUSINESS_LABEL: Record<string, string> = {
  PURCHASE_IN: '采购入库',
  SALES_OUT: '销售出库',
  SALES_RETURN: '销售退货',
  PURCHASE_RETURN: '采购退货',
  ADJUSTMENT: '盘点调整',
  OPENING: '期初建账',
  OTHER: '其他',
  PRODUCTION_ISSUE: '生产领料',
  PRODUCTION_IN: '生产入库',
};

const SOURCE_LABEL: Record<string, string> = {
  PURCHASE_RECEIPT: '采购收货单',
  DELIVERY: '销售发货单',
  SALES_RETURN: '销售退货单',
  PURCHASE_RETURN: '采购退货单',
  STOCK_TRANSFER: '调拨单',
  STOCK_COUNT: '盘点单',
  OPENING: '期初建账',
  PRODUCTION_ISSUE: '生产工单领料',
  PRODUCTION_COMPLETE: '生产工单完工',
};

const fmt = (v: string) => v.replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, '');
const time = (v: string) => new Date(v).toLocaleString('zh-CN', { hour12: false });

export function BatchTracePanel() {
  const [searched, setSearched] = useState('');
  const q = useQuery({
    queryKey: ['inventory', 'trace', searched],
    queryFn: () => inventoryApi.traceBatch(searched),
    enabled: Boolean(searched),
  });
  const data = q.data;
  const stockTotal = data ? data.stock.reduce((sum, s) => sum + Number(s.quantity), 0).toFixed(6) : '0';

  return (
    <div>
      <Input.Search
        placeholder="输入批次号 / 序列号，回车查询全链路"
        allowClear
        style={{ maxWidth: 360, marginBottom: 12 }}
        onSearch={(v) => setSearched(v.trim())}
      />
      {!searched && (
        <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="输入批次号查看入库来源与出库去向（关联采购收货、销售发货、退货等单据）" />
      )}
      {searched && q.isLoading && <div>查询中…</div>}
      {searched && q.error && <Alert type="error" showIcon message={q.error.message} />}
      {searched && data && (
        <Space direction="vertical" size={12} style={{ width: '100%' }}>
          <Space wrap size={18}>
            <span>批次 <b>{data.batchNo}</b></span>
            <span>累计入库 <b className="num">{fmt(data.inbound)}</b></span>
            <span>累计出库 <b className="num">{fmt(data.outbound)}</b></span>
            <span>当前结存 <b className="num">{fmt(stockTotal)}</b></span>
          </Space>
          {data.stock.length > 0 && (
            <Table
              size="small"
              rowKey={(r) => `${r.warehouseId}-${r.materialId}`}
              pagination={false}
              dataSource={data.stock}
              columns={[
                { title: '仓库', dataIndex: 'warehouseName' },
                { title: '物料编码', dataIndex: 'materialCode' },
                { title: '物料名称', dataIndex: 'materialName' },
                { title: '有效期', dataIndex: 'expiryDate', render: (v: string | null) => v || '—' },
                { title: '结存数量', dataIndex: 'quantity', align: 'right', className: 'num', render: fmt },
              ]}
            />
          )}
          <Table<BatchTraceEvent>
            size="small"
            rowKey="id"
            pagination={false}
            dataSource={data.events}
            scroll={{ x: 'max-content' }}
            locale={{ emptyText: '该批次暂无库存流水' }}
            columns={[
              { title: '时间', dataIndex: 'createdAt', width: 160, render: time },
              { title: '业务类型', dataIndex: 'businessType', width: 90, render: (v: string) => BUSINESS_LABEL[v] ?? v },
              {
                title: '方向',
                dataIndex: 'direction',
                width: 70,
                render: (v: string) => (
                  <Tag bordered={false} color={v === 'IN' ? 'green' : 'blue'} style={{ margin: 0 }}>
                    {v === 'IN' ? '入库' : '出库'}
                  </Tag>
                ),
              },
              { title: '仓库', dataIndex: 'warehouseName', width: 100 },
              { title: '物料', width: 160, render: (_, r) => `${r.materialCode ?? ''} ${r.materialName ?? ''}` },
              { title: '数量', dataIndex: 'quantity', width: 90, align: 'right', className: 'num', render: fmt },
              {
                title: '来源单据',
                width: 170,
                render: (_, r) =>
                  r.sourceType
                    ? `${SOURCE_LABEL[r.sourceType] ?? r.sourceType}${r.sourceNo ? ` ${r.sourceNo}` : ''}`
                    : '—',
              },
              { title: '关联订单', dataIndex: 'orderNo', width: 130, render: (v: string | null, r: BatchTraceEvent) => r.orderId
                ? <Link to={`${r.businessType.startsWith('PURCHASE') ? '/purchase/orders' : '/sales/orders'}?detail=${r.orderId}`}>{v || r.orderNo || '查看'}</Link>
                : (v || '—') },
              { title: '往来单位', dataIndex: 'partyName', width: 130, render: (v: string | null) => v || '—' },
              { title: '备注', dataIndex: 'remark', ellipsis: true, render: (v: string | null) => v || '—' },
            ]}
          />
        </Space>
      )}
    </div>
  );
}

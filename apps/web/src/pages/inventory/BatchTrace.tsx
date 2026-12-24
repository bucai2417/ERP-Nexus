import { useI18n } from '../../i18n';
import { useQuery } from '@tanstack/react-query';
import { Alert, Empty, Input, Space, Table, Tag } from 'antd';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { inventoryApi, type BatchTraceEvent } from '../../services/api';

const BUSINESS_CODES = new Set([
  'PURCHASE_IN',
  'SALES_OUT',
  'SALES_RETURN',
  'PURCHASE_RETURN',
  'ADJUSTMENT',
  'OPENING',
  'OTHER',
  'PRODUCTION_ISSUE',
  'PRODUCTION_IN',
  'QUALITY_IN',
]);

const SOURCE_CODES = new Set([
  'PURCHASE_RECEIPT',
  'DELIVERY',
  'SALES_RETURN',
  'PURCHASE_RETURN',
  'STOCK_TRANSFER',
  'STOCK_COUNT',
  'OPENING',
  'PRODUCTION_ISSUE',
  'PRODUCTION_COMPLETE',
  'QUALITY_INSPECTION',
]);

const fmt = (v: string) => v.replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, '');
const time = (v: string, locale: string) => new Date(v).toLocaleString(locale, { hour12: false });

export function BatchTracePanel() {
  const { t, locale } = useI18n();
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
        placeholder={t('trace.search')}
        allowClear
        style={{ maxWidth: 360, marginBottom: 12 }}
        onSearch={(v) => setSearched(v.trim())}
      />
      {!searched && (
        <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={t('trace.empty')} />
      )}
      {searched && q.isLoading && <div>{t('trace.loading')}</div>}
      {searched && q.error && <Alert type="error" showIcon message={q.error.message} />}
      {searched && data && (
        <Space direction="vertical" size={12} style={{ width: '100%' }}>
          <Space wrap size={18}>
            <span>{t('trace.batch')} <b>{data.batchNo}</b></span>
            <span>{t('trace.inbound')} <b className="num">{fmt(data.inbound)}</b></span>
            <span>{t('trace.outbound')} <b className="num">{fmt(data.outbound)}</b></span>
            <span>{t('trace.onHand')} <b className="num">{fmt(stockTotal)}</b></span>
          </Space>
          {data.stock.length > 0 && (
            <Table
              size="small"
              rowKey={(r) => `${r.warehouseId}-${r.materialId}`}
              pagination={false}
              dataSource={data.stock}
              columns={[
                { title: t('inventory.column.warehouse'), dataIndex: 'warehouseName' },
                { title: t('inventory.column.materialCode'), dataIndex: 'materialCode' },
                { title: t('inventory.column.materialName'), dataIndex: 'materialName' },
                { title: t('inventory.column.expiryDate'), dataIndex: 'expiryDate', render: (v: string | null) => v || '—' },
                { title: t('inventory.column.balanceQty'), dataIndex: 'quantity', align: 'right', className: 'num', render: fmt },
              ]}
            />
          )}
          <Table<BatchTraceEvent>
            size="small"
            rowKey="id"
            pagination={false}
            dataSource={data.events}
            scroll={{ x: 'max-content' }}
            locale={{ emptyText: t('trace.stockEmpty') }}
            columns={[
              { title: t('trace.column.time'), dataIndex: 'createdAt', width: 160, render: (v: string) => time(v, locale) },
              { title: t('inventory.column.businessType'), dataIndex: 'businessType', width: 90, render: (v: string) => (BUSINESS_CODES.has(v) ? t('inventory.movement.' + v) : v) },
              {
                title: t('inventory.column.direction'),
                dataIndex: 'direction',
                width: 70,
                render: (v: string) => (
                  <Tag bordered={false} color={v === 'IN' ? 'green' : 'blue'} style={{ margin: 0 }}>
                    {t(v === 'IN' ? 'inventory.direction.IN' : 'inventory.direction.OUT')}
                  </Tag>
                ),
              },
              { title: t('inventory.column.warehouse'), dataIndex: 'warehouseName', width: 100 },
              { title: t('inventory.column.material'), width: 160, render: (_, r) => `${r.materialCode ?? ''} ${r.materialName ?? ''}` },
              { title: t('inventory.column.quantity'), dataIndex: 'quantity', width: 90, align: 'right', className: 'num', render: fmt },
              {
                title: t('trace.column.source'),
                width: 170,
                render: (_, r) =>
                  r.sourceType
                    ? `${SOURCE_CODES.has(r.sourceType) ? t('trace.source.' + r.sourceType) : r.sourceType}${r.sourceNo ? ` ${r.sourceNo}` : ''}`
                    : '—',
              },
              { title: t('trace.column.order'), dataIndex: 'orderNo', width: 130, render: (v: string | null, r: BatchTraceEvent) => r.orderId
                ? <Link to={`${r.businessType.startsWith('PURCHASE') ? '/purchase/orders' : '/sales/orders'}?detail=${r.orderId}`}>{v || r.orderNo || t('common.view')}</Link>
                : (v || '—') },
              { title: t('trace.column.party'), dataIndex: 'partyName', width: 130, render: (v: string | null) => v || '—' },
              { title: t('common.remark'), dataIndex: 'remark', ellipsis: true, render: (v: string | null) => v || '—' },
            ]}
          />
        </Space>
      )}
    </div>
  );
}

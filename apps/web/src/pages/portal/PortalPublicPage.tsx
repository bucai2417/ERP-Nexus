import { useI18n } from '../../i18n';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { App, Button, Card, Empty, Flex, Input, Popconfirm, Result, Space, Spin, Table, Tag, Typography } from 'antd';
import { useState } from 'react';
import { useParams } from 'react-router-dom';
import { ApiError, portalPublicApi, type PortalOrderView } from '../../services/api';
import { statusToneStyle } from '../../theme';

const { Title, Text } = Typography;

const ORDER_STATUS_CODES = new Set(['DRAFT', 'PENDING_APPROVAL', 'APPROVED', 'COMPLETED', 'CANCELLED']);

const RECORD_CODES = new Set(['PO_CONFIRM', 'STATEMENT_CONFIRM', 'FEEDBACK']);

export function PortalPublicPage() {
  const { token = '' } = useParams();
  const { message } = App.useApp();
  const { t, locale } = useI18n();
  const qc = useQueryClient();
  const [feedback, setFeedback] = useState('');
  const [orderNo, setOrderNo] = useState('');
  const overview = useQuery({
    queryKey: ['portal', 'public', token],
    queryFn: () => portalPublicApi.overview(token),
    enabled: Boolean(token),
    retry: false,
  });
  const invalidate = () => qc.invalidateQueries({ queryKey: ['portal', 'public', token] });
  const confirmOrder = useMutation({
    mutationFn: (id: string) => portalPublicApi.confirmOrder(token, id, ''),
    onSuccess: async (r) => {
      message.success(t(r.alreadyConfirmed ? 'portalPublic.alreadyConfirmed' : 'portalPublic.orderConfirmed'));
      await invalidate();
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : t('portalPublic.confirmFailed')),
  });
  const confirmStatement = useMutation({
    mutationFn: () => portalPublicApi.confirmStatement(token, ''),
    onSuccess: async () => {
      message.success(t('portalPublic.statementDone'));
      await invalidate();
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : t('portalPublic.confirmFailed')),
  });
  const sendFeedback = useMutation({
    mutationFn: () => portalPublicApi.feedback(token, { orderNo, content: feedback }),
    onSuccess: async () => {
      message.success(t('portalPublic.feedbackDone'));
      setFeedback('');
      setOrderNo('');
      await invalidate();
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : t('portalPublic.feedbackFailed')),
  });

  if (overview.isLoading) {
    return (
      <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#F5F6F8' }}>
        <Spin size="large" />
      </div>
    );
  }
  if (overview.isError || !overview.data) {
    return (
      <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#F5F6F8' }}>
        <Result status="404" title={t('portalPublic.invalidTitle')} subTitle={t('portalPublic.invalidSub')} />
      </div>
    );
  }
  const data = overview.data;
  const isSupplier = data.partyType === 'SUPPLIER';

  return (
    <div className="nx-portal-public" style={{ minHeight: '100vh', background: '#F5F6F8', padding: '32px 16px' }}>
      <div style={{ maxWidth: 960, margin: '0 auto' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 18 }}>
          <span className="nx-brand-mark" style={{ width: 34, height: 34, fontSize: 16 }}>
            N
          </span>
          <div>
            <div style={{ fontWeight: 600, fontSize: 16, color: '#0F172A' }}>{t('portalPublic.brand')}</div>
            <Text type="secondary" style={{ fontSize: 12 }}>
              {t(isSupplier ? 'portalPublic.supplierTagline' : 'portalPublic.customerTagline')}
            </Text>
          </div>
        </div>

        <Card size="small">
          <Flex justify="space-between" align="center" wrap gap={12}>
            <div>
              <Title level={4} style={{ margin: 0 }}>
                {data.partyName}
                <Tag style={{ marginLeft: 10, border: 'none', ...statusToneStyle[isSupplier ? 'info' : 'special'] }}>
                  {t(isSupplier ? 'portal.supplier' : 'portal.customer')}
                </Tag>
              </Title>
              <Text type="secondary">{t('portalPublic.scopeNote')}</Text>
            </div>
            <Popconfirm title={t('portalPublic.statementConfirm')} okText={t('portalPublic.statementOk')} onConfirm={() => confirmStatement.mutate()}>
              <Button type="primary" loading={confirmStatement.isPending}>
                {t('portalPublic.statementAction')}
              </Button>
            </Popconfirm>
          </Flex>
        </Card>

        <Card size="small" title={t(isSupplier ? 'portalPublic.purchaseOrders' : 'portalPublic.salesOrders')} style={{ marginTop: 16 }}>
          <Table<PortalOrderView>
            size="small"
            rowKey="id"
            pagination={false}
            scroll={{ x: 'max-content' }}
            dataSource={data.orders}
            locale={{ emptyText: <Empty description={t('portalPublic.noOrders')} image={Empty.PRESENTED_IMAGE_SIMPLE} /> }}
            columns={[
              { title: t('portalPublic.column.no'), dataIndex: 'documentNo' },
              { title: t('inventory.column.businessDate'), dataIndex: 'businessDate', width: 110 },
              {
                title: t('portalPublic.column.status'),
                dataIndex: 'status',
                width: 90,
                render: (v: string) => (
                  <Tag
                    style={{
                      margin: 0,
                      border: 'none',
                      ...statusToneStyle[v === 'APPROVED' ? 'info' : v === 'COMPLETED' ? 'success' : 'neutral'],
                    }}
                  >
                    {ORDER_STATUS_CODES.has(v) ? t('orderStatus.' + v) : v}
                  </Tag>
                ),
              },
              { title: t('portalPublic.column.amount'), align: 'right', className: 'num', render: (_: unknown, r: PortalOrderView) => `${r.totalAmount} ${r.currency}` },
              {
                title: t('portalPublic.column.confirmed'),
                width: 130,
                render: (_: unknown, r: PortalOrderView) =>
                  r.confirmed ? (
                    <Tag color="green" bordered={false}>
                      {t('portalPublic.confirmed')}
                    </Tag>
                  ) : isSupplier && ['APPROVED', 'COMPLETED'].includes(r.status) ? (
                    <Popconfirm title={t('portalPublic.orderConfirm', { no: r.documentNo })} okText={t('portalPublic.orderOk')} onConfirm={() => confirmOrder.mutate(r.id)}>
                      <Button size="small" type="primary" loading={confirmOrder.isPending && confirmOrder.variables === r.id}>
                        {t('portalPublic.orderAction')}
                      </Button>
                    </Popconfirm>
                  ) : (
                    <Tag bordered={false}>—</Tag>
                  ),
              },
            ]}
          />
        </Card>

        <Card size="small" title={t('portalPublic.feedbackTitle')} style={{ marginTop: 16 }}>
          <Flex vertical gap={10}>
            <Input
              placeholder={t('portalPublic.feedbackOrderNo')}
              value={orderNo}
              onChange={(e) => setOrderNo(e.target.value)}
              style={{ maxWidth: 320 }}
            />
            <Input.TextArea
              rows={3}
              maxLength={500}
              placeholder={t('portalPublic.feedbackPlaceholder')}
              value={feedback}
              onChange={(e) => setFeedback(e.target.value)}
            />
            <div>
              <Button
                type="primary"
                loading={sendFeedback.isPending}
                disabled={!feedback.trim()}
                onClick={() => sendFeedback.mutate()}
              >
                {t('portalPublic.feedbackSubmit')}
              </Button>
            </div>
          </Flex>
        </Card>

        <Card size="small" title={t('portalPublic.recordsTitle')} style={{ marginTop: 16 }}>
          {data.records.length ? (
            data.records.map((r) => (
              <div key={r.id} style={{ padding: '8px 0', borderBottom: '1px solid #F1F2F4' }}>
                <Space wrap>
                  <Tag bordered={false}>{RECORD_CODES.has(r.action) ? t('portalPublic.record.' + r.action) : r.action}</Tag>
                  {r.orderNo && <Text strong>{r.orderNo}</Text>}
                  {r.remark && <Text>{r.remark}</Text>}
                  <Text type="secondary" style={{ fontSize: 12 }}>
                    {new Date(r.createdAt).toLocaleString(locale, { hour12: false })}
                  </Text>
                </Space>
              </div>
            ))
          ) : (
            <Empty description={t('portalPublic.noRecords')} image={Empty.PRESENTED_IMAGE_SIMPLE} />
          )}
        </Card>
      </div>
    </div>
  );
}

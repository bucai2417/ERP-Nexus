import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { App, Button, Card, Empty, Flex, Input, Popconfirm, Result, Space, Spin, Table, Tag, Typography } from 'antd';
import { useState } from 'react';
import { useParams } from 'react-router-dom';
import { ApiError, portalPublicApi, type PortalOrderView } from '../../services/api';
import { statusToneStyle } from '../../theme';

const { Title, Text } = Typography;

const ORDER_STATUS_LABEL: Record<string, string> = {
  DRAFT: '草稿',
  PENDING_APPROVAL: '审批中',
  APPROVED: '已批准',
  COMPLETED: '已完成',
  CANCELLED: '已取消',
};

const RECORD_LABEL: Record<string, string> = {
  PO_CONFIRM: '采购订单确认',
  STATEMENT_CONFIRM: '对账确认',
  FEEDBACK: '质量反馈',
};

export function PortalPublicPage() {
  const { token = '' } = useParams();
  const { message } = App.useApp();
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
      message.success(r.alreadyConfirmed ? '该订单已确认过' : '订单已确认');
      await invalidate();
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : '确认失败'),
  });
  const confirmStatement = useMutation({
    mutationFn: () => portalPublicApi.confirmStatement(token, ''),
    onSuccess: async () => {
      message.success('已确认对账');
      await invalidate();
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : '确认失败'),
  });
  const sendFeedback = useMutation({
    mutationFn: () => portalPublicApi.feedback(token, { orderNo, content: feedback }),
    onSuccess: async () => {
      message.success('反馈已提交');
      setFeedback('');
      setOrderNo('');
      await invalidate();
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : '提交失败'),
  });

  if (overview.isLoading) {
    return (
      <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#F5F6FA' }}>
        <Spin size="large" />
      </div>
    );
  }
  if (overview.isError || !overview.data) {
    return (
      <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#F5F6FA' }}>
        <Result status="404" title="门户链接无效或已过期" subTitle="请联系您的对接企业重新获取授权链接" />
      </div>
    );
  }
  const data = overview.data;
  const isSupplier = data.partyType === 'SUPPLIER';

  return (
    <div style={{ minHeight: '100vh', background: '#F5F6FA', padding: '32px 16px' }}>
      <div style={{ maxWidth: 960, margin: '0 auto' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 18 }}>
          <span
            style={{
              width: 34,
              height: 34,
              borderRadius: 10,
              background: 'linear-gradient(135deg, #4F5BE8 0%, #7C86FF 100%)',
              color: '#fff',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontWeight: 700,
              fontSize: 16,
            }}
          >
            N
          </span>
          <div>
            <div style={{ fontWeight: 700, fontSize: 16, color: '#0F172A' }}>Nexus 供应链协同门户</div>
            <Text type="secondary" style={{ fontSize: 12 }}>
              {isSupplier ? '供应商协同 · 采购订单确认 / 对账 / 质量反馈' : '客户协同 · 订单查看 / 对账 / 反馈'}
            </Text>
          </div>
        </div>

        <Card size="small">
          <Flex justify="space-between" align="center" wrap gap={12}>
            <div>
              <Title level={4} style={{ margin: 0 }}>
                {data.partyName}
                <Tag style={{ marginLeft: 10, border: 'none', ...statusToneStyle[isSupplier ? 'info' : 'special'] }}>
                  {isSupplier ? '供应商' : '客户'}
                </Tag>
              </Title>
              <Text type="secondary">本链接仅授权访问该主体名下的业务单据</Text>
            </div>
            <Popconfirm title="确认本月对账无误？" okText="确认对账" onConfirm={() => confirmStatement.mutate()}>
              <Button type="primary" loading={confirmStatement.isPending}>
                对账确认
              </Button>
            </Popconfirm>
          </Flex>
        </Card>

        <Card size="small" title={isSupplier ? '采购订单' : '销售订单'} style={{ marginTop: 16 }}>
          <Table<PortalOrderView>
            size="small"
            rowKey="id"
            pagination={false}
            dataSource={data.orders}
            locale={{ emptyText: <Empty description="暂无订单" image={Empty.PRESENTED_IMAGE_SIMPLE} /> }}
            columns={[
              { title: '单号', dataIndex: 'documentNo' },
              { title: '业务日期', dataIndex: 'businessDate', width: 110 },
              {
                title: '状态',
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
                    {ORDER_STATUS_LABEL[v] ?? v}
                  </Tag>
                ),
              },
              { title: '金额', align: 'right', className: 'num', render: (_: unknown, r: PortalOrderView) => `${r.totalAmount} ${r.currency}` },
              {
                title: '确认状态',
                width: 130,
                render: (_: unknown, r: PortalOrderView) =>
                  r.confirmed ? (
                    <Tag color="green" bordered={false}>
                      已确认
                    </Tag>
                  ) : isSupplier && ['APPROVED', 'COMPLETED'].includes(r.status) ? (
                    <Popconfirm title={`确认采购订单 ${r.documentNo}？`} okText="确认订单" onConfirm={() => confirmOrder.mutate(r.id)}>
                      <Button size="small" type="primary" loading={confirmOrder.isPending && confirmOrder.variables === r.id}>
                        确认订单
                      </Button>
                    </Popconfirm>
                  ) : (
                    <Tag bordered={false}>—</Tag>
                  ),
              },
            ]}
          />
        </Card>

        <Card size="small" title="质量反馈 / 留言" style={{ marginTop: 16 }}>
          <Flex vertical gap={10}>
            <Input
              placeholder="关联单号（可选）"
              value={orderNo}
              onChange={(e) => setOrderNo(e.target.value)}
              style={{ maxWidth: 320 }}
            />
            <Input.TextArea
              rows={3}
              maxLength={500}
              placeholder="请描述质量问题、交期说明或其他反馈"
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
                提交反馈
              </Button>
            </div>
          </Flex>
        </Card>

        <Card size="small" title="确认与反馈记录" style={{ marginTop: 16 }}>
          {data.records.length ? (
            data.records.map((r) => (
              <div key={r.id} style={{ padding: '8px 0', borderBottom: '1px solid #F1F5F9' }}>
                <Space wrap>
                  <Tag bordered={false}>{RECORD_LABEL[r.action] ?? r.action}</Tag>
                  {r.orderNo && <Text strong>{r.orderNo}</Text>}
                  {r.remark && <Text>{r.remark}</Text>}
                  <Text type="secondary" style={{ fontSize: 12 }}>
                    {new Date(r.createdAt).toLocaleString('zh-CN', { hour12: false })}
                  </Text>
                </Space>
              </div>
            ))
          ) : (
            <Empty description="暂无记录" image={Empty.PRESENTED_IMAGE_SIMPLE} />
          )}
        </Card>
      </div>
    </div>
  );
}

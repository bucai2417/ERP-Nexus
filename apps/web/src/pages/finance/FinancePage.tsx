import {
  AccountBookOutlined,
  ArrowDownOutlined,
  ArrowUpOutlined,
  CheckCircleOutlined,
  ClockCircleOutlined,
  PlusOutlined,
  WalletOutlined,
} from '@ant-design/icons';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Alert,
  App,
  Button,
  Card,
  Col,
  Empty,
  Form,
  Input,
  Modal,
  Popconfirm,
  Result,
  Row,
  Select,
  Space,
  Table,
  Tabs,
  Tag,
  Tooltip,
  Typography,
} from 'antd';
import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { PERMISSIONS } from '@nexus/shared';
import {
  ApiError,
  authApi,
  financeApi,
  fundsApi,
  type FinanceLedgerItem,
  type FinancePaymentItem,
} from '../../services/api';
import { statusToneStyle } from '../../theme';
import { InvoiceTab, JournalTab, TrialBalanceTab } from './LedgerPanels';
import { AccountingPeriodsTab } from './AccountingPeriodsTab';
import { FinancialStatementsTab } from './FinancialStatementsTab';

const { Title, Text } = Typography;

function decimalText(value: string) {
  const [whole, rest] = value.split('.');
  const fraction = rest?.replace(/0+$/, '');
  return whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',') + (fraction ? `.${fraction}` : '');
}

function today() {
  return new Intl.DateTimeFormat('sv-SE').format(new Date());
}

const PAY_STATUS: Record<string, { label: string; tone: string }> = {
  UNPAID: { label: '未结清', tone: 'warning' },
  PARTIAL: { label: '部分结算', tone: 'info' },
  PAID: { label: '已结清', tone: 'success' },
};
const METHOD_LABEL: Record<string, string> = {
  TRANSFER: '银行转账',
  CASH: '现金',
  CHECK: '支票',
  OTHER: '其他',
};
const PAYMENT_STATUS: Record<string, { label: string; tone: string }> = {
  PENDING_APPROVAL: { label: '待审批', tone: 'warning' },
  APPROVED: { label: '已通过', tone: 'success' },
  REJECTED: { label: '已驳回', tone: 'danger' },
};

function FinanceStat({
  icon,
  tint,
  label,
  value,
  currency,
  sub,
}: {
  icon: React.ReactNode;
  tint: { background: string; color: string };
  label: string;
  value: string;
  currency?: string;
  sub?: string;
}) {
  return (
    <div className="nx-stat">
      <div className="nx-stat-top">
        <span className="nx-stat-label">{label}</span>
        <span className="nx-stat-icon" style={tint}>
          {icon}
        </span>
      </div>
      <div className="nx-stat-value">
        {value}
        {currency ? <small>{currency}</small> : null}
      </div>
      {sub ? <div className="nx-stat-sub">{sub}</div> : null}
    </div>
  );
}

type ModalState = { direction: 'RECEIPT' | 'PAYMENT'; item?: FinanceLedgerItem };

function PaymentModal({ state, onClose }: { state: ModalState; onClose: () => void }) {
  const { message } = App.useApp();
  const qc = useQueryClient();
  const [form] = Form.useForm<{ sourceId: string; amount: string; paymentDate: string; method: string; accountId?: string; remark?: string }>();
  const isReceipt = state.direction === 'RECEIPT';
  const label = isReceipt ? '收款' : '付款';

  const list = useQuery({
    queryKey: ['finance', isReceipt ? 'receivables' : 'payables', 'options'],
    queryFn: () =>
      isReceipt ? financeApi.receivables({ page: 1, size: 100 }) : financeApi.payables({ page: 1, size: 100 }),
  });
  const accounts = useQuery({ queryKey: ['funds', 'accounts', 'options'], queryFn: fundsApi.accounts });
  const accountOptions = (accounts.data?.items ?? [])
    .filter((a) => a.status === 'ACTIVE')
    .map((a) => ({ value: a.id, label: `${a.accountCode} · ${a.accountName}（${a.currency}）` }));
  const options = (list.data?.items ?? []).filter((x) => x.paymentStatus !== 'PAID');
  const selectedId = Form.useWatch('sourceId', form);
  const selected = state.item ?? options.find((x) => x.id === selectedId);

  const create = useMutation({
    mutationFn: (values: { sourceId: string; amount: string; paymentDate: string; method: string; accountId?: string; remark?: string }) =>
      financeApi.createPayment({
        direction: state.direction,
        sourceType: isReceipt ? 'SALES_ORDER' : 'PURCHASE_ORDER',
        sourceId: values.sourceId,
        amount: String(values.amount),
        paymentDate: values.paymentDate,
        method: values.method,
        accountId: values.accountId || undefined,
        remark: values.remark ?? '',
      }),
    onSuccess: async (p) => {
      if (p.status === 'PENDING_APPROVAL') {
        message.success(`付款申请 ${p.paymentNo} 已提交，等待审批`);
      } else {
        message.success(`${label}登记成功：${p.paymentNo}，剩余未结 ${decimalText(p.outstandingAfter)}`);
      }
      await qc.invalidateQueries({ queryKey: ['finance'] });
      await qc.invalidateQueries({ queryKey: ['funds'] });
      await qc.invalidateQueries({ queryKey: ['overview'] });
      onClose();
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : '登记失败，请稍后重试'),
  });

  return (
    <Modal
      open
      title={`登记${label}`}
      onOk={form.submit}
      okText={isReceipt ? '确认收款' : '提交付款申请'}
      confirmLoading={create.isPending}
      onCancel={onClose}
      destroyOnHidden
      maskClosable={false}
    >
      {!isReceipt && (
        <Alert
          type="info"
          showIcon
          style={{ marginBottom: 12 }}
          message="付款提交后需由其他有权限成员审批通过，审批通过后才计入已付并生成记账凭证。"
        />
      )}
      <Form
        form={form}
        layout="vertical"
        initialValues={{
          sourceId: state.item?.id,
          amount: state.item?.outstandingAmount,
          paymentDate: today(),
          method: 'TRANSFER',
        }}
        onFinish={(v) => create.mutate(v)}
      >
        <Form.Item
          name="sourceId"
          label={isReceipt ? '销售订单' : '采购订单'}
          rules={[{ required: true, message: `请选择${isReceipt ? '销售' : '采购'}订单` }]}
        >
          <Select
            disabled={Boolean(state.item)}
            loading={list.isLoading}
            showSearch
            optionFilterProp="label"
            placeholder="选择已批准或有未结余额的单据"
            options={options.map((x) => ({
              value: x.id,
              label: `${x.documentNo} · ${x.partyName ?? ''} · 未结 ${decimalText(x.outstandingAmount)}`,
            }))}
            onChange={(id: string) => {
              const row = options.find((o) => o.id === id);
              if (row) form.setFieldValue('amount', row.outstandingAmount);
            }}
          />
        </Form.Item>
        <Row gutter={12}>
          <Col span={12}>
            <Form.Item
              name="amount"
              label="金额"
              rules={[
                { required: true, message: '请输入金额' },
                { pattern: /^(?=.*[1-9])\d{1,14}(\.\d{1,6})?$/, message: '金额须大于 0，最多 6 位小数' },
              ]}
            >
              <Input className="num" inputMode="decimal" />
            </Form.Item>
          </Col>
          <Col span={12}>
            <Form.Item name="paymentDate" label="日期" rules={[{ required: true, message: '必填' }]}>
              <Input type="date" />
            </Form.Item>
          </Col>
        </Row>
        <Form.Item name="method" label="结算方式">
          <Select options={Object.entries(METHOD_LABEL).map(([value, text]) => ({ value, label: text }))} />
        </Form.Item>
        <Form.Item name="accountId" label="资金账户（可选）">
          <Select
            allowClear
            loading={accounts.isLoading}
            placeholder="选择收付款资金账户，用于账户余额与流水匹配"
            options={accountOptions}
          />
        </Form.Item>
        <Form.Item name="remark" label="备注">
          <Input maxLength={1000} placeholder="可选" />
        </Form.Item>
        {selected && (
          <div style={{ fontSize: 13, background: '#F8FAFC', borderRadius: 10, padding: '8px 12px' }}>
            <Text type="secondary">当前单据未结余额：</Text>
            <span className="num" style={{ fontWeight: 600 }}>{decimalText(selected.outstandingAmount)}</span>{' '}
            {selected.currency}
            {selected.partyName ? <Text type="secondary"> · {selected.partyName}</Text> : null}
          </div>
        )}
      </Form>
    </Modal>
  );
}

export function FinancePage() {
  const me = useQuery({ queryKey: ['me'], queryFn: authApi.me });
  const permissions = new Set(me.data?.user.permissions ?? []);
  const isAdmin = (me.data?.user.roles ?? []).includes('ADMIN');
  const has = (code: string) => isAdmin || permissions.has(code);
  const canPayment = has(PERMISSIONS.FINANCE_PAYMENT_VIEW);
  const canLedger = has(PERMISSIONS.FINANCE_LEDGER_VIEW);
  const canInvoice = has(PERMISSIONS.FINANCE_INVOICE_VIEW);
  const canPeriod = has(PERMISSIONS.FINANCE_PERIOD_VIEW);
  const canView = canPayment || canLedger || canInvoice || canPeriod;
  const canManage = has(PERMISSIONS.FINANCE_PAYMENT_MANAGE);
  const { message } = App.useApp();
  const qc = useQueryClient();
  const myId = me.data?.user.userId;

  const [searchParams, setSearchParams] = useSearchParams();
  const tabParam = searchParams.get('tab');
  const tabItems = [
    ...(canPayment
      ? [
          { key: 'receivables', label: '应收台账' },
          { key: 'payables', label: '应付台账' },
          { key: 'payments', label: '收付款记录' },
        ]
      : []),
    ...(canLedger
      ? [
          { key: 'journal', label: '记账凭证' },
          { key: 'trial', label: '科目余额' },
          { key: 'statements', label: '财务报表' },
        ]
      : []),
    ...(canInvoice ? [{ key: 'invoices', label: '发票' }] : []),
    ...(canPeriod ? [{ key: 'periods', label: '会计期间' }] : []),
  ];
  const activeTab = tabItems.some((item) => item.key === tabParam) ? tabParam! : (tabItems[0]?.key ?? 'receivables');
  const [page, setPage] = useState(1);
  const [keyword, setKeyword] = useState('');
  const [paymentPage, setPaymentPage] = useState(1);
  const [modal, setModal] = useState<ModalState | null>(null);
  const [rejectPayment, setRejectPayment] = useState<FinancePaymentItem | null>(null);
  const [rejectReason, setRejectReason] = useState('');

  const summary = useQuery({ queryKey: ['finance', 'summary'], queryFn: financeApi.summary, enabled: canPayment });
  const receivables = useQuery({
    queryKey: ['finance', 'receivables', page, keyword],
    queryFn: () => financeApi.receivables({ page, size: 20, keyword }),
    enabled: canPayment && activeTab === 'receivables',
  });
  const payables = useQuery({
    queryKey: ['finance', 'payables', page, keyword],
    queryFn: () => financeApi.payables({ page, size: 20, keyword }),
    enabled: canPayment && activeTab === 'payables',
  });
  const payments = useQuery({
    queryKey: ['finance', 'payments', paymentPage],
    queryFn: () => financeApi.payments({ page: paymentPage, size: 20 }),
    enabled: canPayment && activeTab === 'payments',
  });
  const paymentAction = useMutation({
    mutationFn: ({ id, action, reason }: { id: string; action: 'approve' | 'reject'; reason?: string }) =>
      action === 'approve' ? financeApi.approvePayment(id, reason ?? '') : financeApi.rejectPayment(id, reason ?? ''),
    onSuccess: async (_, { action }) => {
      message.success(action === 'approve' ? '付款已审批通过' : '付款已驳回');
      setRejectPayment(null);
      setRejectReason('');
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['finance'] }),
        qc.invalidateQueries({ queryKey: ['funds'] }),
        qc.invalidateQueries({ queryKey: ['overview'] }),
      ]);
    },
    onError: (error) => message.error(error instanceof ApiError ? error.message : '付款审批失败'),
  });

  if (me.isLoading) return null;
  if (!canView) return <Result status="403" title="没有财务相关查看权限" />;

  const s = summary.data;
  const ledger = activeTab === 'receivables' ? receivables : payables;
  const ledgerLabel = activeTab === 'receivables' ? '客户' : '供应商';

  const ledgerColumns = [
    { title: '单据号', dataIndex: 'documentNo', width: 155 },
    { title: ledgerLabel, dataIndex: 'partyName', width: 200, ellipsis: true, render: (v: string | null) => v ?? '—' },
    { title: '业务日期', dataIndex: 'businessDate', width: 112 },
    { title: '单据金额', dataIndex: 'totalAmount', width: 120, align: 'right' as const, className: 'num', render: decimalText },
    { title: activeTab === 'receivables' ? '已收' : '已付', dataIndex: 'paidAmount', width: 120, align: 'right' as const, className: 'num', render: decimalText },
    { title: '未结', dataIndex: 'outstandingAmount', width: 120, align: 'right' as const, className: 'num', render: decimalText },
    {
      title: '结算状态',
      dataIndex: 'paymentStatus',
      width: 104,
      render: (v: string) => {
        const meta = PAY_STATUS[v] ?? { label: v, tone: 'neutral' };
        return <Tag style={{ margin: 0, border: 'none', ...statusToneStyle[meta.tone] }}>{meta.label}</Tag>;
      },
    },
    {
      title: '操作',
      width: 110,
      render: (_: unknown, r: FinanceLedgerItem) =>
        r.paymentStatus !== 'PAID' && canManage ? (
          <Button
            size="small"
            type="link"
            onClick={() => setModal({ direction: activeTab === 'receivables' ? 'RECEIPT' : 'PAYMENT', item: r })}
          >
            登记{activeTab === 'receivables' ? '收款' : '付款'}
          </Button>
        ) : (
          <span style={{ color: '#CBD5E1' }}>—</span>
        ),
    },
  ];

  return (
    <div>
      <div className="nx-heading">
        <div>
          <Title level={4}>财务管理</Title>
          <Text type="secondary" style={{ fontSize: 13 }}>应收应付台账、收付款核销、记账凭证、财务报表与月度会计期间统一管控</Text>
        </div>
        {canManage && (
          <Space>
            <Button icon={<PlusOutlined />} onClick={() => setModal({ direction: 'PAYMENT' })}>
              登记付款
            </Button>
            <Button type="primary" icon={<PlusOutlined />} onClick={() => setModal({ direction: 'RECEIPT' })}>
              登记收款
            </Button>
          </Space>
        )}
      </div>

      {canPayment && (
        <>
      <div className="nx-metrics">
        <FinanceStat
          icon={<WalletOutlined />}
          tint={{ background: '#EEF2FF', color: '#4F46E5' }}
          label="应收总额"
          value={s ? decimalText(s.receivableTotal) : '—'}
          currency="CNY"
          sub={s ? `已收 ${decimalText(s.receivedTotal)} · 回款率 ${s.collectionRate}%` : undefined}
        />
        <FinanceStat
          icon={<ClockCircleOutlined />}
          tint={{ background: '#FFF6E6', color: '#D97706' }}
          label="未收金额"
          value={s ? decimalText(s.receivableOutstanding) : '—'}
          currency="CNY"
          sub="已批准/完成销售订单未结"
        />
        <FinanceStat
          icon={<AccountBookOutlined />}
          tint={{ background: '#F1EBFF', color: '#7C3AED' }}
          label="应付总额"
          value={s ? decimalText(s.payableTotal) : '—'}
          currency="CNY"
          sub={s ? `已付 ${decimalText(s.paidTotal)}` : undefined}
        />
        <FinanceStat
          icon={<ArrowDownOutlined />}
          tint={{ background: '#E7F7EE', color: '#16A34A' }}
          label="未付金额"
          value={s ? decimalText(s.payableOutstanding) : '—'}
          currency="CNY"
          sub="已批准/完成采购订单未结"
        />
      </div>

      {s?.mixedCurrency && (
        <div style={{ fontSize: 12, color: '#D97706', marginBottom: 12 }}>
          当前法人存在多币种单据，以上合计未做汇率折算，仅供参考（按原始金额直接相加）。
        </div>
      )}
        </>
      )}

      <Card size="small" className="nx-table">
        <Tabs
          activeKey={activeTab}
          onChange={(v) => {
            setSearchParams((prev) => {
              const next = new URLSearchParams(prev);
              next.set('tab', v);
              next.delete('keyword');
              return next;
            });
            setPage(1);
            setKeyword('');
            setPaymentPage(1);
          }}
          items={tabItems}
          tabBarExtraContent={
            (activeTab === 'receivables' || activeTab === 'payables') ? (
              <Input.Search
                key={activeTab}
                allowClear
                placeholder="搜索单据号 / 往来单位"
                style={{ width: 240 }}
                onSearch={(v) => {
                  setPage(1);
                  setKeyword(v.trim());
                }}
              />
            ) : undefined
          }
        />
        {(activeTab === 'receivables' || activeTab === 'payables') ? (
          <Table<FinanceLedgerItem>
            size="small"
            rowKey="id"
            loading={ledger.isFetching}
            dataSource={ledger.data?.items ?? []}
            columns={ledgerColumns}
            scroll={{ x: 960 }}
            pagination={{
              current: page,
              pageSize: 20,
              showSizeChanger: false,
              total: ledger.data?.total,
              showTotal: (n) => `共 ${n} 条`,
              onChange: setPage,
            }}
            locale={{ emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无已批准的业务单据" /> }}
          />
        ) : activeTab === 'payments' ? (
          <Table<FinancePaymentItem>
            size="small"
            rowKey="id"
            loading={payments.isFetching}
            dataSource={payments.data?.items ?? []}
            scroll={{ x: 980 }}
            pagination={{
              current: paymentPage,
              pageSize: 20,
              showSizeChanger: false,
              total: payments.data?.total,
              showTotal: (n) => `共 ${n} 条`,
              onChange: setPaymentPage,
            }}
            locale={{ emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无收付款记录" /> }}
            columns={[
              { title: '单号', dataIndex: 'paymentNo', width: 140 },
              {
                title: '类型',
                dataIndex: 'direction',
                width: 70,
                render: (v: string) => (
                  <Tag
                    style={{ margin: 0, border: 'none', ...statusToneStyle[v === 'RECEIPT' ? 'success' : 'special'] }}
                  >
                    {v === 'RECEIPT' ? '收款' : '付款'}
                  </Tag>
                ),
              },
              {
                title: '状态',
                dataIndex: 'status',
                width: 90,
                render: (v: string) => {
                  const meta = PAYMENT_STATUS[v] ?? { label: v, tone: 'neutral' };
                  return <Tag bordered={false} style={{ margin: 0, ...statusToneStyle[meta.tone] }}>{meta.label}</Tag>;
                },
              },
              { title: '来源单据', dataIndex: 'sourceNo', width: 145 },
              { title: '往来单位', dataIndex: 'counterpartyName', width: 190, ellipsis: true, render: (v: string | null) => v ?? '—' },
              { title: '金额', dataIndex: 'amount', width: 110, align: 'right' as const, className: 'num', render: decimalText },
              { title: '日期', dataIndex: 'paymentDate', width: 100 },
              { title: '方式', dataIndex: 'method', width: 90, render: (v: string) => METHOD_LABEL[v] ?? v },
              { title: '备注', dataIndex: 'remark', ellipsis: true, render: (v: string | null) => v || '—' },
              ...(canManage
                ? [{
                    title: '操作',
                    width: 130,
                    render: (_: unknown, r: FinancePaymentItem) => {
                      if (r.direction !== 'PAYMENT' || r.status !== 'PENDING_APPROVAL') {
                        return <span style={{ color: '#CBD5E1' }}>—</span>;
                      }
                      const self = r.createdBy === myId;
                      const busy = paymentAction.isPending && paymentAction.variables?.id === r.id;
                      return (
                        <Tooltip title={self ? '不能审批自己提交的付款' : undefined}>
                          <Space size={0}>
                            <Popconfirm
                              title="确认审批通过该付款？"
                              okText="审批通过"
                              cancelText="返回"
                              disabled={self || busy}
                              onConfirm={() => paymentAction.mutate({ id: r.id, action: 'approve' })}
                            >
                              <Button size="small" type="link" disabled={self || busy}
                                loading={busy && paymentAction.variables?.action === 'approve'}>通过</Button>
                            </Popconfirm>
                            <Button size="small" type="link" danger disabled={self || busy}
                              onClick={() => { setRejectPayment(r); setRejectReason(''); }}>驳回</Button>
                          </Space>
                        </Tooltip>
                      );
                    },
                  }]
                : []),
            ]}
          />
        ) : activeTab === 'journal' ? (
          <JournalTab />
        ) : activeTab === 'trial' ? (
          <TrialBalanceTab />
        ) : activeTab === 'statements' ? (
          <FinancialStatementsTab />
        ) : activeTab === 'periods' ? (
          <AccountingPeriodsTab />
        ) : (
          <InvoiceTab />
        )}
      </Card>

      {modal && <PaymentModal state={modal} onClose={() => setModal(null)} />}
      {rejectPayment && (
        <Modal
          open
          title={`驳回付款 ${rejectPayment.paymentNo}`}
          okText="确认驳回"
          okButtonProps={{ danger: true, disabled: !rejectReason.trim() }}
          confirmLoading={paymentAction.isPending}
          onOk={() => paymentAction.mutate({ id: rejectPayment.id, action: 'reject', reason: rejectReason.trim() })}
          onCancel={() => { setRejectPayment(null); setRejectReason(''); }}
          destroyOnHidden
        >
          <Input.TextArea
            rows={3}
            maxLength={500}
            value={rejectReason}
            onChange={(event) => setRejectReason(event.target.value)}
            placeholder="请填写驳回原因（必填）"
          />
        </Modal>
      )}
    </div>
  );
}

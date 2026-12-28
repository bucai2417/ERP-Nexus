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
import { useI18n } from '../../i18n';
import { InvoiceTab, JournalTab, TrialBalanceTab } from './LedgerPanels';
import { AccountingPeriodsTab } from './AccountingPeriodsTab';
import { FinancialStatementsTab } from './FinancialStatementsTab';
import { ConsolidationTab } from './ConsolidationTab';

const { Title, Text } = Typography;

function decimalText(value: string) {
  const [whole, rest] = value.split('.');
  const fraction = rest?.replace(/0+$/, '');
  return whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',') + (fraction ? `.${fraction}` : '');
}

function today() {
  return new Intl.DateTimeFormat('sv-SE').format(new Date());
}

const PAY_STATUS_TONE: Record<string, string> = { UNPAID: 'warning', PARTIAL: 'info', PAID: 'success' };
const PAYMENT_STATUS_TONE: Record<string, string> = { PENDING_APPROVAL: 'warning', APPROVED: 'success', REJECTED: 'danger' };
const METHOD_CODES = ['TRANSFER', 'CASH', 'CHECK', 'OTHER'];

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
  const { t } = useI18n();
  const qc = useQueryClient();
  const [form] = Form.useForm<{ sourceId: string; amount: string; paymentDate: string; method: string; accountId?: string; remark?: string }>();
  const isReceipt = state.direction === 'RECEIPT';
  const label = t(`finance.direction.${state.direction}`);
  const sourceLabel = t(`finance.modal.source.${state.direction}`);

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
        message.success(t('finance.modal.pendingSuccess', { no: p.paymentNo }));
      } else {
        message.success(t('finance.modal.success', { label, no: p.paymentNo, amount: decimalText(p.outstandingAfter) }));
      }
      await qc.invalidateQueries({ queryKey: ['finance'] });
      await qc.invalidateQueries({ queryKey: ['funds'] });
      await qc.invalidateQueries({ queryKey: ['overview'] });
      onClose();
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : t('finance.modal.failed')),
  });

  return (
    <Modal
      open
      title={t('finance.modal.title', { label })}
      onOk={form.submit}
      okText={t(`finance.modal.ok.${state.direction}`)}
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
          message={t('finance.modal.approvalNotice')}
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
          label={sourceLabel}
          rules={[{ required: true, message: t('finance.modal.sourceRequired', { label: sourceLabel }) }]}
        >
          <Select
            disabled={Boolean(state.item)}
            loading={list.isLoading}
            showSearch
            optionFilterProp="label"
            placeholder={t('finance.modal.sourcePlaceholder')}
            options={options.map((x) => ({
              value: x.id,
              label: t('finance.modal.optionLabel', { no: x.documentNo, party: x.partyName ?? '', amount: decimalText(x.outstandingAmount) }),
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
              label={t('common.amount')}
              rules={[
                { required: true, message: t('finance.modal.amountRequired') },
                { pattern: /^(?=.*[1-9])\d{1,14}(\.\d{1,6})?$/, message: t('finance.modal.amountPattern') },
              ]}
            >
              <Input className="num" inputMode="decimal" />
            </Form.Item>
          </Col>
          <Col span={12}>
            <Form.Item name="paymentDate" label={t('finance.payment.date')} rules={[{ required: true, message: t('finance.modal.dateRequired') }]}>
              <Input type="date" />
            </Form.Item>
          </Col>
        </Row>
        <Form.Item name="method" label={t('finance.modal.method')}>
          <Select options={METHOD_CODES.map((value) => ({ value, label: t(`finance.method.${value}`) }))} />
        </Form.Item>
        <Form.Item name="accountId" label={t('finance.modal.account')}>
          <Select
            allowClear
            loading={accounts.isLoading}
            placeholder={t('finance.modal.accountPlaceholder')}
            options={accountOptions}
          />
        </Form.Item>
        <Form.Item name="remark" label={t('common.remark')}>
          <Input maxLength={1000} placeholder={t('finance.modal.remarkPlaceholder')} />
        </Form.Item>
        {selected && (
          <div style={{ fontSize: 13, background: '#F8FAFC', borderRadius: 10, padding: '8px 12px' }}>
            <Text type="secondary">{t('finance.modal.outstanding')}</Text>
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
  const { t } = useI18n();
  const me = useQuery({ queryKey: ['me'], queryFn: authApi.me });
  const permissions = new Set(me.data?.user.permissions ?? []);
  const isAdmin = (me.data?.user.roles ?? []).includes('ADMIN');
  const has = (code: string) => isAdmin || permissions.has(code);
  const canPayment = has(PERMISSIONS.FINANCE_PAYMENT_VIEW);
  const canLedger = has(PERMISSIONS.FINANCE_LEDGER_VIEW);
  const canInvoice = has(PERMISSIONS.FINANCE_INVOICE_VIEW);
  const canPeriod = has(PERMISSIONS.FINANCE_PERIOD_VIEW);
  const canConsolidation = has(PERMISSIONS.FINANCE_CONSOLIDATION_VIEW);
  const canView = canPayment || canLedger || canInvoice || canPeriod || canConsolidation;
  const canManage = has(PERMISSIONS.FINANCE_PAYMENT_MANAGE);
  const { message } = App.useApp();
  const qc = useQueryClient();
  const myId = me.data?.user.userId;

  const [searchParams, setSearchParams] = useSearchParams();
  const tabParam = searchParams.get('tab');
  const tabItems = [
    ...(canPayment
      ? [
          { key: 'receivables', label: t('finance.tab.receivables') },
          { key: 'payables', label: t('finance.tab.payables') },
          { key: 'payments', label: t('finance.tab.payments') },
        ]
      : []),
    ...(canLedger
      ? [
          { key: 'journal', label: t('finance.tab.journal') },
          { key: 'trial', label: t('finance.tab.trial') },
          { key: 'statements', label: t('finance.tab.statements') },
        ]
      : []),
    ...(canInvoice ? [{ key: 'invoices', label: t('finance.tab.invoices') }] : []),
    ...(canPeriod ? [{ key: 'periods', label: t('finance.tab.periods') }] : []),
    ...(canConsolidation ? [{ key: 'consolidation', label: t('finance.tab.consolidation') }] : []),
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
      message.success(action === 'approve' ? t('finance.approve.success') : t('finance.approve.rejected'));
      setRejectPayment(null);
      setRejectReason('');
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['finance'] }),
        qc.invalidateQueries({ queryKey: ['funds'] }),
        qc.invalidateQueries({ queryKey: ['overview'] }),
      ]);
    },
    onError: (error) => message.error(error instanceof ApiError ? error.message : t('finance.approve.failed')),
  });

  if (me.isLoading) return null;
  if (!canView) return <Result status="403" title={t('finance.noPermission')} />;

  const s = summary.data;
  const ledger = activeTab === 'receivables' ? receivables : payables;
  const isReceivable = activeTab === 'receivables';
  const ledgerLabel = isReceivable ? t('finance.ledger.customer') : t('finance.ledger.supplier');
  const directionLabel = isReceivable ? t('finance.direction.RECEIPT') : t('finance.direction.PAYMENT');

  const ledgerColumns = [
    { title: t('finance.ledger.documentNo'), dataIndex: 'documentNo', width: 155 },
    { title: ledgerLabel, dataIndex: 'partyName', width: 200, ellipsis: true, render: (v: string | null) => v ?? '—' },
    { title: t('finance.ledger.businessDate'), dataIndex: 'businessDate', width: 112 },
    { title: t('finance.ledger.totalAmount'), dataIndex: 'totalAmount', width: 120, align: 'right' as const, className: 'num', render: decimalText },
    { title: isReceivable ? t('finance.ledger.paid') : t('finance.ledger.paidOut'), dataIndex: 'paidAmount', width: 120, align: 'right' as const, className: 'num', render: decimalText },
    { title: t('finance.ledger.outstanding'), dataIndex: 'outstandingAmount', width: 120, align: 'right' as const, className: 'num', render: decimalText },
    {
      title: t('finance.ledger.settleStatus'),
      dataIndex: 'paymentStatus',
      width: 104,
      render: (v: string) => (
        <Tag style={{ margin: 0, border: 'none', ...statusToneStyle[PAY_STATUS_TONE[v] ?? 'neutral'] }}>{t(`finance.payStatus.${v}`)}</Tag>
      ),
    },
    {
      title: t('common.actions'),
      width: 110,
      render: (_: unknown, r: FinanceLedgerItem) =>
        r.paymentStatus !== 'PAID' && canManage ? (
          <Button
            size="small"
            type="link"
            onClick={() => setModal({ direction: isReceivable ? 'RECEIPT' : 'PAYMENT', item: r })}
          >
            {t('finance.ledger.register', { label: directionLabel })}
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
          <Title level={4}>{t('finance.title')}</Title>
          <Text type="secondary" style={{ fontSize: 13 }}>{t('finance.subtitle')}</Text>
        </div>
        {canManage && (
          <Space>
            <Button icon={<PlusOutlined />} onClick={() => setModal({ direction: 'PAYMENT' })}>
              {t('finance.action.payment')}
            </Button>
            <Button type="primary" icon={<PlusOutlined />} onClick={() => setModal({ direction: 'RECEIPT' })}>
              {t('finance.action.receipt')}
            </Button>
          </Space>
        )}
      </div>

      {canPayment && (
        <>
      <div className="nx-metrics">
        <FinanceStat
          icon={<WalletOutlined />}
          tint={{ background: '#EFF4FF', color: '#2563EB' }}
          label={t('finance.stat.receivable')}
          value={s ? decimalText(s.receivableTotal) : '—'}
          currency="CNY"
          sub={s ? t('finance.stat.receivableSub', { received: decimalText(s.receivedTotal), rate: s.collectionRate }) : undefined}
        />
        <FinanceStat
          icon={<ClockCircleOutlined />}
          tint={{ background: '#FFFBEB', color: '#D97706' }}
          label={t('finance.stat.receivableOutstanding')}
          value={s ? decimalText(s.receivableOutstanding) : '—'}
          currency="CNY"
          sub={t('finance.stat.receivableOutstandingSub')}
        />
        <FinanceStat
          icon={<AccountBookOutlined />}
          tint={{ background: '#EFF4FF', color: '#1D4ED8' }}
          label={t('finance.stat.payable')}
          value={s ? decimalText(s.payableTotal) : '—'}
          currency="CNY"
          sub={s ? t('finance.stat.payableSub', { paid: decimalText(s.paidTotal) }) : undefined}
        />
        <FinanceStat
          icon={<ArrowDownOutlined />}
          tint={{ background: '#ECFDF5', color: '#059669' }}
          label={t('finance.stat.payableOutstanding')}
          value={s ? decimalText(s.payableOutstanding) : '—'}
          currency="CNY"
          sub={t('finance.stat.payableOutstandingSub')}
        />
      </div>

      {s?.mixedCurrency && (
        <div style={{ fontSize: 12, color: '#D97706', marginBottom: 12 }}>
          {t('finance.mixedCurrency')}
        </div>
      )}
        </>
      )}

      <Card size="small" className="nx-table">
        <Tabs className="nx-subtabs"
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
                placeholder={t('finance.search.placeholder')}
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
              showTotal: (n) => t('common.total', { n }),
              onChange: setPage,
            }}
            locale={{ emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={t('finance.ledger.empty')} /> }}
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
              showTotal: (n) => t('common.total', { n }),
              onChange: setPaymentPage,
            }}
            locale={{ emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={t('finance.payment.empty')} /> }}
            columns={[
              { title: t('finance.payment.no'), dataIndex: 'paymentNo', width: 140 },
              {
                title: t('finance.payment.type'),
                dataIndex: 'direction',
                width: 70,
                render: (v: string) => (
                  <Tag
                    style={{ margin: 0, border: 'none', ...statusToneStyle[v === 'RECEIPT' ? 'success' : 'special'] }}
                  >
                    {t(`finance.direction.${v}`)}
                  </Tag>
                ),
              },
              {
                title: t('finance.payment.status'),
                dataIndex: 'status',
                width: 90,
                render: (v: string) => (
                  <Tag bordered={false} style={{ margin: 0, ...statusToneStyle[PAYMENT_STATUS_TONE[v] ?? 'neutral'] }}>
                    {t(`finance.paymentStatus.${v}`)}
                  </Tag>
                ),
              },
              { title: t('finance.payment.sourceNo'), dataIndex: 'sourceNo', width: 145 },
              { title: t('finance.payment.counterparty'), dataIndex: 'counterpartyName', width: 190, ellipsis: true, render: (v: string | null) => v ?? '—' },
              { title: t('common.amount'), dataIndex: 'amount', width: 110, align: 'right' as const, className: 'num', render: decimalText },
              { title: t('finance.payment.date'), dataIndex: 'paymentDate', width: 100 },
              { title: t('finance.payment.method'), dataIndex: 'method', width: 90, render: (v: string) => t(`finance.method.${v}`) },
              { title: t('common.remark'), dataIndex: 'remark', ellipsis: true, render: (v: string | null) => v || '—' },
              ...(canManage
                ? [{
                    title: t('common.actions'),
                    width: 130,
                    render: (_: unknown, r: FinancePaymentItem) => {
                      if (r.direction !== 'PAYMENT' || r.status !== 'PENDING_APPROVAL') {
                        return <span style={{ color: '#CBD5E1' }}>—</span>;
                      }
                      const self = r.createdBy === myId;
                      const busy = paymentAction.isPending && paymentAction.variables?.id === r.id;
                      return (
                        <Tooltip title={self ? t('finance.approve.self') : undefined}>
                          <Space size={0}>
                            <Popconfirm
                              title={t('finance.approve.title')}
                              okText={t('finance.approve.ok')}
                              cancelText={t('finance.approve.cancel')}
                              disabled={self || busy}
                              onConfirm={() => paymentAction.mutate({ id: r.id, action: 'approve' })}
                            >
                              <Button size="small" type="link" disabled={self || busy}
                                loading={busy && paymentAction.variables?.action === 'approve'}>{t('finance.approve.pass')}</Button>
                            </Popconfirm>
                            <Button size="small" type="link" danger disabled={self || busy}
                              onClick={() => { setRejectPayment(r); setRejectReason(''); }}>{t('finance.approve.reject')}</Button>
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
        ) : activeTab === 'consolidation' ? (
          <ConsolidationTab />
        ) : (
          <InvoiceTab />
        )}
      </Card>

      {modal && <PaymentModal state={modal} onClose={() => setModal(null)} />}
      {rejectPayment && (
        <Modal
          open
          title={t('finance.reject.title', { no: rejectPayment.paymentNo })}
          okText={t('finance.reject.ok')}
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
            placeholder={t('finance.reject.placeholder')}
          />
        </Modal>
      )}
    </div>
  );
}

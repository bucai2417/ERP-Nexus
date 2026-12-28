import { PlusOutlined, SwapOutlined } from '@ant-design/icons';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  App, Alert, Button, Card, Flex, Form, Input, Modal, Popconfirm, Select, Space, Table, Tabs, Tag, Typography,
} from 'antd';
import { useState } from 'react';
import { PERMISSIONS } from '@nexus/shared';
import {
  ApiError, authApi, financeApi, fundsApi,
  type BankAccountItem, type BankStatementItem, type ExchangeRateItem, type FinancePaymentItem, type FundTransferItem,
} from '../../services/api';
import { statusToneStyle } from '../../theme';
import { useI18n } from '../../i18n';

const { Title, Text } = Typography;

function decimalText(value: string) {
  const [whole, fraction = ''] = value.split('.');
  const decimals = fraction.replace(/0+$/, '');
  return whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',') + (decimals ? `.${decimals}` : '');
}

function today() {
  return new Intl.DateTimeFormat('sv-SE').format(new Date());
}

function errorText(error: unknown, fallback: string) {
  return error instanceof ApiError ? error.message : error instanceof Error ? error.message : fallback;
}

function StatCard({ label, value, suffix, color, sub }: { label: string; value: string; suffix?: string; color?: string; sub?: string }) {
  return (
    <div className="nx-stat">
      <div className="nx-stat-top">
        <span className="nx-stat-label">{label}</span>
      </div>
      <div className="nx-stat-value" style={{ color: color ?? '#0F172A' }}>
        {value}
        {suffix ? <small>{suffix}</small> : null}
      </div>
      <div className="nx-stat-sub">{sub ?? ' '}</div>
    </div>
  );
}

interface AccountModalProps {
  account: BankAccountItem | null | undefined;
  onClose: () => void;
}

function AccountModal({ account, onClose }: AccountModalProps) {
  const { message } = App.useApp();
  const { t } = useI18n();
  const cache = useQueryClient();
  const [form] = Form.useForm();
  const save = useMutation({
    mutationFn: (values: Record<string, unknown>) =>
      account ? fundsApi.updateAccount(account.id, values) : fundsApi.createAccount(values),
    onSuccess: async (row) => {
      message.success(account ? t('funds.account.updated', { name: row.accountName }) : t('funds.account.created', { code: row.accountCode }));
      await cache.invalidateQueries({ queryKey: ['funds'] });
      onClose();
    },
    onError: (err) => message.error(errorText(err, t('funds.account.saveFailed'))),
  });
  const handleOk = async () => {
    const values = await form.validateFields();
    if (account) delete values.accountCode;
    save.mutate(values);
  };
  return (
    <Modal
      open
      title={account ? t('funds.account.modalEdit', { code: account.accountCode }) : t('funds.account.modalCreate')}
      width={620}
      onOk={handleOk}
      confirmLoading={save.isPending}
      onCancel={onClose}
      destroyOnHidden
    >
      <Form
        form={form}
        layout="vertical"
        initialValues={account ?? { accountType: 'BANK', currency: 'CNY', status: 'ACTIVE', openingBalance: '0' }}
      >
        <Flex gap={12} wrap>
          <div style={{ width: 180 }}>
            <Form.Item name="accountCode" label={t('funds.account.code')} rules={[{ required: true, message: t('funds.account.required') }]}>
              <Input placeholder={t('funds.account.codePlaceholder')} disabled={Boolean(account)} />
            </Form.Item>
          </div>
          <div style={{ flex: 1, minWidth: 200 }}>
            <Form.Item name="accountName" label={t('funds.account.name')} rules={[{ required: true, message: t('funds.account.required') }]}>
              <Input placeholder={t('funds.account.namePlaceholder')} />
            </Form.Item>
          </div>
          <div style={{ width: 140 }}>
            <Form.Item name="accountType" label={t('funds.account.type')}>
              <Select options={[{ value: 'BANK', label: t('funds.account.typeBank') }, { value: 'CASH', label: t('funds.account.typeCash') }]} />
            </Form.Item>
          </div>
        </Flex>
        <Flex gap={12} wrap>
          <div style={{ flex: 1, minWidth: 200 }}>
            <Form.Item name="bankName" label={t('funds.account.bankName')}>
              <Input placeholder={t('funds.account.optional')} />
            </Form.Item>
          </div>
          <div style={{ flex: 1, minWidth: 200 }}>
            <Form.Item name="accountNo" label={t('funds.account.accountNo')}>
              <Input placeholder={t('funds.account.masked')} />
            </Form.Item>
          </div>
        </Flex>
        <Flex gap={12} wrap>
          <div style={{ width: 110 }}>
            <Form.Item name="currency" label={t('funds.account.currency')} rules={[{ required: true, message: t('funds.account.required') }]}>
              <Input maxLength={3} />
            </Form.Item>
          </div>
          <div style={{ width: 170 }}>
            <Form.Item name="openingBalance" label={t('funds.account.opening')} rules={[{ required: true, message: t('funds.account.required') }]}>
              <Input className="num" inputMode="decimal" />
            </Form.Item>
          </div>
          <div style={{ width: 120 }}>
            <Form.Item name="status" label={t('funds.account.status')}>
              <Select options={[{ value: 'ACTIVE', label: t('funds.account.statusActive') }, { value: 'DISABLED', label: t('funds.account.statusDisabled') }]} />
            </Form.Item>
          </div>
          <div style={{ flex: 1, minWidth: 160 }}>
            <Form.Item name="remark" label={t('common.remark')}>
              <Input maxLength={1000} placeholder={t('funds.account.optional')} />
            </Form.Item>
          </div>
        </Flex>
      </Form>
    </Modal>
  );
}

function TransferModal({ accounts, onClose }: { accounts: BankAccountItem[]; onClose: () => void }) {
  const { message } = App.useApp();
  const { t } = useI18n();
  const cache = useQueryClient();
  const [form] = Form.useForm();
  const active = accounts.filter((a) => a.status === 'ACTIVE');
  const options = active.map((a) => ({ value: a.id, label: t('funds.transfer.optionLabel', { code: a.accountCode, name: a.accountName, currency: a.currency, balance: decimalText(a.balance) }) }));
  const save = useMutation({
    mutationFn: (values: Record<string, unknown>) => fundsApi.createTransfer(values),
    onSuccess: async (row) => {
      message.success(t('funds.transfer.success', { no: row.transferNo }));
      await cache.invalidateQueries({ queryKey: ['funds'] });
      onClose();
    },
    onError: (err) => message.error(errorText(err, t('funds.transfer.failed'))),
  });
  const handleOk = async () => {
    const values = await form.validateFields();
    if (values.fromAccountId === values.toAccountId) {
      message.warning(t('funds.transfer.sameAccount'));
      return;
    }
    save.mutate(values);
  };
  return (
    <Modal open title={t('funds.transfer.title')} width={560} onOk={handleOk} confirmLoading={save.isPending} onCancel={onClose} destroyOnHidden>
      <Form form={form} layout="vertical" initialValues={{ transferDate: today() }}>
        <Form.Item name="fromAccountId" label={t('funds.transfer.from')} rules={[{ required: true, message: t('funds.transfer.fromRequired') }]}>
          <Select options={options} placeholder={t('funds.transfer.fromPlaceholder')} />
        </Form.Item>
        <Form.Item name="toAccountId" label={t('funds.transfer.to')} rules={[{ required: true, message: t('funds.transfer.toRequired') }]}>
          <Select options={options} placeholder={t('funds.transfer.toPlaceholder')} />
        </Form.Item>
        <Flex gap={12}>
          <div style={{ flex: 1 }}>
            <Form.Item name="amount" label={t('funds.transfer.amount')} rules={[{ required: true, message: t('funds.account.required') }]}>
              <Input className="num" inputMode="decimal" placeholder={t('funds.transfer.amountPlaceholder')} />
            </Form.Item>
          </div>
          <div style={{ width: 170 }}>
            <Form.Item name="transferDate" label={t('funds.transfer.date')} rules={[{ required: true, message: t('funds.account.required') }]}>
              <Input type="date" />
            </Form.Item>
          </div>
        </Flex>
        <Form.Item name="remark" label={t('common.remark')}>
          <Input maxLength={1000} placeholder={t('funds.account.optional')} />
        </Form.Item>
      </Form>
    </Modal>
  );
}

function StatementImportModal({ accounts, onClose }: { accounts: BankAccountItem[]; onClose: () => void }) {
  const { message } = App.useApp();
  const { t } = useI18n();
  const cache = useQueryClient();
  const [accountId, setAccountId] = useState<string>();
  const [text, setText] = useState('');
  const active = accounts.filter((a) => a.status === 'ACTIVE');
  const run = useMutation({
    mutationFn: () => {
      if (!accountId) throw new Error(t('funds.statement.accountRequired'));
      const lines = text
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean)
        .map((l, idx) => {
          const [date, direction, amount, counterpartyName = '', summary = '', bankRef = ''] = l.split(',').map((x) => x.trim());
          if (!/^\d{4}-\d{2}-\d{2}$/.test(date ?? '') || !['IN', 'OUT'].includes(direction ?? '') || !amount) {
            throw new Error(t('funds.statement.badLine', { n: idx + 1 }));
          }
          return { transactionDate: date, direction, amount, counterpartyName, summary, bankRef };
        });
      if (!lines.length) throw new Error(t('funds.statement.noLines'));
      return fundsApi.importStatement({ accountId, lines });
    },
    onSuccess: async (result) => {
      message.success(t('funds.statement.success', { imported: result.imported, matched: result.matched, unmatched: result.unmatched, skipped: result.skipped }));
      await cache.invalidateQueries({ queryKey: ['funds'] });
      onClose();
    },
    onError: (err) => message.error(errorText(err, t('funds.statement.failed'))),
  });
  return (
    <Modal open title={t('funds.statement.title')} width={640} okText={t('funds.statement.ok')} onOk={() => run.mutate()} confirmLoading={run.isPending} onCancel={onClose} destroyOnHidden>
      <Flex vertical gap={12}>
        <Select
          placeholder={t('funds.statement.accountPlaceholder')}
          value={accountId}
          onChange={setAccountId}
          options={active.map((a) => ({ value: a.id, label: `${a.accountCode} · ${a.accountName}` }))}
        />
        <Input.TextArea
          rows={8}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={t('funds.statement.textareaPlaceholder') + '\n2026-12-11,IN,300.00,Customer A,Payment,B20261211001'}
        />
        <Text type="secondary" style={{ fontSize: 12 }}>
          {t('funds.statement.hint')}
        </Text>
      </Flex>
    </Modal>
  );
}

function MatchModal({ line, onClose }: { line: BankStatementItem; onClose: () => void }) {
  const { message } = App.useApp();
  const { t } = useI18n();
  const cache = useQueryClient();
  const [paymentId, setPaymentId] = useState<string>();
  const expected = line.direction === 'IN' ? 'RECEIPT' : 'PAYMENT';
  const payments = useQuery({
    queryKey: ['finance', 'payments', 'for-match'],
    queryFn: () => financeApi.payments({ page: 1, size: 100 }),
  });
  const candidates = (payments.data?.items ?? []).filter(
    (p: FinancePaymentItem) => p.direction === expected && p.amount === line.amount,
  );
  const match = useMutation({
    mutationFn: () => {
      if (!paymentId) throw new Error(t('funds.match.required'));
      return fundsApi.matchStatement(line.id, paymentId);
    },
    onSuccess: async () => {
      message.success(t('funds.match.success'));
      await cache.invalidateQueries({ queryKey: ['funds'] });
      onClose();
    },
    onError: (err) => message.error(errorText(err, t('funds.match.failed'))),
  });
  return (
    <Modal open title={t('funds.match.title', { date: line.transactionDate, direction: t(line.direction === 'IN' ? 'funds.statement.directionIn' : 'funds.statement.directionOut'), amount: decimalText(line.amount) })} width={520} okText={t('funds.match.ok')} onOk={() => match.mutate()} confirmLoading={match.isPending} onCancel={onClose} destroyOnHidden>
      <Flex vertical gap={12}>
        <Text type="secondary">
          {t('funds.match.hint', { name: line.counterpartyName ?? '—' })}
        </Text>
        <Select
          showSearch
          optionFilterProp="label"
          placeholder={candidates.length ? t('funds.match.placeholder') : t('funds.match.noCandidates')}
          value={paymentId}
          onChange={setPaymentId}
          options={candidates.map((p: FinancePaymentItem) => ({
            value: p.id,
            label: `${p.paymentNo} · ${p.sourceNo} · ${p.counterpartyName ?? '—'} · ${p.paymentDate}`,
          }))}
        />
      </Flex>
    </Modal>
  );
}

function RateModal({ onClose }: { onClose: () => void }) {
  const { message } = App.useApp();
  const { t } = useI18n();
  const cache = useQueryClient();
  const [form] = Form.useForm();
  const save = useMutation({
    mutationFn: (values: Record<string, unknown>) => fundsApi.upsertRate(values),
    onSuccess: async (row) => {
      message.success(t('funds.rate.success', { currency: row.currency }));
      await cache.invalidateQueries({ queryKey: ['funds'] });
      onClose();
    },
    onError: (err) => message.error(errorText(err, t('funds.account.saveFailed'))),
  });
  return (
    <Modal
      open
      title={t('funds.rate.title')}
      width={480}
      onOk={async () => save.mutate(await form.validateFields())}
      confirmLoading={save.isPending}
      onCancel={onClose}
      destroyOnHidden
    >
      <Form form={form} layout="vertical" initialValues={{ currency: 'USD', effectiveDate: today() }}>
        <Flex gap={12}>
          <div style={{ width: 110 }}>
            <Form.Item name="currency" label={t('funds.rate.currency')} rules={[{ required: true, message: t('funds.account.required') }]}>
              <Input maxLength={3} placeholder="USD" />
            </Form.Item>
          </div>
          <div style={{ flex: 1 }}>
            <Form.Item name="rate" label={t('funds.rate.rate')} rules={[{ required: true, message: t('funds.account.required') }]}>
              <Input className="num" inputMode="decimal" placeholder={t('funds.rate.ratePlaceholder')} />
            </Form.Item>
          </div>
          <div style={{ width: 160 }}>
            <Form.Item name="effectiveDate" label={t('funds.rate.effectiveDate')} rules={[{ required: true, message: t('funds.account.required') }]}>
              <Input type="date" />
            </Form.Item>
          </div>
        </Flex>
        <Form.Item name="remark" label={t('common.remark')}>
          <Input maxLength={1000} placeholder={t('funds.account.optional')} />
        </Form.Item>
      </Form>
    </Modal>
  );
}

export function FundsPage() {
  const { message } = App.useApp();
  const { t } = useI18n();
  const cache = useQueryClient();
  const me = useQuery({ queryKey: ['me'], queryFn: authApi.me });
  const perms = new Set(me.data?.user.permissions ?? []);
  const canView = perms.has(PERMISSIONS.FUNDS_VIEW);
  const canManage = perms.has(PERMISSIONS.FUNDS_MANAGE);

  const [tab, setTab] = useState('accounts');
  const [accountModal, setAccountModal] = useState<BankAccountItem | null | undefined>(undefined);
  const [transferOpen, setTransferOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [matchLine, setMatchLine] = useState<BankStatementItem | null>(null);
  const [rateOpen, setRateOpen] = useState(false);
  const [statementAccount, setStatementAccount] = useState<string>();
  const [statementStatus, setStatementStatus] = useState<string>('ALL');
  const [page, setPage] = useState(1);

  const summary = useQuery({ queryKey: ['funds', 'summary'], queryFn: fundsApi.summary, enabled: canView });
  const accounts = useQuery({ queryKey: ['funds', 'accounts'], queryFn: fundsApi.accounts, enabled: canView });
  const transfers = useQuery({ queryKey: ['funds', 'transfers'], queryFn: fundsApi.transfers, enabled: canView && tab === 'transfers' });
  const statement = useQuery({
    queryKey: ['funds', 'statement', page, statementAccount, statementStatus],
    queryFn: () => fundsApi.statement({ page, size: 20, accountId: statementAccount, status: statementStatus }),
    enabled: canView && tab === 'statement',
  });
  const rates = useQuery({ queryKey: ['funds', 'rates'], queryFn: fundsApi.rates, enabled: canView });

  const toggleAccount = useMutation({
    mutationFn: (account: BankAccountItem) =>
      fundsApi.updateAccount(account.id, { status: account.status === 'ACTIVE' ? 'DISABLED' : 'ACTIVE' }),
    onSuccess: async (row) => {
      message.success(t('funds.account.toggled', { code: row.accountCode, action: t(row.status === 'ACTIVE' ? 'funds.account.statusActive' : 'funds.account.statusDisabled') }));
      await cache.invalidateQueries({ queryKey: ['funds'] });
    },
    onError: (err) => message.error(errorText(err, t('funds.account.actionFailed'))),
  });

  if (!canView) return <Alert type="warning" showIcon message={t('funds.noPermission')} />;

  const accountList = accounts.data?.items ?? [];
  const accountOptions = accountList.map((a) => ({ value: a.id, label: `${a.accountCode} · ${a.accountName}` }));
  const latestRates = new Map<string, ExchangeRateItem>();
  for (const r of rates.data?.items ?? []) {
    if (!latestRates.has(r.currency)) latestRates.set(r.currency, r);
  }

  const accountColumns = [
    { title: t('funds.account.code'), dataIndex: 'accountCode', width: 120 },
    { title: t('funds.account.name'), dataIndex: 'accountName' },
    {
      title: t('funds.account.type'),
      dataIndex: 'accountType',
      width: 100,
      render: (v: string) => <Tag style={{ margin: 0, border: 'none', ...statusToneStyle[v === 'BANK' ? 'info' : 'neutral'] }}>{t(v === 'BANK' ? 'funds.account.typeBank' : 'funds.account.typeCash')}</Tag>,
    },
    { title: t('funds.account.bankName'), dataIndex: 'bankName', render: (v: string | null) => v || '—' },
    { title: t('funds.account.accountNo'), dataIndex: 'accountNo', render: (v: string | null) => v || '—' },
    { title: t('funds.account.currency'), dataIndex: 'currency', width: 70 },
    { title: t('funds.account.opening'), dataIndex: 'openingBalance', align: 'right' as const, className: 'num', render: decimalText },
    {
      title: t('funds.account.balance'),
      dataIndex: 'balance',
      align: 'right' as const,
      className: 'num',
      render: (v: string) => <span style={{ fontWeight: 600 }}>{decimalText(v)}</span>,
    },
    {
      title: t('funds.account.status'),
      dataIndex: 'status',
      width: 80,
      render: (v: string) => (
        <Tag style={{ margin: 0, border: 'none', ...statusToneStyle[v === 'ACTIVE' ? 'success' : 'neutral'] }}>{t(v === 'ACTIVE' ? 'funds.account.statusActive' : 'funds.account.statusDisabled')}</Tag>
      ),
    },
    ...(canManage
      ? [{
          title: t('common.actions'),
          width: 140,
          render: (_: unknown, r: BankAccountItem) => (
            <Space size={0}>
              <Button type="link" size="small" onClick={() => setAccountModal(r)}>{t('funds.account.edit')}</Button>
              <Popconfirm title={t('funds.account.toggleConfirm', { action: t(r.status === 'ACTIVE' ? 'funds.account.disable' : 'funds.account.enable'), code: r.accountCode })} onConfirm={() => toggleAccount.mutate(r)}>
                <Button type="link" size="small" danger={r.status === 'ACTIVE'}>{t(r.status === 'ACTIVE' ? 'funds.account.disable' : 'funds.account.enable')}</Button>
              </Popconfirm>
            </Space>
          ),
        }]
      : []),
  ];

  return (
    <div>
      <div className="nx-heading" style={{ alignItems: 'flex-end' }}>
        <div>
          <Title level={4} style={{ margin: 0, fontWeight: 700 }}>{t('funds.title')}</Title>
          <Text type="secondary">{t('funds.subtitle')}</Text>
        </div>
      </div>

      <div className="nx-metrics" style={{ marginBottom: 16 }}>
        <StatCard label={t('funds.stat.total')} value={summary.data ? decimalText(summary.data.accountTotal) : '—'} suffix="CNY" sub={t('funds.stat.totalSub', { n: summary.data?.accountCount ?? 0 })} />
        <StatCard label={t('funds.stat.inflow')} value={summary.data ? decimalText(summary.data.totalInflow) : '—'} suffix="CNY" color="#15803D" sub={t('funds.stat.inflowSub')} />
        <StatCard label={t('funds.stat.outflow')} value={summary.data ? decimalText(summary.data.totalOutflow) : '—'} suffix="CNY" color="#B45309" sub={t('funds.stat.inflowSub')} />
        <StatCard
          label={t('funds.stat.projected')}
          value={summary.data ? decimalText(summary.data.projectedBalance) : '—'}
          suffix="CNY"
          color="#2563EB"
          sub={summary.data ? t('funds.stat.projectedSub', { inflow: decimalText(summary.data.expectedInflow), outflow: decimalText(summary.data.expectedOutflow) }) : undefined}
        />
      </div>

      <Card size="small">
        <Tabs className="nx-subtabs"
          activeKey={tab}
          onChange={setTab}
          items={[
            {
              key: 'accounts',
              label: t('funds.tab.accounts'),
              children: (
                <>
                  <Flex justify="flex-end" style={{ marginBottom: 12 }}>
                    {canManage && (
                      <Button type="primary" icon={<PlusOutlined />} onClick={() => setAccountModal(null)}>{t('funds.btn.newAccount')}</Button>
                    )}
                  </Flex>
                  <Table<BankAccountItem>
                    size="small"
                    rowKey="id"
                    loading={accounts.isLoading}
                    dataSource={accountList}
                    columns={accountColumns}
                    pagination={false}
                    locale={{ emptyText: t('funds.account.empty') }}
                    scroll={{ x: 'max-content' }}
                  />
                </>
              ),
            },
            {
              key: 'transfers',
              label: t('funds.tab.transfers'),
              children: (
                <>
                  <Flex justify="flex-end" style={{ marginBottom: 12 }}>
                    {canManage && (
                      <Button type="primary" icon={<SwapOutlined />} onClick={() => setTransferOpen(true)}>{t('funds.btn.newTransfer')}</Button>
                    )}
                  </Flex>
                  <Table<FundTransferItem>
                    size="small"
                    rowKey="id"
                    loading={transfers.isLoading}
                    dataSource={transfers.data?.items ?? []}
                    pagination={false}
                    locale={{ emptyText: t('funds.transfer.empty') }}
                    columns={[
                      { title: t('funds.transfer.column.no'), dataIndex: 'transferNo', width: 150 },
                      { title: t('funds.transfer.column.from'), dataIndex: 'fromAccountName', render: (v: string | null) => v || '—' },
                      { title: t('funds.transfer.column.to'), dataIndex: 'toAccountName', render: (v: string | null) => v || '—' },
                      { title: t('funds.transfer.column.amount'), dataIndex: 'amount', align: 'right', className: 'num', render: decimalText },
                      { title: t('funds.transfer.column.date'), dataIndex: 'transferDate', width: 110 },
                      { title: t('common.remark'), dataIndex: 'remark', render: (v: string | null) => v || '—' },
                    ]}
                  />
                </>
              ),
            },
            {
              key: 'statement',
              label: t('funds.tab.statement'),
              children: (
                <>
                  <Flex justify="space-between" wrap gap={8} style={{ marginBottom: 12 }}>
                    <Space wrap>
                      <Select
                        allowClear
                        placeholder={t('funds.statement.allAccounts')}
                        style={{ width: 200 }}
                        value={statementAccount}
                        onChange={(v) => { setPage(1); setStatementAccount(v); }}
                        options={accountOptions}
                      />
                      <Select
                        style={{ width: 130 }}
                        value={statementStatus}
                        onChange={(v) => { setPage(1); setStatementStatus(v); }}
                        options={[
                          { value: 'ALL', label: t('funds.statement.statusAll') },
                          { value: 'UNMATCHED', label: t('funds.statement.statusUnmatched') },
                          { value: 'MATCHED', label: t('funds.statement.statusMatched') },
                        ]}
                      />
                    </Space>
                    {canManage && (
                      <Button type="primary" icon={<PlusOutlined />} onClick={() => setImportOpen(true)} disabled={!accountList.length}>
                        {t('funds.btn.importStatement')}
                      </Button>
                    )}
                  </Flex>
                  <Table<BankStatementItem>
                    size="small"
                    rowKey="id"
                    loading={statement.isFetching}
                    dataSource={statement.data?.items ?? []}
                    scroll={{ x: 'max-content' }}
                    pagination={{ current: page, pageSize: 20, showSizeChanger: false, total: statement.data?.total, onChange: setPage }}
                    locale={{ emptyText: t('funds.statement.empty') }}
                    columns={[
                      { title: t('funds.statement.column.account'), dataIndex: 'accountName', render: (v: string | null) => v || '—' },
                      { title: t('funds.statement.column.date'), dataIndex: 'transactionDate', width: 110 },
                      {
                        title: t('funds.statement.column.direction'),
                        dataIndex: 'direction',
                        width: 80,
                        render: (v: string) => (
                          <Tag style={{ margin: 0, border: 'none', ...statusToneStyle[v === 'IN' ? 'success' : 'warning'] }}>{t(v === 'IN' ? 'funds.statement.directionIn' : 'funds.statement.directionOut')}</Tag>
                        ),
                      },
                      { title: t('funds.statement.column.amount'), dataIndex: 'amount', align: 'right', className: 'num', render: decimalText },
                      { title: t('funds.statement.column.counterparty'), dataIndex: 'counterpartyName', render: (v: string | null) => v || '—' },
                      { title: t('funds.statement.column.summary'), dataIndex: 'summary', render: (v: string | null) => v || '—' },
                      { title: t('funds.statement.column.bankRef'), dataIndex: 'bankRef', render: (v: string | null) => v || '—' },
                      {
                        title: t('funds.statement.column.status'),
                        dataIndex: 'status',
                        width: 100,
                        render: (v: string) => (
                          <Tag style={{ margin: 0, border: 'none', ...statusToneStyle[v === 'MATCHED' ? 'success' : 'warning'] }}>{t(v === 'MATCHED' ? 'funds.statement.statusMatched' : 'funds.statement.statusUnmatched')}</Tag>
                        ),
                      },
                      ...(canManage
                        ? [{
                            title: t('common.actions'),
                            width: 80,
                            render: (_: unknown, r: BankStatementItem) =>
                              r.status === 'UNMATCHED' ? (
                                <Button type="link" size="small" onClick={() => setMatchLine(r)}>{t('funds.statement.match')}</Button>
                              ) : null,
                          }]
                        : []),
                    ]}
                  />
                </>
              ),
            },
            {
              key: 'rates',
              label: t('funds.tab.rates'),
              children: (
                <>
                  <Flex justify="flex-end" style={{ marginBottom: 12 }}>
                    {canManage && (
                      <Button type="primary" icon={<PlusOutlined />} onClick={() => setRateOpen(true)}>{t('funds.btn.maintainRate')}</Button>
                    )}
                  </Flex>
                  <Alert
                    type="info"
                    showIcon
                    style={{ marginBottom: 12 }}
                    message={
                      latestRates.size
                        ? t('funds.rate.latest', { list: [...latestRates.values()].map((r) => `${r.currency} ${Number(r.rate).toFixed(4)}`).join(' · ') })
                        : t('funds.rate.none')
                    }
                  />
                  <Table<ExchangeRateItem>
                    size="small"
                    rowKey="id"
                    loading={rates.isLoading}
                    dataSource={rates.data?.items ?? []}
                    pagination={false}
                    locale={{ emptyText: t('funds.rate.empty') }}
                    columns={[
                      { title: t('funds.rate.column.currency'), dataIndex: 'currency', width: 90 },
                      { title: t('funds.rate.column.rate'), dataIndex: 'rate', align: 'right', className: 'num', render: (v: string) => Number(v).toFixed(4) },
                      { title: t('funds.rate.column.effectiveDate'), dataIndex: 'effectiveDate', width: 120 },
                      { title: t('common.remark'), dataIndex: 'remark', render: (v: string | null) => v || '—' },
                    ]}
                  />
                  {summary.data?.monthly?.length ? (
                    <div style={{ marginTop: 20 }}>
                      <Text strong>{t('funds.cashflow.title')}</Text>
                      <Table
                        style={{ marginTop: 8 }}
                        size="small"
                        rowKey="month"
                        pagination={false}
                        dataSource={summary.data.monthly}
                        columns={[
                          { title: t('funds.cashflow.column.month'), dataIndex: 'month', width: 110 },
                          { title: t('funds.cashflow.column.inflow'), dataIndex: 'inflow', align: 'right', className: 'num', render: decimalText },
                          { title: t('funds.cashflow.column.outflow'), dataIndex: 'outflow', align: 'right', className: 'num', render: decimalText },
                          { title: t('funds.cashflow.column.net'), dataIndex: 'net', align: 'right', className: 'num', render: decimalText },
                        ]}
                      />
                    </div>
                  ) : null}
                </>
              ),
            },
          ]}
        />
      </Card>

      {accountModal !== undefined && <AccountModal account={accountModal} onClose={() => setAccountModal(undefined)} />}
      {transferOpen && <TransferModal accounts={accountList} onClose={() => setTransferOpen(false)} />}
      {importOpen && <StatementImportModal accounts={accountList} onClose={() => setImportOpen(false)} />}
      {matchLine && <MatchModal line={matchLine} onClose={() => setMatchLine(null)} />}
      {rateOpen && <RateModal onClose={() => setRateOpen(false)} />}
    </div>
  );
}

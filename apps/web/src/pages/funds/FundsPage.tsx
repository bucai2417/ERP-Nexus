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
  const cache = useQueryClient();
  const [form] = Form.useForm();
  const save = useMutation({
    mutationFn: (values: Record<string, unknown>) =>
      account ? fundsApi.updateAccount(account.id, values) : fundsApi.createAccount(values),
    onSuccess: async (row) => {
      message.success(account ? `账户 ${row.accountName} 已更新` : `账户 ${row.accountCode} 已创建`);
      await cache.invalidateQueries({ queryKey: ['funds'] });
      onClose();
    },
    onError: (err) => message.error(errorText(err, '保存失败')),
  });
  const handleOk = async () => {
    const values = await form.validateFields();
    if (account) delete values.accountCode;
    save.mutate(values);
  };
  return (
    <Modal
      open
      title={account ? `编辑资金账户 · ${account.accountCode}` : '新建资金账户'}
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
            <Form.Item name="accountCode" label="账户编码" rules={[{ required: true, message: '必填' }]}>
              <Input placeholder="如 BANK-001" disabled={Boolean(account)} />
            </Form.Item>
          </div>
          <div style={{ flex: 1, minWidth: 200 }}>
            <Form.Item name="accountName" label="账户名称" rules={[{ required: true, message: '必填' }]}>
              <Input placeholder="如 基本户" />
            </Form.Item>
          </div>
          <div style={{ width: 140 }}>
            <Form.Item name="accountType" label="账户类型">
              <Select options={[{ value: 'BANK', label: '银行账户' }, { value: 'CASH', label: '现金账户' }]} />
            </Form.Item>
          </div>
        </Flex>
        <Flex gap={12} wrap>
          <div style={{ flex: 1, minWidth: 200 }}>
            <Form.Item name="bankName" label="开户行">
              <Input placeholder="可选" />
            </Form.Item>
          </div>
          <div style={{ flex: 1, minWidth: 200 }}>
            <Form.Item name="accountNo" label="银行账号">
              <Input placeholder="保存后脱敏展示" />
            </Form.Item>
          </div>
        </Flex>
        <Flex gap={12} wrap>
          <div style={{ width: 110 }}>
            <Form.Item name="currency" label="币种" rules={[{ required: true, message: '必填' }]}>
              <Input maxLength={3} />
            </Form.Item>
          </div>
          <div style={{ width: 170 }}>
            <Form.Item name="openingBalance" label="期初余额" rules={[{ required: true, message: '必填' }]}>
              <Input className="num" inputMode="decimal" />
            </Form.Item>
          </div>
          <div style={{ width: 120 }}>
            <Form.Item name="status" label="状态">
              <Select options={[{ value: 'ACTIVE', label: '启用' }, { value: 'DISABLED', label: '停用' }]} />
            </Form.Item>
          </div>
          <div style={{ flex: 1, minWidth: 160 }}>
            <Form.Item name="remark" label="备注">
              <Input maxLength={1000} placeholder="可选" />
            </Form.Item>
          </div>
        </Flex>
      </Form>
    </Modal>
  );
}

function TransferModal({ accounts, onClose }: { accounts: BankAccountItem[]; onClose: () => void }) {
  const { message } = App.useApp();
  const cache = useQueryClient();
  const [form] = Form.useForm();
  const active = accounts.filter((a) => a.status === 'ACTIVE');
  const options = active.map((a) => ({ value: a.id, label: `${a.accountCode} · ${a.accountName}（${a.currency} 余额 ${decimalText(a.balance)}）` }));
  const save = useMutation({
    mutationFn: (values: Record<string, unknown>) => fundsApi.createTransfer(values),
    onSuccess: async (row) => {
      message.success(`内部转账 ${row.transferNo} 已完成`);
      await cache.invalidateQueries({ queryKey: ['funds'] });
      onClose();
    },
    onError: (err) => message.error(errorText(err, '转账失败')),
  });
  const handleOk = async () => {
    const values = await form.validateFields();
    if (values.fromAccountId === values.toAccountId) {
      message.warning('转出与转入账户不能相同');
      return;
    }
    save.mutate(values);
  };
  return (
    <Modal open title="新建内部转账" width={560} onOk={handleOk} confirmLoading={save.isPending} onCancel={onClose} destroyOnHidden>
      <Form form={form} layout="vertical" initialValues={{ transferDate: today() }}>
        <Form.Item name="fromAccountId" label="转出账户" rules={[{ required: true, message: '请选择转出账户' }]}>
          <Select options={options} placeholder="选择转出账户" />
        </Form.Item>
        <Form.Item name="toAccountId" label="转入账户" rules={[{ required: true, message: '请选择转入账户' }]}>
          <Select options={options} placeholder="选择转入账户" />
        </Form.Item>
        <Flex gap={12}>
          <div style={{ flex: 1 }}>
            <Form.Item name="amount" label="转账金额" rules={[{ required: true, message: '必填' }]}>
              <Input className="num" inputMode="decimal" placeholder="大于 0，最多 6 位小数" />
            </Form.Item>
          </div>
          <div style={{ width: 170 }}>
            <Form.Item name="transferDate" label="转账日期" rules={[{ required: true, message: '必填' }]}>
              <Input type="date" />
            </Form.Item>
          </div>
        </Flex>
        <Form.Item name="remark" label="备注">
          <Input maxLength={1000} placeholder="可选" />
        </Form.Item>
      </Form>
    </Modal>
  );
}

function StatementImportModal({ accounts, onClose }: { accounts: BankAccountItem[]; onClose: () => void }) {
  const { message } = App.useApp();
  const cache = useQueryClient();
  const [accountId, setAccountId] = useState<string>();
  const [text, setText] = useState('');
  const active = accounts.filter((a) => a.status === 'ACTIVE');
  const run = useMutation({
    mutationFn: () => {
      if (!accountId) throw new Error('请选择资金账户');
      const lines = text
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean)
        .map((l, idx) => {
          const [date, direction, amount, counterpartyName = '', summary = '', bankRef = ''] = l.split(',').map((x) => x.trim());
          if (!/^\d{4}-\d{2}-\d{2}$/.test(date ?? '') || !['IN', 'OUT'].includes(direction ?? '') || !amount) {
            throw new Error(`第 ${idx + 1} 行格式不正确：日期,方向(IN/OUT),金额,对方户名,摘要,流水号`);
          }
          return { transactionDate: date, direction, amount, counterpartyName, summary, bankRef };
        });
      if (!lines.length) throw new Error('请粘贴至少一行流水');
      return fundsApi.importStatement({ accountId, lines });
    },
    onSuccess: async (result) => {
      message.success(`导入 ${result.imported} 条，自动匹配 ${result.matched} 条，未匹配 ${result.unmatched} 条，跳过重复 ${result.skipped} 条`);
      await cache.invalidateQueries({ queryKey: ['funds'] });
      onClose();
    },
    onError: (err) => message.error(errorText(err, '导入失败')),
  });
  return (
    <Modal open title="导入银行流水" width={640} okText="开始导入" onOk={() => run.mutate()} confirmLoading={run.isPending} onCancel={onClose} destroyOnHidden>
      <Flex vertical gap={12}>
        <Select
          placeholder="选择资金账户"
          value={accountId}
          onChange={setAccountId}
          options={active.map((a) => ({ value: a.id, label: `${a.accountCode} · ${a.accountName}` }))}
        />
        <Input.TextArea
          rows={8}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={'每行一条，逗号分隔：日期,方向(IN/OUT),金额,对方户名,摘要,流水号\n2026-12-11,IN,300.00,客户一,货款,B20261211001'}
        />
        <Text type="secondary" style={{ fontSize: 12 }}>
          导入后系统按「方向一致、金额相等、日期相差不超过 7 天、账户一致或未指定账户」自动匹配收付款记录；相同流水号会跳过。
        </Text>
      </Flex>
    </Modal>
  );
}

function MatchModal({ line, onClose }: { line: BankStatementItem; onClose: () => void }) {
  const { message } = App.useApp();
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
      if (!paymentId) throw new Error('请选择要匹配的收付款记录');
      return fundsApi.matchStatement(line.id, paymentId);
    },
    onSuccess: async () => {
      message.success('流水已匹配');
      await cache.invalidateQueries({ queryKey: ['funds'] });
      onClose();
    },
    onError: (err) => message.error(errorText(err, '匹配失败')),
  });
  return (
    <Modal open title={`匹配银行流水 · ${line.transactionDate} ${line.direction === 'IN' ? '收入' : '支出'} ${decimalText(line.amount)}`} width={520} okText="确认匹配" onOk={() => match.mutate()} confirmLoading={match.isPending} onCancel={onClose} destroyOnHidden>
      <Flex vertical gap={12}>
        <Text type="secondary">
          仅列出方向与金额一致的收付款记录。对方户名：{line.counterpartyName ?? '—'}。
        </Text>
        <Select
          showSearch
          optionFilterProp="label"
          placeholder={candidates.length ? '选择收付款记录' : '没有金额与方向一致的收付款记录'}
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
  const cache = useQueryClient();
  const [form] = Form.useForm();
  const save = useMutation({
    mutationFn: (values: Record<string, unknown>) => fundsApi.upsertRate(values),
    onSuccess: async (row) => {
      message.success(`汇率 ${row.currency} 已保存`);
      await cache.invalidateQueries({ queryKey: ['funds'] });
      onClose();
    },
    onError: (err) => message.error(errorText(err, '保存失败')),
  });
  return (
    <Modal
      open
      title="维护汇率（1 外币 = ? CNY）"
      width={480}
      onOk={async () => save.mutate(await form.validateFields())}
      confirmLoading={save.isPending}
      onCancel={onClose}
      destroyOnHidden
    >
      <Form form={form} layout="vertical" initialValues={{ currency: 'USD', effectiveDate: today() }}>
        <Flex gap={12}>
          <div style={{ width: 110 }}>
            <Form.Item name="currency" label="币种" rules={[{ required: true, message: '必填' }]}>
              <Input maxLength={3} placeholder="USD" />
            </Form.Item>
          </div>
          <div style={{ flex: 1 }}>
            <Form.Item name="rate" label="汇率（兑 CNY）" rules={[{ required: true, message: '必填' }]}>
              <Input className="num" inputMode="decimal" placeholder="如 7.1" />
            </Form.Item>
          </div>
          <div style={{ width: 160 }}>
            <Form.Item name="effectiveDate" label="生效日期" rules={[{ required: true, message: '必填' }]}>
              <Input type="date" />
            </Form.Item>
          </div>
        </Flex>
        <Form.Item name="remark" label="备注">
          <Input maxLength={1000} placeholder="可选" />
        </Form.Item>
      </Form>
    </Modal>
  );
}

export function FundsPage() {
  const { message } = App.useApp();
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
      message.success(`账户 ${row.accountCode} 已${row.status === 'ACTIVE' ? '启用' : '停用'}`);
      await cache.invalidateQueries({ queryKey: ['funds'] });
    },
    onError: (err) => message.error(errorText(err, '操作失败')),
  });

  if (!canView) return <Alert type="warning" showIcon message="当前账号没有资金管理查看权限" />;

  const accountList = accounts.data?.items ?? [];
  const accountOptions = accountList.map((a) => ({ value: a.id, label: `${a.accountCode} · ${a.accountName}` }));
  const latestRates = new Map<string, ExchangeRateItem>();
  for (const r of rates.data?.items ?? []) {
    if (!latestRates.has(r.currency)) latestRates.set(r.currency, r);
  }

  const accountColumns = [
    { title: '账户编码', dataIndex: 'accountCode', width: 120 },
    { title: '账户名称', dataIndex: 'accountName' },
    {
      title: '类型',
      dataIndex: 'accountType',
      width: 100,
      render: (v: string) => <Tag style={{ margin: 0, border: 'none', ...statusToneStyle[v === 'BANK' ? 'info' : 'neutral'] }}>{v === 'BANK' ? '银行账户' : '现金账户'}</Tag>,
    },
    { title: '开户行', dataIndex: 'bankName', render: (v: string | null) => v || '—' },
    { title: '账号', dataIndex: 'accountNo', render: (v: string | null) => v || '—' },
    { title: '币种', dataIndex: 'currency', width: 70 },
    { title: '期初余额', dataIndex: 'openingBalance', align: 'right' as const, className: 'num', render: decimalText },
    {
      title: '当前余额',
      dataIndex: 'balance',
      align: 'right' as const,
      className: 'num',
      render: (v: string) => <span style={{ fontWeight: 600 }}>{decimalText(v)}</span>,
    },
    {
      title: '状态',
      dataIndex: 'status',
      width: 80,
      render: (v: string) => (
        <Tag style={{ margin: 0, border: 'none', ...statusToneStyle[v === 'ACTIVE' ? 'success' : 'neutral'] }}>{v === 'ACTIVE' ? '启用' : '停用'}</Tag>
      ),
    },
    ...(canManage
      ? [{
          title: '操作',
          width: 140,
          render: (_: unknown, r: BankAccountItem) => (
            <Space size={0}>
              <Button type="link" size="small" onClick={() => setAccountModal(r)}>编辑</Button>
              <Popconfirm title={`确认${r.status === 'ACTIVE' ? '停用' : '启用'}账户 ${r.accountCode}？`} onConfirm={() => toggleAccount.mutate(r)}>
                <Button type="link" size="small" danger={r.status === 'ACTIVE'}>{r.status === 'ACTIVE' ? '停用' : '启用'}</Button>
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
          <Title level={4} style={{ margin: 0, fontWeight: 700 }}>资金管理</Title>
          <Text type="secondary">银行/现金账户、内部转账、银行流水导入与自动匹配、资金预测与汇率维护。</Text>
        </div>
      </div>

      <div className="nx-metrics" style={{ marginBottom: 16 }}>
        <StatCard label="账户资金总额" value={summary.data ? decimalText(summary.data.accountTotal) : '—'} suffix="CNY" sub={`共 ${summary.data?.accountCount ?? 0} 个账户`} />
        <StatCard label="累计收款" value={summary.data ? decimalText(summary.data.totalInflow) : '—'} suffix="CNY" color="#15803D" sub="含未指定账户的收付款" />
        <StatCard label="累计付款" value={summary.data ? decimalText(summary.data.totalOutflow) : '—'} suffix="CNY" color="#B45309" sub="含未指定账户的收付款" />
        <StatCard
          label="预计资金结余"
          value={summary.data ? decimalText(summary.data.projectedBalance) : '—'}
          suffix="CNY"
          color="#4F46E5"
          sub={summary.data ? `预计收款 ${decimalText(summary.data.expectedInflow)} · 预计付款 ${decimalText(summary.data.expectedOutflow)}` : undefined}
        />
      </div>

      <Card size="small">
        <Tabs
          activeKey={tab}
          onChange={setTab}
          items={[
            {
              key: 'accounts',
              label: '资金账户',
              children: (
                <>
                  <Flex justify="flex-end" style={{ marginBottom: 12 }}>
                    {canManage && (
                      <Button type="primary" icon={<PlusOutlined />} onClick={() => setAccountModal(null)}>新建账户</Button>
                    )}
                  </Flex>
                  <Table<BankAccountItem>
                    size="small"
                    rowKey="id"
                    loading={accounts.isLoading}
                    dataSource={accountList}
                    columns={accountColumns}
                    pagination={false}
                    locale={{ emptyText: '暂无资金账户，点击「新建账户」添加银行或现金账户' }}
                    scroll={{ x: 'max-content' }}
                  />
                </>
              ),
            },
            {
              key: 'transfers',
              label: '内部转账',
              children: (
                <>
                  <Flex justify="flex-end" style={{ marginBottom: 12 }}>
                    {canManage && (
                      <Button type="primary" icon={<SwapOutlined />} onClick={() => setTransferOpen(true)}>新建转账</Button>
                    )}
                  </Flex>
                  <Table<FundTransferItem>
                    size="small"
                    rowKey="id"
                    loading={transfers.isLoading}
                    dataSource={transfers.data?.items ?? []}
                    pagination={false}
                    locale={{ emptyText: '暂无内部转账记录' }}
                    columns={[
                      { title: '转账单号', dataIndex: 'transferNo', width: 150 },
                      { title: '转出账户', dataIndex: 'fromAccountName', render: (v: string | null) => v || '—' },
                      { title: '转入账户', dataIndex: 'toAccountName', render: (v: string | null) => v || '—' },
                      { title: '金额', dataIndex: 'amount', align: 'right', className: 'num', render: decimalText },
                      { title: '转账日期', dataIndex: 'transferDate', width: 110 },
                      { title: '备注', dataIndex: 'remark', render: (v: string | null) => v || '—' },
                    ]}
                  />
                </>
              ),
            },
            {
              key: 'statement',
              label: '银行流水',
              children: (
                <>
                  <Flex justify="space-between" wrap gap={8} style={{ marginBottom: 12 }}>
                    <Space wrap>
                      <Select
                        allowClear
                        placeholder="全部账户"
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
                          { value: 'ALL', label: '全部状态' },
                          { value: 'UNMATCHED', label: '未匹配' },
                          { value: 'MATCHED', label: '已匹配' },
                        ]}
                      />
                    </Space>
                    {canManage && (
                      <Button type="primary" icon={<PlusOutlined />} onClick={() => setImportOpen(true)} disabled={!accountList.length}>
                        导入流水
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
                    locale={{ emptyText: '暂无银行流水，点击「导入流水」粘贴对账单明细' }}
                    columns={[
                      { title: '账户', dataIndex: 'accountName', render: (v: string | null) => v || '—' },
                      { title: '日期', dataIndex: 'transactionDate', width: 110 },
                      {
                        title: '方向',
                        dataIndex: 'direction',
                        width: 80,
                        render: (v: string) => (
                          <Tag style={{ margin: 0, border: 'none', ...statusToneStyle[v === 'IN' ? 'success' : 'warning'] }}>{v === 'IN' ? '收入' : '支出'}</Tag>
                        ),
                      },
                      { title: '金额', dataIndex: 'amount', align: 'right', className: 'num', render: decimalText },
                      { title: '对方户名', dataIndex: 'counterpartyName', render: (v: string | null) => v || '—' },
                      { title: '摘要', dataIndex: 'summary', render: (v: string | null) => v || '—' },
                      { title: '流水号', dataIndex: 'bankRef', render: (v: string | null) => v || '—' },
                      {
                        title: '状态',
                        dataIndex: 'status',
                        width: 100,
                        render: (v: string) => (
                          <Tag style={{ margin: 0, border: 'none', ...statusToneStyle[v === 'MATCHED' ? 'success' : 'warning'] }}>{v === 'MATCHED' ? '已匹配' : '未匹配'}</Tag>
                        ),
                      },
                      ...(canManage
                        ? [{
                            title: '操作',
                            width: 80,
                            render: (_: unknown, r: BankStatementItem) =>
                              r.status === 'UNMATCHED' ? (
                                <Button type="link" size="small" onClick={() => setMatchLine(r)}>匹配</Button>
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
              label: '汇率维护',
              children: (
                <>
                  <Flex justify="flex-end" style={{ marginBottom: 12 }}>
                    {canManage && (
                      <Button type="primary" icon={<PlusOutlined />} onClick={() => setRateOpen(true)}>维护汇率</Button>
                    )}
                  </Flex>
                  <Alert
                    type="info"
                    showIcon
                    style={{ marginBottom: 12 }}
                    message={
                      latestRates.size
                        ? `最新参考汇率（1 外币兑 CNY）：${[...latestRates.values()].map((r) => `${r.currency} ${Number(r.rate).toFixed(4)}`).join(' · ')}`
                        : '尚未维护汇率。新增后可按最新生效汇率折算外币金额。'
                    }
                  />
                  <Table<ExchangeRateItem>
                    size="small"
                    rowKey="id"
                    loading={rates.isLoading}
                    dataSource={rates.data?.items ?? []}
                    pagination={false}
                    locale={{ emptyText: '暂无汇率记录' }}
                    columns={[
                      { title: '币种', dataIndex: 'currency', width: 90 },
                      { title: '汇率（兑 CNY）', dataIndex: 'rate', align: 'right', className: 'num', render: (v: string) => Number(v).toFixed(4) },
                      { title: '生效日期', dataIndex: 'effectiveDate', width: 120 },
                      { title: '备注', dataIndex: 'remark', render: (v: string | null) => v || '—' },
                    ]}
                  />
                  {summary.data?.monthly?.length ? (
                    <div style={{ marginTop: 20 }}>
                      <Text strong>近 6 个月现金流</Text>
                      <Table
                        style={{ marginTop: 8 }}
                        size="small"
                        rowKey="month"
                        pagination={false}
                        dataSource={summary.data.monthly}
                        columns={[
                          { title: '月份', dataIndex: 'month', width: 110 },
                          { title: '流入', dataIndex: 'inflow', align: 'right', className: 'num', render: decimalText },
                          { title: '流出', dataIndex: 'outflow', align: 'right', className: 'num', render: decimalText },
                          { title: '净流量', dataIndex: 'net', align: 'right', className: 'num', render: decimalText },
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

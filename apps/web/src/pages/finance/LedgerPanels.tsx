import { PlusOutlined, PrinterOutlined } from '@ant-design/icons';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Alert, App, Button, Form, Input, Modal, Popconfirm, Result, Select, Space, Table, Tag, Typography } from 'antd';
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { PERMISSIONS } from '@nexus/shared';
import { usePermissions } from '../../hooks/usePermissions';
import { PrintModal } from '../../components/PrintModal';
import {
  ApiError,
  authApi,
  financeApi,
  type InvoiceItem,
  type JournalEntryItem,
  type JournalLineItem,
  type LedgerAccountItem,
  type TrialBalanceItem,
} from '../../services/api';
import { statusToneStyle } from '../../theme';

const { Text } = Typography;

function decimalText(value: string) {
  const sign = value.startsWith('-') ? '-' : '';
  const raw = sign ? value.slice(1) : value;
  const [whole, rest] = raw.split('.');
  const fraction = rest?.replace(/0+$/, '');
  return sign + whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',') + (fraction ? `.${fraction}` : '');
}

function today() {
  return new Intl.DateTimeFormat('sv-SE').format(new Date());
}

const SOURCE_LABEL: Record<string, string> = {
  DELIVERY: '销售发货',
  PURCHASE_RECEIPT: '采购收货',
  FINANCE_PAYMENT: '收付款',
  MANUAL: '手工凭证',
  REVERSAL: '反向凭证',
  SALES_RETURN: '销售退货',
  PURCHASE_RETURN: '采购退货',
  CARRY_FORWARD: '损益结转',
};
const ACCOUNT_TYPE_LABEL: Record<string, string> = {
  ASSET: '资产',
  LIABILITY: '负债',
  EQUITY: '权益',
  REVENUE: '收入',
  EXPENSE: '费用',
};

function CreateJournalModal({ onClose }: { onClose: () => void }) {
  const { message } = App.useApp();
  const qc = useQueryClient();
  const [form] = Form.useForm();
  const accounts = useQuery({ queryKey: ['finance', 'accounts'], queryFn: financeApi.accounts });
  const create = useMutation({
    mutationFn: (values: Record<string, unknown>) =>
      financeApi.createJournalEntry({
        voucherDate: values.voucherDate,
        description: values.description,
        lines: (values.lines as Record<string, unknown>[]).map((l) => ({
          accountId: l.accountId,
          summary: l.summary ?? '',
          debit: l.debit ? String(l.debit) : '0',
          credit: l.credit ? String(l.credit) : '0',
        })),
      }),
    onSuccess: async (entry) => {
      message.success(`凭证 ${entry.voucherNo} 已保存为待审核，需审核过账后才计入余额`);
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['finance', 'journal'] }),
        qc.invalidateQueries({ queryKey: ['finance', 'trial'] }),
        qc.invalidateQueries({ queryKey: ['finance', 'periods'] }),
      ]);
      onClose();
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : '保存失败'),
  });
  const submit = async () => create.mutate(await form.validateFields());
  const accountOptions = (accounts.data ?? []).map((a) => ({ value: a.id, label: `${a.accountCode} ${a.accountName}` }));

  return (
    <Modal open title="新建记账凭证" width={860} okText="保存凭证" onOk={submit} confirmLoading={create.isPending} onCancel={onClose} destroyOnHidden>
      <Form
        form={form}
        layout="vertical"
        initialValues={{ voucherDate: today(), lines: [{}, {}] }}
      >
        <Space style={{ width: '100%' }} size={12} align="start">
          <Form.Item name="voucherDate" label="凭证日期" rules={[{ required: true, message: '必填' }]} style={{ width: 160 }}>
            <Input type="date" />
          </Form.Item>
          <Form.Item name="description" label="摘要" rules={[{ required: true, whitespace: true, message: '请填写摘要' }]} style={{ flex: 1, minWidth: 360 }}>
            <Input maxLength={300} placeholder="例如：支付办公费用" />
          </Form.Item>
        </Space>
        <Form.List name="lines">
          {(fields, { add, remove }) => (
            <>
              <div style={{ fontWeight: 600, marginBottom: 8 }}>分录（借贷合计必须相等）</div>
              {fields.map((field) => (
                <Space key={field.key} align="center" style={{ display: 'flex', marginBottom: 6 }} size={8}>
                  <Form.Item name={[field.name, 'accountId']} rules={[{ required: true, message: '科目' }]} style={{ width: 230, marginBottom: 0 }}>
                    <Select showSearch optionFilterProp="label" placeholder="选择科目" options={accountOptions} />
                  </Form.Item>
                  <Form.Item name={[field.name, 'summary']} style={{ width: 240, marginBottom: 0 }}>
                    <Input placeholder="分录摘要" maxLength={200} />
                  </Form.Item>
                  <Form.Item name={[field.name, 'debit']} style={{ width: 120, marginBottom: 0 }}>
                    <Input className="num" inputMode="decimal" placeholder="借方" />
                  </Form.Item>
                  <Form.Item name={[field.name, 'credit']} style={{ width: 120, marginBottom: 0 }}>
                    <Input className="num" inputMode="decimal" placeholder="贷方" />
                  </Form.Item>
                  <Button type="text" danger disabled={fields.length <= 2} onClick={() => remove(field.name)}>删除</Button>
                </Space>
              ))}
              <Button type="dashed" block icon={<PlusOutlined />} onClick={() => add({})}>添加分录行</Button>
            </>
          )}
        </Form.List>
      </Form>
    </Modal>
  );
}

function EntryDetailModal({ id, onClose, onNavigate }: { id: string; onClose: () => void; onNavigate: (id: string) => void }) {
  const { can } = usePermissions();
  const { message } = App.useApp();
  const qc = useQueryClient();
  const [reversing, setReversing] = useState(false);
  const [form] = Form.useForm<{ voucherDate: string; reason: string }>();
  const reverse = useMutation({
    mutationFn: (values: { voucherDate: string; reason: string }) => financeApi.reverseJournal(id, values),
    onSuccess: async entry => {
      message.success(`反向凭证 ${entry.voucherNo} 已生成`);
      setReversing(false);
      await qc.invalidateQueries({ queryKey: ['finance'] });
      onNavigate(entry.id);
    },
    onError: err => message.error(err instanceof ApiError ? err.message : '冲销失败'),
  });
  const post = useMutation({
    mutationFn: () => financeApi.postJournalEntry(id),
    onSuccess: async entry => {
      message.success(`凭证 ${entry.voucherNo} 已审核过账`);
      await qc.invalidateQueries({ queryKey: ['finance'] });
    },
    onError: err => message.error(err instanceof ApiError ? err.message : '过账失败'),
  });
  const q = useQuery({ queryKey: ['finance', 'journal-entry', id], queryFn: () => financeApi.journalEntry(id) });
  const [printOpen, setPrintOpen] = useState(false);
  const canPost = can(PERMISSIONS.FINANCE_JOURNAL_POST);
  return (
    <>
    <Modal open title={q.data ? `凭证 ${q.data.voucherNo}` : '凭证详情'} footer={null} onCancel={onClose} width={780}>
      {q.data && (
        <div>
          <div style={{ marginBottom: 10, display: 'flex', gap: 16, flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between' }}>
            <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', alignItems: 'center' }}>
              <Text type="secondary">日期：{q.data.voucherDate}</Text>
              <Text type="secondary">来源：{q.data.sourceType ? (SOURCE_LABEL[q.data.sourceType] ?? q.data.sourceType) : '—'}{q.data.sourceNo ? ` / ${q.data.sourceNo}` : ''}</Text>
              <Tag style={{ margin: 0, border: 'none', ...statusToneStyle[q.data.status === 'POSTED' ? 'success' : 'warning'] }}>
                {q.data.status === 'POSTED' ? '已过账' : '待审核'}
              </Tag>
              {q.data.reviewedAt && (
                <Text type="secondary">审核时间：{new Date(q.data.reviewedAt).toLocaleString('zh-CN', { hour12: false })}</Text>
              )}
            </div>
            <Space>
              {canPost && q.data.status === 'DRAFT' && (
                <Popconfirm title="确认审核通过并过账？" okText="审核过账" cancelText="返回" onConfirm={() => post.mutate()}>
                  <Button size="small" type="primary" loading={post.isPending}>审核过账</Button>
                </Popconfirm>
              )}
              {can(PERMISSIONS.FINANCE_JOURNAL_REVERSE) && q.data.status === 'POSTED' && !q.data.reversalOfId && !q.data.reversedAt && (
                <Button size="small" danger onClick={() => { form.resetFields(); setReversing(true); }}>冲销凭证</Button>
              )}
              <Button size="small" icon={<PrinterOutlined />} onClick={() => setPrintOpen(true)}>打印</Button>
            </Space>
          </div>
          <Space style={{ marginBottom: 10 }}>
            {q.data.original && <Button type="link" onClick={() => onNavigate(q.data!.original!.id)}>原凭证：{q.data.original.voucherNo}</Button>}
            {q.data.reversal && <Button type="link" onClick={() => onNavigate(q.data!.reversal!.id)}>反向凭证：{q.data.reversal.voucherNo}</Button>}
          </Space>
          {q.data.reversalReason && <Alert type="info" message={`冲销原因：${q.data.reversalReason}`} style={{ marginBottom: 10 }} />}
          <div style={{ marginBottom: 10 }}>{q.data.description}</div>
          <Table<JournalLineItem>
            size="small"
            rowKey="id"
            pagination={false}
            dataSource={q.data.lines}
            columns={[
              { title: '科目', render: (_, l) => `${l.accountCode ?? ''} ${l.accountName ?? ''}` },
              { title: '摘要', dataIndex: 'summary', render: (v: string | null) => v || '—' },
              { title: '借方', dataIndex: 'debit', align: 'right', className: 'num', render: decimalText },
              { title: '贷方', dataIndex: 'credit', align: 'right', className: 'num', render: decimalText },
            ]}
          />
        </div>
      )}
    </Modal>
    <Modal open={reversing} title="冲销凭证" okText="生成反向凭证" cancelText="取消" onOk={form.submit}
      onCancel={() => setReversing(false)} confirmLoading={reverse.isPending} closable={!reverse.isPending}
      maskClosable={!reverse.isPending} cancelButtonProps={{ disabled: reverse.isPending }}>
      <Alert type="warning" showIcon style={{ marginBottom: 12 }} message="仅调整总账，不撤销库存或收付款业务。原凭证保留，反向凭证在所选开放期间入账。" />
      <Form form={form} layout="vertical" disabled={reverse.isPending} initialValues={{ voucherDate: today() }} onFinish={values => reverse.mutate(values)}>
        <Form.Item label="冲销日期" name="voucherDate" rules={[{ required: true, message: '请选择日期' }]}>
          <Input type="date" min={q.data?.voucherDate} />
        </Form.Item>
        <Form.Item label="冲销原因" name="reason" rules={[{ required: true, whitespace: true, message: '请填写冲销原因' }]}>
          <Input.TextArea maxLength={500} rows={3} />
        </Form.Item>
      </Form>
    </Modal>
    {printOpen && <PrintModal entityType="journal-entry" entityId={id} onClose={() => setPrintOpen(false)} />}
    </>
  );
}

export function JournalTab() {
  const { me, can } = usePermissions();
  const allowed = can(PERMISSIONS.FINANCE_LEDGER_VIEW);
  const canManage = can(PERMISSIONS.FINANCE_LEDGER_MANAGE);
  const canPost = can(PERMISSIONS.FINANCE_JOURNAL_POST);
  const { message } = App.useApp();
  const qc = useQueryClient();
  const [page, setPage] = useState(1);
  const [keyword, setKeyword] = useState('');
  const [status, setStatus] = useState('ALL');
  const [creating, setCreating] = useState(false);
  const [viewId, setViewId] = useState('');
  const myId = me.data?.user.userId;
  const q = useQuery({
    queryKey: ['finance', 'journal', page, keyword, status],
    queryFn: () => financeApi.journalEntries({ page, size: 20, keyword, status }),
    enabled: allowed,
  });
  const refresh = () => qc.invalidateQueries({ queryKey: ['finance'] });
  const postMut = useMutation({
    mutationFn: (id: string) => financeApi.postJournalEntry(id),
    onSuccess: async (entry) => {
      message.success(`凭证 ${entry.voucherNo} 已审核过账`);
      await refresh();
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : '过账失败'),
  });
  const deleteMut = useMutation({
    mutationFn: (id: string) => financeApi.deleteJournalDraft(id),
    onSuccess: async () => {
      message.success('草稿凭证已删除');
      await refresh();
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : '删除失败'),
  });

  if (me.isLoading) return null;
  if (!allowed) return <Result status="403" title="没有总账查看权限" />;

  return (
    <div>
      <div style={{ display: 'flex', gap: 8, marginBottom: 12, flexWrap: 'wrap' }}>
        <Input.Search
          placeholder="搜索凭证号 / 摘要 / 来源单号"
          allowClear
          style={{ width: 280 }}
          onSearch={(v) => { setPage(1); setKeyword(v.trim()); }}
        />
        <Select
          value={status}
          style={{ width: 130 }}
          onChange={(v) => { setPage(1); setStatus(v); }}
          options={[
            { value: 'ALL', label: '全部状态' },
            { value: 'DRAFT', label: '待审核' },
            { value: 'POSTED', label: '已过账' },
          ]}
        />
        <div style={{ flex: 1 }} />
        {canManage && (
          <Button type="primary" icon={<PlusOutlined />} onClick={() => setCreating(true)}>
            新建凭证
          </Button>
        )}
      </div>
      <Table<JournalEntryItem>
        size="small"
        rowKey="id"
        loading={q.isFetching}
        dataSource={q.data?.items ?? []}
        scroll={{ x: 1040 }}
        pagination={{ current: page, pageSize: 20, total: q.data?.total ?? 0, showSizeChanger: false, onChange: setPage, showTotal: (n) => `共 ${n} 条` }}
        columns={[
          { title: '凭证号', dataIndex: 'voucherNo', width: 150, render: (v: string, r) => <a onClick={() => setViewId(r.id)}>{v}</a> },
          { title: '日期', dataIndex: 'voucherDate', width: 100 },
          { title: '摘要', dataIndex: 'description', ellipsis: true },
          {
            title: '状态',
            dataIndex: 'status',
            width: 88,
            render: (v: string) => (
              <Tag style={{ margin: 0, border: 'none', ...statusToneStyle[v === 'POSTED' ? 'success' : 'warning'] }}>
                {v === 'POSTED' ? '已过账' : '待审核'}
              </Tag>
            ),
          },
          { title: '冲销状态', width: 100, render: (_, r) => r.reversalOfId ? <Tag color="blue">反向凭证</Tag> : r.reversedAt ? <Tag color="orange">已冲销</Tag> : '—' },
          { title: '来源', dataIndex: 'sourceType', width: 100, render: (v: string | null) => (v ? (SOURCE_LABEL[v] ?? v) : '—') },
          { title: '来源单号', dataIndex: 'sourceNo', width: 130, render: (v: string | null) => v || '—' },
          { title: '借方合计', dataIndex: 'totalDebit', width: 110, align: 'right', className: 'num', render: decimalText },
          { title: '贷方合计', dataIndex: 'totalCredit', width: 110, align: 'right', className: 'num', render: decimalText },
          ...(canPost || canManage
            ? [{
                title: '操作',
                width: 150,
                render: (_: unknown, r: JournalEntryItem) => {
                  if (r.status !== 'DRAFT') return <span style={{ color: '#CBD5E1' }}>—</span>;
                  const self = Boolean(myId && r.createdBy === myId);
                  const busy = (postMut.isPending && postMut.variables === r.id) || (deleteMut.isPending && deleteMut.variables === r.id);
                  return (
                    <Space size={0}>
                      {canPost && (
                        <Popconfirm
                          title={self ? '制单人不能审核自己的凭证' : '确认审核通过并过账？'}
                          okText="审核过账"
                          cancelText="返回"
                          disabled={self || busy}
                          onConfirm={() => postMut.mutate(r.id)}
                        >
                          <Button size="small" type="link" disabled={self || busy} loading={postMut.isPending && postMut.variables === r.id}>
                            审核过账
                          </Button>
                        </Popconfirm>
                      )}
                      {canManage && (
                        <Popconfirm title="确认删除该草稿凭证？" okText="删除" cancelText="返回" disabled={busy} onConfirm={() => deleteMut.mutate(r.id)}>
                          <Button size="small" type="link" danger disabled={busy}>删除</Button>
                        </Popconfirm>
                      )}
                    </Space>
             );
                },
              }]
            : []),
        ]}
      />
      {creating && <CreateJournalModal onClose={() => setCreating(false)} />}
      {viewId && <EntryDetailModal key={viewId} id={viewId} onClose={() => setViewId('')} onNavigate={setViewId} />}
    </div>
  );
}

export function TrialBalanceTab() {
  const { me, can } = usePermissions();
  const allowed = can(PERMISSIONS.FINANCE_LEDGER_VIEW);
  const [period, setPeriod] = useState('');
  const q = useQuery({ queryKey: ['finance', 'trial', period], queryFn: () => financeApi.trialBalance(period || undefined), enabled: allowed });
  const data = q.data;
  if (me.isLoading) return null;
  if (!allowed) return <Result status="403" title="没有总账查看权限" />;
  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 10, flexWrap: 'wrap', gap: 8 }}>
        <Space><Input aria-label="余额会计期间" type="month" value={period} onChange={e => setPeriod(e.target.value)} /><Button onClick={() => setPeriod('')}>全部期间</Button></Space>
        <Text type="secondary">原凭证及反向凭证均参与统计；期末余额 = 期初 + 本期借方 − 本期贷方。</Text>
        <Space size={16}>
          <span>借方合计：<b className="num">{data ? decimalText(data.totalDebit) : '—'}</b></span>
          <span>贷方合计：<b className="num">{data ? decimalText(data.totalCredit) : '—'}</b></span>
        </Space>
      </div>
      <Table<TrialBalanceItem>
        size="small"
        rowKey="accountId"
        loading={q.isFetching}
        dataSource={data?.items ?? []}
        pagination={false}
        columns={[
          { title: '科目编码', dataIndex: 'accountCode', width: 110 },
          { title: '科目名称', dataIndex: 'accountName' },
          { title: '类型', dataIndex: 'accountType', width: 80, render: (v: string) => ACCOUNT_TYPE_LABEL[v] ?? v },
          { title: '期初余额', dataIndex: 'openingBalance', width: 130, align: 'right', className: 'num', render: decimalText },
          { title: '借方发生额', dataIndex: 'debit', width: 130, align: 'right', className: 'num', render: decimalText },
          { title: '贷方发生额', dataIndex: 'credit', width: 130, align: 'right', className: 'num', render: decimalText },
          { title: '余额（借−贷）', dataIndex: 'balance', width: 130, align: 'right', className: 'num', render: decimalText },
        ]}
      />
    </div>
  );
}

function CreateInvoiceModal({ onClose }: { onClose: () => void }) {
  const { message } = App.useApp();
  const qc = useQueryClient();
  const [form] = Form.useForm();
  const invoiceType = Form.useWatch('invoiceType', form) ?? 'SALES';
  const orders = useQuery({
    queryKey: ['finance', 'invoice-orders', invoiceType],
    queryFn: () => (invoiceType === 'SALES' ? financeApi.receivables({ page: 1, size: 100 }) : financeApi.payables({ page: 1, size: 100 })),
  });
  const create = useMutation({
    mutationFn: (values: { invoiceType: 'SALES' | 'PURCHASE'; sourceOrderId: string; invoiceDate: string; remark?: string }) =>
      financeApi.createInvoice({ ...values, remark: values.remark ?? '' }),
    onSuccess: async (inv) => {
      message.success(`发票 ${inv.invoiceNo} 已开具`);
      await qc.invalidateQueries({ queryKey: ['finance', 'invoices'] });
      onClose();
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : '开票失败'),
  });
  return (
    <Modal open title="开具发票" okText="确认开票" onOk={form.submit} confirmLoading={create.isPending} onCancel={onClose} destroyOnHidden>
      <Form form={form} layout="vertical" initialValues={{ invoiceType: 'SALES', invoiceDate: today() }} onFinish={(v) => create.mutate(v)}>
        <Form.Item name="invoiceType" label="发票类型" rules={[{ required: true }]}>
          <Select options={[{ value: 'SALES', label: '销售发票' }, { value: 'PURCHASE', label: '采购发票' }]} />
        </Form.Item>
        <Form.Item name="sourceOrderId" label="来源订单" rules={[{ required: true, message: '请选择订单' }]}>
          <Select
            showSearch
            optionFilterProp="label"
            loading={orders.isLoading}
            placeholder="选择已批准/完成的订单"
            options={(orders.data?.items ?? []).map((o) => ({
              value: o.id,
              label: `${o.documentNo} · ${o.partyName ?? ''} · ${decimalText(o.totalAmount)}`,
            }))}
          />
        </Form.Item>
        <Form.Item name="invoiceDate" label="开票日期" rules={[{ required: true }]}>
          <Input type="date" />
        </Form.Item>
        <Form.Item name="remark" label="备注"><Input maxLength={1000} /></Form.Item>
      </Form>
    </Modal>
  );
}

export function InvoiceTab() {
  const { message } = App.useApp();
  const qc = useQueryClient();
  const { me, can } = usePermissions();
  const allowed = can(PERMISSIONS.FINANCE_INVOICE_VIEW);
  const canManage = can(PERMISSIONS.FINANCE_INVOICE_MANAGE);
  const [searchParams, setSearchParams] = useSearchParams();
  const keyword = searchParams.get('keyword') ?? '';
  const pageParam = Number(searchParams.get('invoicePage'));
  const page = Number.isInteger(pageParam) && pageParam > 0 ? pageParam : 1;
  const setInvoiceQuery = (patch: Record<string, string | undefined>) => {
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      for (const [key, value] of Object.entries(patch)) {
        if (value === undefined || value === '') next.delete(key);
        else next.set(key, value);
      }
      return next;
    });
  };
  const [creating, setCreating] = useState(false);
  const q = useQuery({ queryKey: ['finance', 'invoices', page, keyword], queryFn: () => financeApi.invoices({ page, size: 20, keyword }), enabled: allowed });
  const voidMut = useMutation({
    mutationFn: (id: string) => financeApi.voidInvoice(id),
    onSuccess: async () => {
      message.success('发票已作废');
      await qc.invalidateQueries({ queryKey: ['finance', 'invoices'] });
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : '作废失败'),
  });
  if (me.isLoading) return null;
  if (!allowed) return <Result status="403" title="没有发票查看权限" />;
  return (
    <div>
      <div style={{ display: 'flex', gap: 8, marginBottom: 12, flexWrap: 'wrap' }}>
        <Input.Search key={keyword} defaultValue={keyword} placeholder="搜索发票号 / 订单号 / 往来单位" allowClear style={{ width: 280 }} onSearch={(v) => setInvoiceQuery({ keyword: v.trim() || undefined, invoicePage: undefined })} />
        <div style={{ flex: 1 }} />
        {canManage && <Button type="primary" icon={<PlusOutlined />} onClick={() => setCreating(true)}>开具发票</Button>}
      </div>
      <Table<InvoiceItem>
        size="small"
        rowKey="id"
        loading={q.isFetching}
        dataSource={q.data?.items ?? []}
        scroll={{ x: 960 }}
        pagination={{ current: page, pageSize: 20, total: q.data?.total ?? 0, showSizeChanger: false, onChange: (p: number) => setInvoiceQuery({ invoicePage: p > 1 ? String(p) : undefined }), showTotal: (n) => `共 ${n} 条` }}
        columns={[
          { title: '发票号', dataIndex: 'invoiceNo', width: 140 },
          { title: '类型', dataIndex: 'invoiceType', width: 80, render: (v: string) => (v === 'SALES' ? '销售' : '采购') },
          { title: '来源订单', dataIndex: 'sourceOrderNo', width: 140, render: (v: string, r: InvoiceItem) => r.sourceOrderId
            ? <Link to={`${r.invoiceType === 'SALES' ? '/sales/orders' : '/purchase/orders'}?detail=${r.sourceOrderId}`}>{v}</Link>
            : v },
          { title: '往来单位', dataIndex: 'partyName', render: (v: string | null) => v ?? '—' },
          { title: '未税金额', dataIndex: 'amount', width: 100, align: 'right', className: 'num', render: decimalText },
          { title: '税额', dataIndex: 'taxAmount', width: 90, align: 'right', className: 'num', render: decimalText },
          { title: '价税合计', dataIndex: 'totalAmount', width: 110, align: 'right', className: 'num', render: decimalText },
          { title: '开票日期', dataIndex: 'invoiceDate', width: 100 },
          {
            title: '状态',
            dataIndex: 'status',
            width: 84,
            render: (v: string) => (
              <Tag style={{ margin: 0, border: 'none', ...statusToneStyle[v === 'ISSUED' ? 'success' : 'neutral'] }}>
                {v === 'ISSUED' ? '已开具' : '已作废'}
              </Tag>
            ),
          },
          ...(canManage
            ? [
                {
                  title: '操作',
                  width: 70,
                  render: (_: unknown, r: InvoiceItem) =>
                    r.status === 'ISSUED' ? (
                      <Popconfirm title="确认作废该发票？" okText="作废" cancelText="返回" onConfirm={() => voidMut.mutate(r.id)}>
                        <Button size="small" type="link" danger>作废</Button>
                      </Popconfirm>
                    ) : (
                      <span style={{ color: '#CBD5E1' }}>—</span>
                    ),
                },
              ]
            : []),
        ]}
      />
      {creating && <CreateInvoiceModal onClose={() => setCreating(false)} />}
    </div>
  );
}

export const ledgerAccountLabel = (a: LedgerAccountItem) => `${a.accountCode} ${a.accountName}`;

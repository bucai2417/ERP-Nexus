import { PlusOutlined, PrinterOutlined } from '@ant-design/icons';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Alert, App, Button, Form, Input, Modal, Popconfirm, Result, Select, Space, Table, Tag, Typography } from 'antd';
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { PERMISSIONS } from '@nexus/shared';
import { usePermissions } from '../../hooks/usePermissions';
import { useI18n } from '../../i18n';
import { PrintModal } from '../../components/PrintModal';
import {
  ApiError,
  authApi,
  financeApi,
  orgApi,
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

function CreateJournalModal({ onClose }: { onClose: () => void }) {
  const { message } = App.useApp();
  const { t } = useI18n();
  const qc = useQueryClient();
  const [form] = Form.useForm();
  const accounts = useQuery({ queryKey: ['finance', 'accounts'], queryFn: financeApi.accounts });
  const accessible = useQuery({ queryKey: ['org', 'accessible-legal-entities'], queryFn: orgApi.accessibleLegalEntities });
  const counterpartyOptions = (accessible.data?.items ?? [])
    .filter((item) => item.id && item.id !== accessible.data?.currentLegalEntityId)
    .map((item) => ({ value: item.id as string, label: `${item.entityCode} ${item.entityName}` }));
  const create = useMutation({
    mutationFn: (values: Record<string, unknown>) =>
      financeApi.createJournalEntry({
        voucherDate: values.voucherDate,
        description: values.description,
        counterpartyLegalEntityId: values.counterpartyLegalEntityId || undefined,
        lines: (values.lines as Record<string, unknown>[]).map((l) => ({
          accountId: l.accountId,
          summary: l.summary ?? '',
          debit: l.debit ? String(l.debit) : '0',
          credit: l.credit ? String(l.credit) : '0',
        })),
      }),
    onSuccess: async (entry) => {
      message.success(t('journal.create.saved', { no: entry.voucherNo }));
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['finance', 'journal'] }),
        qc.invalidateQueries({ queryKey: ['finance', 'trial'] }),
        qc.invalidateQueries({ queryKey: ['finance', 'periods'] }),
      ]);
      onClose();
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : t('journal.create.failed')),
  });
  const submit = async () => create.mutate(await form.validateFields());
  const accountOptions = (accounts.data ?? []).map((a) => ({ value: a.id, label: `${a.accountCode} ${a.accountName}` }));

  return (
    <Modal open title={t('journal.create.title')} width={860} okText={t('journal.create.ok')} onOk={submit} confirmLoading={create.isPending} onCancel={onClose} destroyOnHidden>
      <Form
        form={form}
        layout="vertical"
        initialValues={{ voucherDate: today(), lines: [{}, {}] }}
      >
        <Space style={{ width: '100%' }} size={12} align="start">
          <Form.Item name="voucherDate" label={t('journal.create.date')} rules={[{ required: true, message: t('journal.create.dateRequired') }]} style={{ width: 160 }}>
            <Input type="date" />
          </Form.Item>
          <Form.Item name="description" label={t('journal.create.description')} rules={[{ required: true, whitespace: true, message: t('journal.create.descriptionRequired') }]} style={{ flex: 1, minWidth: 360 }}>
            <Input maxLength={300} placeholder={t('journal.create.descriptionPlaceholder')} />
          </Form.Item>
        </Space>
        <Form.Item name="counterpartyLegalEntityId" label={t('journal.create.counterparty')} style={{ maxWidth: 360 }}>
          <Select allowClear showSearch optionFilterProp="label" placeholder={t('journal.create.counterpartyPlaceholder')} options={counterpartyOptions} />
        </Form.Item>
        <Form.List name="lines">
          {(fields, { add, remove }) => (
            <>
              <div style={{ fontWeight: 600, marginBottom: 8 }}>{t('journal.create.lines')}</div>
              {fields.map((field) => (
                <Space key={field.key} align="center" style={{ display: 'flex', marginBottom: 6 }} size={8}>
                  <Form.Item name={[field.name, 'accountId']} rules={[{ required: true, message: t('journal.create.accountRequired') }]} style={{ width: 230, marginBottom: 0 }}>
                    <Select showSearch optionFilterProp="label" placeholder={t('journal.create.accountPlaceholder')} options={accountOptions} />
                  </Form.Item>
                  <Form.Item name={[field.name, 'summary']} style={{ width: 240, marginBottom: 0 }}>
                    <Input placeholder={t('journal.create.lineSummary')} maxLength={200} />
                  </Form.Item>
                  <Form.Item name={[field.name, 'debit']} style={{ width: 120, marginBottom: 0 }}>
                    <Input className="num" inputMode="decimal" placeholder={t('journal.create.debit')} />
                  </Form.Item>
                  <Form.Item name={[field.name, 'credit']} style={{ width: 120, marginBottom: 0 }}>
                    <Input className="num" inputMode="decimal" placeholder={t('journal.create.credit')} />
                  </Form.Item>
                  <Button type="text" danger disabled={fields.length <= 2} onClick={() => remove(field.name)}>{t('journal.create.remove')}</Button>
                </Space>
              ))}
              <Button type="dashed" block icon={<PlusOutlined />} onClick={() => add({})}>{t('journal.create.addLine')}</Button>
            </>
          )}
        </Form.List>
      </Form>
    </Modal>
  );
}

function EntryDetailModal({ id, onClose, onNavigate }: { id: string; onClose: () => void; onNavigate: (id: string) => void }) {
  const { can } = usePermissions();
  const { t, locale } = useI18n();
  const { message } = App.useApp();
  const qc = useQueryClient();
  const [reversing, setReversing] = useState(false);
  const [form] = Form.useForm<{ voucherDate: string; reason: string }>();
  const reverse = useMutation({
    mutationFn: (values: { voucherDate: string; reason: string }) => financeApi.reverseJournal(id, values),
    onSuccess: async entry => {
      message.success(t('journal.reversed', { no: entry.voucherNo }));
      setReversing(false);
      await qc.invalidateQueries({ queryKey: ['finance'] });
      onNavigate(entry.id);
    },
    onError: err => message.error(err instanceof ApiError ? err.message : t('journal.reverseFailed')),
  });
  const post = useMutation({
    mutationFn: () => financeApi.postJournalEntry(id),
    onSuccess: async entry => {
      message.success(t('journal.posted', { no: entry.voucherNo }));
      await qc.invalidateQueries({ queryKey: ['finance'] });
    },
    onError: err => message.error(err instanceof ApiError ? err.message : t('journal.postFailed')),
  });
  const q = useQuery({ queryKey: ['finance', 'journal-entry', id], queryFn: () => financeApi.journalEntry(id) });
  const [printOpen, setPrintOpen] = useState(false);
  const canPost = can(PERMISSIONS.FINANCE_JOURNAL_POST);
  return (
    <>
    <Modal open title={q.data ? t('journal.detail.title', { no: q.data.voucherNo }) : t('journal.detail.titleLoading')} footer={null} onCancel={onClose} width={780}>
      {q.data && (
        <div>
          <div style={{ marginBottom: 10, display: 'flex', gap: 16, flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between' }}>
            <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', alignItems: 'center' }}>
              <Text type="secondary">{t('journal.detail.date', { date: q.data.voucherDate })}</Text>
              <Text type="secondary">{t('journal.detail.source', { source: `${q.data.sourceType ? t(`journal.source.${q.data.sourceType}`) : '—'}${q.data.sourceNo ? ` / ${q.data.sourceNo}` : ''}` })}</Text>
              <Tag style={{ margin: 0, border: 'none', ...statusToneStyle[q.data.status === 'POSTED' ? 'success' : 'warning'] }}>
                {t(`journal.status.${q.data.status}`)}
              </Tag>
              {q.data.reviewedAt && (
                <Text type="secondary">{t('journal.detail.reviewedAt', { time: new Date(q.data.reviewedAt).toLocaleString(locale, { hour12: false }) })}</Text>
              )}
            </div>
            <Space>
              {canPost && q.data.status === 'DRAFT' && (
                <Popconfirm title={t('journal.postConfirm')} okText={t('journal.post')} cancelText={t('common.back')} onConfirm={() => post.mutate()}>
                  <Button size="small" type="primary" loading={post.isPending}>{t('journal.post')}</Button>
                </Popconfirm>
              )}
              {can(PERMISSIONS.FINANCE_JOURNAL_REVERSE) && q.data.status === 'POSTED' && !q.data.reversalOfId && !q.data.reversedAt && (
                <Button size="small" danger onClick={() => { form.resetFields(); setReversing(true); }}>{t('journal.detail.reverse')}</Button>
              )}
              <Button size="small" icon={<PrinterOutlined />} onClick={() => setPrintOpen(true)}>{t('journal.print')}</Button>
            </Space>
          </div>
          <Space style={{ marginBottom: 10 }}>
            {q.data.original && <Button type="link" onClick={() => onNavigate(q.data!.original!.id)}>{t('journal.detail.original', { no: q.data.original.voucherNo })}</Button>}
            {q.data.reversal && <Button type="link" onClick={() => onNavigate(q.data!.reversal!.id)}>{t('journal.detail.reversal', { no: q.data.reversal.voucherNo })}</Button>}
          </Space>
          {q.data.reversalReason && <Alert type="info" message={t('journal.detail.reversalReason', { reason: q.data.reversalReason })} style={{ marginBottom: 10 }} />}
          {q.data.counterparty && (
            <div style={{ marginBottom: 8 }}>
              <Text type="secondary">{t('journal.detail.counterparty', { name: `${q.data.counterparty.entityCode} ${q.data.counterparty.entityName}` })}</Text>
            </div>
          )}
          <div style={{ marginBottom: 10 }}>{q.data.description}</div>
          <Table<JournalLineItem>
            size="small"
            rowKey="id"
            pagination={false}
            dataSource={q.data.lines}
            columns={[
              { title: t('journal.column.account'), render: (_, l) => `${l.accountCode ?? ''} ${l.accountName ?? ''}` },
              { title: t('journal.column.description'), dataIndex: 'summary', render: (v: string | null) => v || '—' },
              { title: t('journal.column.debit'), dataIndex: 'debit', align: 'right', className: 'num', render: decimalText },
              { title: t('journal.column.credit'), dataIndex: 'credit', align: 'right', className: 'num', render: decimalText },
            ]}
          />
        </div>
      )}
    </Modal>
    <Modal open={reversing} title={t('journal.detail.reverseTitle')} okText={t('journal.detail.reverseOk')} cancelText={t('common.cancel')} onOk={form.submit}
      onCancel={() => setReversing(false)} confirmLoading={reverse.isPending} closable={!reverse.isPending}
      maskClosable={!reverse.isPending} cancelButtonProps={{ disabled: reverse.isPending }}>
      <Alert type="warning" showIcon style={{ marginBottom: 12 }} message={t('journal.detail.reverseNotice')} />
      <Form form={form} layout="vertical" disabled={reverse.isPending} initialValues={{ voucherDate: today() }} onFinish={values => reverse.mutate(values)}>
        <Form.Item label={t('journal.detail.reverseDate')} name="voucherDate" rules={[{ required: true, message: t('journal.detail.reverseDateRequired') }]}>
          <Input type="date" min={q.data?.voucherDate} />
        </Form.Item>
        <Form.Item label={t('journal.detail.reverseReason')} name="reason" rules={[{ required: true, whitespace: true, message: t('journal.detail.reverseReasonRequired') }]}>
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
  const { t } = useI18n();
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
      message.success(t('journal.posted', { no: entry.voucherNo }));
      await refresh();
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : t('journal.postFailed')),
  });
  const deleteMut = useMutation({
    mutationFn: (id: string) => financeApi.deleteJournalDraft(id),
    onSuccess: async () => {
      message.success(t('journal.deleted'));
      await refresh();
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : t('journal.deleteFailed')),
  });

  if (me.isLoading) return null;
  if (!allowed) return <Result status="403" title={t('journal.noPermission')} />;

  return (
    <div>
      <div style={{ display: 'flex', gap: 8, marginBottom: 12, flexWrap: 'wrap' }}>
        <Input.Search
          placeholder={t('journal.search')}
          allowClear
          style={{ width: 280 }}
          onSearch={(v) => { setPage(1); setKeyword(v.trim()); }}
        />
        <Select
          value={status}
          style={{ width: 130 }}
          onChange={(v) => { setPage(1); setStatus(v); }}
          options={['ALL', 'DRAFT', 'POSTED'].map((value) => ({ value, label: t(`journal.status.${value}`) }))}
        />
        <div style={{ flex: 1 }} />
        {canManage && (
          <Button type="primary" icon={<PlusOutlined />} onClick={() => setCreating(true)}>
            {t('journal.new')}
          </Button>
        )}
      </div>
      <Table<JournalEntryItem>
        size="small"
        rowKey="id"
        loading={q.isFetching}
        dataSource={q.data?.items ?? []}
        scroll={{ x: 1040 }}
        pagination={{ current: page, pageSize: 20, total: q.data?.total ?? 0, showSizeChanger: false, onChange: setPage, showTotal: (n) => t('common.total', { n }) }}
        columns={[
          { title: t('journal.column.voucherNo'), dataIndex: 'voucherNo', width: 150, render: (v: string, r) => <a onClick={() => setViewId(r.id)}>{v}</a> },
          { title: t('journal.column.date'), dataIndex: 'voucherDate', width: 100 },
          { title: t('journal.column.description'), dataIndex: 'description', ellipsis: true },
          {
            title: t('journal.column.status'),
            dataIndex: 'status',
            width: 88,
            render: (v: string) => (
              <Tag style={{ margin: 0, border: 'none', ...statusToneStyle[v === 'POSTED' ? 'success' : 'warning'] }}>
                {t(`journal.status.${v}`)}
              </Tag>
            ),
          },
          { title: t('journal.column.reversalStatus'), width: 100, render: (_, r) => r.reversalOfId ? <Tag color="blue">{t('journal.tag.reversal')}</Tag> : r.reversedAt ? <Tag color="orange">{t('journal.tag.reversed')}</Tag> : '—' },
          { title: t('journal.column.source'), dataIndex: 'sourceType', width: 100, render: (v: string | null) => (v ? t(`journal.source.${v}`) : '—') },
          { title: t('journal.column.sourceNo'), dataIndex: 'sourceNo', width: 130, render: (v: string | null) => v || '—' },
          { title: t('journal.column.totalDebit'), dataIndex: 'totalDebit', width: 110, align: 'right', className: 'num', render: decimalText },
          { title: t('journal.column.totalCredit'), dataIndex: 'totalCredit', width: 110, align: 'right', className: 'num', render: decimalText },
          ...(canPost || canManage
            ? [{
                title: t('common.actions'),
                width: 150,
                render: (_: unknown, r: JournalEntryItem) => {
                  if (r.status !== 'DRAFT') return <span style={{ color: '#CBD5E1' }}>—</span>;
                  const self = Boolean(myId && r.createdBy === myId);
                  const busy = (postMut.isPending && postMut.variables === r.id) || (deleteMut.isPending && deleteMut.variables === r.id);
                  return (
                    <Space size={0}>
                      {canPost && (
                        <Popconfirm
                          title={self ? t('journal.selfReview') : t('journal.postConfirm')}
                          okText={t('journal.post')}
                          cancelText={t('common.back')}
                          disabled={self || busy}
                          onConfirm={() => postMut.mutate(r.id)}
                        >
                          <Button size="small" type="link" disabled={self || busy} loading={postMut.isPending && postMut.variables === r.id}>
                            {t('journal.post')}
                          </Button>
                        </Popconfirm>
                      )}
                      {canManage && (
                        <Popconfirm title={t('journal.deleteConfirm')} okText={t('journal.delete')} cancelText={t('common.back')} disabled={busy} onConfirm={() => deleteMut.mutate(r.id)}>
                          <Button size="small" type="link" danger disabled={busy}>{t('journal.delete')}</Button>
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
  const { t } = useI18n();
  const allowed = can(PERMISSIONS.FINANCE_LEDGER_VIEW);
  const [period, setPeriod] = useState('');
  const q = useQuery({ queryKey: ['finance', 'trial', period], queryFn: () => financeApi.trialBalance(period || undefined), enabled: allowed });
  const data = q.data;
  if (me.isLoading) return null;
  if (!allowed) return <Result status="403" title={t('journal.noPermission')} />;
  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 10, flexWrap: 'wrap', gap: 8 }}>
        <Space><Input aria-label={t('trial.periodAria')} type="month" value={period} onChange={e => setPeriod(e.target.value)} /><Button onClick={() => setPeriod('')}>{t('trial.allPeriods')}</Button></Space>
        <Text type="secondary">{t('trial.note')}</Text>
        <Space size={16}>
          <span>{t('trial.totalDebit')}<b className="num">{data ? decimalText(data.totalDebit) : '—'}</b></span>
          <span>{t('trial.totalCredit')}<b className="num">{data ? decimalText(data.totalCredit) : '—'}</b></span>
        </Space>
      </div>
      <Table<TrialBalanceItem>
        size="small"
        rowKey="accountId"
        loading={q.isFetching}
        dataSource={data?.items ?? []}
        pagination={false}
        columns={[
          { title: t('trial.column.accountCode'), dataIndex: 'accountCode', width: 110 },
          { title: t('trial.column.accountName'), dataIndex: 'accountName' },
          { title: t('trial.column.type'), dataIndex: 'accountType', width: 80, render: (v: string) => t(`journal.accountType.${v}`) },
          { title: t('trial.column.opening'), dataIndex: 'openingBalance', width: 130, align: 'right', className: 'num', render: decimalText },
          { title: t('trial.column.debit'), dataIndex: 'debit', width: 130, align: 'right', className: 'num', render: decimalText },
          { title: t('trial.column.credit'), dataIndex: 'credit', width: 130, align: 'right', className: 'num', render: decimalText },
          { title: t('trial.column.balance'), dataIndex: 'balance', width: 130, align: 'right', className: 'num', render: decimalText },
        ]}
      />
    </div>
  );
}

function CreateInvoiceModal({ onClose }: { onClose: () => void }) {
  const { message } = App.useApp();
  const { t } = useI18n();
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
      message.success(t('invoice.create.success', { no: inv.invoiceNo }));
      await qc.invalidateQueries({ queryKey: ['finance', 'invoices'] });
      onClose();
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : t('invoice.create.failed')),
  });
  return (
    <Modal open title={t('invoice.create.title')} okText={t('invoice.create.ok')} onOk={form.submit} confirmLoading={create.isPending} onCancel={onClose} destroyOnHidden>
      <Form form={form} layout="vertical" initialValues={{ invoiceType: 'SALES', invoiceDate: today() }} onFinish={(v) => create.mutate(v)}>
        <Form.Item name="invoiceType" label={t('invoice.create.type')} rules={[{ required: true }]}>
          <Select options={[{ value: 'SALES', label: t('invoice.create.typeSALES') }, { value: 'PURCHASE', label: t('invoice.create.typePURCHASE') }]} />
        </Form.Item>
        <Form.Item name="sourceOrderId" label={t('invoice.create.source')} rules={[{ required: true, message: t('invoice.create.sourceRequired') }]}>
          <Select
            showSearch
            optionFilterProp="label"
            loading={orders.isLoading}
            placeholder={t('invoice.create.sourcePlaceholder')}
            options={(orders.data?.items ?? []).map((o) => ({
              value: o.id,
              label: `${o.documentNo} · ${o.partyName ?? ''} · ${decimalText(o.totalAmount)}`,
            }))}
          />
        </Form.Item>
        <Form.Item name="invoiceDate" label={t('invoice.create.date')} rules={[{ required: true }]}>
          <Input type="date" />
        </Form.Item>
        <Form.Item name="remark" label={t('common.remark')}><Input maxLength={1000} /></Form.Item>
      </Form>
    </Modal>
  );
}

export function InvoiceTab() {
  const { message } = App.useApp();
  const { t } = useI18n();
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
      message.success(t('invoice.voided'));
      await qc.invalidateQueries({ queryKey: ['finance', 'invoices'] });
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : t('invoice.voidFailed')),
  });
  if (me.isLoading) return null;
  if (!allowed) return <Result status="403" title={t('invoice.noPermission')} />;
  return (
    <div>
      <div style={{ display: 'flex', gap: 8, marginBottom: 12, flexWrap: 'wrap' }}>
        <Input.Search key={keyword} defaultValue={keyword} placeholder={t('invoice.search')} allowClear style={{ width: 280 }} onSearch={(v) => setInvoiceQuery({ keyword: v.trim() || undefined, invoicePage: undefined })} />
        <div style={{ flex: 1 }} />
        {canManage && <Button type="primary" icon={<PlusOutlined />} onClick={() => setCreating(true)}>{t('invoice.new')}</Button>}
      </div>
      <Table<InvoiceItem>
        size="small"
        rowKey="id"
        loading={q.isFetching}
        dataSource={q.data?.items ?? []}
        scroll={{ x: 960 }}
        pagination={{ current: page, pageSize: 20, total: q.data?.total ?? 0, showSizeChanger: false, onChange: (p: number) => setInvoiceQuery({ invoicePage: p > 1 ? String(p) : undefined }), showTotal: (n) => t('common.total', { n }) }}
        columns={[
          { title: t('invoice.column.invoiceNo'), dataIndex: 'invoiceNo', width: 140 },
          { title: t('invoice.column.type'), dataIndex: 'invoiceType', width: 80, render: (v: string) => t(`invoice.type.${v}`) },
          { title: t('invoice.column.sourceOrder'), dataIndex: 'sourceOrderNo', width: 140, render: (v: string, r: InvoiceItem) => r.sourceOrderId
            ? <Link to={`${r.invoiceType === 'SALES' ? '/sales/orders' : '/purchase/orders'}?detail=${r.sourceOrderId}`}>{v}</Link>
            : v },
          { title: t('invoice.column.party'), dataIndex: 'partyName', render: (v: string | null) => v ?? '—' },
          { title: t('invoice.column.amount'), dataIndex: 'amount', width: 100, align: 'right', className: 'num', render: decimalText },
          { title: t('invoice.column.tax'), dataIndex: 'taxAmount', width: 90, align: 'right', className: 'num', render: decimalText },
          { title: t('invoice.column.total'), dataIndex: 'totalAmount', width: 110, align: 'right', className: 'num', render: decimalText },
          { title: t('invoice.column.date'), dataIndex: 'invoiceDate', width: 100 },
          {
            title: t('invoice.column.status'),
            dataIndex: 'status',
            width: 84,
            render: (v: string) => (
              <Tag style={{ margin: 0, border: 'none', ...statusToneStyle[v === 'ISSUED' ? 'success' : 'neutral'] }}>
                {t(`invoice.status.${v}`)}
              </Tag>
            ),
          },
          ...(canManage
            ? [
                {
                  title: t('common.actions'),
                  width: 70,
                  render: (_: unknown, r: InvoiceItem) =>
                    r.status === 'ISSUED' ? (
                      <Popconfirm title={t('invoice.voidConfirm')} okText={t('invoice.void')} cancelText={t('common.back')} onConfirm={() => voidMut.mutate(r.id)}>
                        <Button size="small" type="link" danger>{t('invoice.void')}</Button>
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

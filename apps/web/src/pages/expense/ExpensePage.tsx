import { PlusOutlined, PrinterOutlined } from '@ant-design/icons';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  App,
  Button,
  Card,
  Col,
  Descriptions,
  Drawer,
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
  Tag,
  Typography,
} from 'antd';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { PERMISSIONS } from '@nexus/shared';
import { AttachmentsPanel } from '../../components/AttachmentsPanel';
import { ChangeLogPanel } from '../../components/ChangeLogPanel';
import { PrintModal } from '../../components/PrintModal';
import { useI18n } from '../../i18n';
import {
  ApiError,
  authApi,
  expenseApi,
  workflowApi,
  type ExpenseClaimDetail,
  type ExpenseClaimListItem,
} from '../../services/api';
import { statusToneStyle } from '../../theme';

const { Title, Text } = Typography;

const STATUS_TONE: Record<string, string> = {
  DRAFT: 'neutral',
  PENDING_APPROVAL: 'info',
  APPROVED: 'success',
  REJECTED: 'danger',
  CANCELLED: 'neutral',
};
const STATUS_CODES = ['DRAFT', 'PENDING_APPROVAL', 'APPROVED', 'REJECTED', 'CANCELLED'] as const;
const TYPE_CODES = ['TRAVEL', 'MEAL', 'OFFICE', 'OTHER'] as const;

type Translate = (key: string, params?: Record<string, string | number>) => string;

function decimalText(value: string) {
  const [whole, rest] = value.split('.');
  const fraction = rest?.replace(/0+$/, '');
  return whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',') + (fraction ? `.${fraction}` : '');
}

function today() {
  return new Intl.DateTimeFormat('sv-SE').format(new Date());
}

function StatusTag({ status, t }: { status: string; t: Translate }) {
  return <Tag style={{ margin: 0, border: 'none', ...statusToneStyle[STATUS_TONE[status] ?? 'neutral'] }}>{t(`orderStatus.${status}`)}</Tag>;
}

function CreateExpenseModal({ onClose, onCreated }: { onClose: () => void; onCreated: (id: string) => void }) {
  const { message } = App.useApp();
  const { t } = useI18n();
  const qc = useQueryClient();
  const [form] = Form.useForm();

  const create = useMutation({
    mutationFn: (values: Record<string, unknown>) => expenseApi.create(values),
    onSuccess: async (claim) => {
      message.success(t('expense.create.created', { no: claim.documentNo }));
      await qc.invalidateQueries({ queryKey: ['expense'] });
      onClose();
      onCreated(claim.id);
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : t('expense.create.failed')),
  });

  const submit = async () => {
    const values = await form.validateFields();
    const lines = (values.lines as Record<string, unknown>[]).map((l) => ({
      expenseType: l.expenseType,
      description: l.description,
      amount: String(l.amount),
      occurredDate: l.occurredDate,
      remark: l.remark ?? '',
    }));
    create.mutate({ businessDate: values.businessDate, remark: values.remark ?? '', lines });
  };

  return (
    <Modal open title={t('expense.create.title')} width={860} okText={t('expense.create.ok')} onOk={submit} confirmLoading={create.isPending} onCancel={onClose} destroyOnHidden>
      <Form
        form={form}
        layout="vertical"
        initialValues={{ businessDate: today(), lines: [{ expenseType: 'TRAVEL', occurredDate: today() }] }}
      >
        <Row gutter={12}>
          <Col span={6}>
            <Form.Item name="businessDate" label={t('expense.create.date')} rules={[{ required: true, message: t('expense.create.required') }]}>
              <Input type="date" />
            </Form.Item>
          </Col>
          <Col span={18}>
            <Form.Item name="remark" label={t('expense.create.remark')}>
              <Input maxLength={1000} placeholder={t('expense.create.remarkPlaceholder')} />
            </Form.Item>
          </Col>
        </Row>
        <Form.List name="lines">
          {(fields, { add, remove }) => (
            <>
              <div style={{ fontWeight: 600, marginBottom: 8 }}>{t('expense.create.lines')}</div>
              {fields.map((field, idx) => (
                <Row gutter={8} key={field.key} align="middle">
                  <Col span={3}>
                    <Form.Item name={[field.name, 'expenseType']} rules={[{ required: true, message: t('expense.create.typeRequired') }]} style={{ marginBottom: 6 }}>
                      <Select options={TYPE_CODES.map((value) => ({ value, label: t(`expense.type.${value}`) }))} />
                    </Form.Item>
                  </Col>
                  <Col span={9}>
                    <Form.Item name={[field.name, 'description']} rules={[{ required: true, whitespace: true, message: t('expense.create.descriptionRequired') }]} style={{ marginBottom: 6 }}>
                      <Input placeholder={t('expense.create.descriptionPlaceholder', { n: idx + 1 })} maxLength={300} />
                    </Form.Item>
                  </Col>
                  <Col span={4}>
                    <Form.Item
                      name={[field.name, 'amount']}
                      rules={[{ required: true, message: t('expense.create.amountRequired') }, { pattern: /^(?=.*[1-9])\d{1,14}(\.\d{1,6})?$/, message: t('expense.create.amountPattern') }]}
                      style={{ marginBottom: 6 }}
                    >
                      <Input className="num" inputMode="decimal" placeholder={t('expense.create.amountPlaceholder')} />
                    </Form.Item>
                  </Col>
                  <Col span={5}>
                    <Form.Item name={[field.name, 'occurredDate']} rules={[{ required: true, message: t('expense.create.occurredDateRequired') }]} style={{ marginBottom: 6 }}>
                      <Input type="date" />
                    </Form.Item>
                  </Col>
                  <Col span={3}>
                    <Button danger type="text" disabled={fields.length === 1} onClick={() => remove(field.name)}>{t('expense.create.remove')}</Button>
                  </Col>
                </Row>
              ))}
              <Button type="dashed" block icon={<PlusOutlined />} onClick={() => add({ expenseType: 'OTHER', occurredDate: today() })}>
                {t('expense.create.addLine')}
              </Button>
            </>
          )}
        </Form.List>
      </Form>
    </Modal>
  );
}

function ExpenseDrawer({
  id,
  onClose,
  currentUserId,
  canManage,
}: {
  id: string;
  onClose: () => void;
  currentUserId: string | undefined;
  canManage: boolean;
}) {
  const { message } = App.useApp();
  const { t } = useI18n();
  const qc = useQueryClient();
  const detail = useQuery({ queryKey: ['expense', 'claim', id], queryFn: () => expenseApi.claim(id), enabled: Boolean(id) });
  const refresh = () => Promise.all(['expense', 'workflow', 'overview'].map((k) => qc.invalidateQueries({ queryKey: [k] })));
  const submit = useMutation({
    mutationFn: () => expenseApi.submit(id),
    onSuccess: async () => {
      message.success(t('expense.msg.submitted'));
      await refresh();
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : t('expense.msg.submitFailed')),
  });
  const cancel = useMutation({
    mutationFn: () => expenseApi.cancel(id),
    onSuccess: async () => {
      message.success(t('expense.msg.cancelled'));
      await refresh();
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : t('expense.msg.cancelFailed')),
  });
  const withdraw = useMutation({
    mutationFn: (instanceId: string) => workflowApi.withdrawInstance(instanceId),
    onSuccess: async () => {
      message.success(t('expense.msg.withdrawn'));
      await refresh();
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : t('expense.msg.withdrawFailed')),
  });

  const data: ExpenseClaimDetail | undefined = detail.data;
  const isOwner = data?.applicantId === currentUserId;
  const [printOpen, setPrintOpen] = useState(false);

  return (
    <>
    <Drawer
      open
      onClose={onClose}
      width={720}
      title={t('expense.detail.title')}
      destroyOnHidden
      extra={data ? <Button size="small" icon={<PrinterOutlined />} onClick={() => setPrintOpen(true)}>{t('expense.detail.print')}</Button> : undefined}
    >
      {detail.isLoading && <div style={{ padding: 40, textAlign: 'center' }}>{t('expense.detail.loading')}</div>}
      {data && (
        <Space direction="vertical" size={16} style={{ width: '100%' }}>
          <Descriptions size="small" column={2} bordered>
            <Descriptions.Item label={t('expense.detail.no')} span={2}>{data.documentNo}</Descriptions.Item>
            <Descriptions.Item label={t('expense.detail.applicant')}>{data.applicantName ?? '—'}</Descriptions.Item>
            <Descriptions.Item label={t('expense.detail.status')}><StatusTag status={data.status} t={t} /></Descriptions.Item>
            <Descriptions.Item label={t('expense.detail.date')}>{data.businessDate}</Descriptions.Item>
            <Descriptions.Item label={t('expense.detail.total')}><span className="num">{decimalText(data.totalAmount)} CNY</span></Descriptions.Item>
            <Descriptions.Item label={t('expense.detail.remark')} span={2}>{data.remark || '—'}</Descriptions.Item>
          </Descriptions>
          <Table
            size="small"
            rowKey="id"
            pagination={false}
            dataSource={data.lines}
            columns={[
              { title: '#', dataIndex: 'lineNo', width: 44 },
              { title: t('expense.detail.lineType'), dataIndex: 'expenseType', width: 80, render: (v: string) => t(`expense.type.${v}`) },
              { title: t('expense.detail.lineDescription'), dataIndex: 'description' },
              { title: t('expense.detail.lineDate'), dataIndex: 'occurredDate', width: 110 },
              { title: t('expense.detail.lineAmount'), dataIndex: 'amount', align: 'right', className: 'num', render: decimalText },
            ]}
          />
          <ChangeLogPanel entityType="expense-claim" entityId={data.id} />
          <AttachmentsPanel entityType="expense-claim" entityId={data.id} />
          <Space wrap>
            {data.status === 'DRAFT' && isOwner && canManage && (
              <>
                <Button type="primary" loading={submit.isPending} onClick={() => submit.mutate()}>{t('expense.detail.submit')}</Button>
                <Popconfirm title={t('expense.detail.cancelConfirm')} okText={t('expense.detail.cancelOk')} cancelText={t('common.back')} onConfirm={() => cancel.mutate()}>
                  <Button danger loading={cancel.isPending}>{t('expense.detail.cancel')}</Button>
                </Popconfirm>
              </>
            )}
            {data.status === 'PENDING_APPROVAL' && isOwner && data.workflowInstanceId && (
              <Popconfirm title={t('expense.detail.withdrawConfirm')} okText={t('expense.detail.withdraw')} cancelText={t('common.back')} onConfirm={() => withdraw.mutate(data.workflowInstanceId!)}>
                <Button loading={withdraw.isPending}>{t('expense.detail.withdraw')}</Button>
              </Popconfirm>
            )}
            <Text type="secondary" style={{ fontSize: 12 }}>
              {t('expense.detail.hint')}
            </Text>
            <Link to="/workflow" style={{ fontSize: 12 }}>{t('expense.detail.gotoWorkflow')}</Link>
          </Space>
        </Space>
      )}
    </Drawer>
    {printOpen && data && (
      <PrintModal entityType="expense-claim" entityId={data.id} onClose={() => setPrintOpen(false)} />
    )}
    </>
  );
}

export function ExpensePage() {
  const { t } = useI18n();
  const me = useQuery({ queryKey: ['me'], queryFn: authApi.me });
  const permissions = new Set(me.data?.user.permissions ?? []);
  const canView = permissions.has(PERMISSIONS.EXPENSE_CLAIM_VIEW);
  const canManage = permissions.has(PERMISSIONS.EXPENSE_CLAIM_MANAGE);
  const [page, setPage] = useState(1);
  const [keyword, setKeyword] = useState('');
  const [status, setStatus] = useState<string>();
  const [detailId, setDetailId] = useState<string>('');
  const [creating, setCreating] = useState(false);
  const qc = useQueryClient();

  const list = useQuery({
    queryKey: ['expense', 'claims', page, keyword, status],
    queryFn: () => expenseApi.claims({ page, size: 20, keyword, status }),
    enabled: canView,
  });

  if (me.isLoading) return null;
  if (!canView) return <Result status="403" title={t('expense.noPermission')} />;

  return (
    <div>
      <div className="nx-heading">
        <Title level={4}>{t('expense.title')}</Title>
        <Space>
          {canManage && (
            <Button icon={<PlusOutlined />} onClick={() => setCreating(true)}>
              {t('expense.new')}
            </Button>
          )}
        </Space>
      </div>
      <Card size="small" className="nx-table">
        <div style={{ display: 'flex', gap: 8, marginBottom: 12, flexWrap: 'wrap' }}>
          <Input.Search placeholder={t('expense.search')} allowClear style={{ width: 280 }} onSearch={(v) => { setPage(1); setKeyword(v.trim()); }} />
          <Select
            allowClear
            placeholder={t('expense.allStatus')}
            style={{ width: 130 }}
            value={status}
            onChange={(v) => { setPage(1); setStatus(v); }}
            options={STATUS_CODES.map((value) => ({ value, label: t(`orderStatus.${value}`) }))}
          />
        </div>
        <Table<ExpenseClaimListItem>
          size="small"
          rowKey="id"
          loading={list.isFetching}
          dataSource={list.data?.items ?? []}
          pagination={{ current: page, pageSize: 20, total: list.data?.total ?? 0, showSizeChanger: false, onChange: setPage, showTotal: (n) => t('common.total', { n }) }}
          locale={{ emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={t('expense.empty')} /> }}
          columns={[
            { title: t('expense.column.no'), dataIndex: 'documentNo', width: 150, render: (v: string, r) => <a onClick={() => setDetailId(r.id)}>{v}</a> },
            { title: t('expense.column.applicant'), dataIndex: 'applicantName', width: 110 },
            { title: t('expense.column.remark'), dataIndex: 'remark', render: (v: string | null) => v || '—' },
            { title: t('expense.column.date'), dataIndex: 'businessDate', width: 110 },
            { title: t('expense.column.amount'), dataIndex: 'totalAmount', width: 120, align: 'right', className: 'num', render: decimalText },
            { title: t('expense.column.status'), dataIndex: 'status', width: 90, render: (v: string) => <StatusTag status={v} t={t} /> },
            {
              title: t('common.actions'),
              width: 70,
              render: (_: unknown, r) => <Button size="small" type="link" onClick={() => setDetailId(r.id)}>{t('expense.view')}</Button>,
            },
          ]}
        />
      </Card>
      {creating && (
        <CreateExpenseModal
          onClose={() => setCreating(false)}
          onCreated={(id) => {
            setDetailId(id);
            void qc.invalidateQueries({ queryKey: ['expense'] });
          }}
        />
      )}
      {detailId && (
        <ExpenseDrawer id={detailId} onClose={() => setDetailId('')} currentUserId={me.data?.user.userId} canManage={canManage} />
      )}
    </div>
  );
}

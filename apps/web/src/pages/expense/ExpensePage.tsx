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

const STATUS: Record<string, { label: string; tone: string }> = {
  DRAFT: { label: '草稿', tone: 'neutral' },
  PENDING_APPROVAL: { label: '审批中', tone: 'info' },
  APPROVED: { label: '已批准', tone: 'success' },
  REJECTED: { label: '已驳回', tone: 'danger' },
  CANCELLED: { label: '已取消', tone: 'neutral' },
};
const TYPE_LABEL: Record<string, string> = {
  TRAVEL: '差旅',
  MEAL: '餐饮',
  OFFICE: '办公',
  OTHER: '其他',
};

function decimalText(value: string) {
  const [whole, rest] = value.split('.');
  const fraction = rest?.replace(/0+$/, '');
  return whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',') + (fraction ? `.${fraction}` : '');
}

function today() {
  return new Intl.DateTimeFormat('sv-SE').format(new Date());
}

function StatusTag({ status }: { status: string }) {
  const meta = STATUS[status] ?? { label: status, tone: 'neutral' };
  return <Tag style={{ margin: 0, border: 'none', ...statusToneStyle[meta.tone] }}>{meta.label}</Tag>;
}

function CreateExpenseModal({ onClose, onCreated }: { onClose: () => void; onCreated: (id: string) => void }) {
  const { message } = App.useApp();
  const qc = useQueryClient();
  const [form] = Form.useForm();

  const create = useMutation({
    mutationFn: (values: Record<string, unknown>) => expenseApi.create(values),
    onSuccess: async (claim) => {
      message.success(`报销单 ${claim.documentNo} 已保存为草稿`);
      await qc.invalidateQueries({ queryKey: ['expense'] });
      onClose();
      onCreated(claim.id);
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : '创建失败'),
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
    <Modal open title="新建费用报销" width={860} okText="保存草稿" onOk={submit} confirmLoading={create.isPending} onCancel={onClose} destroyOnHidden>
      <Form
        form={form}
        layout="vertical"
        initialValues={{ businessDate: today(), lines: [{ expenseType: 'TRAVEL', occurredDate: today() }] }}
      >
        <Row gutter={12}>
          <Col span={6}>
            <Form.Item name="businessDate" label="报销日期" rules={[{ required: true, message: '必填' }]}>
              <Input type="date" />
            </Form.Item>
          </Col>
          <Col span={18}>
            <Form.Item name="remark" label="报销说明">
              <Input maxLength={1000} placeholder="例如：12 月出差报销" />
            </Form.Item>
          </Col>
        </Row>
        <Form.List name="lines">
          {(fields, { add, remove }) => (
            <>
              <div style={{ fontWeight: 600, marginBottom: 8 }}>费用明细</div>
              {fields.map((field, idx) => (
                <Row gutter={8} key={field.key} align="middle">
                  <Col span={3}>
                    <Form.Item name={[field.name, 'expenseType']} rules={[{ required: true, message: '类型' }]} style={{ marginBottom: 6 }}>
                      <Select options={Object.entries(TYPE_LABEL).map(([value, label]) => ({ value, label }))} />
                    </Form.Item>
                  </Col>
                  <Col span={9}>
                    <Form.Item name={[field.name, 'description']} rules={[{ required: true, whitespace: true, message: '请填写说明' }]} style={{ marginBottom: 6 }}>
                      <Input placeholder={`费用说明 ${idx + 1}`} maxLength={300} />
                    </Form.Item>
                  </Col>
                  <Col span={4}>
                    <Form.Item
                      name={[field.name, 'amount']}
                      rules={[{ required: true, message: '金额' }, { pattern: /^(?=.*[1-9])\d{1,14}(\.\d{1,6})?$/, message: '大于 0，最多 6 位小数' }]}
                      style={{ marginBottom: 6 }}
                    >
                      <Input className="num" inputMode="decimal" placeholder="金额" />
                    </Form.Item>
                  </Col>
                  <Col span={5}>
                    <Form.Item name={[field.name, 'occurredDate']} rules={[{ required: true, message: '发生日期' }]} style={{ marginBottom: 6 }}>
                      <Input type="date" />
                    </Form.Item>
                  </Col>
                  <Col span={3}>
                    <Button danger type="text" disabled={fields.length === 1} onClick={() => remove(field.name)}>删除</Button>
                  </Col>
                </Row>
              ))}
              <Button type="dashed" block icon={<PlusOutlined />} onClick={() => add({ expenseType: 'OTHER', occurredDate: today() })}>
                添加明细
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
  const qc = useQueryClient();
  const detail = useQuery({ queryKey: ['expense', 'claim', id], queryFn: () => expenseApi.claim(id), enabled: Boolean(id) });
  const refresh = () => Promise.all(['expense', 'workflow', 'overview'].map((k) => qc.invalidateQueries({ queryKey: [k] })));
  const submit = useMutation({
    mutationFn: () => expenseApi.submit(id),
    onSuccess: async () => {
      message.success('报销单已提交审批');
      await refresh();
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : '提交失败'),
  });
  const cancel = useMutation({
    mutationFn: () => expenseApi.cancel(id),
    onSuccess: async () => {
      message.success('报销单已取消');
      await refresh();
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : '取消失败'),
  });
  const withdraw = useMutation({
    mutationFn: (instanceId: string) => workflowApi.withdrawInstance(instanceId),
    onSuccess: async () => {
      message.success('已撤回，报销单回到草稿');
      await refresh();
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : '撤回失败'),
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
      title="费用报销详情"
      destroyOnHidden
      extra={data ? <Button size="small" icon={<PrinterOutlined />} onClick={() => setPrintOpen(true)}>打印</Button> : undefined}
    >
      {detail.isLoading && <div style={{ padding: 40, textAlign: 'center' }}>加载中…</div>}
      {data && (
        <Space direction="vertical" size={16} style={{ width: '100%' }}>
          <Descriptions size="small" column={2} bordered>
            <Descriptions.Item label="单号" span={2}>{data.documentNo}</Descriptions.Item>
            <Descriptions.Item label="申请人">{data.applicantName ?? '—'}</Descriptions.Item>
            <Descriptions.Item label="状态"><StatusTag status={data.status} /></Descriptions.Item>
            <Descriptions.Item label="报销日期">{data.businessDate}</Descriptions.Item>
            <Descriptions.Item label="合计金额"><span className="num">{decimalText(data.totalAmount)} CNY</span></Descriptions.Item>
            <Descriptions.Item label="说明" span={2}>{data.remark || '—'}</Descriptions.Item>
          </Descriptions>
          <Table
            size="small"
            rowKey="id"
            pagination={false}
            dataSource={data.lines}
            columns={[
              { title: '#', dataIndex: 'lineNo', width: 44 },
              { title: '类型', dataIndex: 'expenseType', width: 80, render: (v: string) => TYPE_LABEL[v] ?? v },
              { title: '说明', dataIndex: 'description' },
              { title: '发生日期', dataIndex: 'occurredDate', width: 110 },
              { title: '金额', dataIndex: 'amount', align: 'right', className: 'num', render: decimalText },
            ]}
          />
          <ChangeLogPanel entityType="expense-claim" entityId={data.id} />
          <AttachmentsPanel entityType="expense-claim" entityId={data.id} />
          <Space wrap>
            {data.status === 'DRAFT' && isOwner && canManage && (
              <>
                <Button type="primary" loading={submit.isPending} onClick={() => submit.mutate()}>提交审批</Button>
                <Popconfirm title="确认取消该报销单？" okText="确认取消" cancelText="返回" onConfirm={() => cancel.mutate()}>
                  <Button danger loading={cancel.isPending}>取消报销单</Button>
                </Popconfirm>
              </>
            )}
            {data.status === 'PENDING_APPROVAL' && isOwner && data.workflowInstanceId && (
              <Popconfirm title="确认撤回该报销单？" okText="撤回" cancelText="返回" onConfirm={() => withdraw.mutate(data.workflowInstanceId!)}>
                <Button loading={withdraw.isPending}>撤回</Button>
              </Popconfirm>
            )}
            <Text type="secondary" style={{ fontSize: 12 }}>
              提交后由审批中心流转（业务类型 EXPENSE_CLAIM）。
            </Text>
            <Link to="/workflow" style={{ fontSize: 12 }}>前往审批中心</Link>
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
  if (!canView) return <Result status="403" title="没有费用报销查看权限" />;

  return (
    <div>
      <div className="nx-heading">
        <Title level={4}>费用报销</Title>
        <Space>
          {canManage && (
            <Button icon={<PlusOutlined />} onClick={() => setCreating(true)}>
              新建报销单
            </Button>
          )}
        </Space>
      </div>
      <Card size="small" className="nx-table">
        <div style={{ display: 'flex', gap: 8, marginBottom: 12, flexWrap: 'wrap' }}>
          <Input.Search placeholder="搜索单号 / 申请人 / 说明" allowClear style={{ width: 280 }} onSearch={(v) => { setPage(1); setKeyword(v.trim()); }} />
          <Select
            allowClear
            placeholder="全部状态"
            style={{ width: 130 }}
            value={status}
            onChange={(v) => { setPage(1); setStatus(v); }}
            options={Object.entries(STATUS).map(([value, m]) => ({ value, label: m.label }))}
          />
        </div>
        <Table<ExpenseClaimListItem>
          size="small"
          rowKey="id"
          loading={list.isFetching}
          dataSource={list.data?.items ?? []}
          pagination={{ current: page, pageSize: 20, total: list.data?.total ?? 0, showSizeChanger: false, onChange: setPage, showTotal: (n) => `共 ${n} 条` }}
          locale={{ emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无费用报销单" /> }}
          columns={[
            { title: '单号', dataIndex: 'documentNo', width: 150, render: (v: string, r) => <a onClick={() => setDetailId(r.id)}>{v}</a> },
            { title: '申请人', dataIndex: 'applicantName', width: 110 },
            { title: '说明', dataIndex: 'remark', render: (v: string | null) => v || '—' },
            { title: '报销日期', dataIndex: 'businessDate', width: 110 },
            { title: '金额', dataIndex: 'totalAmount', width: 120, align: 'right', className: 'num', render: decimalText },
            { title: '状态', dataIndex: 'status', width: 90, render: (v: string) => <StatusTag status={v} /> },
            {
              title: '操作',
              width: 70,
              render: (_: unknown, r) => <Button size="small" type="link" onClick={() => setDetailId(r.id)}>查看</Button>,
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

import { AuditOutlined, CheckCircleOutlined, CloseCircleOutlined, PlusOutlined, SendOutlined } from '@ant-design/icons';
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
  InputNumber,
  Modal,
  Popconfirm,
  Row,
  Select,
  Space,
  Steps,
  Table,
  Tabs,
  Tag,
  Timeline,
  Typography,
} from 'antd';
import { useState } from 'react';
import {
  PERMISSIONS,
  WORKFLOW_DEFINITION_STATUS_LABEL,
  WORKFLOW_INSTANCE_STATUS_LABEL,
  WORKFLOW_INSTANCE_STATUS_TONE,
  WORKFLOW_TASK_STATUS_LABEL,
} from '@nexus/shared';
import {
  ApiError,
  authApi,
  identityApi,
  workflowApi,
  type WorkflowDefinitionItem,
  type WorkflowDelegationItem,
  type WorkflowDetail,
  type WorkflowInstanceItem,
  type WorkflowTaskListItem,
} from '../../services/api';
import { statusToneStyle } from '../../theme';

const { Title, Text } = Typography;

const ACTION_LABEL: Record<string, string> = {
  SUBMIT: '提交申请',
  APPROVE: '同意',
  REJECT: '驳回',
  WITHDRAW: '撤回',
};

function fmtTime(value?: string | null): string {
  if (!value) return '—';
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? value : d.toLocaleString('zh-CN', { hour12: false });
}

function InstanceStatusTag({ status }: { status: string }) {
  const tone = (WORKFLOW_INSTANCE_STATUS_TONE as Record<string, string>)[status] ?? 'neutral';
  return (
    <Tag style={{ margin: 0, border: 'none', ...statusToneStyle[tone] }}>
      {WORKFLOW_INSTANCE_STATUS_LABEL[status as keyof typeof WORKFLOW_INSTANCE_STATUS_LABEL] ?? status}
    </Tag>
  );
}

function StatCard({
  label,
  value,
  color,
  icon,
  tint,
}: {
  label: string;
  value: number;
  color?: string;
  icon: React.ReactNode;
  tint: { background: string; color: string };
}) {
  return (
    <div className="nx-stat">
      <div className="nx-stat-top">
        <span className="nx-stat-label">{label}</span>
        <span className="nx-stat-icon" style={tint}>
          {icon}
        </span>
      </div>
      <div className="nx-stat-value num" style={{ color: color ?? '#0F172A' }}>
        {value}
      </div>
    </div>
  );
}

interface DetailDrawerProps {
  instanceId: string | null;
  onClose: () => void;
}

function InstanceDetailDrawer({ instanceId, onClose }: DetailDrawerProps) {
  const { message } = App.useApp();
  const queryClient = useQueryClient();
  const [comment, setComment] = useState('');

  const me = useQuery({ queryKey: ['me'], queryFn: authApi.me });
  const detail = useQuery({
    queryKey: ['workflow', 'instance', instanceId],
    queryFn: () => workflowApi.instanceDetail(instanceId!),
    enabled: Boolean(instanceId),
  });
  const delegations = useQuery({
    queryKey: ['workflow', 'delegations'],
    queryFn: workflowApi.delegations,
    enabled: Boolean(instanceId),
  });

  const invalidate = () => Promise.all(['workflow', 'sales', 'purchase', 'overview'].map(domain => queryClient.invalidateQueries({ queryKey: [domain] })));

  const approve = useMutation({
    mutationFn: (taskId: string) => workflowApi.approveTask(taskId, comment || undefined),
    onSuccess: async () => {
      message.success('已同意');
      setComment('');
      await invalidate();
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : '操作失败'),
  });
  const reject = useMutation({
    mutationFn: (taskId: string) => workflowApi.rejectTask(taskId, comment || undefined),
    onSuccess: async () => {
      message.success('已驳回');
      setComment('');
      await invalidate();
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : '操作失败'),
  });
  const withdraw = useMutation({
    mutationFn: (id: string) => workflowApi.withdrawInstance(id),
    onSuccess: async () => {
      message.success('已撤回');
      await invalidate();
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : '操作失败'),
  });

  const data: WorkflowDetail | undefined = detail.data;
  const meId = me.data?.user.userId;
  const activeDelegatorIds = (delegations.data?.items ?? [])
    .filter((d) => d.effective && d.delegateId === meId)
    .map((d) => d.delegatorId);
  const rights = new Set(me.data?.user.permissions);
  const kind = data?.instance.businessType;
  const allowed = rights.has(PERMISSIONS.WORKFLOW_TASK_APPROVE) &&
    (kind !== 'SALES_ORDER' || rights.has(PERMISSIONS.SALES_ORDER_APPROVE)) &&
    (kind !== 'PURCHASE_ORDER' || rights.has(PERMISSIONS.PURCHASE_ORDER_APPROVE));
  const myPending = allowed && data?.tasks.find(
    (t) => t.status === 'PENDING' && (t.assigneeId === meId || activeDelegatorIds.includes(t.assigneeId)),
  );
  const actingAsDelegate = Boolean(myPending && myPending.assigneeId !== meId);
  const isInitiator = data?.instance.initiatorId === me.data?.user.userId;
  const nodeIndex = data?.nodes.findIndex((n) => n.key === data.instance.currentNodeKey) ?? -1;

  return (
    <Drawer open={Boolean(instanceId)} onClose={onClose} width={680} title="审批详情" destroyOnHidden>
      {detail.isLoading && <div style={{ padding: 40, textAlign: 'center' }}>加载中…</div>}
      {detail.isError && (
        <Empty description={detail.error instanceof ApiError ? detail.error.message : '加载失败'} />
      )}
      {data && (
        <Space direction="vertical" size={16} style={{ width: '100%' }}>
          <Descriptions size="small" column={2} bordered>
            <Descriptions.Item label="标题" span={2}>
              {data.instance.title}
            </Descriptions.Item>
            <Descriptions.Item label="业务类型">{data.instance.businessType}</Descriptions.Item>
            <Descriptions.Item label="状态">
              <InstanceStatusTag status={data.instance.status} />
            </Descriptions.Item>
            <Descriptions.Item label="发起人">{data.instance.initiatorName ?? '—'}</Descriptions.Item>
            <Descriptions.Item label="提交时间">{fmtTime(data.instance.createdAt)}</Descriptions.Item>
            <Descriptions.Item label="当前节点">{data.instance.currentNodeName ?? '—'}</Descriptions.Item>
            <Descriptions.Item label="流程版本">{data.versionNo ? `v${data.versionNo}` : '—'}</Descriptions.Item>
          </Descriptions>

          <div>
            <div style={{ fontWeight: 600, marginBottom: 8 }}>流程进度</div>
            <Steps
              size="small"
              current={data.instance.status === 'RUNNING' ? Math.max(nodeIndex, 0) : data.nodes.length}
              status={data.instance.status === 'REJECTED' ? 'error' : undefined}
              items={data.nodes.map((n) => ({
                title: n.name,
                description: n.type === 'CC' ? '抄送' : n.mode === 'ALL' ? '会签' : '或签',
              }))}
            />
          </div>

          <div>
            <div style={{ fontWeight: 600, marginBottom: 8 }}>审批任务</div>
            <Table
              size="small"
              rowKey="id"
              pagination={false}
              dataSource={data.tasks}
              columns={[
                { title: '节点', dataIndex: 'nodeName', width: 120 },
                { title: '处理人', dataIndex: 'assigneeName', width: 100 },
                {
                  title: '状态',
                  dataIndex: 'status',
                  width: 90,
                  render: (s: string) => WORKFLOW_TASK_STATUS_LABEL[s as keyof typeof WORKFLOW_TASK_STATUS_LABEL] ?? s,
                },
                { title: '意见', dataIndex: 'comment', render: (v: string | null) => v || '—' },
                { title: '处理时间', dataIndex: 'actedAt', width: 150, render: (v: string | null) => fmtTime(v) },
              ]}
            />
          </div>

          <div>
            <div style={{ fontWeight: 600, marginBottom: 8 }}>操作记录</div>
            <Timeline
              items={data.actions.map((a) => ({
                children: (
                  <span>
                    <b>{a.actorName ?? '—'}</b> {ACTION_LABEL[a.action] ?? a.action}
                    {a.comment ? `：${a.comment}` : ''}
                    <span style={{ color: '#8F959E', marginLeft: 8 }}>{fmtTime(a.createdAt)}</span>
                  </span>
                ),
              }))}
            />
          </div>

          {myPending && (
            <Card
              size="small"
              title={
                <span>
                  我的处理
                  {actingAsDelegate && (
                    <Tag style={{ marginLeft: 8, border: 'none', ...statusToneStyle.special }}>
                      代 {myPending.assigneeName ?? '他人'} 审批
                    </Tag>
                  )}
                </span>
              }
            >
              <Input.TextArea
                rows={3}
                placeholder="审批意见（可选）"
                value={comment}
                onChange={(e) => setComment(e.target.value)}
              />
              <Space style={{ marginTop: 12 }}>
                <Button type="primary" loading={approve.isPending} onClick={() => approve.mutate(myPending.id)}>
                  同意
                </Button>
                <Button danger loading={reject.isPending} onClick={() => reject.mutate(myPending.id)}>
                  驳回
                </Button>
              </Space>
            </Card>
          )}

          {isInitiator && data.instance.status === 'RUNNING' && (
            <Popconfirm title="确定撤回该申请？" onConfirm={() => withdraw.mutate(data.instance.id)}>
              <Button danger type="text">
                撤回申请
              </Button>
            </Popconfirm>
          )}
        </Space>
      )}
    </Drawer>
  );
}

interface SubmitModalProps {
  open: boolean;
  presetDefinitionId?: string | null;
  onClose: () => void;
  onSubmitted: (instanceId: string) => void;
}

function SubmitModal({ open, presetDefinitionId, onClose, onSubmitted }: SubmitModalProps) {
  const { message } = App.useApp();
  const queryClient = useQueryClient();
  const [form] = Form.useForm<{ definitionId: string; title: string; amount?: string }>();

  const defs = useQuery({
    queryKey: ['workflow', 'definitions', 'active'],
    queryFn: () => workflowApi.definitions({ page: 1, size: 100 }),
    enabled: open,
  });
  const activeDefs = (defs.data?.items ?? []).filter((d) => d.status === 'ACTIVE' && !['SALES_ORDER', 'PURCHASE_ORDER', 'EXPENSE_CLAIM'].includes(d.businessType));

  const submit = useMutation({
    mutationFn: (values: { definitionId: string; title: string; amount?: string }) =>
      workflowApi.submitInstance({
        definitionId: values.definitionId,
        title: values.title,
        variables: values.amount === undefined ? {} : { amount: values.amount },
      }),
    onSuccess: async (detail) => {
      message.success('审批已提交');
      await queryClient.invalidateQueries({ queryKey: ['workflow'] });
      onSubmitted(detail.instance.id);
      onClose();
      form.resetFields();
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : '提交失败'),
  });

  const handleOk = async () => {
    const values = await form.validateFields();
    submit.mutate(values);
  };

  return (
    <Modal
      open={open}
      title="发起审批"
      onOk={handleOk}
      confirmLoading={submit.isPending}
      onCancel={onClose}
      destroyOnHidden
    >
      <Form form={form} layout="vertical" initialValues={{ definitionId: presetDefinitionId ?? undefined }}>
        <Form.Item name="definitionId" label="审批流程" rules={[{ required: true, message: '请选择流程' }]}>
          <Select
            placeholder="选择已启用的流程"
            options={activeDefs.map((d) => ({
              value: d.id,
              label: `${d.definitionName}（${d.definitionCode}）`,
            }))}
          />
        </Form.Item>
        <Form.Item name="title" label="申请标题" rules={[{ required: true, message: '请输入标题' }]}>
          <Input placeholder="例如：差旅报销 - 张三 - 12 月" maxLength={200} />
        </Form.Item>
        <Form.Item name="amount" label="金额（可选，用于条件路由）">
          <InputNumber stringMode style={{ width: '100%' }} min="0" placeholder="如 12000" />
        </Form.Item>
      </Form>
    </Modal>
  );
}

interface DefinitionModalProps {
  open: boolean;
  onClose: () => void;
}

function DefinitionModal({ open, onClose }: DefinitionModalProps) {
  const { message } = App.useApp();
  const queryClient = useQueryClient();
  const [form] = Form.useForm();

  const users = useQuery({
    queryKey: ['identity-users-all'],
    queryFn: () => identityApi.users({ page: 1, size: 100 }),
    enabled: open,
  });
  const userOptions = (users.data?.items ?? []).map((u) => ({
    value: u.id,
    label: `${u.displayName}（${u.loginName}）`,
  }));

  const create = useMutation({
    mutationFn: (values: {
      definitionCode: string;
      definitionName: string;
      businessType: string;
      description?: string;
      nodes: { name: string; type: 'APPROVAL' | 'CC'; mode?: 'ANY' | 'ALL'; assigneeIds: string[]; condition?: { field?: string; op?: string; value?: string } }[];
    }) =>
      workflowApi.createDefinition({
        definitionCode: values.definitionCode,
        definitionName: values.definitionName,
        businessType: values.businessType,
        description: values.description,
        nodes: values.nodes.map((n, i) => {
          const condition = n.condition?.field && n.condition?.value !== undefined && String(n.condition.value).trim() !== ''
            ? { field: n.condition.field, op: n.condition.op ?? 'eq', value: n.condition.value }
            : undefined;
          return {
            key: `node_${i + 1}`,
            name: n.name,
            type: n.type,
            ...(n.type === 'APPROVAL' ? { mode: n.mode ?? 'ANY' } : {}),
            assigneeIds: n.assigneeIds,
            ...(condition ? { condition } : {}),
          };
        }),
      }),
    onSuccess: async () => {
      message.success('流程已创建（草稿），请发布后使用');
      await queryClient.invalidateQueries({ queryKey: ['workflow', 'definitions'] });
      onClose();
      form.resetFields();
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : '创建失败'),
  });

  const handleOk = async () => {
    const values = await form.validateFields();
    create.mutate(values);
  };

  return (
    <Modal open={open} title="新建审批流程" width={760} onOk={handleOk} confirmLoading={create.isPending} onCancel={onClose} destroyOnHidden>
      <Form
        form={form}
        layout="vertical"
        initialValues={{
          businessType: 'GENERAL',
          nodes: [{ name: '部门经理审批', type: 'APPROVAL', mode: 'ANY', assigneeIds: [] }],
        }}
      >
        <Row gutter={12}>
          <Col span={8}>
            <Form.Item name="definitionCode" label="流程编码" rules={[{ required: true, message: '必填' }]}>
              <Input placeholder="如 WF-EXPENSE" />
            </Form.Item>
          </Col>
          <Col span={8}>
            <Form.Item name="definitionName" label="流程名称" rules={[{ required: true, message: '必填' }]}>
              <Input placeholder="如 费用报销审批" />
            </Form.Item>
          </Col>
          <Col span={8}>
            <Form.Item name="businessType" label="业务类型" rules={[{ required: true, message: '必填' }]}>
              <Select options={[
                { value: 'GENERAL', label: '通用申请' },
                { value: 'SALES_ORDER', label: '销售订单' },
                { value: 'PURCHASE_ORDER', label: '采购订单' },
                { value: 'EXPENSE_CLAIM', label: '费用报销' },
              ]} />
            </Form.Item>
          </Col>
        </Row>
        <Form.Item name="description" label="说明">
          <Input.TextArea rows={2} placeholder="流程用途说明（可选）" />
        </Form.Item>

        <Form.List name="nodes">
          {(fields, { add, remove }) => (
            <>
              <div style={{ fontWeight: 600, marginBottom: 8 }}>流程节点（按顺序执行）</div>
              {fields.map((field, idx) => (
                <div
                  key={field.key}
                  style={{ border: '1px solid #E8EAEF', borderRadius: 8, padding: 12, marginBottom: 8 }}
                >
                  <Row gutter={8} align="middle">
                    <Col span={7}>
                      <Form.Item
                        name={[field.name, 'name']}
                        rules={[{ required: true, message: '节点名称必填' }]}
                        style={{ marginBottom: 4 }}
                      >
                        <Input placeholder={`节点 ${idx + 1} 名称`} />
                      </Form.Item>
                    </Col>
                    <Col span={4}>
                      <Form.Item name={[field.name, 'type']} style={{ marginBottom: 4 }}>
                        <Select
                          options={[
                            { value: 'APPROVAL', label: '审批' },
                            { value: 'CC', label: '抄送' },
                          ]}
                        />
                      </Form.Item>
                    </Col>
                    <Col span={4}>
                      <Form.Item name={[field.name, 'mode']} style={{ marginBottom: 4 }}>
                        <Select
                          options={[
                            { value: 'ANY', label: '或签' },
                            { value: 'ALL', label: '会签' },
                          ]}
                        />
                      </Form.Item>
                    </Col>
                    <Col span={7}>
                      <Form.Item
                        name={[field.name, 'assigneeIds']}
                        rules={[{ required: true, message: '请选择处理人' }]}
                        style={{ marginBottom: 4 }}
                      >
                        <Select mode="multiple" placeholder="处理人" options={userOptions} maxTagCount="responsive" />
                      </Form.Item>
                    </Col>
                    <Col span={2}>
                      <Button danger type="text" onClick={() => remove(field.name)}>
                        删除
                      </Button>
                    </Col>
                  </Row>
                  <Row gutter={8} align="middle" style={{ marginTop: 4 }}>
                    <Col span={6}>
                      <Form.Item name={[field.name, 'condition', 'field']} style={{ marginBottom: 4 }}>
                        <Select
                          allowClear
                          placeholder="条件字段（可选）"
                          options={[
                            { value: 'amount', label: 'amount · 金额' },
                            { value: 'customerId', label: 'customerId · 客户' },
                            { value: 'supplierId', label: 'supplierId · 供应商' },
                          ]}
                        />
                      </Form.Item>
                    </Col>
                    <Col span={4}>
                      <Form.Item name={[field.name, 'condition', 'op']} style={{ marginBottom: 4 }}>
                        <Select
                          placeholder="运算符"
                          options={[
                            { value: 'eq', label: '等于' },
                            { value: 'ne', label: '不等于' },
                            { value: 'gt', label: '大于' },
                            { value: 'gte', label: '大于等于' },
                            { value: 'lt', label: '小于' },
                            { value: 'lte', label: '小于等于' },
                            { value: 'contains', label: '包含' },
                          ]}
                        />
                      </Form.Item>
                    </Col>
                    <Col span={8}>
                      <Form.Item name={[field.name, 'condition', 'value']} style={{ marginBottom: 4 }}>
                        <Input placeholder="条件值（留空则无条件）" />
                      </Form.Item>
                    </Col>
                    <Col span={6}>
                      <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                        条件可选，如 amount ≥ 10000
                      </Typography.Text>
                    </Col>
                  </Row>
                </div>
              ))}
              <Button
                type="dashed"
                block
                icon={<PlusOutlined />}
                onClick={() => add({ name: '', type: 'APPROVAL', mode: 'ANY', assigneeIds: [] })}
              >
                添加节点
              </Button>
            </>
          )}
        </Form.List>
      </Form>
    </Modal>
  );
}

function toLocalInput(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

interface DelegationModalProps {
  open: boolean;
  onClose: () => void;
}

function DelegationModal({ open, onClose }: DelegationModalProps) {
  const { message } = App.useApp();
  const queryClient = useQueryClient();
  const [form] = Form.useForm<{ delegateId: string; startAt: string; endAt: string }>();
  const me = useQuery({ queryKey: ['me'], queryFn: authApi.me });
  const meId = me.data?.user.userId;
  const list = useQuery({ queryKey: ['workflow', 'delegations'], queryFn: workflowApi.delegations, enabled: open });
  const users = useQuery({
    queryKey: ['identity-users-all'],
    queryFn: () => identityApi.users({ page: 1, size: 100 }),
    enabled: open,
  });
  const userOptions = (users.data?.items ?? [])
    .filter((u) => u.id !== meId)
    .map((u) => ({ value: u.id, label: `${u.displayName}（${u.loginName}）` }));

  const create = useMutation({
    mutationFn: (values: { delegateId: string; startAt: string; endAt: string }) =>
      workflowApi.createDelegation({
        delegateId: values.delegateId,
        startAt: new Date(values.startAt).toISOString(),
        endAt: new Date(values.endAt).toISOString(),
      }),
    onSuccess: async () => {
      message.success('委托已创建');
      await queryClient.invalidateQueries({ queryKey: ['workflow'] });
      form.resetFields();
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : '创建失败'),
  });
  const revoke = useMutation({
    mutationFn: (id: string) => workflowApi.revokeDelegation(id),
    onSuccess: async () => {
      message.success('委托已撤销');
      await queryClient.invalidateQueries({ queryKey: ['workflow'] });
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : '撤销失败'),
  });

  const handleOk = async () => {
    const values = await form.validateFields();
    if (new Date(values.startAt).getTime() >= new Date(values.endAt).getTime()) {
      message.warning('结束时间必须晚于开始时间');
      return;
    }
    create.mutate(values);
  };

  const columns = [
    {
      title: '委托关系',
      key: 'direction',
      render: (_: unknown, r: WorkflowDelegationItem) =>
        r.delegatorId === meId ? `我 → ${r.delegateName ?? '—'}` : `${r.delegatorName ?? '—'} → 我`,
    },
    {
      title: '委托时间',
      key: 'range',
      render: (_: unknown, r: WorkflowDelegationItem) => `${fmtTime(r.startAt)} ~ ${fmtTime(r.endAt)}`,
    },
    {
      title: '状态',
      key: 'state',
      width: 100,
      render: (_: unknown, r: WorkflowDelegationItem) => {
        if (r.status === 'REVOKED') return <Tag style={{ margin: 0, border: 'none', ...statusToneStyle.neutral }}>已撤销</Tag>;
        if (r.effective) return <Tag style={{ margin: 0, border: 'none', ...statusToneStyle.success }}>生效中</Tag>;
        if (new Date(r.startAt).getTime() > Date.now()) {
          return <Tag style={{ margin: 0, border: 'none', ...statusToneStyle.info }}>未开始</Tag>;
        }
        return <Tag style={{ margin: 0, border: 'none', ...statusToneStyle.neutral }}>已过期</Tag>;
      },
    },
    {
      title: '操作',
      key: 'actions',
      width: 80,
      render: (_: unknown, r: WorkflowDelegationItem) =>
        r.status === 'ACTIVE' ? (
          <Popconfirm title="确定撤销该委托？" onConfirm={() => revoke.mutate(r.id)}>
            <Button size="small" type="link" danger>
              撤销
            </Button>
          </Popconfirm>
        ) : null,
    },
  ];

  return (
    <Modal
      open={open}
      title="审批委托"
      width={780}
      okText="新增委托"
      onOk={handleOk}
      confirmLoading={create.isPending}
      onCancel={onClose}
      destroyOnHidden
    >
      <Typography.Paragraph type="secondary" style={{ marginTop: 0 }}>
        委托生效期间，受托人可在待办中看到并代为处理你的审批任务，处理记录仍归属于原处理人。
      </Typography.Paragraph>
      <Form
        form={form}
        layout="vertical"
        initialValues={{
          startAt: toLocalInput(new Date()),
          endAt: toLocalInput(new Date(Date.now() + 7 * 86400 * 1000)),
        }}
      >
        <Row gutter={12}>
          <Col span={8}>
            <Form.Item name="delegateId" label="受托人" rules={[{ required: true, message: '请选择受托人' }]}>
              <Select
                showSearch
                optionFilterProp="label"
                options={userOptions}
                placeholder="选择受托人"
                loading={users.isLoading}
              />
            </Form.Item>
          </Col>
          <Col span={8}>
            <Form.Item name="startAt" label="开始时间" rules={[{ required: true, message: '必填' }]}>
              <Input type="datetime-local" />
            </Form.Item>
          </Col>
          <Col span={8}>
            <Form.Item name="endAt" label="结束时间" rules={[{ required: true, message: '必填' }]}>
              <Input type="datetime-local" />
            </Form.Item>
          </Col>
        </Row>
      </Form>
      <Table<WorkflowDelegationItem>
        size="small"
        rowKey="id"
        loading={list.isLoading}
        dataSource={list.data?.items ?? []}
        columns={columns}
        pagination={false}
        locale={{ emptyText: <Empty description="暂无委托记录" image={Empty.PRESENTED_IMAGE_SIMPLE} /> }}
      />
    </Modal>
  );
}

export function WorkflowCenter() {
  const { message } = App.useApp();
  const queryClient = useQueryClient();
  const [tab, setTab] = useState('todo');
  const [detailId, setDetailId] = useState<string | null>(null);
  const [submitOpen, setSubmitOpen] = useState(false);
  const [submitDefId, setSubmitDefId] = useState<string | null>(null);
  const [defModalOpen, setDefModalOpen] = useState(false);
  const [delegationOpen, setDelegationOpen] = useState(false);
  const [selectedTaskIds, setSelectedTaskIds] = useState<React.Key[]>([]);

  const me = useQuery({ queryKey: ['me'], queryFn: authApi.me });
  const perms = new Set(me.data?.user.permissions ?? []);
  const canDefView = perms.has(PERMISSIONS.WORKFLOW_DEFINITION_VIEW);
  const canDefManage = perms.has(PERMISSIONS.WORKFLOW_DEFINITION_MANAGE);
  const canStart = perms.has(PERMISSIONS.WORKFLOW_INSTANCE_START);

  const summary = useQuery({ queryKey: ['workflow', 'summary'], queryFn: workflowApi.summary });
  const todo = useQuery({
    queryKey: ['workflow', 'my-tasks'],
    queryFn: () => workflowApi.myTasks({ page: 1, size: 100 }),
  });
  const todoItems = todo.data?.items ?? [];
  const batchApprove = useMutation({
    mutationFn: () => workflowApi.batchApproveTasks(selectedTaskIds as string[]),
    onSuccess: async (res) => {
      setSelectedTaskIds([]);
      await queryClient.invalidateQueries({ queryKey: ['workflow'] });
      await Promise.all(['sales', 'purchase', 'overview', 'alerts'].map(domain => queryClient.invalidateQueries({ queryKey: [domain] })));
      if (res.failed === 0) message.success(`已批量通过 ${res.succeeded} 条`);
      else message.warning(`通过 ${res.succeeded} 条，${res.failed} 条未通过：${res.items.filter(i => !i.ok).map(i => i.message).join('；')}`);
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : '批量审批失败'),
  });
  const mine = useQuery({
    queryKey: ['workflow', 'my-instances'],
    queryFn: () => workflowApi.myInstances({ page: 1, size: 100 }),
  });
  const defs = useQuery({
    queryKey: ['workflow', 'definitions'],
    queryFn: () => workflowApi.definitions({ page: 1, size: 100 }),
    enabled: canDefView,
  });

  const publish = useMutation({
    mutationFn: (id: string) => workflowApi.publishDefinition(id),
    onSuccess: async () => {
      message.success('流程已发布');
      await queryClient.invalidateQueries({ queryKey: ['workflow', 'definitions'] });
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : '发布失败'),
  });
  const withdraw = useMutation({
    mutationFn: (id: string) => workflowApi.withdrawInstance(id),
    onSuccess: async () => {
      message.success('已撤回');
      await queryClient.invalidateQueries({ queryKey: ['workflow'] });
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : '撤回失败'),
  });
  const escalate = useMutation({
    mutationFn: () => workflowApi.runEscalations(),
    onSuccess: async (res) => {
      message.success(`超时转办完成：转办 ${res.escalated} 项，提醒 ${res.reminded} 项，跳过 ${res.skipped} 项`);
      await queryClient.invalidateQueries({ queryKey: ['workflow'] });
      await queryClient.invalidateQueries({ queryKey: ['alerts'] });
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : '转办失败'),
  });

  const todoColumns = [
    {
      title: '标题',
      key: 'title',
      render: (_: unknown, r: WorkflowTaskListItem) => (
        <Space size={6}>
          <a onClick={() => setDetailId(r.instanceId)}>{r.instance.title}</a>
          {r.delegatedFrom && (
            <Tag style={{ margin: 0, border: 'none', ...statusToneStyle.special }}>
              代 {r.delegatedFromName ?? '他人'} 审批
            </Tag>
          )}
        </Space>
      ),
    },
    { title: '单据类型', dataIndex: ['instance', 'businessType'], width: 120 },
    { title: '申请人', dataIndex: ['instance', 'initiatorName'], width: 110 },
    { title: '提交时间', dataIndex: ['instance', 'createdAt'], width: 160, render: (v: string) => fmtTime(v) },
    { title: '当前节点', dataIndex: 'nodeName', width: 140 },
    {
      title: '操作',
      width: 90,
      render: (_: unknown, r: WorkflowTaskListItem) => (
        <Button size="small" type="primary" onClick={() => setDetailId(r.instanceId)}>
          去审批
        </Button>
      ),
    },
  ];

  const mineColumns = [
    {
      title: '标题',
      key: 'title',
      render: (_: unknown, r: WorkflowInstanceItem) => <a onClick={() => setDetailId(r.id)}>{r.title}</a>,
    },
    { title: '业务类型', dataIndex: 'businessType', width: 120 },
    { title: '当前节点', dataIndex: 'currentNodeName', width: 140, render: (v: string | null) => v ?? '—' },
    { title: '状态', dataIndex: 'status', width: 100, render: (s: string) => <InstanceStatusTag status={s} /> },
    { title: '提交时间', dataIndex: 'createdAt', width: 160, render: (v: string) => fmtTime(v) },
    {
      title: '操作',
      width: 140,
      render: (_: unknown, r: WorkflowInstanceItem) => (
        <Space>
          <Button size="small" type="link" onClick={() => setDetailId(r.id)}>
            查看
          </Button>
          {r.status === 'RUNNING' && (
            <Popconfirm title="确定撤回该申请？" onConfirm={() => withdraw.mutate(r.id)}>
              <Button size="small" type="link" danger>
                撤回
              </Button>
            </Popconfirm>
          )}
        </Space>
      ),
    },
  ];

  const defColumns = [
    { title: '流程编码', dataIndex: 'definitionCode', width: 140 },
    { title: '流程名称', dataIndex: 'definitionName' },
    { title: '业务类型', dataIndex: 'businessType', width: 110 },
    {
      title: '状态',
      dataIndex: 'status',
      width: 90,
      render: (s: string) => WORKFLOW_DEFINITION_STATUS_LABEL[s as keyof typeof WORKFLOW_DEFINITION_STATUS_LABEL] ?? s,
    },
    { title: '最新版本', dataIndex: 'latestVersionNo', width: 90, render: (v: number | null) => (v ? `v${v}` : '—') },
    {
      title: '操作',
      width: 190,
      render: (_: unknown, r: WorkflowDefinitionItem) => (
        <Space>
          {canDefManage && r.latestVersionStatus === 'DRAFT' && (
            <Button size="small" type="primary" onClick={() => publish.mutate(r.id)}>
              发布
            </Button>
          )}
          {canStart && r.status === 'ACTIVE' && !['SALES_ORDER', 'PURCHASE_ORDER', 'EXPENSE_CLAIM'].includes(r.businessType) && (
            <Button
              size="small"
              onClick={() => {
                setSubmitDefId(r.id);
                setSubmitOpen(true);
              }}
            >
              发起
            </Button>
          )}
        </Space>
      ),
    },
  ];

  const tabItems = [
    {
      key: 'todo',
      label: `待我审批（${summary.data?.pendingTaskCount ?? 0}）`,
      children: (
        <>
          {selectedTaskIds.length > 0 && (
            <div style={{ display: 'flex', justifyContent: 'flex-end', alignItems: 'center', gap: 10, marginBottom: 10 }}>
              <Text type="secondary">已选 {selectedTaskIds.length} 条</Text>
              <Button size="small" onClick={() => setSelectedTaskIds([])}>取消选择</Button>
              <Popconfirm
                title={`确认批量通过 ${selectedTaskIds.length} 条审批？`}
                description="每条审批独立处理；无权或已处理的任务会跳过并提示。"
                okText="批量通过"
                onConfirm={() => batchApprove.mutate()}
              >
                <Button size="small" type="primary" loading={batchApprove.isPending}>批量通过</Button>
              </Popconfirm>
            </div>
          )}
          <Table<WorkflowTaskListItem>
            size="small"
            rowKey="id"
            loading={todo.isLoading}
            dataSource={todoItems}
            columns={todoColumns}
            pagination={false}
            rowSelection={{
              selectedRowKeys: selectedTaskIds,
              onChange: setSelectedTaskIds,
            }}
            locale={{ emptyText: <Empty description="暂无待办" image={Empty.PRESENTED_IMAGE_SIMPLE} /> }}
          />
        </>
      ),
    },
    {
      key: 'mine',
      label: '我发起的',
      children: (
        <Table<WorkflowInstanceItem>
          size="small"
          rowKey="id"
          loading={mine.isLoading}
          dataSource={mine.data?.items ?? []}
          columns={mineColumns}
          pagination={false}
          locale={{ emptyText: <Empty description="暂无发起的审批" image={Empty.PRESENTED_IMAGE_SIMPLE} /> }}
        />
      ),
    },
    ...(canDefView
      ? [
          {
            key: 'defs',
            label: '流程定义',
            children: (
              <>
                <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: 12 }}>
                  {canDefManage && (
                    <Button type="primary" icon={<PlusOutlined />} onClick={() => setDefModalOpen(true)}>
                      新建流程
                    </Button>
                  )}
                </div>
                <Table<WorkflowDefinitionItem>
                  size="small"
                  rowKey="id"
                  loading={defs.isLoading}
                  dataSource={defs.data?.items ?? []}
                  columns={defColumns}
                  pagination={false}
                  locale={{ emptyText: <Empty description="暂无流程定义" image={Empty.PRESENTED_IMAGE_SIMPLE} /> }}
                />
              </>
            ),
          },
        ]
      : []),
  ];

  return (
    <div>
      <div className="nx-heading">
        <div>
          <Title level={4} style={{ margin: 0 }}>
            审批中心
          </Title>
          <Text type="secondary" style={{ fontSize: 13 }}>多级审批流转、批量审批、临时委托与超时自动转办</Text>
        </div>
        <Space wrap>
          <Button onClick={() => setDelegationOpen(true)}>审批委托</Button>
          {canDefManage && (
            <Button onClick={() => escalate.mutate()} loading={escalate.isPending}>
              超时转办
            </Button>
          )}
          {canStart && (
            <Button
              type="primary"
              icon={<PlusOutlined />}
              onClick={() => {
                setSubmitDefId(null);
                setSubmitOpen(true);
              }}
            >
              发起审批
            </Button>
          )}
        </Space>
      </div>

      <div className="nx-metrics">
        <StatCard
          label={`待我审批${summary.data?.delegatedTaskCount ? `（含受托 ${summary.data.delegatedTaskCount}）` : ''}`}
          value={summary.data?.pendingTaskCount ?? 0}
          color="#4F46E5"
          icon={<AuditOutlined />}
          tint={{ background: '#EEF2FF', color: '#4F46E5' }}
        />
        <StatCard
          label="我发起的"
          value={summary.data?.myInstanceTotal ?? 0}
          icon={<SendOutlined />}
          tint={{ background: '#ECFEFF', color: '#0891B2' }}
        />
        <StatCard
          label="已通过"
          value={summary.data?.myInstanceApproved ?? 0}
          color="#059669"
          icon={<CheckCircleOutlined />}
          tint={{ background: '#ECFDF5', color: '#059669' }}
        />
        <StatCard
          label="已驳回"
          value={summary.data?.myInstanceRejected ?? 0}
          color="#DC2626"
          icon={<CloseCircleOutlined />}
          tint={{ background: '#FEF2F2', color: '#DC2626' }}
        />
      </div>

      <Card size="small" className="nx-table">
        <Tabs activeKey={tab} onChange={setTab} items={tabItems} />
      </Card>

      <InstanceDetailDrawer instanceId={detailId} onClose={() => setDetailId(null)} />
      <SubmitModal
        open={submitOpen}
        presetDefinitionId={submitDefId}
        onClose={() => setSubmitOpen(false)}
        onSubmitted={(id) => setDetailId(id)}
      />
      <DefinitionModal open={defModalOpen} onClose={() => setDefModalOpen(false)} />
      <DelegationModal open={delegationOpen} onClose={() => setDelegationOpen(false)} />
    </div>
  );
}

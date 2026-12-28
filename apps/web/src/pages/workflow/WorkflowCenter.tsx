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
import { PERMISSIONS, WORKFLOW_INSTANCE_STATUS_TONE } from '@nexus/shared';
import { useI18n } from '../../i18n';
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

type Translate = (key: string, params?: Record<string, string | number>) => string;

function fmtTime(value: string | null | undefined, locale: string): string {
  if (!value) return '—';
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? value : d.toLocaleString(locale, { hour12: false });
}

function InstanceStatusTag({ status, t }: { status: string; t: Translate }) {
  const tone = (WORKFLOW_INSTANCE_STATUS_TONE as Record<string, string>)[status] ?? 'neutral';
  return (
    <Tag style={{ margin: 0, border: 'none', ...statusToneStyle[tone] }}>
      {t(`workflow.instanceStatus.${status}`)}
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
  const { t, locale } = useI18n();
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
      message.success(t('workflow.msg.approved'));
      setComment('');
      await invalidate();
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : t('workflow.msg.failed')),
  });
  const reject = useMutation({
    mutationFn: (taskId: string) => workflowApi.rejectTask(taskId, comment || undefined),
    onSuccess: async () => {
      message.success(t('workflow.msg.rejected'));
      setComment('');
      await invalidate();
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : t('workflow.msg.failed')),
  });
  const withdraw = useMutation({
    mutationFn: (id: string) => workflowApi.withdrawInstance(id),
    onSuccess: async () => {
      message.success(t('workflow.msg.withdrawn'));
      await invalidate();
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : t('workflow.msg.failed')),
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
    (task) => task.status === 'PENDING' && (task.assigneeId === meId || activeDelegatorIds.includes(task.assigneeId)),
  );
  const actingAsDelegate = Boolean(myPending && myPending.assigneeId !== meId);
  const isInitiator = data?.instance.initiatorId === me.data?.user.userId;
  const nodeIndex = data?.nodes.findIndex((n) => n.key === data.instance.currentNodeKey) ?? -1;

  return (
    <Drawer open={Boolean(instanceId)} onClose={onClose} width={680} title={t('workflow.detail.title')} destroyOnHidden>
      {detail.isLoading && <div style={{ padding: 40, textAlign: 'center' }}>{t('workflow.detail.loading')}</div>}
      {detail.isError && (
        <Empty description={detail.error instanceof ApiError ? detail.error.message : t('workflow.detail.loadFailed')} />
      )}
      {data && (
        <Space direction="vertical" size={16} style={{ width: '100%' }}>
          <Descriptions size="small" column={2} bordered>
            <Descriptions.Item label={t('workflow.detail.fieldTitle')} span={2}>
              {data.instance.title}
            </Descriptions.Item>
            <Descriptions.Item label={t('workflow.detail.businessType')}>{data.instance.businessType}</Descriptions.Item>
            <Descriptions.Item label={t('workflow.detail.status')}>
              <InstanceStatusTag status={data.instance.status} t={t} />
            </Descriptions.Item>
            <Descriptions.Item label={t('workflow.detail.initiator')}>{data.instance.initiatorName ?? '—'}</Descriptions.Item>
            <Descriptions.Item label={t('workflow.detail.submittedAt')}>{fmtTime(data.instance.createdAt, locale)}</Descriptions.Item>
            <Descriptions.Item label={t('workflow.detail.currentNode')}>{data.instance.currentNodeName ?? '—'}</Descriptions.Item>
            <Descriptions.Item label={t('workflow.detail.version')}>{data.versionNo ? `v${data.versionNo}` : '—'}</Descriptions.Item>
          </Descriptions>

          <div>
            <div style={{ fontWeight: 600, marginBottom: 8 }}>{t('workflow.detail.progress')}</div>
            <Steps
              size="small"
              current={data.instance.status === 'RUNNING' ? Math.max(nodeIndex, 0) : data.nodes.length}
              status={data.instance.status === 'REJECTED' ? 'error' : undefined}
              items={data.nodes.map((n) => ({
                title: n.name,
                description: n.type === 'CC' ? t('workflow.node.cc') : n.mode === 'ALL' ? t('workflow.node.all') : t('workflow.node.any'),
              }))}
            />
          </div>

          <div>
            <div style={{ fontWeight: 600, marginBottom: 8 }}>{t('workflow.detail.tasks')}</div>
            <Table
              size="small"
              rowKey="id"
              pagination={false}
              dataSource={data.tasks}
              columns={[
                { title: t('workflow.detail.taskNode'), dataIndex: 'nodeName', width: 120 },
                { title: t('workflow.detail.assignee'), dataIndex: 'assigneeName', width: 100 },
                {
                  title: t('workflow.detail.status'),
                  dataIndex: 'status',
                  width: 90,
                  render: (s: string) => t(`workflow.taskStatus.${s}`),
                },
                { title: t('workflow.detail.comment'), dataIndex: 'comment', render: (v: string | null) => v || '—' },
                { title: t('workflow.detail.actedAt'), dataIndex: 'actedAt', width: 150, render: (v: string | null) => fmtTime(v, locale) },
              ]}
            />
          </div>

          <div>
            <div style={{ fontWeight: 600, marginBottom: 8 }}>{t('workflow.detail.records')}</div>
            <Timeline
              items={data.actions.map((a) => ({
                children: (
                  <span>
                    <b>{a.actorName ?? '—'}</b> {t(`workflow.action.${a.action}`)}
                    {a.comment ? `：${a.comment}` : ''}
                    <span style={{ color: '#8F959E', marginLeft: 8 }}>{fmtTime(a.createdAt, locale)}</span>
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
                  {t('workflow.detail.myAction')}
                  {actingAsDelegate && (
                    <Tag style={{ marginLeft: 8, border: 'none', ...statusToneStyle.special }}>
                      {t('workflow.delegate.tag', { name: myPending.assigneeName ?? '—' })}
                    </Tag>
                  )}
                </span>
              }
            >
              <Input.TextArea
                rows={3}
                placeholder={t('workflow.detail.commentPlaceholder')}
                value={comment}
                onChange={(e) => setComment(e.target.value)}
              />
              <Space style={{ marginTop: 12 }}>
                <Button type="primary" loading={approve.isPending} onClick={() => approve.mutate(myPending.id)}>
                  {t('workflow.detail.approve')}
                </Button>
                <Button danger loading={reject.isPending} onClick={() => reject.mutate(myPending.id)}>
                  {t('workflow.detail.reject')}
                </Button>
              </Space>
            </Card>
          )}

          {isInitiator && data.instance.status === 'RUNNING' && (
            <Popconfirm title={t('workflow.detail.withdrawConfirm')} onConfirm={() => withdraw.mutate(data.instance.id)}>
              <Button danger type="text">
                {t('workflow.detail.withdraw')}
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
  const { t } = useI18n();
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
      message.success(t('workflow.msg.submitted'));
      await queryClient.invalidateQueries({ queryKey: ['workflow'] });
      onSubmitted(detail.instance.id);
      onClose();
      form.resetFields();
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : t('workflow.msg.submitFailed')),
  });

  const handleOk = async () => {
    const values = await form.validateFields();
    submit.mutate(values);
  };

  return (
    <Modal
      open={open}
      title={t('workflow.submit.title')}
      onOk={handleOk}
      confirmLoading={submit.isPending}
      onCancel={onClose}
      destroyOnHidden
    >
      <Form form={form} layout="vertical" initialValues={{ definitionId: presetDefinitionId ?? undefined }}>
        <Form.Item name="definitionId" label={t('workflow.submit.definition')} rules={[{ required: true, message: t('workflow.submit.definitionRequired') }]}>
          <Select
            placeholder={t('workflow.submit.definitionPlaceholder')}
            options={activeDefs.map((d) => ({
              value: d.id,
              label: `${d.definitionName}（${d.definitionCode}）`,
            }))}
          />
        </Form.Item>
        <Form.Item name="title" label={t('workflow.submit.titleLabel')} rules={[{ required: true, message: t('workflow.submit.titleRequired') }]}>
          <Input placeholder={t('workflow.submit.titlePlaceholder')} maxLength={200} />
        </Form.Item>
        <Form.Item name="amount" label={t('workflow.submit.amount')}>
          <InputNumber stringMode style={{ width: '100%' }} min="0" placeholder={t('workflow.submit.amountPlaceholder')} />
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
  const { t } = useI18n();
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
      message.success(t('workflow.msg.definitionCreated'));
      await queryClient.invalidateQueries({ queryKey: ['workflow', 'definitions'] });
      onClose();
      form.resetFields();
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : t('workflow.msg.definitionFailed')),
  });

  const handleOk = async () => {
    const values = await form.validateFields();
    create.mutate(values);
  };

  return (
    <Modal open={open} title={t('workflow.def.title')} width={760} onOk={handleOk} confirmLoading={create.isPending} onCancel={onClose} destroyOnHidden>
      <Form
        form={form}
        layout="vertical"
        initialValues={{
          businessType: 'GENERAL',
          nodes: [{ name: t('workflow.def.defaultNodeName'), type: 'APPROVAL', mode: 'ANY', assigneeIds: [] }],
        }}
      >
        <Row gutter={12}>
          <Col span={8}>
            <Form.Item name="definitionCode" label={t('workflow.def.code')} rules={[{ required: true, message: t('workflow.def.required') }]}>
              <Input placeholder={t('workflow.def.codePlaceholder')} />
            </Form.Item>
          </Col>
          <Col span={8}>
            <Form.Item name="definitionName" label={t('workflow.def.name')} rules={[{ required: true, message: t('workflow.def.required') }]}>
              <Input placeholder={t('workflow.def.namePlaceholder')} />
            </Form.Item>
          </Col>
          <Col span={8}>
            <Form.Item name="businessType" label={t('workflow.def.businessType')} rules={[{ required: true, message: t('workflow.def.required') }]}>
              <Select options={[
                { value: 'GENERAL', label: t('workflow.def.bizGeneral') },
                { value: 'SALES_ORDER', label: t('workflow.def.bizSales') },
                { value: 'PURCHASE_ORDER', label: t('workflow.def.bizPurchase') },
                { value: 'EXPENSE_CLAIM', label: t('workflow.def.bizExpense') },
              ]} />
            </Form.Item>
          </Col>
        </Row>
        <Form.Item name="description" label={t('workflow.def.description')}>
          <Input.TextArea rows={2} placeholder={t('workflow.def.descriptionPlaceholder')} />
        </Form.Item>

        <Form.List name="nodes">
          {(fields, { add, remove }) => (
            <>
              <div style={{ fontWeight: 600, marginBottom: 8 }}>{t('workflow.def.nodes')}</div>
              {fields.map((field, idx) => (
                <div
                  key={field.key}
                  style={{ border: '1px solid #E8EAEF', borderRadius: 8, padding: 12, marginBottom: 8 }}
                >
                  <Row gutter={8} align="middle">
                    <Col span={7}>
                      <Form.Item
                        name={[field.name, 'name']}
                        rules={[{ required: true, message: t('workflow.def.nodeNameRequired') }]}
                        style={{ marginBottom: 4 }}
                      >
                        <Input placeholder={t('workflow.def.nodeNamePlaceholder', { n: idx + 1 })} />
                      </Form.Item>
                    </Col>
                    <Col span={4}>
                      <Form.Item name={[field.name, 'type']} style={{ marginBottom: 4 }}>
                        <Select
                          options={[
                            { value: 'APPROVAL', label: t('workflow.def.typeApproval') },
                            { value: 'CC', label: t('workflow.def.typeCC') },
                          ]}
                        />
                      </Form.Item>
                    </Col>
                    <Col span={4}>
                      <Form.Item name={[field.name, 'mode']} style={{ marginBottom: 4 }}>
                        <Select
                          options={[
                            { value: 'ANY', label: t('workflow.def.modeAny') },
                            { value: 'ALL', label: t('workflow.def.modeAll') },
                          ]}
                        />
                      </Form.Item>
                    </Col>
                    <Col span={7}>
                      <Form.Item
                        name={[field.name, 'assigneeIds']}
                        rules={[{ required: true, message: t('workflow.def.assigneeRequired') }]}
                        style={{ marginBottom: 4 }}
                      >
                        <Select mode="multiple" placeholder={t('workflow.def.assignee')} options={userOptions} maxTagCount="responsive" />
                      </Form.Item>
                    </Col>
                    <Col span={2}>
                      <Button danger type="text" onClick={() => remove(field.name)}>
                        {t('workflow.def.remove')}
                      </Button>
                    </Col>
                  </Row>
                  <Row gutter={8} align="middle" style={{ marginTop: 4 }}>
                    <Col span={6}>
                      <Form.Item name={[field.name, 'condition', 'field']} style={{ marginBottom: 4 }}>
                        <Select
                          allowClear
                          placeholder={t('workflow.def.condField')}
                          options={[
                            { value: 'amount', label: t('workflow.def.condFieldAmount') },
                            { value: 'customerId', label: t('workflow.def.condFieldCustomer') },
                            { value: 'supplierId', label: t('workflow.def.condFieldSupplier') },
                          ]}
                        />
                      </Form.Item>
                    </Col>
                    <Col span={4}>
                      <Form.Item name={[field.name, 'condition', 'op']} style={{ marginBottom: 4 }}>
                        <Select
                          placeholder={t('workflow.def.condOp')}
                          options={['eq', 'ne', 'gt', 'gte', 'lt', 'lte', 'contains'].map((value) => ({ value, label: t(`workflow.def.op.${value}`) }))}
                        />
                      </Form.Item>
                    </Col>
                    <Col span={8}>
                      <Form.Item name={[field.name, 'condition', 'value']} style={{ marginBottom: 4 }}>
                        <Input placeholder={t('workflow.def.condValue')} />
                      </Form.Item>
                    </Col>
                    <Col span={6}>
                      <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                        {t('workflow.def.condHint')}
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
                {t('workflow.def.addNode')}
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
  const { t, locale } = useI18n();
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
      message.success(t('workflow.msg.delegationCreated'));
      await queryClient.invalidateQueries({ queryKey: ['workflow'] });
      form.resetFields();
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : t('workflow.msg.definitionFailed')),
  });
  const revoke = useMutation({
    mutationFn: (id: string) => workflowApi.revokeDelegation(id),
    onSuccess: async () => {
      message.success(t('workflow.msg.delegationRevoked'));
      await queryClient.invalidateQueries({ queryKey: ['workflow'] });
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : t('workflow.msg.revokeFailed')),
  });

  const handleOk = async () => {
    const values = await form.validateFields();
    if (new Date(values.startAt).getTime() >= new Date(values.endAt).getTime()) {
      message.warning(t('workflow.msg.endBeforeStart'));
      return;
    }
    create.mutate(values);
  };

  const columns = [
    {
      title: t('workflow.delegation.relation'),
      key: 'direction',
      render: (_: unknown, r: WorkflowDelegationItem) =>
        r.delegatorId === meId ? `${t('workflow.delegation.me')} → ${r.delegateName ?? '—'}` : `${r.delegatorName ?? '—'} → ${t('workflow.delegation.me')}`,
    },
    {
      title: t('workflow.delegation.range'),
      key: 'range',
      render: (_: unknown, r: WorkflowDelegationItem) => `${fmtTime(r.startAt, locale)} ~ ${fmtTime(r.endAt, locale)}`,
    },
    {
      title: t('workflow.delegation.state'),
      key: 'state',
      width: 100,
      render: (_: unknown, r: WorkflowDelegationItem) => {
        if (r.status === 'REVOKED') return <Tag style={{ margin: 0, border: 'none', ...statusToneStyle.neutral }}>{t('workflow.delegation.stateRevoked')}</Tag>;
        if (r.effective) return <Tag style={{ margin: 0, border: 'none', ...statusToneStyle.success }}>{t('workflow.delegation.stateActive')}</Tag>;
        if (new Date(r.startAt).getTime() > Date.now()) {
          return <Tag style={{ margin: 0, border: 'none', ...statusToneStyle.info }}>{t('workflow.delegation.statePending')}</Tag>;
        }
        return <Tag style={{ margin: 0, border: 'none', ...statusToneStyle.neutral }}>{t('workflow.delegation.stateExpired')}</Tag>;
      },
    },
    {
      title: t('common.actions'),
      key: 'actions',
      width: 80,
      render: (_: unknown, r: WorkflowDelegationItem) =>
        r.status === 'ACTIVE' ? (
          <Popconfirm title={t('workflow.delegation.revokeConfirm')} onConfirm={() => revoke.mutate(r.id)}>
            <Button size="small" type="link" danger>
              {t('workflow.delegation.revoke')}
            </Button>
          </Popconfirm>
        ) : null,
    },
  ];

  return (
    <Modal
      open={open}
      title={t('workflow.delegation.title')}
      width={780}
      okText={t('workflow.delegation.ok')}
      onOk={handleOk}
      confirmLoading={create.isPending}
      onCancel={onClose}
      destroyOnHidden
    >
      <Typography.Paragraph type="secondary" style={{ marginTop: 0 }}>
        {t('workflow.delegation.notice')}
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
            <Form.Item name="delegateId" label={t('workflow.delegation.delegate')} rules={[{ required: true, message: t('workflow.delegation.delegateRequired') }]}>
              <Select
                showSearch
                optionFilterProp="label"
                options={userOptions}
                placeholder={t('workflow.delegation.delegatePlaceholder')}
                loading={users.isLoading}
              />
            </Form.Item>
          </Col>
          <Col span={8}>
            <Form.Item name="startAt" label={t('workflow.delegation.startAt')} rules={[{ required: true, message: t('workflow.def.required') }]}>
              <Input type="datetime-local" />
            </Form.Item>
          </Col>
          <Col span={8}>
            <Form.Item name="endAt" label={t('workflow.delegation.endAt')} rules={[{ required: true, message: t('workflow.def.required') }]}>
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
        locale={{ emptyText: <Empty description={t('workflow.delegation.empty')} image={Empty.PRESENTED_IMAGE_SIMPLE} /> }}
      />
    </Modal>
  );
}

export function WorkflowCenter() {
  const { message } = App.useApp();
  const { t, locale } = useI18n();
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
      if (res.failed === 0) message.success(t('workflow.batch.success', { n: res.succeeded }));
      else message.warning(t('workflow.batch.partial', {
        ok: res.succeeded,
        fail: res.failed,
        messages: res.items.filter(i => !i.ok).map(i => i.message).join('；'),
      }));
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : t('workflow.batch.failed')),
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
      message.success(t('workflow.msg.published'));
      await queryClient.invalidateQueries({ queryKey: ['workflow', 'definitions'] });
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : t('workflow.msg.publishFailed')),
  });
  const withdraw = useMutation({
    mutationFn: (id: string) => workflowApi.withdrawInstance(id),
    onSuccess: async () => {
      message.success(t('workflow.msg.withdrawn'));
      await queryClient.invalidateQueries({ queryKey: ['workflow'] });
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : t('workflow.msg.withdrawFailed')),
  });
  const escalate = useMutation({
    mutationFn: () => workflowApi.runEscalations(),
    onSuccess: async (res) => {
      message.success(t('workflow.msg.escalated', { escalated: res.escalated, reminded: res.reminded, skipped: res.skipped }));
      await queryClient.invalidateQueries({ queryKey: ['workflow'] });
      await queryClient.invalidateQueries({ queryKey: ['alerts'] });
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : t('workflow.msg.escalateFailed')),
  });

  const todoColumns = [
    {
      title: t('workflow.column.title'),
      key: 'title',
      render: (_: unknown, r: WorkflowTaskListItem) => (
        <Space size={6}>
          <a onClick={() => setDetailId(r.instanceId)}>{r.instance.title}</a>
          {r.delegatedFrom && (
            <Tag style={{ margin: 0, border: 'none', ...statusToneStyle.special }}>
              {t('workflow.delegate.tag', { name: r.delegatedFromName ?? '—' })}
            </Tag>
          )}
        </Space>
      ),
    },
    { title: t('workflow.column.docType'), dataIndex: ['instance', 'businessType'], width: 120 },
    { title: t('workflow.column.applicant'), dataIndex: ['instance', 'initiatorName'], width: 110 },
    { title: t('workflow.column.submittedAt'), dataIndex: ['instance', 'createdAt'], width: 160, render: (v: string) => fmtTime(v, locale) },
    { title: t('workflow.column.currentNode'), dataIndex: 'nodeName', width: 140 },
    {
      title: t('common.actions'),
      width: 90,
      render: (_: unknown, r: WorkflowTaskListItem) => (
        <Button size="small" type="primary" onClick={() => setDetailId(r.instanceId)}>
          {t('workflow.row.goApprove')}
        </Button>
      ),
    },
  ];

  const mineColumns = [
    {
      title: t('workflow.column.title'),
      key: 'title',
      render: (_: unknown, r: WorkflowInstanceItem) => <a onClick={() => setDetailId(r.id)}>{r.title}</a>,
    },
    { title: t('workflow.column.businessType'), dataIndex: 'businessType', width: 120 },
    { title: t('workflow.column.currentNode'), dataIndex: 'currentNodeName', width: 140, render: (v: string | null) => v ?? '—' },
    { title: t('workflow.column.status'), dataIndex: 'status', width: 100, render: (s: string) => <InstanceStatusTag status={s} t={t} /> },
    { title: t('workflow.column.submittedAt'), dataIndex: 'createdAt', width: 160, render: (v: string) => fmtTime(v, locale) },
    {
      title: t('common.actions'),
      width: 140,
      render: (_: unknown, r: WorkflowInstanceItem) => (
        <Space>
          <Button size="small" type="link" onClick={() => setDetailId(r.id)}>
            {t('workflow.row.view')}
          </Button>
          {r.status === 'RUNNING' && (
            <Popconfirm title={t('workflow.detail.withdrawConfirm')} onConfirm={() => withdraw.mutate(r.id)}>
              <Button size="small" type="link" danger>
                {t('workflow.row.withdraw')}
              </Button>
            </Popconfirm>
          )}
        </Space>
      ),
    },
  ];

  const defColumns = [
    { title: t('workflow.column.code'), dataIndex: 'definitionCode', width: 140 },
    { title: t('workflow.column.name'), dataIndex: 'definitionName' },
    { title: t('workflow.column.businessType'), dataIndex: 'businessType', width: 110 },
    {
      title: t('workflow.column.status'),
      dataIndex: 'status',
      width: 90,
      render: (s: string) => t(`workflow.defStatus.${s}`),
    },
    { title: t('workflow.column.latestVersion'), dataIndex: 'latestVersionNo', width: 90, render: (v: number | null) => (v ? `v${v}` : '—') },
    {
      title: t('common.actions'),
      width: 190,
      render: (_: unknown, r: WorkflowDefinitionItem) => (
        <Space>
          {canDefManage && r.latestVersionStatus === 'DRAFT' && (
            <Button size="small" type="primary" onClick={() => publish.mutate(r.id)}>
              {t('workflow.row.publish')}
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
              {t('workflow.row.start')}
            </Button>
          )}
        </Space>
      ),
    },
  ];

  const tabItems = [
    {
      key: 'todo',
      label: t('workflow.tab.todo', { n: summary.data?.pendingTaskCount ?? 0 }),
      children: (
        <>
          {selectedTaskIds.length > 0 && (
            <div style={{ display: 'flex', justifyContent: 'flex-end', alignItems: 'center', gap: 10, marginBottom: 10 }}>
              <Text type="secondary">{t('workflow.batch.selected', { n: selectedTaskIds.length })}</Text>
              <Button size="small" onClick={() => setSelectedTaskIds([])}>{t('workflow.batch.clear')}</Button>
              <Popconfirm
                title={t('workflow.batch.confirm', { n: selectedTaskIds.length })}
                description={t('workflow.batch.desc')}
                okText={t('workflow.batch.ok')}
                onConfirm={() => batchApprove.mutate()}
              >
                <Button size="small" type="primary" loading={batchApprove.isPending}>{t('workflow.batch.ok')}</Button>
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
            locale={{ emptyText: <Empty description={t('workflow.todo.empty')} image={Empty.PRESENTED_IMAGE_SIMPLE} /> }}
          />
        </>
      ),
    },
    {
      key: 'mine',
      label: t('workflow.tab.mine'),
      children: (
        <Table<WorkflowInstanceItem>
          size="small"
          rowKey="id"
          loading={mine.isLoading}
          dataSource={mine.data?.items ?? []}
          columns={mineColumns}
          pagination={false}
          locale={{ emptyText: <Empty description={t('workflow.mine.empty')} image={Empty.PRESENTED_IMAGE_SIMPLE} /> }}
        />
      ),
    },
    ...(canDefView
      ? [
          {
            key: 'defs',
            label: t('workflow.tab.defs'),
            children: (
              <>
                <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: 12 }}>
                  {canDefManage && (
                    <Button type="primary" icon={<PlusOutlined />} onClick={() => setDefModalOpen(true)}>
                      {t('workflow.def.title')}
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
                  locale={{ emptyText: <Empty description={t('workflow.defs.empty')} image={Empty.PRESENTED_IMAGE_SIMPLE} /> }}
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
            {t('workflow.title')}
          </Title>
          <Text type="secondary" style={{ fontSize: 13 }}>{t('workflow.subtitle')}</Text>
        </div>
        <Space wrap>
          <Button onClick={() => setDelegationOpen(true)}>{t('workflow.btn.delegation')}</Button>
          {canDefManage && (
            <Button onClick={() => escalate.mutate()} loading={escalate.isPending}>
              {t('workflow.btn.escalate')}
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
              {t('workflow.btn.start')}
            </Button>
          )}
        </Space>
      </div>

      <div className="nx-metrics">
        <StatCard
          label={summary.data?.delegatedTaskCount ? t('workflow.stat.todoDelegated', { n: summary.data.delegatedTaskCount }) : t('workflow.stat.todo')}
          value={summary.data?.pendingTaskCount ?? 0}
          color="#2563EB"
          icon={<AuditOutlined />}
          tint={{ background: '#EFF4FF', color: '#2563EB' }}
        />
        <StatCard
          label={t('workflow.stat.mine')}
          value={summary.data?.myInstanceTotal ?? 0}
          icon={<SendOutlined />}
          tint={{ background: '#F0F9FF', color: '#0891B2' }}
        />
        <StatCard
          label={t('workflow.stat.approved')}
          value={summary.data?.myInstanceApproved ?? 0}
          color="#059669"
          icon={<CheckCircleOutlined />}
          tint={{ background: '#ECFDF5', color: '#059669' }}
        />
        <StatCard
          label={t('workflow.stat.rejected')}
          value={summary.data?.myInstanceRejected ?? 0}
          color="#DC2626"
          icon={<CloseCircleOutlined />}
          tint={{ background: '#FEF2F2', color: '#DC2626' }}
        />
      </div>

      <Card size="small" className="nx-table">
        <Tabs className="nx-subtabs" activeKey={tab} onChange={setTab} items={tabItems} />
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

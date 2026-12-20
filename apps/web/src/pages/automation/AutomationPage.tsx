import { PlusOutlined, ThunderboltOutlined } from '@ant-design/icons';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Alert, App, Button, Card, Empty, Form, Input, Modal, Popconfirm, Result, Select, Space, Switch, Table, Tabs, Tag, Typography,
} from 'antd';
import { useState } from 'react';
import {
  AUTOMATION_ACTION_LABEL, AUTOMATION_ACTIONS, AUTOMATION_TRIGGER_LABEL, AUTOMATION_TRIGGERS, PERMISSIONS,
  automationRuleCreateSchema, reorderPolicyCreateSchema,
  type AutomationActionType, type AutomationRuleCreateInput, type AutomationTriggerType, type ReorderPolicyCreateInput,
} from '@nexus/shared';
import { usePermissions } from '../../hooks/usePermissions';
import {
  ApiError, automationApi, inventoryApi, masterdataApi,
  type AutomationRuleItem, type AutomationRunItem, type ReorderPolicyItem,
} from '../../services/api';
import { statusToneStyle } from '../../theme';

const { Title, Text } = Typography;

const isOrderTrigger = (t: string) => t.startsWith('SALES_ORDER') || t.startsWith('PURCHASE_ORDER');

const RUN_STATUS: Record<string, { label: string; tone: string }> = {
  SUCCESS: { label: '成功', tone: 'success' },
  SKIPPED: { label: '跳过', tone: 'info' },
  FAILED: { label: '失败', tone: 'danger' },
};
const ACTION_TEXT: Record<string, string> = { NOTIFY: '发送通知', AUTO_INVOICE: '自动开票', CREATE_DRAFT_PO: '生成采购草稿' };
const TRIGGER_FULL: Record<string, string> = { ...AUTOMATION_TRIGGER_LABEL, REORDER_POINT: '再订货点' };

const amountRule = {
  validator: (_: unknown, value: string) =>
    !value || /^\d{1,14}(\.\d{1,6})?$/.test(String(value).trim())
      ? Promise.resolve()
      : Promise.reject(new Error('非负数字，最多 6 位小数')),
};

function RuleModal({ rule, onClose }: { rule: AutomationRuleItem | null; onClose: () => void }) {
  const { message } = App.useApp();
  const qc = useQueryClient();
  const [form] = Form.useForm();
  const triggerType = (Form.useWatch('triggerType', form) ?? rule?.triggerType ?? 'SALES_ORDER_APPROVED') as AutomationTriggerType;
  const save = useMutation({
    mutationFn: ({ triggerType, ...body }: AutomationRuleCreateInput) =>
      rule ? automationApi.updateRule(rule.id, body) : automationApi.createRule({ ...body, triggerType }),
    onSuccess: async () => {
      message.success(rule ? '规则已更新' : '规则已创建');
      await qc.invalidateQueries({ queryKey: ['automation'] });
      onClose();
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : '保存失败'),
  });
  const initial = rule
    ? {
        name: rule.name,
        triggerType: rule.triggerType,
        actionType: rule.actionType,
        minAmount: rule.conditions?.minAmount ?? '',
        maxAmount: rule.conditions?.maxAmount ?? '',
        enabled: rule.enabled,
      }
    : { triggerType: 'SALES_ORDER_APPROVED', actionType: 'NOTIFY', enabled: true };

  return (
    <Modal
      open
      title={rule ? `编辑自动化规则 · ${rule.name}` : '新建自动化规则'}
      width={620}
      okText="保存"
      confirmLoading={save.isPending}
      onOk={form.submit}
      onCancel={onClose}
      destroyOnHidden
    >
      <Form
        form={form}
        layout="vertical"
        initialValues={initial}
        onFinish={({ minAmount, maxAmount, ...values }) => {
          const result = automationRuleCreateSchema.safeParse({
            ...values,
            conditions: { minAmount: minAmount?.trim() ?? '', maxAmount: maxAmount?.trim() ?? '' },
          });
          if (!result.success) {
            form.setFields(result.error.issues.map((issue) => ({ name: issue.path.at(-1)!, errors: [issue.message] })));
            return;
          }
          save.mutate(result.data);
        }}
      >
        <Form.Item name="name" label="规则名称" rules={[{ required: true, whitespace: true, message: '必填' }]}>
          <Input maxLength={100} placeholder="如 大额订单批准通知" />
        </Form.Item>
        <Space style={{ width: '100%' }} size={12} align="start">
          <Form.Item name="triggerType" label="触发事件" style={{ width: 230 }} rules={[{ required: true }]}>
            <Select
              disabled={Boolean(rule)}
              options={AUTOMATION_TRIGGERS.map((t) => ({ value: t, label: AUTOMATION_TRIGGER_LABEL[t] }))}
              onChange={(next) => {
                if (!isOrderTrigger(next)) form.setFieldValue('actionType', 'NOTIFY');
              }}
            />
          </Form.Item>
          <Form.Item
            name="actionType"
            label="执行动作"
            style={{ width: 230 }}
            rules={[{ required: true }]}
            extra={!isOrderTrigger(triggerType) ? '自动开票仅支持订单类触发' : undefined}
          >
            <Select
              options={AUTOMATION_ACTIONS.map((a) => ({
                value: a,
                label: AUTOMATION_ACTION_LABEL[a],
                disabled: a === 'AUTO_INVOICE' && !isOrderTrigger(triggerType),
              }))}
            />
          </Form.Item>
        </Space>
        <div style={{ fontWeight: 600, marginBottom: 6 }}>条件（可选，按事件金额过滤；留空不限制）</div>
        <Space style={{ width: '100%' }} size={12} align="start">
          <Form.Item name="minAmount" label="金额下限" style={{ width: 200 }} rules={[amountRule]}>
            <Input className="num" placeholder="如 10000" />
          </Form.Item>
          <Form.Item name="maxAmount" label="金额上限" style={{ width: 200 }} rules={[amountRule]}>
            <Input className="num" placeholder="如 100000" />
          </Form.Item>
        </Space>
        <Form.Item name="enabled" label="启用" valuePropName="checked">
          <Switch />
        </Form.Item>
      </Form>
    </Modal>
  );
}

function RulesTab({ canManage }: { canManage: boolean }) {
  const { message } = App.useApp();
  const qc = useQueryClient();
  const [editing, setEditing] = useState<AutomationRuleItem | null | undefined>(undefined);
  const rules = useQuery({ queryKey: ['automation', 'rules'], queryFn: automationApi.rules });
  const toggle = useMutation({
    mutationFn: ({ id, enabled }: { id: string; enabled: boolean }) => automationApi.updateRule(id, { enabled }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['automation'] }),
    onError: (err) => message.error(err instanceof ApiError ? err.message : '更新失败'),
  });
  const remove = useMutation({
    mutationFn: (id: string) => automationApi.deleteRule(id),
    onSuccess: async () => {
      message.success('规则已删除');
      await qc.invalidateQueries({ queryKey: ['automation'] });
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : '删除失败'),
  });
  const condText = (r: AutomationRuleItem) => {
    const parts: string[] = [];
    if (r.conditions?.minAmount) parts.push(`≥ ${r.conditions.minAmount}`);
    if (r.conditions?.maxAmount) parts.push(`≤ ${r.conditions.maxAmount}`);
    return parts.length ? `金额 ${parts.join(' 且 ')}` : '不限制';
  };

  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12, flexWrap: 'wrap', gap: 8 }}>
        <Text type="secondary">
          当业务事件发生且满足条件时自动执行动作；同一规则对同一单据只会成功处理一次（幂等去重）。
        </Text>
        {canManage && (
          <Button type="primary" icon={<PlusOutlined />} onClick={() => setEditing(null)}>
            新建规则
          </Button>
        )}
      </div>
      <Table<AutomationRuleItem>
        size="small"
        rowKey="id"
        loading={rules.isLoading}
        dataSource={rules.data?.items ?? []}
        pagination={false}
        scroll={{ x: 'max-content' }}
        locale={{ emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无自动化规则" /> }}
        columns={[
          { title: '规则名称', dataIndex: 'name' },
          {
            title: '触发事件',
            dataIndex: 'triggerType',
            width: 130,
            render: (v: AutomationTriggerType) => (
              <Tag color="geekblue" bordered={false}>{AUTOMATION_TRIGGER_LABEL[v] ?? v}</Tag>
            ),
          },
          { title: '条件', width: 170, render: (_, r) => condText(r) },
          { title: '动作', dataIndex: 'actionType', width: 120, render: (v: AutomationActionType) => AUTOMATION_ACTION_LABEL[v] ?? v },
          {
            title: '启用',
            dataIndex: 'enabled',
            width: 76,
            render: (v: boolean, r) => (
              <Switch
                size="small"
                checked={v}
                disabled={!canManage}
                loading={toggle.isPending && toggle.variables?.id === r.id}
                onChange={(checked) => toggle.mutate({ id: r.id, enabled: checked })}
              />
            ),
          },
          { title: '已运行', dataIndex: 'runCount', width: 72, align: 'right', className: 'num' },
          {
            title: '最近运行',
            dataIndex: 'lastRunAt',
            width: 160,
            render: (v: string | null) => (v ? new Date(v).toLocaleString('zh-CN', { hour12: false }) : '—'),
          },
          ...(canManage
            ? [
                {
                  title: '操作',
                  width: 120,
                  render: (_: unknown, r: AutomationRuleItem) => (
                    <Space size={0}>
                      <Button size="small" type="link" onClick={() => setEditing(r)}>
                        编辑
                      </Button>
                      <Popconfirm title={`确认删除规则 ${r.name}？`} okText="删除" onConfirm={() => remove.mutate(r.id)}>
                        <Button size="small" type="link" danger>
                          删除
                        </Button>
                      </Popconfirm>
                    </Space>
                  ),
                },
              ]
            : []),
        ]}
      />
      {editing !== undefined && <RuleModal rule={editing} onClose={() => setEditing(undefined)} />}
    </div>
  );
}

function RunsTab() {
  const [page, setPage] = useState(1);
  const [kind, setKind] = useState<string | undefined>();
  const runs = useQuery({
    queryKey: ['automation', 'runs', page, kind],
    queryFn: () => automationApi.runs({ page, size: 20, kind }),
  });
  return (
    <div>
      <div style={{ marginBottom: 12 }}>
        <Select
          allowClear
          placeholder="全部类型"
          style={{ width: 150 }}
          value={kind}
          onChange={(v) => { setPage(1); setKind(v); }}
          options={[
            { value: 'RULE', label: '规则触发' },
            { value: 'REPLENISH', label: '自动补货' },
          ]}
        />
      </div>
      <Table<AutomationRunItem>
        size="small"
        rowKey="id"
        loading={runs.isFetching}
        dataSource={runs.data?.items ?? []}
        scroll={{ x: 'max-content' }}
        pagination={{
          current: page,
          pageSize: 20,
          total: runs.data?.total ?? 0,
          showSizeChanger: false,
          onChange: setPage,
          showTotal: (n) => `共 ${n} 条`,
        }}
        locale={{ emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无运行记录" /> }}
        columns={[
          {
            title: '时间',
            dataIndex: 'createdAt',
            width: 160,
            render: (v: string) => new Date(v).toLocaleString('zh-CN', { hour12: false }),
          },
          {
            title: '类型',
            dataIndex: 'kind',
            width: 90,
            render: (v: string) => (v === 'REPLENISH' ? <Tag bordered={false}>自动补货</Tag> : <Tag color="purple" bordered={false}>规则触发</Tag>),
          },
          { title: '规则 / 策略', dataIndex: 'ruleName', width: 200 },
          { title: '触发', dataIndex: 'triggerType', width: 110, render: (v: string | null) => (v ? TRIGGER_FULL[v] ?? v : '—') },
          { title: '单据号', dataIndex: 'entityNo', width: 130, render: (v: string | null) => v ?? '—' },
          { title: '动作', dataIndex: 'actionType', width: 110, render: (v: string) => ACTION_TEXT[v] ?? v },
          {
            title: '状态',
            dataIndex: 'status',
            width: 76,
            render: (v: string) => {
              const meta = RUN_STATUS[v] ?? { label: v, tone: 'neutral' };
              return <Tag bordered={false} style={{ margin: 0, ...statusToneStyle[meta.tone] }}>{meta.label}</Tag>;
            },
          },
          { title: '消息', dataIndex: 'message', ellipsis: true, render: (v: string | null) => v || '—' },
        ]}
      />
    </div>
  );
}

function PolicyModal({ policy, onClose }: { policy: ReorderPolicyItem | null; onClose: () => void }) {
  const { message } = App.useApp();
  const qc = useQueryClient();
  const [form] = Form.useForm();
  const [whSearch, setWhSearch] = useState('');
  const [matSearch, setMatSearch] = useState('');
  const [supplierSearch, setSupplierSearch] = useState('');
  const warehouses = useQuery({
    queryKey: ['automation', 'whs', whSearch],
    queryFn: () => inventoryApi.warehouses({ size: 100, keyword: whSearch }),
    enabled: !policy,
  });
  const materials = useQuery({
    queryKey: ['automation', 'mats', matSearch],
    queryFn: () => masterdataApi.materials({ size: 100, keyword: matSearch }),
    enabled: !policy,
  });
  const suppliers = useQuery({
    queryKey: ['automation', 'sups', supplierSearch],
    queryFn: () => masterdataApi.suppliers({ size: 100, keyword: supplierSearch }),
  });
  const save = useMutation({
    mutationFn: (values: ReorderPolicyCreateInput) =>
      policy
        ? automationApi.updatePolicy(policy.id, {
            supplierId: values.supplierId,
            minQty: values.minQty,
            maxQty: values.maxQty,
          })
        : automationApi.createPolicy(values),
    onSuccess: async () => {
      message.success(policy ? '补货策略已更新' : '补货策略已创建');
      await qc.invalidateQueries({ queryKey: ['automation'] });
      onClose();
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : '保存失败'),
  });
  const initial = policy
    ? {
        warehouseId: policy.warehouseId,
        materialId: policy.materialId,
        supplierId: policy.supplierId,
        minQty: policy.minQty,
        maxQty: policy.maxQty,
      }
    : {};

  return (
    <Modal
      open
      title={policy ? '编辑补货策略' : '新建补货策略'}
      width={560}
      okText="保存"
      confirmLoading={save.isPending}
      onOk={form.submit}
      onCancel={onClose}
      destroyOnHidden
    >
      <Form
        form={form}
        layout="vertical"
        initialValues={initial}
        onFinish={(values) => {
          const result = reorderPolicyCreateSchema.safeParse(values);
          if (!result.success) {
            form.setFields(result.error.issues.map((issue) => ({ name: issue.path, errors: [issue.message] })));
            return;
          }
          save.mutate(result.data);
        }}
      >
        <Form.Item name="warehouseId" label="仓库" rules={[{ required: true, message: '请选择仓库' }]}>
          <Select
            showSearch
            filterOption={false}
            onSearch={setWhSearch}
            disabled={Boolean(policy)}
            loading={warehouses.isFetching}
            placeholder="搜索仓库编码或名称"
            options={policy ? [{ value: policy.warehouseId, label: policy.warehouseName }] : (warehouses.data?.items ?? [])
              .filter((w) => w.status === 'ACTIVE')
              .map((w) => ({ value: w.id, label: `${w.warehouseCode} · ${w.warehouseName}` }))}
          />
        </Form.Item>
        <Form.Item name="materialId" label="物料" rules={[{ required: true, message: '请选择物料' }]}>
          <Select
            showSearch
            filterOption={false}
            onSearch={setMatSearch}
            disabled={Boolean(policy)}
            loading={materials.isFetching}
            placeholder="搜索物料编码或名称（不含服务类）"
            options={policy ? [{ value: policy.materialId, label: `${policy.materialCode} · ${policy.materialName}` }] : (materials.data?.items ?? [])
              .filter((m) => m.status === 'ACTIVE' && m.materialType !== 'SERVICE')
              .map((m) => ({ value: m.id, label: `${m.materialCode} · ${m.materialName} / ${m.uomCode}` }))}
          />
        </Form.Item>
        <Form.Item name="supplierId" label="补货供应商" rules={[{ required: true, message: '请选择供应商' }]}>
          <Select
            showSearch
            filterOption={false}
            onSearch={setSupplierSearch}
            labelRender={({ label, value }) => label ?? (value === policy?.supplierId ? policy?.supplierName : value)}
            loading={suppliers.isFetching}
            placeholder="搜索供应商编码或名称"
            options={(suppliers.data?.items ?? [])
              .filter((s) => s.status === 'ACTIVE')
              .map((s) => ({ value: s.id, label: `${s.supplierCode} · ${s.supplierName}` }))}
          />
        </Form.Item>
        <Space style={{ width: '100%' }} size={12} align="start">
          <Form.Item
            name="minQty"
            label="再订货点（可用量 ≤ 此值时触发）"
            style={{ width: 235 }}
            rules={[{ required: true, message: '必填' }, amountRule]}
          >
            <Input className="num" inputMode="decimal" placeholder="如 10" />
          </Form.Item>
          <Form.Item
            name="maxQty"
            label="补货至（目标数量）"
            style={{ width: 235 }}
            rules={[
              { required: true, message: '必填' },
              { pattern: /^(?=.*[1-9])\d{1,14}(\.\d{1,6})?$/, message: '大于 0，最多 6 位小数' },
            ]}
          >
            <Input className="num" inputMode="decimal" placeholder="如 100" />
          </Form.Item>
        </Space>
      </Form>
    </Modal>
  );
}

function ReplenishTab({ canManage, canConfigure }: { canManage: boolean; canConfigure: boolean }) {
  const { message } = App.useApp();
  const qc = useQueryClient();
  const [editing, setEditing] = useState<ReorderPolicyItem | null | undefined>(undefined);
  const policies = useQuery({ queryKey: ['automation', 'policies'], queryFn: automationApi.policies });
  const run = useMutation({
    mutationFn: automationApi.runReplenish,
    onSuccess: async (res) => {
      const summary = `检查 ${res.checked} 条策略：生成采购草稿 ${res.triggered} 张，跳过 ${res.skipped} 条`;
      if (res.failed) message.warning(`${summary}，失败 ${res.failed} 条，请查看运行日志`);
      else message.success(summary);
      await qc.invalidateQueries({ queryKey: ['automation'] });
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : '执行失败'),
  });
  const toggle = useMutation({
    mutationFn: ({ id, enabled }: { id: string; enabled: boolean }) => automationApi.updatePolicy(id, { enabled }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['automation'] }),
    onError: (err) => message.error(err instanceof ApiError ? err.message : '更新失败'),
  });
  const remove = useMutation({
    mutationFn: (id: string) => automationApi.deletePolicy(id),
    onSuccess: async () => {
      message.success('补货策略已删除');
      await qc.invalidateQueries({ queryKey: ['automation'] });
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : '删除失败'),
  });

  return (
    <div>
      <Alert
        type="info"
        showIcon
        style={{ marginBottom: 12 }}
        message="可用量（结存 − 预留）小于或等于再订货点时，按目标数量与可用量的差额生成采购草稿。单价和税率取自物料；同供应商已有该物料的未完结采购单时跳过。默认每 30 分钟检查一次。"
      />
      <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 12, flexWrap: 'wrap', gap: 8 }}>
        <Text type="secondary">可在「运行日志」中查看生成的采购草稿单号及失败原因。</Text>
        {canManage && (
          <Space>
            <Button loading={run.isPending} onClick={() => run.mutate()}>
              立即检查
            </Button>
            {canConfigure && (
              <Button type="primary" icon={<PlusOutlined />} onClick={() => setEditing(null)}>
                新建补货策略
              </Button>
            )}
          </Space>
        )}
      </div>
      <Table<ReorderPolicyItem>
        size="small"
        rowKey="id"
        loading={policies.isLoading}
        dataSource={policies.data?.items ?? []}
        pagination={false}
        scroll={{ x: 'max-content' }}
        locale={{ emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无补货策略" /> }}
        columns={[
          { title: '仓库', dataIndex: 'warehouseName', width: 130, render: (v: string | null) => v ?? '—' },
          {
            title: '物料',
            width: 190,
            render: (_, r) => `${r.materialCode ?? ''} ${r.materialName ?? ''}`.trim() || '—',
          },
          { title: '补货供应商', dataIndex: 'supplierName', width: 150, render: (v: string | null) => v ?? '—' },
          { title: '再订货点', dataIndex: 'minQty', width: 100, align: 'right', className: 'num', render: (v: string) => v.replace(/\.0+$/, '') },
          { title: '补货至', dataIndex: 'maxQty', width: 100, align: 'right', className: 'num', render: (v: string) => v.replace(/\.0+$/, '') },
          { title: '单位', dataIndex: 'uomCode', width: 64, render: (v: string | null) => v ?? '—' },
          {
            title: '启用',
            dataIndex: 'enabled',
            width: 76,
            render: (v: boolean, r) => (
              <Switch
                size="small"
                checked={v}
                disabled={!canManage}
                loading={toggle.isPending && toggle.variables?.id === r.id}
                onChange={(checked) => toggle.mutate({ id: r.id, enabled: checked })}
              />
            ),
          },
          {
            title: '上次触发',
            dataIndex: 'lastTriggeredAt',
            width: 160,
            render: (v: string | null) => (v ? new Date(v).toLocaleString('zh-CN', { hour12: false }) : '—'),
          },
          ...(canManage
            ? [
                {
                  title: '操作',
                  width: 120,
                  render: (_: unknown, r: ReorderPolicyItem) => (
                    <Space size={0}>
                      {canConfigure && (
                        <Button size="small" type="link" onClick={() => setEditing(r)}>
                          编辑
                        </Button>
                      )}
                      <Popconfirm title="确认删除该补货策略？" okText="删除" onConfirm={() => remove.mutate(r.id)}>
                        <Button size="small" type="link" danger>
                          删除
                        </Button>
                      </Popconfirm>
                    </Space>
                  ),
                },
              ]
            : []),
        ]}
      />
      {editing !== undefined && <PolicyModal policy={editing} onClose={() => setEditing(undefined)} />}
    </div>
  );
}

export function AutomationPage() {
  const { me, can } = usePermissions();
  const canView = can(PERMISSIONS.AUTOMATION_VIEW);
  const canManage = can(PERMISSIONS.AUTOMATION_MANAGE);
  const canConfigurePolicy = canManage && can(PERMISSIONS.INVENTORY_STOCK_VIEW)
    && can(PERMISSIONS.MASTERDATA_MATERIAL_VIEW) && can(PERMISSIONS.MASTERDATA_SUPPLIER_VIEW);
  if (me.isLoading) return null;
  if (!canView) return <Result status="403" title="没有自动化中心查看权限" />;

  return (
    <div>
      <div className="nx-heading" style={{ alignItems: 'flex-end' }}>
        <div>
          <Title level={4} style={{ margin: 0, fontWeight: 700 }}>
            <ThunderboltOutlined /> 自动化中心
          </Title>
          <Text type="secondary">
            事件驱动的自动化规则（订单审批通过 / 完成、开票、收付款）与再订货点自动补货，减少重复手工操作。
          </Text>
        </div>
      </div>
      <Card size="small">
        <Tabs
          items={[
            { key: 'rules', label: '自动化规则', children: <RulesTab canManage={canManage} /> },
            { key: 'runs', label: '运行日志', children: <RunsTab /> },
            { key: 'replenish', label: '自动补货', children: <ReplenishTab canManage={canManage} canConfigure={canConfigurePolicy} /> },
          ]}
        />
      </Card>
    </div>
  );
}

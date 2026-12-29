import { useI18n } from '../../i18n';
import { PlusOutlined, ThunderboltOutlined, ScheduleOutlined } from '@ant-design/icons';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Alert, App, Button, Card, Descriptions, Drawer, Empty, Form, Input, InputNumber, Modal, Popconfirm, Result, Select, Space, Switch, Table, Tabs, Tag, Tooltip, Typography,
} from 'antd';
import { useState } from 'react';
import dayjs from 'dayjs';
import {
  AUTOMATION_ACTIONS, AUTOMATION_TRIGGERS, PERMISSIONS,
  automationRuleCreateSchema, reorderPolicyCreateSchema,
  type AutomationActionConfig,
  type AutomationActionType, type AutomationRuleCreateInput, type AutomationTriggerType, type ReorderPolicyCreateInput,
} from '@nexus/shared';
import { usePermissions } from '../../hooks/usePermissions';
import { AiScheduleFields, describeScheduleConfig, scheduleConfigFromForm, scheduleFormValues } from './AiScheduleFields';
import {
  ApiError, aiScheduledTaskApi, apiFetch, automationApi, identityApi, inventoryApi, masterdataApi, ragApi,
  type AiScheduledTaskCreateInput, type AiScheduledTaskItem, type AiScheduledTaskRunItem, type AiTaskScheduleConfig,
  type AutomationRuleItem, type AutomationRunItem, type ReorderPolicyItem,
  type AiWorkflowTemplateItem,
} from '../../services/api';
import { statusToneStyle } from '../../theme';

const { Title, Text } = Typography;

const isOrderTrigger = (t: string) => t.startsWith('SALES_ORDER') || t.startsWith('PURCHASE_ORDER');

type Translate = (key: string, params?: Record<string, string | number>) => string;

const RUN_TONE: Record<string, string> = {
  SUCCESS: 'success',
  SKIPPED: 'info',
  FAILED: 'danger',
};
const TRIGGER_CODES = new Set<string>([...AUTOMATION_TRIGGERS, 'REORDER_POINT']);
const ACTION_CODES = new Set<string>([...AUTOMATION_ACTIONS, 'CREATE_DRAFT_PO']);
const AI_TASK_TONE: Record<string, string> = {
  ACTIVE: 'success',
  PAUSED: 'warning',
  RUNNING: 'processing',
  COMPLETED: 'info',
  SUCCESS: 'success',
  FAILED: 'danger',
  TIMEOUT: 'warning',
  DENIED: 'danger',
};

const amountRule = (t: Translate) => ({
  validator: (_: unknown, value: string) =>
    !value || /^\d{1,14}(\.\d{1,6})?$/.test(String(value).trim())
      ? Promise.resolve()
      : Promise.reject(new Error(t('auto.amountPattern'))),
});

function RuleModal({ rule, onClose }: { rule: AutomationRuleItem | null; onClose: () => void }) {
  const { message } = App.useApp();
  const { t } = useI18n();
  const qc = useQueryClient();
  const [form] = Form.useForm();
  const triggerType = (Form.useWatch('triggerType', form) ?? rule?.triggerType ?? 'SALES_ORDER_APPROVED') as AutomationTriggerType;
  const save = useMutation({
    mutationFn: ({ triggerType, ...body }: AutomationRuleCreateInput) =>
      rule ? automationApi.updateRule(rule.id, body) : automationApi.createRule({ ...body, triggerType }),
    onSuccess: async () => {
      message.success(t(rule ? 'auto.ruleUpdated' : 'auto.ruleCreated'));
      await qc.invalidateQueries({ queryKey: ['automation'] });
      onClose();
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : t('auto.saveFailed')),
  });
  const initial = rule
    ? {
        name: rule.name,
        triggerType: rule.triggerType,
        actionType: rule.actionType,
        minAmount: rule.conditions?.minAmount ?? '',
        maxAmount: rule.conditions?.maxAmount ?? '',
        partyId: rule.conditions?.partyId ?? '',
        warehouseId: rule.conditions?.warehouseId ?? '',
        materialId: rule.conditions?.materialId ?? '',
        status: rule.conditions?.status ?? '',
        orgUnitId: rule.conditions?.orgUnitId ?? '',
        initiatorId: rule.conditions?.initiatorId ?? '',
        targetRoleId: rule.actionConfig?.roleId ?? null,
        targetOrgUnitId: rule.actionConfig?.orgUnitId ?? null,
        targetUserId: rule.actionConfig?.userId ?? null,
        actionTitle: rule.actionConfig?.title ?? null,
        actionContent: rule.actionConfig?.content ?? null,
        actionSupplierId: rule.actionConfig?.supplierId ?? null,
        actionWarehouseId: rule.actionConfig?.warehouseId ?? null,
        enabled: rule.enabled,
      }
    : { triggerType: 'SALES_ORDER_APPROVED', actionType: 'NOTIFY', enabled: true };

  return (
    <Modal
      open
      title={t(rule ? 'auto.ruleEditTitle' : 'auto.ruleNewTitle', { name: rule?.name ?? '' })}
      width={620}
      okText={t('common.save')}
      confirmLoading={save.isPending}
      onOk={form.submit}
      onCancel={onClose}
      destroyOnHidden
    >
      <Form
        form={form}
        layout="vertical"
        initialValues={initial}
        onFinish={({
          minAmount, maxAmount, partyId, warehouseId, materialId, status, orgUnitId, initiatorId,
          targetRoleId, targetOrgUnitId, targetUserId, actionTitle, actionContent, actionSupplierId, actionWarehouseId,
          ...values
        }) => {
          const actionConfig: AutomationActionConfig = {
            ...(targetRoleId ? { roleId: targetRoleId } : {}),
            ...(targetOrgUnitId ? { orgUnitId: targetOrgUnitId } : {}),
            ...(targetUserId ? { userId: targetUserId } : {}),
            ...(actionTitle ? { title: actionTitle } : {}),
            ...(actionContent ? { content: actionContent } : {}),
            ...(actionSupplierId ? { supplierId: actionSupplierId } : {}),
            ...(actionWarehouseId ? { warehouseId: actionWarehouseId } : {}),
          };
          const result = automationRuleCreateSchema.safeParse({
            ...values,
            conditions: {
              minAmount: minAmount?.trim() ?? '', maxAmount: maxAmount?.trim() ?? '',
              ...(partyId ? { partyId } : {}), ...(warehouseId ? { warehouseId } : {}),
              ...(materialId ? { materialId } : {}), ...(status ? { status } : {}),
              ...(orgUnitId ? { orgUnitId } : {}), ...(initiatorId ? { initiatorId } : {}),
            },
            actionConfig: Object.keys(actionConfig).length ? actionConfig : undefined,
          });
          if (!result.success) {
            form.setFields(result.error.issues.map((issue) => ({ name: issue.path.at(-1)!, errors: [issue.message] })));
            return;
          }
          save.mutate(result.data);
        }}
      >
        <Form.Item name="name" label={t('auto.ruleName')} rules={[{ required: true, whitespace: true, message: t('auto.required') }]}>
          <Input maxLength={100} placeholder={t('auto.ruleNamePlaceholder')} />
        </Form.Item>
        <Space style={{ width: '100%' }} size={12} align="start">
          <Form.Item name="triggerType" label={t('auto.triggerEvent')} style={{ width: 230 }} rules={[{ required: true }]}>
            <Select
              disabled={Boolean(rule)}
              options={AUTOMATION_TRIGGERS.map((code) => ({ value: code, label: t('auto.trigger.' + code) }))}
              onChange={(next) => {
                if (!isOrderTrigger(next)) form.setFieldValue('actionType', 'NOTIFY');
              }}
            />
          </Form.Item>
          <Form.Item
            name="actionType"
            label={t('auto.actionLabel')}
            style={{ width: 230 }}
            rules={[{ required: true }]}
            extra={!isOrderTrigger(triggerType) ? t('auto.invoiceOnlyOrder') : undefined}
          >
            <Select
              options={AUTOMATION_ACTIONS.map((a) => ({
                value: a,
                label: t('auto.actionOption.' + a),
                disabled: (a === 'AUTO_INVOICE' && !isOrderTrigger(triggerType))
                  || (a === 'CREATE_DRAFT_DELIVERY' && !triggerType.startsWith('SALES_ORDER'))
                  || (a === 'CREATE_DRAFT_PO' && !triggerType.startsWith('PURCHASE_ORDER')),
              }))}
            />
          </Form.Item>
        </Space>
        <div style={{ fontWeight: 600, marginBottom: 6 }}>{t('auto.conditions')}</div>
        <Space style={{ width: '100%' }} size={12} align="start">
          <Form.Item name="minAmount" label={t('auto.minAmount')} style={{ width: 200 }} rules={[amountRule(t)]}>
            <Input className="num" placeholder={t('auto.minAmountPlaceholder')} />
          </Form.Item>
          <Form.Item name="maxAmount" label={t('auto.maxAmount')} style={{ width: 200 }} rules={[amountRule(t)]}>
            <Input className="num" placeholder={t('auto.maxAmountPlaceholder')} />
          </Form.Item>
        </Space>
        <Space style={{ width: '100%' }} size={12} align="start" wrap>
          <Form.Item name="partyId" label={t('auto.condParty')} style={{ width: 180 }}>
            <Input placeholder="UUID" />
          </Form.Item>
          <Form.Item name="warehouseId" label={t('auto.condWarehouse')} style={{ width: 180 }}>
            <Input placeholder="UUID" />
          </Form.Item>
          <Form.Item name="materialId" label={t('auto.condMaterial')} style={{ width: 180 }}>
            <Input placeholder="UUID" />
          </Form.Item>
          <Form.Item name="status" label={t('auto.condStatus')} style={{ width: 140 }}>
            <Input placeholder="APPROVED" />
          </Form.Item>
          <Form.Item name="orgUnitId" label={t('auto.condOrgUnit')} style={{ width: 180 }}>
            <Input placeholder="UUID" />
          </Form.Item>
          <Form.Item name="initiatorId" label={t('auto.condInitiator')} style={{ width: 180 }}>
            <Input placeholder="UUID" />
          </Form.Item>
        </Space>
        <div style={{ fontWeight: 600, marginBottom: 6 }}>{t('auto.actionConfig')}</div>
        <Text type="secondary" style={{ display: 'block', fontSize: 12, marginBottom: 8 }}>{t('auto.actionHelp')}</Text>
        <Space style={{ width: '100%' }} size={12} align="start" wrap>
          <Form.Item name="targetRoleId" label={t('auto.actionTargetRole')} style={{ width: 180 }}>
            <Input placeholder="UUID" />
          </Form.Item>
          <Form.Item name="targetOrgUnitId" label={t('auto.actionTargetOrg')} style={{ width: 180 }}>
            <Input placeholder="UUID" />
          </Form.Item>
          <Form.Item name="targetUserId" label={t('auto.actionTargetUser')} style={{ width: 180 }}>
            <Input placeholder="UUID" />
          </Form.Item>
          <Form.Item name="actionTitle" label={t('auto.actionTitle')} style={{ width: 200 }}>
            <Input maxLength={200} />
          </Form.Item>
          <Form.Item name="actionContent" label={t('auto.actionContent')} style={{ width: 200 }}>
            <Input maxLength={500} />
          </Form.Item>
          <Form.Item name="actionSupplierId" label={t('auto.actionSupplier')} style={{ width: 180 }}>
            <Input placeholder="UUID" />
          </Form.Item>
          <Form.Item name="actionWarehouseId" label={t('auto.actionWarehouse')} style={{ width: 180 }}>
            <Input placeholder="UUID" />
          </Form.Item>
        </Space>
        <Form.Item name="enabled" label={t('auto.enabled')} valuePropName="checked">
          <Switch />
        </Form.Item>
      </Form>
    </Modal>
  );
}

function RulesTab({ canManage }: { canManage: boolean }) {
  const { message } = App.useApp();
  const { t } = useI18n();
  const qc = useQueryClient();
  const [editing, setEditing] = useState<AutomationRuleItem | null | undefined>(undefined);
  const [dryRunOpen, setDryRunOpen] = useState(false);
  const [dryRunEntity, setDryRunEntity] = useState<string>();
  const rules = useQuery({ queryKey: ['automation', 'rules'], queryFn: automationApi.rules });
  const orders = useQuery({
    queryKey: ['automation', 'dry-run-orders'],
    queryFn: async () => [
      ...(await apiFetch<{ items: { id: string; documentNo: string }[] }>('/sales/orders?page=1&size=10')).items.map((o: { id: string; documentNo: string }) => ({ id: o.id, label: `SO ${o.documentNo}` })),
      ...(await apiFetch<{ items: { id: string; documentNo: string }[] }>('/purchase/orders?page=1&size=10')).items.map((o: { id: string; documentNo: string }) => ({ id: o.id, label: `PO ${o.documentNo}` })),
    ],
    enabled: dryRunOpen,
  });
  const dryRun = useMutation({
    mutationFn: (entityId: string) => {
      const found = orders.data?.find(o => o.id === entityId);
      return automationApi.dryRun({
        triggerType: found?.label.startsWith('SO') ? 'SALES_ORDER_APPROVED' : 'PURCHASE_ORDER_APPROVED',
        entityId,
      });
    },
  });
  const toggle = useMutation({
    mutationFn: ({ id, enabled }: { id: string; enabled: boolean }) => automationApi.updateRule(id, { enabled }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['automation'] }),
    onError: (err) => message.error(err instanceof ApiError ? err.message : t('auto.updateFailed')),
  });
  const remove = useMutation({
    mutationFn: (id: string) => automationApi.deleteRule(id),
    onSuccess: async () => {
      message.success(t('auto.ruleDeleted'));
      await qc.invalidateQueries({ queryKey: ['automation'] });
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : t('auto.deleteFailed')),
  });
  const condText = (r: AutomationRuleItem) => {
    const parts: string[] = [];
    if (r.conditions?.minAmount) parts.push(`≥ ${r.conditions.minAmount}`);
    if (r.conditions?.maxAmount) parts.push(`≤ ${r.conditions.maxAmount}`);
    for (const key of ['partyId', 'warehouseId', 'materialId', 'status', 'orgUnitId', 'initiatorId'] as const) {
      const val = r.conditions?.[key];
      if (val) parts.push(`${t('auto.cond' + key[0].toUpperCase() + key.slice(1))}: ${val}`);
    }
    return parts.length ? t('auto.condAmount', { parts: parts.join(t('auto.condAnd')) }) : t('auto.condNone');
  };

  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12, flexWrap: 'wrap', gap: 8 }}>
        <Text type="secondary">
          {t('auto.rulesHint')}
        </Text>
        {canManage && (
          <Space size={8}>
            <Button icon={<ThunderboltOutlined />} onClick={() => setDryRunOpen(true)}>
              {t('auto.dryRun')}
            </Button>
            <Button type="primary" icon={<PlusOutlined />} onClick={() => setEditing(null)}>
              {t('auto.newRule')}
            </Button>
          </Space>
        )}
      </div>
      <Table<AutomationRuleItem>
        size="small"
        rowKey="id"
        loading={rules.isLoading}
        dataSource={rules.data?.items ?? []}
        pagination={false}
        scroll={{ x: 'max-content' }}
        locale={{ emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={t('auto.noRules')} /> }}
        columns={[
          { title: t('auto.ruleName'), dataIndex: 'name' },
          {
            title: t('auto.triggerEvent'),
            dataIndex: 'triggerType',
            width: 130,
            render: (v: AutomationTriggerType) => (
              <Tag color="geekblue" bordered={false}>{TRIGGER_CODES.has(v) ? t('auto.trigger.' + v) : v}</Tag>
            ),
          },
          { title: t('auto.column.condition'), width: 170, render: (_, r) => condText(r) },
          { title: t('auto.column.action'), dataIndex: 'actionType', width: 120, render: (v: AutomationActionType) => (ACTION_CODES.has(v) ? t('auto.action.' + v) : v) },
          {
            title: t('auto.column.enabled'),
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
          { title: t('auto.column.runCount'), dataIndex: 'runCount', width: 72, align: 'right', className: 'num' },
          {
            title: t('auto.column.lastRun'),
            dataIndex: 'lastRunAt',
            width: 160,
            render: (v: string | null) => (v ? new Date(v).toLocaleString('zh-CN', { hour12: false }) : '—'),
          },
          ...(canManage
            ? [
                {
                  title: t('common.actions'),
                  width: 120,
                  render: (_: unknown, r: AutomationRuleItem) => (
                    <Space size={0}>
                      <Button size="small" type="link" onClick={() => setEditing(r)}>
                        {t('common.edit')}
                      </Button>
                      <Popconfirm title={t('auto.deleteRuleConfirm', { name: r.name })} okText={t('common.delete')} onConfirm={() => remove.mutate(r.id)}>
                        <Button size="small" type="link" danger>
                          {t('common.delete')}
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
      <Modal
        open={dryRunOpen}
        title={t('auto.dryRunTitle')}
        onCancel={() => { setDryRunOpen(false); setDryRunEntity(undefined); dryRun.reset(); }}
        footer={null}
        width={520}
        destroyOnHidden
      >
        <Space.Compact style={{ width: '100%' }}>
          <Select
            showSearch
            style={{ width: '100%' }}
            placeholder={t('auto.dryRunEntity')}
            value={dryRunEntity}
            onChange={(v) => { setDryRunEntity(v); dryRun.mutate(v); }}
            options={(orders.data ?? []).map(o => ({ value: o.id, label: o.label }))}
          />
        </Space.Compact>
        {dryRun.data && (
          <div style={{ marginTop: 12 }}>
            <Text strong>{t('auto.dryRunResult', { matched: dryRun.data.items.filter(i => i.matched).length, total: dryRun.data.items.length })}</Text>
            <Table
              size="small"
              rowKey="ruleId"
              pagination={false}
              style={{ marginTop: 8 }}
              dataSource={dryRun.data.items}
              columns={[
                { title: t('auto.ruleName'), dataIndex: 'ruleName' },
                { title: t('auto.column.action'), dataIndex: 'actionType', render: (v: string) => (ACTION_CODES.has(v) ? t('auto.action.' + v) : v) },
                {
                  title: t('auto.column.status'),
                  dataIndex: 'matched',
                  render: (v: boolean, r) => <Tag bordered={false} color={v ? 'success' : 'default'}>{v ? t('auto.aiTask.runStatus.SUCCESS') : r.reason}</Tag>,
                },
              ]}
            />
          </div>
        )}
      </Modal>
    </div>
  );
}

function RunsTab() {
  const { t } = useI18n();
  const { message } = App.useApp();
  const qc = useQueryClient();
  const [page, setPage] = useState(1);
  const [kind, setKind] = useState<string | undefined>();
  const [status, setStatus] = useState<string | undefined>();
  const [entityNo, setEntityNo] = useState<string | undefined>();
  const [selected, setSelected] = useState<string[]>([]);
  const runs = useQuery({
    queryKey: ['automation', 'runs', page, kind, status, entityNo],
    queryFn: () => automationApi.runs({ page, size: 20, kind, status, entityNo }),
  });
  const retry = useMutation({
    mutationFn: (runIds: string[]) => automationApi.retryRuns(runIds),
    onSuccess: async (res) => {
      message.success(t('auto.retryResult', res));
      setSelected([]);
      await qc.invalidateQueries({ queryKey: ['automation'] });
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : t('auto.saveFailed')),
  });
  return (
    <div>
      <div style={{ display: 'flex', gap: 8, marginBottom: 12, flexWrap: 'wrap', alignItems: 'center' }}>
        <Select
          allowClear
          placeholder={t('auto.allTypes')}
          style={{ width: 150 }}
          value={kind}
          onChange={(v) => { setPage(1); setKind(v); }}
          options={[
            { value: 'RULE', label: t('auto.typeRule') },
            { value: 'REPLENISH', label: t('auto.typeReplenish') },
          ]}
        />
        <Select
          allowClear
          placeholder={t('auto.aiTask.statusFilter')}
          style={{ width: 140 }}
          value={status}
          onChange={(v) => { setPage(1); setStatus(v); }}
          options={['SUCCESS', 'FAILED', 'SKIPPED'].map(v => ({ value: v, label: t('auto.runStatus.' + v) }))}
        />
        <Input
          allowClear
          placeholder={t('auto.column.entityNo')}
          style={{ width: 160 }}
          value={entityNo}
          onChange={(e) => { setPage(1); setEntityNo(e.target.value || undefined); }}
        />
        <Text type="secondary" style={{ fontSize: 12 }}>
          {t('auto.stats', {
            success: runs.data?.stats.SUCCESS ?? 0,
            failed: runs.data?.stats.FAILED ?? 0,
            skipped: runs.data?.stats.SKIPPED ?? 0,
          })}
        </Text>
        {selected.length > 0 && (
          <Button size="small" type="primary" loading={retry.isPending} onClick={() => retry.mutate(selected)}>
            {t('auto.retrySelected')}
          </Button>
        )}
      </div>
      <Table<AutomationRunItem>
        size="small"
        rowKey="id"
        rowSelection={{
          selectedRowKeys: selected,
          onChange: (keys) => setSelected(keys.map(String)),
          getCheckboxProps: (r) => ({ disabled: r.status !== 'FAILED' }),
        }}
        loading={runs.isFetching}
        dataSource={runs.data?.items ?? []}
        scroll={{ x: 'max-content' }}
        pagination={{
          current: page,
          pageSize: 20,
          total: runs.data?.total ?? 0,
          showSizeChanger: false,
          onChange: setPage,
          showTotal: (n) => t('common.total', { n }),
        }}
        locale={{ emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={t('auto.noRuns')} /> }}
        columns={[
          {
            title: t('auto.column.time'),
            dataIndex: 'createdAt',
            width: 160,
            render: (v: string) => new Date(v).toLocaleString('zh-CN', { hour12: false }),
          },
          {
            title: t('auto.column.type'),
            dataIndex: 'kind',
            width: 90,
            render: (v: string) => (v === 'REPLENISH' ? <Tag bordered={false}>{t('auto.typeReplenish')}</Tag> : <Tag color="purple" bordered={false}>{t('auto.typeRule')}</Tag>),
          },
          { title: t('auto.column.rulePolicy'), dataIndex: 'ruleName', width: 200 },
          { title: t('auto.column.trigger'), dataIndex: 'triggerType', width: 110, render: (v: string | null) => (v ? (TRIGGER_CODES.has(v) ? t('auto.trigger.' + v) : v) : '—') },
          { title: t('auto.column.entityNo'), dataIndex: 'entityNo', width: 130, render: (v: string | null) => v ?? '—' },
          { title: t('auto.column.action'), dataIndex: 'actionType', width: 110, render: (v: string) => (ACTION_CODES.has(v) ? t('auto.action.' + v) : v) },
          {
            title: t('auto.column.status'),
            dataIndex: 'status',
            width: 76,
            render: (v: string) => {
              const tone = RUN_TONE[v] ?? 'neutral';
              return <Tag bordered={false} style={{ margin: 0, ...statusToneStyle[tone] }}>{RUN_TONE[v] ? t('auto.runStatus.' + v) : v}</Tag>;
            },
          },
          { title: t('auto.column.message'), dataIndex: 'message', ellipsis: true, render: (v: string | null) => v || '—' },
        ]}
      />
    </div>
  );
}

function PolicyModal({ policy, onClose }: { policy: ReorderPolicyItem | null; onClose: () => void }) {
  const { message } = App.useApp();
  const { t } = useI18n();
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
      message.success(t(policy ? 'auto.policyUpdated' : 'auto.policyCreated'));
      await qc.invalidateQueries({ queryKey: ['automation'] });
      onClose();
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : t('auto.saveFailed')),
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
      title={t(policy ? 'auto.policyEditTitle' : 'auto.policyNewTitle')}
      width={560}
      okText={t('common.save')}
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
        <Form.Item name="warehouseId" label={t('inventory.column.warehouse')} rules={[{ required: true, message: t('auto.selectWarehouse') }]}>
          <Select
            showSearch
            filterOption={false}
            onSearch={setWhSearch}
            disabled={Boolean(policy)}
            loading={warehouses.isFetching}
            placeholder={t('auto.searchWarehouse')}
            options={policy ? [{ value: policy.warehouseId, label: policy.warehouseName }] : (warehouses.data?.items ?? [])
              .filter((w) => w.status === 'ACTIVE')
              .map((w) => ({ value: w.id, label: `${w.warehouseCode} · ${w.warehouseName}` }))}
          />
        </Form.Item>
        <Form.Item name="materialId" label={t('inventory.column.material')} rules={[{ required: true, message: t('auto.selectMaterial') }]}>
          <Select
            showSearch
            filterOption={false}
            onSearch={setMatSearch}
            disabled={Boolean(policy)}
            loading={materials.isFetching}
            placeholder={t('auto.searchMaterial')}
            options={policy ? [{ value: policy.materialId, label: `${policy.materialCode} · ${policy.materialName}` }] : (materials.data?.items ?? [])
              .filter((m) => m.status === 'ACTIVE' && m.materialType !== 'SERVICE')
              .map((m) => ({ value: m.id, label: `${m.materialCode} · ${m.materialName} / ${m.uomCode}` }))}
          />
        </Form.Item>
        <Form.Item name="supplierId" label={t('auto.column.replenishSupplier')} rules={[{ required: true, message: t('auto.selectSupplier') }]}>
          <Select
            showSearch
            filterOption={false}
            onSearch={setSupplierSearch}
            labelRender={({ label, value }) => label ?? (value === policy?.supplierId ? policy?.supplierName : value)}
            loading={suppliers.isFetching}
            placeholder={t('auto.searchSupplier')}
            options={(suppliers.data?.items ?? [])
              .filter((s) => s.status === 'ACTIVE')
              .map((s) => ({ value: s.id, label: `${s.supplierCode} · ${s.supplierName}` }))}
          />
        </Form.Item>
        <Space style={{ width: '100%' }} size={12} align="start">
          <Form.Item
            name="minQty"
            label={t('auto.reorderPoint')}
            style={{ width: 235 }}
            rules={[{ required: true, message: t('auto.required') }, amountRule(t)]}
          >
            <Input className="num" inputMode="decimal" placeholder={t('auto.reorderPointPlaceholder')} />
          </Form.Item>
          <Form.Item
            name="maxQty"
            label={t('auto.replenishTo')}
            style={{ width: 235 }}
            rules={[
              { required: true, message: t('auto.required') },
              { pattern: /^(?=.*[1-9])\d{1,14}(\.\d{1,6})?$/, message: t('auto.greaterThanZero') },
            ]}
          >
            <Input className="num" inputMode="decimal" placeholder={t('auto.replenishToPlaceholder')} />
          </Form.Item>
        </Space>
      </Form>
    </Modal>
  );
}

function ReplenishTab({ canManage, canConfigure }: { canManage: boolean; canConfigure: boolean }) {
  const { message } = App.useApp();
  const { t } = useI18n();
  const qc = useQueryClient();
  const [editing, setEditing] = useState<ReorderPolicyItem | null | undefined>(undefined);
  const policies = useQuery({ queryKey: ['automation', 'policies'], queryFn: automationApi.policies });
  const run = useMutation({
    mutationFn: automationApi.runReplenish,
    onSuccess: async (res) => {
      const summary = t('auto.checkSummary', { checked: res.checked, triggered: res.triggered, skipped: res.skipped });
      if (res.failed) message.warning(t('auto.checkFailed', { summary, failed: res.failed }));
      else message.success(summary);
      await qc.invalidateQueries({ queryKey: ['automation'] });
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : t('auto.runFailed')),
  });
  const toggle = useMutation({
    mutationFn: ({ id, enabled }: { id: string; enabled: boolean }) => automationApi.updatePolicy(id, { enabled }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['automation'] }),
    onError: (err) => message.error(err instanceof ApiError ? err.message : t('auto.updateFailed')),
  });
  const remove = useMutation({
    mutationFn: (id: string) => automationApi.deletePolicy(id),
    onSuccess: async () => {
      message.success(t('auto.policyDeleted'));
      await qc.invalidateQueries({ queryKey: ['automation'] });
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : t('auto.deleteFailed')),
  });

  return (
    <div>
      <Alert
        type="info"
        showIcon
        style={{ marginBottom: 12 }}
        message={t('auto.replenishHint')}
      />
      <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 12, flexWrap: 'wrap', gap: 8 }}>
        <Text type="secondary">{t('auto.replenishRunsHint')}</Text>
        {canManage && (
          <Space>
            <Button loading={run.isPending} onClick={() => run.mutate()}>
              {t('auto.checkNow')}
            </Button>
            {canConfigure && (
              <Button type="primary" icon={<PlusOutlined />} onClick={() => setEditing(null)}>
                {t('auto.newPolicy')}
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
        locale={{ emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={t('auto.noPolicies')} /> }}
        columns={[
          { title: t('inventory.column.warehouse'), dataIndex: 'warehouseName', width: 130, render: (v: string | null) => v ?? '—' },
          {
            title: t('inventory.column.material'),
            width: 190,
            render: (_, r) => `${r.materialCode ?? ''} ${r.materialName ?? ''}`.trim() || '—',
          },
          { title: t('auto.column.replenishSupplier'), dataIndex: 'supplierName', width: 150, render: (v: string | null) => v ?? '—' },
          { title: t('auto.column.reorderPoint'), dataIndex: 'minQty', width: 100, align: 'right', className: 'num', render: (v: string) => v.replace(/\.0+$/, '') },
          { title: t('auto.column.replenishTo'), dataIndex: 'maxQty', width: 100, align: 'right', className: 'num', render: (v: string) => v.replace(/\.0+$/, '') },
          { title: t('inventory.column.unit'), dataIndex: 'uomCode', width: 64, render: (v: string | null) => v ?? '—' },
          {
            title: t('auto.column.enabled'),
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
            title: t('auto.column.lastTriggered'),
            dataIndex: 'lastTriggeredAt',
            width: 160,
            render: (v: string | null) => (v ? new Date(v).toLocaleString('zh-CN', { hour12: false }) : '—'),
          },
          ...(canManage
            ? [
                {
                  title: t('common.actions'),
                  width: 120,
                  render: (_: unknown, r: ReorderPolicyItem) => (
                    <Space size={0}>
                      {canConfigure && (
                        <Button size="small" type="link" onClick={() => setEditing(r)}>
                          {t('common.edit')}
                        </Button>
                      )}
                      <Popconfirm title={t('auto.deletePolicyConfirm')} okText={t('common.delete')} onConfirm={() => remove.mutate(r.id)}>
                        <Button size="small" type="link" danger>
                          {t('common.delete')}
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

function AiTaskModal({
  task, canManage, onClose,
}: { task: AiScheduledTaskItem | null; canManage: boolean; onClose: () => void }) {
  const { message } = App.useApp();
  const { t } = useI18n();
  const qc = useQueryClient();
  const [form] = Form.useForm();
  const kind = Form.useWatch('kind', form) ?? 'DAILY';
  const [previewConfig, setPreviewConfig] = useState<AiTaskScheduleConfig | null>(
    task?.scheduleConfig ?? { kind: 'DAILY', timeOfDay: '09:00' },
  );
  const spaces = useQuery({ queryKey: ['ai', 'rag', 'spaces'], queryFn: ragApi.spaces });
  const users = useQuery({
    queryKey: ['identity', 'users', 'task-notify'],
    queryFn: () => identityApi.users({ page: 1, size: 100 }),
    enabled: canManage,
  });
  const preview = useQuery({
    queryKey: ['ai', 'scheduled-tasks', 'schedule-preview', JSON.stringify(previewConfig)],
    queryFn: () => aiScheduledTaskApi.previewSchedule(previewConfig!),
    enabled: Boolean(previewConfig),
    retry: false,
  });
  const save = useMutation({
    mutationFn: (values: AiScheduledTaskCreateInput) =>
      task
        ? aiScheduledTaskApi.update(task.id, values)
        : aiScheduledTaskApi.create(values),
    onSuccess: async () => {
      message.success(t(task ? 'auto.aiTask.updated' : 'auto.aiTask.created'));
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['automation'] }),
        qc.invalidateQueries({ queryKey: ['ai', 'scheduled-tasks'] }),
      ]);
      onClose();
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : t('auto.saveFailed')),
  });

  const initial = {
    ...scheduleFormValues(task?.scheduleConfig),
    name: task?.name ?? '',
    question: task?.question ?? '',
    status: task?.status === 'PAUSED' ? 'PAUSED' : 'ACTIVE',
    ragMode: task?.ragMode ?? 'auto',
    outputStyle: task?.outputStyle ?? 'standard',
    kbIds: task?.kbIds ?? [],
    notifyUserId: task?.notifyUserId ?? null,
    notifyOnSuccess: task?.notifyOnSuccess ?? false,
    notifyOnFailure: task?.notifyOnFailure ?? true,
    createTodoOnSuccess: task?.createTodoOnSuccess ?? false,
    emitEventOnSuccess: task?.emitEventOnSuccess ?? false,
    timeoutSeconds: task?.timeoutSeconds ?? 120,
    maxRuns: task?.maxRuns ?? null,
  };

  return (
    <Modal
      open
      title={t(task ? 'auto.aiTask.edit' : 'auto.aiTask.new')}
      okText={t('common.save')}
      cancelText={t('common.cancel')}
      confirmLoading={save.isPending}
      onCancel={onClose}
      onOk={() => { void form.submit(); }}
      width={680}
      destroyOnHidden
    >
      <Alert type="info" showIcon style={{ marginBottom: 14, fontSize: 12.5 }} message={t('auto.aiTask.desc')} />
      <Form
        form={form}
        layout="vertical"
        initialValues={initial}
        onValuesChange={(_, all) => {
          try { setPreviewConfig(scheduleConfigFromForm(all)); } catch { setPreviewConfig(null); }
        }}
        onFinish={(values) => {
          const payload: AiScheduledTaskCreateInput = {
            name: values.name,
            question: values.question,
            scheduleConfig: scheduleConfigFromForm(values),
            status: values.status,
            ragMode: values.ragMode,
            outputStyle: values.outputStyle,
            kbIds: values.kbIds,
            notifyUserId: canManage ? (values.notifyUserId || null) : null,
            notifyOnSuccess: values.notifyOnSuccess,
            notifyOnFailure: values.notifyOnFailure,
            createTodoOnSuccess: values.createTodoOnSuccess,
            emitEventOnSuccess: values.emitEventOnSuccess,
            timeoutSeconds: values.timeoutSeconds,
            maxRuns: canManage ? (values.maxRuns || null) : null,
          };
          save.mutate(payload);
        }}
      >
        <Form.Item label={t('auto.aiTask.name')} name="name" rules={[{ required: true, max: 100 }]}>
          <Input maxLength={100} />
        </Form.Item>
        <Form.Item label={t('auto.aiTask.question')} name="question" rules={[{ required: true, max: 2000 }]}>
          <Input.TextArea rows={3} maxLength={2000} />
        </Form.Item>
        <AiScheduleFields t={t} kind={kind} />
        <div style={{ marginTop: -4, marginBottom: 14, fontSize: 12, color: '#64748B' }}>
          <div>{t('auto.aiTask.nextRuns')}</div>
          {preview.isError || !previewConfig ? (
            <span style={{ color: '#DC2626' }}>{t('auto.aiTask.invalidSchedule')}</span>
          ) : (
            (preview.data?.items ?? []).map((iso) => <div key={iso} className="num">{new Date(iso).toLocaleString('zh-CN', { hour12: false })}</div>)
          )}
        </div>
        <Space size={12} wrap style={{ marginBottom: 14 }}>
          <Form.Item label={t('auto.aiTask.status')} name="status" style={{ marginBottom: 0 }}>
            <Select style={{ width: 110 }} options={[
              { value: 'ACTIVE', label: t('auto.aiTask.statusActive') },
              { value: 'PAUSED', label: t('auto.aiTask.statusPaused') },
            ]} />
          </Form.Item>
          <Form.Item label={t('auto.aiTask.ragMode')} name="ragMode" style={{ marginBottom: 0 }}>
            <Select style={{ width: 110 }} options={[
              { value: 'auto', label: t('ai.chat.ragMode.auto') },
              { value: 'force', label: t('ai.chat.ragMode.force') },
              { value: 'off', label: t('ai.chat.ragMode.off') },
            ]} />
          </Form.Item>
          <Form.Item label={t('auto.aiTask.outputStyle')} name="outputStyle" style={{ marginBottom: 0 }}>
            <Select style={{ width: 110 }} options={[
              { value: 'concise', label: t('ai.chat.style.concise') },
              { value: 'standard', label: t('ai.chat.style.standard') },
              { value: 'detailed', label: t('ai.chat.style.detailed') },
            ]} />
          </Form.Item>
          <Form.Item label={t('auto.aiTask.timeoutSeconds')} name="timeoutSeconds" style={{ marginBottom: 0 }}>
            <InputNumber min={10} max={canManage ? 600 : 180} style={{ width: 100 }} />
          </Form.Item>
          {canManage && (
            <Form.Item label={t('auto.aiTask.maxRuns')} name="maxRuns" style={{ marginBottom: 0 }}>
              <InputNumber min={1} max={1000} style={{ width: 100 }} />
            </Form.Item>
          )}
        </Space>
        <Form.Item label={t('auto.aiTask.kbIds')} name="kbIds">
          <Select
            mode="multiple"
            allowClear
            options={(spaces.data ?? []).map(s => ({ value: s.id, label: s.name }))}
          />
        </Form.Item>
        <Space size={12} wrap>
          <Form.Item label={t('auto.aiTask.notifyOnSuccess')} name="notifyOnSuccess" valuePropName="checked" style={{ marginBottom: 0 }}>
            <Switch size="small" />
          </Form.Item>
          <Form.Item label={t('auto.aiTask.notifyOnFailure')} name="notifyOnFailure" valuePropName="checked" style={{ marginBottom: 0 }}>
            <Switch size="small" />
          </Form.Item>
          <Form.Item label={t('auto.aiTask.createTodoOnSuccess')} name="createTodoOnSuccess" valuePropName="checked" style={{ marginBottom: 0 }}>
            <Switch size="small" />
          </Form.Item>
          <Form.Item label={t('auto.aiTask.emitEventOnSuccess')} name="emitEventOnSuccess" valuePropName="checked" style={{ marginBottom: 0 }}>
            <Switch size="small" />
          </Form.Item>
          {canManage && (
            <Form.Item label={t('auto.aiTask.notifyUserId')} name="notifyUserId" style={{ marginBottom: 0 }}>
              <Select
                allowClear
                style={{ width: 180 }}
                placeholder={t('auto.aiTask.notifySelf')}
                options={(users.data?.items ?? []).map(u => ({ value: u.id, label: u.displayName || u.loginName }))}
              />
            </Form.Item>
          )}
        </Space>
      </Form>
    </Modal>
  );
}

function TaskRunsDrawer({ task, onClose }: { task: AiScheduledTaskItem; onClose: () => void }) {
  const { t } = useI18n();
  const { message } = App.useApp();
  const qc = useQueryClient();
  const [status, setStatus] = useState<string | undefined>();
  const runs = useQuery({
    queryKey: ['ai', 'scheduled-tasks', 'runs', task.id, status],
    queryFn: () => aiScheduledTaskApi.runs(task.id, status ? { status } : {}),
  });
  const createTodo = useMutation({
    mutationFn: (runId: string) => aiScheduledTaskApi.todoFromRun({ runId }),
    onSuccess: async () => {
      message.success(t('auto.aiTask.todoCreated'));
      await qc.invalidateQueries({ queryKey: ['notifications'] });
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : t('auto.saveFailed')),
  });
  return (
    <Drawer open title={`${t('auto.aiTask.runsHistory')} · ${task.name}`} onClose={onClose} width={620} destroyOnHidden>
      <div style={{ display: 'flex', gap: 8, marginBottom: 12, flexWrap: 'wrap', alignItems: 'center' }}>
        <Select
          allowClear
          placeholder={t('auto.aiTask.statusFilter')}
          style={{ width: 140 }}
          value={status}
          onChange={setStatus}
          options={['SUCCESS', 'FAILED', 'TIMEOUT', 'DENIED'].map(v => ({ value: v, label: t(`auto.aiTask.runStatus.${v}`) }))}
        />
        {runs.data?.stats && (
          <Text type="secondary" style={{ fontSize: 12 }}>
            {t('auto.aiTask.runStats', runs.data.stats)}
          </Text>
        )}
      </div>
      <Table<AiScheduledTaskRunItem>
        size="small"
        rowKey="id"
        loading={runs.isLoading}
        dataSource={runs.data?.items ?? []}
        pagination={false}
        locale={{ emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={t('auto.aiTask.noRuns')} /> }}
        columns={[
          {
            title: t('auto.aiTask.column.time'),
            dataIndex: 'startedAt',
            width: 150,
            render: (v: string) => new Date(v).toLocaleString('zh-CN', { hour12: false }),
          },
          {
            title: t('auto.aiTask.column.type'),
            dataIndex: 'triggerType',
            width: 90,
            render: (v: string) => t(`auto.aiTask.trigger.${v}`),
          },
          {
            title: t('auto.aiTask.column.status'),
            dataIndex: 'status',
            width: 90,
            render: (v: string) => (
              <Tag bordered={false} style={{ margin: 0, ...statusToneStyle[AI_TASK_TONE[v] ?? 'info'] }}>
                {t(`auto.aiTask.runStatus.${v}`, { defaultValue: v })}
              </Tag>
            ),
          },
          { title: t('auto.aiTask.tokens'), dataIndex: 'tokens', width: 70, align: 'right', className: 'num' },
          { title: t('auto.aiTask.durationMs'), dataIndex: 'durationMs', width: 90, align: 'right', className: 'num' },
          {
            title: t('common.actions'),
            width: 90,
            render: (_, r) => r.answerSummary ? (
              <Button size="small" type="link" onClick={() => createTodo.mutate(r.id)}>
                {t('auto.aiTask.createTodo')}
              </Button>
            ) : null,
          },
          {
            title: t('auto.aiTask.answerSummary'),
            dataIndex: 'answerSummary',
            render: (v: string | null, r) => (
              <div style={{ fontSize: 12, color: '#475569' }}>{v || r.error || '—'}</div>
            ),
          },
        ]}
        expandable={{
          rowExpandable: (r) => Boolean(r.error || r.answerSummary),
          expandedRowRender: (r) => (
            <Descriptions size="small" column={1} bordered>
              {r.answerSummary && <Descriptions.Item label={t('auto.aiTask.answerSummary')}>{r.answerSummary}</Descriptions.Item>}
              {r.error && <Descriptions.Item label={t('auto.aiTask.error')}>{r.error}</Descriptions.Item>}
              {r.turnId && <Descriptions.Item label={t('auto.aiTask.runDetail')}>{r.turnId}</Descriptions.Item>}
            </Descriptions>
          ),
        }}
      />
    </Drawer>
  );
}

function AiTasksTab({ canManageOthers, currentUserId }: { canManageOthers: boolean; currentUserId: string }) {
  const { message, modal } = App.useApp();
  const { t } = useI18n();
  const qc = useQueryClient();
  const [editing, setEditing] = useState<AiScheduledTaskItem | null | undefined>(undefined);
  const [runsTarget, setRunsTarget] = useState<AiScheduledTaskItem | null>(null);
  const [templatesOpen, setTemplatesOpen] = useState(false);
  const [commandOpen, setCommandOpen] = useState(false);
  const [commandText, setCommandText] = useState('');
  const [commandPreview, setCommandPreview] = useState<Record<string, unknown> | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const tasks = useQuery({
    queryKey: ['automation', 'ai-scheduled-tasks'],
    queryFn: aiScheduledTaskApi.list,
  });
  const templates = useQuery({
    queryKey: ['ai', 'scheduled-tasks', 'templates'],
    queryFn: aiScheduledTaskApi.templates,
    enabled: templatesOpen,
  });
  const applyTemplate = useMutation({
    mutationFn: (templateId: string) => aiScheduledTaskApi.applyTemplate({ templateId }),
    onSuccess: async () => {
      message.success(t('auto.aiTask.templateApplied'));
      setTemplatesOpen(false);
      await qc.invalidateQueries({ queryKey: ['automation'] });
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : t('auto.saveFailed')),
  });
  const command = useMutation({
    mutationFn: ({ text, confirm }: { text: string; confirm: boolean }) => aiScheduledTaskApi.command(text, confirm),
    onSuccess: async (res) => {
      setCommandPreview(res);
      if (res.executed) {
        message.success(t('auto.aiTask.commandExecuted'));
        setCommandOpen(false);
        setCommandText('');
        setCommandPreview(null);
        await qc.invalidateQueries({ queryKey: ['automation'] });
      }
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : t('auto.saveFailed')),
  });
  const batch = useMutation({
    mutationFn: (action: 'PAUSE' | 'RESUME') => aiScheduledTaskApi.batch({ ids: selected, action }),
    onSuccess: async (res) => {
      message.success(t('auto.aiTask.batchDone', { n: res.affected }));
      setSelected([]);
      await qc.invalidateQueries({ queryKey: ['automation'] });
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : t('auto.saveFailed')),
  });
  const clone = useMutation({
    mutationFn: ({ id, name }: { id: string; name: string }) => aiScheduledTaskApi.clone(id, name),
    onSuccess: async () => {
      message.success(t('auto.aiTask.templateApplied'));
      await qc.invalidateQueries({ queryKey: ['automation'] });
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : t('auto.saveFailed')),
  });
  const setStatus = useMutation({
    mutationFn: ({ id, status }: { id: string; status: 'ACTIVE' | 'PAUSED' }) => aiScheduledTaskApi.update(id, { status }),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ['automation'] });
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : t('auto.updateFailed')),
  });
  const remove = useMutation({
    mutationFn: (id: string) => aiScheduledTaskApi.remove(id),
    onSuccess: async () => {
      message.success(t('auto.aiTask.deleted'));
      await qc.invalidateQueries({ queryKey: ['automation'] });
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : t('auto.deleteFailed')),
  });
  const runNow = useMutation({
    mutationFn: (id: string) => aiScheduledTaskApi.runNow(id),
    onSuccess: async (res) => {
      message.success(t('auto.aiTask.runResult', { result: res.answerSummary || res.error || t('auto.aiTask.runStarted') }));
      await qc.invalidateQueries({ queryKey: ['automation'] });
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : t('ai.requestFailed')),
  });

  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12, flexWrap: 'wrap', gap: 8 }}>
        <Text type="secondary">{t('auto.aiTask.desc')}</Text>
        <Space size={8} wrap>
          <Button icon={<ScheduleOutlined />} onClick={() => setTemplatesOpen(true)}>
            {t('auto.aiTask.templates')}
          </Button>
          <Button onClick={() => setCommandOpen(true)}>{t('auto.aiTask.commandTitle')}</Button>
          {selected.length > 0 && (
            <>
              <Button size="small" onClick={() => batch.mutate('PAUSE')}>{t('auto.aiTask.batchPause')}</Button>
              <Button size="small" onClick={() => batch.mutate('RESUME')}>{t('auto.aiTask.batchResume')}</Button>
            </>
          )}
          <Button type="primary" icon={<PlusOutlined />} onClick={() => setEditing(null)}>
            {t('auto.aiTask.new')}
          </Button>
        </Space>
      </div>
      {!canManageOthers && <Alert type="info" showIcon style={{ marginBottom: 12, fontSize: 12.5 }} message={t('auto.aiTask.manageOthers')} />}
      <Table<AiScheduledTaskItem>
        size="small"
        rowKey="id"
        rowSelection={{ selectedRowKeys: selected, onChange: (keys) => setSelected(keys.map(String)) }}
        loading={tasks.isLoading}
        dataSource={tasks.data?.items ?? []}
        pagination={false}
        scroll={{ x: 'max-content' }}
        locale={{ emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={t('auto.aiTask.empty')} /> }}
        columns={[
          {
            title: t('auto.aiTask.column.name'),
            dataIndex: 'name',
            width: 180,
            render: (v: string, r) => (
              <div>
                <div style={{ fontWeight: 600 }}>{v}</div>
                {r.consecutiveFailures > 0 && (
                  <div style={{ fontSize: 11, color: '#DC2626' }}>{t('auto.aiTask.failures', { n: r.consecutiveFailures })}</div>
                )}
              </div>
            ),
          },
          {
            title: t('auto.aiTask.column.question'),
            dataIndex: 'question',
            width: 240,
            ellipsis: true,
            render: (v: string) => <span title={v}>{v}</span>,
          },
          {
            title: t('auto.aiTask.column.schedule'),
            dataIndex: 'scheduleConfig',
            width: 220,
            render: (_, r) => <span style={{ fontSize: 12 }}>{describeScheduleConfig(t, r.scheduleConfig)}</span>,
          },
          {
            title: t('auto.aiTask.column.status'),
            dataIndex: 'status',
            width: 120,
            render: (v: string, r) => (
              <Space size={6}>
                <Tag bordered={false} style={{ margin: 0, ...statusToneStyle[AI_TASK_TONE[v] ?? 'info'] }}>
                  {t(`auto.aiTask.status.${v}`, { defaultValue: v })}
                </Tag>
                {r.status !== 'COMPLETED' && (
                  <Switch
                    size="small"
                    checked={r.status === 'ACTIVE'}
                    disabled={!canManageOthers && r.createdBy !== currentUserId}
                    loading={setStatus.isPending && setStatus.variables?.id === r.id}
                    onChange={(checked) => setStatus.mutate({ id: r.id, status: checked ? 'ACTIVE' : 'PAUSED' })}
                  />
                )}
              </Space>
            ),
          },
          {
            title: t('auto.aiTask.nextRunAt'),
            dataIndex: 'nextRunAt',
            width: 150,
            render: (v: string, r) => (r.status === 'ACTIVE' || r.status === 'RUNNING'
              ? new Date(v).toLocaleString('zh-CN', { hour12: false }) : '—'),
          },
          {
            title: t('auto.aiTask.column.creator'),
            dataIndex: 'creatorName',
            width: 100,
            render: (v: string | null) => v || '—',
          },
          {
            title: t('auto.aiTask.runs'),
            dataIndex: 'runCount',
            width: 90,
            align: 'right',
            className: 'num',
            render: (v: number, r) => (r.maxRuns ? `${v} / ${r.maxRuns}` : String(v)),
          },
          {
            title: t('auto.aiTask.column.notify'),
            dataIndex: 'notifyOnFailure',
            width: 120,
            render: (_, r) => [r.notifyOnSuccess ? t('auto.aiTask.runStatus.SUCCESS') : null, r.notifyOnFailure ? t('auto.aiTask.runStatus.FAILED') : null]
              .filter(Boolean).join(' / ') || '—',
          },
          {
            title: t('auto.aiTask.column.actions'),
            width: 230,
            fixed: 'right',
            render: (_, r) => {
              const canOperate = canManageOthers || r.createdBy === currentUserId;
              return (
                <Space size={0}>
                  <Button size="small" type="link" disabled={!canOperate || r.status === 'RUNNING'} onClick={() => {
                    modal.confirm({
                      title: t('auto.aiTask.runNowConfirm', { name: r.name }),
                      okText: t('common.confirm'),
                      cancelText: t('common.cancel'),
                      onOk: () => runNow.mutate(r.id),
                    });
                  }}>
                    {t('auto.aiTask.runNow')}
                  </Button>
                  <Button size="small" type="link" disabled={!canOperate} onClick={() => setEditing(r)}>
                    {t('common.edit')}
                  </Button>
                  <Button size="small" type="link" onClick={() => setRunsTarget(r)}>
                    {t('auto.aiTask.runsHistory')}
                  </Button>
                  <Button size="small" type="link" disabled={!canOperate} onClick={() => {
                    modal.confirm({
                      title: t('auto.aiTask.cloneTitle'),
                      okText: t('common.confirm'),
                      cancelText: t('common.cancel'),
                      onOk: () => clone.mutate({ id: r.id, name: `${r.name} (副本)`.slice(0, 100) }),
                    });
                  }}>
                    {t('auto.aiTask.clone')}
                  </Button>
                  <Popconfirm title={t('auto.aiTask.deleteConfirm', { name: r.name })} okText={t('common.delete')} onConfirm={() => remove.mutate(r.id)}>
                    <Button size="small" type="link" danger disabled={!canOperate}>
                      {t('common.delete')}
                    </Button>
                  </Popconfirm>
                </Space>
              );
            },
          },
        ]}
      />
      {editing !== undefined && (
        <AiTaskModal
          task={editing}
          canManage={canManageOthers}
          onClose={() => setEditing(undefined)}
        />
      )}
      {runsTarget && <TaskRunsDrawer task={runsTarget} onClose={() => setRunsTarget(null)} />}
      <Modal
        open={templatesOpen}
        title={t('auto.aiTask.templates')}
        onCancel={() => setTemplatesOpen(false)}
        footer={null}
        width={560}
        destroyOnHidden
      >
        <Table<AiWorkflowTemplateItem>
          size="small"
          rowKey="id"
          pagination={false}
          dataSource={templates.data?.items ?? []}
          columns={[
            { title: t('auto.aiTask.name'), dataIndex: 'name' },
            { title: t('auto.aiTask.question'), dataIndex: 'description', ellipsis: true },
            {
              title: t('common.actions'),
              width: 110,
              render: (_, r) => (
                <Button size="small" type="link" loading={applyTemplate.isPending} onClick={() => applyTemplate.mutate(r.id)}>
                  {t('auto.aiTask.applyTemplate')}
                </Button>
              ),
            },
          ]}
        />
      </Modal>
      <Modal
        open={commandOpen}
        title={t('auto.aiTask.commandTitle')}
        onCancel={() => { setCommandOpen(false); setCommandPreview(null); setCommandText(''); }}
        okText={t('common.confirm')}
        cancelText={t('common.cancel')}
        confirmLoading={command.isPending}
        onOk={() => command.mutate({ text: commandText, confirm: true })}
        width={520}
        destroyOnHidden
      >
        <Alert type="info" showIcon style={{ marginBottom: 12, fontSize: 12.5 }} message={t('auto.aiTask.commandTip')} />
        <Input.TextArea
          rows={2}
          value={commandText}
          maxLength={500}
          onChange={(e) => setCommandText(e.target.value)}
          placeholder={t('auto.aiTask.commandTip')}
        />
        <Space style={{ marginTop: 10 }}>
          <Button size="small" disabled={!commandText.trim()} onClick={() => command.mutate({ text: commandText, confirm: false })}>
            {t('auto.dryRun')}
          </Button>
        </Space>
        {commandPreview && (
          <Alert
            style={{ marginTop: 12 }}
            type="warning"
            showIcon
            message={t('auto.aiTask.commandPreview', { intent: String(commandPreview.intent ?? 'UNKNOWN') })}
            description={
              <div style={{ fontSize: 12 }}>
                <div>{t('auto.aiTask.name')}: {String(commandPreview.targetTaskName ?? '—')}</div>
                {Boolean(commandPreview.timeOfDay) && <div>{t('auto.aiTask.timeOfDay')}: {String(commandPreview.timeOfDay)}</div>}
                <div>{String(commandPreview.note ?? '')}</div>
              </div>
            }
          />
        )}
      </Modal>
    </div>
  );
}

export function AutomationPage() {
  const { t } = useI18n();
  const { me, can, canAny } = usePermissions();
  const canView = can(PERMISSIONS.AUTOMATION_VIEW);
  const canManage = can(PERMISSIONS.AUTOMATION_MANAGE);
  const canAiTask = can(PERMISSIONS.AI_ASSISTANT_USE);
  const canManageOthers = canAny(PERMISSIONS.AUTOMATION_MANAGE, PERMISSIONS.SYSTEM_JOB_MANAGE);
  const canConfigurePolicy = canManage && can(PERMISSIONS.INVENTORY_STOCK_VIEW)
    && can(PERMISSIONS.MASTERDATA_MATERIAL_VIEW) && can(PERMISSIONS.MASTERDATA_SUPPLIER_VIEW);
  if (me.isLoading) return null;
  if (!canView && !canAiTask) return <Result status="403" title={t('auto.noPermission')} />;

  const tabs = [
    ...(canView ? [
      { key: 'rules', label: t('auto.tab.rules'), children: <RulesTab canManage={canManage} /> },
      { key: 'runs', label: t('auto.tab.runs'), children: <RunsTab /> },
      { key: 'replenish', label: t('auto.tab.replenish'), children: <ReplenishTab canManage={canManage} canConfigure={canConfigurePolicy} /> },
    ] : []),
    ...(canAiTask ? [{
      key: 'ai-tasks',
      label: <span><ScheduleOutlined /> {t('auto.tab.aiTask')}</span>,
      children: <AiTasksTab canManageOthers={canManageOthers} currentUserId={me.data?.user.userId ?? ''} />,
    }] : []),
  ];

  return (
    <div>
      <div className="nx-heading" style={{ alignItems: 'flex-end' }}>
        <div>
          <Title level={4} style={{ margin: 0, fontWeight: 700 }}>
            <ThunderboltOutlined /> {t('auto.title')}
          </Title>
          <Text type="secondary">
            {t('auto.subtitle')}
          </Text>
        </div>
      </div>
      <Card size="small">
        <Tabs className="nx-subtabs" defaultActiveKey={canView ? 'rules' : 'ai-tasks'} items={tabs} />
      </Card>
    </div>
  );
}

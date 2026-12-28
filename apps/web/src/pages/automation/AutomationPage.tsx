import { useI18n } from '../../i18n';
import { PlusOutlined, ThunderboltOutlined } from '@ant-design/icons';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Alert, App, Button, Card, Empty, Form, Input, Modal, Popconfirm, Result, Select, Space, Switch, Table, Tabs, Tag, Typography,
} from 'antd';
import { useState } from 'react';
import {
  AUTOMATION_ACTIONS, AUTOMATION_TRIGGERS, PERMISSIONS,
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

type Translate = (key: string, params?: Record<string, string | number>) => string;

const RUN_TONE: Record<string, string> = {
  SUCCESS: 'success',
  SKIPPED: 'info',
  FAILED: 'danger',
};
const TRIGGER_CODES = new Set<string>([...AUTOMATION_TRIGGERS, 'REORDER_POINT']);
const ACTION_CODES = new Set<string>([...AUTOMATION_ACTIONS, 'CREATE_DRAFT_PO']);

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
                disabled: a === 'AUTO_INVOICE' && !isOrderTrigger(triggerType),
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
  const rules = useQuery({ queryKey: ['automation', 'rules'], queryFn: automationApi.rules });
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
    return parts.length ? t('auto.condAmount', { parts: parts.join(t('auto.condAnd')) }) : t('auto.condNone');
  };

  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12, flexWrap: 'wrap', gap: 8 }}>
        <Text type="secondary">
          {t('auto.rulesHint')}
        </Text>
        {canManage && (
          <Button type="primary" icon={<PlusOutlined />} onClick={() => setEditing(null)}>
            {t('auto.newRule')}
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
    </div>
  );
}

function RunsTab() {
  const { t } = useI18n();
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
          placeholder={t('auto.allTypes')}
          style={{ width: 150 }}
          value={kind}
          onChange={(v) => { setPage(1); setKind(v); }}
          options={[
            { value: 'RULE', label: t('auto.typeRule') },
            { value: 'REPLENISH', label: t('auto.typeReplenish') },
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

export function AutomationPage() {
  const { t } = useI18n();
  const { me, can } = usePermissions();
  const canView = can(PERMISSIONS.AUTOMATION_VIEW);
  const canManage = can(PERMISSIONS.AUTOMATION_MANAGE);
  const canConfigurePolicy = canManage && can(PERMISSIONS.INVENTORY_STOCK_VIEW)
    && can(PERMISSIONS.MASTERDATA_MATERIAL_VIEW) && can(PERMISSIONS.MASTERDATA_SUPPLIER_VIEW);
  if (me.isLoading) return null;
  if (!canView) return <Result status="403" title={t('auto.noPermission')} />;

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
        <Tabs className="nx-subtabs"
          items={[
            { key: 'rules', label: t('auto.tab.rules'), children: <RulesTab canManage={canManage} /> },
            { key: 'runs', label: t('auto.tab.runs'), children: <RunsTab /> },
            { key: 'replenish', label: t('auto.tab.replenish'), children: <ReplenishTab canManage={canManage} canConfigure={canConfigurePolicy} /> },
          ]}
        />
      </Card>
    </div>
  );
}

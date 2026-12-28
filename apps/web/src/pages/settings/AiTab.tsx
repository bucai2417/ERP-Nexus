import { useI18n } from '../../i18n';
import { DownOutlined, EditOutlined, RobotOutlined, SearchOutlined } from '@ant-design/icons';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  App, Alert, Button, Card, Dropdown, Empty, Form, Input, InputNumber, Popconfirm, Select, Space, Switch, Table, Tabs, Tag, Typography,
} from 'antd';
import { useEffect, useMemo, useState } from 'react';
import { aiApi, ApiError, type AgentCatalogTool, type AiPromptKey, type AiPromptTemplate } from '../../services/api';
import { AiModelsPanel } from './AiModelsPanel';
import { EmbeddingModelsPanel } from './EmbeddingModelsPanel';
import { RagKnowledgePanel } from './RagKnowledgePanel';
import { AiUsagePanel } from './AiUsagePanel';
import { AiFeedbackPanel } from './AiFeedbackPanel';
import { AiLibraryPanel } from './AiLibraryPanel';
import { AiAuditPanel } from './AiAuditPanel';

const { Text } = Typography;

type PolicyStatusFilter = 'all' | 'enabled' | 'disabled' | 'confirm';

function ToolPolicyCard({ onChanged }: { onChanged: () => Promise<void> }) {
  const { message } = App.useApp();
  const { t } = useI18n();
  const configQuery = useQuery({ queryKey: ['ai', 'config'], queryFn: aiApi.config });
  const toolsQuery = useQuery({ queryKey: ['ai', 'tools'], queryFn: aiApi.tools });
  const policyMap = useMemo(
    () => new Map((configQuery.data?.policies ?? []).map(p => [p.toolName, p])),
    [configQuery.data?.policies],
  );
  const tools: AgentCatalogTool[] = toolsQuery.data?.tools ?? [];
  const [keyword, setKeyword] = useState('');
  const [sourceFilter, setSourceFilter] = useState<'all' | 'explicit' | 'openapi'>('all');
  const [riskFilter, setRiskFilter] = useState<'all' | 'safe' | 'write' | 'danger'>('all');
  const [statusFilter, setStatusFilter] = useState<PolicyStatusFilter>('all');
  const [selectedKeys, setSelectedKeys] = useState<string[]>([]);

  const stats = useMemo(() => {
    let enabled = 0;
    let disabled = 0;
    let confirm = 0;
    let custom = 0;
    for (const row of tools) {
      const policy = policyMap.get(row.name);
      const state = { enabled: policy?.enabled ?? row.enabled, requireConfirm: policy?.requireConfirm ?? row.requireConfirm };
      if (state.enabled) enabled += 1; else disabled += 1;
      if (state.requireConfirm) confirm += 1;
      if (policy) custom += 1;
    }
    return { enabled, disabled, confirm, custom };
  }, [tools, policyMap]);

  const filteredTools = useMemo(() => {
    const kw = keyword.trim().toLowerCase();
    return tools.filter((row) => {
      const policy = policyMap.get(row.name);
      const enabled = policy?.enabled ?? row.enabled;
      const requireConfirm = policy?.requireConfirm ?? row.requireConfirm;
      if (sourceFilter !== 'all' && row.source !== sourceFilter) return false;
      if (riskFilter !== 'all' && row.risk !== riskFilter) return false;
      if (statusFilter === 'enabled' && !enabled) return false;
      if (statusFilter === 'disabled' && enabled) return false;
      if (statusFilter === 'confirm' && !requireConfirm) return false;
      if (!kw) return true;
      const permissions = [...row.requiredPermissions, ...(row.requiredAnyPermissions ?? [])];
      return row.name.toLowerCase().includes(kw)
        || row.title.toLowerCase().includes(kw)
        || row.description.toLowerCase().includes(kw)
        || permissions.some(code => code.toLowerCase().includes(kw));
    });
  }, [tools, policyMap, keyword, sourceFilter, riskFilter, statusFilter]);

  const togglePolicy = useMutation({
    mutationFn: (body: { toolName: string; enabled?: boolean; requireConfirm?: boolean }) => aiApi.updatePolicy(body),
    onSuccess: onChanged,
    onError: (err) => message.error(err instanceof ApiError ? err.message : t('ai.config.failed')),
  });

  const batchUpdate = useMutation({
    mutationFn: (body: { toolNames: string[]; enabled?: boolean; requireConfirm?: boolean }) => aiApi.updatePolicies(body),
    onSuccess: async (res) => {
      message.success(t('ai.config.policyBatchSaved', { count: res.updated }));
      setSelectedKeys([]);
      await onChanged();
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : t('ai.config.failed')),
  });

  const resetPolicy = useMutation({
    mutationFn: (toolNames?: string[]) => aiApi.resetPolicies(toolNames?.length ? { toolNames } : {}),
    onSuccess: async (res) => {
      message.success(t('ai.config.policyResetDone', { count: res.reset }));
      setSelectedKeys([]);
      await onChanged();
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : t('ai.config.failed')),
  });

  const batchBusy = batchUpdate.isPending || resetPolicy.isPending;
  const batchMenu = {
    items: [
      { key: 'enable', label: t('ai.config.toolBatchEnable'), disabled: !selectedKeys.length },
      { key: 'disable', label: t('ai.config.toolBatchDisable'), disabled: !selectedKeys.length },
      { key: 'confirm', label: t('ai.config.toolBatchConfirm'), disabled: !selectedKeys.length },
      { key: 'unconfirm', label: t('ai.config.toolBatchUnconfirm'), disabled: !selectedKeys.length },
      { type: 'divider' as const },
      { key: 'reset', label: t('ai.config.toolBatchReset'), disabled: !selectedKeys.length, danger: true },
    ],
    onClick: ({ key }: { key: string }) => {
      if (!selectedKeys.length) return;
      if (key === 'reset') resetPolicy.mutate(selectedKeys);
      else if (key === 'enable') batchUpdate.mutate({ toolNames: selectedKeys, enabled: true });
      else if (key === 'disable') batchUpdate.mutate({ toolNames: selectedKeys, enabled: false });
      else if (key === 'confirm') batchUpdate.mutate({ toolNames: selectedKeys, requireConfirm: true });
      else if (key === 'unconfirm') batchUpdate.mutate({ toolNames: selectedKeys, requireConfirm: false });
    },
  };

  return (
    <Card size="small" title={<Space><RobotOutlined />{t('ai.config.tools')}<Tag bordered={false} color="geekblue">{tools.length}</Tag></Space>}>
      <Space size={[6, 6]} wrap style={{ marginBottom: 10 }}>
        <Tag bordered={false} color="green" style={{ margin: 0 }}>{t('ai.config.toolStatEnabled')}: {stats.enabled}</Tag>
        <Tag bordered={false} color="orange" style={{ margin: 0 }}>{t('ai.config.toolStatConfirm')}: {stats.confirm}</Tag>
        <Tag bordered={false} style={{ margin: 0 }}>{t('ai.config.toolStatDisabled')}: {stats.disabled}</Tag>
        <Tag bordered={false} color="blue" style={{ margin: 0 }}>{t('ai.config.toolStatCustom')}: {stats.custom}</Tag>
      </Space>
      <div className="nx-page-toolbar" style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', marginBottom: 10 }}>
        <Input
          allowClear
          size="small"
          prefix={<SearchOutlined style={{ color: '#94A3B8' }} />}
          placeholder={t('ai.config.toolSearchPlaceholder')}
          value={keyword}
          onChange={(e) => { setKeyword(e.target.value); setSelectedKeys([]); }}
          style={{ width: 220 }}
        />
        <Select
          size="small"
          value={sourceFilter}
          style={{ width: 118 }}
          onChange={(value) => { setSourceFilter(value); setSelectedKeys([]); }}
          options={[
            { value: 'all', label: `${t('ai.config.toolFilterSource')}: ${t('ai.config.filterAll')}` },
            { value: 'openapi', label: 'openapi' },
            { value: 'explicit', label: 'explicit' },
          ]}
        />
        <Select
          size="small"
          value={riskFilter}
          style={{ width: 112 }}
          onChange={(value) => { setRiskFilter(value); setSelectedKeys([]); }}
          options={[
            { value: 'all', label: `${t('ai.config.toolFilterRisk')}: ${t('ai.config.filterAll')}` },
            { value: 'safe', label: 'safe' },
            { value: 'write', label: 'write' },
            { value: 'danger', label: 'danger' },
          ]}
        />
        <Select
          size="small"
          value={statusFilter}
          style={{ width: 136 }}
          onChange={(value) => { setStatusFilter(value); setSelectedKeys([]); }}
          options={[
            { value: 'all', label: `${t('ai.config.toolFilterStatus')}: ${t('ai.config.filterAll')}` },
            { value: 'enabled', label: t('ai.config.toolStatusEnabled') },
            { value: 'disabled', label: t('ai.config.toolStatusDisabled') },
            { value: 'confirm', label: t('ai.config.toolStatusConfirm') },
          ]}
        />
        <Dropdown menu={batchMenu} disabled={!selectedKeys.length || batchBusy}>
          <Button size="small" loading={batchBusy}>
            {t('ai.config.toolBatch')} <DownOutlined />
          </Button>
        </Dropdown>
        <Popconfirm
          title={t('ai.config.toolResetAllConfirm')}
          okText={t('common.confirm')}
          cancelText={t('common.cancel')}
          onConfirm={() => resetPolicy.mutate(undefined)}
        >
          <Button size="small" danger disabled={!stats.custom || batchBusy}>{t('ai.config.toolResetAll')}</Button>
        </Popconfirm>
        {selectedKeys.length > 0 && (
          <Text type="secondary" style={{ fontSize: 12 }}>
            {t('ai.config.toolSelected', { count: selectedKeys.length })}
          </Text>
        )}
      </div>
      <Table<AgentCatalogTool>
        rowKey="name"
        size="small"
        scroll={{ x: 900 }}
        dataSource={filteredTools}
        pagination={{ pageSize: 10, showSizeChanger: false }}
        rowSelection={{
          selectedRowKeys: selectedKeys,
          onChange: (keys) => setSelectedKeys(keys.map(String)),
        }}
        locale={{ emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={t('ai.config.toolEmpty')} /> }}
        expandable={{ expandedRowRender: (row) => (
          <div style={{ fontSize: 12, color: '#64748B' }}>
            <div>{row.description}</div>
            <div style={{ marginTop: 4 }}>{t('ai.config.toolConfirm')}: {row.needsConfirm ? t('ai.config.on') : t('ai.config.off')}</div>
          </div>
        ) }}
        columns={[
          { title: t('ai.config.toolName'), dataIndex: 'title', width: 240, render: (v: string, row) => {
            const customized = policyMap.has(row.name);
            return (
              <div>
                <div style={{ fontWeight: 600 }}>
                  {v}
                  {customized && (
                    <Tag bordered={false} color="blue" style={{ marginInlineStart: 6, fontSize: 10 }}>{t('ai.config.toolCustomTag')}</Tag>
                  )}
                </div>
                <Text type="secondary" style={{ fontSize: 11 }}>{row.name}</Text>
              </div>
            );
          } },
          { title: t('ai.config.toolSource'), dataIndex: 'source', width: 100, render: (v: string) => (
            <Tag bordered={false} color={v === 'openapi' ? 'blue' : 'green'}>{v}</Tag>
          ) },
          { title: t('ai.config.toolRisk'), dataIndex: 'risk', width: 90, render: (v: string) => (
            <Tag bordered={false} color={v === 'safe' ? 'green' : v === 'write' ? 'orange' : 'red'}>{v}</Tag>
          ) },
          { title: t('ai.config.toolPermissions'), key: 'permissions', render: (_, row) => {
            const parts = [
              ...row.requiredPermissions,
              ...(row.requiredAnyPermissions?.length ? [row.requiredAnyPermissions.join(' / ')] : []),
            ];
            return parts.join(', ') || '—';
          } },
          { title: t('ai.config.toolEnabled'), key: 'enabled', width: 90, render: (_, row) => {
            const policy = policyMap.get(row.name);
            return (
              <Switch
                size="small"
                checked={policy?.enabled ?? row.enabled}
                loading={togglePolicy.isPending && togglePolicy.variables?.toolName === row.name && togglePolicy.variables.enabled !== undefined}
                onChange={(enabled) => togglePolicy.mutate({ toolName: row.name, enabled })}
              />
            );
          } },
          { title: t('ai.config.toolConfirm'), key: 'confirm', width: 90, render: (_, row) => {
            const policy = policyMap.get(row.name);
            return (
              <Switch
                size="small"
                checked={policy?.requireConfirm ?? row.requireConfirm}
                loading={togglePolicy.isPending && togglePolicy.variables?.toolName === row.name && togglePolicy.variables.requireConfirm !== undefined}
                onChange={(requireConfirm) => togglePolicy.mutate({ toolName: row.name, requireConfirm })}
              />
            );
          } },
          { title: t('common.actions'), key: 'actions', width: 80, render: (_, row) => {
            const customized = policyMap.has(row.name);
            return (
              <Popconfirm
                title={t('ai.config.toolResetConfirm')}
                okText={t('common.confirm')}
                cancelText={t('common.cancel')}
                disabled={!customized}
                onConfirm={() => resetPolicy.mutate([row.name])}
              >
                <Button
                  size="small"
                  type="link"
                  disabled={!customized}
                  loading={resetPolicy.isPending && resetPolicy.variables?.[0] === row.name}
                >
                  {t('ai.config.toolResetRow')}
                </Button>
              </Popconfirm>
            );
          } },
        ]}
      />
    </Card>
  );
}

const AGENT_DEFAULTS = {
  systemPrompt: null,
  maxSteps: 0,
  dailyTokenLimit: 200000,
  defaultRagMode: 'auto',
  defaultOutputStyle: 'concise',
  defaultStreaming: true,
  defaultMaxRetries: 2,
};

function AgentSettingsCard({ agent, onSaved }: {
  agent: Awaited<ReturnType<typeof aiApi.config>>['agent'] | undefined;
  onSaved: () => Promise<void>;
}) {
  const { message } = App.useApp();
  const { t } = useI18n();
  const [form] = Form.useForm();

  useEffect(() => {
    if (agent) form.setFieldsValue(agent);
  }, [agent, form]);

  const save = useMutation({
    mutationFn: (values: Record<string, unknown>) => aiApi.updateAgent(values),
    onSuccess: async () => {
      message.success(t('ai.config.saved'));
      await onSaved();
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : t('ai.config.failed')),
  });

  const reset = useMutation({
    mutationFn: () => aiApi.updateAgent(AGENT_DEFAULTS),
    onSuccess: async () => {
      message.success(t('ai.config.agentResetDone'));
      form.setFieldsValue(AGENT_DEFAULTS);
      await onSaved();
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : t('ai.config.failed')),
  });

  return (
    <Card size="small" title={t('ai.config.agent')} extra={<Text type="secondary" style={{ fontSize: 12 }}>{t('ai.config.tabAgentHint')}</Text>}>
      <Form form={form} layout="vertical" onFinish={(v) => save.mutate(v)}>
        <Form.Item label={t('ai.config.systemPrompt')} name="systemPrompt">
          <Input.TextArea rows={3} maxLength={4000} placeholder={t('ai.config.systemPromptPlaceholder')} />
        </Form.Item>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 12 }}>
          <Form.Item label={t('ai.config.maxSteps')} name="maxSteps" extra={t('ai.agent.stepsHint')}>
            <InputNumber min={0} max={200} precision={0} style={{ width: '100%' }} />
          </Form.Item>
          <Form.Item label={t('ai.config.dailyLimit')} name="dailyTokenLimit">
            <InputNumber min={1000} max={5000000} step={10000} style={{ width: '100%' }} />
          </Form.Item>
        </div>
        <div style={{ marginBottom: 14 }}>
          <div style={{ fontWeight: 600, marginBottom: 4 }}>{t('ai.config.agentDefaults')}</div>
          <Text type="secondary" style={{ display: 'block', marginBottom: 10 }}>{t('ai.config.agentDefaultsHint')}</Text>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 12 }}>
            <Form.Item label={t('ai.config.defaultRagMode')} name="defaultRagMode">
              <Select
                options={[
                  { value: 'off', label: t('ai.chat.ragMode.off') },
                  { value: 'auto', label: t('ai.chat.ragMode.auto') },
                  { value: 'force', label: t('ai.chat.ragMode.force') },
                ]}
              />
            </Form.Item>
            <Form.Item label={t('ai.config.defaultOutputStyle')} name="defaultOutputStyle">
              <Select
                options={[
                  { value: 'concise', label: t('ai.chat.style.concise') },
                  { value: 'standard', label: t('ai.chat.style.standard') },
                  { value: 'detailed', label: t('ai.chat.style.detailed') },
                ]}
              />
            </Form.Item>
            <Form.Item label={t('ai.config.defaultMaxRetries')} name="defaultMaxRetries">
              <Select
                options={[0, 1, 2, 3, 4, 5].map(n => ({ value: n, label: t('ai.chat.retryCountOption', { n }) }))}
              />
            </Form.Item>
            <Form.Item label={t('ai.config.defaultStreaming')} name="defaultStreaming" valuePropName="checked">
              <Switch />
            </Form.Item>
          </div>
        </div>
        <Text type="secondary" style={{ display: 'block', marginBottom: 10 }}>{t('ai.config.autoApproveMoved')}</Text>
        <Text type="secondary" style={{ display: 'block', marginBottom: 10 }}>{t('ai.config.guardNote')}</Text>
        <Space>
          <Button type="primary" htmlType="submit" loading={save.isPending}>{t('common.save')}</Button>
          <Popconfirm
            title={t('ai.config.agentResetConfirm')}
            okText={t('common.confirm')}
            cancelText={t('common.cancel')}
            onConfirm={() => reset.mutate()}
          >
            <Button loading={reset.isPending}>{t('ai.config.agentReset')}</Button>
          </Popconfirm>
        </Space>
      </Form>
    </Card>
  );
}

const PROMPT_LABEL_KEYS: Record<AiPromptKey, string> = {
  'assistant.system': 'ai.config.prompt.system',
  'assistant.knowledge': 'ai.config.prompt.knowledge',
  'assistant.agent': 'ai.config.prompt.agent',
};

function PromptTemplatesCard({ prompts, safetyFooter, onSaved }: {
  prompts: AiPromptTemplate[];
  safetyFooter: string;
  onSaved: () => Promise<void>;
}) {
  const { message } = App.useApp();
  const { t } = useI18n();
  const [drafts, setDrafts] = useState<Record<string, string>>({});

  useEffect(() => {
    const next: Record<string, string> = {};
    for (const item of prompts) next[item.key] = item.value;
    setDrafts(next);
  }, [prompts]);

  const save = useMutation({
    mutationFn: (key: AiPromptKey) => aiApi.updatePrompt({ key, value: drafts[key] ?? '' }),
    onSuccess: async (res) => {
      message.success(t('ai.config.saved'));
      setDrafts(prev => ({ ...prev, [res.key]: res.value }));
      await onSaved();
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : t('ai.config.failed')),
  });

  const reset = useMutation({
    mutationFn: (key: AiPromptKey) => aiApi.updatePrompt({ key, value: null }),
    onSuccess: async (res) => {
      message.success(t('ai.config.promptResetDone'));
      setDrafts(prev => ({ ...prev, [res.key]: res.value }));
      await onSaved();
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : t('ai.config.failed')),
  });

  const resetAll = useMutation({
    mutationFn: async () => {
      const customized = prompts.filter(item => item.customized);
      return Promise.all(customized.map(item => aiApi.updatePrompt({ key: item.key, value: null })));
    },
    onSuccess: async (results) => {
      message.success(t('ai.config.promptResetAllDone'));
      setDrafts((prev) => {
        const next = { ...prev };
        for (const res of results) next[res.key] = res.value;
        return next;
      });
      await onSaved();
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : t('ai.config.failed')),
  });

  const hasCustomized = prompts.some(item => item.customized);

  return (
    <Card
      size="small"
      title={<Space><EditOutlined />{t('ai.config.prompts')}</Space>}
      extra={(
        <Space size={8} wrap>
          <Text type="secondary" style={{ fontSize: 12 }}>{t('ai.config.promptsHint')}</Text>
          {hasCustomized && (
            <Popconfirm
              title={t('ai.config.promptResetAllConfirm')}
              okText={t('common.confirm')}
              cancelText={t('common.cancel')}
              onConfirm={() => resetAll.mutate()}
            >
              <Button size="small" loading={resetAll.isPending}>{t('ai.config.promptResetAll')}</Button>
            </Popconfirm>
          )}
        </Space>
      )}
    >
      {prompts.map((item) => {
        const draft = drafts[item.key] ?? item.value;
        const dirty = draft !== item.value;
        return (
          <div key={item.key} style={{ marginBottom: 18 }}>
            <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 8, marginBottom: 6 }}>
              <span style={{ fontWeight: 600 }}>{t(PROMPT_LABEL_KEYS[item.key])}</span>
              <Text type="secondary" style={{ fontSize: 11 }}>{item.key}</Text>
              {item.customized && <Tag bordered={false} color="blue" style={{ margin: 0 }}>{t('ai.config.promptCustomized')}</Tag>}
              {item.placeholders.length > 0 && (
                <Text type="secondary" style={{ fontSize: 11 }}>
                  {t('ai.config.promptPlaceholders')}: {item.placeholders.join('、')}
                </Text>
              )}
            </div>
            <Input.TextArea
              rows={item.key === 'assistant.agent' ? 5 : 8}
              maxLength={8000}
              showCount
              value={draft}
              onChange={(e) => setDrafts(prev => ({ ...prev, [item.key]: e.target.value }))}
            />
            <Space style={{ marginTop: 6 }}>
              <Button
                size="small"
                type="primary"
                loading={save.isPending && save.variables === item.key}
                disabled={!dirty || !draft.trim()}
                onClick={() => save.mutate(item.key)}
              >
                {t('common.save')}
              </Button>
              <Button
                size="small"
                loading={reset.isPending && reset.variables === item.key}
                disabled={!item.customized}
                onClick={() => reset.mutate(item.key)}
              >
                {t('ai.config.promptReset')}
              </Button>
            </Space>
          </div>
        );
      })}
      <div>
        <div style={{ fontWeight: 600, marginBottom: 4 }}>{t('ai.config.safetyFooter')}</div>
        <pre style={{
          whiteSpace: 'pre-wrap', margin: 0, fontSize: 12, color: '#475569', background: '#F8FAFC',
          border: '1px solid #E2E8F0', borderRadius: 8, padding: 10,
        }}>
          {safetyFooter}
        </pre>
        <Text type="secondary" style={{ fontSize: 12 }}>{t('ai.config.safetyFooterHint')}</Text>
      </div>
    </Card>
  );
}

export function AiTab() {
  const { t } = useI18n();
  const qc = useQueryClient();
  const configQuery = useQuery({ queryKey: ['ai', 'config'], queryFn: aiApi.config });
  const [activeKey, setActiveKey] = useState('models');

  const invalidate = async () => {
    await Promise.all([
      qc.invalidateQueries({ queryKey: ['ai', 'config'] }),
      qc.invalidateQueries({ queryKey: ['ai', 'tools'] }),
      qc.invalidateQueries({ queryKey: ['ai', 'capabilities'] }),
      qc.invalidateQueries({ queryKey: ['ai', 'usage'] }),
    ]);
  };

  const view = configQuery.data;

  return (
    <div className="nx-subtabs-wrap">
      <Alert type="info" showIcon message={t('ai.config.apiGuide')} />
      {view?.catalog?.ready ? (
        <Alert type="success" showIcon message={t('ai.config.catalogReady', {
          providers: view.catalog.providers, models: view.catalog.models, model: view.catalog.defaultModel ?? '—',
        })} />
      ) : view?.modelReady ? (
        <Alert type="success" showIcon message={t('ai.config.modelReady')} />
      ) : view ? (
        <Alert type="warning" showIcon message={t('ai.config.blockers', {
          items: (view.blockers.length ? view.blockers : ['MODEL_CATALOG']).map((b) => t(`ai.config.blocker.${b}`)).join('；'),
        })} />
      ) : null}
      <Tabs
        className="nx-subtabs"
        activeKey={activeKey}
        onChange={setActiveKey}
        items={[
          { key: 'models', label: t('ai.config.tabModels'), children: <AiModelsPanel /> },
          { key: 'embeddings', label: t('ai.config.tabEmbeddings'), children: <EmbeddingModelsPanel /> },
          { key: 'knowledge', label: t('ai.config.tabKnowledge'), children: <RagKnowledgePanel /> },
          { key: 'tools', label: t('ai.config.tabTools'), children: <ToolPolicyCard onChanged={invalidate} /> },
          {
            key: 'agent',
            label: t('ai.config.tabAgent'),
            children: <AgentSettingsCard agent={view?.agent} onSaved={invalidate} />,
          },
          {
            key: 'prompts',
            label: t('ai.config.tabPrompts'),
            children: <PromptTemplatesCard prompts={view?.prompts ?? []} safetyFooter={view?.safetyFooter ?? ''} onSaved={invalidate} />,
          },
          { key: 'usage', label: t('ai.config.tabUsage'), children: <AiUsagePanel onOpenAgent={() => setActiveKey('agent')} /> },
          { key: 'feedback', label: t('ai.config.tabFeedback'), children: <AiFeedbackPanel /> },
          { key: 'library', label: t('ai.config.tabLibrary'), children: <AiLibraryPanel /> },
          { key: 'audit', label: t('ai.config.tabAudit'), children: <AiAuditPanel /> },
        ]}
      />
    </div>
  );
}

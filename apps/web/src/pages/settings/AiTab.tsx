import { useI18n } from '../../i18n';
import { RobotOutlined } from '@ant-design/icons';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { App, Alert, Button, Card, Form, Input, InputNumber, Modal, Popconfirm, Space, Switch, Table, Tag, Typography } from 'antd';
import { useEffect, useState } from 'react';
import { PERMISSIONS } from '@nexus/shared';
import { aiApi, ApiError, authApi, type AgentCatalogTool } from '../../services/api';

const { Title, Text } = Typography;

export function AiTab() {
  const { message } = App.useApp();
  const { t } = useI18n();
  const qc = useQueryClient();
  const me = useQuery({ queryKey: ['me'], queryFn: authApi.me, retry: false });
  const canUseModel = Boolean(me.data?.user.permissions?.includes(PERMISSIONS.AI_MODEL_USE));
  const configQuery = useQuery({ queryKey: ['ai', 'config'], queryFn: aiApi.config });
  const toolsQuery = useQuery({ queryKey: ['ai', 'tools'], queryFn: aiApi.tools });
  const docsQuery = useQuery({ queryKey: ['ai', 'knowledge'], queryFn: () => aiApi.knowledgeDocs({ page: 1, size: 50 }) });
  const [providerForm] = Form.useForm();
  const [agentForm] = Form.useForm();
  const [docForm] = Form.useForm();
  const [docOpen, setDocOpen] = useState(false);
  const [editingDoc, setEditingDoc] = useState<string | null>(null);
  const [apiKey, setApiKey] = useState('');
  const [knowledgeQuery, setKnowledgeQuery] = useState('');
  const [knowledgeHits, setKnowledgeHits] = useState<Awaited<ReturnType<typeof aiApi.searchKnowledge>> | null>(null);

  useEffect(() => {
    if (configQuery.data) {
      providerForm.setFieldsValue({
        baseUrl: configQuery.data.provider.baseUrl,
        model: configQuery.data.provider.model,
        temperature: configQuery.data.provider.temperature,
        maxTokens: configQuery.data.provider.maxTokens,
        enabled: configQuery.data.provider.enabled,
      });
      agentForm.setFieldsValue(configQuery.data.agent);
    }
  }, [configQuery.data, providerForm, agentForm]);

  const invalidate = async () => {
    await Promise.all([
      qc.invalidateQueries({ queryKey: ['ai', 'config'] }),
      qc.invalidateQueries({ queryKey: ['ai', 'tools'] }),
      qc.invalidateQueries({ queryKey: ['ai', 'capabilities'] }),
      qc.invalidateQueries({ queryKey: ['ai', 'knowledge'] }),
    ]);
  };

  const saveProvider = useMutation({
    mutationFn: (values: Record<string, unknown>) =>
      aiApi.updateProvider({ ...values, ...(apiKey.trim() ? { apiKey: apiKey.trim() } : {}) }),
    onSuccess: async () => {
      message.success(t('ai.config.saved'));
      setApiKey('');
      await invalidate();
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : t('ai.config.failed')),
  });

  const saveAgent = useMutation({
    mutationFn: (values: Record<string, unknown>) => aiApi.updateAgent(values),
    onSuccess: async () => {
      message.success(t('ai.config.saved'));
      await invalidate();
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : t('ai.config.failed')),
  });

  const test = useMutation({
    mutationFn: () => aiApi.testProvider(),
    onSuccess: (r) => r.ok ? message.success(t('ai.config.testOk')) : message.warning(`${t('ai.config.testFailed')}: ${r.status}`),
    onError: (err) => message.error(err instanceof ApiError ? err.message : t('ai.config.testFailed')),
  });

  const togglePolicy = useMutation({
    mutationFn: (body: { toolName: string; enabled?: boolean; requireConfirm?: boolean }) => aiApi.updatePolicy(body),
    onSuccess: invalidate,
    onError: (err) => message.error(err instanceof ApiError ? err.message : t('ai.config.failed')),
  });

  const saveDoc = useMutation({
    mutationFn: (values: Record<string, unknown>) => editingDoc
      ? aiApi.updateKnowledgeDoc(editingDoc, values)
      : aiApi.createKnowledgeDoc(values as { title: string; category: string; content: string; enabled?: boolean }),
    onSuccess: async () => {
      message.success(t('ai.config.saved'));
      setDocOpen(false);
      setEditingDoc(null);
      docForm.resetFields();
      await invalidate();
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : t('ai.config.failed')),
  });

  const removeDoc = useMutation({
    mutationFn: (id: string) => aiApi.deleteKnowledgeDoc(id),
    onSuccess: async () => {
      message.success(t('ai.config.knowledgeDeleted'));
      await invalidate();
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : t('ai.config.failed')),
  });

  const openDoc = (row?: { id: string; title: string; category: string; enabled: boolean }) => {
    setEditingDoc(row?.id ?? null);
    docForm.setFieldsValue(row ? { title: row.title, category: row.category, enabled: row.enabled } : { category: 'general', enabled: true });
    setDocOpen(true);
  };

  const view = configQuery.data;
  const policyMap = new Map((view?.policies ?? []).map(p => [p.toolName, p]));
  const tools: AgentCatalogTool[] = toolsQuery.data?.tools ?? [];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div>
        <Title level={5} style={{ marginTop: 0, marginBottom: 4 }}>{t('ai.config.title')}</Title>
        <Text type="secondary">{t('ai.config.desc')}</Text>
      </div>
      <Alert type="info" showIcon message={t('ai.config.apiGuide')} />
      {view?.modelReady ? (
        <Alert type="success" showIcon message={t('ai.config.modelReady')} />
      ) : (
        <Alert type="warning" showIcon message={t('ai.config.blockers', { items: (view?.blockers ?? ['NEXUS_AI_TENANTS']).map((b) => t(`ai.config.blocker.${b}`)).join('；') })} />
      )}
      {canUseModel && !view?.tenantWhitelisted && (
        <Alert type="warning" showIcon message={t('ai.config.tenantOff')} />
      )}
      <Card size="small" title={t('ai.config.provider')} extra={
        <Button size="small" loading={test.isPending} onClick={() => test.mutate()}>{t('ai.config.test')}</Button>
      }>
        <Form form={providerForm} layout="vertical" onFinish={(v) => saveProvider.mutate(v)}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 12 }}>
            <Form.Item label={t('ai.config.baseUrl')} name="baseUrl" rules={[{ required: true }]}>
              <Input placeholder="https://api.openai.com/v1" />
            </Form.Item>
            <Form.Item label={t('ai.config.model')} name="model" rules={[{ required: true }]}>
              <Input placeholder="gpt-4o-mini" />
            </Form.Item>
            <Form.Item label={t('ai.config.temperature')} name="temperature">
              <Input placeholder="0" />
            </Form.Item>
            <Form.Item label={t('ai.config.maxTokens')} name="maxTokens">
              <InputNumber min={100} max={16000} style={{ width: '100%' }} />
            </Form.Item>
          </div>
          <Form.Item label={t('ai.config.apiKey')} extra={
            view?.provider.hasSecrets ? <Text type="secondary">{t('ai.config.keyConfigured')}: {view.provider.configuredSecrets.join(', ')}</Text> : undefined
          }>
            <Input.Password value={apiKey} onChange={(e) => setApiKey(e.target.value)} placeholder={t('ai.config.keyPlaceholder')} autoComplete="new-password" />
          </Form.Item>
          <Space wrap>
            <Form.Item name="enabled" valuePropName="checked" style={{ marginBottom: 0 }}>
              <Switch checkedChildren={t('ai.config.on')} unCheckedChildren={t('ai.config.off')} />
            </Form.Item>
            <Button type="primary" htmlType="submit" loading={saveProvider.isPending}>{t('common.save')}</Button>
            {view?.provider.lastTestStatus && <Text type="secondary">{view.provider.lastTestStatus}</Text>}
          </Space>
        </Form>
      </Card>

      <Card size="small" title={t('ai.config.agent')}>
        <Form form={agentForm} layout="vertical" onFinish={(v) => saveAgent.mutate(v)}>
          <Form.Item label={t('ai.config.systemPrompt')} name="systemPrompt">
            <Input.TextArea rows={3} maxLength={4000} placeholder={t('ai.config.systemPromptPlaceholder')} />
          </Form.Item>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 12 }}>
            <Form.Item label={t('ai.config.maxSteps')} name="maxSteps">
              <InputNumber min={1} max={12} style={{ width: '100%' }} />
            </Form.Item>
            <Form.Item label={t('ai.config.dailyLimit')} name="dailyTokenLimit">
              <InputNumber min={1000} max={5000000} step={10000} style={{ width: '100%' }} />
            </Form.Item>
            <Form.Item label={t('ai.config.autoApprove')} name="autoApproveDanger" valuePropName="checked">
              <Switch />
            </Form.Item>
          </div>
          <Text type="secondary" style={{ display: 'block', marginBottom: 10 }}>{t('ai.config.guardNote')}</Text>
          <Button type="primary" htmlType="submit" loading={saveAgent.isPending}>{t('common.save')}</Button>
        </Form>
      </Card>

      <Card size="small" title={<Space><RobotOutlined />{t('ai.config.knowledge')}<Tag bordered={false} color="geekblue">{docsQuery.data?.total ?? 0}</Tag></Space>}
        extra={<Button size="small" type="primary" onClick={() => openDoc()}>{t('ai.config.knowledgeAdd')}</Button>}>
        <Table
          rowKey="id"
          size="small"
          scroll={{ x: 640 }}
          dataSource={docsQuery.data?.items ?? []}
          pagination={{ pageSize: 10, showSizeChanger: false }}
          columns={[
            { title: t('ai.config.knowledgeTitle'), dataIndex: 'title', width: 240 },
            { title: t('ai.config.knowledgeCategory'), dataIndex: 'category', width: 120 },
            { title: t('ai.config.knowledgeChunks'), dataIndex: 'chunks', width: 90 },
            { title: t('ai.config.toolEnabled'), dataIndex: 'enabled', width: 90, render: (v: boolean) => (
              <Tag bordered={false} color={v ? 'green' : 'default'}>{t(v ? 'ai.config.on' : 'ai.config.off')}</Tag>
            ) },
            { title: t('common.save'), key: 'actions', width: 140, render: (_, row) => (
              <Space size={4}>
                <Button type="text" size="small" onClick={() => openDoc(row)}>{t('ai.config.knowledgeEdit')}</Button>
                <Popconfirm title={t('ai.config.knowledgeDeleteConfirm')} okText={t('common.confirm')} cancelText={t('common.cancel')}
                  onConfirm={() => removeDoc.mutate(row.id)}>
                  <Button type="text" size="small" danger>{t('common.delete')}</Button>
                </Popconfirm>
              </Space>
            ) },
          ]}
        />
        <Space style={{ marginTop: 10, width: '100%' }}>
          <Input.Search
            allowClear
            style={{ width: 360 }}
            value={knowledgeQuery}
            onChange={(e) => setKnowledgeQuery(e.target.value)}
            placeholder={t('ai.config.knowledgeSearchPlaceholder')}
            onSearch={(q) => void aiApi.searchKnowledge(q.trim(), 5)
              .then(setKnowledgeHits)
              .catch((err) => message.error(err instanceof ApiError ? err.message : t('ai.config.failed')))}
          />
        </Space>
        {knowledgeHits && (
          <Card size="small" style={{ marginTop: 8, background: '#FAFAFA' }} title={t('ai.config.knowledgeSearchResult')}>
            {knowledgeHits.length === 0 ? <Text type="secondary">{t('ai.config.knowledgeNoHits')}</Text> : knowledgeHits.map((hit, i) => (
              <div key={`${hit.docId}-${hit.chunkIndex}-${i}`} style={{ marginBottom: 8 }}>
                <Text strong>{hit.title}</Text> <Tag bordered={false}>{hit.category}</Tag>
                <div><Text type="secondary" style={{ fontSize: 12 }}>{hit.content}</Text></div>
              </div>
            ))}
          </Card>
        )}
      </Card>

      <Card size="small" title={<Space><RobotOutlined />{t('ai.config.tools')}<Tag bordered={false} color="geekblue">{tools.length}</Tag></Space>}>
        <Table<AgentCatalogTool>
          rowKey="name"
          size="small"
          scroll={{ x: 720 }}
          dataSource={tools}
          pagination={{ pageSize: 10, showSizeChanger: false }}
          expandable={{ expandedRowRender: (row) => (
            <div style={{ fontSize: 12, color: '#64748B' }}>
              <div>{row.description}</div>
              <div style={{ marginTop: 4 }}>{t('ai.config.toolConfirm')}: {row.needsConfirm ? t('ai.config.on') : t('ai.config.off')}</div>
            </div>
          ) }}
          columns={[
            { title: t('ai.config.toolName'), dataIndex: 'title', width: 220, render: (v: string, row) => (
              <div>
                <div style={{ fontWeight: 600 }}>{v}</div>
                <Text type="secondary" style={{ fontSize: 11 }}>{row.name}</Text>
              </div>
            ) },
            { title: t('ai.config.toolSource'), dataIndex: 'source', width: 110, render: (v: string) => (
              <Tag bordered={false} color={v === 'openapi' ? 'blue' : 'green'}>{v}</Tag>
            ) },
            { title: t('ai.config.toolRisk'), dataIndex: 'risk', width: 90, render: (v: string) => (
              <Tag bordered={false} color={v === 'safe' ? 'green' : v === 'write' ? 'orange' : 'red'}>{v}</Tag>
            ) },
            { title: t('ai.config.toolPermissions'), dataIndex: 'requiredPermissions', render: (v: string[]) => v.join(', ') || '—' },
            { title: t('ai.config.toolEnabled'), key: 'enabled', width: 90, render: (_, row) => (
              <Switch size="small" checked={policyMap.get(row.name)?.enabled ?? row.enabled}
                onChange={(enabled) => togglePolicy.mutate({ toolName: row.name, enabled })} />
            ) },
            { title: t('ai.config.toolConfirm'), key: 'confirm', width: 90, render: (_, row) => (
              <Switch size="small" checked={policyMap.get(row.name)?.requireConfirm ?? row.requireConfirm}
                onChange={(requireConfirm) => togglePolicy.mutate({ toolName: row.name, requireConfirm })} />
            ) },
          ]}
        />
      </Card>

      <Modal open={docOpen} title={t(editingDoc ? 'ai.config.knowledgeEdit' : 'ai.config.knowledgeAdd')}
        onCancel={() => { setDocOpen(false); setEditingDoc(null); }} footer={null} destroyOnHidden>
        <Form form={docForm} layout="vertical" onFinish={(v) => saveDoc.mutate(v)}>
          <Form.Item label={t('ai.config.knowledgeTitle')} name="title" rules={[{ required: true }]}>
            <Input maxLength={200} />
          </Form.Item>
          <Form.Item label={t('ai.config.knowledgeCategory')} name="category" rules={[{ required: true }]}>
            <Input maxLength={60} />
          </Form.Item>
          <Form.Item label={t('ai.config.knowledgeContent')} name="content" rules={[{ required: true, min: 10 }]}>
            <Input.TextArea rows={8} maxLength={20000} />
          </Form.Item>
          <Form.Item label={t('ai.config.toolEnabled')} name="enabled" valuePropName="checked">
            <Switch />
          </Form.Item>
          <Button type="primary" htmlType="submit" loading={saveDoc.isPending}>{t('common.save')}</Button>
        </Form>
      </Modal>
    </div>
  );
}

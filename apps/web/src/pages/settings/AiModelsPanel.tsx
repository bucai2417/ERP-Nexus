import { useI18n } from '../../i18n';
import { ApiOutlined, PlusOutlined, RobotOutlined, SearchOutlined, SyncOutlined } from '@ant-design/icons';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { App, Button, Collapse, Form, Input, InputNumber, Modal, Popconfirm, Select, Space, Switch, Table, Tag } from 'antd';
import { useEffect, useMemo, useState } from 'react';
import { ApiError, modelApi, type AiModelManaged, type AiProviderModelItem } from '../../services/api';

interface ModelFormValues {
  name: string;
  baseUrl: string;
  apiKey?: string;
  model?: string;
  contextWindow?: number;
  temperature?: string;
  maxTokens?: number;
  isDefault?: boolean;
  enabled?: boolean;
  autoFetch?: boolean;
}

interface AddModelFormValues {
  modelId: string;
  displayName?: string;
  contextWindow?: number;
  inputPrice?: string;
  outputPrice?: string;
  isDefault?: boolean;
}

interface EditModelFormValues {
  displayName?: string;
  contextWindow?: number | null;
  inputPrice?: string | null;
  outputPrice?: string | null;
}

const PRICE_PATTERN = /^\d{1,8}(?:\.\d{1,4})?$/;

type StatusFilter = 'all' | 'enabled' | 'disabled';

function isTestOk(status: string | null | undefined) {
  return Boolean(status && (status.includes('成功') || status.toLowerCase().includes('ok')));
}

/** 自动补全协议并去掉完整接口后缀，接受中转站常见粘贴格式（如 .../v1/chat/completions/）。 */
function normalizeBaseUrl(raw: string): string {
  let value = raw.trim();
  if (!value) return '';
  if (!/^[a-z][a-z\d+.-]*:\/\//i.test(value)) {
    const local = /^(localhost|127\.0\.0\.1|\[::1\])(?=[:/]|$)/i.test(value);
    value = `${local ? 'http' : 'https'}://${value}`;
  }
  value = value.replace(/\/+$/, '');
  value = value.replace(/\/(chat\/completions|completions|models|embeddings)$/i, '');
  return value.replace(/\/+$/, '');
}

function baseUrlProblem(raw: string): 'required' | 'invalid' | 'query' | 'protocol' | null {
  const value = normalizeBaseUrl(raw);
  if (!value) return 'required';
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return 'invalid';
  }
  if (url.username || url.password || url.search || url.hash) return 'query';
  if (url.protocol === 'https:') return null;
  if (url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)) return null;
  return 'protocol';
}

function ChannelModal({ item, onClose, onCreated }: {
  item: AiModelManaged | null;
  onClose: () => void;
  onCreated: (id: string) => void;
}) {
  const { message } = App.useApp();
  const { t } = useI18n();
  const qc = useQueryClient();
  const [form] = Form.useForm<ModelFormValues>();

  const save = useMutation({
    mutationFn: async (values: ModelFormValues) => {
      const payload: Record<string, unknown> = {
        name: values.name.trim(),
        baseUrl: normalizeBaseUrl(values.baseUrl),
        contextWindow: values.contextWindow,
        maxTokens: values.maxTokens,
        enabled: values.enabled !== false,
      };
      const temperature = values.temperature?.trim();
      if (temperature) payload.temperature = temperature;
      if (item) payload.isDefault = Boolean(values.isDefault);
      const model = values.model?.trim();
      if (model) payload.model = model;
      if (values.apiKey?.trim()) payload.apiKey = values.apiKey.trim();
      const saved = item ? await modelApi.update(item.id, payload) : await modelApi.create(payload);
      let discover: { ok: boolean; status?: string; discovered?: number; added?: number } | undefined;
      if (!item && values.autoFetch !== false) {
        try {
          const res = await modelApi.discover(saved.id);
          discover = { ok: res.ok, status: res.status, discovered: res.discovered, added: res.added };
        } catch (err) {
          discover = { ok: false, status: err instanceof ApiError ? err.message : t('ai.models.testFailed') };
        }
      }
      return { id: saved.id, created: !item, discover };
    },
    onSuccess: async (res) => {
      if (!res.created) message.success(t('ai.models.saved'));
      else if (res.discover?.ok) {
        message.success(t('ai.models.savedWithModels', {
          discovered: res.discover.discovered ?? 0, added: res.discover.added ?? 0,
        }));
      } else if (res.discover) {
        message.warning(t('ai.models.savedFetchFailed', { status: res.discover.status ?? '' }));
      } else message.success(t('ai.models.saved'));
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['ai', 'models'] }),
        qc.invalidateQueries({ queryKey: ['ai', 'models', 'manage'] }),
      ]);
      if (res.created) onCreated(res.id);
      else onClose();
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : t('ai.config.failed')),
  });

  const baseUrlValidator = (_: unknown, value: string | undefined) => {
    const problem = baseUrlProblem(value ?? '');
    if (!problem) return Promise.resolve();
    const key = problem === 'required' ? 'ai.models.baseUrlRequired'
      : problem === 'protocol' ? 'ai.models.baseUrlInvalidProtocol'
        : problem === 'query' ? 'ai.models.baseUrlInvalidQuery'
          : 'ai.models.baseUrlInvalid';
    return Promise.reject(new Error(t(key)));
  };

  const initial: ModelFormValues = item
    ? {
        name: item.name, baseUrl: item.baseUrl, model: item.model,
        contextWindow: item.contextWindow, temperature: item.temperature, maxTokens: item.maxTokens,
        isDefault: item.isDefault, enabled: item.enabled,
      }
    : {
        name: '', baseUrl: '', model: '', contextWindow: 32768, temperature: '0.2', maxTokens: 1024,
        enabled: true, autoFetch: true,
      };

  return (
    <Modal
      open
      title={item ? t('ai.models.edit') : t('ai.models.add')}
      width={620}
      footer={null}
      onCancel={onClose}
      destroyOnHidden
    >
      <div className="nx-modal-lead">
        <span className="nx-modal-lead-icon"><RobotOutlined /></span>
        <div className="nx-modal-lead-body">
          <div className="nx-modal-lead-title">{t('ai.models.leadTitle')}</div>
          {t('ai.models.leadDesc')}
        </div>
      </div>
      <Form form={form} layout="vertical" initialValues={initial} onFinish={(v) => save.mutate(v)}>
        <div className="nx-modal-section" style={{ marginTop: 14 }}>
          <div className="nx-modal-section-title">
            {t('ai.models.sectionBasic')}
            <Tag bordered={false} color="geekblue" style={{ marginInlineStart: 8, fontSize: 11, fontWeight: 400 }}>
              {t('ai.models.protocolTag')}
            </Tag>
          </div>
          <Form.Item label={t('ai.models.name')} name="name" rules={[{ required: true, message: t('ai.models.nameRequired') }]}>
            <Input maxLength={120} placeholder={t('ai.models.namePlaceholder')} />
          </Form.Item>
          <Form.Item
            label={t('ai.models.baseUrl')}
            name="baseUrl"
            rules={[{ required: true, message: t('ai.models.baseUrlRequired') }, { validator: baseUrlValidator }]}
            extra={t('ai.models.baseUrlHint')}
          >
            <Input maxLength={500} placeholder="https://api.openai.com/v1" />
          </Form.Item>
          <Form.Item
            label={t('ai.models.apiKey')}
            name="apiKey"
            extra={item?.hasKey ? t('ai.models.keySaved') : t('ai.models.secretNote')}
          >
            <Input.Password
              placeholder={item?.hasKey ? t('ai.models.keyKeep') : t('ai.models.keyPlaceholder')}
              autoComplete="new-password"
              maxLength={500}
            />
          </Form.Item>
          <div style={{ display: 'flex', alignItems: 'center', gap: 20, flexWrap: 'wrap' }}>
            <Form.Item name="enabled" valuePropName="checked" style={{ marginBottom: 0 }}>
              <Switch checkedChildren={t('ai.models.enabled')} unCheckedChildren={t('ai.models.enabled')} />
            </Form.Item>
            {item && (
              <Form.Item name="isDefault" valuePropName="checked" style={{ marginBottom: 0 }}>
                <Switch checkedChildren={t('ai.models.isDefault')} unCheckedChildren={t('ai.models.isDefault')} />
              </Form.Item>
            )}
            {!item && (
              <Form.Item name="autoFetch" valuePropName="checked" style={{ marginBottom: 0 }}>
                <Switch checkedChildren={t('ai.models.autoFetch')} unCheckedChildren={t('ai.models.autoFetch')} />
              </Form.Item>
            )}
          </div>
          {!item && (
            <div style={{ fontSize: 12, color: '#94A3B8', marginTop: 6 }}>{t('ai.models.autoFetchHint')}</div>
          )}
        </div>
        <Collapse
          ghost
          style={{ marginBottom: 12 }}
          items={[{
            key: 'advanced',
            label: <span style={{ fontSize: 13, color: '#475569' }}>{t('ai.models.advanced')}</span>,
            children: (
              <>
                <div style={{ fontSize: 12, color: '#94A3B8', marginBottom: 10 }}>{t('ai.models.advancedHint')}</div>
                <Form.Item label={t('ai.models.channelModel')} name="model" extra={t('ai.models.channelModelHint')}>
                  <Input maxLength={200} placeholder="gpt-4o-mini" />
                </Form.Item>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 12 }}>
                  <Form.Item label={t('ai.models.contextWindow')} name="contextWindow" extra={t('ai.models.contextHint')}>
                    <InputNumber min={2048} max={2000000} step={1024} style={{ width: '100%' }} />
                  </Form.Item>
                  <Form.Item label={t('ai.models.temperature')} name="temperature"
                    rules={[{ pattern: /^(?:0(?:\.\d{1,2})?|1(?:\.0{1,2})?)$/, message: t('ai.models.tempInvalid') }]}>
                    <Input placeholder="0.2" maxLength={4} />
                  </Form.Item>
                  <Form.Item label={t('ai.models.maxTokens')} name="maxTokens" extra={t('ai.models.maxTokensHint')}>
                    <InputNumber min={100} max={16000} step={64} style={{ width: '100%' }} />
                  </Form.Item>
                </div>
              </>
            ),
          }]}
        />
        <div className="nx-modal-actions">
          <Button onClick={onClose}>{t('common.cancel')}</Button>
          <Button type="primary" loading={save.isPending} onClick={() => form.submit()}>
            {t('common.save')}
          </Button>
        </div>
      </Form>
    </Modal>
  );
}

function ModelsManagerModal({ provider, onClose }: { provider: AiModelManaged; onClose: () => void }) {
  const { message } = App.useApp();
  const { t } = useI18n();
  const qc = useQueryClient();
  const [addForm] = Form.useForm<AddModelFormValues>();
  const [editForm] = Form.useForm<EditModelFormValues>();
  const [addOpen, setAddOpen] = useState(false);
  const [editRow, setEditRow] = useState<AiProviderModelItem | null>(null);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [page, setPage] = useState(1);
  const pageSize = 10;
  const models = provider.models;
  const enabledCount = models.filter(m => m.enabled).length;
  const defaultModel = models.find(m => m.isDefault);

  const filteredModels = useMemo(() => {
    const keyword = search.trim().toLowerCase();
    return models.filter((m) => {
      if (statusFilter === 'enabled' && !m.enabled) return false;
      if (statusFilter === 'disabled' && m.enabled) return false;
      if (!keyword) return true;
      return m.modelId.toLowerCase().includes(keyword)
        || (m.displayName ?? '').toLowerCase().includes(keyword);
    });
  }, [models, search, statusFilter]);

  useEffect(() => {
    setPage(1);
  }, [search, statusFilter]);

  useEffect(() => {
    const maxPage = Math.max(1, Math.ceil(filteredModels.length / pageSize));
    if (page > maxPage) setPage(maxPage);
  }, [filteredModels.length, page]);

  const invalidate = async () => {
    await Promise.all([
      qc.invalidateQueries({ queryKey: ['ai', 'models', 'manage'] }),
      qc.invalidateQueries({ queryKey: ['ai', 'models'] }),
    ]);
  };

  const discover = useMutation({
    mutationFn: () => modelApi.discover(provider.id),
    onSuccess: async (res) => {
      if (res.ok && res.discovered > 0) message.success(t('ai.models.fetchOk', { discovered: res.discovered, added: res.added }));
      else if (res.ok) message.warning(t('ai.models.fetchEmpty'));
      else message.warning(t('ai.models.fetchFailed', { status: res.status }));
      await invalidate();
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : t('ai.config.failed')),
  });

  const addModel = useMutation({
    mutationFn: (values: AddModelFormValues) => modelApi.addModel(provider.id, {
      modelId: values.modelId.trim(),
      ...(values.displayName?.trim() ? { displayName: values.displayName.trim() } : {}),
      ...(values.contextWindow ? { contextWindow: values.contextWindow } : {}),
      ...(values.inputPrice?.trim() ? { inputPrice: values.inputPrice.trim() } : {}),
      ...(values.outputPrice?.trim() ? { outputPrice: values.outputPrice.trim() } : {}),
      enabled: true,
      isDefault: Boolean(values.isDefault),
    }),
    onSuccess: async () => {
      message.success(t('ai.models.modelAdded'));
      addForm.resetFields();
      setAddOpen(false);
      await invalidate();
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : t('ai.config.failed')),
  });

  const updateModel = useMutation({
    mutationFn: ({ row, body }: { row: AiProviderModelItem; body: Record<string, unknown> }) =>
      modelApi.updateModel(provider.id, row.id, body),
    onSuccess: async () => {
      message.success(t('ai.models.modelSaved'));
      setEditRow(null);
      await invalidate();
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : t('ai.config.failed')),
  });

  const makeDefault = useMutation({
    mutationFn: (row: AiProviderModelItem) => modelApi.updateModel(provider.id, row.id, { isDefault: true }),
    onSuccess: async () => {
      message.success(t('ai.models.modelSaved'));
      await invalidate();
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : t('ai.config.failed')),
  });

  const removeModel = useMutation({
    mutationFn: (row: AiProviderModelItem) => modelApi.removeModel(provider.id, row.id),
    onSuccess: async () => {
      message.success(t('ai.models.modelDeleted'));
      await invalidate();
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : t('ai.config.failed')),
  });

  const testModel = useMutation({
    mutationFn: (row: AiProviderModelItem) => modelApi.test(provider.id, row.modelId),
    onSuccess: async (res, row) => {
      const name = row.displayName || row.modelId;
      if (res.ok) message.success(`${name}：${t('ai.models.testOk')}`);
      else message.warning(`${name}：${t('ai.models.testFailed')}：${res.status}`);
      await invalidate();
    },
    onError: (err, row) => message.error(
      err instanceof ApiError ? err.message : `${row.displayName || row.modelId}：${t('ai.models.testFailed')}`,
    ),
  });

  const sourceMeta = (source: string) => {
    if (source === 'discovered') return { label: t('ai.models.sourceDiscovered'), color: 'geekblue' };
    if (source === 'legacy') return { label: t('ai.models.sourceLegacy'), color: 'default' };
    return { label: t('ai.models.sourceManual'), color: 'cyan' };
  };

  useEffect(() => {
    if (!editRow) return;
    editForm.setFieldsValue({
      displayName: editRow.displayName ?? undefined,
      contextWindow: editRow.contextWindow ?? undefined,
      inputPrice: editRow.inputPrice ?? '0',
      outputPrice: editRow.outputPrice ?? '0',
    });
  }, [editRow, editForm]);

  const openEditModel = (row: AiProviderModelItem) => {
    setEditRow(row);
  };

  return (
    <Modal
      open
      title={t('ai.models.modelManagerTitle', { name: provider.name })}
      width={880}
      footer={<Button onClick={onClose}>{t('common.close')}</Button>}
      onCancel={onClose}
      destroyOnHidden
    >
      <div className="nx-modal-lead">
        <span className="nx-modal-lead-icon"><RobotOutlined /></span>
        <div className="nx-modal-lead-body">
          <div className="nx-modal-lead-title" style={{ wordBreak: 'break-all' }}>{provider.baseUrl}</div>
          <div>{t('ai.models.fetchHint')}</div>
          <div style={{ marginTop: 6, display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
            <Tag bordered={false} color={provider.hasKey ? 'green' : 'orange'} style={{ margin: 0 }}>
              {provider.hasKey ? t('ai.models.keyConfigured') : t('ai.models.noKey')}
            </Tag>
            {provider.modelsSyncedAt ? (
              <span style={{ fontSize: 12, color: '#64748B' }}>
                {t('ai.models.syncedAt', {
                  time: new Date(provider.modelsSyncedAt).toLocaleString('zh-CN', { hour12: false }),
                })}
                {provider.modelsSyncStatus && provider.modelsSyncStatus !== 'OK' ? ` · ${provider.modelsSyncStatus}` : ''}
              </span>
            ) : (
              <span style={{ fontSize: 12, color: '#94A3B8' }}>{t('ai.models.neverSynced')}</span>
            )}
            {defaultModel && (
              <Tag bordered={false} color="blue" style={{ margin: 0 }}>
                {t('ai.models.defaultModel')}：{defaultModel.displayName || defaultModel.modelId}
              </Tag>
            )}
          </div>
        </div>
      </div>
      <div className="nx-page-toolbar" style={{ marginTop: 14, justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
        <span style={{ fontSize: 12, color: '#64748B' }}>
          {t('ai.models.modelsSummary', { enabled: enabledCount, total: models.length })}
        </span>
        <Space wrap>
          <Button icon={<PlusOutlined />} onClick={() => setAddOpen(v => !v)}>{t('ai.models.addManualModel')}</Button>
          <Button
            type="primary"
            icon={<SyncOutlined spin={discover.isPending} />}
            loading={discover.isPending}
            onClick={() => discover.mutate()}
          >
            {t('ai.models.fetchModels')}
          </Button>
        </Space>
      </div>
      {models.length > 0 && (
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', marginBottom: 10 }}>
          <Input.Search
            allowClear
            style={{ width: 240 }}
            placeholder={t('ai.models.modelSearchPlaceholder')}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <Select<StatusFilter>
            style={{ width: 124 }}
            value={statusFilter}
            onChange={(value) => setStatusFilter(value)}
            options={[
              { value: 'all', label: t('ai.models.filterAll') },
              { value: 'enabled', label: t('ai.models.filterEnabled') },
              { value: 'disabled', label: t('ai.models.filterDisabled') },
            ]}
          />
        </div>
      )}
      {addOpen && (
        <div style={{ background: '#F8FAFC', border: '1px solid #E2E8F0', borderRadius: 10, padding: 12, marginBottom: 12 }}>
          <Form form={addForm} layout="vertical" initialValues={{ isDefault: false }} onFinish={(v) => addModel.mutate(v)}>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 12 }}>
              <Form.Item label={t('ai.models.modelId')} name="modelId" style={{ marginBottom: 8 }}
                rules={[{ required: true, message: t('ai.models.modelIdRequired') }]}>
                <Input maxLength={200} placeholder={t('ai.models.modelIdPlaceholder')} />
              </Form.Item>
              <Form.Item label={t('ai.models.displayName')} name="displayName" style={{ marginBottom: 8 }}>
                <Input maxLength={200} placeholder={t('ai.models.displayNamePlaceholder')} />
              </Form.Item>
              <Form.Item label={t('ai.models.contextOverride')} name="contextWindow" style={{ marginBottom: 8 }}>
                <InputNumber min={2048} max={2000000} step={1024} style={{ width: '100%' }} placeholder={String(provider.contextWindow)} />
              </Form.Item>
              <Form.Item
                label={t('ai.models.inputPrice')}
                name="inputPrice"
                style={{ marginBottom: 8 }}
                rules={[{ pattern: PRICE_PATTERN, message: t('ai.models.priceInvalid') }]}
              >
                <Input placeholder="0" maxLength={12} />
              </Form.Item>
              <Form.Item
                label={t('ai.models.outputPrice')}
                name="outputPrice"
                style={{ marginBottom: 8 }}
                rules={[{ pattern: PRICE_PATTERN, message: t('ai.models.priceInvalid') }]}
              >
                <Input placeholder="0" maxLength={12} />
              </Form.Item>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
              <Form.Item name="isDefault" valuePropName="checked" style={{ marginBottom: 0 }}>
                <Switch checkedChildren={t('ai.models.setDefault')} unCheckedChildren={t('ai.models.setDefault')} />
              </Form.Item>
              <Space>
                <Button onClick={() => { setAddOpen(false); addForm.resetFields(); }}>{t('common.cancel')}</Button>
                <Button type="primary" htmlType="submit" loading={addModel.isPending}>{t('common.save')}</Button>
              </Space>
            </div>
          </Form>
        </div>
      )}
      <Table<AiProviderModelItem>
        className="nx-table"
        size="small"
        rowKey="id"
        dataSource={filteredModels}
        scroll={{ x: 'max-content' }}
        locale={{ emptyText: models.length ? t('ai.models.emptySearch') : t('ai.models.noModels') }}
        pagination={{
          current: page,
          pageSize,
          total: filteredModels.length,
          showSizeChanger: false,
          showTotal: (total) => t('ai.models.filteredTotal', { total }),
          onChange: (next) => setPage(next),
        }}
        columns={[
          {
            title: t('ai.models.modelCol'),
            dataIndex: 'modelId',
            width: 220,
            render: (v: string, r) => (
              <div>
                <div style={{ fontWeight: 600 }}>{r.displayName || v}</div>
                {r.displayName && <div style={{ fontSize: 12, color: '#94A3B8' }}>{v}</div>}
              </div>
            ),
          },
          {
            title: t('ai.models.sourceCol'),
            dataIndex: 'source',
            width: 110,
            render: (v: string) => {
              const meta = sourceMeta(v);
              return <Tag bordered={false} color={meta.color} style={{ margin: 0 }}>{meta.label}</Tag>;
            },
          },
          {
            title: t('ai.models.contextWindow'),
            dataIndex: 'contextWindow',
            width: 150,
            render: (v: number | null) => v
              ? <span className="num">{v.toLocaleString()}</span>
              : <span style={{ fontSize: 12, color: '#94A3B8' }}>{t('ai.models.contextDefault', { value: provider.contextWindow.toLocaleString() })}</span>,
          },
          {
            title: t('ai.models.priceCol'),
            key: 'price',
            width: 170,
            render: (_: unknown, r) => (
              <span className="num" style={{ fontSize: 12 }}>
                {t('ai.models.pricePair', { input: r.inputPrice ?? '0', output: r.outputPrice ?? '0' })}
              </span>
            ),
          },
          {
            title: t('ai.models.enabled'),
            dataIndex: 'enabled',
            width: 84,
            render: (v: boolean, r) => (
              <Switch
                size="small"
                checked={v}
                loading={updateModel.isPending && updateModel.variables?.row.id === r.id && updateModel.variables.body.enabled !== undefined}
                onChange={(checked) => updateModel.mutate({ row: r, body: { enabled: checked } })}
              />
            ),
          },
          {
            title: t('ai.models.defaultCol'),
            dataIndex: 'isDefault',
            width: 110,
            render: (v: boolean, r) => v ? (
              <Tag bordered={false} color="blue" style={{ margin: 0 }}>{t('ai.models.defaultTag')}</Tag>
            ) : (
              <Button
                size="small"
                type="link"
                loading={makeDefault.isPending && makeDefault.variables?.id === r.id}
                onClick={() => makeDefault.mutate(r)}
              >
                {t('ai.models.setDefault')}
              </Button>
            ),
          },
          {
            title: t('common.actions'),
            width: 200,
            render: (_, r) => (
              <Space size={0}>
                <Button
                  size="small"
                  type="link"
                  loading={testModel.isPending && testModel.variables?.id === r.id}
                  onClick={() => testModel.mutate(r)}
                >
                  {t('ai.models.test')}
                </Button>
                <Button size="small" type="link" onClick={() => openEditModel(r)}>{t('common.edit')}</Button>
                <Popconfirm
                  title={t('ai.models.deleteModelConfirm')}
                  okText={t('common.confirm')}
                  cancelText={t('common.cancel')}
                  onConfirm={() => removeModel.mutate(r)}
                >
                  <Button size="small" type="link" danger>{t('common.delete')}</Button>
                </Popconfirm>
              </Space>
            ),
          },
        ]}
      />
      <Modal
        open={Boolean(editRow)}
        title={`${t('ai.models.editModel')}${editRow ? ` · ${editRow.modelId}` : ''}`}
        width={460}
        okText={t('common.save')}
        cancelText={t('common.cancel')}
        confirmLoading={updateModel.isPending}
        onOk={() => editForm.submit()}
        onCancel={() => setEditRow(null)}
        destroyOnHidden
      >
        <Form
          form={editForm}
          layout="vertical"
          onFinish={(values) => {
            if (!editRow) return;
            updateModel.mutate({
              row: editRow,
              body: {
                displayName: values.displayName?.trim() ? values.displayName.trim() : null,
                contextWindow: values.contextWindow ?? null,
                inputPrice: values.inputPrice?.trim() ? values.inputPrice.trim() : null,
                outputPrice: values.outputPrice?.trim() ? values.outputPrice.trim() : null,
              },
            });
          }}
        >
          <Form.Item label={t('ai.models.displayName')} name="displayName">
            <Input maxLength={200} placeholder={t('ai.models.displayNamePlaceholder')} />
          </Form.Item>
          <Form.Item label={t('ai.models.contextOverride')} name="contextWindow" extra={t('ai.models.contextOverrideHint')}>
            <InputNumber min={2048} max={2000000} step={1024} style={{ width: '100%' }} placeholder={String(provider.contextWindow)} />
          </Form.Item>
          <Form.Item
            label={t('ai.models.inputPrice')}
            name="inputPrice"
            extra={t('ai.models.priceHint')}
            rules={[{ pattern: PRICE_PATTERN, message: t('ai.models.priceInvalid') }]}
          >
            <Input placeholder="0" maxLength={12} />
          </Form.Item>
          <Form.Item
            label={t('ai.models.outputPrice')}
            name="outputPrice"
            rules={[{ pattern: PRICE_PATTERN, message: t('ai.models.priceInvalid') }]}
          >
            <Input placeholder="0" maxLength={12} />
          </Form.Item>
        </Form>
      </Modal>
    </Modal>
  );
}

export function AiModelsPanel() {
  const { message } = App.useApp();
  const { t } = useI18n();
  const qc = useQueryClient();
  const [editing, setEditing] = useState<AiModelManaged | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [managingId, setManagingId] = useState<string | null>(null);
  const [keyword, setKeyword] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const list = useQuery({ queryKey: ['ai', 'models', 'manage'], queryFn: modelApi.manage });

  const toggle = useMutation({
    mutationFn: (vars: { id: string; enabled: boolean }) => modelApi.update(vars.id, { enabled: vars.enabled }),
    onSuccess: async () => {
      message.success(t('ai.models.toggleDone'));
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['ai', 'models'] }),
        qc.invalidateQueries({ queryKey: ['ai', 'models', 'manage'] }),
      ]);
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : t('ai.config.failed')),
  });

  const test = useMutation({
    mutationFn: (id: string) => modelApi.test(id),
    onSuccess: async (res) => {
      const prefix = res.model ? `${res.model}：` : '';
      if (res.ok) message.success(`${prefix}${t('ai.models.testOk')}`);
      else message.warning(`${prefix}${t('ai.models.testFailed')}：${res.status}`);
      await qc.invalidateQueries({ queryKey: ['ai', 'models', 'manage'] });
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : t('ai.models.testFailed')),
  });

  const remove = useMutation({
    mutationFn: (id: string) => modelApi.remove(id),
    onSuccess: async () => {
      message.success(t('ai.models.deleted'));
      await qc.invalidateQueries({ queryKey: ['ai', 'models'] });
      await qc.invalidateQueries({ queryKey: ['ai', 'models', 'manage'] });
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : t('ai.config.failed')),
  });

  const openCreate = () => { setEditing(null); setModalOpen(true); };
  const openEdit = (row: AiModelManaged) => { setEditing(row); setModalOpen(true); };
  const handleCreated = (id: string) => {
    setModalOpen(false);
    setEditing(null);
    setManagingId(id);
  };
  const items = list.data?.items ?? [];
  const envFallback = list.data?.envFallback ?? null;
  const managing = managingId ? items.find(item => item.id === managingId) ?? null : null;
  const filteredItems = useMemo(() => {
    const kw = keyword.trim().toLowerCase();
    return items.filter((item) => {
      if (statusFilter === 'enabled' && !item.enabled) return false;
      if (statusFilter === 'disabled' && item.enabled) return false;
      if (!kw) return true;
      return item.name.toLowerCase().includes(kw)
        || item.baseUrl.toLowerCase().includes(kw)
        || (item.model ?? '').toLowerCase().includes(kw);
    });
  }, [items, keyword, statusFilter]);

  return (
    <div>
      <div className="nx-page-toolbar" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
        <span style={{ color: '#94A3B8', fontSize: 12 }}>{t('ai.models.desc')}</span>
        <Space wrap>
          <Input
            allowClear
            size="small"
            prefix={<SearchOutlined style={{ color: '#94A3B8' }} />}
            placeholder={t('ai.models.searchPlaceholder')}
            value={keyword}
            onChange={(e) => setKeyword(e.target.value)}
            style={{ width: 200 }}
          />
          <Select
            size="small"
            style={{ width: 120 }}
            value={statusFilter}
            onChange={(value) => setStatusFilter(value)}
            options={[
              { value: 'all', label: t('ai.models.filterAll') },
              { value: 'enabled', label: t('ai.models.filterEnabled') },
              { value: 'disabled', label: t('ai.models.filterDisabled') },
            ]}
          />
          <Button type="primary" icon={<ApiOutlined />} onClick={openCreate}>{t('ai.models.add')}</Button>
        </Space>
      </div>
      {envFallback && (
        <div style={{ marginBottom: 12 }}>
          <Tag bordered={false} color="geekblue" style={{ margin: 0 }}>
            {t('ai.models.envFallback', { model: envFallback.model, endpoint: envFallback.endpoint })}
          </Tag>
        </div>
      )}
      <Table<AiModelManaged>
        className="nx-table"
        size="small"
        rowKey="id"
        loading={list.isLoading}
        dataSource={filteredItems}
        pagination={false}
        scroll={{ x: 'max-content' }}
        locale={{ emptyText: items.length ? t('ai.models.channelEmptySearch') : t('ai.models.noItems') }}
        columns={[
          {
            title: t('ai.models.name'),
            dataIndex: 'name',
            width: 200,
            render: (v: string, r) => (
              <div>
                <div style={{ fontWeight: 600, display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                  {v}
                  {r.isDefault && <Tag bordered={false} color="blue" style={{ margin: 0 }}>{t('ai.models.defaultTag')}</Tag>}
                </div>
                <div style={{ fontSize: 12, color: '#94A3B8' }}>{r.model || '—'}</div>
              </div>
            ),
          },
          {
            title: t('ai.models.baseUrl'),
            dataIndex: 'baseUrl',
            width: 220,
            render: (v: string) => <span style={{ fontSize: 12, color: '#475569', wordBreak: 'break-all' }}>{v}</span>,
          },
          {
            title: t('ai.models.modelsCol'),
            dataIndex: 'models',
            width: 190,
            render: (v: AiProviderModelItem[], r) => {
              const total = r.models.length;
              if (!total) return <span style={{ fontSize: 12, color: '#94A3B8' }}>{t('ai.models.noModelsShort')}</span>;
              const enabled = r.models.filter(m => m.enabled).length;
              const def = r.models.find(m => m.isDefault);
              return (
                <div>
                  <div style={{ fontSize: 12 }}>{t('ai.models.modelsSummary', { enabled, total })}</div>
                  <div style={{ fontSize: 12, color: def ? '#2563EB' : '#94A3B8' }}>
                    {def ? `${t('ai.models.defaultModel')}：${def.displayName || def.modelId}` : t('ai.models.noDefaultModel')}
                  </div>
                </div>
              );
            },
          },
          {
            title: t('ai.models.contextWindow'),
            dataIndex: 'contextWindow',
            width: 110,
            render: (v: number) => <span className="num">{v.toLocaleString()}</span>,
          },
          {
            title: t('ai.models.status'),
            dataIndex: 'enabled',
            width: 150,
            render: (v: boolean, r) => (
              <Space size={6}>
                <Switch
                  size="small"
                  checked={v}
                  loading={toggle.isPending && toggle.variables?.id === r.id}
                  onChange={(enabled) => toggle.mutate({ id: r.id, enabled })}
                />
                {!r.hasKey && (
                  <Tag bordered={false} color="orange" style={{ margin: 0, fontSize: 11 }}>
                    {t('ai.models.noKey')}
                  </Tag>
                )}
              </Space>
            ),
          },
          {
            title: t('ai.models.lastTest'),
            dataIndex: 'lastTestAt',
            width: 190,
            render: (v: string | null, r) =>
              v ? (
                <div style={{ fontSize: 12 }}>
                  <div>{new Date(v).toLocaleString('zh-CN', { hour12: false })}</div>
                  <div style={{ color: isTestOk(r.lastTestStatus) ? '#16A34A' : '#DC2626' }}>
                    {r.lastTestStatus}
                  </div>
                </div>
              ) : (
                <span style={{ color: '#94A3B8', fontSize: 12 }}>{t('ai.models.neverTested')}</span>
              ),
          },
          {
            title: t('common.actions'),
            width: 260,
            render: (_, r) => (
              <Space size={0} wrap>
                <Button size="small" type="link" onClick={() => setManagingId(r.id)}>{t('ai.models.manageModels')}</Button>
                <Button size="small" type="link" onClick={() => openEdit(r)}>{t('common.edit')}</Button>
                <Button
                  size="small"
                  type="link"
                  loading={test.isPending && test.variables === r.id}
                  onClick={() => test.mutate(r.id)}
                >
                  {t('ai.models.test')}
                </Button>
                <Popconfirm
                  title={t('ai.models.deleteConfirm')}
                  okText={t('common.confirm')}
                  cancelText={t('common.cancel')}
                  onConfirm={() => remove.mutate(r.id)}
                >
                  <Button size="small" type="link" danger>{t('common.delete')}</Button>
                </Popconfirm>
              </Space>
            ),
          },
        ]}
      />
      {managing && <ModelsManagerModal provider={managing} onClose={() => setManagingId(null)} />}
      {modalOpen && (
        <ChannelModal
          item={editing}
          onClose={() => { setModalOpen(false); setEditing(null); }}
          onCreated={handleCreated}
        />
      )}
    </div>
  );
}

import { useI18n } from '../../i18n';
import {
  ApiOutlined, CloudDownloadOutlined, DeploymentUnitOutlined, LoadingOutlined, ReloadOutlined,
} from '@ant-design/icons';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Alert, App, Button, Card, Form, Input, InputNumber, Modal, Popconfirm, Segmented, Select, Space, Switch, Table, Tag,
  Tooltip, Typography,
} from 'antd';
import { useMemo, useState } from 'react';
import {
  ApiError, embeddingApi, type AiEmbeddingProvider, type LocalEmbeddingModel,
} from '../../services/api';
import { statusToneStyle } from '../../theme';

const { Text } = Typography;

interface EmbeddingFormValues {
  name: string;
  providerType: 'openai' | 'local';
  baseUrl?: string;
  model: string;
  dim?: number;
  apiKey?: string;
  isDefault?: boolean;
  enabled?: boolean;
}

type ProviderKind = 'openai' | 'local';

function EmbeddingModal({ item, preset, localModels, onClose }: {
  item: AiEmbeddingProvider | null;
  preset?: Partial<EmbeddingFormValues> | null;
  localModels: LocalEmbeddingModel[];
  onClose: () => void;
}) {
  const { message } = App.useApp();
  const { t } = useI18n();
  const qc = useQueryClient();
  const [form] = Form.useForm<EmbeddingFormValues>();
  const initial: EmbeddingFormValues = item
    ? {
        name: item.name, providerType: item.providerType ?? 'openai',
        baseUrl: item.providerType === 'local' ? '' : item.baseUrl,
        model: item.model, dim: item.dim, isDefault: item.isDefault, enabled: item.enabled,
      }
    : {
        name: preset?.name ?? '', providerType: preset?.providerType ?? 'openai',
        baseUrl: '', model: preset?.model ?? '', dim: preset?.dim ?? 1536,
        isDefault: false, enabled: true,
      };
  const [providerType, setProviderType] = useState<ProviderKind>(initial.providerType);

  const save = useMutation({
    mutationFn: (values: EmbeddingFormValues) => {
      const isLocal = providerType === 'local';
      const payload: Record<string, unknown> = {
        name: values.name.trim(),
        providerType,
        model: values.model.trim(),
        dim: values.dim,
        isDefault: Boolean(values.isDefault),
        enabled: values.enabled !== false,
      };
      if (!isLocal) {
        payload.baseUrl = (values.baseUrl ?? '').trim();
        if (values.apiKey?.trim()) payload.apiKey = values.apiKey.trim();
      }
      return item ? embeddingApi.update(item.id, payload) : embeddingApi.create(payload);
    },
    onSuccess: async () => {
      message.success(t('ai.embedding.saved'));
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['ai', 'embeddings'] }),
        qc.invalidateQueries({ queryKey: ['ai', 'rag', 'spaces'] }),
      ]);
      onClose();
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : t('ai.config.failed')),
  });

  const localOptions = useMemo(() => {
    const list = [...localModels];
    if (item?.providerType === 'local' && !list.some(m => m.id === item.model)) {
      list.push({
        id: item.model, label: item.model, dim: item.dim, size: '', note: '', cached: true, download: null,
      });
    }
    return list.map(m => ({
      value: m.id,
      label: `${m.id} · ${m.dim}d${m.cached ? ` · ${t('ai.embedding.localCached')}` : ` · ${t('ai.embedding.localNotCached')}`}`,
    }));
  }, [item, localModels, t]);

  const switchType = (next: ProviderKind) => {
    if (next === providerType) return;
    setProviderType(next);
    form.setFieldsValue({
      model: next === 'local'
        ? (preset?.providerType === 'local' ? preset.model ?? '' : '')
        : (item?.providerType === 'openai' ? item.model : ''),
      baseUrl: item?.providerType === 'openai' ? item.baseUrl : '',
      dim: next === 'local'
        ? (preset?.dim ?? localModels.find(m => m.id === preset?.model)?.dim ?? 512)
        : (item?.providerType === 'openai' ? item.dim : 1536),
    });
    form.setFields([{ name: 'model', errors: [] }, { name: 'baseUrl', errors: [] }]);
  };

  const isLocal = providerType === 'local';
  const secretExtra = isLocal
    ? t('ai.embedding.localKeyless')
    : item?.providerType === 'openai' && item.hasKey
      ? t('ai.embedding.keySaved')
      : t('ai.embedding.secretNote');

  return (
    <Modal open title={t(item ? 'ai.embedding.edit' : 'ai.embedding.add')} width={640} footer={null}
      onCancel={onClose} destroyOnHidden>
      <div className="nx-modal-lead">
        <span className="nx-modal-lead-icon"><DeploymentUnitOutlined /></span>
        <div className="nx-modal-lead-body">
          <div className="nx-modal-lead-title">
            {t(isLocal ? 'ai.embedding.leadTitleLocal' : 'ai.embedding.leadTitle')}
          </div>
          {t(isLocal ? 'ai.embedding.leadDescLocal' : 'ai.embedding.leadDesc')}
        </div>
      </div>
      <Form form={form} layout="vertical" initialValues={initial} onFinish={(v) => save.mutate(v)}>
        <div className="nx-modal-section" style={{ marginTop: 14 }}>
          <div className="nx-modal-section-title">{t('ai.embedding.sectionBasic')}</div>
          <Form.Item label={t('ai.embedding.type')} style={{ marginBottom: 12 }}>
            <Segmented
              block
              value={providerType}
              onChange={(value) => switchType(value as ProviderKind)}
              options={[
                { value: 'openai', label: t('ai.embedding.typeOpenai') },
                { value: 'local', label: t('ai.embedding.typeLocal') },
              ]}
            />
          </Form.Item>
          {isLocal ? (
            <>
              <Form.Item label={t('ai.embedding.name')} name="name" rules={[{ required: true, message: t('ai.embedding.nameRequired') }]}>
                <Input maxLength={120} placeholder={t('ai.embedding.localNamePlaceholder')} />
              </Form.Item>
              <Form.Item label={t('ai.embedding.localModel')} name="model"
                rules={[{ required: true, message: t('ai.embedding.localModelRequired') }]}
                extra={t('ai.embedding.localModelHint')}>
                <Select
                  showSearch
                  optionFilterProp="label"
                  options={localOptions}
                  placeholder={t('ai.embedding.localModelPlaceholder')}
                  onChange={(value: string) => {
                    const picked = localModels.find(m => m.id === value);
                    if (!picked) return;
                    const currentName = form.getFieldValue('name') as string | undefined;
                    form.setFieldsValue({
                      model: value, dim: picked.dim,
                      ...(!item && !String(currentName ?? '').trim() ? { name: picked.label } : {}),
                    });
                  }}
                />
              </Form.Item>
              <Alert type="info" showIcon message={t('ai.embedding.localKeyless')} style={{ marginBottom: 12 }} />
            </>
          ) : (
            <>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 12 }}>
                <Form.Item label={t('ai.embedding.name')} name="name" rules={[{ required: true, message: t('ai.embedding.nameRequired') }]}>
                  <Input maxLength={120} placeholder={t('ai.embedding.namePlaceholder')} />
                </Form.Item>
                <Form.Item label={t('ai.embedding.model')} name="model" rules={[{ required: true, message: t('ai.embedding.modelRequired') }]}>
                  <Input maxLength={200} placeholder="text-embedding-3-small" />
                </Form.Item>
              </div>
              <Form.Item label={t('ai.embedding.baseUrl')} name="baseUrl"
                rules={[{ required: true, message: t('ai.embedding.baseUrlRequired') }]}
                extra={t('ai.embedding.baseUrlHint')}>
                <Input maxLength={500} placeholder="https://api.openai.com/v1" />
              </Form.Item>
              <Form.Item label={t('ai.embedding.apiKey')} name="apiKey" extra={secretExtra}>
                <Input.Password
                  placeholder={item?.providerType === 'openai' && item.hasKey ? t('ai.embedding.keyKeep') : t('ai.embedding.keyPlaceholder')}
                  autoComplete="new-password"
                  maxLength={500}
                />
              </Form.Item>
            </>
          )}
        </div>
        <div className="nx-modal-section">
          <div className="nx-modal-section-title">{t('ai.embedding.sectionParams')}</div>
          <Form.Item label={t('ai.embedding.dim')} name="dim"
            extra={isLocal ? t('ai.embedding.localTestHint') : t('ai.embedding.dimHint')}>
            <InputNumber min={8} max={4096} step={isLocal ? 64 : 1} style={{ width: 220 }} />
          </Form.Item>
          <div style={{ display: 'flex', alignItems: 'center', gap: 20 }}>
            <Form.Item name="isDefault" valuePropName="checked" style={{ marginBottom: 0 }}>
              <Switch checkedChildren={t('ai.embedding.isDefault')} unCheckedChildren={t('ai.embedding.isDefault')} />
            </Form.Item>
            <Form.Item name="enabled" valuePropName="checked" style={{ marginBottom: 0 }}>
              <Switch checkedChildren={t('ai.embedding.enabled')} unCheckedChildren={t('ai.embedding.enabled')} />
            </Form.Item>
          </div>
        </div>
        <div className="nx-modal-actions">
          <Button onClick={onClose}>{t('common.cancel')}</Button>
          <Button type="primary" loading={save.isPending} onClick={() => form.submit()}>{t('common.save')}</Button>
        </div>
      </Form>
    </Modal>
  );
}

export function EmbeddingModelsPanel() {
  const { message } = App.useApp();
  const { t } = useI18n();
  const qc = useQueryClient();
  const [editing, setEditing] = useState<AiEmbeddingProvider | null>(null);
  const [preset, setPreset] = useState<Partial<EmbeddingFormValues> | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const list = useQuery({ queryKey: ['ai', 'embeddings'], queryFn: embeddingApi.list });
  const local = useQuery({
    queryKey: ['ai', 'embeddings', 'local'],
    queryFn: () => embeddingApi.localModels(false),
    refetchInterval: (query) => query.state.data?.models?.some(m => m.download?.status === 'DOWNLOADING') ? 2500 : false,
  });

  const refreshLocal = useMutation({
    mutationFn: () => embeddingApi.localModels(true),
    onSuccess: (data) => {
      qc.setQueryData(['ai', 'embeddings', 'local'], data);
      message.success(t('ai.embedding.localRefreshDone'));
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : t('ai.embedding.localRuntimeError')),
  });

  const downloadModel = useMutation({
    mutationFn: (model: string) => embeddingApi.downloadLocalModel(model),
    onSuccess: async (res) => {
      if (res.status === 'FAILED') message.error(res.error ?? t('ai.embedding.localDownloadFailed'));
      else if (res.status === 'READY') message.success(t('ai.embedding.localCached'));
      else message.info(t('ai.embedding.localDownloadStarted'));
      await qc.invalidateQueries({ queryKey: ['ai', 'embeddings', 'local'] });
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : t('ai.embedding.localDownloadFailed')),
  });

  const test = useMutation({
    mutationFn: (id: string) => embeddingApi.test(id),
    onSuccess: async (res) => {
      const suffix = res.dim ? ` · ${res.dim}d` : '';
      if (res.ok) message.success(`${t('ai.embedding.testOk')}：${res.status}${suffix}`);
      else message.warning(`${t('ai.embedding.testFailed')}：${res.status}`);
      await qc.invalidateQueries({ queryKey: ['ai', 'embeddings'] });
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : t('ai.embedding.testFailed')),
  });

  const remove = useMutation({
    mutationFn: (id: string) => embeddingApi.remove(id),
    onSuccess: async () => {
      message.success(t('ai.embedding.deleted'));
      await qc.invalidateQueries({ queryKey: ['ai', 'embeddings'] });
      await qc.invalidateQueries({ queryKey: ['ai', 'rag', 'spaces'] });
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : t('ai.config.failed')),
  });

  const openCreate = () => { setEditing(null); setPreset(null); setModalOpen(true); };
  const openEdit = (row: AiEmbeddingProvider) => { setEditing(row); setPreset(null); setModalOpen(true); };
  const openFromLocal = (row: LocalEmbeddingModel) => {
    setEditing(null);
    setPreset({ providerType: 'local', name: row.label, model: row.id, dim: row.dim });
    setModalOpen(true);
  };
  const items = list.data?.items ?? [];
  const builtin = list.data?.builtin;
  const runtime = local.data?.runtime;
  const runtimeReady = runtime?.status === 'READY';
  const runtimeLabel = !runtime
    ? t('ai.embedding.neverTested')
    : runtimeReady
      ? t('ai.embedding.localRuntimeReady')
      : runtime.status === 'DEPENDENCY_MISSING'
        ? t('ai.embedding.localDependencyMissing')
        : runtime.status === 'PYTHON_MISSING' || runtime.status === 'SCRIPT_MISSING'
          ? t('ai.embedding.localRuntimeMissing')
          : t('ai.embedding.localRuntimeError');
  const runtimeHint = runtime?.status === 'DEPENDENCY_MISSING'
    ? t('ai.embedding.localDependencyMissingHint')
    : t('ai.embedding.localRuntimeMissingHint');

  return (
    <div>
      <div className="nx-page-toolbar" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
        <span style={{ color: '#94A3B8', fontSize: 12 }}>{t('ai.embedding.desc')}</span>
        <Button type="primary" icon={<ApiOutlined />} onClick={openCreate}>{t('ai.embedding.add')}</Button>
      </div>
      {builtin && (
        <div className="nx-kb-embedding-builtin">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <Tag bordered={false} color="geekblue" style={{ margin: 0 }}>{t('ai.embedding.builtinTag')}</Tag>
            <Text strong>{builtin.model}</Text>
            <Tag bordered={false} style={{ margin: 0 }}>{builtin.dim}d</Tag>
            <Text type="secondary" style={{ fontSize: 12 }}>{builtin.fingerprint}</Text>
          </div>
          <div style={{ fontSize: 12, color: '#64748B', marginTop: 4 }}>{t('ai.embedding.builtinDesc')}</div>
        </div>
      )}
      <Card
        size="small"
        className="nx-kb-embedding-local"
        style={{ marginTop: 12 }}
        title={(
          <Space size={6}>
            <CloudDownloadOutlined />
            {t('ai.embedding.localSection')}
            <Tag bordered={false} color={runtimeReady ? 'green' : runtime ? 'orange' : 'default'} style={{ margin: 0 }}>
              {runtimeLabel}
            </Tag>
          </Space>
        )}
        extra={(
          <Button size="small" icon={<ReloadOutlined />} loading={refreshLocal.isPending}
            onClick={() => refreshLocal.mutate()}>
            {t('ai.embedding.localRefresh')}
          </Button>
        )}
      >
        <div className="nx-kb-local-desc">{t('ai.embedding.localDesc')}</div>
        <div className="nx-kb-local-grid">
          <span><Text type="secondary">{t('ai.embedding.localPython')}</Text><code>{runtime?.python ?? '—'}</code></span>
          <span><Text type="secondary">{t('ai.embedding.localVersion', {
            version: runtime?.version ?? '—', torch: runtime?.torch ?? '—',
          })}</Text></span>
          <span><Text type="secondary">{t('ai.embedding.localModelsDir')}</Text><code>{runtime?.modelsDir ?? '—'}</code></span>
          <span><Text type="secondary">{t('ai.embedding.localMirror')}</Text><code>{runtime?.mirror ?? '—'}</code></span>
        </div>
        {runtime && !runtimeReady && (
          <Alert
            type="warning"
            showIcon
            style={{ marginTop: 10 }}
            message={runtimeLabel}
            description={(
              <>
                {runtimeHint}
                {runtime.error && <div style={{ marginTop: 2 }}>{runtime.error}</div>}
              </>
            )}
          />
        )}
        <Table<LocalEmbeddingModel>
          className="nx-table"
          size="small"
          rowKey="id"
          style={{ marginTop: 10 }}
          loading={local.isLoading}
          dataSource={local.data?.models ?? []}
          pagination={false}
          scroll={{ x: 'max-content' }}
          locale={{ emptyText: t('ai.embedding.noItems') }}
          columns={[
            {
              title: t('ai.embedding.localModel'),
              dataIndex: 'id',
              width: 320,
              render: (v: string, row) => (
                <div>
                  <div style={{ fontWeight: 600, display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                    {row.label}
                    {row.cached && <Tag bordered={false} color="green" style={{ margin: 0 }}>{t('ai.embedding.localCached')}</Tag>}
                  </div>
                  <div style={{ fontSize: 12, color: '#64748B' }}>{v}</div>
                  {row.note && <div style={{ fontSize: 12, color: '#94A3B8', marginTop: 1 }}>{row.note}</div>}
                </div>
              ),
            },
            {
              title: t('ai.embedding.dim'),
              dataIndex: 'dim',
              width: 100,
              render: (v: number) => (v ? t('ai.embedding.localDim', { dim: v }) : '—'),
            },
            {
              title: t('ai.embedding.size'),
              dataIndex: 'size',
              width: 100,
              render: (v: string) => v || '—',
            },
            {
              title: t('ai.embedding.status'),
              key: 'cache',
              width: 140,
              render: (_, row) => {
                if (row.cached) {
                  return <Tag bordered={false} style={{ margin: 0, ...statusToneStyle.success }}>{t('ai.embedding.localCached')}</Tag>;
                }
                if (row.download?.status === 'DOWNLOADING') {
                  return <Tag bordered={false} color="blue" icon={<LoadingOutlined />} style={{ margin: 0 }}>{t('ai.embedding.localDownloading')}</Tag>;
                }
                if (row.download?.status === 'FAILED') {
                  return (
                    <Tooltip title={row.download.error}>
                      <Tag bordered={false} style={{ margin: 0, ...statusToneStyle.danger }}>{t('ai.embedding.localDownloadFailed')}</Tag>
                    </Tooltip>
                  );
                }
                return <Tag bordered={false} style={{ margin: 0, ...statusToneStyle.neutral }}>{t('ai.embedding.localNotCached')}</Tag>;
              },
            },
            {
              title: t('common.actions'),
              key: 'actions',
              width: 200,
              render: (_, row) => (
                <Space size={4}>
                  {!row.cached && row.download?.status !== 'DOWNLOADING' && (
                    <Button
                      size="small"
                      type="link"
                      icon={<CloudDownloadOutlined />}
                      loading={downloadModel.isPending && downloadModel.variables === row.id}
                      onClick={() => downloadModel.mutate(row.id)}
                    >
                      {t('ai.embedding.localDownload')}
                    </Button>
                  )}
                  <Button size="small" type="link" disabled={!row.cached} onClick={() => openFromLocal(row)}>
                    {t('ai.embedding.localUseModel')}
                  </Button>
                </Space>
              ),
            },
          ]}
        />
      </Card>
      <Table<AiEmbeddingProvider>
        className="nx-table"
        size="small"
        rowKey="id"
        style={{ marginTop: 12 }}
        loading={list.isLoading}
        dataSource={items}
        pagination={false}
        scroll={{ x: 'max-content' }}
        locale={{ emptyText: t('ai.embedding.noItems') }}
        columns={[
          {
            title: t('ai.embedding.name'),
            dataIndex: 'name',
            width: 210,
            render: (v: string, r) => (
              <div>
                <div style={{ fontWeight: 600, display: 'flex', alignItems: 'center', gap: 6 }}>
                  {v}
                  {r.isDefault && <Tag bordered={false} color="blue" style={{ margin: 0 }}>{t('ai.embedding.defaultTag')}</Tag>}
                </div>
                <div style={{ fontSize: 12, color: '#94A3B8' }}>{r.model} · {r.dim}d</div>
              </div>
            ),
          },
          {
            title: t('ai.embedding.tableType'),
            dataIndex: 'providerType',
            width: 100,
            render: (v: string) => (
              <Tag bordered={false} color={v === 'local' ? 'purple' : 'blue'} style={{ margin: 0 }}>
                {t(v === 'local' ? 'ai.embedding.typeLocalShort' : 'ai.embedding.typeOpenaiShort')}
              </Tag>
            ),
          },
          {
            title: t('ai.embedding.baseUrl'),
            dataIndex: 'baseUrl',
            width: 240,
            render: (v: string, r) => (
              <span style={{ fontSize: 12, color: '#475569', wordBreak: 'break-all' }}>
                {r.providerType === 'local' ? t('ai.embedding.typeLocal') : v}
              </span>
            ),
          },
          {
            title: t('ai.embedding.status'),
            dataIndex: 'enabled',
            width: 110,
            render: (v: boolean, r) => (
              <Tag bordered={false} style={{ margin: 0, ...statusToneStyle[v ? 'success' : 'neutral'] }}>
                {t(v ? 'ai.embedding.statusEnabled' : 'ai.embedding.statusDisabled')}
                {r.providerType === 'local' || r.hasKey ? '' : ` · ${t('ai.embedding.noKey')}`}
              </Tag>
            ),
          },
          {
            title: t('ai.embedding.lastTest'),
            dataIndex: 'lastTestAt',
            width: 190,
            render: (v: string | null, r) =>
              v ? (
                <div style={{ fontSize: 12 }}>
                  <div>{new Date(v).toLocaleString('zh-CN', { hour12: false })}</div>
                  <div style={{ color: r.lastTestStatus?.includes('成功') || r.lastTestStatus?.toLowerCase().includes('ok') ? '#16A34A' : '#DC2626' }}>
                    {r.lastTestStatus}
                  </div>
                </div>
              ) : (
                <span style={{ color: '#94A3B8', fontSize: 12 }}>{t('ai.embedding.neverTested')}</span>
              ),
          },
          {
            title: t('common.actions'),
            width: 210,
            render: (_, r) => (
              <Space size={0}>
                <Button size="small" type="link" onClick={() => openEdit(r)}>{t('common.edit')}</Button>
                <Button size="small" type="link" loading={test.isPending && test.variables === r.id} onClick={() => test.mutate(r.id)}>
                  {t('ai.embedding.test')}
                </Button>
                <Popconfirm title={t('ai.embedding.deleteConfirm')} okText={t('common.confirm')} cancelText={t('common.cancel')}
                  onConfirm={() => remove.mutate(r.id)}>
                  <Button size="small" type="link" danger>{t('common.delete')}</Button>
                </Popconfirm>
              </Space>
            ),
          },
        ]}
      />
      {modalOpen && (
        <EmbeddingModal
          item={editing}
          preset={preset}
          localModels={local.data?.models ?? []}
          onClose={() => { setModalOpen(false); setEditing(null); setPreset(null); }}
        />
      )}
    </div>
  );
}

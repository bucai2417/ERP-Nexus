import { useI18n } from '../../i18n';
import {
  CloudUploadOutlined, DeleteOutlined, ExperimentOutlined, FileTextOutlined, PlusOutlined, SearchOutlined,
} from '@ant-design/icons';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  App, Button, Drawer, Form, Input, InputNumber, Modal, Radio, Select, Space, Spin, Switch, Table, Tag, Typography, Upload,
} from 'antd';
import type { UploadFile } from 'antd';
import { useEffect, useState } from 'react';
import {
  ApiError, embeddingApi, ragApi,
  type RagDocumentVersionDetail, type RagEvaluateResult, type RagHit,
  type RagQaPair, type RagSearchMode, type RagSearchResult, type RagSpace, type RagSyncLogItem,
} from '../../services/api';
import { formatBytes, formatTime, KB_UPLOAD_ACCEPT, readBase64, splitAcl } from './shared';

const { Text } = Typography;

function cleanQa(raw: unknown): RagQaPair[] {
  const list = Array.isArray(raw) ? raw : [];
  return list
    .map((pair) => {
      const p = pair as { question?: unknown; answer?: unknown; variants?: unknown };
      const variants = Array.isArray(p.variants)
        ? p.variants.map((v) => String(v).trim()).filter(Boolean)
        : [];
      return {
        question: String(p.question ?? '').trim(),
        answer: String(p.answer ?? '').trim(),
        ...(variants.length ? { variants } : {}),
      };
    })
    .filter(pair => pair.question && pair.answer);
}

/* ---------- 空间 ---------- */

export function SpaceModal({ item, onClose }: { item: RagSpace | null; onClose: () => void }) {
  const { message } = App.useApp();
  const { t } = useI18n();
  const qc = useQueryClient();
  const [form] = Form.useForm();
  const embeddings = useQuery({ queryKey: ['ai', 'embeddings'], queryFn: embeddingApi.list });
  const save = useMutation({
    mutationFn: (values: Record<string, unknown>) => {
      const payload: Record<string, unknown> = {
        name: String(values.name ?? '').trim(),
        description: values.description ? String(values.description).trim() : undefined,
        chunkSize: Number(values.chunkSize ?? 700),
        chunkOverlap: Number(values.chunkOverlap ?? 80),
        embeddingProviderId: values.embeddingProviderId ? String(values.embeddingProviderId) : null,
        acl: splitAcl(values.acl),
        enabled: values.enabled !== false,
      };
      return item ? ragApi.updateSpace(item.id, payload) : ragApi.createSpace(payload);
    },
    onSuccess: async (res) => {
      message.success(t('ai.rag.spaceSaved'));
      if (res && 'reindexRequired' in res && res.reindexRequired) message.warning(t('ai.rag.reindexRequired'));
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['ai', 'rag', 'spaces'] }),
        qc.invalidateQueries({ queryKey: ['ai', 'rag', 'documents'] }),
      ]);
      onClose();
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : t('ai.config.failed')),
  });
  const embeddingOptions = [
    { value: '', label: t('ai.rag.embeddingBuiltinOption') },
    ...(embeddings.data?.items ?? []).filter(p => p.enabled).map(p => ({
      value: p.id,
      label: `${t(p.providerType === 'local' ? 'ai.embedding.typeLocalShort' : 'ai.embedding.typeOpenaiShort')} · ${p.name} · ${p.model} (${p.dim})`,
    })),
  ];
  const initial = item
    ? {
        name: item.name, description: item.description ?? '', chunkSize: item.chunkSize, chunkOverlap: item.chunkOverlap,
        embeddingProviderId: item.embeddingProviderId ?? '', acl: (item.acl ?? []).join(', '), enabled: item.enabled,
      }
    : { name: '', description: '', chunkSize: 700, chunkOverlap: 80, embeddingProviderId: '', acl: '', enabled: true };
  return (
    <Modal open title={t(item ? 'ai.rag.spaceEdit' : 'ai.rag.spaceAdd')} width={580} footer={null} onCancel={onClose} destroyOnHidden>
      <Form form={form} layout="vertical" initialValues={initial} onFinish={(v) => save.mutate(v)}>
        <Form.Item label={t('ai.rag.spaceName')} name="name" rules={[{ required: true }]}>
          <Input maxLength={120} />
        </Form.Item>
        <Form.Item label={t('ai.rag.spaceDesc')} name="description">
          <Input.TextArea rows={2} maxLength={1000} />
        </Form.Item>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 12 }}>
          <Form.Item label={t('ai.rag.chunkSize')} name="chunkSize" extra={t('ai.rag.chunkSizeHint')}>
            <InputNumber min={200} max={2000} step={50} style={{ width: '100%' }} />
          </Form.Item>
          <Form.Item label={t('ai.rag.chunkOverlap')} name="chunkOverlap">
            <InputNumber min={0} max={200} step={10} style={{ width: '100%' }} />
          </Form.Item>
        </div>
        <Form.Item label={t('ai.rag.embeddingProvider')} name="embeddingProviderId" extra={t('ai.rag.embeddingChangeHint')}>
          <Select options={embeddingOptions} loading={embeddings.isLoading} />
        </Form.Item>
        <Form.Item label={t('ai.rag.spaceAcl')} name="acl" extra={t('ai.rag.spaceAclPlaceholder')}>
          <Input maxLength={1000} placeholder="admin, finance" />
        </Form.Item>
        <Form.Item label={t('ai.rag.enabled')} name="enabled" valuePropName="checked">
          <Switch />
        </Form.Item>
        <Space>
          <Button type="primary" htmlType="submit" loading={save.isPending}>{t('common.save')}</Button>
          <Button onClick={onClose}>{t('common.cancel')}</Button>
        </Space>
      </Form>
    </Modal>
  );
}

/* ---------- 文档（普通 / 问答） ---------- */

export interface DocModalTarget {
  id: string;
  kind?: string;
  title?: string;
  category?: string;
  tags?: string[];
  externalId?: string | null;
  acl?: string[];
  enabled?: boolean;
}

export function DocModal({ item, defaultSpaceId, spaces, onClose }: {
  item: DocModalTarget | null;
  defaultSpaceId: string | undefined;
  spaces: RagSpace[];
  onClose: () => void;
}) {
  const { message } = App.useApp();
  const { t } = useI18n();
  const qc = useQueryClient();
  const [form] = Form.useForm();
  const watchedKind = Form.useWatch('kind', form);
  const detail = useQuery({
    queryKey: ['ai', 'rag', 'document', item?.id],
    queryFn: () => ragApi.document(item!.id),
    enabled: Boolean(item?.id),
  });

  useEffect(() => {
    if (!item?.id || !detail.data) return;
    const d = detail.data;
    form.setFieldsValue({
      title: d.title,
      category: d.category,
      tags: d.tags ?? [],
      externalId: d.externalId ?? '',
      content: '',
      acl: (d.acl ?? []).join(', '),
      enabled: d.enabled,
      note: '',
      qa: d.qa?.length ? d.qa.map(p => ({ ...p, variants: p.variants ?? [] })) : [{ question: '', answer: '', variants: [] }],
      syncIntervalMinutes: d.syncIntervalMinutes,
    });
  }, [item?.id, detail.data, form]);

  const editKind = item ? (detail.data?.kind ?? item.kind ?? 'doc') : 'doc';
  const activeKind = item ? editKind : (watchedKind === 'qa' ? 'qa' : 'doc');

  const save = useMutation({
    mutationFn: (payload: Record<string, unknown>) =>
      item ? ragApi.updateDocument(item.id, payload) : ragApi.createDocument(payload),
    onSuccess: async () => {
      message.success(t('ai.rag.docSaved'));
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['ai', 'rag', 'documents'] }),
        qc.invalidateQueries({ queryKey: ['ai', 'rag', 'spaces'] }),
        item ? qc.invalidateQueries({ queryKey: ['ai', 'rag', 'document', item.id] }) : Promise.resolve(),
        item ? qc.invalidateQueries({ queryKey: ['ai', 'rag', 'versions', item.id] }) : Promise.resolve(),
      ]);
      onClose();
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : t('ai.config.failed')),
  });

  const submit = (values: Record<string, unknown>) => {
    const tags = Array.isArray(values.tags)
      ? (values.tags as unknown[]).map(v => String(v).trim()).filter(Boolean)
      : [];
    const common: Record<string, unknown> = {
      title: String(values.title ?? '').trim(),
      category: String(values.category ?? 'general').trim() || 'general',
      tags,
      acl: splitAcl(values.acl),
      enabled: values.enabled !== false,
    };
    if (item) {
      const payload: Record<string, unknown> = { ...common };
      const ext = String(values.externalId ?? '').trim();
      if (ext) payload.externalId = ext;
      if (typeof values.note === 'string' && values.note.trim()) payload.note = values.note.trim();
      if (editKind === 'doc' && typeof values.content === 'string' && values.content.trim()) {
        payload.content = values.content.trim();
      }
      if (editKind === 'qa') {
        const qa = cleanQa(values.qa);
        if (!qa.length) {
          message.warning(t('ai.rag.qaRequired'));
          return;
        }
        payload.qa = qa;
      }
      if (editKind === 'url' && values.syncIntervalMinutes != null) {
        payload.syncIntervalMinutes = Number(values.syncIntervalMinutes);
      }
      save.mutate(payload);
      return;
    }
    const kind = values.kind === 'qa' ? 'qa' : 'doc';
    const payload: Record<string, unknown> = { ...common, spaceId: values.spaceId, kind, sourceType: 'text' };
    if (kind === 'qa') {
      const qa = cleanQa(values.qa);
      if (!qa.length) {
        message.warning(t('ai.rag.qaRequired'));
        return;
      }
      payload.qa = qa;
    } else {
      payload.content = String(values.content ?? '').trim();
    }
    save.mutate(payload);
  };

  const initial = {
    spaceId: defaultSpaceId ?? spaces[0]?.id,
    kind: item?.kind === 'qa' ? 'qa' : 'doc',
    title: item?.title ?? '',
    category: item?.category ?? 'general',
    tags: item?.tags ?? [],
    externalId: item?.externalId ?? '',
    content: '',
    qa: [{ question: '', answer: '', variants: [] }],
    acl: (item?.acl ?? []).join(', '),
    enabled: item?.enabled ?? true,
    note: '',
    syncIntervalMinutes: 0,
  };

  return (
    <Modal open title={t(item ? 'ai.rag.docEdit' : 'ai.rag.docAdd')} width={720} footer={null} onCancel={onClose} destroyOnHidden>
      <Form form={form} layout="vertical" initialValues={initial} onFinish={submit}>
        {!item && (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 12 }}>
            <Form.Item label={t('ai.rag.spaces')} name="spaceId" rules={[{ required: true }]}>
              <Select options={spaces.map(s => ({ value: s.id, label: s.name }))} />
            </Form.Item>
            <Form.Item label={t('ai.rag.docKind')} name="kind">
              <Radio.Group optionType="button" buttonStyle="solid" options={[
                { value: 'doc', label: t('ai.rag.kind.doc') },
                { value: 'qa', label: t('ai.rag.kind.qa') },
              ]} />
            </Form.Item>
          </div>
        )}
        {item && activeKind !== 'doc' && activeKind !== 'qa' && (
          <div style={{ marginBottom: 12 }}>
            <Tag bordered={false} color={activeKind === 'url' ? 'orange' : 'cyan'}>
              {t(`ai.rag.kind.${activeKind}`)}
            </Tag>
            <Text type="secondary" style={{ fontSize: 12 }}>{t('ai.rag.editKindHint')}</Text>
          </div>
        )}
        <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr', gap: 12 }}>
          <Form.Item label={t('ai.rag.docTitle')} name="title" rules={[{ required: true }]}>
            <Input maxLength={200} />
          </Form.Item>
          <Form.Item label={t('ai.rag.docCategory')} name="category" rules={[{ required: true }]}>
            <Input maxLength={60} />
          </Form.Item>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 12 }}>
          <Form.Item label={t('ai.rag.docTags')} name="tags">
            <Select mode="tags" tokenSeparators={[',', '，']} open={false} suffixIcon={null} placeholder={t('ai.rag.docTagsPlaceholder')} />
          </Form.Item>
          <Form.Item label={t('ai.rag.docExternalId')} name="externalId" extra={item ? undefined : t('ai.rag.docExternalIdHint')}>
            <Input maxLength={200} placeholder="HR-POLICY-001" />
          </Form.Item>
        </div>

        {activeKind === 'doc' && (
          <Form.Item
            label={t('ai.rag.docContent')}
            name="content"
            rules={item ? [] : [{ required: true, min: 10 }]}
            extra={item ? t('ai.rag.contentEditHint') : undefined}
          >
            <Input.TextArea rows={item ? 5 : 10} maxLength={400000} showCount />
          </Form.Item>
        )}

        {activeKind === 'qa' && (
          <div className="nx-kb-qa-editor">
            <div className="nx-kb-qa-editor-title">{t('ai.rag.qaTitle')}</div>
            <Form.List name="qa">
              {(fields, { add, remove }) => (
                <>
                  {fields.map((field) => (
                    <div key={field.key} className="nx-kb-qa-card">
                      <div className="nx-kb-qa-card-head">
                        <Text strong style={{ fontSize: 12 }}>#{field.name + 1}</Text>
                        {fields.length > 1 && (
                          <Button
                            size="small"
                            type="text"
                            danger
                            icon={<DeleteOutlined />}
                            onClick={() => remove(field.name)}
                          >
                            {t('common.delete')}
                          </Button>
                        )}
                      </div>
                      <Form.Item
                        name={[field.name, 'question']}
                        rules={[{ required: true, message: t('ai.rag.qaQuestionRequired') }]}
                        style={{ marginBottom: 8 }}
                      >
                        <Input placeholder={t('ai.rag.qaQuestion')} maxLength={500} />
                      </Form.Item>
                      <Form.Item
                        name={[field.name, 'answer']}
                        rules={[{ required: true, message: t('ai.rag.qaAnswerRequired') }]}
                        style={{ marginBottom: 8 }}
                      >
                        <Input.TextArea rows={3} placeholder={t('ai.rag.qaAnswer')} maxLength={5000} />
                      </Form.Item>
                      <Form.Item name={[field.name, 'variants']} style={{ marginBottom: 0 }} extra={t('ai.rag.qaVariantsHint')}>
                        <Select mode="tags" tokenSeparators={[',', '，']} open={false} suffixIcon={null} placeholder={t('ai.rag.qaVariants')} />
                      </Form.Item>
                    </div>
                  ))}
                  <Button type="dashed" block icon={<PlusOutlined />} onClick={() => add({ question: '', answer: '', variants: [] })}>
                    {t('ai.rag.qaAdd')}
                  </Button>
                </>
              )}
            </Form.List>
          </div>
        )}

        {activeKind === 'url' && (
          <Form.Item label={t('ai.rag.syncInterval')} name="syncIntervalMinutes" extra={t('ai.rag.syncIntervalHint')}>
            <InputNumber min={0} max={10080} step={60} style={{ width: 220 }} />
          </Form.Item>
        )}

        <Form.Item label={t('ai.rag.docAcl')} name="acl" extra={t('ai.rag.docAclPlaceholder')}>
          <Input maxLength={1000} placeholder="admin, finance" />
        </Form.Item>
        <Form.Item label={t('ai.rag.docEnabled')} name="enabled" valuePropName="checked">
          <Switch />
        </Form.Item>
        {item && (
          <Form.Item label={t('ai.rag.docNote')} name="note" extra={t('ai.rag.docNoteHint')}>
            <Input maxLength={200} />
          </Form.Item>
        )}
        {item && detail.data && (
          <Text type="secondary" style={{ display: 'block', marginBottom: 12, fontSize: 12 }}>
            {t('ai.rag.docMeta', { chunks: detail.data.chunkCount, version: detail.data.activeVersion })}
          </Text>
        )}
        <Space>
          <Button type="primary" htmlType="submit" loading={save.isPending || (Boolean(item) && detail.isLoading)}>
            {t('common.save')}
          </Button>
          <Button onClick={onClose}>{t('common.cancel')}</Button>
        </Space>
      </Form>
    </Modal>
  );
}

/* ---------- 上传文件 ---------- */

export function UploadModal({ defaultSpaceId, spaces, onClose }: {
  defaultSpaceId: string | undefined;
  spaces: RagSpace[];
  onClose: () => void;
}) {
  const { message } = App.useApp();
  const { t } = useI18n();
  const qc = useQueryClient();
  const [form] = Form.useForm();
  const [fileList, setFileList] = useState<UploadFile[]>([]);
  const upload = useMutation({
    mutationFn: async (values: Record<string, unknown>) => {
      const file = fileList[0]?.originFileObj as File | undefined;
      if (!file) throw new Error(t('ai.rag.uploadNoFile'));
      if (file.size > 8 * 1024 * 1024) throw new Error(t('ai.rag.uploadTooLarge'));
      const contentBase64 = await readBase64(file);
      const tags = Array.isArray(values.tags)
        ? (values.tags as unknown[]).map(v => String(v).trim()).filter(Boolean)
        : [];
      const title = String(values.title ?? '').trim();
      return ragApi.uploadDocument({
        spaceId: String(values.spaceId),
        fileName: file.name,
        mimeType: file.type || undefined,
        contentBase64,
        title: title || undefined,
        category: String(values.category ?? 'general').trim() || 'general',
        acl: splitAcl(values.acl),
        tags: tags.length ? tags : undefined,
      });
    },
    onSuccess: async (res) => {
      message.success(t('ai.rag.uploaded', { chunks: res.chunks }));
      if (res.warnings?.length) message.warning(t('ai.rag.uploadWarnings', { items: res.warnings.join('；') }));
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['ai', 'rag', 'documents'] }),
        qc.invalidateQueries({ queryKey: ['ai', 'rag', 'spaces'] }),
      ]);
      onClose();
    },
    onError: (err) => message.error(err instanceof Error ? err.message : t('ai.config.failed')),
  });
  return (
    <Modal open title={t('ai.rag.uploadTitle')} width={580} footer={null} onCancel={onClose} destroyOnHidden>
      <Form form={form} layout="vertical"
        initialValues={{ spaceId: defaultSpaceId ?? spaces[0]?.id, title: '', category: 'general', tags: [], acl: '' }}
        onFinish={(v) => upload.mutate(v)}>
        <Form.Item label={t('ai.rag.spaces')} name="spaceId" rules={[{ required: true }]}>
          <Select options={spaces.map(s => ({ value: s.id, label: s.name }))} />
        </Form.Item>
        <Form.Item label={t('ai.rag.uploadFile')} required extra={t('ai.rag.uploadHint')}>
          <Upload
            accept={KB_UPLOAD_ACCEPT}
            maxCount={1}
            fileList={fileList}
            beforeUpload={() => false}
            onChange={({ fileList: next }) => setFileList(next.slice(-1))}
          >
            <Button icon={<CloudUploadOutlined />}>{t('ai.rag.uploadPick')}</Button>
          </Upload>
        </Form.Item>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
          <Form.Item label={t('ai.rag.docTitleOptional')} name="title">
            <Input maxLength={200} placeholder={t('ai.rag.docTitleAuto')} />
          </Form.Item>
          <Form.Item label={t('ai.rag.docCategory')} name="category">
            <Input maxLength={60} />
          </Form.Item>
        </div>
        <Form.Item label={t('ai.rag.docTags')} name="tags">
          <Select mode="tags" tokenSeparators={[',', '，']} open={false} suffixIcon={null} placeholder={t('ai.rag.docTagsPlaceholder')} />
        </Form.Item>
        <Form.Item label={t('ai.rag.docAcl')} name="acl">
          <Input maxLength={1000} placeholder="admin, finance" />
        </Form.Item>
        <Space>
          <Button type="primary" htmlType="submit" loading={upload.isPending}>
            {upload.isPending ? t('ai.rag.uploading') : t('common.save')}
          </Button>
          <Button onClick={onClose}>{t('common.cancel')}</Button>
        </Space>
      </Form>
    </Modal>
  );
}

/* ---------- 新增 URL 文档 ---------- */

export function UrlModal({ defaultSpaceId, spaces, onClose }: {
  defaultSpaceId: string | undefined;
  spaces: RagSpace[];
  onClose: () => void;
}) {
  const { message } = App.useApp();
  const { t } = useI18n();
  const qc = useQueryClient();
  const [form] = Form.useForm();
  const save = useMutation({
    mutationFn: (values: Record<string, unknown>) => {
      const tags = Array.isArray(values.tags)
        ? (values.tags as unknown[]).map(v => String(v).trim()).filter(Boolean)
        : [];
      return ragApi.createUrlDocument({
        spaceId: String(values.spaceId),
        sourceUrl: String(values.sourceUrl ?? '').trim(),
        title: String(values.title ?? '').trim() || undefined,
        category: String(values.category ?? 'general').trim() || undefined,
        tags: tags.length ? tags : undefined,
        acl: splitAcl(values.acl),
        enabled: values.enabled !== false,
        syncIntervalMinutes: Number(values.syncIntervalMinutes ?? 0),
      });
    },
    onSuccess: async (res) => {
      message.success(t('ai.rag.urlCreated', { chunks: res.chunks }));
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['ai', 'rag', 'documents'] }),
        qc.invalidateQueries({ queryKey: ['ai', 'rag', 'spaces'] }),
      ]);
      onClose();
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : t('ai.config.failed')),
  });
  return (
    <Modal open title={t('ai.rag.urlAdd')} width={580} footer={null} onCancel={onClose} destroyOnHidden>
      <Form form={form} layout="vertical"
        initialValues={{ spaceId: defaultSpaceId ?? spaces[0]?.id, sourceUrl: '', title: '', category: 'general', tags: [], acl: '', syncIntervalMinutes: 0, enabled: true }}
        onFinish={(v) => save.mutate(v)}>
        <Form.Item label={t('ai.rag.spaces')} name="spaceId" rules={[{ required: true }]}>
          <Select options={spaces.map(s => ({ value: s.id, label: s.name }))} />
        </Form.Item>
        <Form.Item label={t('ai.rag.urlLabel')} name="sourceUrl" rules={[{ required: true }]} extra={t('ai.rag.urlHint')}>
          <Input maxLength={1000} placeholder="https://example.com/policy" />
        </Form.Item>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
          <Form.Item label={t('ai.rag.docTitleOptional')} name="title">
            <Input maxLength={200} placeholder={t('ai.rag.docTitleAuto')} />
          </Form.Item>
          <Form.Item label={t('ai.rag.docCategory')} name="category">
            <Input maxLength={60} />
          </Form.Item>
        </div>
        <Form.Item label={t('ai.rag.docTags')} name="tags">
          <Select mode="tags" tokenSeparators={[',', '，']} open={false} suffixIcon={null} placeholder={t('ai.rag.docTagsPlaceholder')} />
        </Form.Item>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
          <Form.Item label={t('ai.rag.syncInterval')} name="syncIntervalMinutes" extra={t('ai.rag.syncIntervalHint')}>
            <InputNumber min={0} max={10080} step={60} style={{ width: '100%' }} />
          </Form.Item>
          <Form.Item label={t('ai.rag.docAcl')} name="acl">
            <Input maxLength={1000} placeholder="admin, finance" />
          </Form.Item>
        </div>
        <Form.Item label={t('ai.rag.enabled')} name="enabled" valuePropName="checked">
          <Switch />
        </Form.Item>
        <Space>
          <Button type="primary" htmlType="submit" loading={save.isPending}>{t('common.save')}</Button>
          <Button onClick={onClose}>{t('common.cancel')}</Button>
        </Space>
      </Form>
    </Modal>
  );
}

/* ---------- 批量导入 ---------- */

export function ImportModal({ defaultSpaceId, spaces, onClose }: {
  defaultSpaceId: string | undefined;
  spaces: RagSpace[];
  onClose: () => void;
}) {
  const { message } = App.useApp();
  const { t } = useI18n();
  const qc = useQueryClient();
  const [form] = Form.useForm();
  const [text, setText] = useState('');
  const importDocs = useMutation({
    mutationFn: (values: Record<string, unknown>) => ragApi.importDocuments({
      spaceId: String(values.spaceId),
      format: (values.format as 'auto' | 'json' | 'csv') ?? 'auto',
      text,
    }),
    onSuccess: async (res) => {
      message.success(t('ai.rag.importDone', { created: res.created, updated: res.updated, skipped: res.skipped }));
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['ai', 'rag', 'documents'] }),
        qc.invalidateQueries({ queryKey: ['ai', 'rag', 'spaces'] }),
      ]);
      onClose();
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : t('ai.config.failed')),
  });
  const pickFile = (file: File) => {
    file.text()
      .then((content) => setText(content))
      .catch(() => message.error(t('ai.config.failed')));
    return false;
  };
  return (
    <Modal open title={t('ai.rag.importTitle')} width={640} footer={null} onCancel={onClose} destroyOnHidden>
      <Form form={form} layout="vertical" initialValues={{ spaceId: defaultSpaceId ?? spaces[0]?.id, format: 'auto' }}
        onFinish={(v) => {
          if (!text.trim()) {
            message.warning(t('ai.rag.importEmptyText'));
            return;
          }
          importDocs.mutate(v);
        }}>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
          <Form.Item label={t('ai.rag.spaces')} name="spaceId" rules={[{ required: true }]}>
            <Select options={spaces.map(s => ({ value: s.id, label: s.name }))} />
          </Form.Item>
          <Form.Item label={t('ai.rag.importFormat')} name="format" extra={t('ai.rag.importFormatHint')}>
            <Select options={[
              { value: 'auto', label: 'Auto' },
              { value: 'json', label: 'JSON' },
              { value: 'csv', label: 'CSV' },
            ]} />
          </Form.Item>
        </div>
        <Form.Item label={t('ai.rag.importContent')} extra={t('ai.rag.importHint')}>
          <Input.TextArea rows={10} value={text} onChange={(e) => setText(e.target.value)}
            placeholder='[{"externalId":"HR-001","title":"差旅制度","category":"finance","content":"..."}]' />
        </Form.Item>
        <Upload accept=".json,.csv,.txt" maxCount={1} showUploadList={false} beforeUpload={pickFile}>
          <Button icon={<FileTextOutlined />} size="small" style={{ marginBottom: 14 }}>{t('ai.rag.importPickFile')}</Button>
        </Upload>
        <div>
          <Space>
            <Button type="primary" htmlType="submit" loading={importDocs.isPending}>{t('ai.rag.importBtn')}</Button>
            <Button onClick={onClose}>{t('common.cancel')}</Button>
          </Space>
        </div>
      </Form>
    </Modal>
  );
}

/* ---------- 批量移动 / 批量标签 ---------- */

export function BatchMoveModal({ ids, spaces, onClose }: { ids: string[]; spaces: RagSpace[]; onClose: () => void }) {
  const { message } = App.useApp();
  const { t } = useI18n();
  const qc = useQueryClient();
  const [spaceId, setSpaceId] = useState<string>(spaces[0]?.id ?? '');
  const move = useMutation({
    mutationFn: () => ragApi.batchDocuments({ action: 'move', ids, spaceId }),
    onSuccess: async (res) => {
      message.success(t('ai.rag.batchDone', { n: res.affected }));
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['ai', 'rag', 'documents'] }),
        qc.invalidateQueries({ queryKey: ['ai', 'rag', 'spaces'] }),
      ]);
      onClose();
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : t('ai.config.failed')),
  });
  return (
    <Modal open title={t('ai.rag.batchMoveTitle', { n: ids.length })} width={440}
      onCancel={onClose} onOk={() => move.mutate()} confirmLoading={move.isPending} okText={t('common.confirm')} cancelText={t('common.cancel')}>
      <Select
        style={{ width: '100%' }}
        value={spaceId || undefined}
        onChange={setSpaceId}
        placeholder={t('ai.rag.batchMoveTarget')}
        options={spaces.map(s => ({ value: s.id, label: `${s.name}（${s.documents}）` }))}
      />
    </Modal>
  );
}

export function BatchTagsModal({ ids, onClose }: { ids: string[]; onClose: () => void }) {
  const { message } = App.useApp();
  const { t } = useI18n();
  const qc = useQueryClient();
  const [tagAction, setTagAction] = useState<'add' | 'remove' | 'set'>('add');
  const [tags, setTags] = useState<string[]>([]);
  const apply = useMutation({
    mutationFn: () => ragApi.batchDocuments({ action: 'tags', ids, tags, tagAction }),
    onSuccess: async (res) => {
      message.success(t('ai.rag.batchDone', { n: res.affected }));
      await qc.invalidateQueries({ queryKey: ['ai', 'rag', 'documents'] });
      onClose();
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : t('ai.config.failed')),
  });
  return (
    <Modal open title={t('ai.rag.batchTagsTitle', { n: ids.length })} width={460}
      onCancel={onClose}
      onOk={() => {
        if (!tags.length) {
          message.warning(t('ai.rag.docTagsPlaceholder'));
          return;
        }
        apply.mutate();
      }}
      confirmLoading={apply.isPending} okText={t('common.confirm')} cancelText={t('common.cancel')}>
      <Space direction="vertical" style={{ width: '100%' }} size={12}>
        <Select
          style={{ width: '100%' }}
          value={tagAction}
          onChange={setTagAction}
          options={[
            { value: 'add', label: t('ai.rag.tagAction.add') },
            { value: 'remove', label: t('ai.rag.tagAction.remove') },
            { value: 'set', label: t('ai.rag.tagAction.set') },
          ]}
        />
        <Select
          mode="tags"
          style={{ width: '100%' }}
          tokenSeparators={[',', '，']}
          open={false}
          suffixIcon={null}
          value={tags}
          onChange={setTags}
          placeholder={t('ai.rag.docTagsPlaceholder')}
        />
      </Space>
    </Modal>
  );
}

/* ---------- 检索测试 ---------- */

export function SearchModal({ defaultSpaceId, spaces, onClose }: {
  defaultSpaceId: string | undefined;
  spaces: RagSpace[];
  onClose: () => void;
}) {
  const { message } = App.useApp();
  const { t } = useI18n();
  const [question, setQuestion] = useState('');
  const [spaceIds, setSpaceIds] = useState<string[]>(defaultSpaceId ? [defaultSpaceId] : []);
  const [mode, setMode] = useState<RagSearchMode>('hybrid');
  const [result, setResult] = useState<RagSearchResult | null>(null);
  const run = useMutation({
    mutationFn: () => ragApi.search({
      question: question.trim(),
      spaceIds: spaceIds.length ? spaceIds : undefined,
      limit: 8,
      mode,
    }),
    onSuccess: setResult,
    onError: (err) => message.error(err instanceof ApiError ? err.message : t('ai.config.failed')),
  });
  return (
    <Modal open title={t('ai.rag.searchTitle')} width={780} footer={null} onCancel={onClose} destroyOnHidden>
      <Space direction="vertical" style={{ width: '100%' }} size={12}>
        <Input.TextArea rows={2} value={question} onChange={(e) => setQuestion(e.target.value)} placeholder={t('ai.rag.searchQuestion')} maxLength={1000} />
        <Space wrap>
          <Select
            mode="multiple"
            allowClear
            style={{ minWidth: 220 }}
            placeholder={t('ai.rag.spaceAll')}
            value={spaceIds}
            onChange={setSpaceIds}
            options={spaces.map(s => ({ value: s.id, label: s.name }))}
          />
          <Select
            style={{ width: 150 }}
            value={mode}
            onChange={setMode}
            options={[
              { value: 'hybrid', label: t('ai.rag.mode.hybrid') },
              { value: 'keyword', label: t('ai.rag.mode.keyword') },
              { value: 'vector', label: t('ai.rag.mode.vector') },
            ]}
          />
          <Button type="primary" icon={<SearchOutlined />} loading={run.isPending} disabled={!question.trim()} onClick={() => run.mutate()}>
            {t('ai.rag.searchBtn')}
          </Button>
        </Space>
        {!result ? (
          <Text type="secondary" style={{ fontSize: 12 }}>{t('ai.rag.searchEmpty')}</Text>
        ) : (
          <>
            <Space wrap>
              <Tag bordered={false} color={result.insufficient ? 'orange' : 'green'}>
                {result.insufficient ? t('ai.rag.searchInsufficient') : t('ai.rag.searchEnough')}
              </Tag>
              <Text type="secondary" style={{ fontSize: 12 }}>
                {t('ai.rag.searchCoverage', { coverage: result.coverage, candidates: result.candidates })}
              </Text>
            </Space>
            {result.hits.length === 0 ? (
              <Text type="secondary">{t('ai.rag.searchNoHit')}</Text>
            ) : result.hits.map((hit: RagHit, i) => (
              <div key={`${hit.chunkId}-${i}`} style={{ border: '1px solid #E2E8F0', borderRadius: 10, padding: '10px 12px', background: '#FFFFFF' }}>
                <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                  <Tag bordered={false} color="blue" style={{ margin: 0 }}>[{i + 1}]</Tag>
                  <Text strong style={{ fontSize: 13 }}>{hit.title}</Text>
                  {hit.heading && <Text type="secondary" style={{ fontSize: 12 }}>· {hit.heading}</Text>}
                  <Tag bordered={false} style={{ margin: 0 }}>{hit.category}</Tag>
                </div>
                <div style={{ fontSize: 12.5, color: '#334155', margin: '6px 0', whiteSpace: 'pre-wrap', lineHeight: 1.6 }}>{hit.excerpt}</div>
                <Text type="secondary" className="num" style={{ fontSize: 11 }}>
                  {t('ai.rag.searchHitScore', { rrf: hit.rrf, bm25: hit.bm25, vector: hit.vector, coverage: hit.coverage })}
                </Text>
              </div>
            ))}
          </>
        )}
      </Space>
    </Modal>
  );
}

/* ---------- 效果评测 ---------- */

export function EvalModal({ onClose }: { onClose: () => void }) {
  const { message } = App.useApp();
  const { t } = useI18n();
  const [raw, setRaw] = useState('');
  const [result, setResult] = useState<RagEvaluateResult | null>(null);
  const run = useMutation({
    mutationFn: (cases: { question: string; expectedDocIds: string[] }[]) => ragApi.evaluate(cases),
    onSuccess: setResult,
    onError: (err) => message.error(err instanceof ApiError ? err.message : t('ai.config.failed')),
  });
  const submit = () => {
    const cases = raw.split('\n').map(line => line.trim()).filter(Boolean).map((line) => {
      const [q, ids] = line.split('|');
      return {
        question: (q ?? '').trim(),
        expectedDocIds: (ids ?? '').split(/[,，]/).map(s => s.trim()).filter(Boolean),
      };
    }).filter(c => c.question && c.expectedDocIds.length);
    if (!cases.length) {
      message.warning(t('ai.rag.evalEmpty'));
      return;
    }
    run.mutate(cases);
  };
  const percent = (n: number) => `${Math.round(n * 1000) / 10}%`;
  return (
    <Modal open title={t('ai.rag.evalTitle')} width={720} footer={null} onCancel={onClose} destroyOnHidden>
      <Space direction="vertical" style={{ width: '100%' }} size={12}>
        <Text type="secondary" style={{ fontSize: 12 }}>{t('ai.rag.evalDesc')}</Text>
        <Input.TextArea rows={5} value={raw} onChange={(e) => setRaw(e.target.value)} placeholder={t('ai.rag.evalPlaceholder')} />
        <Button type="primary" icon={<ExperimentOutlined />} loading={run.isPending} onClick={submit}>{t('ai.rag.evalBtn')}</Button>
        {result && (
          <>
            <Space wrap size={12}>
              <Tag bordered={false} color="geekblue">{t('ai.rag.evalRecall')}：{percent(result.recall)}</Tag>
              <Tag bordered={false} color="blue">{t('ai.rag.evalMrr')}：{result.mrr.toFixed(3)}</Tag>
              <Tag bordered={false} color="cyan">{t('ai.rag.evalNdcg')}：{result.ndcg.toFixed(3)}</Tag>
            </Space>
            <Table
              size="small"
              rowKey={(_, i) => String(i)}
              pagination={false}
              scroll={{ x: 'max-content' }}
              dataSource={result.details}
              columns={[
                { title: t('ai.rag.searchQuestion'), dataIndex: 'question' },
                {
                  title: t('ai.rag.evalResult'),
                  dataIndex: 'hit',
                  width: 90,
                  render: (v: boolean) => (
                    <Tag bordered={false} color={v ? 'green' : 'red'} style={{ margin: 0 }}>
                      {t(v ? 'ai.rag.evalHit' : 'ai.rag.evalMiss')}
                    </Tag>
                  ),
                },
                {
                  title: t('ai.rag.evalFirstRank'),
                  dataIndex: 'firstRank',
                  width: 120,
                  render: (v: number | null) => (v ? `#${v}` : '—'),
                },
              ]}
            />
          </>
        )}
      </Space>
    </Modal>
  );
}

/* ---------- 同步日志 ---------- */

export function SyncLogDrawer({ spaceId, spaces, onClose }: {
  spaceId?: string;
  spaces: RagSpace[];
  onClose: () => void;
}) {
  const { t } = useI18n();
  const [filter, setFilter] = useState(spaceId ?? '');
  const log = useQuery({
    queryKey: ['ai', 'rag', 'sync-log', filter],
    queryFn: () => ragApi.syncLog(50, filter || undefined),
  });
  return (
    <Drawer open title={t('ai.rag.syncLog')} placement="right" width="min(520px, 100vw)" onClose={onClose}>
      <Select
        allowClear
        style={{ width: '100%', marginBottom: 12 }}
        placeholder={t('ai.rag.spaceAll')}
        value={filter || undefined}
        onChange={(v) => setFilter(v ?? '')}
        options={spaces.map(s => ({ value: s.id, label: s.name }))}
      />
      {log.isLoading ? (
        <div style={{ textAlign: 'center', padding: 24 }}><Spin /></div>
      ) : !log.data?.length ? (
        <Text type="secondary">{t('ai.rag.syncEmpty')}</Text>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {log.data.map((item: RagSyncLogItem) => (
            <div key={item.id} style={{ border: '1px solid #E2E8F0', borderRadius: 10, padding: '10px 12px' }}>
              <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                <Tag bordered={false} color={item.action === 'delete' ? 'red' : item.action === 'create' ? 'green' : 'blue'} style={{ margin: 0 }}>
                  {item.action}
                </Tag>
                <Tag bordered={false} color={item.status === 'OK' || item.status === 'SUCCESS' ? 'green' : 'orange'} style={{ margin: 0 }}>
                  {item.status}
                </Tag>
                <span className="num" style={{ fontSize: 12, color: '#64748B' }}>{formatTime(item.createdAt)}</span>
              </div>
              {item.detail && Object.keys(item.detail).length > 0 && (
                <div style={{ marginTop: 6, fontSize: 12, color: '#475569', wordBreak: 'break-all' }}>
                  {Object.entries(item.detail).map(([k, v]) => `${k}: ${typeof v === 'string' ? v : JSON.stringify(v)}`).join(' · ')}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </Drawer>
  );
}

/* ---------- 替换文件 ---------- */

export function ReplaceFileModal({ doc, onClose }: { doc: { id: string; label: string }; onClose: () => void }) {
  const { message } = App.useApp();
  const { t } = useI18n();
  const qc = useQueryClient();
  const [fileList, setFileList] = useState<UploadFile[]>([]);
  const replace = useMutation({
    mutationFn: async () => {
      const file = fileList[0]?.originFileObj as File | undefined;
      if (!file) throw new Error(t('ai.rag.uploadNoFile'));
      if (file.size > 8 * 1024 * 1024) throw new Error(t('ai.rag.uploadTooLarge'));
      const contentBase64 = await readBase64(file);
      return ragApi.replaceFile(doc.id, { fileName: file.name, mimeType: file.type || undefined, contentBase64 });
    },
    onSuccess: async (res) => {
      message.success(t('ai.rag.fileReplaced', { chunks: res.chunks, version: res.version }));
      if (res.warnings?.length) message.warning(t('ai.rag.uploadWarnings', { items: res.warnings.join('；') }));
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['ai', 'rag', 'documents'] }),
        qc.invalidateQueries({ queryKey: ['ai', 'rag', 'document', doc.id] }),
        qc.invalidateQueries({ queryKey: ['ai', 'rag', 'versions', doc.id] }),
      ]);
      onClose();
    },
    onError: (err) => message.error(err instanceof Error ? err.message : t('ai.config.failed')),
  });
  return (
    <Modal open title={t('ai.rag.replaceFile')} width={520} footer={null} onCancel={onClose} destroyOnHidden>
      <Space direction="vertical" style={{ width: '100%' }} size={12}>
        <Text type="secondary" style={{ fontSize: 12 }}>
          {t('ai.rag.replaceFileHint', { name: doc.label })}
        </Text>
        <Upload
          accept={KB_UPLOAD_ACCEPT}
          maxCount={1}
          fileList={fileList}
          beforeUpload={() => false}
          onChange={({ fileList: next }) => setFileList(next.slice(-1))}
        >
          <Button icon={<CloudUploadOutlined />}>{t('ai.rag.uploadPick')}</Button>
        </Upload>
        <Space>
          <Button type="primary" loading={replace.isPending} onClick={() => replace.mutate()}>
            {t('ai.rag.replaceFileConfirm')}
          </Button>
          <Button onClick={onClose}>{t('common.cancel')}</Button>
        </Space>
      </Space>
    </Modal>
  );
}

/* ---------- 版本内容预览 ---------- */

export function VersionModal({ docId, version, onClose }: { docId: string; version: number; onClose: () => void }) {
  const { t } = useI18n();
  const detail = useQuery<RagDocumentVersionDetail>({
    queryKey: ['ai', 'rag', 'version', docId, version],
    queryFn: () => ragApi.version(docId, version),
  });
  return (
    <Modal open title={t('ai.rag.versionPreview', { version })} width={760} footer={null} onCancel={onClose} destroyOnHidden>
      {detail.isLoading ? (
        <div style={{ textAlign: 'center', padding: 24 }}><Spin /></div>
      ) : !detail.data ? (
        <Text type="secondary">{t('ai.config.failed')}</Text>
      ) : (
        <Space direction="vertical" style={{ width: '100%' }} size={10}>
          <Space wrap size={8}>
            <Text strong>{detail.data.title}</Text>
            <Tag bordered={false}>{detail.data.category}</Tag>
            <Tag bordered={false} color="geekblue">v{detail.data.version}</Tag>
            {detail.data.active && <Tag bordered={false} color="green">{t('ai.rag.versionActive')}</Tag>}
            <Text type="secondary" style={{ fontSize: 12 }}>{formatTime(detail.data.createdAt)}</Text>
            <Text type="secondary" style={{ fontSize: 12 }}>{formatBytes(detail.data.fileSize)}</Text>
          </Space>
          {detail.data.note && <Text type="secondary" style={{ fontSize: 12 }}>{t('ai.rag.docNote')}：{detail.data.note}</Text>}
          <div className="nx-kb-content-view">{detail.data.content}</div>
        </Space>
      )}
    </Modal>
  );
}

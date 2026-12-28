import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  App, Button, Card, Empty, Form, Input, Modal, Popconfirm, Segmented, Select, Space, Switch, Table, Tag, Typography,
} from 'antd';
import {
  CopyOutlined, DeleteOutlined, DownloadOutlined, EditOutlined, PlusOutlined, SearchOutlined, UploadOutlined,
} from '@ant-design/icons';
import { useRef, useState, type ChangeEvent } from 'react';
import { useI18n } from '../../i18n';
import { ApiError, chatApi, type AiPromptLibraryInput, type AiPromptLibraryItem } from '../../services/api';
import { dateStamp, downloadJsonFile } from './exportUtils';

const { Text } = Typography;

type LibraryFormValues = {
  title: string;
  description?: string;
  kind: 'prompt' | 'question';
  tags?: string[];
  content: string;
  enabled: boolean;
};

export function AiLibraryPanel() {
  const { message } = App.useApp();
  const { t } = useI18n();
  const qc = useQueryClient();
  const [keyword, setKeyword] = useState('');
  const [kind, setKind] = useState<'all' | 'prompt' | 'question'>('all');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<AiPromptLibraryItem | null>(null);
  const [form] = Form.useForm<LibraryFormValues>();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const listQuery = useQuery({
    queryKey: ['ai', 'promptLibrary', 'manage', keyword.trim(), kind],
    queryFn: () => chatApi.promptLibrary({
      keyword: keyword.trim() || undefined,
      kind: kind === 'all' ? undefined : kind,
      includeDisabled: true,
    }),
  });
  const items = listQuery.data?.items ?? [];
  const enabledCount = items.filter(item => item.enabled).length;
  const promptCount = items.filter(item => item.kind !== 'question').length;
  const questionCount = items.filter(item => item.kind === 'question').length;
  const invalidate = () => qc.invalidateQueries({ queryKey: ['ai', 'promptLibrary'] });

  const save = useMutation({
    mutationFn: (values: LibraryFormValues) => {
      const body: AiPromptLibraryInput = {
        title: values.title.trim(),
        description: values.description?.trim() || null,
        content: values.content.trim(),
        kind: values.kind,
        tags: values.tags ?? [],
        enabled: values.enabled,
      };
      return editing ? chatApi.updatePromptItem(editing.id, body) : chatApi.createPromptItem(body);
    },
    onSuccess: async () => {
      message.success(t('ai.library.saved'));
      setModalOpen(false);
      setEditing(null);
      await invalidate();
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : t('ai.config.failed')),
  });

  const remove = useMutation({
    mutationFn: (id: string) => chatApi.deletePromptItem(id),
    onSuccess: async () => {
      message.success(t('ai.library.deleted'));
      await invalidate();
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : t('ai.config.failed')),
  });

  const toggle = useMutation({
    mutationFn: (vars: { id: string; enabled: boolean }) =>
      chatApi.updatePromptItem(vars.id, { enabled: vars.enabled }),
    onSuccess: async () => {
      message.success(t('ai.library.toggleDone'));
      await invalidate();
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : t('ai.config.failed')),
  });

  const duplicate = useMutation({
    mutationFn: (item: AiPromptLibraryItem) => chatApi.createPromptItem({
      title: `${item.title} ${t('ai.library.copySuffix')}`.slice(0, 120),
      description: item.description,
      content: item.content,
      kind: item.kind === 'question' ? 'question' : 'prompt',
      tags: item.tags ?? [],
      enabled: item.enabled,
    }),
    onSuccess: async () => {
      message.success(t('ai.library.saved'));
      await invalidate();
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : t('ai.config.failed')),
  });

  const importItems = useMutation({
    mutationFn: (payload: AiPromptLibraryInput[]) => chatApi.importPromptItems(payload),
    onSuccess: async (res) => {
      message.success(t('ai.library.importDone', { imported: res.imported, skipped: res.skipped }));
      await invalidate();
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : t('ai.library.importFailed')),
  });

  const exportJson = () => {
    if (!items.length) return;
    downloadJsonFile(`ai-prompt-library-${dateStamp()}.json`, {
      items: items.map(item => ({
        title: item.title,
        description: item.description,
        content: item.content,
        kind: item.kind === 'question' ? 'question' : 'prompt',
        tags: item.tags ?? [],
        enabled: item.enabled,
      })),
    });
  };

  const handleImportFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    if (file.size > 1024 * 1024) {
      message.error(t('ai.library.importTooLarge'));
      return;
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(await file.text());
    } catch {
      message.error(t('ai.library.importInvalid'));
      return;
    }
    const rawList = Array.isArray(parsed)
      ? parsed
      : parsed && typeof parsed === 'object' && Array.isArray((parsed as { items?: unknown }).items)
        ? (parsed as { items: unknown[] }).items
        : null;
    if (!rawList) {
      message.error(t('ai.library.importInvalid'));
      return;
    }
    const payload: AiPromptLibraryInput[] = [];
    for (const entry of rawList) {
      if (!entry || typeof entry !== 'object') continue;
      const record = entry as Record<string, unknown>;
      const title = typeof record.title === 'string' ? record.title.trim() : '';
      const content = typeof record.content === 'string' ? record.content.trim() : '';
      if (!title || content.length < 2) continue;
      payload.push({
        title: title.slice(0, 120),
        description: typeof record.description === 'string' && record.description.trim()
          ? record.description.trim().slice(0, 500)
          : null,
        content: content.slice(0, 8000),
        kind: record.kind === 'question' ? 'question' : 'prompt',
        tags: Array.isArray(record.tags)
          ? record.tags
            .filter((tag): tag is string => typeof tag === 'string' && Boolean(tag.trim()))
            .map(tag => tag.trim().slice(0, 30))
            .slice(0, 10)
          : [],
        enabled: record.enabled !== false,
      });
    }
    if (!payload.length) {
      message.error(t('ai.library.importInvalid'));
      return;
    }
    if (payload.length > 100) {
      message.error(t('ai.library.importTooMany', { max: 100 }));
      return;
    }
    importItems.mutate(payload);
  };

  const openCreate = () => {
    setEditing(null);
    form.resetFields();
    form.setFieldsValue({ kind: 'prompt', enabled: true, tags: [] });
    setModalOpen(true);
  };

  const openEdit = (item: AiPromptLibraryItem) => {
    setEditing(item);
    form.setFieldsValue({
      title: item.title,
      description: item.description ?? '',
      kind: item.kind === 'question' ? 'question' : 'prompt',
      tags: item.tags ?? [],
      content: item.content,
      enabled: item.enabled,
    });
    setModalOpen(true);
  };

  return (
    <Card
      size="small"
      title={t('ai.library.manageTitle')}
      extra={(
        <Space wrap>
          <Input
            allowClear
            size="small"
            prefix={<SearchOutlined style={{ color: '#94A3B8' }} />}
            placeholder={t('ai.library.searchPlaceholder')}
            value={keyword}
            onChange={(e) => setKeyword(e.target.value)}
            style={{ width: 180 }}
          />
          <Segmented
            size="small"
            value={kind}
            onChange={(value) => setKind(value as 'all' | 'prompt' | 'question')}
            options={[
              { value: 'all', label: t('ai.library.kindAll') },
              { value: 'prompt', label: t('ai.library.kindPrompt') },
              { value: 'question', label: t('ai.library.kindQuestion') },
            ]}
          />
          <Button
            size="small"
            icon={<UploadOutlined />}
            loading={importItems.isPending}
            onClick={() => fileInputRef.current?.click()}
          >
            {t('ai.library.import')}
          </Button>
          <Button size="small" icon={<DownloadOutlined />} disabled={!items.length} onClick={exportJson}>
            {t('ai.library.export')}
          </Button>
          <Button type="primary" size="small" icon={<PlusOutlined />} onClick={openCreate}>
            {t('ai.library.new')}
          </Button>
          <input
            ref={fileInputRef}
            type="file"
            accept=".json,application/json"
            style={{ display: 'none' }}
            onChange={(e) => void handleImportFile(e)}
          />
        </Space>
      )}
    >
      <div style={{ fontSize: 12.5, color: '#64748B', marginBottom: 10 }}>{t('ai.library.manageHint')}</div>
      <Space size={[6, 6]} wrap style={{ marginBottom: 10 }}>
        <Tag bordered={false} color="blue" style={{ margin: 0 }}>{t('ai.library.kindPrompt')}: {promptCount}</Tag>
        <Tag bordered={false} color="purple" style={{ margin: 0 }}>{t('ai.library.kindQuestion')}: {questionCount}</Tag>
        <Tag bordered={false} color="green" style={{ margin: 0 }}>{t('ai.library.statusEnabled')}: {enabledCount}</Tag>
        <Tag bordered={false} style={{ margin: 0 }}>{t('ai.library.statusDisabled')}: {items.length - enabledCount}</Tag>
      </Space>
      <Table<AiPromptLibraryItem>
        size="small"
        rowKey="id"
        loading={listQuery.isLoading}
        dataSource={items}
        scroll={{ x: 1040 }}
        locale={{ emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={t('ai.library.empty')} /> }}
        pagination={{ pageSize: 10, showSizeChanger: false }}
        expandable={{
          expandedRowRender: (row) => (
            <div className="nx-ai-library-content" style={{ maxHeight: 220, overflow: 'auto' }}>{row.content}</div>
          ),
        }}
        columns={[
          {
            title: t('ai.library.colTitle'),
            key: 'title',
            width: 220,
            render: (_: unknown, row) => (
              <div>
                <div style={{ fontWeight: 600 }}>{row.title}</div>
                {row.description && (
                  <Text type="secondary" style={{ fontSize: 12 }} ellipsis={{ tooltip: row.description }}>{row.description}</Text>
                )}
              </div>
            ),
          },
          {
            title: t('ai.library.colKind'),
            dataIndex: 'kind',
            width: 90,
            render: (value: string) => (
              <Tag bordered={false} color={value === 'question' ? 'purple' : 'blue'} style={{ margin: 0 }}>
                {t(value === 'question' ? 'ai.library.kindQuestion' : 'ai.library.kindPrompt')}
              </Tag>
            ),
          },
          {
            title: t('ai.library.colTags'),
            dataIndex: 'tags',
            width: 160,
            render: (value: string[]) => value?.length
              ? <Space size={4} wrap>{value.map(tag => <Tag key={tag} bordered={false} style={{ margin: 0 }}>{tag}</Tag>)}</Space>
              : <Text type="secondary">—</Text>,
          },
          {
            title: t('ai.library.colUsage'),
            dataIndex: 'usageCount',
            width: 90,
            align: 'right',
            className: 'num',
          },
          {
            title: t('ai.library.colStatus'),
            dataIndex: 'enabled',
            width: 90,
            render: (value: boolean, row) => (
              <Switch
                size="small"
                checked={value}
                loading={toggle.isPending && toggle.variables?.id === row.id}
                onChange={(enabled) => toggle.mutate({ id: row.id, enabled })}
              />
            ),
          },
          {
            title: t('ai.library.colUpdated'),
            dataIndex: 'updatedAt',
            width: 160,
            render: (value: string) => (
              <span className="num" style={{ fontSize: 12 }}>
                {new Date(value).toLocaleString('zh-CN', { hour12: false })}
              </span>
            ),
          },
          {
            title: t('common.actions'),
            key: 'actions',
            width: 220,
            render: (_: unknown, row) => (
              <Space size={0}>
                <Button size="small" type="link" icon={<EditOutlined />} onClick={() => openEdit(row)}>
                  {t('ai.library.edit')}
                </Button>
                <Button
                  size="small"
                  type="link"
                  icon={<CopyOutlined />}
                  loading={duplicate.isPending && duplicate.variables?.id === row.id}
                  onClick={() => duplicate.mutate(row)}
                >
                  {t('ai.library.duplicate')}
                </Button>
                <Popconfirm
                  title={t('ai.library.deleteConfirm')}
                  okText={t('common.confirm')}
                  cancelText={t('common.cancel')}
                  onConfirm={() => remove.mutate(row.id)}
                >
                  <Button size="small" type="link" danger icon={<DeleteOutlined />} />
                </Popconfirm>
              </Space>
            ),
          },
        ]}
      />

      <Modal
        open={modalOpen}
        title={editing ? t('ai.library.edit') : t('ai.library.new')}
        okText={t('common.save')}
        cancelText={t('common.cancel')}
        confirmLoading={save.isPending}
        onCancel={() => { setModalOpen(false); setEditing(null); }}
        onOk={() => form.submit()}
        destroyOnHidden
      >
        <Form form={form} layout="vertical" onFinish={(values) => save.mutate(values)}>
          <Form.Item label={t('ai.library.fieldTitle')} name="title" rules={[{ required: true, message: t('ai.library.titleRequired') }]}>
            <Input maxLength={120} showCount />
          </Form.Item>
          <Form.Item label={t('ai.library.fieldDescription')} name="description">
            <Input maxLength={500} />
          </Form.Item>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <Form.Item label={t('ai.library.fieldKind')} name="kind">
              <Select
                options={[
                  { value: 'prompt', label: t('ai.library.kindPrompt') },
                  { value: 'question', label: t('ai.library.kindQuestion') },
                ]}
              />
            </Form.Item>
            <Form.Item label={t('ai.library.fieldEnabled')} name="enabled" valuePropName="checked">
              <Switch />
            </Form.Item>
          </div>
          <Form.Item label={t('ai.library.fieldTags')} name="tags" extra={t('ai.library.fieldTagsHint')}>
            <Select mode="tags" tokenSeparators={[',', '，']} maxTagCount={6} />
          </Form.Item>
          <Form.Item
            label={t('ai.library.fieldContent')}
            name="content"
            rules={[{ required: true, message: t('ai.library.contentRequired') }]}
          >
            <Input.TextArea rows={6} maxLength={8000} showCount />
          </Form.Item>
        </Form>
      </Modal>
    </Card>
  );
}

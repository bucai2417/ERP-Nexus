import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  App, Button, Drawer, Empty, Form, Input, Modal, Popconfirm, Segmented, Select, Space, Spin, Switch, Tag, Typography,
} from 'antd';
import { DeleteOutlined, EditOutlined, PlusOutlined, SearchOutlined } from '@ant-design/icons';
import { useState } from 'react';
import { useI18n } from '../../i18n';
import { ApiError, chatApi, type AiPromptLibraryItem, type AiPromptLibraryInput } from '../../services/api';

const { Text } = Typography;

type LibraryFormValues = {
  title: string;
  description?: string;
  kind: 'prompt' | 'question';
  tags?: string[];
  content: string;
  enabled: boolean;
};

export function PromptLibraryDrawer({ open, onClose, canManage, onUse }: {
  open: boolean;
  onClose: () => void;
  canManage: boolean;
  onUse: (item: AiPromptLibraryItem) => void;
}) {
  const { message } = App.useApp();
  const { t } = useI18n();
  const qc = useQueryClient();
  const [keyword, setKeyword] = useState('');
  const [kind, setKind] = useState<'all' | 'prompt' | 'question'>('all');
  const [includeDisabled, setIncludeDisabled] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<AiPromptLibraryItem | null>(null);
  const [form] = Form.useForm<LibraryFormValues>();

  const listQuery = useQuery({
    queryKey: ['ai', 'promptLibrary', keyword.trim(), kind, includeDisabled],
    queryFn: () => chatApi.promptLibrary({
      keyword: keyword.trim() || undefined,
      kind: kind === 'all' ? undefined : kind,
      includeDisabled: canManage && includeDisabled,
    }),
    enabled: open,
  });
  const items = listQuery.data?.items ?? [];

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

  const use = useMutation({
    mutationFn: (id: string) => chatApi.usePromptItem(id),
    onSuccess: async (_data, id) => {
      await invalidate();
      const hit = items.find(item => item.id === id);
      if (hit) onUse({ ...hit, usageCount: hit.usageCount + 1 });
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : t('ai.config.failed')),
  });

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
    <>
      <Drawer
        open={open}
        onClose={onClose}
        placement="right"
        width="min(560px, 100vw)"
        title={(
          <Space>
            <span>{t('ai.library.title')}</span>
            <Tag bordered={false} color="geekblue">{t('ai.library.teamShared')}</Tag>
          </Space>
        )}
        extra={canManage ? (
          <Button type="primary" size="small" icon={<PlusOutlined />} onClick={openCreate}>
            {t('ai.library.new')}
          </Button>
        ) : null}
      >
        <div style={{ fontSize: 12.5, color: '#64748B', marginBottom: 12 }}>{t('ai.library.desc')}</div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', marginBottom: 12 }}>
          <Input
            allowClear
            size="small"
            prefix={<SearchOutlined style={{ color: '#94A3B8' }} />}
            placeholder={t('ai.library.searchPlaceholder')}
            value={keyword}
            onChange={(e) => setKeyword(e.target.value)}
            style={{ width: 200 }}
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
          {canManage && (
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12, color: '#64748B' }}>
              <Switch size="small" checked={includeDisabled} onChange={setIncludeDisabled} />
              {t('ai.library.includeDisabled')}
            </label>
          )}
        </div>
        {listQuery.isLoading ? (
          <div style={{ textAlign: 'center', padding: 32 }}><Spin /></div>
        ) : listQuery.isError ? (
          <Empty
            image={Empty.PRESENTED_IMAGE_SIMPLE}
            description={listQuery.error instanceof ApiError ? listQuery.error.message : t('ai.config.failed')}
          />
        ) : items.length === 0 ? (
          <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={t('ai.library.empty')} />
        ) : (
          <div className="nx-ai-library-list">
            {items.map((item) => (
              <div key={item.id} className={`nx-ai-library-card${item.enabled ? '' : ' is-disabled'}`}>
                <div className="nx-ai-library-head">
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div className="nx-ai-library-title">{item.title}</div>
                    <Space size={6} wrap style={{ marginTop: 4 }}>
                      <Tag bordered={false} color={item.kind === 'question' ? 'purple' : 'blue'} style={{ margin: 0 }}>
                        {t(item.kind === 'question' ? 'ai.library.kindQuestion' : 'ai.library.kindPrompt')}
                      </Tag>
                      {!item.enabled && (
                        <Tag bordered={false} color="default" style={{ margin: 0 }}>{t('ai.library.disabled')}</Tag>
                      )}
                      {item.tags.map(tag => (
                        <Tag key={tag} bordered={false} style={{ margin: 0 }}>{tag}</Tag>
                      ))}
                      <Text type="secondary" style={{ fontSize: 11 }}>
                        {t('ai.library.usageCount', { n: item.usageCount })}
                      </Text>
                    </Space>
                  </div>
                  <Space size={4}>
                    <Button
                      size="small"
                      type="primary"
                      ghost
                      loading={use.isPending && use.variables === item.id}
                      disabled={!item.enabled}
                      onClick={() => use.mutate(item.id)}
                    >
                      {t('ai.library.use')}
                    </Button>
                    {canManage && (
                      <>
                        <Button size="small" type="text" icon={<EditOutlined />} onClick={() => openEdit(item)} aria-label={t('ai.library.edit')} />
                        <Popconfirm
                          title={t('ai.library.deleteConfirm')}
                          okText={t('common.confirm')}
                          cancelText={t('common.cancel')}
                          onConfirm={() => remove.mutate(item.id)}
                        >
                          <Button size="small" type="text" danger icon={<DeleteOutlined />} aria-label={t('ai.library.delete')} />
                        </Popconfirm>
                      </>
                    )}
                  </Space>
                </div>
                {item.description && <div className="nx-ai-library-desc">{item.description}</div>}
                <div className="nx-ai-library-content">{item.content}</div>
              </div>
            ))}
          </div>
        )}
      </Drawer>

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
    </>
  );
}

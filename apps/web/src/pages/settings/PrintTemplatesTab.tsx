import { useI18n } from '../../i18n';
import { PlusOutlined } from '@ant-design/icons';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { App, Button, Form, Input, Modal, Popconfirm, Select, Space, Table, Tag, Typography } from 'antd';
import { useState } from 'react';
import {
  ApiError, DOCUMENT_ENTITY_LABEL, printApi,
  type DocumentEntityType, type PrintTemplateConfig, type PrintTemplateItem,
} from '../../services/api';

const ENTITY_TYPES = Object.keys(DOCUMENT_ENTITY_LABEL) as DocumentEntityType[];

function pretty(config: unknown) {
  return JSON.stringify(config, null, 2);
}

function TemplateEditorModal({
  row,
  defaults,
  onClose,
}: {
  row: PrintTemplateItem | null;
  defaults: PrintTemplateItem[];
  onClose: () => void;
}) {
  const { message } = App.useApp();
  const { t, locale } = useI18n();
  const qc = useQueryClient();
  const initialType = row?.entityType ?? 'sales-order';
  const defaultConfig = (type: DocumentEntityType) =>
    defaults.find((t) => t.entityType === type && t.isSystem)?.config ?? {
      title: DOCUMENT_ENTITY_LABEL[type],
      headerFields: [],
      lineColumns: [],
    };
  const [entityType, setEntityType] = useState<DocumentEntityType>(initialType);
  const [name, setName] = useState(row?.name ?? '');
  const [json, setJson] = useState(() => pretty(row?.config ?? defaultConfig(initialType)));
  const [form] = Form.useForm<{ name: string }>();

  const save = useMutation({
    mutationFn: async () => {
      if (!name.trim()) throw new Error(t('pt.nameRequired'));
      let config: PrintTemplateConfig;
      try {
        config = JSON.parse(json) as PrintTemplateConfig;
      } catch {
        throw new Error(t('pt.invalidJson'));
      }
      if (!config || typeof config.title !== 'string' || !Array.isArray(config.headerFields) || !Array.isArray(config.lineColumns)) {
        throw new Error(t('pt.invalidShape'));
      }
      return row && row.id
        ? printApi.updateTemplate(row.id, { name: name.trim(), config })
        : printApi.createTemplate({ entityType, name: name.trim(), config });
    },
    onSuccess: async () => {
      message.success(t(row ? 'pt.updated' : 'pt.created'));
      await qc.invalidateQueries({ queryKey: ['print', 'templates'] });
      onClose();
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : err instanceof Error ? err.message : t('pt.saveFailed')),
  });

  return (
    <Modal
      open
      title={t(row ? 'pt.editTitle' : 'pt.newTitle', { name: row?.name ?? '' })}
      width={820}
      okText={t('pt.save')}
      confirmLoading={save.isPending}
      onOk={() => save.mutate()}
      onCancel={onClose}
      destroyOnHidden
    >
      <Form layout="vertical" form={form}>
        <Space style={{ width: '100%' }} size={12} align="start">
          <Form.Item label={t('pt.entityType')} style={{ width: 200 }}>
            <Select
              value={entityType}
              disabled={Boolean(row)}
              options={ENTITY_TYPES.map((code) => ({ value: code, label: t('printEntity.' + code) }))}
              onChange={(v: DocumentEntityType) => {
                setEntityType(v);
                if (!row) setJson(pretty(defaultConfig(v)));
              }}
            />
          </Form.Item>
          <Form.Item label={t('pt.name')} style={{ flex: 1 }} required>
            <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={100} placeholder={t('pt.namePlaceholder')} />
          </Form.Item>
        </Space>
        <Form.Item
          label={t('pt.config')}
          extra={t('pt.configExtra')}
        >
          <Input.TextArea
            value={json}
            onChange={(e) => setJson(e.target.value)}
            rows={16}
            style={{ fontFamily: 'Consolas, Menlo, monospace', fontSize: 12 }}
          />
        </Form.Item>
      </Form>
    </Modal>
  );
}

export function PrintTemplatesTab() {
  const { message } = App.useApp();
  const { t, locale } = useI18n();
  const qc = useQueryClient();
  const [entityFilter, setEntityFilter] = useState<DocumentEntityType>('sales-order');
  const [editor, setEditor] = useState<PrintTemplateItem | null | undefined>(undefined);
  const all = useQuery({ queryKey: ['print', 'templates'], queryFn: () => printApi.templates() });
  const items = (all.data?.items ?? []).filter((item) => item.entityType === entityFilter);
  const defaults = (all.data?.items ?? []).filter((item) => item.isSystem);

  const remove = useMutation({
    mutationFn: (id: string) => printApi.deleteTemplate(id),
    onSuccess: async () => {
      message.success(t('pt.deleted'));
      await qc.invalidateQueries({ queryKey: ['print', 'templates'] });
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : t('pt.deleteFailed')),
  });

  return (
    <div>
      <div style={{ display: 'flex', gap: 8, marginBottom: 12, flexWrap: 'wrap', alignItems: 'center' }}>
        <Select
          style={{ width: 200 }}
          value={entityFilter}
          onChange={(v) => setEntityFilter(v)}
          options={ENTITY_TYPES.map((code) => ({ value: code, label: t('printEntity.' + code) }))}
        />
        <Typography.Text type="secondary">
          {t('pt.hint')}
        </Typography.Text>
        <div style={{ flex: 1 }} />
        <Button type="primary" icon={<PlusOutlined />} onClick={() => setEditor(null)}>
          {t('pt.new')}
        </Button>
      </div>
      <Table<PrintTemplateItem>
        size="small"
        rowKey={(r) => r.id ?? `default-${r.entityType}`}
        loading={all.isLoading}
        dataSource={items}
        pagination={false}
        columns={[
          { title: t('pt.name'), dataIndex: 'name', render: (v: string) => v },
          {
            title: t('pt.column.type'),
            dataIndex: 'isSystem',
            width: 100,
            render: (v: boolean) => (v ? <Tag color="blue">{t('pt.system')}</Tag> : <Tag>{t('pt.custom')}</Tag>),
          },
          { title: t('pt.column.title'), width: 180, render: (_, r) => r.config?.title ?? '—' },
          {
            title: t('pt.column.updatedAt'),
            dataIndex: 'updatedAt',
            width: 170,
            render: (v: string | null) => (v ? new Date(v).toLocaleString(locale, { hour12: false }) : '—'),
          },
          {
            title: t('common.actions'),
            width: 170,
            render: (_, r) =>
              r.isSystem ? (
                <Button size="small" type="link" onClick={() => setEditor(r)}>
                  {t('pt.viewConfig')}
                </Button>
              ) : (
                <Space size={0}>
                  <Button size="small" type="link" onClick={() => setEditor(r)}>
                    {t('common.edit')}
                  </Button>
                  <Popconfirm title={t('pt.deleteConfirm', { name: r.name })} okText={t('common.delete')} onConfirm={() => r.id && remove.mutate(r.id)}>
                    <Button size="small" type="link" danger>
                      {t('common.delete')}
                    </Button>
                  </Popconfirm>
                </Space>
              ),
          },
        ]}
      />
      {editor !== undefined && (
        <TemplateEditorModal
          row={editor}
          defaults={defaults}
          onClose={() => setEditor(undefined)}
        />
      )}
    </div>
  );
}

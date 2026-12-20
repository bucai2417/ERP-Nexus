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
      if (!name.trim()) throw new Error('请填写模板名称');
      let config: PrintTemplateConfig;
      try {
        config = JSON.parse(json) as PrintTemplateConfig;
      } catch {
        throw new Error('配置不是合法的 JSON');
      }
      if (!config || typeof config.title !== 'string' || !Array.isArray(config.headerFields) || !Array.isArray(config.lineColumns)) {
        throw new Error('配置需为对象，并包含 title（字符串）、headerFields（数组）、lineColumns（数组）');
      }
      return row && row.id
        ? printApi.updateTemplate(row.id, { name: name.trim(), config })
        : printApi.createTemplate({ entityType, name: name.trim(), config });
    },
    onSuccess: async () => {
      message.success(row ? '打印模板已更新' : '打印模板已创建');
      await qc.invalidateQueries({ queryKey: ['print', 'templates'] });
      onClose();
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : err instanceof Error ? err.message : '保存失败'),
  });

  return (
    <Modal
      open
      title={row ? `编辑打印模板 · ${row.name}` : '新建打印模板'}
      width={820}
      okText="保存模板"
      confirmLoading={save.isPending}
      onOk={() => save.mutate()}
      onCancel={onClose}
      destroyOnHidden
    >
      <Form layout="vertical" form={form}>
        <Space style={{ width: '100%' }} size={12} align="start">
          <Form.Item label="单据类型" style={{ width: 200 }}>
            <Select
              value={entityType}
              disabled={Boolean(row)}
              options={ENTITY_TYPES.map((t) => ({ value: t, label: DOCUMENT_ENTITY_LABEL[t] }))}
              onChange={(v: DocumentEntityType) => {
                setEntityType(v);
                if (!row) setJson(pretty(defaultConfig(v)));
              }}
            />
          </Form.Item>
          <Form.Item label="模板名称" style={{ flex: 1 }} required>
            <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={100} placeholder="如 A4 标准版" />
          </Form.Item>
        </Space>
        <Form.Item
          label="模板配置（JSON：标题 / 抬头字段 / 明细列循环 / 页脚字段）"
          extra="字段引用后端渲染数据：headerFields/footerFields 对应 data 键，lineColumns 对应明细行键；可参考系统默认模板。"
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
  const qc = useQueryClient();
  const [entityFilter, setEntityFilter] = useState<DocumentEntityType>('sales-order');
  const [editor, setEditor] = useState<PrintTemplateItem | null | undefined>(undefined);
  const all = useQuery({ queryKey: ['print', 'templates'], queryFn: () => printApi.templates() });
  const items = (all.data?.items ?? []).filter((t) => t.entityType === entityFilter);
  const defaults = (all.data?.items ?? []).filter((t) => t.isSystem);

  const remove = useMutation({
    mutationFn: (id: string) => printApi.deleteTemplate(id),
    onSuccess: async () => {
      message.success('打印模板已删除');
      await qc.invalidateQueries({ queryKey: ['print', 'templates'] });
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : '删除失败'),
  });

  return (
    <div>
      <div style={{ display: 'flex', gap: 8, marginBottom: 12, flexWrap: 'wrap', alignItems: 'center' }}>
        <Select
          style={{ width: 200 }}
          value={entityFilter}
          onChange={(v) => setEntityFilter(v)}
          options={ENTITY_TYPES.map((t) => ({ value: t, label: DOCUMENT_ENTITY_LABEL[t] }))}
        />
        <Typography.Text type="secondary">
          打印时可在预览弹窗选择模板；打印行为会记录到打印记录与审计日志。
        </Typography.Text>
        <div style={{ flex: 1 }} />
        <Button type="primary" icon={<PlusOutlined />} onClick={() => setEditor(null)}>
          新建模板
        </Button>
      </div>
      <Table<PrintTemplateItem>
        size="small"
        rowKey={(r) => r.id ?? `default-${r.entityType}`}
        loading={all.isLoading}
        dataSource={items}
        pagination={false}
        columns={[
          { title: '模板名称', dataIndex: 'name', render: (v: string) => v },
          {
            title: '类型',
            dataIndex: 'isSystem',
            width: 100,
            render: (v: boolean) => (v ? <Tag color="blue">系统默认</Tag> : <Tag>自定义</Tag>),
          },
          { title: '标题', width: 180, render: (_, r) => r.config?.title ?? '—' },
          {
            title: '更新时间',
            dataIndex: 'updatedAt',
            width: 170,
            render: (v: string | null) => (v ? new Date(v).toLocaleString('zh-CN', { hour12: false }) : '—'),
          },
          {
            title: '操作',
            width: 170,
            render: (_, r) =>
              r.isSystem ? (
                <Button size="small" type="link" onClick={() => setEditor(r)}>
                  查看配置
                </Button>
              ) : (
                <Space size={0}>
                  <Button size="small" type="link" onClick={() => setEditor(r)}>
                    编辑
                  </Button>
                  <Popconfirm title={`确认删除模板 ${r.name}？`} okText="删除" onConfirm={() => r.id && remove.mutate(r.id)}>
                    <Button size="small" type="link" danger>
                      删除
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

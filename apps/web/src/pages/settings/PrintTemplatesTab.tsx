import { useI18n } from '../../i18n';
import {
  ArrowDownOutlined, ArrowUpOutlined, DeleteOutlined, PlusOutlined, PrinterOutlined, RotateLeftOutlined,
} from '@ant-design/icons';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { App, AutoComplete, Button, Form, Input, Modal, Popconfirm, Select, Space, Table, Tabs, Tag, Tooltip, Typography } from 'antd';
import { useState } from 'react';
import {
  ApiError, DOCUMENT_ENTITY_LABEL, printApi,
  type DocumentEntityType, type PrintFieldConfig, type PrintTemplateConfig, type PrintTemplateItem,
} from '../../services/api';

const ENTITY_TYPES = Object.keys(DOCUMENT_ENTITY_LABEL) as DocumentEntityType[];

interface TemplateFormValues {
  name: string;
  title: string;
  companyName?: string;
  note?: string;
  headerFields: PrintFieldConfig[];
  lineColumns: PrintFieldConfig[];
  footerFields: PrintFieldConfig[];
}

type ListName = 'headerFields' | 'lineColumns' | 'footerFields';

function toForm(config: PrintTemplateConfig, name: string): TemplateFormValues {
  return {
    name,
    title: config.title ?? '',
    companyName: config.companyName ?? '',
    note: config.note ?? '',
    headerFields: (config.headerFields ?? []).map((f) => ({ label: f.label, field: f.field })),
    lineColumns: (config.lineColumns ?? []).map((f) => ({ label: f.label, field: f.field, align: f.align ?? 'left' })),
    footerFields: (config.footerFields ?? []).map((f) => ({ label: f.label, field: f.field })),
  };
}

function fromForm(values: TemplateFormValues): PrintTemplateConfig {
  const headerFields = (values.headerFields ?? []).map((f) => ({ label: f.label.trim(), field: f.field.trim() }));
  const lineColumns = (values.lineColumns ?? []).map((f) => ({
    label: f.label.trim(),
    field: f.field.trim(),
    ...(f.align ? { align: f.align } : {}),
  }));
  const footerFields = (values.footerFields ?? []).map((f) => ({ label: f.label.trim(), field: f.field.trim() }));
  const companyName = values.companyName?.trim();
  const note = values.note?.trim();
  return {
    title: values.title.trim(),
    ...(companyName ? { companyName } : {}),
    headerFields,
    lineColumns,
    ...(footerFields.length > 0 ? { footerFields } : {}),
    ...(note ? { note } : {}),
  };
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
  const { t } = useI18n();
  const qc = useQueryClient();
  const readOnly = Boolean(row?.isSystem);
  const initialType = row?.entityType ?? 'sales-order';
  const defaultConfig = (type: DocumentEntityType): PrintTemplateConfig =>
    defaults.find((item) => item.entityType === type && item.isSystem)?.config ?? {
      title: DOCUMENT_ENTITY_LABEL[type],
      headerFields: [],
      lineColumns: [],
    };
  const [entityType, setEntityType] = useState<DocumentEntityType>(initialType);
  const [form] = Form.useForm<TemplateFormValues>();

  const save = useMutation({
    mutationFn: async () => {
      const values = await form.validateFields();
      const config = fromForm(values);
      const name = values.name.trim();
      return row && row.id
        ? printApi.updateTemplate(row.id, { name, config })
        : printApi.createTemplate({ entityType, name, config });
    },
    onSuccess: async () => {
      message.success(t(row ? 'pt.updated' : 'pt.created'));
      await qc.invalidateQueries({ queryKey: ['print', 'templates'] });
      onClose();
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : err instanceof Error ? err.message : t('pt.saveFailed')),
  });

  const keyOptionsFor = (isLine: boolean) => {
    const sys = defaultConfig(entityType);
    const base = isLine
      ? (sys.lineColumns ?? [])
      : [...(sys.headerFields ?? []), ...(sys.footerFields ?? [])];
    const extraKeys: Record<DocumentEntityType, string[]> = isLine
      ? { 'sales-order': ['remark'], 'purchase-order': ['remark'], 'expense-claim': [], 'journal-entry': [] }
      : { 'sales-order': ['status'], 'purchase-order': ['status'], 'expense-claim': ['status'], 'journal-entry': ['status'] };
    const seen = new Set<string>();
    const out: { label: string; field: string }[] = [];
    for (const item of base) {
      if (item.field && !seen.has(item.field)) {
        seen.add(item.field);
        out.push({ label: item.label, field: item.field });
      }
    }
    for (const key of extraKeys[entityType] ?? []) {
      if (!seen.has(key)) {
        seen.add(key);
        out.push({ label: key, field: key });
      }
    }
    return out;
  };

  const fillLabel = (listName: ListName, rowIndex: number, fieldKey: string) => {
    if (readOnly) return;
    const current = form.getFieldValue([listName, rowIndex, 'label']);
    if (typeof current === 'string' && current.trim() !== '') return;
    const hit = keyOptionsFor(listName === 'lineColumns').find((k) => k.field === fieldKey);
    if (hit) form.setFieldValue([listName, rowIndex, 'label'], hit.label);
  };

  const renderList = (listName: ListName, title: string, extra: string, isLine: boolean) => {
    const keyOptions = keyOptionsFor(isLine);
    const autoOptions = keyOptions.map((k) => ({ value: k.field, label: `${k.label} · ${k.field}` }));
    return (
      <Form.List name={listName}>
        {(fields, { add, move, remove }) => (
          <div className="nx-modal-section">
            <div className="nx-modal-section-title">
              {title}
              <span className="nx-modal-section-extra">{extra}</span>
            </div>
            {fields.length === 0 ? (
              <div className="nx-design-empty">{t('pt.emptyRows')}</div>
            ) : (
              fields.map((field, index) => (
                <div key={field.key} className="nx-design-row">
                  <div className="nx-design-row-head">
                    <span className="nx-design-row-index">{index + 1}</span>
                    <span className="nx-design-row-title">
                      {isLine ? t('pt.columnRow', { n: index + 1 }) : t('pt.fieldRow', { n: index + 1 })}
                    </span>
                    {!readOnly && (
                      <div className="nx-design-row-actions">
                        <Tooltip title={t('pt.moveUp')}>
                          <Button size="small" type="text" icon={<ArrowUpOutlined />} disabled={index === 0} onClick={() => move(index, index - 1)} />
                        </Tooltip>
                        <Tooltip title={t('pt.moveDown')}>
                          <Button size="small" type="text" icon={<ArrowDownOutlined />} disabled={index === fields.length - 1} onClick={() => move(index, index + 1)} />
                        </Tooltip>
                        <Tooltip title={t('common.delete')}>
                          <Button size="small" type="text" danger icon={<DeleteOutlined />} onClick={() => remove(field.name)} />
                        </Tooltip>
                      </div>
                    )}
                  </div>
                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns: isLine ? 'minmax(0,1fr) minmax(0,1fr) 116px' : 'minmax(0,1fr) minmax(0,1fr)',
                      columnGap: 12,
                    }}
                  >
                    <Form.Item
                      name={[field.name, 'label']}
                      label={t('pt.rowLabel')}
                      rules={[{ required: true, whitespace: true, message: t('pt.rowRequired') }]}
                    >
                      <Input maxLength={50} placeholder={t('pt.rowLabelPlaceholder')} disabled={readOnly} />
                    </Form.Item>
                    <Form.Item
                      name={[field.name, 'field']}
                      label={t('pt.rowField')}
                      rules={[{ required: true, whitespace: true, message: t('pt.rowRequired') }]}
                    >
                      <AutoComplete
                        options={autoOptions}
                        disabled={readOnly}
                        placeholder={t('pt.fieldKeyPlaceholder')}
                        filterOption={(input, option) =>
                          String(option?.label ?? '').toLowerCase().includes(input.toLowerCase()) ||
                          String(option?.value ?? '').toLowerCase().includes(input.toLowerCase())
                        }
                        onSelect={(value: string) => fillLabel(listName, field.name, value)}
                      />
                    </Form.Item>
                    {isLine && (
                      <Form.Item name={[field.name, 'align']} label={t('pt.rowAlign')}>
                        <Select
                          disabled={readOnly}
                          options={[
                            { value: 'left', label: t('pt.align.left') },
                            { value: 'right', label: t('pt.align.right') },
                            { value: 'center', label: t('pt.align.center') },
                          ]}
                        />
                      </Form.Item>
                    )}
                  </div>
                </div>
              ))
            )}
            {!readOnly && (
              <Button
                type="dashed"
                block
                icon={<PlusOutlined />}
                disabled={fields.length >= 30}
                onClick={() => add(isLine ? { label: '', field: '', align: 'left' } : { label: '', field: '' })}
              >
                {t('pt.addRow')}
              </Button>
            )}
          </div>
        )}
      </Form.List>
    );
  };

  const modalTitle = row
    ? readOnly
      ? t('pt.viewTitle', { name: row.name })
      : t('pt.editTitle', { name: row.name })
    : t('pt.newTitle');

  return (
    <Modal open title={modalTitle} width={860} footer={null} onCancel={onClose} destroyOnHidden>
      <div className="nx-modal-lead">
        <span className="nx-modal-lead-icon"><PrinterOutlined /></span>
        <div className="nx-modal-lead-body">
          <div className="nx-modal-lead-title">
            {readOnly ? t('pt.viewLeadTitle', { name: row?.name ?? '' }) : t('pt.designerLeadTitle')}
          </div>
          {readOnly ? t('pt.viewLead') : t('pt.designerLead')}
        </div>
      </div>
      <Form<TemplateFormValues>
        form={form}
        layout="vertical"
        initialValues={toForm(row?.config ?? defaultConfig(initialType), row?.name ?? '')}
      >
        <Tabs
          className="nx-subtabs"
          style={{ marginTop: 14 }}
          items={[
            { key: 'basic', label: t('pt.sectionBasic'), children: (
              <div className="nx-modal-section" style={{ marginTop: 0 }}>
                <div className="nx-modal-section-title">
                  {t('pt.sectionBasic')}
                  {!readOnly && (
                    <span className="nx-modal-section-extra">
                      <Popconfirm
                        title={t('pt.loadDefaultConfirm')}
                        okText={t('pt.loadDefault')}
                        onConfirm={() => form.setFieldsValue(toForm(defaultConfig(entityType), form.getFieldValue('name') ?? ''))}
                      >
                        <Button type="link" size="small" icon={<RotateLeftOutlined />}>{t('pt.loadDefault')}</Button>
                      </Popconfirm>
                    </span>
                  )}
                </div>
                <div className="nx-modal-grid">
                  <Form.Item label={t('pt.entityType')}>
                    <Select
                      value={entityType}
                      disabled={Boolean(row)}
                      options={ENTITY_TYPES.map((code) => ({ value: code, label: t('printEntity.' + code) }))}
                      onChange={(v: DocumentEntityType) => {
                        setEntityType(v);
                        if (!row) {
                          form.setFieldsValue(toForm(defaultConfig(v), form.getFieldValue('name') ?? ''));
                        }
                      }}
                    />
                  </Form.Item>
                  <Form.Item
                    name="name"
                    label={t('pt.name')}
                    rules={[{ required: true, whitespace: true, message: t('pt.requiredName') }]}
                  >
                    <Input disabled={readOnly} maxLength={100} placeholder={t('pt.namePlaceholder')} />
                  </Form.Item>
                  <Form.Item
                    name="title"
                    label={t('pt.docTitle')}
                    rules={[{ required: true, whitespace: true, message: t('pt.requiredTitle') }]}
                  >
                    <Input maxLength={100} disabled={readOnly} />
                  </Form.Item>
                  <Form.Item name="companyName" label={t('pt.companyName')}>
                    <Input maxLength={200} disabled={readOnly} />
                  </Form.Item>
                </div>
                <div className="nx-modal-section">
                  <div className="nx-modal-section-title">{t('pt.sectionNote')}</div>
                  <Form.Item name="note" label={t('pt.noteLabel')} extra={t('pt.noteMax')} style={{ marginBottom: 0 }}>
                    <Input.TextArea rows={3} maxLength={1000} disabled={readOnly} />
                  </Form.Item>
                </div>
                <div className="nx-design-hint">{t('pt.designerHint')}</div>
              </div>
            ) },
            { key: 'header', label: t('pt.sectionHeader'), children: renderList('headerFields', t('pt.sectionHeader'), t('pt.sectionHeaderExtra'), false) },
            { key: 'lines', label: t('pt.sectionLines'), children: renderList('lineColumns', t('pt.sectionLines'), t('pt.sectionLinesExtra'), true) },
            { key: 'footer', label: t('pt.sectionFooter'), children: renderList('footerFields', t('pt.sectionFooter'), t('pt.sectionFooterExtra'), false) },
          ]}
        />
        <div className="nx-modal-actions">
          <Button onClick={onClose}>{readOnly ? t('common.close') : t('common.cancel')}</Button>
          {!readOnly && (
            <Button type="primary" icon={<PrinterOutlined />} loading={save.isPending} onClick={() => save.mutate()}>
              {t('pt.save')}
            </Button>
          )}
        </div>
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
      <div className="nx-page-toolbar">
        <Select
          style={{ width: 200 }}
          value={entityFilter}
          onChange={(v) => setEntityFilter(v)}
          options={ENTITY_TYPES.map((code) => ({ value: code, label: t('printEntity.' + code) }))}
        />
        <Typography.Text type="secondary">
          {t('pt.hint')}
        </Typography.Text>
        <div className="nx-toolbar-spacer" />
        <Button type="primary" icon={<PlusOutlined />} onClick={() => setEditor(null)}>
          {t('pt.new')}
        </Button>
      </div>
      <Table<PrintTemplateItem>
        className="nx-table"
        size="small"
        rowKey={(r) => r.id ?? `default-${r.entityType}`}
        loading={all.isLoading}
        dataSource={items}
        pagination={false}
        scroll={{ x: 'max-content' }}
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

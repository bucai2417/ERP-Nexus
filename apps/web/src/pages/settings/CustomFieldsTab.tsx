import { useI18n } from '../../i18n';
import { FormOutlined, PlusOutlined } from '@ant-design/icons';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  App, Button, Form, Input, InputNumber, Modal, Popconfirm, Select, Space, Switch, Table, Tag, Typography,
} from 'antd';
import { useState } from 'react';
import {
  ApiError, CUSTOM_FIELD_OBJECT_LABEL, CUSTOM_FIELD_TYPE_LABEL, customFieldApi,
  type CustomFieldDefinition, type CustomFieldObjectType, type CustomFieldValueType,
} from '../../services/api';
import { statusToneStyle } from '../../theme';

const OBJECT_TYPES = Object.keys(CUSTOM_FIELD_OBJECT_LABEL) as CustomFieldObjectType[];
const FIELD_TYPES = Object.keys(CUSTOM_FIELD_TYPE_LABEL) as CustomFieldValueType[];

function DefinitionModal({
  row,
  objectType,
  onClose,
}: {
  row: CustomFieldDefinition | null;
  objectType: CustomFieldObjectType;
  onClose: () => void;
}) {
  const { message } = App.useApp();
  const { t } = useI18n();
  const qc = useQueryClient();
  const [form] = Form.useForm();
  const fieldType = Form.useWatch('fieldType', form) ?? row?.fieldType ?? 'TEXT';

  const save = useMutation({
    mutationFn: async (values: Record<string, unknown>) => {
      const options = Array.isArray(values.options)
        ? values.options.map((s: unknown) => String(s).trim()).filter(Boolean)
        : [];
      const body = {
        fieldName: String(values.fieldName ?? '').trim(),
        fieldType: values.fieldType,
        required: Boolean(values.required),
        sortOrder: values.sortOrder ?? 0,
        enabled: values.enabled ?? true,
        ...(values.fieldType === 'SELECT' ? { options } : {}),
      };
      return row
        ? customFieldApi.updateDefinition(row.id, body)
        : customFieldApi.createDefinition({ objectType, fieldCode: values.fieldCode, ...body });
    },
    onSuccess: async () => {
      message.success(row ? t('cf.updated') : t('cf.created'));
      await qc.invalidateQueries({ queryKey: ['customfields'] });
      onClose();
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : t('cf.saveFailed')),
  });

  return (
    <Modal
      open
      title={row ? t('cf.modalEdit', { code: row.fieldCode }) : t('cf.modalNew', { object: CUSTOM_FIELD_OBJECT_LABEL[objectType] })}
      width={640}
      footer={null}
      onCancel={onClose}
      destroyOnHidden
    >
      <div className="nx-modal-lead">
        <span className="nx-modal-lead-icon"><FormOutlined /></span>
        <div className="nx-modal-lead-body">
          <div className="nx-modal-lead-title">
            {row
              ? t('cf.leadEditTitle', { name: row.fieldName })
              : t('cf.leadNewTitle', { object: CUSTOM_FIELD_OBJECT_LABEL[objectType] })}
          </div>
          {row ? t('cf.leadEdit') : t('cf.leadNew')}
        </div>
      </div>
      <Form
        form={form}
        layout="vertical"
        initialValues={
          row
            ? {
                fieldCode: row.fieldCode,
                fieldName: row.fieldName,
                fieldType: row.fieldType,
                required: row.required,
                options: row.options ?? [],
                sortOrder: row.sortOrder,
                enabled: row.enabled,
              }
            : { fieldType: 'TEXT', required: false, sortOrder: 0, enabled: true, options: [] }
        }
        onFinish={(values) => save.mutate(values)}
      >
        <div className="nx-modal-section" style={{ marginTop: 14 }}>
          <div className="nx-modal-section-title">{t('cf.sectionBasic')}</div>
          <div className="nx-modal-grid">
            <Form.Item
              name="fieldCode"
              label={t('cf.code')}
              rules={[
                { required: true, message: t('cf.required') },
                { pattern: /^[A-Za-z][A-Za-z0-9_]{0,29}$/, message: t('cf.codePattern') },
              ]}
              extra={row ? t('cf.codeExtraEdit') : t('cf.codeExtraNew')}
            >
              <Input disabled={Boolean(row)} maxLength={30} placeholder={t('cf.codePlaceholder')} />
            </Form.Item>
            <Form.Item name="fieldName" label={t('cf.name')} rules={[{ required: true, whitespace: true, message: t('cf.required') }]}>
              <Input maxLength={50} placeholder={t('cf.namePlaceholder')} />
            </Form.Item>
            <Form.Item name="fieldType" label={t('cf.type')}>
              <Select options={FIELD_TYPES.map((type) => ({ value: type, label: CUSTOM_FIELD_TYPE_LABEL[type] }))} />
            </Form.Item>
            <Form.Item name="sortOrder" label={t('cf.sort')}>
              <InputNumber min={0} max={9999} style={{ width: '100%' }} />
            </Form.Item>
          </div>
        </div>
        <div className="nx-modal-section">
          <div className="nx-modal-section-title">{t('cf.sectionBehavior')}</div>
          <div className="nx-modal-grid">
            <Form.Item name="required" label={t('cf.requiredLabel')} valuePropName="checked">
              <Switch />
            </Form.Item>
            <Form.Item name="enabled" label={t('cf.enabled')} valuePropName="checked">
              <Switch />
            </Form.Item>
          </div>
          {fieldType === 'SELECT' && (
            <Form.Item
              name="options"
              label={t('cf.options')}
              extra={t('cf.optionsExtra')}
              rules={[
                { required: true, message: t('cf.optionsRequired') },
                {
                  validator: (_, value: string[] | undefined) => {
                    const list = (value ?? []).map((s) => String(s).trim()).filter(Boolean);
                    if (list.length < 2) return Promise.reject(new Error(t('cf.optionsRequired')));
                    if (new Set(list).size !== list.length) return Promise.reject(new Error(t('cf.optionsDuplicate')));
                    return Promise.resolve();
                  },
                },
              ]}
            >
              <Select
                mode="tags"
                open={false}
                tokenSeparators={[',', '，']}
                placeholder={t('cf.optionsPlaceholder')}
                notFoundContent={null}
              />
            </Form.Item>
          )}
        </div>
        <div className="nx-modal-actions">
          <Button onClick={onClose}>{t('common.cancel')}</Button>
          <Button type="primary" loading={save.isPending} onClick={() => form.submit()}>
            {t('cf.ok')}
          </Button>
        </div>
      </Form>
    </Modal>
  );
}

export function CustomFieldsTab() {
  const { message } = App.useApp();
  const { t } = useI18n();
  const qc = useQueryClient();
  const [objectType, setObjectType] = useState<CustomFieldObjectType>('customer');
  const [editor, setEditor] = useState<CustomFieldDefinition | null | undefined>(undefined);
  const defs = useQuery({
    queryKey: ['customfields', 'definitions', objectType],
    queryFn: () => customFieldApi.definitions(objectType),
  });
  const remove = useMutation({
    mutationFn: (id: string) => customFieldApi.deleteDefinition(id),
    onSuccess: async () => {
      message.success(t('cf.deleted'));
      await qc.invalidateQueries({ queryKey: ['customfields'] });
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : t('cf.deleteFailed')),
  });

  return (
    <div>
      <div style={{ display: 'flex', gap: 8, marginBottom: 12, flexWrap: 'wrap', alignItems: 'center' }}>
        <Select
          style={{ width: 160 }}
          value={objectType}
          onChange={(v) => setObjectType(v)}
          options={OBJECT_TYPES.map((type) => ({ value: type, label: CUSTOM_FIELD_OBJECT_LABEL[type] }))}
        />
        <Typography.Text type="secondary">
          {t('cf.hint')}
        </Typography.Text>
        <div style={{ flex: 1 }} />
        <Button type="primary" icon={<PlusOutlined />} onClick={() => setEditor(null)}>
          {t('cf.newField')}
        </Button>
      </div>
      <Table<CustomFieldDefinition>
        className="nx-table"
        size="small"
        rowKey="id"
        loading={defs.isLoading}
        dataSource={defs.data?.items ?? []}
        pagination={false}
        locale={{ emptyText: t('cf.empty') }}
        columns={[
          { title: t('cf.column.code'), dataIndex: 'fieldCode', width: 140 },
          { title: t('cf.column.name'), dataIndex: 'fieldName' },
          { title: t('cf.column.type'), dataIndex: 'fieldType', width: 90, render: (v: CustomFieldValueType) => CUSTOM_FIELD_TYPE_LABEL[v] ?? v },
          {
            title: t('cf.column.required'),
            dataIndex: 'required',
            width: 70,
            render: (v: boolean) => (v ? <Tag color="orange">{t('cf.required')}</Tag> : '—'),
          },
          {
            title: t('cf.column.options'),
            dataIndex: 'options',
            render: (v: string[] | null) => (v && v.length ? v.join(' / ') : '—'),
          },
          { title: t('cf.column.sort'), dataIndex: 'sortOrder', width: 64, align: 'right' },
          {
            title: t('cf.column.status'),
            dataIndex: 'enabled',
            width: 80,
            render: (v: boolean) => (
              <Tag bordered={false} style={{ margin: 0, ...statusToneStyle[v ? 'success' : 'neutral'] }}>
                {t(v ? 'cf.statusActive' : 'cf.statusDisabled')}
              </Tag>
            ),
          },
          {
            title: t('common.actions'),
            width: 130,
            render: (_, r) => (
              <Space size={0}>
                <Button size="small" type="link" onClick={() => setEditor(r)}>
                  {t('cf.edit')}
                </Button>
                <Popconfirm title={t('cf.deleteConfirm', { name: r.fieldName })} okText={t('cf.delete')} onConfirm={() => remove.mutate(r.id)}>
                  <Button size="small" type="link" danger>
                    {t('cf.delete')}
                  </Button>
                </Popconfirm>
              </Space>
            ),
          },
        ]}
      />
      {editor !== undefined && (
        <DefinitionModal row={editor} objectType={objectType} onClose={() => setEditor(undefined)} />
      )}
    </div>
  );
}

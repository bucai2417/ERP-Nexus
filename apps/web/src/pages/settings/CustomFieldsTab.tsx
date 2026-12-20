import { PlusOutlined } from '@ant-design/icons';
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
  const qc = useQueryClient();
  const [form] = Form.useForm();
  const fieldType = Form.useWatch('fieldType', form) ?? row?.fieldType ?? 'TEXT';

  const save = useMutation({
    mutationFn: async (values: Record<string, unknown>) => {
      const rawOptions = typeof values.options === 'string' ? values.options : '';
      const options = rawOptions.split(/[\n,，]/).map((s) => s.trim()).filter(Boolean);
      const body = {
        fieldName: values.fieldName,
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
      message.success(row ? '自定义字段已更新' : '自定义字段已创建');
      await qc.invalidateQueries({ queryKey: ['customfields'] });
      onClose();
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : '保存失败'),
  });

  return (
    <Modal
      open
      title={row ? `编辑自定义字段 · ${row.fieldCode}` : `新建自定义字段（${CUSTOM_FIELD_OBJECT_LABEL[objectType]}）`}
      width={560}
      okText="保存"
      confirmLoading={save.isPending}
      onOk={form.submit}
      onCancel={onClose}
      destroyOnHidden
    >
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
                options: (row.options ?? []).join('\n'),
                sortOrder: row.sortOrder,
                enabled: row.enabled,
              }
            : { fieldType: 'TEXT', required: false, sortOrder: 0, enabled: true }
        }
        onFinish={(values) => save.mutate(values)}
      >
        <Space style={{ width: '100%' }} size={12} align="start">
          <Form.Item
            name="fieldCode"
            label="字段编码"
            style={{ width: 200 }}
            rules={[
              { required: true, message: '必填' },
              { pattern: /^[A-Za-z][A-Za-z0-9_]{0,29}$/, message: '字母开头，可含字母数字下划线' },
            ]}
            extra={row ? '编码不可修改' : '用于接口与存储，创建后不可改'}
          >
            <Input disabled={Boolean(row)} maxLength={30} placeholder="如 industry" />
          </Form.Item>
          <Form.Item name="fieldName" label="字段名称" style={{ flex: 1 }} rules={[{ required: true, whitespace: true, message: '必填' }]}>
            <Input maxLength={50} placeholder="如 所属行业" />
          </Form.Item>
        </Space>
        <Space style={{ width: '100%' }} size={12} align="start">
          <Form.Item name="fieldType" label="字段类型" style={{ width: 160 }}>
            <Select options={FIELD_TYPES.map((t) => ({ value: t, label: CUSTOM_FIELD_TYPE_LABEL[t] }))} />
          </Form.Item>
          <Form.Item name="sortOrder" label="排序" style={{ width: 100 }}>
            <InputNumber min={0} max={9999} style={{ width: '100%' }} />
          </Form.Item>
          <Form.Item name="required" label="必填" valuePropName="checked">
            <Switch />
          </Form.Item>
          <Form.Item name="enabled" label="启用" valuePropName="checked">
            <Switch />
          </Form.Item>
        </Space>
        {fieldType === 'SELECT' && (
          <Form.Item
            name="options"
            label="下拉选项"
            rules={[{ required: true, message: '请填写至少 2 个选项' }]}
            extra="每行或逗号分隔一项，至少 2 项"
          >
            <Input.TextArea rows={4} placeholder={'A\nB\nC'} />
          </Form.Item>
        )}
      </Form>
    </Modal>
  );
}

export function CustomFieldsTab() {
  const { message } = App.useApp();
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
      message.success('自定义字段已删除');
      await qc.invalidateQueries({ queryKey: ['customfields'] });
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : '删除失败'),
  });

  return (
    <div>
      <div style={{ display: 'flex', gap: 8, marginBottom: 12, flexWrap: 'wrap', alignItems: 'center' }}>
        <Select
          style={{ width: 160 }}
          value={objectType}
          onChange={(v) => setObjectType(v)}
          options={OBJECT_TYPES.map((t) => ({ value: t, label: CUSTOM_FIELD_OBJECT_LABEL[t] }))}
        />
        <Typography.Text type="secondary">
          为对象扩展自定义字段：定义后在主数据的编辑表单中动态出现，值随对象保存并记入变更历史。
        </Typography.Text>
        <div style={{ flex: 1 }} />
        <Button type="primary" icon={<PlusOutlined />} onClick={() => setEditor(null)}>
          新建字段
        </Button>
      </div>
      <Table<CustomFieldDefinition>
        size="small"
        rowKey="id"
        loading={defs.isLoading}
        dataSource={defs.data?.items ?? []}
        pagination={false}
        locale={{ emptyText: '该对象暂无自定义字段' }}
        columns={[
          { title: '字段编码', dataIndex: 'fieldCode', width: 140 },
          { title: '字段名称', dataIndex: 'fieldName' },
          { title: '类型', dataIndex: 'fieldType', width: 90, render: (v: CustomFieldValueType) => CUSTOM_FIELD_TYPE_LABEL[v] ?? v },
          {
            title: '必填',
            dataIndex: 'required',
            width: 70,
            render: (v: boolean) => (v ? <Tag color="orange">必填</Tag> : '—'),
          },
          {
            title: '选项',
            dataIndex: 'options',
            render: (v: string[] | null) => (v && v.length ? v.join(' / ') : '—'),
          },
          { title: '排序', dataIndex: 'sortOrder', width: 64, align: 'right' },
          {
            title: '状态',
            dataIndex: 'enabled',
            width: 80,
            render: (v: boolean) => (
              <Tag bordered={false} style={{ margin: 0, ...statusToneStyle[v ? 'success' : 'neutral'] }}>
                {v ? '启用' : '停用'}
              </Tag>
            ),
          },
          {
            title: '操作',
            width: 130,
            render: (_, r) => (
              <Space size={0}>
                <Button size="small" type="link" onClick={() => setEditor(r)}>
                  编辑
                </Button>
                <Popconfirm title={`确认删除字段 ${r.fieldName}？`} okText="删除" onConfirm={() => remove.mutate(r.id)}>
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
        <DefinitionModal row={editor} objectType={objectType} onClose={() => setEditor(undefined)} />
      )}
    </div>
  );
}

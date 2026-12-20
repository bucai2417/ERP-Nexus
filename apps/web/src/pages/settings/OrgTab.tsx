import { PlusOutlined } from '@ant-design/icons';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { App, Button, Form, Input, Modal, Select, Space, Table, Tag } from 'antd';
import { useState } from 'react';
import { ORG_TYPE_LABEL, ORG_TYPES, type OrgType } from '@nexus/shared';
import { orgApi, ApiError, type OrgUnitItem } from '../../services/api';

interface UnitForm {
  orgCode: string;
  orgName: string;
  orgType: OrgType;
  parentId?: string | null;
  legalEntityId?: string | null;
}

export function OrgTab() {
  const { message } = App.useApp();
  const queryClient = useQueryClient();
  const [keyword, setKeyword] = useState('');
  const [page, setPage] = useState(1);
  const [editing, setEditing] = useState<OrgUnitItem | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [form] = Form.useForm<UnitForm>();

  const legalEntities = useQuery({ queryKey: ['legal-entities'], queryFn: orgApi.legalEntities });
  const units = useQuery({
    queryKey: ['org-units', page, keyword],
    queryFn: () => orgApi.units({ page, size: 20, keyword }),
  });

  const createMutation = useMutation({
    mutationFn: orgApi.createUnit,
    onSuccess: async () => {
      message.success('组织已创建');
      setModalOpen(false);
      await queryClient.invalidateQueries({ queryKey: ['org-units'] });
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : '创建失败'),
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, body }: { id: string; body: Record<string, unknown> }) =>
      orgApi.updateUnit(id, body),
    onSuccess: async () => {
      message.success('组织已更新');
      setModalOpen(false);
      await queryClient.invalidateQueries({ queryKey: ['org-units'] });
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : '更新失败'),
  });

  const openCreate = () => {
    setEditing(null);
    form.resetFields();
    setModalOpen(true);
  };

  const openEdit = (record: OrgUnitItem) => {
    setEditing(record);
    form.setFieldsValue({
      orgCode: record.orgCode,
      orgName: record.orgName,
      orgType: record.orgType as OrgType,
      parentId: record.parentId,
      legalEntityId: record.legalEntityId,
    });
    setModalOpen(true);
  };

  const submit = async () => {
    const values = await form.validateFields();
    if (editing) {
      updateMutation.mutate({
        id: editing.id,
        body: {
          orgName: values.orgName,
          orgType: values.orgType,
          parentId: values.parentId ?? null,
          legalEntityId: values.legalEntityId ?? null,
        },
      });
    } else {
      createMutation.mutate({
        orgCode: values.orgCode,
        orgName: values.orgName,
        orgType: values.orgType,
        parentId: values.parentId ?? null,
        legalEntityId: values.legalEntityId ?? null,
      });
    }
  };

  const entityNameById = new Map((legalEntities.data ?? []).map((e) => [e.id, e.entityName]));

  return (
    <div>
      <div style={{ display: 'flex', gap: 8, marginBottom: 12 }}>
        <Input.Search
          placeholder="搜索组织编码 / 名称"
          allowClear
          style={{ width: 260 }}
          onSearch={(v) => {
            setPage(1);
            setKeyword(v.trim());
          }}
        />
        <div style={{ flex: 1 }} />
        <Button type="primary" icon={<PlusOutlined />} onClick={openCreate}>
          新建组织
        </Button>
      </div>

      <Table<OrgUnitItem>
        size="small"
        rowKey="id"
        loading={units.isLoading}
        dataSource={units.data?.items ?? []}
        pagination={{
          current: page,
          pageSize: 20,
          total: units.data?.total ?? 0,
          showTotal: (t) => `共 ${t} 条`,
          onChange: setPage,
        }}
        columns={[
          { title: '组织编码', dataIndex: 'orgCode', width: 140 },
          { title: '组织名称', dataIndex: 'orgName' },
          {
            title: '类型',
            dataIndex: 'orgType',
            width: 100,
            render: (t: OrgType) => <Tag>{ORG_TYPE_LABEL[t] ?? t}</Tag>,
          },
          {
            title: '法人',
            dataIndex: 'legalEntityId',
            width: 200,
            render: (id: string | null) => (id ? (entityNameById.get(id) ?? id) : '—'),
          },
          {
            title: '状态',
            dataIndex: 'status',
            width: 90,
            render: (s: string) => <Tag color={s === 'ACTIVE' ? 'success' : 'default'}>{s === 'ACTIVE' ? '启用' : '停用'}</Tag>,
          },
          {
            title: '操作',
            width: 90,
            render: (_, record) => (
              <Button type="link" size="small" onClick={() => openEdit(record)}>
                编辑
              </Button>
            ),
          },
        ]}
      />

      <div style={{ marginTop: 24 }}>
        <Table
          size="small"
          rowKey="id"
          title={() => <span style={{ fontWeight: 500 }}>法人主体</span>}
          loading={legalEntities.isLoading}
          dataSource={legalEntities.data ?? []}
          pagination={false}
          columns={[
            { title: '编码', dataIndex: 'entityCode', width: 140 },
            { title: '名称', dataIndex: 'entityName' },
            { title: '本位币', dataIndex: 'baseCurrency', width: 100 },
            {
              title: '状态',
              dataIndex: 'status',
              width: 90,
              render: (s: string) => <Tag color={s === 'ACTIVE' ? 'success' : 'default'}>{s === 'ACTIVE' ? '启用' : '停用'}</Tag>,
            },
          ]}
        />
      </div>

      <Modal
        title={editing ? '编辑组织' : '新建组织'}
        open={modalOpen}
        onCancel={() => setModalOpen(false)}
        onOk={submit}
        confirmLoading={createMutation.isPending || updateMutation.isPending}
        destroyOnHidden
      >
        <Form<UnitForm> form={form} layout="vertical" initialValues={{ orgType: ORG_TYPES.DEPARTMENT }}>
          <Form.Item label="组织编码" name="orgCode" rules={[{ required: true, message: '请输入组织编码' }]}>
            <Input maxLength={50} disabled={!!editing} />
          </Form.Item>
          <Form.Item label="组织名称" name="orgName" rules={[{ required: true, message: '请输入组织名称' }]}>
            <Input maxLength={200} />
          </Form.Item>
          <Form.Item label="类型" name="orgType" rules={[{ required: true }]}>
            <Select
              options={Object.values(ORG_TYPES).map((t) => ({ value: t, label: ORG_TYPE_LABEL[t] }))}
            />
          </Form.Item>
          <Form.Item label="上级组织" name="parentId">
            <Select
              allowClear
              placeholder="（无）"
              options={(units.data?.items ?? [])
                .filter((u) => u.id !== editing?.id)
                .map((u) => ({ value: u.id, label: `${u.orgCode} ${u.orgName}` }))}
            />
          </Form.Item>
          <Form.Item label="所属法人" name="legalEntityId">
            <Select
              allowClear
              placeholder="（集团共享）"
              options={(legalEntities.data ?? []).map((e) => ({
                value: e.id,
                label: `${e.entityCode} ${e.entityName}`,
              }))}
            />
          </Form.Item>
        </Form>
        <Space />
      </Modal>
    </div>
  );
}

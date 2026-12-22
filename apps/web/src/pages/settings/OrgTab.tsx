import { useI18n } from '../../i18n';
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
  const { t } = useI18n();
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
      message.success(t('org.created'));
      setModalOpen(false);
      await queryClient.invalidateQueries({ queryKey: ['org-units'] });
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : t('org.createFailed')),
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, body }: { id: string; body: Record<string, unknown> }) =>
      orgApi.updateUnit(id, body),
    onSuccess: async () => {
      message.success(t('org.updated'));
      setModalOpen(false);
      await queryClient.invalidateQueries({ queryKey: ['org-units'] });
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : t('org.updateFailed')),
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
          placeholder={t('org.search')}
          allowClear
          style={{ width: 260 }}
          onSearch={(v) => {
            setPage(1);
            setKeyword(v.trim());
          }}
        />
        <div style={{ flex: 1 }} />
        <Button type="primary" icon={<PlusOutlined />} onClick={openCreate}>
          {t('org.new')}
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
          showTotal: (n) => t('common.total', { n }),
          onChange: setPage,
        }}
        columns={[
          { title: t('org.column.code'), dataIndex: 'orgCode', width: 140 },
          { title: t('org.column.name'), dataIndex: 'orgName' },
          {
            title: t('org.column.type'),
            dataIndex: 'orgType',
            width: 100,
            render: (t: OrgType) => <Tag>{ORG_TYPE_LABEL[t] ?? t}</Tag>,
          },
          {
            title: t('org.column.legalEntity'),
            dataIndex: 'legalEntityId',
            width: 200,
            render: (id: string | null) => (id ? (entityNameById.get(id) ?? id) : '—'),
          },
          {
            title: t('org.column.status'),
            dataIndex: 'status',
            width: 90,
            render: (s: string) => <Tag color={s === 'ACTIVE' ? 'success' : 'default'}>{t(s === 'ACTIVE' ? 'org.statusActive' : 'org.statusDisabled')}</Tag>,
          },
          {
            title: t('common.actions'),
            width: 90,
            render: (_, record) => (
              <Button type="link" size="small" onClick={() => openEdit(record)}>
                {t('org.edit')}
              </Button>
            ),
          },
        ]}
      />

      <div style={{ marginTop: 24 }}>
        <Table
          size="small"
          rowKey="id"
          title={() => <span style={{ fontWeight: 500 }}>{t('org.legalEntities')}</span>}
          loading={legalEntities.isLoading}
          dataSource={legalEntities.data ?? []}
          pagination={false}
          columns={[
            { title: t('org.entity.code'), dataIndex: 'entityCode', width: 140 },
            { title: t('org.entity.name'), dataIndex: 'entityName' },
            { title: t('org.entity.baseCurrency'), dataIndex: 'baseCurrency', width: 100 },
            {
              title: t('org.column.status'),
              dataIndex: 'status',
              width: 90,
              render: (s: string) => <Tag color={s === 'ACTIVE' ? 'success' : 'default'}>{t(s === 'ACTIVE' ? 'org.statusActive' : 'org.statusDisabled')}</Tag>,
            },
          ]}
        />
      </div>

      <Modal
        title={editing ? t('org.modalEdit') : t('org.modalNew')}
        open={modalOpen}
        onCancel={() => setModalOpen(false)}
        onOk={submit}
        confirmLoading={createMutation.isPending || updateMutation.isPending}
        destroyOnHidden
      >
        <Form<UnitForm> form={form} layout="vertical" initialValues={{ orgType: ORG_TYPES.DEPARTMENT }}>
          <Form.Item label={t('org.column.code')} name="orgCode" rules={[{ required: true, message: t('org.codeRequired') }]}>
            <Input maxLength={50} disabled={!!editing} />
          </Form.Item>
          <Form.Item label={t('org.column.name')} name="orgName" rules={[{ required: true, message: t('org.nameRequired') }]}>
            <Input maxLength={200} />
          </Form.Item>
          <Form.Item label={t('org.column.type')} name="orgType" rules={[{ required: true }]}>
            <Select
              options={Object.values(ORG_TYPES).map((t) => ({ value: t, label: ORG_TYPE_LABEL[t] }))}
            />
          </Form.Item>
          <Form.Item label={t('org.parent')} name="parentId">
            <Select
              allowClear
              placeholder={t('org.parentNone')}
              options={(units.data?.items ?? [])
                .filter((u) => u.id !== editing?.id)
                .map((u) => ({ value: u.id, label: `${u.orgCode} ${u.orgName}` }))}
            />
          </Form.Item>
          <Form.Item label={t('org.legalEntity')} name="legalEntityId">
            <Select
              allowClear
              placeholder={t('org.legalEntityShared')}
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

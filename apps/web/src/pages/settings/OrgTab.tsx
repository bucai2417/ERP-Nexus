import { useI18n } from '../../i18n';
import { PlusOutlined } from '@ant-design/icons';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { App, Button, Form, Input, Modal, Select, Space, Table, Tag } from 'antd';
import { useState } from 'react';
import { ORG_TYPE_LABEL, ORG_TYPES, PERMISSIONS, type OrgType } from '@nexus/shared';
import { authApi, orgApi, ApiError, type LegalEntityItem, type OrgUnitItem } from '../../services/api';

interface UnitForm {
  orgCode: string;
  orgName: string;
  orgType: OrgType;
  parentId?: string | null;
  legalEntityId?: string | null;
}

interface EntityForm {
  entityCode: string;
  entityName: string;
  baseCurrency: string;
  countryCode: string;
  status?: 'ACTIVE' | 'DISABLED';
}

export function OrgTab() {
  const { message } = App.useApp();
  const { t } = useI18n();
  const queryClient = useQueryClient();
  const { data: me } = useQuery({ queryKey: ['me'], queryFn: authApi.me });
  const permissions = new Set(me?.user.permissions ?? []);
  const canViewOrg = permissions.has(PERMISSIONS.PLATFORM_ORG_VIEW);
  const canManageOrg = permissions.has(PERMISSIONS.PLATFORM_ORG_MANAGE);
  const canManageEntity = permissions.has(PERMISSIONS.PLATFORM_LEGAL_ENTITY_MANAGE);

  const [keyword, setKeyword] = useState('');
  const [page, setPage] = useState(1);
  const [editing, setEditing] = useState<OrgUnitItem | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [form] = Form.useForm<UnitForm>();

  const [entityEditing, setEntityEditing] = useState<LegalEntityItem | null>(null);
  const [entityModalOpen, setEntityModalOpen] = useState(false);
  const [entityForm] = Form.useForm<EntityForm>();

  const legalEntities = useQuery({
    queryKey: ['legal-entities'],
    queryFn: orgApi.legalEntities,
    enabled: canViewOrg || canManageEntity,
  });
  const units = useQuery({
    queryKey: ['org-units', page, keyword],
    queryFn: () => orgApi.units({ page, size: 20, keyword }),
    enabled: canViewOrg,
  });

  const invalidateBooks = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['legal-entities'] }),
      queryClient.invalidateQueries({ queryKey: ['org', 'accessible-legal-entities'] }),
      queryClient.invalidateQueries({ queryKey: ['me'] }),
    ]);
  };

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

  const createEntityMutation = useMutation({
    mutationFn: orgApi.createLegalEntity,
    onSuccess: async () => {
      message.success(t('org.entityCreated'));
      setEntityModalOpen(false);
      await invalidateBooks();
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : t('org.createFailed')),
  });

  const updateEntityMutation = useMutation({
    mutationFn: ({ id, body }: { id: string; body: Parameters<typeof orgApi.updateLegalEntity>[1] }) =>
      orgApi.updateLegalEntity(id, body),
    onSuccess: async () => {
      message.success(t('org.updated'));
      setEntityModalOpen(false);
      await invalidateBooks();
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

  const openEntityCreate = () => {
    setEntityEditing(null);
    entityForm.resetFields();
    entityForm.setFieldsValue({ baseCurrency: 'CNY', countryCode: 'CN' });
    setEntityModalOpen(true);
  };

  const openEntityEdit = (record: LegalEntityItem) => {
    setEntityEditing(record);
    entityForm.setFieldsValue({
      entityCode: record.entityCode,
      entityName: record.entityName,
      baseCurrency: record.baseCurrency,
      countryCode: record.countryCode ?? 'CN',
      status: record.status as 'ACTIVE' | 'DISABLED',
    });
    setEntityModalOpen(true);
  };

  const submitEntity = async () => {
    const values = await entityForm.validateFields();
    if (entityEditing) {
      updateEntityMutation.mutate({
        id: entityEditing.id,
        body: {
          entityName: values.entityName,
          baseCurrency: values.baseCurrency,
          countryCode: values.countryCode,
          status: values.status,
        },
      });
    } else {
      createEntityMutation.mutate({
        entityCode: values.entityCode,
        entityName: values.entityName,
        baseCurrency: values.baseCurrency,
        countryCode: values.countryCode,
      });
    }
  };

  const entityNameById = new Map((legalEntities.data ?? []).map((e) => [e.id, e.entityName]));

  return (
    <div>
      {canViewOrg && (
        <>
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
            {canManageOrg && (
              <Button type="primary" icon={<PlusOutlined />} onClick={openCreate}>
                {t('org.new')}
              </Button>
            )}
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
                render: (v: OrgType) => <Tag>{ORG_TYPE_LABEL[v] ?? v}</Tag>,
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
              ...(canManageOrg ? [{
                title: t('common.actions'),
                width: 90,
                render: (_: unknown, record: OrgUnitItem) => (
                  <Button type="link" size="small" onClick={() => openEdit(record)}>
                    {t('org.edit')}
                  </Button>
                ),
              }] : []),
            ]}
          />
        </>
      )}

      <div style={{ marginTop: canViewOrg ? 24 : 0 }}>
        <Table<LegalEntityItem>
          size="small"
          rowKey="id"
          title={() => (
            <div style={{ display: 'flex', alignItems: 'center' }}>
              <div>
                <span style={{ fontWeight: 500 }}>{t('org.legalEntities')}</span>
                <div style={{ fontSize: 12, color: '#64748B', fontWeight: 400 }}>{t('org.legalBooksHint')}</div>
              </div>
              <div style={{ flex: 1 }} />
              {canManageEntity && (
                <Button type="primary" size="small" icon={<PlusOutlined />} onClick={openEntityCreate}>
                  {t('org.entityNew')}
                </Button>
              )}
            </div>
          )}
          loading={legalEntities.isLoading}
          dataSource={legalEntities.data ?? []}
          pagination={false}
          columns={[
            { title: t('org.entity.code'), dataIndex: 'entityCode', width: 140 },
            { title: t('org.entity.name'), dataIndex: 'entityName' },
            { title: t('org.entity.baseCurrency'), dataIndex: 'baseCurrency', width: 100 },
            { title: t('org.entity.countryCode'), dataIndex: 'countryCode', width: 100, render: (v?: string) => v ?? '—' },
            {
              title: t('org.column.status'),
              dataIndex: 'status',
              width: 90,
              render: (s: string) => <Tag color={s === 'ACTIVE' ? 'success' : 'default'}>{t(s === 'ACTIVE' ? 'org.statusActive' : 'org.statusDisabled')}</Tag>,
            },
            ...(canManageEntity ? [{
              title: t('common.actions'),
              width: 90,
              render: (_: unknown, record: LegalEntityItem) => (
                <Button type="link" size="small" onClick={() => openEntityEdit(record)}>
                  {t('org.edit')}
                </Button>
              ),
            }] : []),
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
              options={Object.values(ORG_TYPES).map((v) => ({ value: v, label: ORG_TYPE_LABEL[v] }))}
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

      <Modal
        title={entityEditing ? t('org.entityEdit') : t('org.entityNew')}
        open={entityModalOpen}
        onCancel={() => setEntityModalOpen(false)}
        onOk={submitEntity}
        confirmLoading={createEntityMutation.isPending || updateEntityMutation.isPending}
        destroyOnHidden
      >
        <Form<EntityForm> form={entityForm} layout="vertical" initialValues={{ baseCurrency: 'CNY', countryCode: 'CN', status: 'ACTIVE' }}>
          <Form.Item label={t('org.entity.code')} name="entityCode" rules={[{ required: true, message: t('org.codeRequired') }]}>
            <Input maxLength={50} disabled={!!entityEditing} />
          </Form.Item>
          <Form.Item label={t('org.entity.name')} name="entityName" rules={[{ required: true, message: t('org.nameRequired') }]}>
            <Input maxLength={200} />
          </Form.Item>
          <Form.Item label={t('org.entity.baseCurrency')} name="baseCurrency" rules={[{ required: true, pattern: /^[A-Z]{3}$/, message: t('org.currencyRule') }]} extra={entityEditing ? t('org.currencyLockHint') : undefined}>
            <Input maxLength={3} style={{ textTransform: 'uppercase' }} />
          </Form.Item>
          <Form.Item label={t('org.entity.countryCode')} name="countryCode" rules={[{ required: true, pattern: /^[A-Z]{2}$/, message: t('org.countryRule') }]}>
            <Input maxLength={2} style={{ textTransform: 'uppercase' }} />
          </Form.Item>
          {entityEditing && (
            <Form.Item label={t('org.column.status')} name="status" rules={[{ required: true }]}>
              <Select
                options={[
                  { value: 'ACTIVE', label: t('org.statusActive') },
                  { value: 'DISABLED', label: t('org.statusDisabled') },
                ]}
              />
            </Form.Item>
          )}
        </Form>
      </Modal>
    </div>
  );
}

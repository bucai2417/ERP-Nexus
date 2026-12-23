import { useI18n } from '../../i18n';
import { PlusOutlined } from '@ant-design/icons';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { App, Button, Form, Input, Modal, Select, Table, Tag } from 'antd';
import { useState } from 'react';
import { USER_STATUS_LABEL } from '@nexus/shared';
import { orgApi, identityApi, ApiError, type UserItem } from '../../services/api';

interface CreateForm {
  loginName: string;
  displayName: string;
  email?: string;
  password: string;
  roleIds: string[];
  orgUnitId?: string;
  defaultLegalEntityId?: string;
  legalEntityIds?: string[];
}

interface EditForm {
  displayName: string;
  accountStatus: 'ACTIVE' | 'DISABLED';
  roleIds: string[];
  orgUnitId?: string;
  defaultLegalEntityId?: string;
  legalEntityIds?: string[];
}

export function UsersTab() {
  const { message } = App.useApp();
  const { t } = useI18n();
  const queryClient = useQueryClient();
  const [keyword, setKeyword] = useState('');
  const [page, setPage] = useState(1);
  const [createOpen, setCreateOpen] = useState(false);
  const [editing, setEditing] = useState<UserItem | null>(null);
  const [createForm] = Form.useForm<CreateForm>();
  const [editForm] = Form.useForm<EditForm>();

  const users = useQuery({
    queryKey: ['users', page, keyword],
    queryFn: () => identityApi.users({ page, size: 20, keyword }),
  });
  const roles = useQuery({ queryKey: ['roles'], queryFn: identityApi.roles });
  const orgUnits = useQuery({
    queryKey: ['org', 'units', 'users'],
    queryFn: () => orgApi.units({ page: 1, size: 200 }),
  });
  const orgOptions = (orgUnits.data?.items ?? []).map((u) => ({
    value: u.id,
    label: `${u.orgCode} · ${u.orgName}`,
  }));
  const legalEntities = useQuery({ queryKey: ['legal-entities'], queryFn: orgApi.legalEntities });
  const activeEntityOptions = (legalEntities.data ?? [])
    .filter((e) => e.status === 'ACTIVE')
    .map((e) => ({ value: e.id, label: `${e.entityCode} · ${e.entityName}` }));
  const sharedBookOption = { value: '', label: t('books.shared') };

  const invalidate = async () => {
    await queryClient.invalidateQueries({ queryKey: ['users'] });
  };

  const createMutation = useMutation({
    mutationFn: identityApi.createUser,
    onSuccess: async () => {
      message.success(t('users.created'));
      setCreateOpen(false);
      createForm.resetFields();
      await invalidate();
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : t('users.createFailed')),
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, body }: { id: string; body: Record<string, unknown> }) =>
      identityApi.updateUser(id, body),
    onSuccess: async () => {
      message.success(t('users.updated'));
      setEditing(null);
      await invalidate();
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : t('users.updateFailed')),
  });

  const roleOptions = (roles.data ?? []).map((r) => ({
    value: r.id,
    label: `${r.roleCode} ${r.roleName}`,
  }));

  const openEdit = (record: UserItem) => {
    setEditing(record);
    editForm.setFieldsValue({
      displayName: record.displayName,
      accountStatus: record.accountStatus as 'ACTIVE' | 'DISABLED',
      roleIds: record.roles.map((r) => r.id),
      orgUnitId: record.orgUnitId ?? undefined,
      defaultLegalEntityId: record.defaultLegalEntityId ?? '',
      legalEntityIds: (record.legalEntityIds ?? []).filter((id) => id !== record.defaultLegalEntityId),
    });
  };

  return (
    <div>
      <div style={{ display: 'flex', gap: 8, marginBottom: 12 }}>
        <Input.Search
          placeholder={t('users.search')}
          allowClear
          style={{ width: 260 }}
          onSearch={(v) => {
            setPage(1);
            setKeyword(v.trim());
          }}
        />
        <div style={{ flex: 1 }} />
        <Button
          type="primary"
          icon={<PlusOutlined />}
          onClick={() => {
            createForm.resetFields();
            setCreateOpen(true);
          }}
        >
          {t('users.new')}
        </Button>
      </div>

      <Table<UserItem>
        size="small"
        rowKey="id"
        loading={users.isLoading}
        dataSource={users.data?.items ?? []}
        pagination={{
          current: page,
          pageSize: 20,
          total: users.data?.total ?? 0,
          showTotal: (n) => t('common.total', { n }),
          onChange: setPage,
        }}
        columns={[
          { title: t('users.column.loginName'), dataIndex: 'loginName', width: 140 },
          { title: t('users.column.displayName'), dataIndex: 'displayName', width: 140 },
          { title: t('users.column.department'), dataIndex: 'orgUnitName', width: 140, render: (v: string | null) => v ?? '—' },
          {
            title: t('books.defaultLabel'),
            dataIndex: 'defaultLegalEntityName',
            width: 180,
            render: (v: string | null, record) => (
              <div>
                <div>{v ?? t('books.shared')}</div>
                {(record.legalEntityIds?.length ?? 0) > (record.defaultLegalEntityId ? 1 : 0) && (
                  <div style={{ fontSize: 12, color: '#64748B' }}>
                    {t('books.extraCount', { n: record.legalEntityIds.filter((id) => id !== record.defaultLegalEntityId).length })}
                  </div>
                )}
              </div>
            ),
          },
          { title: t('users.column.email'), dataIndex: 'email', render: (v: string | null) => v ?? '—' },
          {
            title: t('users.column.roles'),
            dataIndex: 'roles',
            width: 200,
            render: (rs: UserItem['roles']) =>
              rs.length > 0 ? rs.map((r) => <Tag key={r.id}>{r.name}</Tag>) : '—',
          },
          {
            title: t('users.column.status'),
            dataIndex: 'accountStatus',
            width: 90,
            render: (s: string) => (
              <Tag color={s === 'ACTIVE' ? 'success' : 'error'}>
                {USER_STATUS_LABEL[s as keyof typeof USER_STATUS_LABEL] ?? s}
              </Tag>
            ),
          },
          {
            title: t('users.column.lastLogin'),
            dataIndex: 'lastLoginAt',
            width: 170,
            render: (v: string | null) => (v ? new Date(v).toLocaleString('zh-CN') : '—'),
          },
          {
            title: t('common.actions'),
            width: 90,
            render: (_, record) => (
              <Button type="link" size="small" onClick={() => openEdit(record)}>
                {t('users.edit')}
              </Button>
            ),
          },
        ]}
      />

      <Modal
        title={t('users.modalNew')}
        open={createOpen}
        onCancel={() => setCreateOpen(false)}
        onOk={() => createForm.submit()}
        confirmLoading={createMutation.isPending}
        destroyOnHidden
      >
        <Form<CreateForm>
          form={createForm}
          layout="vertical"
          initialValues={{ roleIds: [], defaultLegalEntityId: '', legalEntityIds: [] }}
          onFinish={(values) =>
            createMutation.mutate({
              loginName: values.loginName,
              displayName: values.displayName,
              email: values.email || undefined,
              password: values.password,
              roleIds: values.roleIds ?? [],
              orgUnitId: values.orgUnitId ?? null,
              defaultLegalEntityId: values.defaultLegalEntityId || null,
              legalEntityIds: [...new Set([
                ...(values.legalEntityIds ?? []),
                ...(values.defaultLegalEntityId ? [values.defaultLegalEntityId] : []),
              ])],
            })
          }
        >
          <Form.Item label={t('users.column.loginName')} name="loginName" rules={[{ required: true, message: t('users.loginNameRequired') }]}>
            <Input maxLength={64} />
          </Form.Item>
          <Form.Item label={t('users.column.displayName')} name="displayName" rules={[{ required: true, message: t('users.displayNameRequired') }]}>
            <Input maxLength={100} />
          </Form.Item>
          <Form.Item label={t('users.column.email')} name="email" rules={[{ type: 'email', message: t('users.emailInvalid') }]}>
            <Input maxLength={200} />
          </Form.Item>
          <Form.Item
            label={t('users.initialPassword')}
            name="password"
            rules={[{ required: true, min: 8, message: t('users.passwordMin') }]}
          >
            <Input.Password />
          </Form.Item>
          <Form.Item label={t('users.roles')} name="roleIds">
            <Select mode="multiple" options={roleOptions} placeholder={t('users.rolesPlaceholder')} />
          </Form.Item>
          <Form.Item label={t('users.department')} name="orgUnitId" extra={t('users.departmentExtra')}>
            <Select allowClear showSearch optionFilterProp="label" options={orgOptions} placeholder={t('users.departmentPlaceholder')} loading={orgUnits.isLoading} />
          </Form.Item>
          <Form.Item label={t('books.defaultLabel')} name="defaultLegalEntityId">
            <Select showSearch optionFilterProp="label" options={[sharedBookOption, ...activeEntityOptions]} loading={legalEntities.isLoading} />
          </Form.Item>
          <Form.Item label={t('books.accessibleLabel')} name="legalEntityIds" extra={t('books.accessibleExtra')}>
            <Select mode="multiple" allowClear optionFilterProp="label" options={activeEntityOptions} placeholder={t('books.accessiblePlaceholder')} />
          </Form.Item>
        </Form>
      </Modal>

      <Modal
        title={t('users.modalEdit', { name: editing?.loginName ?? '' })}
        open={!!editing}
        onCancel={() => setEditing(null)}
        onOk={() => editForm.submit()}
        confirmLoading={updateMutation.isPending}
        destroyOnHidden
      >
        <Form<EditForm>
          form={editForm}
          layout="vertical"
          onFinish={(values) =>
            editing &&
            updateMutation.mutate({
              id: editing.id,
              body: {
                displayName: values.displayName,
                accountStatus: values.accountStatus,
                roleIds: values.roleIds ?? [],
                orgUnitId: values.orgUnitId ?? null,
                defaultLegalEntityId: values.defaultLegalEntityId || null,
                legalEntityIds: [...new Set([
                  ...(values.legalEntityIds ?? []),
                  ...(values.defaultLegalEntityId ? [values.defaultLegalEntityId] : []),
                ])],
              },
            })
          }
        >
          <Form.Item label={t('users.column.displayName')} name="displayName" rules={[{ required: true }]}>
            <Input maxLength={100} />
          </Form.Item>
          <Form.Item label={t('users.accountStatus')} name="accountStatus" rules={[{ required: true }]}>
            <Select
              options={[
                { value: 'ACTIVE', label: t('users.statusActive') },
                { value: 'DISABLED', label: t('users.statusDisabled') },
              ]}
            />
          </Form.Item>
          <Form.Item label={t('users.roles')} name="roleIds">
            <Select mode="multiple" options={roleOptions} placeholder={t('users.rolesPlaceholder')} />
          </Form.Item>
          <Form.Item label={t('users.department')} name="orgUnitId">
            <Select allowClear showSearch optionFilterProp="label" options={orgOptions} placeholder={t('users.departmentPlaceholder')} loading={orgUnits.isLoading} />
          </Form.Item>
          <Form.Item label={t('books.defaultLabel')} name="defaultLegalEntityId">
            <Select showSearch optionFilterProp="label" options={[sharedBookOption, ...activeEntityOptions]} loading={legalEntities.isLoading} />
          </Form.Item>
          <Form.Item label={t('books.accessibleLabel')} name="legalEntityIds" extra={t('books.accessibleExtra')}>
            <Select mode="multiple" allowClear optionFilterProp="label" options={activeEntityOptions} placeholder={t('books.accessiblePlaceholder')} />
          </Form.Item>
        </Form>
      </Modal>
    </div>
  );
}

import { useI18n } from '../../i18n';
import {
  CopyOutlined, EditOutlined, LockOutlined, PlusOutlined, ReloadOutlined, UserAddOutlined,
} from '@ant-design/icons';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { App, Button, Form, Input, Modal, Select, Space, Table, Tabs, Tag, Tooltip } from 'antd';
import { useState } from 'react';
import { USER_STATUS_LABEL } from '@nexus/shared';
import { orgApi, identityApi, authApi, ApiError, type UserItem } from '../../services/api';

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

interface SelectOption {
  value: string;
  label: string;
}

interface AccessFieldsProps {
  roleOptions: SelectOption[];
  orgOptions: SelectOption[];
  entityOptions: SelectOption[];
  sharedBookOption: SelectOption;
  orgLoading: boolean;
  entitiesLoading: boolean;
}

function AccessFields({ roleOptions, orgOptions, entityOptions, sharedBookOption, orgLoading, entitiesLoading }: AccessFieldsProps) {
  const { t } = useI18n();
  return (
    <div className="nx-modal-grid">
      <Form.Item label={t('users.roles')} name="roleIds">
        <Select mode="multiple" allowClear options={roleOptions} placeholder={t('users.rolesPlaceholder')} />
      </Form.Item>
      <Form.Item label={t('users.department')} name="orgUnitId" extra={t('users.departmentExtra')}>
        <Select allowClear showSearch optionFilterProp="label" options={orgOptions} placeholder={t('users.departmentPlaceholder')} loading={orgLoading} />
      </Form.Item>
      <Form.Item label={t('books.defaultLabel')} name="defaultLegalEntityId">
        <Select showSearch optionFilterProp="label" options={[sharedBookOption, ...entityOptions]} loading={entitiesLoading} />
      </Form.Item>
      <Form.Item label={t('books.accessibleLabel')} name="legalEntityIds" extra={t('books.accessibleExtra')}>
        <Select mode="multiple" allowClear optionFilterProp="label" options={entityOptions} placeholder={t('books.accessiblePlaceholder')} />
      </Form.Item>
    </div>
  );
}

function CreateUserModal({ onClose, ...access }: AccessFieldsProps & { onClose: () => void }) {
  const { message } = App.useApp();
  const { t } = useI18n();
  const qc = useQueryClient();
  const [form] = Form.useForm<CreateForm>();
  const create = useMutation({
    mutationFn: identityApi.createUser,
    onSuccess: async () => {
      message.success(t('users.created'));
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['users'] }),
        qc.invalidateQueries({ queryKey: ['roles'] }),
      ]);
      onClose();
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : t('users.createFailed')),
  });

  return (
    <Modal open title={t('users.modalNew')} width={680} footer={null} onCancel={onClose} destroyOnHidden>
      <div className="nx-modal-lead">
        <span className="nx-modal-lead-icon"><UserAddOutlined /></span>
        <div className="nx-modal-lead-body">
          <div className="nx-modal-lead-title">{t('users.leadCreateTitle')}</div>
          {t('users.leadCreate')}
        </div>
      </div>
      <Form<CreateForm>
        form={form}
        layout="vertical"
        initialValues={{ roleIds: [], defaultLegalEntityId: '', legalEntityIds: [] }}
        onFinish={(values) =>
          create.mutate({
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
        <Tabs
          className="nx-subtabs"
          style={{ marginTop: 14 }}
          items={[
            { key: 'account', label: t('users.sectionAccount'), children: (
              <div className="nx-modal-section" style={{ marginTop: 0 }}>
                <div className="nx-modal-grid">
                  <Form.Item label={t('users.column.loginName')} name="loginName" rules={[{ required: true, message: t('users.loginNameRequired') }]}>
                    <Input maxLength={64} autoComplete="off" />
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
                    extra={t('users.passwordExtra')}
                    rules={[{ required: true, min: 8, message: t('users.passwordMin') }]}
                  >
                    <Input.Password autoComplete="new-password" maxLength={128} />
                  </Form.Item>
                </div>
              </div>
            ) },
            { key: 'access', label: t('users.sectionAccess'), children: (
              <div className="nx-modal-section" style={{ marginTop: 0 }}>
                <div className="nx-modal-section-title">
                  {t('users.sectionAccess')}
                  <span className="nx-modal-section-extra">{t('users.sectionAccessExtra')}</span>
                </div>
                <AccessFields {...access} />
              </div>
            ) },
          ]}
        />
        <div className="nx-modal-actions">
          <Button onClick={onClose}>{t('common.cancel')}</Button>
          <Button type="primary" icon={<PlusOutlined />} loading={create.isPending} onClick={() => form.submit()}>
            {t('users.create')}
          </Button>
        </div>
      </Form>
    </Modal>
  );
}

function EditUserModal({ user, onClose, ...access }: AccessFieldsProps & { user: UserItem; onClose: () => void }) {
  const { message } = App.useApp();
  const { t } = useI18n();
  const qc = useQueryClient();
  const [form] = Form.useForm<EditForm>();
  const update = useMutation({
    mutationFn: (values: EditForm) =>
      identityApi.updateUser(user.id, {
        displayName: values.displayName,
        accountStatus: values.accountStatus,
        roleIds: values.roleIds ?? [],
        orgUnitId: values.orgUnitId ?? null,
        defaultLegalEntityId: values.defaultLegalEntityId || null,
        legalEntityIds: [...new Set([
          ...(values.legalEntityIds ?? []),
          ...(values.defaultLegalEntityId ? [values.defaultLegalEntityId] : []),
        ])],
      }),
    onSuccess: async () => {
      message.success(t('users.updated'));
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['users'] }),
        qc.invalidateQueries({ queryKey: ['roles'] }),
      ]);
      onClose();
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : t('users.updateFailed')),
  });

  return (
    <Modal open title={t('users.modalEdit', { name: user.loginName })} width={680} footer={null} onCancel={onClose} destroyOnHidden>
      <div className="nx-modal-lead">
        <span className="nx-modal-lead-icon"><EditOutlined /></span>
        <div className="nx-modal-lead-body">
          <div className="nx-modal-lead-title">{t('users.leadEditTitle', { name: user.loginName })}</div>
          {t('users.leadEdit')}
        </div>
      </div>
      <Form<EditForm>
        form={form}
        layout="vertical"
        initialValues={{
          displayName: user.displayName,
          accountStatus: user.accountStatus as 'ACTIVE' | 'DISABLED',
          roleIds: user.roles.map((r) => r.id),
          orgUnitId: user.orgUnitId ?? undefined,
          defaultLegalEntityId: user.defaultLegalEntityId ?? '',
          legalEntityIds: (user.legalEntityIds ?? []).filter((id) => id !== user.defaultLegalEntityId),
        }}
        onFinish={(values) => update.mutate(values)}
      >
        <Tabs
          className="nx-subtabs"
          style={{ marginTop: 14 }}
          items={[
            { key: 'basic', label: t('users.sectionBasic'), children: (
              <div className="nx-modal-section" style={{ marginTop: 0 }}>
                <div className="nx-modal-grid">
                  <Form.Item label={t('users.column.displayName')} name="displayName" rules={[{ required: true, message: t('users.displayNameRequired') }]}>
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
                </div>
              </div>
            ) },
            { key: 'access', label: t('users.sectionAccess'), children: (
              <div className="nx-modal-section" style={{ marginTop: 0 }}>
                <div className="nx-modal-section-title">
                  {t('users.sectionAccess')}
                  <span className="nx-modal-section-extra">{t('users.sectionAccessExtra')}</span>
                </div>
                <AccessFields {...access} />
              </div>
            ) },
          ]}
        />
        <div className="nx-modal-actions">
          <Button onClick={onClose}>{t('common.cancel')}</Button>
          <Button type="primary" loading={update.isPending} onClick={() => form.submit()}>
            {t('common.save')}
          </Button>
        </div>
      </Form>
    </Modal>
  );
}

function ResetPasswordModal({ user, onClose }: { user: UserItem; onClose: () => void }) {
  const { message } = App.useApp();
  const { t } = useI18n();
  const [form] = Form.useForm<{ newPassword: string; confirmPassword: string }>();
  const reset = useMutation({
    mutationFn: (values: { newPassword: string }) => identityApi.resetUserPassword(user.id, values.newPassword),
    onSuccess: () => {
      message.success(t('users.resetDone', { name: user.loginName }));
      onClose();
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : t('users.resetFailed')),
  });

  const generate = () => {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%';
    const buf = new Uint32Array(14);
    crypto.getRandomValues(buf);
    let pwd = '';
    for (let i = 0; i < buf.length; i += 1) pwd += chars[buf[i] % chars.length];
    form.setFieldsValue({ newPassword: pwd, confirmPassword: pwd });
  };
  const copy = async () => {
    const value = form.getFieldValue('newPassword') as string | undefined;
    if (!value) return;
    try {
      await navigator.clipboard.writeText(value);
      message.success(t('users.copied'));
    } catch {
      message.error(t('users.copyFailed'));
    }
  };

  return (
    <Modal open title={t('users.resetTitle', { name: user.loginName })} width={540} footer={null} onCancel={onClose} destroyOnHidden>
      <div className="nx-modal-lead">
        <span className="nx-modal-lead-icon"><LockOutlined /></span>
        <div className="nx-modal-lead-body">
          <div className="nx-modal-lead-title">{t('users.resetLeadTitle', { name: user.displayName || user.loginName })}</div>
          {t('users.resetLead')}
        </div>
      </div>
      <Form
        form={form}
        layout="vertical"
        style={{ marginTop: 14 }}
        onFinish={(values) => reset.mutate(values)}
      >
        <div className="nx-modal-section">
          <div className="nx-modal-section-title">{t('users.resetSection')}</div>
          <Form.Item
            name="newPassword"
            label={t('users.resetNew')}
            extra={t('users.resetNewExtra')}
            rules={[
              { required: true, message: t('users.resetRequired') },
              { min: 8, message: t('users.passwordMin') },
              {
                validator: (_, value: string) =>
                  value === 'Admin@123456'
                    ? Promise.reject(new Error(t('users.resetDefaultForbidden')))
                    : Promise.resolve(),
              },
            ]}
          >
            <Input.Password autoComplete="new-password" maxLength={128} />
          </Form.Item>
          <Form.Item
            name="confirmPassword"
            label={t('users.resetConfirmLabel')}
            dependencies={['newPassword']}
            rules={[
              { required: true, message: t('users.resetConfirmRequired') },
              ({ getFieldValue }) => ({
                validator(_, value: string) {
                  if (!value || getFieldValue('newPassword') === value) return Promise.resolve();
                  return Promise.reject(new Error(t('users.resetMismatch')));
                },
              }),
            ]}
          >
            <Input.Password autoComplete="new-password" maxLength={128} />
          </Form.Item>
          <Space size={8} wrap>
            <Button icon={<ReloadOutlined />} onClick={generate}>{t('users.resetGenerate')}</Button>
            <Button icon={<CopyOutlined />} onClick={() => void copy()}>{t('users.resetCopy')}</Button>
            <span style={{ color: '#94A3B8', fontSize: 12 }}>{t('users.resetGenerateHint')}</span>
          </Space>
        </div>
        <div className="nx-modal-actions">
          <Button onClick={onClose}>{t('common.cancel')}</Button>
          <Button type="primary" danger icon={<LockOutlined />} loading={reset.isPending} onClick={() => form.submit()}>
            {t('users.resetAction')}
          </Button>
        </div>
      </Form>
    </Modal>
  );
}

export function UsersTab() {
  const { message } = App.useApp();
  const { t } = useI18n();
  const queryClient = useQueryClient();
  const [keyword, setKeyword] = useState('');
  const [page, setPage] = useState(1);
  const [createOpen, setCreateOpen] = useState(false);
  const [editing, setEditing] = useState<UserItem | null>(null);
  const [resetting, setResetting] = useState<UserItem | null>(null);

  const me = useQuery({ queryKey: ['me'], queryFn: authApi.me });
  const selfId = me.data?.user.userId;
  const users = useQuery({
    queryKey: ['users', page, keyword],
    queryFn: () => identityApi.users({ page, size: 20, keyword }),
  });
  const roles = useQuery({ queryKey: ['roles'], queryFn: identityApi.roles });
  const orgUnits = useQuery({
    queryKey: ['org', 'units', 'users'],
    queryFn: () => orgApi.units({ page: 1, size: 200 }),
  });
  const legalEntities = useQuery({ queryKey: ['legal-entities'], queryFn: orgApi.legalEntities });

  const orgOptions = (orgUnits.data?.items ?? []).map((u) => ({
    value: u.id,
    label: `${u.orgCode} · ${u.orgName}`,
  }));
  const entityOptions = (legalEntities.data ?? [])
    .filter((e) => e.status === 'ACTIVE')
    .map((e) => ({ value: e.id, label: `${e.entityCode} · ${e.entityName}` }));
  const sharedBookOption = { value: '', label: t('books.shared') };
  const roleOptions = (roles.data ?? []).map((r) => ({
    value: r.id,
    label: `${r.roleCode} ${r.roleName}`,
  }));
  const accessProps: AccessFieldsProps = {
    roleOptions,
    orgOptions,
    entityOptions,
    sharedBookOption,
    orgLoading: orgUnits.isLoading,
    entitiesLoading: legalEntities.isLoading,
  };

  return (
    <div>
      <div className="nx-page-toolbar">
        <Input.Search
          placeholder={t('users.search')}
          allowClear
          style={{ width: 260 }}
          onSearch={(v) => {
            setPage(1);
            setKeyword(v.trim());
          }}
        />
        <div className="nx-toolbar-spacer" />
        <Button type="primary" icon={<PlusOutlined />} onClick={() => setCreateOpen(true)}>
          {t('users.new')}
        </Button>
      </div>

      <Table<UserItem>
        className="nx-table"
        size="small"
        rowKey="id"
        loading={users.isLoading}
        dataSource={users.data?.items ?? []}
        scroll={{ x: 'max-content' }}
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
            width: 160,
            render: (_, record) => {
              const isSelf = record.id === selfId;
              return (
                <Space size={0}>
                  <Button type="link" size="small" onClick={() => setEditing(record)}>
                    {t('users.edit')}
                  </Button>
                  <Tooltip title={isSelf ? t('users.resetSelfHint') : undefined}>
                    <Button type="link" size="small" disabled={isSelf} onClick={() => setResetting(record)}>
                      {t('users.resetPassword')}
                    </Button>
                  </Tooltip>
                </Space>
              );
            },
          },
        ]}
      />
      {createOpen && <CreateUserModal {...accessProps} onClose={() => setCreateOpen(false)} />}
      {editing && <EditUserModal {...accessProps} user={editing} onClose={() => setEditing(null)} />}
      {resetting && <ResetPasswordModal user={resetting} onClose={() => setResetting(null)} />}
    </div>
  );
}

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
}

interface EditForm {
  displayName: string;
  accountStatus: 'ACTIVE' | 'DISABLED';
  roleIds: string[];
  orgUnitId?: string;
}

export function UsersTab() {
  const { message } = App.useApp();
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

  const invalidate = async () => {
    await queryClient.invalidateQueries({ queryKey: ['users'] });
  };

  const createMutation = useMutation({
    mutationFn: identityApi.createUser,
    onSuccess: async () => {
      message.success('用户已创建');
      setCreateOpen(false);
      createForm.resetFields();
      await invalidate();
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : '创建失败'),
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, body }: { id: string; body: Record<string, unknown> }) =>
      identityApi.updateUser(id, body),
    onSuccess: async () => {
      message.success('用户已更新');
      setEditing(null);
      await invalidate();
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : '更新失败'),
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
    });
  };

  return (
    <div>
      <div style={{ display: 'flex', gap: 8, marginBottom: 12 }}>
        <Input.Search
          placeholder="搜索登录名 / 姓名"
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
          新建用户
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
          showTotal: (t) => `共 ${t} 条`,
          onChange: setPage,
        }}
        columns={[
          { title: '登录名', dataIndex: 'loginName', width: 140 },
          { title: '姓名', dataIndex: 'displayName', width: 140 },
          { title: '部门', dataIndex: 'orgUnitName', width: 140, render: (v: string | null) => v ?? '—' },
          { title: '邮箱', dataIndex: 'email', render: (v: string | null) => v ?? '—' },
          {
            title: '角色',
            dataIndex: 'roles',
            width: 200,
            render: (rs: UserItem['roles']) =>
              rs.length > 0 ? rs.map((r) => <Tag key={r.id}>{r.name}</Tag>) : '—',
          },
          {
            title: '状态',
            dataIndex: 'accountStatus',
            width: 90,
            render: (s: string) => (
              <Tag color={s === 'ACTIVE' ? 'success' : 'error'}>
                {USER_STATUS_LABEL[s as keyof typeof USER_STATUS_LABEL] ?? s}
              </Tag>
            ),
          },
          {
            title: '最后登录',
            dataIndex: 'lastLoginAt',
            width: 170,
            render: (v: string | null) => (v ? new Date(v).toLocaleString('zh-CN') : '—'),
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

      <Modal
        title="新建用户"
        open={createOpen}
        onCancel={() => setCreateOpen(false)}
        onOk={() => createForm.submit()}
        confirmLoading={createMutation.isPending}
        destroyOnHidden
      >
        <Form<CreateForm>
          form={createForm}
          layout="vertical"
          initialValues={{ roleIds: [] }}
          onFinish={(values) =>
            createMutation.mutate({
              loginName: values.loginName,
              displayName: values.displayName,
              email: values.email || undefined,
              password: values.password,
              roleIds: values.roleIds ?? [],
              orgUnitId: values.orgUnitId ?? null,
            })
          }
        >
          <Form.Item label="登录名" name="loginName" rules={[{ required: true, message: '请输入登录名' }]}>
            <Input maxLength={64} />
          </Form.Item>
          <Form.Item label="姓名" name="displayName" rules={[{ required: true, message: '请输入姓名' }]}>
            <Input maxLength={100} />
          </Form.Item>
          <Form.Item label="邮箱" name="email" rules={[{ type: 'email', message: '邮箱格式不正确' }]}>
            <Input maxLength={200} />
          </Form.Item>
          <Form.Item
            label="初始密码"
            name="password"
            rules={[{ required: true, min: 8, message: '至少 8 位' }]}
          >
            <Input.Password />
          </Form.Item>
          <Form.Item label="角色" name="roleIds">
            <Select mode="multiple" options={roleOptions} placeholder="选择角色" />
          </Form.Item>
          <Form.Item label="部门" name="orgUnitId" extra="用于部门数据范围（角色数据范围设为“本部门/本部门及下级”时生效）">
            <Select allowClear showSearch optionFilterProp="label" options={orgOptions} placeholder="选择所属部门" loading={orgUnits.isLoading} />
          </Form.Item>
        </Form>
      </Modal>

      <Modal
        title={`编辑用户：${editing?.loginName ?? ''}`}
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
              },
            })
          }
        >
          <Form.Item label="姓名" name="displayName" rules={[{ required: true }]}>
            <Input maxLength={100} />
          </Form.Item>
          <Form.Item label="账号状态" name="accountStatus" rules={[{ required: true }]}>
            <Select
              options={[
                { value: 'ACTIVE', label: '启用' },
                { value: 'DISABLED', label: '停用' },
              ]}
            />
          </Form.Item>
          <Form.Item label="角色" name="roleIds">
            <Select mode="multiple" options={roleOptions} placeholder="选择角色" />
          </Form.Item>
          <Form.Item label="部门" name="orgUnitId">
            <Select allowClear showSearch optionFilterProp="label" options={orgOptions} placeholder="选择所属部门" loading={orgUnits.isLoading} />
          </Form.Item>
        </Form>
      </Modal>
    </div>
  );
}

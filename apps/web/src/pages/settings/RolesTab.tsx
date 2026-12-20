import { PlusOutlined } from '@ant-design/icons';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { App, Button, Checkbox, Form, Input, Modal, Popconfirm, Result, Select, Space, Table, Tag, Tooltip, Typography } from 'antd';
import { useEffect, useMemo, useState } from 'react';
import { PERMISSIONS, ROLE_DATA_SCOPE_LABEL, ROLE_DATA_SCOPES } from '@nexus/shared';
import {
  ApiError,
  authApi,
  identityApi,
  type PermissionItem,
  type RoleItem,
} from '../../services/api';

const { Text } = Typography;

const MODULE_LABEL: Record<string, string> = {
  platform: '平台与组织',
  identity: '身份与权限',
  workflow: '工作流与审批',
  masterdata: '主数据',
  sales: '销售',
  procurement: '采购',
  inventory: '库存',
  finance: '财务与总账',
  expense: '费用报销',
  funds: '资金管理',
  report: '报表与看板',
  alert: '预警中心',
  notification: '通知与消息通道',
  portal: '供应链门户',
  ai: '智能助手',
  audit: '审计日志',
  contract: '合同管理',
  project: '项目管理',
  budget: '预算管理',
  quality: '质量检验',
  asset: '固定资产',
  hr: '人力资源',
  manufacturing: '生产制造',
  retail: '零售门店',
  ecommerce: '电商订单',
  crm: '客户关系（CRM）',
  data: '数据管理',
  attachment: '附件管理',
  print: '打印中心',
  scheduler: '作业调度',
  customfield: '自定义字段',
  backup: '数据备份',
  integration: '第三方集成',
  automation: '业务自动化',
};

const MODULE_ORDER = Object.keys(MODULE_LABEL);
const SCOPE_OPTIONS = ROLE_DATA_SCOPES.map((value) => ({ value, label: ROLE_DATA_SCOPE_LABEL[value] }));

function RolePermissionModal({ role, onClose }: { role: RoleItem; onClose: () => void }) {
  const { message } = App.useApp();
  const qc = useQueryClient();
  const permissions = useQuery({ queryKey: ['identity', 'permissions'], queryFn: identityApi.permissions });
  const rolePerms = useQuery({
    queryKey: ['identity', 'role-permissions', role.id],
    queryFn: () => identityApi.rolePermissions(role.id),
  });
  const [checked, setChecked] = useState<Set<string> | null>(null);
  useEffect(() => {
    if (rolePerms.data && checked === null) setChecked(new Set(rolePerms.data.permissionIds));
  }, [rolePerms.data, checked]);

  const save = useMutation({
    mutationFn: () => identityApi.setRolePermissions(role.id, [...(checked ?? [])]),
    onSuccess: async (res) => {
      message.success(`已保存 ${role.roleName} 的权限（${res.permissionCount} 项）`);
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['roles'] }),
        qc.invalidateQueries({ queryKey: ['identity', 'role-permissions', role.id] }),
      ]);
      onClose();
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : '保存失败'),
  });

  const groups = useMemo(() => {
    const map = new Map<string, PermissionItem[]>();
    for (const p of permissions.data ?? []) {
      const list = map.get(p.moduleCode) ?? [];
      list.push(p);
      map.set(p.moduleCode, list);
    }
    const known = MODULE_ORDER.filter((code) => map.has(code));
    const extra = [...map.keys()].filter((code) => !MODULE_ORDER.includes(code));
    return [...known, ...extra].map((code) => [code, map.get(code)!] as const);
  }, [permissions.data]);

  const allIds = useMemo(() => (permissions.data ?? []).map((p) => p.id), [permissions.data]);
  const checkedSet = checked ?? new Set<string>();
  const toggle = (ids: string[], on: boolean) =>
    setChecked((prev) => {
      const next = new Set(prev ?? []);
      for (const id of ids) {
        if (on) next.add(id);
        else next.delete(id);
      }
      return next;
    });

  return (
    <Modal
      open
      title={`配置权限 · ${role.roleName}（${role.roleCode}）`}
      width={760}
      okText="保存权限"
      confirmLoading={save.isPending}
      okButtonProps={{ disabled: checked === null }}
      onOk={() => save.mutate()}
      onCancel={onClose}
      destroyOnHidden
    >
      {permissions.isError || rolePerms.isError ? (
        <Result status="error" title="权限数据加载失败" />
      ) : (
        <>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 10, flexWrap: 'wrap' }}>
            <Text type="secondary">
              已选 <b className="num">{checkedSet.size}</b> / {allIds.length} 项权限
            </Text>
            <div style={{ flex: 1 }} />
            <Button size="small" onClick={() => setChecked(new Set(allIds))} disabled={checked === null}>
              全选
            </Button>
            <Button size="small" onClick={() => setChecked(new Set())} disabled={checked === null}>
              清空
            </Button>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12, maxHeight: '55vh', overflow: 'auto' }}>
            {groups.map(([moduleCode, items]) => {
              const ids = items.map((p) => p.id);
              const selectedCount = ids.filter((id) => checkedSet.has(id)).length;
              const allChecked = selectedCount === ids.length && ids.length > 0;
              const someChecked = selectedCount > 0 && !allChecked;
              return (
                <div key={moduleCode} style={{ background: '#FAFBFD', border: '1px solid #EEF2F7', borderRadius: 10, padding: '10px 14px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
                    <Checkbox
                      checked={allChecked}
                      indeterminate={someChecked}
                      onChange={(e) => toggle(ids, e.target.checked)}
                    >
                      <span style={{ fontWeight: 600, fontSize: 13 }}>{MODULE_LABEL[moduleCode] ?? moduleCode}</span>
                    </Checkbox>
                    <Text type="secondary" style={{ fontSize: 12 }}>
                      {moduleCode} · {selectedCount}/{ids.length}
                    </Text>
                  </div>
                  <Space wrap size={[16, 8]}>
                    {items.map((p) => (
                      <Checkbox
                        key={p.id}
                        checked={checkedSet.has(p.id)}
                        onChange={(e) => toggle([p.id], e.target.checked)}
                      >
                        {p.permissionName}
                        <Text type="secondary" style={{ fontSize: 11, marginLeft: 4 }}>{p.permissionCode}</Text>
                      </Checkbox>
                    ))}
                  </Space>
                </div>
              );
            })}
          </div>
        </>
      )}
    </Modal>
  );
}

function CreateRoleModal({ onClose }: { onClose: () => void }) {
  const { message } = App.useApp();
  const qc = useQueryClient();
  const [form] = Form.useForm<{ roleCode: string; roleName: string; scopeType: string }>();
  const create = useMutation({
    mutationFn: (values: { roleCode: string; roleName: string; scopeType?: string }) => identityApi.createRole(values),
    onSuccess: async () => {
      message.success('角色已创建');
      await qc.invalidateQueries({ queryKey: ['roles'] });
      onClose();
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : '创建失败'),
  });
  return (
    <Modal open title="新建角色" okText="创建" onOk={form.submit} confirmLoading={create.isPending} onCancel={onClose} destroyOnHidden>
      <Form form={form} layout="vertical" initialValues={{ scopeType: 'ALL' }} onFinish={(v) => create.mutate(v)}>
        <Form.Item
          name="roleCode"
          label="角色编码"
          rules={[{ required: true, message: '必填' }, { pattern: /^[A-Za-z0-9_-]+$/, message: '仅支持字母、数字、下划线和连字符' }]}
        >
          <Input placeholder="如 SALES_MANAGER" maxLength={50} />
        </Form.Item>
        <Form.Item name="roleName" label="角色名称" rules={[{ required: true, whitespace: true, message: '必填' }]}>
          <Input placeholder="如 销售经理" maxLength={100} />
        </Form.Item>
        <Form.Item name="scopeType" label="数据范围" extra="本部门类范围按用户所属部门计算；无部门时退化为仅本人">
          <Select options={SCOPE_OPTIONS} />
        </Form.Item>
      </Form>
    </Modal>
  );
}

function EditRoleModal({ role, onClose }: { role: RoleItem; onClose: () => void }) {
  const { message } = App.useApp();
  const qc = useQueryClient();
  const [form] = Form.useForm<{ roleName: string; scopeType: string }>();
  const update = useMutation({
    mutationFn: (values: { roleName: string; scopeType: string }) => identityApi.updateRole(role.id, values),
    onSuccess: async () => {
      message.success('角色已更新');
      await qc.invalidateQueries({ queryKey: ['roles'] });
      onClose();
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : '更新失败'),
  });
  return (
    <Modal
      open
      title={`编辑角色 · ${role.roleCode}`}
      okText="保存"
      onOk={form.submit}
      confirmLoading={update.isPending}
      onCancel={onClose}
      destroyOnHidden
    >
      <Form
        form={form}
        layout="vertical"
        initialValues={{ roleName: role.roleName, scopeType: role.scopeType }}
        onFinish={(v) => update.mutate(v)}
      >
        <Form.Item name="roleName" label="角色名称" rules={[{ required: true, whitespace: true, message: '必填' }]}>
          <Input maxLength={100} />
        </Form.Item>
        <Form.Item name="scopeType" label="数据范围" extra="本部门类范围按用户所属部门计算；无部门时退化为仅本人">
          <Select options={SCOPE_OPTIONS} />
        </Form.Item>
      </Form>
    </Modal>
  );
}

export function RolesTab() {
  const { message } = App.useApp();
  const qc = useQueryClient();
  const me = useQuery({ queryKey: ['me'], queryFn: authApi.me });
  const canManage = new Set(me.data?.user.permissions ?? []).has(PERMISSIONS.IDENTITY_ROLE_MANAGE);
  const roles = useQuery({ queryKey: ['roles'], queryFn: identityApi.roles });
  const [configuring, setConfiguring] = useState<RoleItem | null>(null);
  const [editing, setEditing] = useState<RoleItem | null>(null);
  const [creating, setCreating] = useState(false);

  const remove = useMutation({
    mutationFn: (id: string) => identityApi.deleteRole(id),
    onSuccess: async () => {
      message.success('角色已删除');
      await qc.invalidateQueries({ queryKey: ['roles'] });
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : '删除失败'),
  });

  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: 12 }}>
        {canManage && (
          <Button type="primary" icon={<PlusOutlined />} onClick={() => setCreating(true)}>
            新建角色
          </Button>
        )}
      </div>
      <Table<RoleItem>
        size="small"
        rowKey="id"
        loading={roles.isLoading}
        dataSource={roles.data ?? []}
        pagination={false}
        columns={[
          { title: '角色编码', dataIndex: 'roleCode', width: 160 },
          { title: '角色名称', dataIndex: 'roleName' },
          {
            title: '数据范围',
            dataIndex: 'scopeType',
            width: 130,
            render: (v: string) => ROLE_DATA_SCOPE_LABEL[v as keyof typeof ROLE_DATA_SCOPE_LABEL] ?? v,
          },
          {
            title: '系统内置',
            dataIndex: 'isSystem',
            width: 90,
            render: (v: boolean) => (v ? <Tag color="blue">是</Tag> : <Tag>否</Tag>),
          },
          { title: '权限点', dataIndex: 'permissionCount', width: 80, align: 'right', className: 'num' },
          { title: '用户数', dataIndex: 'userCount', width: 80, align: 'right', className: 'num' },
          ...(canManage
            ? [
                {
                  title: '操作',
                  width: 230,
                  render: (_: unknown, r: RoleItem) =>
                    r.isSystem ? (
                      <Text type="secondary" style={{ fontSize: 12 }}>系统内置，不可修改</Text>
                    ) : (
                      <Space size={0}>
                        <Button size="small" type="link" onClick={() => setConfiguring(r)}>
                          配置权限
                        </Button>
                        <Button size="small" type="link" onClick={() => setEditing(r)}>
                          编辑
                        </Button>
                        <Tooltip title={r.userCount > 0 ? '已分配给用户，请先在用户管理中解除分配' : undefined}>
                          <Popconfirm
                            title={`确认删除角色 ${r.roleName}？`}
                            okText="删除"
                            disabled={r.userCount > 0}
                            onConfirm={() => remove.mutate(r.id)}
                          >
                            <Button size="small" type="link" danger disabled={r.userCount > 0 || remove.isPending}>
                              删除
                            </Button>
                          </Popconfirm>
                        </Tooltip>
                      </Space>
                    ),
                },
              ]
            : []),
        ]}
      />
      {configuring && <RolePermissionModal role={configuring} onClose={() => setConfiguring(null)} />}
      {editing && <EditRoleModal role={editing} onClose={() => setEditing(null)} />}
      {creating && <CreateRoleModal onClose={() => setCreating(false)} />}
    </div>
  );
}

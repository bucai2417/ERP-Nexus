import { useI18n } from '../../i18n';
import { PlusOutlined } from '@ant-design/icons';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { App, Button, Checkbox, Form, Input, Modal, Popconfirm, Result, Select, Space, Table, Tag, Tooltip, Typography } from 'antd';
import { useEffect, useMemo, useState } from 'react';
import { PERMISSIONS, ROLE_DATA_SCOPES } from '@nexus/shared';
import {
  ApiError,
  authApi,
  identityApi,
  type PermissionItem,
  type RoleItem,
} from '../../services/api';

const { Text } = Typography;

const MODULE_ORDER = [
  'platform',
  'identity',
  'workflow',
  'masterdata',
  'sales',
  'procurement',
  'inventory',
  'finance',
  'expense',
  'funds',
  'report',
  'alert',
  'notification',
  'portal',
  'ai',
  'audit',
  'contract',
  'project',
  'budget',
  'quality',
  'asset',
  'hr',
  'manufacturing',
  'retail',
  'ecommerce',
  'crm',
  'data',
  'attachment',
  'print',
  'scheduler',
  'customfield',
  'backup',
  'integration',
  'automation',
];
const MODULE_CODES = new Set(MODULE_ORDER);

const SCOPE_CODES = new Set<string>(ROLE_DATA_SCOPES);

function RolePermissionModal({ role, onClose }: { role: RoleItem; onClose: () => void }) {
  const { message } = App.useApp();
  const { t } = useI18n();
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
      message.success(t('roles.saved', { name: role.roleName, n: res.permissionCount }));
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['roles'] }),
        qc.invalidateQueries({ queryKey: ['identity', 'role-permissions', role.id] }),
      ]);
      onClose();
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : t('roles.saveFailed')),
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
      title={t('roles.permTitle', { name: role.roleName, code: role.roleCode })}
      width={760}
      okText={t('roles.savePerms')}
      confirmLoading={save.isPending}
      okButtonProps={{ disabled: checked === null }}
      onOk={() => save.mutate()}
      onCancel={onClose}
      destroyOnHidden
    >
      {permissions.isError || rolePerms.isError ? (
        <Result status="error" title={t('roles.permLoadFailed')} />
      ) : (
        <>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 10, flexWrap: 'wrap' }}>
            <Text type="secondary">
              {t('roles.selected')} <b className="num">{checkedSet.size}</b> / {allIds.length} {t('roles.selectedUnit')}
            </Text>
            <div style={{ flex: 1 }} />
            <Button size="small" onClick={() => setChecked(new Set(allIds))} disabled={checked === null}>
              {t('roles.selectAll')}
            </Button>
            <Button size="small" onClick={() => setChecked(new Set())} disabled={checked === null}>
              {t('roles.clear')}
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
                      <span style={{ fontWeight: 600, fontSize: 13 }}>{MODULE_CODES.has(moduleCode) ? t('roles.module.' + moduleCode) : moduleCode}</span>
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
  const { t } = useI18n();
  const qc = useQueryClient();
  const [form] = Form.useForm<{ roleCode: string; roleName: string; scopeType: string }>();
  const create = useMutation({
    mutationFn: (values: { roleCode: string; roleName: string; scopeType?: string }) => identityApi.createRole(values),
    onSuccess: async () => {
      message.success(t('roles.created'));
      await qc.invalidateQueries({ queryKey: ['roles'] });
      onClose();
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : t('roles.createFailed')),
  });
  return (
    <Modal open title={t('roles.new')} okText={t('roles.create')} onOk={form.submit} confirmLoading={create.isPending} onCancel={onClose} destroyOnHidden>
      <Form form={form} layout="vertical" initialValues={{ scopeType: 'ALL' }} onFinish={(v) => create.mutate(v)}>
        <Form.Item
          name="roleCode"
          label={t('roles.column.code')}
          rules={[{ required: true, message: t('roles.required') }, { pattern: /^[A-Za-z0-9_-]+$/, message: t('roles.codePattern') }]}
        >
          <Input placeholder={t('roles.codePlaceholder')} maxLength={50} />
        </Form.Item>
        <Form.Item name="roleName" label={t('roles.column.name')} rules={[{ required: true, whitespace: true, message: t('roles.required') }]}>
          <Input placeholder={t('roles.namePlaceholder')} maxLength={100} />
        </Form.Item>
        <Form.Item name="scopeType" label={t('roles.column.scope')} extra={t('roles.scopeExtra')}>
          <Select options={ROLE_DATA_SCOPES.map((value) => ({ value, label: t('roles.scope.' + value) }))} />
        </Form.Item>
      </Form>
    </Modal>
  );
}

function EditRoleModal({ role, onClose }: { role: RoleItem; onClose: () => void }) {
  const { message } = App.useApp();
  const { t } = useI18n();
  const qc = useQueryClient();
  const [form] = Form.useForm<{ roleName: string; scopeType: string }>();
  const update = useMutation({
    mutationFn: (values: { roleName: string; scopeType: string }) => identityApi.updateRole(role.id, values),
    onSuccess: async () => {
      message.success(t('roles.updated'));
      await qc.invalidateQueries({ queryKey: ['roles'] });
      onClose();
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : t('roles.updateFailed')),
  });
  return (
    <Modal
      open
      title={t('roles.editTitle', { code: role.roleCode })}
      okText={t('common.save')}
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
        <Form.Item name="roleName" label={t('roles.column.name')} rules={[{ required: true, whitespace: true, message: t('roles.required') }]}>
          <Input maxLength={100} />
        </Form.Item>
        <Form.Item name="scopeType" label={t('roles.column.scope')} extra={t('roles.scopeExtra')}>
          <Select options={ROLE_DATA_SCOPES.map((value) => ({ value, label: t('roles.scope.' + value) }))} />
        </Form.Item>
      </Form>
    </Modal>
  );
}

export function RolesTab() {
  const { message } = App.useApp();
  const { t } = useI18n();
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
      message.success(t('roles.deleted'));
      await qc.invalidateQueries({ queryKey: ['roles'] });
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : t('roles.deleteFailed')),
  });

  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: 12 }}>
        {canManage && (
          <Button type="primary" icon={<PlusOutlined />} onClick={() => setCreating(true)}>
            {t('roles.new')}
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
          { title: t('roles.column.code'), dataIndex: 'roleCode', width: 160 },
          { title: t('roles.column.name'), dataIndex: 'roleName' },
          {
            title: t('roles.column.scope'),
            dataIndex: 'scopeType',
            width: 130,
            render: (v: string) => (SCOPE_CODES.has(v) ? t('roles.scope.' + v) : v),
          },
          {
            title: t('roles.column.builtin'),
            dataIndex: 'isSystem',
            width: 90,
            render: (v: boolean) => (v ? <Tag color="blue">{t('masterdata.yes')}</Tag> : <Tag>{t('masterdata.no')}</Tag>),
          },
          { title: t('roles.column.permissionCount'), dataIndex: 'permissionCount', width: 80, align: 'right', className: 'num' },
          { title: t('roles.column.userCount'), dataIndex: 'userCount', width: 80, align: 'right', className: 'num' },
          ...(canManage
            ? [
                {
                  title: t('common.actions'),
                  width: 230,
                  render: (_: unknown, r: RoleItem) =>
                    r.isSystem ? (
                      <Text type="secondary" style={{ fontSize: 12 }}>{t('roles.builtinLocked')}</Text>
                    ) : (
                      <Space size={0}>
                        <Button size="small" type="link" onClick={() => setConfiguring(r)}>
                          {t('roles.configurePerms')}
                        </Button>
                        <Button size="small" type="link" onClick={() => setEditing(r)}>
                          {t('common.edit')}
                        </Button>
                        <Tooltip title={r.userCount > 0 ? t('roles.assignedHint') : undefined}>
                          <Popconfirm
                            title={t('roles.deleteConfirm', { name: r.roleName })}
                            okText={t('common.delete')}
                            disabled={r.userCount > 0}
                            onConfirm={() => remove.mutate(r.id)}
                          >
                            <Button size="small" type="link" danger disabled={r.userCount > 0 || remove.isPending}>
                              {t('common.delete')}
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

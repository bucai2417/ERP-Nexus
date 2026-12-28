import { useI18n } from '../../i18n';
import {
  DownOutlined, EditOutlined, PlusOutlined, RightOutlined, SafetyCertificateOutlined, SafetyOutlined, SearchOutlined,
} from '@ant-design/icons';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { App, Button, Checkbox, Form, Input, Modal, Popconfirm, Result, Select, Space, Table, Tag, Tooltip, Typography } from 'antd';
import { useEffect, useMemo, useState } from 'react';
import { PERMISSIONS, ROLE_DATA_SCOPES } from '@nexus/shared';
import { useIsMobile } from '../../hooks/useIsMobile';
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
  const isMobile = useIsMobile(768);
  const permissions = useQuery({ queryKey: ['identity', 'permissions'], queryFn: identityApi.permissions });
  const roles = useQuery({ queryKey: ['roles'], queryFn: identityApi.roles });
  const rolePerms = useQuery({
    queryKey: ['identity', 'role-permissions', role.id],
    queryFn: () => identityApi.rolePermissions(role.id),
  });
  const [checked, setChecked] = useState<Set<string> | null>(null);
  const [keyword, setKeyword] = useState('');
  const [onlySelected, setOnlySelected] = useState(false);
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [copyRoleId, setCopyRoleId] = useState<string | undefined>(undefined);
  const [copyLoading, setCopyLoading] = useState(false);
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
  const initialSet = useMemo(() => new Set(rolePerms.data?.permissionIds ?? []), [rolePerms.data]);
  const checkedSet = checked ?? new Set<string>();
  const addedCount = useMemo(() => {
    let n = 0;
    for (const id of checkedSet) if (!initialSet.has(id)) n += 1;
    return n;
  }, [checkedSet, initialSet]);
  const removedCount = useMemo(() => {
    let n = 0;
    for (const id of initialSet) if (!checkedSet.has(id)) n += 1;
    return n;
  }, [checkedSet, initialSet]);
  const dirty = addedCount > 0 || removedCount > 0;
  const toggle = (ids: string[], on: boolean) =>
    setChecked((prev) => {
      const next = new Set(prev ?? []);
      for (const id of ids) {
        if (on) next.add(id);
        else next.delete(id);
      }
      return next;
    });
  const toggleCollapsed = (code: string) =>
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(code)) next.delete(code);
      else next.add(code);
      return next;
    });
  const copyFromRole = async (roleId: string) => {
    if (!roleId) return;
    setCopyLoading(true);
    try {
      const res = await identityApi.rolePermissions(roleId);
      setChecked(new Set(res.permissionIds));
      message.info(t('roles.copiedPerms', { n: res.permissionIds.length }));
    } catch (err) {
      message.error(err instanceof ApiError ? err.message : t('roles.copyFailed'));
    } finally {
      setCopyLoading(false);
      setCopyRoleId(undefined);
    }
  };

  const kw = keyword.trim().toLowerCase();
  const moduleLabel = (code: string) => (MODULE_CODES.has(code) ? t('roles.module.' + code) : code);
  const visibleGroups = groups
    .map(([code, items]) => {
      if (onlySelected) {
        const selected = items.filter((p) => checkedSet.has(p.id));
        if (!kw) return [code, selected] as const;
        const labelHit = moduleLabel(code).toLowerCase().includes(kw);
        return [code, labelHit ? selected : selected.filter(
          (p) =>
            p.permissionName.toLowerCase().includes(kw) ||
            p.permissionCode.toLowerCase().includes(kw),
        )] as const;
      }
      if (!kw) return [code, items] as const;
      const labelHit = moduleLabel(code).toLowerCase().includes(kw);
      const filtered = labelHit
        ? items
        : items.filter(
            (p) =>
              p.permissionName.toLowerCase().includes(kw) ||
              p.permissionCode.toLowerCase().includes(kw),
          );
      return [code, filtered] as const;
    })
    .filter(([, items]) => items.length > 0);
  const otherRoles = (roles.data ?? []).filter((item) => item.id !== role.id);

  return (
    <Modal
      open
      title={t('roles.permTitle', { name: role.roleName, code: role.roleCode })}
      width={isMobile ? '100%' : 820}
      style={isMobile ? { top: 8, maxWidth: 'calc(100vw - 16px)' } : undefined}
      footer={null}
      onCancel={onClose}
      destroyOnHidden
    >
      {permissions.isError || rolePerms.isError ? (
        <Result
          status="error"
          title={t('roles.permLoadFailed')}
          extra={<Button onClick={onClose}>{t('common.close')}</Button>}
        />
      ) : (
        <>
          <div className="nx-modal-lead">
            <span className="nx-modal-lead-icon"><SafetyCertificateOutlined /></span>
            <div className="nx-modal-lead-body">
              <div className="nx-modal-lead-title">
                {t('roles.permSelected', { selected: checkedSet.size, total: allIds.length })}
                {dirty && (
                  <span className="nx-perm-diff">
                    {addedCount > 0 && <Tag bordered={false} color="green" style={{ margin: 0 }}>+{addedCount}</Tag>}
                    {removedCount > 0 && <Tag bordered={false} color="red" style={{ margin: 0 }}>-{removedCount}</Tag>}
                  </span>
                )}
              </div>
              {t('roles.leadPerm')}
            </div>
          </div>
          <div className="nx-modal-toolbar nx-perm-toolbar">
            <Input
              allowClear
              prefix={<SearchOutlined style={{ color: '#94a3b8' }} />}
              placeholder={t('roles.searchPlaceholder')}
              value={keyword}
              onChange={(e) => setKeyword(e.target.value)}
            />
            <Select
              size="small"
              allowClear
              style={{ width: isMobile ? '100%' : 210 }}
              placeholder={t('roles.copyFromPlaceholder')}
              value={copyRoleId}
              loading={copyLoading}
              options={otherRoles.map((item) => ({ value: item.id, label: item.roleName }))}
              onChange={(value) => {
                setCopyRoleId(value);
                if (value) void copyFromRole(value);
              }}
            />
            <Checkbox checked={onlySelected} onChange={(e) => setOnlySelected(e.target.checked)}>
              {t('roles.onlySelected')}
            </Checkbox>
            <div style={{ flex: 1 }} />
            <Button size="small" onClick={() => setChecked(new Set(allIds))} disabled={checked === null}>
              {t('roles.selectAll')}
            </Button>
            <Button size="small" onClick={() => setChecked(new Set())} disabled={checked === null}>
              {t('roles.clear')}
            </Button>
          </div>
          <div className="nx-perm-groups">
            {visibleGroups.length === 0 ? (
              <div className="nx-perm-empty">{onlySelected ? t('roles.noSelected') : t('roles.noMatch')}</div>
            ) : (
              visibleGroups.map(([moduleCode, items]) => {
                const ids = items.map((p) => p.id);
                const selectedCount = ids.filter((id) => checkedSet.has(id)).length;
                const allChecked = selectedCount === ids.length && ids.length > 0;
                const someChecked = selectedCount > 0 && !allChecked;
                const isCollapsed = collapsed.has(moduleCode);
                return (
                  <div key={moduleCode} className={`nx-perm-group${allChecked ? ' is-full' : ''}${isCollapsed ? ' is-collapsed' : ''}`}>
                    <div className="nx-perm-group-head">
                      <button
                        type="button"
                        className="nx-perm-group-toggle"
                        aria-expanded={!isCollapsed}
                        aria-label={isCollapsed ? t('roles.expandGroup') : t('roles.collapseGroup')}
                        onClick={() => toggleCollapsed(moduleCode)}
                      >
                        {isCollapsed ? <RightOutlined /> : <DownOutlined />}
                      </button>
                      <Checkbox
                        checked={allChecked}
                        indeterminate={someChecked}
                        onChange={(e) => toggle(ids, e.target.checked)}
                      >
                        <span className="nx-perm-group-name">{moduleLabel(moduleCode)}</span>
                      </Checkbox>
                      <span className="nx-perm-group-meta">
                        {moduleCode} · {selectedCount}/{ids.length}
                      </span>
                    </div>
                    {!isCollapsed && (
                      <div className="nx-perm-items">
                        {items.map((p) => (
                          <Checkbox
                            key={p.id}
                            checked={checkedSet.has(p.id)}
                            onChange={(e) => toggle([p.id], e.target.checked)}
                          >
                            {p.permissionName}
                            <span className="nx-perm-item-code">{p.permissionCode}</span>
                          </Checkbox>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
          <div className="nx-modal-actions">
            <Button onClick={onClose}>{t('common.cancel')}</Button>
            <Button
              type="primary"
              icon={<SafetyCertificateOutlined />}
              loading={save.isPending}
              disabled={checked === null || !dirty}
              onClick={() => save.mutate()}
            >
              {t('roles.savePerms')}
            </Button>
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
    <Modal open title={t('roles.new')} width={600} footer={null} onCancel={onClose} destroyOnHidden>
      <div className="nx-modal-lead">
        <span className="nx-modal-lead-icon"><SafetyOutlined /></span>
        <div className="nx-modal-lead-body">
          <div className="nx-modal-lead-title">{t('roles.leadCreateTitle')}</div>
          {t('roles.leadCreate')}
        </div>
      </div>
      <Form form={form} layout="vertical" initialValues={{ scopeType: 'ALL' }} onFinish={(v) => create.mutate(v)}>
        <div className="nx-modal-section" style={{ marginTop: 14 }}>
          <div className="nx-modal-section-title">{t('roles.sectionBasic')}</div>
          <div className="nx-modal-grid">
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
          </div>
        </div>
        <div className="nx-modal-section">
          <div className="nx-modal-section-title">{t('roles.sectionScope')}</div>
          <Form.Item name="scopeType" label={t('roles.column.scope')} extra={t('roles.scopeExtra')} style={{ marginBottom: 0 }}>
            <Select options={ROLE_DATA_SCOPES.map((value) => ({ value, label: t('roles.scope.' + value) }))} />
          </Form.Item>
        </div>
        <div className="nx-modal-actions">
          <Button onClick={onClose}>{t('common.cancel')}</Button>
          <Button type="primary" icon={<PlusOutlined />} loading={create.isPending} onClick={() => form.submit()}>
            {t('roles.create')}
          </Button>
        </div>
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
    <Modal open title={t('roles.editTitle', { code: role.roleCode })} width={600} footer={null} onCancel={onClose} destroyOnHidden>
      <div className="nx-modal-lead">
        <span className="nx-modal-lead-icon"><EditOutlined /></span>
        <div className="nx-modal-lead-body">
          <div className="nx-modal-lead-title">{t('roles.leadEditTitle', { code: role.roleCode })}</div>
          {t('roles.leadEdit')}
        </div>
      </div>
      <Form
        form={form}
        layout="vertical"
        initialValues={{ roleName: role.roleName, scopeType: role.scopeType }}
        onFinish={(v) => update.mutate(v)}
      >
        <div className="nx-modal-section" style={{ marginTop: 14 }}>
          <div className="nx-modal-section-title">{t('roles.sectionBasic')}</div>
          <Form.Item name="roleName" label={t('roles.column.name')} rules={[{ required: true, whitespace: true, message: t('roles.required') }]}>
            <Input maxLength={100} />
          </Form.Item>
        </div>
        <div className="nx-modal-section">
          <div className="nx-modal-section-title">{t('roles.sectionScope')}</div>
          <Form.Item name="scopeType" label={t('roles.column.scope')} extra={t('roles.scopeExtra')} style={{ marginBottom: 0 }}>
            <Select options={ROLE_DATA_SCOPES.map((value) => ({ value, label: t('roles.scope.' + value) }))} />
          </Form.Item>
        </div>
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
  const [keyword, setKeyword] = useState('');
  const filteredRoles = useMemo(() => {
    const kw = keyword.trim().toLowerCase();
    return (roles.data ?? []).filter((r) => !kw
      || r.roleName.toLowerCase().includes(kw)
      || r.roleCode.toLowerCase().includes(kw));
  }, [roles.data, keyword]);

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
      <div className="nx-page-toolbar" style={{ justifyContent: 'space-between' }}>
        <Input
          allowClear
          prefix={<SearchOutlined style={{ color: '#94a3b8' }} />}
          placeholder={t('roles.searchRoles')}
          value={keyword}
          onChange={(e) => setKeyword(e.target.value)}
          style={{ width: 260, maxWidth: '100%' }}
        />
        {canManage && (
          <Button type="primary" icon={<PlusOutlined />} onClick={() => setCreating(true)}>
            {t('roles.new')}
          </Button>
        )}
      </div>
      <Table<RoleItem>
        className="nx-table"
        size="small"
        rowKey="id"
        loading={roles.isLoading}
        dataSource={filteredRoles}
        locale={{ emptyText: keyword.trim() ? t('roles.noRolesMatch') : undefined }}
        pagination={false}
        scroll={{ x: 'max-content' }}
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
          {
            title: t('roles.column.permissionCount'),
            dataIndex: 'permissionCount',
            width: 80,
            align: 'right',
            render: (v: number, r: RoleItem) => (canManage && !r.isSystem
              ? <Button type="link" size="small" style={{ padding: 0 }} onClick={() => setConfiguring(r)}>{v}</Button>
              : <span className="num">{v}</span>),
          },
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

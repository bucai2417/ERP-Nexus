import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Alert, App, Button, Card, Checkbox, Empty, Radio, Select, Space, Spin, Tag, Typography } from 'antd';
import { useEffect, useMemo, useState } from 'react';
import { useI18n } from '../../i18n';
import { ApiError, identityApi } from '../../services/api';

const { Text } = Typography;

interface NavView {
  entries: string[] | null;
  effective: string[];
  allowedByPermissions: string[];
}

function labelOf(t: (key: string) => string, key: string) {
  const translated = t(key);
  return translated === key ? key : translated;
}

export function NavEntriesPanel() {
  const { t } = useI18n();
  const { message } = App.useApp();
  const queryClient = useQueryClient();
  const [scope, setScope] = useState<'role' | 'user'>('role');
  const [roleId, setRoleId] = useState<string | null>(null);
  const [userId, setUserId] = useState<string | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [custom, setCustom] = useState(false);

  const usersQuery = useQuery({
    queryKey: ['identity', 'users', 'nav'],
    queryFn: () => identityApi.users({ page: 1, size: 100 }),
  });
  const rolesQuery = useQuery({
    queryKey: ['identity', 'roles'],
    queryFn: identityApi.roles,
  });
  const optionsQuery = useQuery({
    queryKey: ['identity', 'nav', 'options'],
    queryFn: identityApi.navOptions,
  });
  const roleNavQuery = useQuery({
    queryKey: ['identity', 'role', roleId, 'nav'],
    queryFn: () => identityApi.roleNav(roleId!),
    enabled: scope === 'role' && Boolean(roleId),
  });
  const userNavQuery = useQuery({
    queryKey: ['identity', 'user', userId, 'nav'],
    queryFn: () => identityApi.userNav(userId!),
    enabled: scope === 'user' && Boolean(userId),
  });
  const activeQuery = scope === 'role' ? roleNavQuery : userNavQuery;
  const view = activeQuery.data as (NavView & { roleCode?: string }) | undefined;

  useEffect(() => {
    if (!view) return;
    setCustom(view.entries !== null);
    setSelected(view.entries ?? view.allowedByPermissions);
  }, [view]);

  const allowedSet = useMemo(() => new Set(view?.allowedByPermissions ?? []), [view]);
  const roleLocked = scope === 'role' && view?.roleCode === 'ADMIN';
  const userOptions = useMemo(
    () => (usersQuery.data?.items ?? []).map((user) => ({
      value: user.id,
      label: `${user.displayName} (${user.loginName})`,
    })),
    [usersQuery.data],
  );
  const roleOptions = useMemo(
    () => (rolesQuery.data ?? []).map((role) => ({
      value: role.id,
      label: `${role.roleName} (${role.roleCode})`,
    })),
    [rolesQuery.data],
  );

  const saveNav = useMutation({
    mutationFn: async (payload: { entries: string[] | null; reset: boolean }): Promise<NavView> => {
      if (scope === 'role') {
        return payload.reset
          ? identityApi.resetRoleNav(roleId!)
          : identityApi.updateRoleNav(roleId!, payload.entries!);
      }
      return payload.reset
        ? identityApi.resetUserNav(userId!)
        : identityApi.updateUserNav(userId!, payload.entries!);
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: scope === 'role' ? ['identity', 'role'] : ['identity', 'user'] });
      await queryClient.invalidateQueries({ queryKey: ['me'] });
      message.success(t('nav.config.saved'));
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : t('nav.config.saveFailed')),
  });

  const groups = optionsQuery.data?.groups ?? [];
  const entries = optionsQuery.data?.entries ?? [];
  const editing = custom && !roleLocked;

  return (
    <Space direction="vertical" size={12} style={{ width: '100%' }}>
      <Alert type="info" showIcon message={t('nav.config.hint')} />
      <Card size="small" title={t('nav.config.target')}>
        <Space wrap>
          <Radio.Group
            size="small"
            value={scope}
            onChange={(e) => {
              const next = e.target.value as 'role' | 'user';
              setScope(next);
              setSelected([]);
              setCustom(false);
            }}
          >
            <Radio.Button value="role">{t('nav.config.role')}</Radio.Button>
            <Radio.Button value="user">{t('nav.config.user')}</Radio.Button>
          </Radio.Group>
          {scope === 'role' ? (
            <Select
              showSearch
              optionFilterProp="label"
              style={{ width: 280, maxWidth: '100%' }}
              placeholder={t('nav.config.selectRole')}
              loading={rolesQuery.isLoading}
              value={roleId}
              options={roleOptions}
              onChange={setRoleId}
            />
          ) : (
            <Select
              showSearch
              optionFilterProp="label"
              style={{ width: 320, maxWidth: '100%' }}
              placeholder={t('nav.config.selectUser')}
              loading={usersQuery.isLoading}
              value={userId}
              options={userOptions}
              onChange={setUserId}
            />
          )}
        </Space>
        <div style={{ fontSize: 12, color: '#64748B', marginTop: 8 }}>
          {scope === 'role' ? t('nav.config.roleHint') : t('nav.config.userHint')}
        </div>
      </Card>
      {(roleId || userId) && (
        <Card
          size="small"
          title={t('nav.config.title')}
          extra={(
            <Space wrap>
              <Radio.Group
                size="small"
                value={custom && !roleLocked ? 'custom' : 'default'}
                onChange={(e) => {
                  const isCustom = e.target.value === 'custom';
                  setCustom(isCustom);
                  if (!isCustom) setSelected(view?.allowedByPermissions ?? []);
                }}
                disabled={roleLocked}
              >
                <Radio.Button value="default">{t('nav.config.default')}</Radio.Button>
                <Radio.Button value="custom">{t('nav.config.custom')}</Radio.Button>
              </Radio.Group>
              <Button size="small" disabled={!editing} onClick={() => setSelected([...allowedSet])}>
                {t('nav.config.selectAll')}
              </Button>
              <Button size="small" disabled={!editing} onClick={() => setSelected([])}>
                {t('nav.config.clearAll')}
              </Button>
              <Button
                size="small"
                loading={saveNav.isPending}
                disabled={roleLocked}
                onClick={() => saveNav.mutate(editing ? { entries: selected, reset: false } : { entries: null, reset: true })}
              >
                {editing ? t('nav.config.save') : t('nav.config.reset')}
              </Button>
            </Space>
          )}
        >
          {activeQuery.isLoading && <Spin />}
          {activeQuery.isError && (
            <Alert
              type="error"
              showIcon
              message={activeQuery.error instanceof ApiError ? activeQuery.error.message : t('nav.config.loadFailed')}
            />
          )}
          {view && (
            <Space size={8} wrap style={{ marginBottom: 12 }}>
              <Tag color="blue">{t('nav.config.allowed')}：{view.allowedByPermissions.length}</Tag>
              <Tag color="green">{t('nav.config.effective')}：{view.effective.length}</Tag>
              {view.entries === null && <Tag>{t('nav.config.default')}</Tag>}
            </Space>
          )}
          {groups.map((group) => {
            const groupEntries = entries.filter((entry) => entry.groupKey === group.key);
            return (
              <div key={group.key} style={{ marginBottom: 14 }}>
                <Text strong style={{ display: 'block', marginBottom: 6 }}>{labelOf(t, group.key)}</Text>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(210px, 1fr))', gap: 6 }}>
                  {groupEntries.map((entry) => {
                    const allowed = allowedSet.has(entry.key);
                    return (
                      <Checkbox
                        key={entry.key}
                        disabled={!editing || !allowed}
                        checked={editing ? selected.includes(entry.key) : view?.effective.includes(entry.key) ?? allowed}
                        title={!allowed ? t('nav.config.noPermission') : undefined}
                        onChange={(e) => {
                          const checked = e.target.checked;
                          setSelected((prev) => checked ? [...new Set([...prev, entry.key])] : prev.filter((k) => k !== entry.key));
                        }}
                      >
                        <span style={!allowed ? { color: '#94A3B8' } : undefined}>
                          {labelOf(t, entry.labelKey)}
                        </span>
                        {!allowed && (
                          <Text type="secondary" style={{ fontSize: 11, marginLeft: 4 }}>{t('nav.config.noPermission')}</Text>
                        )}
                      </Checkbox>
                    );
                  })}
                </div>
              </div>
            );
          })}
          {!optionsQuery.isLoading && entries.length === 0 && (
            <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={t('common.empty')} />
          )}
        </Card>
      )}
    </Space>
  );
}

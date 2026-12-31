import { useI18n } from '../../i18n';
import { useSearchParams } from 'react-router-dom';
import { ApiOutlined, AppstoreOutlined, AuditOutlined, BranchesOutlined, CloudUploadOutlined, DashboardOutlined, FileTextOutlined, MenuOutlined, RobotOutlined, SafetyCertificateOutlined, ScheduleOutlined, SettingOutlined, UserOutlined } from '@ant-design/icons';
import { Badge, Result, Typography } from 'antd';
import { useMemo, type ReactNode } from 'react';
import { PERMISSIONS } from '@nexus/shared';
import { authApi } from '../../services/api';
import { useQuery } from '@tanstack/react-query';
import { AiTab } from './AiTab';
import { AuditTab } from './AuditTab';
import { ChannelTab } from './ChannelTab';
import { CustomFieldsTab } from './CustomFieldsTab';
import { DeveloperCenterTab } from './tabs/DeveloperCenterTab';
import { IntegrationsTab } from './IntegrationsTab';
import { JobsTab } from './JobsTab';
import { NavEntriesPanel } from './NavEntriesPanel';
import { OrgTab } from './OrgTab';
import { OpsTab } from './OpsTab';
import { OutboxTab } from './OutboxTab';
import { PrintTemplatesTab } from './PrintTemplatesTab';
import { RolesTab } from './RolesTab';
import { UsersTab } from './UsersTab';

const { Title, Text } = Typography;

interface SettingsSection {
  key: string;
  group: string;
  icon: ReactNode;
  label: string;
  description: string;
  children: React.ReactNode;
}

export function SettingsPage() {
  const { t } = useI18n();
  const { data } = useQuery({ queryKey: ['me'], queryFn: authApi.me, retry: false });
  const [search, setSearch] = useSearchParams();
  const permissions = new Set(data?.user.permissions ?? []);

  const items = useMemo<SettingsSection[]>(() => [
    ...(permissions.has(PERMISSIONS.PLATFORM_ORG_VIEW) || permissions.has(PERMISSIONS.PLATFORM_LEGAL_ENTITY_MANAGE)
      ? [{ key: 'org', group: 'identity', icon: <AppstoreOutlined />, label: t('settings.tab.org'), description: t('settings.desc.org'), children: <OrgTab /> }] : []),
    ...(permissions.has(PERMISSIONS.IDENTITY_USER_MANAGE)
      ? [{ key: 'users', group: 'identity', icon: <UserOutlined />, label: t('settings.tab.users'), description: t('settings.desc.users'), children: <UsersTab /> }] : []),
    ...(permissions.has(PERMISSIONS.IDENTITY_USER_MANAGE)
      ? [{ key: 'nav', group: 'identity', icon: <MenuOutlined />, label: t('settings.tab.nav'), description: t('settings.desc.nav'), children: <NavEntriesPanel /> }] : []),
    ...(permissions.has(PERMISSIONS.IDENTITY_ROLE_MANAGE)
      ? [{ key: 'roles', group: 'identity', icon: <SafetyCertificateOutlined />, label: t('settings.tab.roles'), description: t('settings.desc.roles'), children: <RolesTab /> }] : []),
    ...(permissions.has(PERMISSIONS.NOTIFICATION_CHANNEL_MANAGE)
      ? [{ key: 'channel', group: 'business', icon: <BranchesOutlined />, label: t('settings.tab.channel'), description: t('settings.desc.channel'), children: <ChannelTab /> }] : []),
    ...(permissions.has(PERMISSIONS.PRINT_MANAGE)
      ? [{ key: 'print', group: 'business', icon: <FileTextOutlined />, label: t('settings.tab.print'), description: t('settings.desc.print'), children: <PrintTemplatesTab /> }] : []),
    ...(permissions.has(PERMISSIONS.CUSTOM_FIELD_MANAGE)
      ? [{ key: 'customfields', group: 'business', icon: <AppstoreOutlined />, label: t('settings.tab.customfields'), description: t('settings.desc.customfields'), children: <CustomFieldsTab /> }] : []),
    ...(permissions.has(PERMISSIONS.INTEGRATION_MANAGE)
      ? [{ key: 'integrations', group: 'platform', icon: <CloudUploadOutlined />, label: t('settings.tab.integrations'), description: t('settings.desc.integrations'), children: <IntegrationsTab /> }] : []),
    ...(permissions.has(PERMISSIONS.AI_CONFIG_MANAGE)
      ? [{ key: 'ai', group: 'platform', icon: <RobotOutlined />, label: t('settings.tab.ai'), description: t('settings.desc.ai'), children: <AiTab /> }] : []),
    ...(permissions.has(PERMISSIONS.PLATFORM_TENANT_MANAGE)
      ? [{ key: 'outbox', group: 'platform', icon: <CloudUploadOutlined />, label: t('settings.tab.outbox'), description: t('settings.desc.outbox'), children: <OutboxTab /> }] : []),
    ...(permissions.has(PERMISSIONS.PLATFORM_TENANT_MANAGE)
      ? [{ key: 'developer', group: 'platform', icon: <ApiOutlined />, label: t('settings.tab.developer'), description: t('settings.desc.developer'), children: <DeveloperCenterTab /> }] : []),
    ...(permissions.has(PERMISSIONS.SYSTEM_AUDIT_VIEW)
      ? [{ key: 'ops', group: 'operations', icon: <DashboardOutlined />, label: t('settings.tab.ops'), description: t('settings.desc.ops'), children: <OpsTab /> }] : []),
    ...(permissions.has(PERMISSIONS.SYSTEM_JOB_VIEW)
      ? [{ key: 'jobs', group: 'operations', icon: <ScheduleOutlined />, label: t('settings.tab.jobs'), description: t('settings.desc.jobs'), children: <JobsTab /> }] : []),
    ...(permissions.has(PERMISSIONS.SYSTEM_AUDIT_VIEW)
      ? [{ key: 'audit', group: 'operations', icon: <AuditOutlined />, label: t('settings.tab.audit'), description: t('settings.desc.audit'), children: <AuditTab /> }] : []),
  ], [permissions, t]);

  const activeKey = items.some((i) => i.key === search.get('tab')) ? search.get('tab')! : items[0]?.key;
  const active = items.find((i) => i.key === activeKey);
  const select = (key: string) => setSearch({ tab: key }, { replace: true });

  if (items.length === 0) {
    return <Result status="403" title={t('settings.noPermission')} subTitle={t('settings.noPermissionSub')} />;
  }

  const groups = [
    { key: 'identity', label: t('settings.group.identity') },
    { key: 'business', label: t('settings.group.business') },
    { key: 'platform', label: t('settings.group.platform') },
    { key: 'operations', label: t('settings.group.operations') },
  ];

  return (
    <div className="nx-settings-shell">
      <div className="nx-settings">
        <aside className="nx-settings-nav" aria-label={t('nav.settings')}>
          <div className="nx-settings-nav-head">
            <SettingOutlined />
            <span>{t('settings.title')}</span>
          </div>
          <nav className="nx-settings-nav-list">
            {groups.map((group) => {
              const groupItems = items.filter((i) => i.group === group.key);
              if (!groupItems.length) return null;
              return (
                <div className="nx-settings-group" key={group.key}>
                  <div className="nx-settings-group-label">{group.label}</div>
                  {groupItems.map((item) => (
                    <button
                      type="button"
                      key={item.key}
                      className={`nx-settings-nav-item${activeKey === item.key ? ' is-active' : ''}`}
                      aria-current={activeKey === item.key ? 'page' : undefined}
                      onClick={() => select(item.key)}
                    >
                      <span className="nx-settings-nav-icon">{item.icon}</span>
                      <span className="nx-settings-nav-text">{item.label}</span>
                    </button>
                  ))}
                </div>
              );
            })}
          </nav>
        </aside>
        <section className="nx-settings-main">
          <header className="nx-settings-header">
            <div className="nx-settings-header-title">
              <span className="nx-settings-header-icon">{active?.icon}</span>
              <div>
                <Title level={5} style={{ margin: 0 }}>{active?.label}</Title>
                <Text type="secondary">{active?.description}</Text>
              </div>
            </div>
            <Badge count={items.length} color="#eff4ff" style={{ color: '#2563eb', boxShadow: 'none' }} />
          </header>
          <div className="nx-settings-body" key={activeKey}>{active?.children}</div>
        </section>
      </div>
    </div>
  );
}

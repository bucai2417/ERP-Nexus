import { useQuery } from '@tanstack/react-query';
import { useI18n } from '../../i18n';
import { Result, Tabs, Typography } from 'antd';
import { PERMISSIONS } from '@nexus/shared';
import { authApi } from '../../services/api';
import { AiTab } from './AiTab';
import { AuditTab } from './AuditTab';
import { ChannelTab } from './ChannelTab';
import { CustomFieldsTab } from './CustomFieldsTab';
import { IntegrationsTab } from './IntegrationsTab';
import { JobsTab } from './JobsTab';
import { OutboxTab } from './OutboxTab';
import { OrgTab } from './OrgTab';
import { PrintTemplatesTab } from './PrintTemplatesTab';
import { RolesTab } from './RolesTab';
import { UsersTab } from './UsersTab';

const { Title } = Typography;

export function SettingsPage() {
  const { t } = useI18n();
  const { data } = useQuery({ queryKey: ['me'], queryFn: authApi.me, retry: false });
  const permissions = new Set(data?.user.permissions ?? []);

  const canViewOrg = permissions.has(PERMISSIONS.PLATFORM_ORG_VIEW) || permissions.has(PERMISSIONS.PLATFORM_LEGAL_ENTITY_MANAGE);
  const canManageUsers = permissions.has(PERMISSIONS.IDENTITY_USER_MANAGE);
  const canManageRoles = permissions.has(PERMISSIONS.IDENTITY_ROLE_MANAGE);
  const canViewAudit = permissions.has(PERMISSIONS.SYSTEM_AUDIT_VIEW);
  const canManageChannel = permissions.has(PERMISSIONS.NOTIFICATION_CHANNEL_MANAGE);
  const canManagePrint = permissions.has(PERMISSIONS.PRINT_MANAGE);
  const canViewJobs = permissions.has(PERMISSIONS.SYSTEM_JOB_VIEW);
  const canManageCustomFields = permissions.has(PERMISSIONS.CUSTOM_FIELD_MANAGE);
  const canManageIntegrations = permissions.has(PERMISSIONS.INTEGRATION_MANAGE);
  const canManageAi = permissions.has(PERMISSIONS.AI_CONFIG_MANAGE);

  const items = [
    ...(canViewOrg ? [{ key: 'org', label: t('settings.tab.org'), children: <OrgTab /> }] : []),
    ...(canManageUsers ? [{ key: 'users', label: t('settings.tab.users'), children: <UsersTab /> }] : []),
    ...(canManageRoles ? [{ key: 'roles', label: t('settings.tab.roles'), children: <RolesTab /> }] : []),
    ...(canManageChannel ? [{ key: 'channel', label: t('settings.tab.channel'), children: <ChannelTab /> }] : []),
    ...(canManagePrint ? [{ key: 'print', label: t('settings.tab.print'), children: <PrintTemplatesTab /> }] : []),
    ...(canManageCustomFields ? [{ key: 'customfields', label: t('settings.tab.customfields'), children: <CustomFieldsTab /> }] : []),
    ...(canManageIntegrations ? [{ key: 'integrations', label: t('settings.tab.integrations'), children: <IntegrationsTab /> }] : []),
    ...(canManageAi ? [{ key: 'ai', label: t('settings.tab.ai'), children: <AiTab /> }] : []),
    ...(permissions.has(PERMISSIONS.PLATFORM_TENANT_MANAGE) ? [{ key: 'outbox', label: t('settings.tab.outbox'), children: <OutboxTab /> }] : []),
    ...(canViewJobs ? [{ key: 'jobs', label: t('settings.tab.jobs'), children: <JobsTab /> }] : []),
    ...(canViewAudit ? [{ key: 'audit', label: t('settings.tab.audit'), children: <AuditTab /> }] : []),
  ];

  return (
    <div>
      <Title level={4} style={{ marginTop: 0, marginBottom: 16 }}>
        {t('settings.title')}
      </Title>
      {items.length === 0 ? (
        <Result status="403" title={t('settings.noPermission')} subTitle={t('settings.noPermissionSub')} />
      ) : (
        <Tabs items={items} />
      )}
    </div>
  );
}

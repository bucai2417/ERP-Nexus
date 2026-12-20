import { useQuery } from '@tanstack/react-query';
import { Result, Tabs, Typography } from 'antd';
import { PERMISSIONS } from '@nexus/shared';
import { authApi } from '../../services/api';
import { AuditTab } from './AuditTab';
import { ChannelTab } from './ChannelTab';
import { CustomFieldsTab } from './CustomFieldsTab';
import { IntegrationsTab } from './IntegrationsTab';
import { JobsTab } from './JobsTab';
import { OrgTab } from './OrgTab';
import { PrintTemplatesTab } from './PrintTemplatesTab';
import { RolesTab } from './RolesTab';
import { UsersTab } from './UsersTab';

const { Title } = Typography;

export function SettingsPage() {
  const { data } = useQuery({ queryKey: ['me'], queryFn: authApi.me, retry: false });
  const permissions = new Set(data?.user.permissions ?? []);

  const canViewOrg = permissions.has(PERMISSIONS.PLATFORM_ORG_VIEW);
  const canManageUsers = permissions.has(PERMISSIONS.IDENTITY_USER_MANAGE);
  const canManageRoles = permissions.has(PERMISSIONS.IDENTITY_ROLE_MANAGE);
  const canViewAudit = permissions.has(PERMISSIONS.SYSTEM_AUDIT_VIEW);
  const canManageChannel = permissions.has(PERMISSIONS.NOTIFICATION_CHANNEL_MANAGE);
  const canManagePrint = permissions.has(PERMISSIONS.PRINT_MANAGE);
  const canViewJobs = permissions.has(PERMISSIONS.SYSTEM_JOB_VIEW);
  const canManageCustomFields = permissions.has(PERMISSIONS.CUSTOM_FIELD_MANAGE);
  const canManageIntegrations = permissions.has(PERMISSIONS.INTEGRATION_MANAGE);

  const items = [
    ...(canViewOrg ? [{ key: 'org', label: '组织管理', children: <OrgTab /> }] : []),
    ...(canManageUsers ? [{ key: 'users', label: '用户管理', children: <UsersTab /> }] : []),
    ...(canManageRoles ? [{ key: 'roles', label: '角色权限', children: <RolesTab /> }] : []),
    ...(canManageChannel ? [{ key: 'channel', label: '消息通道', children: <ChannelTab /> }] : []),
    ...(canManagePrint ? [{ key: 'print', label: '打印模板', children: <PrintTemplatesTab /> }] : []),
    ...(canManageCustomFields ? [{ key: 'customfields', label: '自定义字段', children: <CustomFieldsTab /> }] : []),
    ...(canManageIntegrations ? [{ key: 'integrations', label: '第三方集成', children: <IntegrationsTab /> }] : []),
    ...(canViewJobs ? [{ key: 'jobs', label: '调度任务', children: <JobsTab /> }] : []),
    ...(canViewAudit ? [{ key: 'audit', label: '审计日志', children: <AuditTab /> }] : []),
  ];

  return (
    <div>
      <Title level={4} style={{ marginTop: 0, marginBottom: 16 }}>
        系统设置
      </Title>
      {items.length === 0 ? (
        <Result status="403" title="无权限" subTitle="当前账号没有系统设置相关权限。" />
      ) : (
        <Tabs items={items} />
      )}
    </div>
  );
}

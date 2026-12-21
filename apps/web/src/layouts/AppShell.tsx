import {
  AccountBookOutlined,
  AlertOutlined,
  ApartmentOutlined,
  AppstoreOutlined,
  AuditOutlined,
  BankOutlined,
  BarChartOutlined,
  DatabaseOutlined,
  DollarOutlined,
  DownOutlined,
  InboxOutlined,
  LineChartOutlined,
  LogoutOutlined,
  PaperClipOutlined,
  ProfileOutlined,
  RobotOutlined,
  RocketOutlined,
  SafetyCertificateOutlined,
  SearchOutlined,
  SettingOutlined,
  ShopOutlined,
  ShoppingCartOutlined,
  TeamOutlined,
  ThunderboltOutlined,
  ToolOutlined,
} from '@ant-design/icons';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Avatar, Button, Dropdown, Layout, Menu } from 'antd';
import { useEffect, useState } from 'react';
import { Outlet, useLocation, useNavigate } from 'react-router-dom';
import { PERMISSIONS } from '@nexus/shared';
import { ChangePassword } from '../components/ChangePassword';
import { CommandPalette, type PalettePage } from '../components/CommandPalette';
import { MfaModal } from '../components/MfaModal';
import { useI18n } from '../i18n';
import { authApi } from '../services/api';
import { NotificationBell } from './NotificationBell';

const { Sider, Header, Content } = Layout;

const PAGE_TITLES: Record<string, string> = {
  '/': 'nav.dashboard',
  '/onboarding': 'nav.onboarding',
  '/alerts': 'nav.alerts',
  '/automation': 'nav.automation',
  '/workflow': 'nav.workflow',
  '/ai': 'nav.ai',
  '/masterdata': 'nav.masterdata',
  '/portal': 'nav.portal',
  '/sales/orders': 'nav.salesOrders',
  '/sales/quotations': 'nav.salesQuotations',
  '/purchase/orders': 'nav.purchaseOrders',
  '/purchase/requisitions': 'nav.purchaseRequisitions',
  '/inventory': 'nav.inventory',
  '/expense': 'nav.expense',
  '/finance': 'nav.finance',
  '/funds': 'nav.funds',
  '/reports': 'nav.reports',
  '/bi': 'nav.bi',
  '/contracts': 'nav.contracts',
  '/projects': 'nav.projects',
  '/budgets': 'nav.budgets',
  '/quality': 'nav.quality',
  '/assets': 'nav.assets',
  '/hr': 'nav.hr',
  '/manufacturing/boms': 'nav.boms',
  '/manufacturing/orders': 'nav.productionOrders',
  '/retail': 'nav.retail',
  '/ecommerce': 'nav.ecommerce',
  '/crm/leads': 'nav.crmLeads',
  '/crm/opportunities': 'nav.crmOpportunities',
  '/crm/activities': 'nav.crmActivities',
  '/data': 'nav.data',
  '/attachments': 'nav.attachments',
  '/settings': 'nav.settings',
};

type Need = string | readonly string[];

function allow(permissions: Set<string>, need?: Need): boolean {
  if (!need) return true;
  if (typeof need === 'string') return permissions.has(need);
  return need.some((code) => permissions.has(code));
}

function leaf(key: string, labelKey: string, icon: React.ReactNode, permissions: Set<string>, need?: Need) {
  return allow(permissions, need) ? { key, icon, label: labelKey } : null;
}

/** 每个子菜单包含的路由，用于按当前路径自动展开。 */
const SUBMENU_PATHS: Record<string, string[]> = {
  'sales-root': ['/sales/orders', '/sales/quotations', '/crm/leads', '/crm/opportunities', '/crm/activities'],
  'supply-root': ['/purchase/orders', '/purchase/requisitions', '/inventory'],
  'ext-biz': ['/contracts', '/projects', '/budgets'],
  'ext-mfg': ['/manufacturing/boms', '/manufacturing/orders', '/quality'],
  'ext-hr': ['/hr', '/assets'],
  'ext-commerce': ['/retail', '/ecommerce'],
};

function parentKeysFor(pathname: string): string[] {
  return Object.entries(SUBMENU_PATHS)
    .filter(([, paths]) => paths.includes(pathname))
    .map(([key]) => key);
}

interface RawMenuItem {
  key?: string;
  icon?: React.ReactNode;
  label: string;
  type?: 'group';
  children?: RawMenuItem[];
}

function translateItems(items: RawMenuItem[], t: (key: string) => string): RawMenuItem[] {
  return items.map((item) => ({
    ...item,
    label: t(item.label),
    ...(item.children ? { children: translateItems(item.children, t) } : {}),
  }));
}

function buildMenuItems(permissions: Set<string>, canAccessSettings: boolean, t: (key: string) => string): any[] {
  const leafItems = (items: ({ key: string; icon?: React.ReactNode; label: string } | null)[]) =>
    items.filter((i): i is { key: string; icon?: React.ReactNode; label: string } => i !== null);
  const submenu = (key: string, icon: React.ReactNode, labelKey: string, children: ({ key: string; label: string } | null)[]) => {
    const shown = children.filter((c): c is { key: string; label: string } => c !== null);
    return shown.length ? [{ key, icon, label: labelKey, children: shown }] : [];
  };
  const plain = (key: string, labelKey: string, need?: Need) => (allow(permissions, need) ? { key, label: labelKey } : null);

  const raw: RawMenuItem[] = [
    {
      type: 'group',
      label: 'nav.group.workbench',
      children: leafItems([
        leaf('/', 'nav.dashboard', <AppstoreOutlined />, permissions),
        leaf('/onboarding', 'nav.onboarding', <RocketOutlined />, permissions),
        leaf('/bi', 'nav.bi', <LineChartOutlined />, permissions, PERMISSIONS.REPORT_DASHBOARD_VIEW),
        leaf('/alerts', 'nav.alerts', <AlertOutlined />, permissions, PERMISSIONS.ALERT_VIEW),
        leaf('/automation', 'nav.automation', <ThunderboltOutlined />, permissions, PERMISSIONS.AUTOMATION_VIEW),
        leaf('/workflow', 'nav.workflow', <AuditOutlined />, permissions),
        leaf('/ai', 'nav.ai', <RobotOutlined />, permissions, PERMISSIONS.AI_ASSISTANT_USE),
      ]),
    },
    {
      type: 'group',
      label: 'nav.group.business',
      children: [
        ...leafItems([
          leaf('/masterdata', 'nav.masterdata', <ProfileOutlined />, permissions, [
            PERMISSIONS.MASTERDATA_CUSTOMER_VIEW,
            PERMISSIONS.MASTERDATA_SUPPLIER_VIEW,
            PERMISSIONS.MASTERDATA_MATERIAL_VIEW,
          ]),
          leaf('/portal', 'nav.portal', <ApartmentOutlined />, permissions, PERMISSIONS.PORTAL_VIEW),
        ]),
        ...submenu('sales-root', <ShoppingCartOutlined />, 'nav.salesRoot', [
          plain('/sales/orders', 'nav.salesOrders', PERMISSIONS.SALES_ORDER_VIEW),
          plain('/sales/quotations', 'nav.salesQuotations', PERMISSIONS.SALES_ORDER_VIEW),
          plain('/crm/leads', 'nav.crmLeads', 'crm:view'),
          plain('/crm/opportunities', 'nav.crmOpportunities', 'crm:view'),
          plain('/crm/activities', 'nav.crmActivities', 'crm:view'),
        ]),
        ...submenu('supply-root', <InboxOutlined />, 'nav.supplyRoot', [
          plain('/purchase/orders', 'nav.purchaseOrders', PERMISSIONS.PURCHASE_ORDER_VIEW),
          plain('/purchase/requisitions', 'nav.purchaseRequisitions', PERMISSIONS.PURCHASE_ORDER_VIEW),
          plain('/inventory', 'nav.inventory', PERMISSIONS.INVENTORY_STOCK_VIEW),
        ]),
      ],
    },
    {
      type: 'group',
      label: 'nav.group.finance',
      children: leafItems([
        leaf('/finance', 'nav.finance', <DollarOutlined />, permissions, [
          PERMISSIONS.FINANCE_LEDGER_VIEW,
          PERMISSIONS.FINANCE_INVOICE_VIEW,
          PERMISSIONS.FINANCE_PAYMENT_VIEW,
          PERMISSIONS.FINANCE_PERIOD_VIEW,
        ]),
        leaf('/funds', 'nav.funds', <BankOutlined />, permissions, PERMISSIONS.FUNDS_VIEW),
        leaf('/expense', 'nav.expense', <AccountBookOutlined />, permissions, PERMISSIONS.EXPENSE_CLAIM_VIEW),
        leaf('/reports', 'nav.reports', <BarChartOutlined />, permissions, PERMISSIONS.REPORT_DASHBOARD_VIEW),
      ]),
    },
    {
      type: 'group',
      label: 'nav.group.ext',
      children: [
        ...submenu('ext-biz', <AppstoreOutlined />, 'nav.extBiz', [
          plain('/contracts', 'nav.contracts', 'contract:view'),
          plain('/projects', 'nav.projects', 'project:view'),
          plain('/budgets', 'nav.budgets', 'budget:view'),
        ]),
        ...submenu('ext-mfg', <ToolOutlined />, 'nav.extMfg', [
          plain('/manufacturing/boms', 'nav.boms', 'manufacturing:view'),
          plain('/manufacturing/orders', 'nav.productionOrders', 'manufacturing:view'),
          plain('/quality', 'nav.quality', 'quality:view'),
        ]),
        ...submenu('ext-hr', <TeamOutlined />, 'nav.extHr', [
          plain('/hr', 'nav.hr', 'hr:view'),
          plain('/assets', 'nav.assets', 'asset:view'),
        ]),
        ...submenu('ext-commerce', <ShopOutlined />, 'nav.extCommerce', [
          plain('/retail', 'nav.retail', 'retail:view'),
          plain('/ecommerce', 'nav.ecommerce', 'ecommerce:view'),
        ]),
      ],
    },
    {
      type: 'group',
      label: 'nav.group.system',
      children: [
        ...(canAccessSettings
          ? [{ key: '/settings', icon: <SettingOutlined />, label: 'nav.settings' }]
          : []),
        ...leafItems([leaf('/data', 'nav.data', <DatabaseOutlined />, permissions, PERMISSIONS.DATA_VIEW)]),
        ...leafItems([leaf('/attachments', 'nav.attachments', <PaperClipOutlined />, permissions, PERMISSIONS.ATTACHMENT_MANAGE)]),
      ],
    },
  ];
  return translateItems(raw, t).filter((group) => (group.children?.length ?? 0) > 0);
}

export function AppShell() {
  const { t, locale, setLocale } = useI18n();
  const navigate = useNavigate();
  const location = useLocation();
  const queryClient = useQueryClient();
  const { data } = useQuery({ queryKey: ['me'], queryFn: authApi.me, retry: false });
  const [openKeys, setOpenKeys] = useState<string[]>(() => parentKeysFor(location.pathname));
  const [mfaOpen, setMfaOpen] = useState(false);
  const [passwordOpen, setPasswordOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((v) => !v);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  useEffect(() => {
    const parents = parentKeysFor(location.pathname);
    if (parents.length) setOpenKeys((prev) => [...new Set([...prev, ...parents])]);
  }, [location.pathname]);

  const logout = useMutation({
    mutationFn: authApi.logout,
    onSettled: () => {
      queryClient.clear();
      navigate('/login', { replace: true });
    },
  });

  const user = data?.user;
  const permissions = new Set(user?.permissions ?? []);
  const canAccessSettings =
    permissions.has(PERMISSIONS.PLATFORM_ORG_VIEW) ||
    permissions.has(PERMISSIONS.IDENTITY_USER_MANAGE) ||
    permissions.has(PERMISSIONS.IDENTITY_ROLE_MANAGE) ||
    permissions.has(PERMISSIONS.NOTIFICATION_CHANNEL_MANAGE) ||
    permissions.has(PERMISSIONS.PRINT_MANAGE) ||
    permissions.has(PERMISSIONS.CUSTOM_FIELD_MANAGE) ||
    permissions.has(PERMISSIONS.INTEGRATION_MANAGE) ||
    permissions.has(PERMISSIONS.SYSTEM_JOB_VIEW) ||
    permissions.has(PERMISSIONS.SYSTEM_AUDIT_VIEW);
  const menuItems = buildMenuItems(permissions, canAccessSettings, t);
  const palettePages: PalettePage[] = [];
  const collectPages = (items: any[]) => {
    for (const item of items) {
      if (item?.children?.length) collectPages(item.children);
      else if (typeof item?.key === 'string' && item.key.startsWith('/')) {
        palettePages.push({ path: item.key, label: typeof item.label === 'string' ? item.label : item.key });
      }
    }
  };
  collectPages(menuItems as any[]);
  const pageTitleKey = PAGE_TITLES[location.pathname];
  const pageTitle = pageTitleKey ? t(pageTitleKey) : 'NEXUS ERP';

  return (
    <Layout style={{ height: '100vh' }}>
      <Sider
        className="nx-sider"
        width={236}
        style={{
          borderRight: '1px solid #EEF2F7',
          background: '#FFFFFF',
          height: '100vh',
          overflow: 'hidden',
        }}
      >
        <div
          onClick={() => navigate('/')}
          style={{
            flexShrink: 0,
            height: 62,
            display: 'flex',
            alignItems: 'center',
            gap: 10,
            padding: '0 22px',
            cursor: 'pointer',
            borderBottom: '1px solid #F1F5F9',
          }}
        >
          <span
            style={{
              width: 32,
              height: 32,
              borderRadius: 10,
              background: 'linear-gradient(135deg, #4F5BE8 0%, #7C86FF 100%)',
              color: '#fff',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontSize: 16,
              fontWeight: 700,
              boxShadow: '0 4px 12px rgba(79,91,232,0.28)',
            }}
          >
            N
          </span>
          <span style={{ fontSize: 17, fontWeight: 700, letterSpacing: 0.2, color: '#0F172A' }}>
            Nexus <span style={{ fontWeight: 500, fontSize: 12, color: '#94A3B8', marginLeft: 2 }}>ERP</span>
          </span>
        </div>
        <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', overflowX: 'hidden' }}>
          <Menu
            mode="inline"
            selectedKeys={[location.pathname]}
            openKeys={openKeys}
            onOpenChange={(keys) => setOpenKeys(keys as string[])}
            items={menuItems}
            onClick={({ key }) => {
              if (key.startsWith('/')) navigate(key);
            }}
            style={{ borderInlineEnd: 'none', paddingTop: 4, paddingBottom: 8, fontSize: 13.5 }}
          />
        </div>
        <div
          style={{
            flexShrink: 0,
            textAlign: 'center',
            color: '#CBD5E1',
            fontSize: 11,
            letterSpacing: 0.3,
            padding: '8px 0 12px',
            borderTop: '1px solid #F8FAFC',
          }}
        >
          v1.1 · {t('brand.sub')}
        </div>
      </Sider>
      <Layout style={{ background: 'transparent' }}>
        <Header
          style={{
            height: 62,
            padding: '0 28px',
            display: 'flex',
            alignItems: 'center',
            gap: 14,
            borderBottom: '1px solid #EEF2F7',
            background: 'rgba(255,255,255,0.82)',
            backdropFilter: 'blur(14px)',
            position: 'sticky',
            top: 0,
            zIndex: 20,
          }}
        >
          <div style={{ display: 'flex', flexDirection: 'column', lineHeight: 1.25 }}>
            <span style={{ fontSize: 11, color: '#94A3B8', letterSpacing: 0.4 }}>{t('header.workspace')}</span>
            <span style={{ fontSize: 15, fontWeight: 600, color: '#0F172A' }}>{pageTitle}</span>
          </div>
          <div style={{ flex: 1 }} />
          <span
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
              padding: '5px 12px',
              borderRadius: 999,
              background: '#F8FAFC',
              border: '1px solid #EEF2F7',
              color: '#475569',
              fontSize: 12,
            }}
          >
            <span style={{ width: 6, height: 6, borderRadius: 999, background: '#22C55E', display: 'inline-block' }} />
            {user?.tenantName ?? ''}
            {user?.legalEntityName ? ` · ${user.legalEntityName}` : ''}
          </span>
          <Button
            type="text"
            size="small"
            icon={<SearchOutlined />}
            onClick={() => setPaletteOpen(true)}
            title="Ctrl / ⌘ + K"
            style={{ color: '#475569', fontSize: 12 }}
          >
            {t('header.search')} <span style={{ color: '#94A3B8', marginLeft: 2 }}>Ctrl K</span>
          </Button>
          <Button
            type="text"
            size="small"
            onClick={() => setLocale(locale === 'zh-CN' ? 'en-US' : 'zh-CN')}
            title="Language / 语言"
            style={{ color: '#475569', fontWeight: 600, fontSize: 12 }}
          >
            {locale === 'zh-CN' ? 'EN' : '中文'}
          </Button>
          {permissions.has(PERMISSIONS.AI_ASSISTANT_USE) && (
            <Button
              type="text"
              icon={<RobotOutlined />}
              onClick={() => navigate('/ai')}
              style={{ color: '#4F5BE8', background: '#F5F6FF', borderRadius: 10, fontWeight: 500 }}
            >
              {t('header.askAi')}
            </Button>
          )}
          <NotificationBell />
          <span style={{ width: 1, height: 24, background: '#EEF2F7' }} />
          <Dropdown
            menu={{
              items: [
                {
                  key: 'profile',
                  disabled: true,
                  label: (
                    <div style={{ padding: '2px 0' }}>
                      <div style={{ fontWeight: 600, color: '#0F172A' }}>{user?.displayName ?? ''}</div>
                      <div style={{ fontSize: 12, color: '#94A3B8' }}>{user?.loginName ?? ''}</div>
                    </div>
                  ),
                },
                { type: 'divider' },
                {
                  key: 'password',
                  label: t('password.title'),
                  onClick: () => setPasswordOpen(true),
                },
                {
                  key: 'mfa',
                  icon: <SafetyCertificateOutlined />,
                  label: t('header.mfa'),
                  onClick: () => setMfaOpen(true),
                },
                {
                  key: 'logout',
                  icon: <LogoutOutlined />,
                  label: t('header.logout'),
                  onClick: () => logout.mutate(),
                },
              ],
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 9, cursor: 'pointer', padding: '4px 6px', borderRadius: 10 }}>
              <Avatar
                size={32}
                style={{ background: 'linear-gradient(135deg, #4F5BE8, #818CF8)', fontWeight: 600 }}
              >
                {user?.displayName?.slice(0, 1) ?? 'U'}
              </Avatar>
              <div style={{ display: 'flex', flexDirection: 'column', lineHeight: 1.2 }}>
                <span style={{ fontSize: 13, fontWeight: 500, color: '#0F172A' }}>{user?.displayName ?? ''}</span>
                <span style={{ fontSize: 11, color: '#94A3B8' }}>{user?.roles?.[0] ?? ''}</span>
              </div>
              <DownOutlined style={{ fontSize: 10, color: '#94A3B8' }} />
            </div>
          </Dropdown>
        </Header>
        <Content style={{ padding: '26px 30px', overflow: 'auto' }}>
          <div style={{ maxWidth: 1440, margin: '0 auto' }}>
            <Outlet />
          </div>
        </Content>
      </Layout>
      <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} pages={palettePages} />
      {passwordOpen && <ChangePassword onClose={() => setPasswordOpen(false)} />}
      {mfaOpen && <MfaModal onClose={() => setMfaOpen(false)} />}
    </Layout>
  );
}

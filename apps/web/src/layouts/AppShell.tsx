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
  MenuFoldOutlined,
  MenuUnfoldOutlined,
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
import { App, Avatar, Button, Dropdown, Layout, Menu, Select, Tooltip } from 'antd';
import { useEffect, useState } from 'react';
import { Outlet, useLocation, useNavigate } from 'react-router-dom';
import { PERMISSIONS } from '@nexus/shared';
import { ChangePassword } from '../components/ChangePassword';
import { CommandPalette, type PalettePage } from '../components/CommandPalette';
import { MfaModal } from '../components/MfaModal';
import { useI18n } from '../i18n';
import { ApiError, authApi, orgApi } from '../services/api';
import { NotificationBell } from './NotificationBell';

const { Sider, Header, Content } = Layout;

const SIDER_KEY = 'nx_sider_collapsed';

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
        ...(canAccessSettings ? [{ key: '/settings', icon: <SettingOutlined />, label: 'nav.settings' }] : []),
        ...leafItems([leaf('/data', 'nav.data', <DatabaseOutlined />, permissions, PERMISSIONS.DATA_VIEW)]),
        ...leafItems([leaf('/attachments', 'nav.attachments', <PaperClipOutlined />, permissions, PERMISSIONS.ATTACHMENT_MANAGE)]),
      ],
    },
  ];
  return translateItems(raw, t).filter((group) => (group.children?.length ?? 0) > 0);
}

export function AppShell() {
  const { t, locale, setLocale } = useI18n();
  const { message } = App.useApp();
  const navigate = useNavigate();
  const location = useLocation();
  const queryClient = useQueryClient();
  const { data } = useQuery({ queryKey: ['me'], queryFn: authApi.me, retry: false });
  const [collapsed, setCollapsed] = useState<boolean>(() => localStorage.getItem(SIDER_KEY) === '1');
  const [openKeys, setOpenKeys] = useState<string[]>(() => parentKeysFor(location.pathname));
  const [mfaOpen, setMfaOpen] = useState(false);
  const [passwordOpen, setPasswordOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const books = useQuery({
    queryKey: ['org', 'accessible-legal-entities'],
    queryFn: orgApi.accessibleLegalEntities,
    enabled: Boolean(data?.user),
  });

  const toggleCollapsed = () => {
    setCollapsed((prev) => {
      const next = !prev;
      localStorage.setItem(SIDER_KEY, next ? '1' : '0');
      return next;
    });
  };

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

  const switchBook = useMutation({
    mutationFn: (legalEntityId: string | null) => authApi.switchLegalEntity(legalEntityId),
    onSuccess: async () => {
      // 账套变更后必须清空全部业务查询缓存，避免上一账套数据残留；随后重取会话与可切换账套列表
      queryClient.clear();
      await Promise.all([
        queryClient.fetchQuery({ queryKey: ['me'], queryFn: authApi.me }),
        queryClient.fetchQuery({ queryKey: ['org', 'accessible-legal-entities'], queryFn: orgApi.accessibleLegalEntities }),
      ]);
      message.success(t('books.switchSuccess'));
    },
    onError: (err) => {
      message.error(err instanceof ApiError ? err.message : t('books.switchFailed'));
      void queryClient.invalidateQueries({ queryKey: ['org', 'accessible-legal-entities'] });
    },
  });

  const user = data?.user;
  const permissions = new Set(user?.permissions ?? []);
  const canAccessSettings =
    permissions.has(PERMISSIONS.PLATFORM_ORG_VIEW) ||
    permissions.has(PERMISSIONS.PLATFORM_LEGAL_ENTITY_MANAGE) ||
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
  const tenantLabel = [user?.tenantName, user?.legalEntityName].filter(Boolean).join(' · ');

  return (
    <Layout className="nx-shell">
      <Sider
        className="nx-sider"
        theme="light"
        width={244}
        collapsedWidth={72}
        collapsible
        collapsed={collapsed}
        trigger={null}
      >
        <div
          className={`nx-sider-brand${collapsed ? ' is-collapsed' : ''}`}
          onClick={() => navigate('/')}
          title="NEXUS ERP"
        >
          <span className="nx-brand-mark">N</span>
          {!collapsed && (
            <div className="nx-brand-text">
              <span className="nx-brand-name">
                Nexus <span className="nx-brand-badge">ERP</span>
              </span>
              <span className="nx-brand-sub">{t('brand.sub')}</span>
            </div>
          )}
        </div>

        <div className="nx-sider-nav">
          <Menu
            mode="inline"
            theme="light"
            inlineCollapsed={collapsed}
            selectedKeys={[location.pathname]}
            {...(collapsed ? {} : { openKeys, onOpenChange: (keys: string[]) => setOpenKeys(keys) })}
            items={menuItems}
            onClick={({ key }) => {
              if (key.startsWith('/')) navigate(key);
            }}
            style={{ borderInlineEnd: 'none' }}
          />
        </div>

        <div className={`nx-sider-footer${collapsed ? ' is-collapsed' : ''}`}>
          {!collapsed && (
            <span className="nx-sider-ver">
              <span className="nx-sider-dot" />
              v1.1 · {t('brand.sub')}
            </span>
          )}
          <Tooltip title={collapsed ? t('header.expand') : t('header.collapse')} placement="right">
            <button
              type="button"
              className="nx-sider-toggle"
              onClick={toggleCollapsed}
              aria-label={collapsed ? t('header.expand') : t('header.collapse')}
            >
              {collapsed ? <MenuUnfoldOutlined /> : <MenuFoldOutlined />}
            </button>
          </Tooltip>
        </div>
      </Sider>

      <Layout style={{ background: 'transparent', minWidth: 0 }}>
        <Header className="nx-header">
          <div className="nx-header-title">
            <span className="nx-header-eyebrow">{t('header.workspace')}</span>
            <span className="nx-header-page">{pageTitle}</span>
          </div>

          <div style={{ flex: 1 }} />

          <button
            type="button"
            className="nx-cmd-trigger"
            onClick={() => setPaletteOpen(true)}
            title="Ctrl / ⌘ + K"
          >
            <SearchOutlined style={{ fontSize: 14, color: '#64748B' }} />
            <span className="nx-cmd-trigger-text">{t('header.searchPlaceholder')}</span>
            <span className="nx-kbd">Ctrl K</span>
          </button>

          {tenantLabel && (
            <Tooltip title={tenantLabel}>
              <span className="nx-tenant-pill">
                <span className="nx-tenant-dot" />
                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{user?.tenantName}</span>
              </span>
            </Tooltip>
          )}

          <Tooltip title={t('books.switchLabel')}>
            <Select
              size="small"
              value={user?.legalEntityId ?? ''}
              loading={books.isLoading || switchBook.isPending}
              onChange={(value: string) => switchBook.mutate(value === '' ? null : value)}
              options={(books.data?.items ?? [
                { id: null, entityCode: '', entityName: t('books.shared'), baseCurrency: null, shared: true },
              ]).map((item) => ({
                value: item.id ?? '',
                label: item.shared ? t('books.shared') : `${item.entityCode} · ${item.entityName}`,
              }))}
              style={{ minWidth: 190, maxWidth: 260 }}
              popupMatchSelectWidth={false}
              aria-label={t('books.switchLabel')}
            />
          </Tooltip>

          {permissions.has(PERMISSIONS.AI_ASSISTANT_USE) && (
            <Button
              type="text"
              className="nx-ai-btn"
              icon={<RobotOutlined />}
              onClick={() => navigate('/ai')}
            >
              {t('header.askAi')}
            </Button>
          )}

          <Tooltip title="Language / 语言">
            <Button
              type="text"
              className="nx-icon-btn"
              onClick={() => setLocale(locale === 'zh-CN' ? 'en-US' : 'zh-CN')}
              style={{ fontWeight: 600, fontSize: 12 }}
            >
              {locale === 'zh-CN' ? 'EN' : '中'}
            </Button>
          </Tooltip>

          <NotificationBell />
          <span className="nx-header-divider" />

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
            <div className="nx-user-trigger">
              <Avatar
                size={32}
                style={{
                  background: 'linear-gradient(135deg, #4F46E5 0%, #06B6D4 100%)',
                  fontWeight: 700,
                  boxShadow: '0 3px 10px rgba(79, 70, 229, 0.24)',
                }}
              >
                {user?.displayName?.slice(0, 1) ?? 'U'}
              </Avatar>
              <div style={{ display: 'flex', flexDirection: 'column', lineHeight: 1.2 }}>
                <span style={{ fontSize: 13, fontWeight: 600, color: '#0F172A' }}>{user?.displayName ?? ''}</span>
                <span style={{ fontSize: 11, color: '#94A3B8' }}>{user?.roles?.[0] ?? ''}</span>
              </div>
              <DownOutlined style={{ fontSize: 10, color: '#94A3B8' }} />
            </div>
          </Dropdown>
        </Header>

        <Content className="nx-content">
          <div className="nx-content-inner">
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

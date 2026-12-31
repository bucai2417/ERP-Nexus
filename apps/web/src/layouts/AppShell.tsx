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
  MailOutlined,
  LineChartOutlined,
  LogoutOutlined,
  MenuFoldOutlined,
  MenuOutlined,
  MenuUnfoldOutlined,
  PaperClipOutlined,
  ProfileOutlined,
  ReadOutlined,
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
import { App, Avatar, Button, Drawer, Dropdown, Layout, Menu, Select, Tooltip } from 'antd';
import { useEffect, useState } from 'react';
import { Outlet, useLocation, useNavigate } from 'react-router-dom';
import { NAV_GROUPS, NAV_SUBMENUS, PERMISSIONS, navAllowedByPermissions } from '@nexus/shared';
import { ChangePassword } from '../components/ChangePassword';
import { CommandPalette, type PalettePage } from '../components/CommandPalette';
import { MfaModal } from '../components/MfaModal';
import { NotifyEmailModal } from '../components/NotifyEmailModal';
import { useI18n } from '../i18n';
import { useIsMobile } from '../hooks/useIsMobile';
import { ApiError, authApi, orgApi } from '../services/api';
import { MobileTabBar } from './MobileTabBar';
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
  '/knowledge': 'nav.knowledge',
  '/masterdata': 'nav.masterdata',
  '/portal': 'nav.portal',
  '/sales/orders': 'nav.salesOrders',
  '/sales/quotations': 'nav.salesQuotations',
  '/purchase/orders': 'nav.purchaseOrders',
  '/purchase/requisitions': 'nav.purchaseRequisitions',
  '/inventory': 'nav.inventory',
  '/expense': 'nav.expense',
  '/finance': 'nav.finance',
  '/finance/workbench': 'nav.workbench.finance',
  '/operations/workbench': 'nav.workbench.operations',
  '/funds': 'nav.funds',
  '/reports': 'nav.reports',
  '/bi': 'nav.bi',
  '/contracts': 'nav.contracts',
  '/projects': 'nav.projects',
  '/budgets': 'nav.budgets',
  '/quality': 'nav.quality',
  '/assets': 'nav.assets',
  '/hr': 'nav.hr',
  '/hr/attendance': 'ext.attendance-records',
  '/hr/payroll': 'ext.payroll-records',
  '/hr/performance': 'ext.performance-reviews',
  '/hr/recruitment': 'ext.recruitment-requests',
  '/hr/candidates': 'ext.recruitment-candidates',
  '/manufacturing/boms': 'nav.boms',
  '/manufacturing/orders': 'nav.productionOrders',
  '/manufacturing/overheads': 'ext.mfgOverhead',
  '/retail': 'nav.retail',
  '/retail/members': 'ext.retail-members',
  '/retail/pos-orders': 'ext.pos-orders',
  '/retail/daily-closings': 'ext.retail-daily-closings',
  '/ecommerce': 'nav.ecommerce',
  '/crm/leads': 'nav.crmLeads',
  '/crm/opportunities': 'nav.crmOpportunities',
  '/crm/activities': 'nav.crmActivities',
  '/projects/tasks': 'ext.project-tasks',
  '/projects/costs': 'ext.project-costs',
  '/saas/plans': 'ext.saas-plans',
  '/saas/bills': 'ext.saas-bills',
  '/plugins': 'ext.industry-plugins',
  '/data': 'nav.data',
  '/attachments': 'nav.attachments',
  '/settings': 'nav.settings',
};

const ICONS: Record<string, React.ReactNode> = {
  '/': <AppstoreOutlined />,
  '/onboarding': <RocketOutlined />,
  '/bi': <LineChartOutlined />,
  '/alerts': <AlertOutlined />,
  '/automation': <ThunderboltOutlined />,
  '/workflow': <AuditOutlined />,
  '/knowledge': <ReadOutlined />,
  '/ai': <RobotOutlined />,
  '/masterdata': <ProfileOutlined />,
  '/portal': <ApartmentOutlined />,
  '/sales/orders': <ShoppingCartOutlined />,
  '/sales/quotations': <ShoppingCartOutlined />,
  '/crm/leads': <ShoppingCartOutlined />,
  '/crm/opportunities': <ShoppingCartOutlined />,
  '/crm/activities': <ShoppingCartOutlined />,
  '/purchase/orders': <InboxOutlined />,
  '/purchase/requisitions': <InboxOutlined />,
  '/inventory': <InboxOutlined />,
  '/finance': <DollarOutlined />,
  '/finance/workbench': <AccountBookOutlined />,
  '/operations/workbench': <AppstoreOutlined />,
  '/funds': <BankOutlined />,
  '/expense': <AccountBookOutlined />,
  '/reports': <BarChartOutlined />,
  '/settings': <SettingOutlined />,
  '/data': <DatabaseOutlined />,
  '/attachments': <PaperClipOutlined />,
};

const SUBMENU_ICONS: Record<string, React.ReactNode> = {
  'sales-root': <ShoppingCartOutlined />,
  'supply-root': <InboxOutlined />,
  'ext-biz': <AppstoreOutlined />,
  'ext-mfg': <ToolOutlined />,
  'ext-hr': <TeamOutlined />,
  'ext-commerce': <ShopOutlined />,
  'ext-saas': <AppstoreOutlined />,
};

const SUBMENU_PATHS: Record<string, string[]> = {
  'sales-root': ['/sales/orders', '/sales/quotations', '/crm/leads', '/crm/opportunities', '/crm/activities'],
  'supply-root': ['/purchase/orders', '/purchase/requisitions', '/inventory'],
  'ext-biz': ['/contracts', '/projects', '/budgets', '/projects/tasks', '/projects/costs'],
  'ext-mfg': ['/manufacturing/boms', '/manufacturing/orders', '/quality', '/manufacturing/overheads'],
  'ext-hr': ['/hr', '/assets', '/hr/attendance', '/hr/payroll', '/hr/performance', '/hr/recruitment', '/hr/candidates'],
  'ext-commerce': ['/retail', '/ecommerce', '/retail/members', '/retail/pos-orders', '/retail/daily-closings'],
  'ext-saas': ['/saas/plans', '/saas/bills', '/plugins'],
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

function buildMenuItems(permissions: Set<string>, navEntries: string[] | null | undefined, t: (key: string) => string): any[] {
  const selected = navEntries ? new Set(navEntries) : null;
  const shown = (key: string, need?: string | readonly string[]) =>
    navAllowedByPermissions(permissions, need) && (!selected || selected.has(key));

  const raw: RawMenuItem[] = NAV_GROUPS.map((group) => {
    const children: RawMenuItem[] = [];
    const leafEntries: RawMenuItem[] = [];
    const submenuChildren = new Map<string, RawMenuItem[]>();
    for (const submenu of NAV_SUBMENUS) submenuChildren.set(submenu.key, []);

    for (const entry of group.entries) {
      if (!shown(entry.key, entry.need)) continue;
      const item: RawMenuItem = {
        key: entry.key,
        label: entry.labelKey,
        ...(entry.parentKey ? {} : { icon: ICONS[entry.key] }),
      };
      if (entry.parentKey) submenuChildren.get(entry.parentKey)?.push(item);
      else leafEntries.push(item);
    }

    children.push(...leafEntries);
    for (const submenu of NAV_SUBMENUS) {
      const items = submenuChildren.get(submenu.key) ?? [];
      if (items.length) {
        children.push({ key: submenu.key, icon: SUBMENU_ICONS[submenu.key], label: submenu.labelKey, children: items });
      }
    }
    return { type: 'group', label: group.labelKey, children };
  });
  return translateItems(raw, t).filter((group) => (group.children?.length ?? 0) > 0);
}

export function AppShell() {
  const { t, locale, setLocale } = useI18n();
  const { message } = App.useApp();
  const navigate = useNavigate();
  const location = useLocation();
  const queryClient = useQueryClient();
  const { data } = useQuery({ queryKey: ['me'], queryFn: authApi.me, retry: false });
  const isMobile = useIsMobile();
  const [collapsed, setCollapsed] = useState<boolean>(() => localStorage.getItem(SIDER_KEY) === '1');
  const [openKeys, setOpenKeys] = useState<string[]>(() => parentKeysFor(location.pathname));
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [mfaOpen, setMfaOpen] = useState(false);
  const [passwordOpen, setPasswordOpen] = useState(false);
  const [notifyEmailOpen, setNotifyEmailOpen] = useState(false);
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

  useEffect(() => {
    setMobileNavOpen(false);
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
  const menuItems = buildMenuItems(permissions, user?.navEntries, t);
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
  const visiblePaths = new Set(palettePages.map((page) => page.path));
  const pageTitleKey = PAGE_TITLES[location.pathname];
  const pageTitle = pageTitleKey ? t(pageTitleKey) : 'NEXUS ERP';
  const tenantLabel = [user?.tenantName, user?.legalEntityName].filter(Boolean).join(' · ');

  return (
    <Layout className="nx-shell">
      {!isMobile && (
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
      )}

      <Layout style={{ background: 'transparent', minWidth: 0 }}>
        <Header className="nx-header">
          {isMobile && (
            <button
              type="button"
              className="nx-mobile-menu-btn"
              onClick={() => setMobileNavOpen(true)}
              aria-label={t('mobile.menu')}
            >
              <MenuOutlined />
            </button>
          )}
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
              className="nx-header-book"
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

          {permissions.has(PERMISSIONS.AI_ASSISTANT_USE) && visiblePaths.has('/ai') && (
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
                  key: 'notifyEmail',
                  icon: <MailOutlined />,
                  label: t('notifyEmail.menu'),
                  onClick: () => setNotifyEmailOpen(true),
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
                  background: '#2563EB',
                  fontWeight: 600,
                }}
              >
                {user?.displayName?.slice(0, 1) ?? 'U'}
              </Avatar>
              <div className="nx-user-meta" style={{ display: 'flex', flexDirection: 'column', lineHeight: 1.2 }}>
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

      {isMobile && (
        <Drawer
          open={mobileNavOpen}
          onClose={() => setMobileNavOpen(false)}
          placement="left"
          width="min(86vw, 320px)"
          className="nx-mobile-drawer"
          title={
            <div className="nx-mobile-drawer-title">
              <span className="nx-brand-mark">N</span>
              <span className="nx-brand-name">
                Nexus <span className="nx-brand-badge">ERP</span>
              </span>
            </div>
          }
          styles={{ body: { padding: 0, display: 'flex', flexDirection: 'column' } }}
        >
          <div className="nx-mobile-drawer-body">
            <div className="nx-mobile-drawer-book">
              <span className="nx-mobile-drawer-label">{t('books.switchLabel')}</span>
              <Select
                value={user?.legalEntityId ?? ''}
                loading={books.isLoading || switchBook.isPending}
                onChange={(value: string) => switchBook.mutate(value === '' ? null : value)}
                options={(books.data?.items ?? [
                  { id: null, entityCode: '', entityName: t('books.shared'), baseCurrency: null, shared: true },
                ]).map((item) => ({
                  value: item.id ?? '',
                  label: item.shared ? t('books.shared') : `${item.entityCode} · ${item.entityName}`,
                }))}
                style={{ width: '100%' }}
                popupMatchSelectWidth={false}
                aria-label={t('books.switchLabel')}
              />
            </div>
            <div className="nx-mobile-drawer-menu">
              <Menu
                mode="inline"
                theme="light"
                selectedKeys={[location.pathname]}
                openKeys={openKeys}
                onOpenChange={(keys: string[]) => setOpenKeys(keys)}
                items={menuItems}
                onClick={({ key }) => {
                  if (key.startsWith('/')) {
                    navigate(key);
                    setMobileNavOpen(false);
                  }
                }}
                style={{ borderInlineEnd: 'none' }}
              />
            </div>
            <div className="nx-mobile-drawer-foot">
              <Button onClick={() => setLocale(locale === 'zh-CN' ? 'en-US' : 'zh-CN')}>
                {locale === 'zh-CN' ? 'English' : '中文'}
              </Button>
              <Button danger loading={logout.isPending} onClick={() => logout.mutate()}>
                {t('header.logout')}
              </Button>
            </div>
          </div>
        </Drawer>
      )}
      <MobileTabBar permissions={permissions} visiblePaths={visiblePaths} onMore={() => setMobileNavOpen(true)} />
      <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} pages={palettePages} />
      {passwordOpen && <ChangePassword onClose={() => setPasswordOpen(false)} />}
      {mfaOpen && <MfaModal onClose={() => setMfaOpen(false)} />}
      {notifyEmailOpen && <NotifyEmailModal onClose={() => setNotifyEmailOpen(false)} />}
    </Layout>
  );
}

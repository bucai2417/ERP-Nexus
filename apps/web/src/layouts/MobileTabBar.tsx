import {
  AppstoreOutlined,
  DollarOutlined,
  EllipsisOutlined,
  InboxOutlined,
  RobotOutlined,
  ShoppingCartOutlined,
} from '@ant-design/icons';
import { useLocation, useNavigate } from 'react-router-dom';
import { PERMISSIONS } from '@nexus/shared';
import { useI18n } from '../i18n';

interface MobileTabBarProps {
  permissions: Set<string>;
  visiblePaths: Set<string>;
  onMore: () => void;
}

export function MobileTabBar({ permissions, visiblePaths, onMore }: MobileTabBarProps) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const location = useLocation();

  const canFinance =
    permissions.has(PERMISSIONS.FINANCE_LEDGER_VIEW) ||
    permissions.has(PERMISSIONS.FINANCE_INVOICE_VIEW) ||
    permissions.has(PERMISSIONS.FINANCE_PAYMENT_VIEW) ||
    permissions.has(PERMISSIONS.FINANCE_PERIOD_VIEW);
  const canAssistant = permissions.has(PERMISSIONS.AI_ASSISTANT_USE) && visiblePaths.has('/ai');
  const canKnowledge = permissions.has(PERMISSIONS.AI_CONFIG_MANAGE) && visiblePaths.has('/knowledge');

  const aiTab = canAssistant
    ? {
        key: '/ai',
        label: t('mobile.tab.ai'),
        icon: <RobotOutlined />,
        visible: true,
        match: (p: string) => p === '/ai' || p.startsWith('/ai/'),
      }
    : canKnowledge
      ? {
          key: '/knowledge',
          label: t('nav.knowledge'),
          icon: <RobotOutlined />,
          visible: true,
          match: (p: string) => p === '/knowledge' || p.startsWith('/knowledge/'),
        }
      : null;

  const tabs = [
    { key: '/', label: t('mobile.tab.home'), icon: <AppstoreOutlined />, visible: true, match: (p: string) => p === '/' },
    ...(aiTab ? [aiTab] : []),
    {
      key: '/sales/orders',
      label: t('mobile.tab.sales'),
      icon: <ShoppingCartOutlined />,
      visible: permissions.has(PERMISSIONS.SALES_ORDER_VIEW) && visiblePaths.has('/sales/orders'),
      match: (p: string) => p === '/sales' || p.startsWith('/sales/'),
    },
    {
      key: '/inventory',
      label: t('mobile.tab.inventory'),
      icon: <InboxOutlined />,
      visible: permissions.has(PERMISSIONS.INVENTORY_STOCK_VIEW) && visiblePaths.has('/inventory'),
      match: (p: string) => p === '/inventory' || p.startsWith('/inventory/'),
    },
    {
      key: '/finance',
      label: t('mobile.tab.finance'),
      icon: <DollarOutlined />,
      visible: canFinance && visiblePaths.has('/finance'),
      match: (p: string) => p === '/finance' || p.startsWith('/finance/'),
    },
  ].filter((tab) => tab.visible !== false);

  return (
    <nav className="nx-mobile-tabbar" aria-label={t('mobile.tabLabel')}>
      {tabs.map((tab) => (
        <button
          key={tab.key}
          type="button"
          className={`nx-mobile-tab${tab.match(location.pathname) ? ' is-active' : ''}`}
          onClick={() => navigate(tab.key)}
        >
          {tab.icon}
          <span>{tab.label}</span>
        </button>
      ))}
      <button type="button" className="nx-mobile-tab" onClick={onMore}>
        <EllipsisOutlined />
        <span>{t('mobile.tab.more')}</span>
      </button>
    </nav>
  );
}

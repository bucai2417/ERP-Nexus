import {
  AppstoreOutlined,
  DollarOutlined,
  EllipsisOutlined,
  InboxOutlined,
  ShoppingCartOutlined,
} from '@ant-design/icons';
import { useLocation, useNavigate } from 'react-router-dom';
import { PERMISSIONS } from '@nexus/shared';
import { useI18n } from '../i18n';

interface MobileTabBarProps {
  permissions: Set<string>;
  onMore: () => void;
}

export function MobileTabBar({ permissions, onMore }: MobileTabBarProps) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const location = useLocation();

  const canFinance =
    permissions.has(PERMISSIONS.FINANCE_LEDGER_VIEW) ||
    permissions.has(PERMISSIONS.FINANCE_INVOICE_VIEW) ||
    permissions.has(PERMISSIONS.FINANCE_PAYMENT_VIEW) ||
    permissions.has(PERMISSIONS.FINANCE_PERIOD_VIEW);

  const tabs = [
    { key: '/', label: t('mobile.tab.home'), icon: <AppstoreOutlined />, visible: true, match: (p: string) => p === '/' },
    {
      key: '/sales/orders',
      label: t('mobile.tab.sales'),
      icon: <ShoppingCartOutlined />,
      visible: permissions.has(PERMISSIONS.SALES_ORDER_VIEW),
      match: (p: string) => p === '/sales' || p.startsWith('/sales/'),
    },
    {
      key: '/inventory',
      label: t('mobile.tab.inventory'),
      icon: <InboxOutlined />,
      visible: permissions.has(PERMISSIONS.INVENTORY_STOCK_VIEW),
      match: (p: string) => p === '/inventory' || p.startsWith('/inventory/'),
    },
    {
      key: '/finance',
      label: t('mobile.tab.finance'),
      icon: <DollarOutlined />,
      visible: canFinance,
      match: (p: string) => p === '/finance' || p.startsWith('/finance/'),
    },
  ].filter((tab) => tab.visible);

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

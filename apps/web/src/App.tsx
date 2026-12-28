import { useQuery } from '@tanstack/react-query';
import { Result, Spin } from 'antd';
import type { ReactNode } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { ChangePassword } from './components/ChangePassword';
import { AppShell } from './layouts/AppShell';
import { AiCenter } from './pages/ai/AiCenter';
import { AiSharePage } from './pages/ai/AiSharePage';
import { KnowledgePage } from './pages/knowledge/KnowledgePage';
import { AlertsPage } from './pages/AlertsPage';
import { AttachmentsPage } from './pages/attachments/AttachmentsPage';
import { AutomationPage } from './pages/automation/AutomationPage';
import { Dashboard } from './pages/Dashboard';
import { DataPage } from './pages/data/DataPage';
import { ExtendedPage } from './pages/extended/ExtendedPage';
import { ManufacturingOverheadPage } from './pages/extended/ManufacturingOverheadPage';
import { ExpensePage } from './pages/expense/ExpensePage';
import { FinancePage } from './pages/finance/FinancePage';
import { FinanceWorkbenchPage } from './pages/finance/FinanceWorkbenchPage';
import { OperationsWorkbenchPage } from './pages/OperationsWorkbenchPage';
import { FundsPage } from './pages/funds/FundsPage';
import { Login } from './pages/Login';
import { OnboardingPage } from './pages/OnboardingPage';
import { PortalPage } from './pages/portal/PortalPage';
import { PortalPublicPage } from './pages/portal/PortalPublicPage';
import { InventoryPage } from './pages/inventory/InventoryPage';
import { MasterDataPage } from './pages/masterdata/MasterDataPage';
import { PurchaseOrdersPage } from './pages/purchase/PurchaseOrdersPage';
import { RequisitionsPage } from './pages/purchase/RequisitionsPage';
import { QuotationsPage } from './pages/orders/QuotationsPage';
import { BiPage } from './pages/reports/BiPage';
import { ReportsPage } from './pages/reports/ReportsPage';
import { SalesOrdersPage } from './pages/sales/SalesOrdersPage';
import { SettingsPage } from './pages/settings/SettingsPage';
import { WorkflowCenter } from './pages/workflow/WorkflowCenter';
import { PERMISSIONS, effectiveNavEntries } from '@nexus/shared';
import { useI18n } from './i18n';
import { authApi } from './services/api';

const ROUTE_PERMISSIONS: Record<string, string[]> = {
  '/knowledge': [PERMISSIONS.AI_CONFIG_MANAGE],
  '/ai': [PERMISSIONS.AI_ASSISTANT_USE],
  '/settings': [
    PERMISSIONS.PLATFORM_ORG_VIEW,
    PERMISSIONS.PLATFORM_LEGAL_ENTITY_MANAGE,
    PERMISSIONS.IDENTITY_USER_MANAGE,
    PERMISSIONS.IDENTITY_ROLE_MANAGE,
    PERMISSIONS.NOTIFICATION_CHANNEL_MANAGE,
    PERMISSIONS.PRINT_MANAGE,
    PERMISSIONS.CUSTOM_FIELD_MANAGE,
    PERMISSIONS.INTEGRATION_MANAGE,
    PERMISSIONS.AI_CONFIG_MANAGE,
    PERMISSIONS.SYSTEM_JOB_VIEW,
    PERMISSIONS.SYSTEM_AUDIT_VIEW,
  ],
  '/data': [PERMISSIONS.DATA_VIEW],
  '/attachments': [PERMISSIONS.ATTACHMENT_MANAGE],
  '/alerts': [PERMISSIONS.ALERT_VIEW],
  '/automation': [PERMISSIONS.AUTOMATION_VIEW],
  '/reports': [PERMISSIONS.REPORT_DASHBOARD_VIEW],
  '/bi': [PERMISSIONS.REPORT_DASHBOARD_VIEW],
  '/masterdata': [PERMISSIONS.MASTERDATA_CUSTOMER_VIEW, PERMISSIONS.MASTERDATA_SUPPLIER_VIEW, PERMISSIONS.MASTERDATA_MATERIAL_VIEW],
  '/portal': [PERMISSIONS.PORTAL_VIEW],
  '/sales/orders': [PERMISSIONS.SALES_ORDER_VIEW],
  '/sales/quotations': [PERMISSIONS.SALES_ORDER_VIEW],
  '/purchase/orders': [PERMISSIONS.PURCHASE_ORDER_VIEW],
  '/purchase/requisitions': [PERMISSIONS.PURCHASE_ORDER_VIEW],
  '/inventory': [PERMISSIONS.INVENTORY_STOCK_VIEW],
  '/expense': [PERMISSIONS.EXPENSE_CLAIM_VIEW],
  '/finance': [PERMISSIONS.FINANCE_LEDGER_VIEW, PERMISSIONS.FINANCE_INVOICE_VIEW, PERMISSIONS.FINANCE_PAYMENT_VIEW, PERMISSIONS.FINANCE_PERIOD_VIEW],
  '/funds': [PERMISSIONS.FUNDS_VIEW],
  '/hr': ['hr:view'],
  '/assets': ['asset:view'],
  '/crm/leads': ['crm:view'],
  '/crm/opportunities': ['crm:view'],
  '/crm/activities': ['crm:view'],
  '/contracts': ['contract:view'],
  '/projects': ['project:view'],
  '/projects/tasks': ['project:view'],
  '/projects/costs': ['project:view'],
  '/budgets': ['budget:view'],
  '/quality': ['quality:view'],
  '/manufacturing/boms': ['manufacturing:view'],
  '/manufacturing/orders': ['manufacturing:view'],
  '/manufacturing/overheads': ['manufacturing:view'],
  '/retail': ['retail:view'],
  '/retail/members': ['retail:view'],
  '/retail/pos-orders': ['retail:view'],
  '/retail/daily-closings': ['retail:view'],
  '/ecommerce': ['ecommerce:view'],
  '/saas/plans': ['saas:view'],
  '/saas/bills': ['saas:view'],
  '/plugins': ['plugin:view'],
};

function RequireNavEntry({ path, children }: { path: string; children: ReactNode }) {
  const { data } = useQuery({ queryKey: ['me'], queryFn: authApi.me, retry: false });
  const { t } = useI18n();
  const user = data?.user;
  if (!user) return null;
  const need = ROUTE_PERMISSIONS[path];
  if (need && !need.some((code) => user.permissions.includes(code))) {
    return <Result status="403" title={t('kb.noPermission')} />;
  }
  if (user.navEntries && !effectiveNavEntries(user.permissions, user.navEntries).includes(path)) {
    return <Result status="403" title={t('nav.config.noPermission')} />;
  }
  return <>{children}</>;
}

function RequireAuth({ children }: { children: ReactNode }) {
  const { data, isLoading, isError } = useQuery({
    queryKey: ['me'],
    queryFn: authApi.me,
    retry: false,
  });
  if (isLoading) {
    return (
      <div style={{ height: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <Spin size="large" />
      </div>
    );
  }
  if (isError || !data) return <Navigate to="/login" replace />;
  if (data.user.mustChangePassword) return <ChangePassword required />;
  return <>{children}</>;
}

function guarded(path: string, element: ReactNode) {
  return <RequireNavEntry path={`/${path}`}>{element}</RequireNavEntry>;
}

export function App() {
  return (
    <Routes>
      <Route path="/login" element={<Login />} />
      <Route path="/portal/:token" element={<PortalPublicPage />} />
      <Route
        path="/"
        element={
          <RequireAuth>
            <AppShell />
          </RequireAuth>
        }
      >
        <Route index element={<Dashboard />} />
        <Route path="onboarding" element={<OnboardingPage />} />
        <Route path="alerts" element={guarded("alerts", <AlertsPage />)} />
        <Route path="automation" element={guarded("automation", <AutomationPage />)} />
        <Route path="workflow" element={<WorkflowCenter />} />
        <Route path="ai" element={guarded("ai", <AiCenter />)} />
        <Route path="ai/share/:token" element={<AiSharePage />} />
        <Route path="knowledge" element={guarded("knowledge", <KnowledgePage />)} />
        <Route path="masterdata" element={guarded("masterdata", <MasterDataPage />)} />
        <Route path="portal" element={guarded("portal", <PortalPage />)} />
        <Route path="sales/orders" element={guarded("sales/orders", <SalesOrdersPage />)} />
        <Route path="sales/quotations" element={guarded("sales/quotations", <QuotationsPage />)} />
        <Route path="purchase/orders" element={guarded("purchase/orders", <PurchaseOrdersPage />)} />
        <Route path="purchase/requisitions" element={guarded("purchase/requisitions", <RequisitionsPage />)} />
        <Route path="inventory" element={guarded("inventory", <InventoryPage />)} />
        <Route path="expense" element={guarded("expense", <ExpensePage />)} />
        <Route path="finance" element={guarded("finance", <FinancePage />)} />
        <Route path="finance/workbench" element={<FinanceWorkbenchPage />} />
        <Route path="operations/workbench" element={<OperationsWorkbenchPage />} />
        <Route path="funds" element={guarded("funds", <FundsPage />)} />
        <Route path="reports" element={guarded("reports", <ReportsPage />)} />
        <Route path="bi" element={guarded("bi", <BiPage />)} />
        <Route path="contracts" element={guarded("contracts", <ExtendedPage entity="contracts" />)} />
        <Route path="projects" element={guarded("projects", <ExtendedPage entity="projects" />)} />
        <Route path="budgets" element={guarded("budgets", <ExtendedPage entity="budgets" />)} />
        <Route path="quality" element={guarded("quality", <ExtendedPage entity="inspections" />)} />
        <Route path="assets" element={guarded("assets", <ExtendedPage entity="assets" />)} />
        <Route path="hr" element={guarded("hr", <ExtendedPage entity="employees" />)} />
        <Route path="hr/attendance" element={guarded("hr/attendance", <ExtendedPage entity="attendance-records" />)} />
        <Route path="hr/payroll" element={guarded("hr/payroll", <ExtendedPage entity="payroll-records" />)} />
        <Route path="hr/performance" element={guarded("hr/performance", <ExtendedPage entity="performance-reviews" />)} />
        <Route path="hr/recruitment" element={guarded("hr/recruitment", <ExtendedPage entity="recruitment-requests" />)} />
        <Route path="hr/candidates" element={guarded("hr/candidates", <ExtendedPage entity="recruitment-candidates" />)} />
        <Route path="manufacturing/boms" element={guarded("manufacturing/boms", <ExtendedPage entity="boms" />)} />
        <Route path="manufacturing/orders" element={guarded("manufacturing/orders", <ExtendedPage entity="production-orders" />)} />
        <Route path="manufacturing/overheads" element={guarded("manufacturing/overheads", <ManufacturingOverheadPage />)} />
        <Route path="retail" element={guarded("retail", <ExtendedPage entity="stores" />)} />
        <Route path="retail/members" element={guarded("retail/members", <ExtendedPage entity="retail-members" />)} />
        <Route path="retail/pos-orders" element={guarded("retail/pos-orders", <ExtendedPage entity="pos-orders" />)} />
        <Route path="retail/daily-closings" element={guarded("retail/daily-closings", <ExtendedPage entity="retail-daily-closings" />)} />
        <Route path="ecommerce" element={guarded("ecommerce", <ExtendedPage entity="ecommerce-orders" />)} />
        <Route path="crm/leads" element={guarded("crm/leads", <ExtendedPage entity="crm-leads" />)} />
        <Route path="crm/opportunities" element={guarded("crm/opportunities", <ExtendedPage entity="crm-opportunities" />)} />
        <Route path="crm/activities" element={guarded("crm/activities", <ExtendedPage entity="crm-activities" />)} />
        <Route path="projects/tasks" element={guarded("projects/tasks", <ExtendedPage entity="project-tasks" />)} />
        <Route path="projects/costs" element={guarded("projects/costs", <ExtendedPage entity="project-costs" />)} />
        <Route path="saas/plans" element={guarded("saas/plans", <ExtendedPage entity="saas-plans" />)} />
        <Route path="saas/bills" element={guarded("saas/bills", <ExtendedPage entity="saas-bills" />)} />
        <Route path="plugins" element={guarded("plugins", <ExtendedPage entity="industry-plugins" />)} />
        <Route path="data" element={guarded("data", <DataPage />)} />
        <Route path="attachments" element={guarded("attachments", <AttachmentsPage />)} />
        <Route path="settings" element={guarded("settings", <SettingsPage />)} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}

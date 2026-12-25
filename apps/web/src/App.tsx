import { useQuery } from '@tanstack/react-query';
import { Spin } from 'antd';
import type { ReactNode } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { ChangePassword } from './components/ChangePassword';
import { AppShell } from './layouts/AppShell';
import { AiCenter } from './pages/ai/AiCenter';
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
import { authApi } from './services/api';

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
        <Route path="alerts" element={<AlertsPage />} />
        <Route path="automation" element={<AutomationPage />} />
        <Route path="workflow" element={<WorkflowCenter />} />
        <Route path="ai" element={<AiCenter />} />
        <Route path="masterdata" element={<MasterDataPage />} />
        <Route path="portal" element={<PortalPage />} />
        <Route path="sales/orders" element={<SalesOrdersPage />} />
        <Route path="sales/quotations" element={<QuotationsPage />} />
        <Route path="purchase/orders" element={<PurchaseOrdersPage />} />
        <Route path="purchase/requisitions" element={<RequisitionsPage />} />
        <Route path="inventory" element={<InventoryPage />} />
        <Route path="expense" element={<ExpensePage />} />
        <Route path="finance" element={<FinancePage />} />
        <Route path="finance/workbench" element={<FinanceWorkbenchPage />} />
        <Route path="operations/workbench" element={<OperationsWorkbenchPage />} />
        <Route path="funds" element={<FundsPage />} />
        <Route path="reports" element={<ReportsPage />} />
        <Route path="bi" element={<BiPage />} />
        <Route path="contracts" element={<ExtendedPage entity="contracts" />} />
        <Route path="projects" element={<ExtendedPage entity="projects" />} />
        <Route path="budgets" element={<ExtendedPage entity="budgets" />} />
        <Route path="quality" element={<ExtendedPage entity="inspections" />} />
        <Route path="assets" element={<ExtendedPage entity="assets" />} />
        <Route path="hr" element={<ExtendedPage entity="employees" />} />
        <Route path="hr/attendance" element={<ExtendedPage entity="attendance-records" />} />
        <Route path="hr/payroll" element={<ExtendedPage entity="payroll-records" />} />
        <Route path="hr/performance" element={<ExtendedPage entity="performance-reviews" />} />
        <Route path="hr/recruitment" element={<ExtendedPage entity="recruitment-requests" />} />
        <Route path="hr/candidates" element={<ExtendedPage entity="recruitment-candidates" />} />
        <Route path="manufacturing/boms" element={<ExtendedPage entity="boms" />} />
        <Route path="manufacturing/orders" element={<ExtendedPage entity="production-orders" />} />
        <Route path="manufacturing/overheads" element={<ManufacturingOverheadPage />} />
        <Route path="retail" element={<ExtendedPage entity="stores" />} />
        <Route path="retail/members" element={<ExtendedPage entity="retail-members" />} />
        <Route path="retail/pos-orders" element={<ExtendedPage entity="pos-orders" />} />
        <Route path="retail/daily-closings" element={<ExtendedPage entity="retail-daily-closings" />} />
        <Route path="ecommerce" element={<ExtendedPage entity="ecommerce-orders" />} />
        <Route path="crm/leads" element={<ExtendedPage entity="crm-leads" />} />
        <Route path="crm/opportunities" element={<ExtendedPage entity="crm-opportunities" />} />
        <Route path="crm/activities" element={<ExtendedPage entity="crm-activities" />} />
        <Route path="projects/tasks" element={<ExtendedPage entity="project-tasks" />} />
        <Route path="projects/costs" element={<ExtendedPage entity="project-costs" />} />
        <Route path="saas/plans" element={<ExtendedPage entity="saas-plans" />} />
        <Route path="saas/bills" element={<ExtendedPage entity="saas-bills" />} />
        <Route path="plugins" element={<ExtendedPage entity="industry-plugins" />} />
        <Route path="data" element={<DataPage />} />
        <Route path="attachments" element={<AttachmentsPage />} />
        <Route path="settings" element={<SettingsPage />} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}

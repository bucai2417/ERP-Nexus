import { PERMISSIONS } from './constants';

export type NavNeed = string | readonly string[];

export interface NavEntry {
  key: string;
  labelKey: string;
  groupKey: string;
  parentKey?: string;
  need?: NavNeed;
}

export interface NavGroup {
  key: string;
  labelKey: string;
  entries: NavEntry[];
}

export interface NavSubmenu {
  key: string;
  labelKey: string;
}

export const SETTINGS_PERMISSIONS: readonly string[] = [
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
];

export const NAV_SUBMENUS: NavSubmenu[] = [
  { key: 'sales-root', labelKey: 'nav.salesRoot' },
  { key: 'supply-root', labelKey: 'nav.supplyRoot' },
  { key: 'ext-biz', labelKey: 'nav.extBiz' },
  { key: 'ext-mfg', labelKey: 'nav.extMfg' },
  { key: 'ext-hr', labelKey: 'nav.extHr' },
  { key: 'ext-commerce', labelKey: 'nav.extCommerce' },
  { key: 'ext-saas', labelKey: 'nav.saasRoot' },
];

export const NAV_GROUPS: NavGroup[] = [
  {
    key: 'nav.group.workbench',
    labelKey: 'nav.group.workbench',
    entries: [
      { key: '/', labelKey: 'nav.dashboard', groupKey: 'nav.group.workbench' },
      { key: '/onboarding', labelKey: 'nav.onboarding', groupKey: 'nav.group.workbench' },
      { key: '/bi', labelKey: 'nav.bi', groupKey: 'nav.group.workbench', need: PERMISSIONS.REPORT_DASHBOARD_VIEW },
      { key: '/alerts', labelKey: 'nav.alerts', groupKey: 'nav.group.workbench', need: PERMISSIONS.ALERT_VIEW },
      { key: '/automation', labelKey: 'nav.automation', groupKey: 'nav.group.workbench', need: PERMISSIONS.AUTOMATION_VIEW },
      { key: '/workflow', labelKey: 'nav.workflow', groupKey: 'nav.group.workbench' },
      { key: '/knowledge', labelKey: 'nav.knowledge', groupKey: 'nav.group.workbench', need: PERMISSIONS.AI_CONFIG_MANAGE },
      { key: '/ai', labelKey: 'nav.ai', groupKey: 'nav.group.workbench', need: PERMISSIONS.AI_ASSISTANT_USE },
    ],
  },
  {
    key: 'nav.group.business',
    labelKey: 'nav.group.business',
    entries: [
      {
        key: '/masterdata', labelKey: 'nav.masterdata', groupKey: 'nav.group.business',
        need: [
          PERMISSIONS.MASTERDATA_CUSTOMER_VIEW,
          PERMISSIONS.MASTERDATA_SUPPLIER_VIEW,
          PERMISSIONS.MASTERDATA_MATERIAL_VIEW,
        ],
      },
      { key: '/portal', labelKey: 'nav.portal', groupKey: 'nav.group.business', need: PERMISSIONS.PORTAL_VIEW },
      { key: '/sales/orders', labelKey: 'nav.salesOrders', groupKey: 'nav.group.business', parentKey: 'sales-root', need: PERMISSIONS.SALES_ORDER_VIEW },
      { key: '/sales/quotations', labelKey: 'nav.salesQuotations', groupKey: 'nav.group.business', parentKey: 'sales-root', need: PERMISSIONS.SALES_ORDER_VIEW },
      { key: '/crm/leads', labelKey: 'nav.crmLeads', groupKey: 'nav.group.business', parentKey: 'sales-root', need: 'crm:view' },
      { key: '/crm/opportunities', labelKey: 'nav.crmOpportunities', groupKey: 'nav.group.business', parentKey: 'sales-root', need: 'crm:view' },
      { key: '/crm/activities', labelKey: 'nav.crmActivities', groupKey: 'nav.group.business', parentKey: 'sales-root', need: 'crm:view' },
      { key: '/purchase/orders', labelKey: 'nav.purchaseOrders', groupKey: 'nav.group.business', parentKey: 'supply-root', need: PERMISSIONS.PURCHASE_ORDER_VIEW },
      { key: '/purchase/requisitions', labelKey: 'nav.purchaseRequisitions', groupKey: 'nav.group.business', parentKey: 'supply-root', need: PERMISSIONS.PURCHASE_ORDER_VIEW },
      { key: '/inventory', labelKey: 'nav.inventory', groupKey: 'nav.group.business', parentKey: 'supply-root', need: PERMISSIONS.INVENTORY_STOCK_VIEW },
    ],
  },
  {
    key: 'nav.group.finance',
    labelKey: 'nav.group.finance',
    entries: [
      {
        key: '/finance', labelKey: 'nav.finance', groupKey: 'nav.group.finance',
        need: [
          PERMISSIONS.FINANCE_LEDGER_VIEW,
          PERMISSIONS.FINANCE_INVOICE_VIEW,
          PERMISSIONS.FINANCE_PAYMENT_VIEW,
          PERMISSIONS.FINANCE_PERIOD_VIEW,
        ],
      },
      {
        key: '/finance/workbench', labelKey: 'nav.workbench.finance', groupKey: 'nav.group.finance',
        need: [PERMISSIONS.FINANCE_LEDGER_VIEW, PERMISSIONS.FUNDS_VIEW],
      },
      {
        key: '/operations/workbench', labelKey: 'nav.workbench.operations', groupKey: 'nav.group.finance',
        need: [
          PERMISSIONS.PURCHASE_ORDER_VIEW,
          PERMISSIONS.INVENTORY_STOCK_VIEW,
          PERMISSIONS.SALES_ORDER_VIEW,
          'manufacturing:view',
          PERMISSIONS.PLATFORM_TENANT_MANAGE,
        ],
      },
      { key: '/funds', labelKey: 'nav.funds', groupKey: 'nav.group.finance', need: PERMISSIONS.FUNDS_VIEW },
      { key: '/expense', labelKey: 'nav.expense', groupKey: 'nav.group.finance', need: PERMISSIONS.EXPENSE_CLAIM_VIEW },
      { key: '/reports', labelKey: 'nav.reports', groupKey: 'nav.group.finance', need: PERMISSIONS.REPORT_DASHBOARD_VIEW },
    ],
  },
  {
    key: 'nav.group.ext',
    labelKey: 'nav.group.ext',
    entries: [
      { key: '/contracts', labelKey: 'nav.contracts', groupKey: 'nav.group.ext', parentKey: 'ext-biz', need: 'contract:view' },
      { key: '/projects', labelKey: 'nav.projects', groupKey: 'nav.group.ext', parentKey: 'ext-biz', need: 'project:view' },
      { key: '/budgets', labelKey: 'nav.budgets', groupKey: 'nav.group.ext', parentKey: 'ext-biz', need: 'budget:view' },
      { key: '/projects/tasks', labelKey: 'ext.project-tasks', groupKey: 'nav.group.ext', parentKey: 'ext-biz', need: 'project:view' },
      { key: '/projects/costs', labelKey: 'ext.project-costs', groupKey: 'nav.group.ext', parentKey: 'ext-biz', need: 'project:view' },
      { key: '/manufacturing/boms', labelKey: 'nav.boms', groupKey: 'nav.group.ext', parentKey: 'ext-mfg', need: 'manufacturing:view' },
      { key: '/manufacturing/orders', labelKey: 'nav.productionOrders', groupKey: 'nav.group.ext', parentKey: 'ext-mfg', need: 'manufacturing:view' },
      { key: '/manufacturing/overheads', labelKey: 'ext.mfgOverhead', groupKey: 'nav.group.ext', parentKey: 'ext-mfg', need: 'manufacturing:view' },
      { key: '/quality', labelKey: 'nav.quality', groupKey: 'nav.group.ext', parentKey: 'ext-mfg', need: 'quality:view' },
      { key: '/hr', labelKey: 'nav.hr', groupKey: 'nav.group.ext', parentKey: 'ext-hr', need: 'hr:view' },
      { key: '/hr/attendance', labelKey: 'ext.attendance-records', groupKey: 'nav.group.ext', parentKey: 'ext-hr', need: 'hr:view' },
      { key: '/hr/payroll', labelKey: 'ext.payroll-records', groupKey: 'nav.group.ext', parentKey: 'ext-hr', need: 'hr:view' },
      { key: '/hr/performance', labelKey: 'ext.performance-reviews', groupKey: 'nav.group.ext', parentKey: 'ext-hr', need: 'hr:view' },
      { key: '/hr/recruitment', labelKey: 'ext.recruitment-requests', groupKey: 'nav.group.ext', parentKey: 'ext-hr', need: 'hr:view' },
      { key: '/hr/candidates', labelKey: 'ext.recruitment-candidates', groupKey: 'nav.group.ext', parentKey: 'ext-hr', need: 'hr:view' },
      { key: '/assets', labelKey: 'nav.assets', groupKey: 'nav.group.ext', parentKey: 'ext-hr', need: 'asset:view' },
      { key: '/retail', labelKey: 'nav.retail', groupKey: 'nav.group.ext', parentKey: 'ext-commerce', need: 'retail:view' },
      { key: '/retail/members', labelKey: 'ext.retail-members', groupKey: 'nav.group.ext', parentKey: 'ext-commerce', need: 'retail:view' },
      { key: '/retail/pos-orders', labelKey: 'ext.pos-orders', groupKey: 'nav.group.ext', parentKey: 'ext-commerce', need: 'retail:view' },
      { key: '/retail/daily-closings', labelKey: 'ext.retail-daily-closings', groupKey: 'nav.group.ext', parentKey: 'ext-commerce', need: 'retail:view' },
      { key: '/ecommerce', labelKey: 'nav.ecommerce', groupKey: 'nav.group.ext', parentKey: 'ext-commerce', need: 'ecommerce:view' },
      { key: '/saas/plans', labelKey: 'ext.saas-plans', groupKey: 'nav.group.ext', parentKey: 'ext-saas', need: 'saas:view' },
      { key: '/saas/bills', labelKey: 'ext.saas-bills', groupKey: 'nav.group.ext', parentKey: 'ext-saas', need: 'saas:view' },
      { key: '/plugins', labelKey: 'ext.industry-plugins', groupKey: 'nav.group.ext', parentKey: 'ext-saas', need: 'plugin:view' },
    ],
  },
  {
    key: 'nav.group.system',
    labelKey: 'nav.group.system',
    entries: [
      { key: '/settings', labelKey: 'nav.settings', groupKey: 'nav.group.system', need: SETTINGS_PERMISSIONS },
      { key: '/data', labelKey: 'nav.data', groupKey: 'nav.group.system', need: PERMISSIONS.DATA_VIEW },
      { key: '/attachments', labelKey: 'nav.attachments', groupKey: 'nav.group.system', need: PERMISSIONS.ATTACHMENT_MANAGE },
    ],
  },
];

export const NAV_ENTRIES: NavEntry[] = NAV_GROUPS.flatMap((group) => group.entries);
export const NAV_ENTRY_KEYS: string[] = NAV_ENTRIES.map((entry) => entry.key);
export const NAV_ENTRY_BY_KEY: Record<string, NavEntry> = Object.fromEntries(NAV_ENTRIES.map((entry) => [entry.key, entry]));

export function navNeedFor(key: string): NavNeed | undefined {
  return NAV_ENTRY_BY_KEY[key]?.need;
}

export function navAllowedByPermissions(permissions: Iterable<string>, need?: NavNeed): boolean {
  if (!need) return true;
  const set = permissions instanceof Set ? permissions : new Set(permissions);
  if (typeof need === 'string') return set.has(need);
  return need.some((code) => set.has(code));
}

export function defaultAllowedNavEntries(permissions: Iterable<string>): string[] {
  return NAV_ENTRIES.filter((entry) => navAllowedByPermissions(permissions, entry.need)).map((entry) => entry.key);
}

export function effectiveNavEntries(permissions: Iterable<string>, navEntries?: string[] | null): string[] {
  const allowed = defaultAllowedNavEntries(permissions);
  if (!navEntries) return allowed;
  const selected = new Set(navEntries);
  return allowed.filter((key) => selected.has(key));
}

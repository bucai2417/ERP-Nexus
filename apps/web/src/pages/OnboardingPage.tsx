import { useI18n } from '../i18n';
import {
  ArrowRightOutlined,
  AuditOutlined,
  CheckCircleFilled,
  CheckOutlined,
  ClockCircleOutlined,
  DollarOutlined,
  InboxOutlined,
  ProfileOutlined,
  ReloadOutlined,
  SettingOutlined,
} from '@ant-design/icons';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Alert, Button, Card, Col, Empty, Progress, Row, Skeleton, Tag, Typography } from 'antd';
import { useNavigate } from 'react-router-dom';
import { PERMISSIONS } from '@nexus/shared';
import { usePermissions } from '../hooks/usePermissions';
import {
  financeApi,
  identityApi,
  inventoryApi,
  masterdataApi,
  orgApi,
  purchaseApi,
  salesApi,
  workflowApi,
  databaseAdminApi,
} from '../services/api';
import { statusToneStyle } from '../theme';

const { Title, Text } = Typography;

interface OnboardingCheck {
  key: string;
  label: string;
  done: boolean;
}

interface OnboardingStep {
  key: string;
  title: string;
  description: string;
  route: string;
  actionLabel: string;
  checks: OnboardingCheck[];
}

interface QuickLink {
  key: string;
  label: string;
  hint: string;
  icon: React.ReactNode;
  route: string;
}

function ProgressRing({ percent }: { percent: number }) {
  const { t } = useI18n();
  const size = 148;
  const stroke = 11;
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const clamped = Math.max(0, Math.min(100, percent));
  return (
    <div className="nx-onboarding-ring" style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
        <circle cx={size / 2} cy={size / 2} r={radius} fill="none" stroke="#E5E7EB" strokeWidth={stroke} />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke="#2563EB"
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={circumference * (1 - clamped / 100)}
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
        />
      </svg>
      <div className="nx-onboarding-ring-center">
        <span className="nx-onboarding-ring-value">{clamped}%</span>
        <span className="nx-onboarding-ring-label">{t('onb.done')}</span>
      </div>
    </div>
  );
}

function StateTag({ state }: { state: 'done' | 'current' | 'pending' }) {
  const { t } = useI18n();
  if (state === 'done') {
    return <Tag style={{ margin: 0, border: 'none', ...statusToneStyle.success }}>{t('onb.done')}</Tag>;
  }
  if (state === 'current') {
    return <Tag style={{ margin: 0, border: 'none', ...statusToneStyle.info }}>{t('onb.inProgress')}</Tag>;
  }
  return <Tag style={{ margin: 0, border: 'none', ...statusToneStyle.neutral }}>{t('onb.pending')}</Tag>;
}

export function OnboardingPage() {
  const { t } = useI18n();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { me, can, canAny } = usePermissions();

  const canOrgView = can(PERMISSIONS.PLATFORM_ORG_VIEW);
  const canOrgUnits = canAny(PERMISSIONS.PLATFORM_ORG_VIEW, PERMISSIONS.IDENTITY_USER_MANAGE);
  const canCustomer = can(PERMISSIONS.MASTERDATA_CUSTOMER_VIEW);
  const canSupplier = can(PERMISSIONS.MASTERDATA_SUPPLIER_VIEW);
  const canMaterial = can(PERMISSIONS.MASTERDATA_MATERIAL_VIEW);
  const canInventory = can(PERMISSIONS.INVENTORY_STOCK_VIEW);
  const canLedger = can(PERMISSIONS.FINANCE_LEDGER_VIEW);
  const canWorkflowDef = can(PERMISSIONS.WORKFLOW_DEFINITION_VIEW);
  const canUserManage = can(PERMISSIONS.IDENTITY_USER_MANAGE);
  const canRoleManage = can(PERMISSIONS.IDENTITY_ROLE_MANAGE);
  const canSales = can(PERMISSIONS.SALES_ORDER_VIEW);
  const canPurchase = can(PERMISSIONS.PURCHASE_ORDER_VIEW);
  const canDbStatus = canAny(PERMISSIONS.SYSTEM_AUDIT_VIEW, PERMISSIONS.PLATFORM_TENANT_MANAGE);
  const canDbManage = can(PERMISSIONS.PLATFORM_TENANT_MANAGE);
  const dbStatus = useQuery({
    queryKey: ['ops', 'db-status'],
    queryFn: databaseAdminApi.status,
    enabled: canDbStatus,
  });
  const canAccessSettings = canAny(
    PERMISSIONS.PLATFORM_ORG_VIEW,
    PERMISSIONS.IDENTITY_USER_MANAGE,
    PERMISSIONS.IDENTITY_ROLE_MANAGE,
    PERMISSIONS.NOTIFICATION_CHANNEL_MANAGE,
    PERMISSIONS.PRINT_MANAGE,
    PERMISSIONS.CUSTOM_FIELD_MANAGE,
    PERMISSIONS.INTEGRATION_MANAGE,
    PERMISSIONS.SYSTEM_JOB_VIEW,
    PERMISSIONS.SYSTEM_AUDIT_VIEW,
  );

  const legalEntities = useQuery({
    queryKey: ['onboarding', 'legal-entities'],
    queryFn: orgApi.legalEntities,
    enabled: canOrgView,
  });
  const orgUnits = useQuery({
    queryKey: ['onboarding', 'org-units'],
    queryFn: () => orgApi.units({ page: 1, size: 1 }),
    enabled: canOrgUnits,
  });
  const customers = useQuery({
    queryKey: ['onboarding', 'customers'],
    queryFn: () => masterdataApi.customers({ page: 1, size: 1 }),
    enabled: canCustomer,
  });
  const suppliers = useQuery({
    queryKey: ['onboarding', 'suppliers'],
    queryFn: () => masterdataApi.suppliers({ page: 1, size: 1 }),
    enabled: canSupplier,
  });
  const materials = useQuery({
    queryKey: ['onboarding', 'materials'],
    queryFn: () => masterdataApi.materials({ page: 1, size: 1 }),
    enabled: canMaterial,
  });
  const inventorySummary = useQuery({
    queryKey: ['onboarding', 'inventory-summary'],
    queryFn: inventoryApi.summary,
    enabled: canInventory,
  });
  const accounts = useQuery({
    queryKey: ['onboarding', 'accounts'],
    queryFn: financeApi.accounts,
    enabled: canLedger,
  });
  const journalEntries = useQuery({
    queryKey: ['onboarding', 'journal-entries'],
    queryFn: () => financeApi.journalEntries({ page: 1, size: 1 }),
    enabled: canLedger,
  });
  const definitions = useQuery({
    queryKey: ['onboarding', 'workflow-definitions'],
    queryFn: () => workflowApi.definitions({ page: 1, size: 100 }),
    enabled: canWorkflowDef,
  });
  const users = useQuery({
    queryKey: ['onboarding', 'users'],
    queryFn: () => identityApi.users({ page: 1, size: 1 }),
    enabled: canUserManage,
  });
  const roles = useQuery({
    queryKey: ['onboarding', 'roles'],
    queryFn: identityApi.roles,
    enabled: canRoleManage,
  });
  const salesOrders = useQuery({
    queryKey: ['onboarding', 'sales-orders'],
    queryFn: () => salesApi.orders({ page: 1, size: 1 }),
    enabled: canSales,
  });
  const purchaseOrders = useQuery({
    queryKey: ['onboarding', 'purchase-orders'],
    queryFn: () => purchaseApi.orders({ page: 1, size: 1 }),
    enabled: canPurchase,
  });

  const queries = [
    legalEntities,
    orgUnits,
    customers,
    suppliers,
    materials,
    inventorySummary,
    accounts,
    journalEntries,
    definitions,
    users,
    roles,
    salesOrders,
    purchaseOrders,
  ];
  const loading = me.isLoading || dbStatus.isLoading || queries.some((q) => q.isLoading);
  const fetching = me.isFetching || queries.some((q) => q.isFetching);
  const failed = queries.some((q) => q.isError);

  const steps: OnboardingStep[] = [];

  if (canDbStatus) {
    const s = dbStatus.data;
    const isFallback = s?.mode === 'pglite-fallback';
    steps.push({
      key: 'database',
      title: t('onb.step.database.title'),
      description: isFallback
        ? t('onb.step.database.fallbackDesc', { dir: s?.pgliteDataDir ?? '.data/pglite' })
        : t('onb.step.database.externalDesc'),
      route: '/settings?tab=ops&section=database',
      actionLabel: canDbManage ? t('onb.step.database.action') : t('onb.step.database.viewAction'),
      checks: [
        {
          key: 'db-driver',
          label: t('onb.check.dbDriver', { driver: s?.driver ?? '—' }),
          done: s?.driver === 'postgres',
        },
        {
          key: 'db-migrations',
          label: t('onb.check.dbMigrations', { n: s?.migrationCount ?? 0 }),
          done: (s?.migrationCount ?? 0) > 0,
        },
      ],
    });
  }

  if (canOrgUnits) {
    const checks: OnboardingCheck[] = [];
    if (canOrgView) {
      const count = legalEntities.data?.length ?? 0;
      checks.push({ key: 'legal-entity', label: t('onb.check.legalEntity', { n: count }), done: count > 0 });
    }
    const unitCount = orgUnits.data?.total ?? 0;
    checks.push({ key: 'org-unit', label: t('onb.check.orgUnit', { n: unitCount }), done: unitCount > 0 });
    steps.push({
      key: 'org',
      title: t('onb.step.org.title'),
      description: t('onb.step.org.desc'),
      route: '/settings',
      actionLabel: t('onb.step.org.action'),
      checks,
    });
  }

  {
    const checks: OnboardingCheck[] = [];
    if (canCustomer) {
      const count = customers.data?.total ?? 0;
      checks.push({ key: 'customers', label: t('onb.check.customers', { n: count }), done: count > 0 });
    }
    if (canSupplier) {
      const count = suppliers.data?.total ?? 0;
      checks.push({ key: 'suppliers', label: t('onb.check.suppliers', { n: count }), done: count > 0 });
    }
    if (canMaterial) {
      const count = materials.data?.total ?? 0;
      checks.push({ key: 'materials', label: t('onb.check.materials', { n: count }), done: count > 0 });
    }
    if (checks.length > 0) {
      steps.push({
        key: 'masterdata',
        title: t('onb.step.masterdata.title'),
        description: t('onb.step.masterdata.desc'),
        route: '/masterdata',
        actionLabel: t('onb.step.masterdata.action'),
        checks,
      });
    }
  }

  if (canInventory) {
    const warehouseCount = inventorySummary.data?.warehouseCount ?? 0;
    const balanceCount = inventorySummary.data?.balanceCount ?? 0;
    steps.push({
      key: 'inventory',
      title: t('onb.step.inventory.title'),
      description: t('onb.step.inventory.desc'),
      route: '/inventory',
      actionLabel: t('onb.step.inventory.action'),
      checks: [
        { key: 'warehouses', label: t('onb.check.warehouses', { n: warehouseCount }), done: warehouseCount > 0 },
        { key: 'balances', label: t('onb.check.balances', { n: balanceCount }), done: balanceCount > 0 },
      ],
    });
  }

  if (canLedger) {
    const accountCount = accounts.data?.length ?? 0;
    const entryCount = journalEntries.data?.total ?? 0;
    steps.push({
      key: 'finance',
      title: t('onb.step.finance.title'),
      description: t('onb.step.finance.desc'),
      route: '/finance',
      actionLabel: t('onb.step.finance.action'),
      checks: [
        { key: 'accounts', label: t('onb.check.accounts', { n: accountCount }), done: accountCount > 0 },
        { key: 'journal-entries', label: t('onb.check.journalEntries', { n: entryCount }), done: entryCount > 0 },
      ],
    });
  }

  if (canWorkflowDef) {
    const defs = definitions.data?.items ?? [];
    const published = (type: string) =>
      defs.some((d) => d.businessType === type && d.publishedVersionNo != null);
    steps.push({
      key: 'workflow',
      title: t('onb.step.workflow.title'),
      description: t('onb.step.workflow.desc'),
      route: '/workflow',
      actionLabel: t('onb.step.workflow.action'),
      checks: [
        { key: 'sales-flow', label: t('onb.check.salesFlow'), done: published('SALES_ORDER') },
        { key: 'purchase-flow', label: t('onb.check.purchaseFlow'), done: published('PURCHASE_ORDER') },
        { key: 'expense-flow', label: t('onb.check.expenseFlow'), done: published('EXPENSE_CLAIM') },
      ],
    });
  }

  if (canUserManage || canRoleManage) {
    const checks: OnboardingCheck[] = [];
    if (canUserManage) {
      const count = users.data?.total ?? 0;
      checks.push({ key: 'users', label: t('onb.check.users', { n: count }), done: count >= 2 });
    }
    if (canRoleManage) {
      const count = roles.data?.length ?? 0;
      checks.push({ key: 'roles', label: t('onb.check.roles', { n: count }), done: count > 0 });
    }
    steps.push({
      key: 'members',
      title: t('onb.step.identity.title'),
      description: t('onb.step.identity.desc'),
      route: '/settings',
      actionLabel: t('onb.step.identity.action'),
      checks,
    });
  }

  if (canSales || canPurchase) {
    const checks: OnboardingCheck[] = [];
    if (canSales) {
      const count = salesOrders.data?.total ?? 0;
      checks.push({ key: 'sales-orders', label: t('onb.check.salesOrders', { n: count }), done: count > 0 });
    }
    if (canPurchase) {
      const count = purchaseOrders.data?.total ?? 0;
      checks.push({ key: 'purchase-orders', label: t('onb.check.purchaseOrders', { n: count }), done: count > 0 });
    }
    steps.push({
      key: 'business',
      title: t('onb.step.business.title'),
      description: t('onb.step.business.desc'),
      route: canSales ? '/sales/orders' : '/purchase/orders',
      actionLabel: t('onb.step.business.action'),
      checks,
    });
  }

  const stepDone = (step: OnboardingStep) => step.checks.every((c) => c.done);
  const totalChecks = steps.reduce((sum, step) => sum + step.checks.length, 0);
  const doneChecks = steps.reduce(
    (sum, step) => sum + step.checks.filter((c) => c.done).length,
    0,
  );
  const completedSteps = steps.filter(stepDone).length;
  const percent = totalChecks === 0 ? 0 : Math.round((doneChecks / totalChecks) * 100);
  const nextStep = steps.find((step) => !stepDone(step));

  const quickLinks: QuickLink[] = [
    {
      key: 'masterdata',
      label: t('onb.link.masterdata'),
      hint: t('onb.link.masterdataHint'),
      icon: <ProfileOutlined />,
      route: '/masterdata',
    },
    {
      key: 'inventory',
      label: t('onb.link.inventory'),
      hint: t('onb.link.inventoryHint'),
      icon: <InboxOutlined />,
      route: '/inventory',
    },
    {
      key: 'finance',
      label: t('onb.link.finance'),
      hint: t('onb.link.financeHint'),
      icon: <DollarOutlined />,
      route: '/finance',
    },
    {
      key: 'workflow',
      label: t('onb.link.workflow'),
      hint: t('onb.link.workflowHint'),
      icon: <AuditOutlined />,
      route: '/workflow',
    },
    {
      key: 'settings',
      label: t('onb.link.settings'),
      hint: t('onb.link.settingsHint'),
      icon: <SettingOutlined />,
      route: '/settings',
    },
  ].filter((link) => {
    if (link.key === 'masterdata') return canCustomer || canSupplier || canMaterial;
    if (link.key === 'inventory') return canInventory;
    if (link.key === 'finance') {
      return canAny(
        PERMISSIONS.FINANCE_LEDGER_VIEW,
        PERMISSIONS.FINANCE_PERIOD_VIEW,
        PERMISSIONS.FINANCE_PAYMENT_VIEW,
        PERMISSIONS.FINANCE_INVOICE_VIEW,
      );
    }
    if (link.key === 'workflow') {
      return canAny(PERMISSIONS.WORKFLOW_DEFINITION_VIEW, PERMISSIONS.WORKFLOW_INSTANCE_VIEW);
    }
    return canAccessSettings;
  });

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ['onboarding'] });
  };

  return (
    <div>
      <div className="nx-heading" style={{ alignItems: 'flex-end' }}>
        <div>
          <Title level={3} style={{ margin: 0, fontWeight: 700, letterSpacing: -0.5 }}>
            {t('onb.title')}
          </Title>
          <Text type="secondary" style={{ fontSize: 13 }}>
            {t('onb.subtitle')}
          </Text>
        </div>
        <Button icon={<ReloadOutlined />} loading={fetching} onClick={refresh}>
          {t('onb.refresh')}
        </Button>
      </div>

      {loading ? (
        <Card size="small">
          <Skeleton active paragraph={{ rows: 7 }} />
        </Card>
      ) : steps.length === 0 ? (
        <Card size="small">
          <Empty description={t('onb.noPermission')} />
        </Card>
      ) : (
        <>
          {canDbStatus && dbStatus.data?.mode === 'pglite-fallback' && (
            <Alert
              type="info"
              showIcon
              style={{ marginBottom: 14 }}
              message={t('onb.dbFallbackTitle')}
              description={t('onb.dbFallbackDesc', { dir: dbStatus.data.pgliteDataDir ?? '.data/pglite' })}
              action={canDbManage ? (
                <Button size="small" type="primary" onClick={() => navigate('/settings?tab=ops&section=database')}>
                  {t('onb.step.database.action')}
                </Button>
              ) : undefined}
            />
          )}

          {failed && (
            <Alert
              type="warning"
              showIcon
              message={t('onb.loadFailed')}
              style={{ marginBottom: 14 }}
            />
          )}

          <Card size="small" className="nx-onboarding-progress" style={{ marginBottom: 16 }}>
            <div className="nx-onboarding-progress-head">
              <span className="nx-onboarding-progress-title">{t('onb.overall')}</span>
              <span className="nx-onboarding-progress-meta">
                {t('onb.progressMeta', { done: doneChecks, total: totalChecks, steps: completedSteps, stepTotal: steps.length })}
              </span>
            </div>
            <div className="nx-onboarding-progress-row">
              <div className="nx-onboarding-progress-track">
                <Progress percent={percent} showInfo={false} strokeColor="#2563EB" trailColor="#E5E7EB" />
              </div>
              <span className="nx-onboarding-progress-pct num">{percent}%</span>
            </div>
          </Card>

          <Row gutter={[16, 16]}>
            <Col xs={24} lg={16}>
              <Card
                size="small"
                title={<span style={{ fontWeight: 600 }}>{t('onb.stepsTitle')}</span>}
                extra={
                  <Text type="secondary" style={{ fontSize: 12 }}>
                    {t('onb.stepsHint')}
                  </Text>
                }
              >
                <div className="nx-onboarding-steps">
                  {steps.map((step, index) => {
                    const done = stepDone(step);
                    const isCurrent = !done && nextStep?.key === step.key;
                    const state = done ? 'done' : isCurrent ? 'current' : 'pending';
                    const doneInStep = step.checks.filter((c) => c.done).length;
                    return (
                      <div key={step.key} className={`nx-step${done ? ' is-done' : ''}`}>
                        <span className={`nx-step-index ${state}`}>
                          {done ? <CheckOutlined /> : index + 1}
                        </span>
                        <div className="nx-step-body">
                          <div className="nx-step-title-row">
                            <span className="nx-step-title">{step.title}</span>
                            <StateTag state={state} />
                          </div>
                          <div className="nx-step-desc">{step.description}</div>
                          <div className="nx-step-checks">
                            {step.checks.map((check) => (
                              <span
                                key={check.key}
                                className={`nx-step-check ${check.done ? 'done' : 'pending'}`}
                              >
                                {check.done ? <CheckCircleFilled /> : <ClockCircleOutlined />}
                                {check.label}
                              </span>
                            ))}
                          </div>
                        </div>
                        <div className="nx-step-action">
                          <span className="nx-step-count num">
                            {doneInStep}/{step.checks.length}
                          </span>
                          <Button
                            size="small"
                            type={isCurrent ? 'primary' : 'default'}
                            onClick={() => navigate(step.route)}
                          >
                            {step.actionLabel}
                          </Button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </Card>
            </Col>

            <Col xs={24} lg={8}>
              <Card size="small" title={<span style={{ fontWeight: 600 }}>{t('onb.summaryTitle')}</span>}>
                <ProgressRing percent={percent} />
                <div className="nx-onboarding-summary">
                  {t('onb.summaryMeta', { steps: completedSteps, stepTotal: steps.length, done: doneChecks, total: totalChecks })}
                </div>

                <div className="nx-onboarding-section-label">{t('onb.nextStep')}</div>
                {nextStep ? (
                  <div className="nx-onboarding-next">
                    <div className="nx-onboarding-next-title">{nextStep.title}</div>
                    <div className="nx-onboarding-next-desc">{nextStep.description}</div>
                    <Button
                      type="primary"
                      size="small"
                      style={{ marginTop: 10 }}
                      onClick={() => navigate(nextStep.route)}
                    >
                      {nextStep.actionLabel} <ArrowRightOutlined />
                    </Button>
                  </div>
                ) : (
                  <div className="nx-onboarding-next is-done">
                    <div className="nx-onboarding-next-title">
                      <CheckCircleFilled style={{ color: '#15803D', marginRight: 6 }} />
                      {t('onb.allDone')}
                    </div>
                    <div className="nx-onboarding-next-desc">
                      {t('onb.allDoneDesc')}
                    </div>
                  </div>
                )}

                {quickLinks.length > 0 && (
                  <>
                    <div className="nx-onboarding-section-label" style={{ marginTop: 18 }}>
                      {t('onb.quickLinks')}
                    </div>
                    <div className="nx-onboarding-links">
                      {quickLinks.map((link) => (
                        <div
                          key={link.key}
                          className="nx-onboarding-link"
                          onClick={() => navigate(link.route)}
                        >
                          <span className="nx-onboarding-link-icon">{link.icon}</span>
                          <span className="nx-onboarding-link-body">
                            <span className="nx-onboarding-link-label">{link.label}</span>
                            <span className="nx-onboarding-link-hint">{link.hint}</span>
                          </span>
                          <ArrowRightOutlined style={{ color: '#C0C4CC', fontSize: 12 }} />
                        </div>
                      ))}
                    </div>
                  </>
                )}
              </Card>
            </Col>
          </Row>
        </>
      )}
    </div>
  );
}

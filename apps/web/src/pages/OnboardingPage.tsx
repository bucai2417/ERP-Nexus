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
  const size = 148;
  const stroke = 11;
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const clamped = Math.max(0, Math.min(100, percent));
  return (
    <div className="nx-onboarding-ring" style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
        <circle cx={size / 2} cy={size / 2} r={radius} fill="none" stroke="#E2E8F0" strokeWidth={stroke} />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke="#4F46E5"
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={circumference * (1 - clamped / 100)}
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
        />
      </svg>
      <div className="nx-onboarding-ring-center">
        <span className="nx-onboarding-ring-value">{clamped}%</span>
        <span className="nx-onboarding-ring-label">已完成</span>
      </div>
    </div>
  );
}

function StateTag({ state }: { state: 'done' | 'current' | 'pending' }) {
  if (state === 'done') {
    return <Tag style={{ margin: 0, border: 'none', ...statusToneStyle.success }}>已完成</Tag>;
  }
  if (state === 'current') {
    return <Tag style={{ margin: 0, border: 'none', ...statusToneStyle.info }}>进行中</Tag>;
  }
  return <Tag style={{ margin: 0, border: 'none', ...statusToneStyle.neutral }}>待完成</Tag>;
}

export function OnboardingPage() {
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
  const loading = me.isLoading || queries.some((q) => q.isLoading);
  const fetching = me.isFetching || queries.some((q) => q.isFetching);
  const failed = queries.some((q) => q.isError);

  const steps: OnboardingStep[] = [];

  if (canOrgUnits) {
    const checks: OnboardingCheck[] = [];
    if (canOrgView) {
      const count = legalEntities.data?.length ?? 0;
      checks.push({ key: 'legal-entity', label: `法人主体 ${count}`, done: count > 0 });
    }
    const unitCount = orgUnits.data?.total ?? 0;
    checks.push({ key: 'org-unit', label: `组织单元 ${unitCount}`, done: unitCount > 0 });
    steps.push({
      key: 'org',
      title: '完善企业设置',
      description: '维护法人主体与组织单元，作为单据归属与数据范围的基础。',
      route: '/settings',
      actionLabel: '前往设置',
      checks,
    });
  }

  {
    const checks: OnboardingCheck[] = [];
    if (canCustomer) {
      const count = customers.data?.total ?? 0;
      checks.push({ key: 'customers', label: `客户 ${count}`, done: count > 0 });
    }
    if (canSupplier) {
      const count = suppliers.data?.total ?? 0;
      checks.push({ key: 'suppliers', label: `供应商 ${count}`, done: count > 0 });
    }
    if (canMaterial) {
      const count = materials.data?.total ?? 0;
      checks.push({ key: 'materials', label: `物料 ${count}`, done: count > 0 });
    }
    if (checks.length > 0) {
      steps.push({
        key: 'masterdata',
        title: '维护主数据',
        description: '录入客户、供应商与物料档案，支持批量导入。',
        route: '/masterdata',
        actionLabel: '前往维护',
        checks,
      });
    }
  }

  if (canInventory) {
    const warehouseCount = inventorySummary.data?.warehouseCount ?? 0;
    const balanceCount = inventorySummary.data?.balanceCount ?? 0;
    steps.push({
      key: 'inventory',
      title: '仓库与期初库存',
      description: '建立仓库并录入期初库存或库存流水，开启库存台账。',
      route: '/inventory',
      actionLabel: '前往库存',
      checks: [
        { key: 'warehouses', label: `仓库 ${warehouseCount}`, done: warehouseCount > 0 },
        { key: 'balances', label: `库存余额 ${balanceCount}`, done: balanceCount > 0 },
      ],
    });
  }

  if (canLedger) {
    const accountCount = accounts.data?.length ?? 0;
    const entryCount = journalEntries.data?.total ?? 0;
    steps.push({
      key: 'finance',
      title: '会计科目与期间',
      description: '确认会计科目表，并生成首张总账凭证（业务自动记账或手工录入）。',
      route: '/finance',
      actionLabel: '前往财务',
      checks: [
        { key: 'accounts', label: `会计科目 ${accountCount}`, done: accountCount > 0 },
        { key: 'journal-entries', label: `总账凭证 ${entryCount}`, done: entryCount > 0 },
      ],
    });
  }

  if (canWorkflowDef) {
    const defs = definitions.data?.items ?? [];
    const published = (type: string) =>
      defs.some((d) => d.businessType === type && d.publishedVersionNo != null);
    steps.push({
      key: 'workflow',
      title: '发布审批流程',
      description: '发布销售订单、采购订单与费用报销审批流程，让大额与异常单据自动流转。',
      route: '/workflow',
      actionLabel: '前往审批中心',
      checks: [
        { key: 'sales-flow', label: '销售订单审批流程', done: published('SALES_ORDER') },
        { key: 'purchase-flow', label: '采购订单审批流程', done: published('PURCHASE_ORDER') },
        { key: 'expense-flow', label: '费用报销审批流程', done: published('EXPENSE_CLAIM') },
      ],
    });
  }

  if (canUserManage || canRoleManage) {
    const checks: OnboardingCheck[] = [];
    if (canUserManage) {
      const count = users.data?.total ?? 0;
      checks.push({ key: 'users', label: `成员账号 ${count}`, done: count >= 2 });
    }
    if (canRoleManage) {
      const count = roles.data?.length ?? 0;
      checks.push({ key: 'roles', label: `角色 ${count}`, done: count > 0 });
    }
    steps.push({
      key: 'members',
      title: '成员与角色',
      description: '至少建立 2 个账号并配置角色，满足审批自审拦截与职责分离要求。',
      route: '/settings',
      actionLabel: '前往成员管理',
      checks,
    });
  }

  if (canSales || canPurchase) {
    const checks: OnboardingCheck[] = [];
    if (canSales) {
      const count = salesOrders.data?.total ?? 0;
      checks.push({ key: 'sales-orders', label: `销售订单 ${count}`, done: count > 0 });
    }
    if (canPurchase) {
      const count = purchaseOrders.data?.total ?? 0;
      checks.push({ key: 'purchase-orders', label: `采购订单 ${count}`, done: count > 0 });
    }
    steps.push({
      key: 'business',
      title: '开始第一笔业务',
      description: '创建销售或采购订单，跑通制单、审批、收发货与收付款的完整闭环。',
      route: canSales ? '/sales/orders' : '/purchase/orders',
      actionLabel: '创建订单',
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
      label: '主数据维护',
      hint: '客户 / 供应商 / 物料',
      icon: <ProfileOutlined />,
      route: '/masterdata',
    },
    {
      key: 'inventory',
      label: '仓库与库存',
      hint: '仓库 / 期初 / 库存流水',
      icon: <InboxOutlined />,
      route: '/inventory',
    },
    {
      key: 'finance',
      label: '财务与总账',
      hint: '科目 / 凭证 / 会计期间',
      icon: <DollarOutlined />,
      route: '/finance',
    },
    {
      key: 'workflow',
      label: '审批流程',
      hint: '流程定义 / 发布 / 待办',
      icon: <AuditOutlined />,
      route: '/workflow',
    },
    {
      key: 'settings',
      label: '系统设置',
      hint: '组织 / 成员 / 角色权限',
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
            新租户初始化向导
          </Title>
          <Text type="secondary" style={{ fontSize: 13 }}>
            按步骤完成基础配置，快速启用企业 ERP；完成情况实时来自当前租户数据。
          </Text>
        </div>
        <Button icon={<ReloadOutlined />} loading={fetching} onClick={refresh}>
          刷新进度
        </Button>
      </div>

      {loading ? (
        <Card size="small">
          <Skeleton active paragraph={{ rows: 7 }} />
        </Card>
      ) : steps.length === 0 ? (
        <Card size="small">
          <Empty description="当前账号没有可检查的初始化模块权限，请联系管理员分配角色权限。" />
        </Card>
      ) : (
        <>
          {failed && (
            <Alert
              type="warning"
              showIcon
              message="部分初始化数据加载失败，请点击「刷新进度」重试。"
              style={{ marginBottom: 14 }}
            />
          )}

          <Card size="small" className="nx-onboarding-progress" style={{ marginBottom: 16 }}>
            <div className="nx-onboarding-progress-head">
              <span className="nx-onboarding-progress-title">整体进度</span>
              <span className="nx-onboarding-progress-meta">
                {doneChecks} / {totalChecks} 项已完成 · {completedSteps} / {steps.length} 步已完成
              </span>
            </div>
            <div className="nx-onboarding-progress-row">
              <div className="nx-onboarding-progress-track">
                <Progress percent={percent} showInfo={false} strokeColor={{ from: '#4F46E5', to: '#06B6D4' }} trailColor="#E6ECF5" />
              </div>
              <span className="nx-onboarding-progress-pct num">{percent}%</span>
            </div>
          </Card>

          <Row gutter={[16, 16]}>
            <Col xs={24} lg={16}>
              <Card
                size="small"
                title={<span style={{ fontWeight: 600 }}>初始化步骤</span>}
                extra={
                  <Text type="secondary" style={{ fontSize: 12 }}>
                    按顺序完成，完成后自动打勾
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
              <Card size="small" title={<span style={{ fontWeight: 600 }}>初始化摘要</span>}>
                <ProgressRing percent={percent} />
                <div className="nx-onboarding-summary">
                  {completedSteps} / {steps.length} 步已完成 · {doneChecks} / {totalChecks} 项检查通过
                </div>

                <div className="nx-onboarding-section-label">下一步建议</div>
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
                      全部步骤已完成
                    </div>
                    <div className="nx-onboarding-next-desc">
                      初始化清单已全部就绪，可以开始日常经营；后续新增模块可随时回来检查。
                    </div>
                  </div>
                )}

                {quickLinks.length > 0 && (
                  <>
                    <div className="nx-onboarding-section-label" style={{ marginTop: 18 }}>
                      快捷入口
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

import * as argon2 from 'argon2';
import { and, eq, sql } from 'drizzle-orm';
import { PERMISSIONS } from '@nexus/shared';
import { DEFAULT_ADMIN_PASSWORD } from '../common/default-admin';
import { db } from './client';
import {
  legalEntity,
  orgUnit,
  permission,
  role,
  rolePermission,
  tenant,
  userAccount,
  userRole,
  userTenantMembership,
} from './schema';

const DEMO_PASSWORD = DEFAULT_ADMIN_PASSWORD;

const PERMISSION_DEFS: { code: string; name: string; module: string }[] = [
  { code: PERMISSIONS.PLATFORM_TENANT_MANAGE, name: '租户管理', module: 'platform' },
  { code: PERMISSIONS.PLATFORM_ORG_VIEW, name: '组织查看', module: 'platform' },
  { code: PERMISSIONS.PLATFORM_ORG_MANAGE, name: '组织管理', module: 'platform' },
  { code: PERMISSIONS.PLATFORM_LEGAL_ENTITY_MANAGE, name: '账套与法人管理', module: 'platform' },
  { code: PERMISSIONS.IDENTITY_USER_MANAGE, name: '用户管理', module: 'identity' },
  { code: PERMISSIONS.IDENTITY_ROLE_MANAGE, name: '角色权限管理', module: 'identity' },
  { code: PERMISSIONS.WORKFLOW_DEFINITION_VIEW, name: '流程定义查看', module: 'workflow' },
  { code: PERMISSIONS.WORKFLOW_DEFINITION_MANAGE, name: '流程定义管理', module: 'workflow' },
  { code: PERMISSIONS.WORKFLOW_INSTANCE_START, name: '发起审批', module: 'workflow' },
  { code: PERMISSIONS.WORKFLOW_INSTANCE_VIEW, name: '审批实例查看', module: 'workflow' },
  { code: PERMISSIONS.WORKFLOW_TASK_APPROVE, name: '审批处理', module: 'workflow' },
  { code: PERMISSIONS.MASTERDATA_CUSTOMER_VIEW, name: '客户查看', module: 'masterdata' },
  { code: PERMISSIONS.MASTERDATA_CUSTOMER_MANAGE, name: '客户管理', module: 'masterdata' },
  { code: PERMISSIONS.MASTERDATA_SUPPLIER_VIEW, name: '供应商查看', module: 'masterdata' },
  { code: PERMISSIONS.MASTERDATA_SUPPLIER_MANAGE, name: '供应商管理', module: 'masterdata' },
  { code: PERMISSIONS.MASTERDATA_MATERIAL_VIEW, name: '物料查看', module: 'masterdata' },
  { code: PERMISSIONS.MASTERDATA_MATERIAL_MANAGE, name: '物料管理', module: 'masterdata' },
  { code: PERMISSIONS.SALES_ORDER_VIEW, name: '销售订单查看', module: 'sales' },
  { code: PERMISSIONS.SALES_DELIVERY_MANAGE, name: '销售发货管理', module: 'sales' },
  { code: PERMISSIONS.PURCHASE_ORDER_VIEW, name: '采购订单查看', module: 'procurement' },
  { code: PERMISSIONS.PURCHASE_ORDER_APPROVE, name: '采购订单审批', module: 'procurement' },
  { code: PERMISSIONS.PURCHASE_RECEIPT_MANAGE, name: '采购收货管理', module: 'procurement' },
  { code: PERMISSIONS.EXPENSE_CLAIM_VIEW, name: '费用报销查看', module: 'expense' },
  { code: PERMISSIONS.EXPENSE_CLAIM_MANAGE, name: '费用报销管理', module: 'expense' },
  { code: PERMISSIONS.INVENTORY_STOCK_MANAGE, name: '库存管理', module: 'inventory' },
  { code: PERMISSIONS.INVENTORY_WAREHOUSE_MANAGE, name: '仓库管理', module: 'inventory' },
  { code: PERMISSIONS.SALES_ORDER_CREATE, name: '创建销售订单', module: 'sales' },
  { code: PERMISSIONS.SALES_ORDER_APPROVE, name: '审批销售订单', module: 'sales' },
  { code: PERMISSIONS.PURCHASE_ORDER_CREATE, name: '创建采购订单', module: 'procurement' },
  { code: PERMISSIONS.INVENTORY_STOCK_VIEW, name: '库存查询', module: 'inventory' },
  { code: PERMISSIONS.FINANCE_LEDGER_VIEW, name: '总账查看', module: 'finance' },
  { code: PERMISSIONS.FINANCE_LEDGER_MANAGE, name: '总账凭证管理', module: 'finance' },
  { code: PERMISSIONS.FINANCE_PERIOD_VIEW, name: '会计期间查看', module: 'finance' },
  { code: PERMISSIONS.FINANCE_PERIOD_MANAGE, name: '会计期间关账', module: 'finance' },
  { code: PERMISSIONS.FINANCE_PERIOD_REOPEN, name: '会计期间反结账', module: 'finance' },
  { code: PERMISSIONS.FINANCE_JOURNAL_REVERSE, name: '凭证冲销', module: 'finance' },
  { code: PERMISSIONS.FINANCE_INVOICE_VIEW, name: '发票查看', module: 'finance' },
  { code: PERMISSIONS.FINANCE_INVOICE_MANAGE, name: '发票管理', module: 'finance' },
  { code: PERMISSIONS.FINANCE_PAYMENT_VIEW, name: '财务台账查看', module: 'finance' },
  { code: PERMISSIONS.FINANCE_PAYMENT_MANAGE, name: '收付款登记', module: 'finance' },
  { code: PERMISSIONS.FINANCE_JOURNAL_POST, name: '凭证过账', module: 'finance' },
  { code: PERMISSIONS.FINANCE_CONSOLIDATION_VIEW, name: '合并报表查看', module: 'finance' },
  { code: PERMISSIONS.FINANCE_CONSOLIDATION_MANAGE, name: '合并抵销管理', module: 'finance' },
  { code: PERMISSIONS.SYSTEM_AUDIT_VIEW, name: '审计日志查询', module: 'audit' },
  { code: PERMISSIONS.AI_KNOWLEDGE_USE, name: '使用知识库', module: 'ai' },
  { code: PERMISSIONS.AI_ASSISTANT_USE, name: '使用智能助手', module: 'ai' },
  { code: PERMISSIONS.AI_PROPOSAL_CONFIRM, name: '确认智能助手草稿', module: 'ai' },
  { code: PERMISSIONS.AI_CONFIG_MANAGE, name: 'AI 助手配置管理', module: 'ai' },
  { code: PERMISSIONS.AI_MODEL_USE, name: '使用外部 AI 模型', module: 'ai' },
  { code: PERMISSIONS.REPORT_DASHBOARD_VIEW, name: '经营看板查看', module: 'report' },
  { code: PERMISSIONS.ALERT_VIEW, name: '预警中心查看', module: 'alert' },
  { code: PERMISSIONS.FUNDS_VIEW, name: '资金管理查看', module: 'funds' },
  { code: PERMISSIONS.FUNDS_MANAGE, name: '资金管理操作', module: 'funds' },
  { code: PERMISSIONS.NOTIFICATION_CHANNEL_MANAGE, name: '消息通道配置', module: 'notification' },
  { code: PERMISSIONS.PORTAL_VIEW, name: '供应链门户查看', module: 'portal' },
  { code: PERMISSIONS.PORTAL_MANAGE, name: '供应链门户授权', module: 'portal' },
  { code: PERMISSIONS.DATA_VIEW, name: '数据管理查看', module: 'data' },
  { code: PERMISSIONS.DATA_EXPORT, name: '数据导出', module: 'data' },
  { code: PERMISSIONS.DATA_MANAGE, name: '数据源管理', module: 'data' },
  { code: PERMISSIONS.ATTACHMENT_MANAGE, name: '附件管理', module: 'attachment' },
  { code: PERMISSIONS.PRINT_MANAGE, name: '打印模板管理', module: 'print' },
  { code: PERMISSIONS.SYSTEM_JOB_VIEW, name: '调度任务查看', module: 'scheduler' },
  { code: PERMISSIONS.SYSTEM_JOB_MANAGE, name: '调度任务管理', module: 'scheduler' },
  { code: PERMISSIONS.CUSTOM_FIELD_MANAGE, name: '自定义字段管理', module: 'customfield' },
  { code: PERMISSIONS.BACKUP_MANAGE, name: '数据备份与恢复', module: 'backup' },
  { code: PERMISSIONS.INTEGRATION_MANAGE, name: '第三方集成配置', module: 'integration' },
  { code: PERMISSIONS.AUTOMATION_VIEW, name: '自动化中心查看', module: 'automation' },
  { code: PERMISSIONS.AUTOMATION_MANAGE, name: '自动化规则管理', module: 'automation' },
];

for (const [code, name] of [
  ['contract', '合同'],
  ['project', '项目'],
  ['budget', '预算'],
  ['quality', '质量检验'],
  ['asset', '固定资产'],
  ['hr', '人力资源'],
  ['manufacturing', '制造'],
  ['retail', '零售'],
  ['ecommerce', '电商'],
  ['crm', '客户关系'],
  ['saas', 'SaaS 运营'],
  ['plugin', '行业插件中心'],
] as const) {
  PERMISSION_DEFS.push(
    { code: `${code}:view`, name: `${name}查看`, module: code },
    { code: `${code}:manage`, name: `${name}管理`, module: code },
  );
}

async function ensurePermissions(): Promise<void> {
  for (const p of PERMISSION_DEFS) {
    await db
      .insert(permission)
      .values({ permissionCode: p.code, permissionName: p.name, moduleCode: p.module })
      .onConflictDoUpdate({
        target: permission.permissionCode,
        set: { permissionName: p.name, moduleCode: p.module },
      });
  }
}

async function main(): Promise<void> {
  await db.execute(sql`set row_security = off`);

  const [existingAdmin] = await db.select().from(userAccount).where(eq(userAccount.loginName, 'admin')).limit(1);
  const adminPassword = process.env.NEXUS_ADMIN_PASSWORD ?? DEMO_PASSWORD;
  if (!existingAdmin && process.env.NODE_ENV === 'production'
    && (!process.env.NEXUS_ADMIN_PASSWORD || adminPassword === DEMO_PASSWORD)) {
    throw new Error('生产环境创建管理员须设置非演示默认值的 NEXUS_ADMIN_PASSWORD');
  }
  if (!existingAdmin && (adminPassword.length < 8 || adminPassword.length > 128)) {
    throw new Error('NEXUS_ADMIN_PASSWORD 长度须为 8–128 位');
  }

  await ensurePermissions();
  const allPermissions = await db.select().from(permission);

  let [tenantRow] = await db.select().from(tenant).where(eq(tenant.tenantCode, 'DEMO')).limit(1);
  if (!tenantRow) {
    [tenantRow] = await db.insert(tenant).values({ tenantCode: 'DEMO', tenantName: '示例集团' }).returning();
    const [le] = await db
      .insert(legalEntity)
      .values({ tenantId: tenantRow.id, entityCode: 'DEMO01', entityName: '示例科技有限公司', baseCurrency: 'CNY' })
      .returning();
    await db.insert(orgUnit).values({
      tenantId: tenantRow.id,
      legalEntityId: le.id,
      orgCode: 'HQ',
      orgName: '总部',
      orgType: 'HQ',
    });
    console.log('[seed] created demo tenant / legal entity / org unit');
  }

  let [adminRole] = await db
    .select()
    .from(role)
    .where(and(eq(role.tenantId, tenantRow.id), eq(role.roleCode, 'ADMIN')))
    .limit(1);
  if (!adminRole) {
    [adminRole] = await db
      .insert(role)
      .values({ tenantId: tenantRow.id, roleCode: 'ADMIN', roleName: '系统管理员', isSystem: true })
      .returning();
    console.log('[seed] created ADMIN role');
  }

  await db
    .insert(rolePermission)
    .values(allPermissions.map((p) => ({ tenantId: tenantRow.id, roleId: adminRole!.id, permissionId: p.id })))
    .onConflictDoNothing();

  let admin = existingAdmin;
  if (!admin) {
    const passwordHash = await argon2.hash(adminPassword, { type: argon2.argon2id });
    [admin] = await db
      .insert(userAccount)
      .values({ loginName: 'admin', displayName: '系统管理员', email: 'admin@example.com', passwordHash })
      .returning();
    console.log(`[seed] created admin user${adminPassword === DEMO_PASSWORD ? '' : ' (NEXUS_ADMIN_PASSWORD)'}`);
  }

  const [firstEntity] = await db
    .select({ id: legalEntity.id })
    .from(legalEntity)
    .where(and(eq(legalEntity.tenantId, tenantRow.id), eq(legalEntity.status, 'ACTIVE')))
    .orderBy(legalEntity.entityCode)
    .limit(1);

  await db
    .insert(userTenantMembership)
    .values({ tenantId: tenantRow.id, userId: admin.id, defaultLegalEntityId: firstEntity?.id ?? null })
    .onConflictDoNothing();

  await db
    .update(userTenantMembership)
    .set({ defaultLegalEntityId: firstEntity.id })
    .where(and(
      eq(userTenantMembership.tenantId, tenantRow.id),
      eq(userTenantMembership.userId, admin.id),
      sql`${userTenantMembership.defaultLegalEntityId} is null`,
      firstEntity ? sql`true` : sql`false`,
    ));

  await db
    .insert(userRole)
    .values({ tenantId: tenantRow.id, userId: admin.id, roleId: adminRole!.id })
    .onConflictDoNothing();

  console.log('[seed] tenant, permissions and administrator ready');
  process.exit(0);
}

main().catch((err) => {
  console.error('[seed] failed:', err);
  process.exit(1);
});

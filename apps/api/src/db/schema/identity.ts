import { pgTable, uniqueIndex, primaryKey, varchar, uuid, timestamp, boolean, integer, jsonb } from 'drizzle-orm/pg-core';
import { v7 as uuidv7 } from 'uuid';
import { tenant, legalEntity, orgUnit } from './tenant';

export const userAccount = pgTable(
  'user_account',
  {
    id: uuid('id').primaryKey().$defaultFn(() => uuidv7()),
    loginName: varchar('login_name', { length: 64 }).notNull(),
    email: varchar('email', { length: 200 }),
    notifyEmail: varchar('notify_email', { length: 200 }),
    phone: varchar('phone', { length: 32 }),
    displayName: varchar('display_name', { length: 100 }).notNull(),
    passwordHash: varchar('password_hash', { length: 255 }).notNull(),
    mfaEnabled: boolean('mfa_enabled').notNull().default(false),
    mfaSecret: varchar('mfa_secret', { length: 64 }),
    mfaEnabledAt: timestamp('mfa_enabled_at', { withTimezone: true }),
    accountStatus: varchar('account_status', { length: 30 }).notNull().default('ACTIVE'),
    failedLoginAttempts: integer('failed_login_attempts').notNull().default(0),
    lockedUntil: timestamp('locked_until', { withTimezone: true }),
    mustChangePassword: boolean('must_change_password').notNull().default(false),
    lastLoginAt: timestamp('last_login_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('uk_user_login_name').on(t.loginName)],
);

export const userTenantMembership = pgTable(
  'user_tenant_membership',
  {
    id: uuid('id').primaryKey().$defaultFn(() => uuidv7()),
    tenantId: uuid('tenant_id').notNull().references(() => tenant.id),
    userId: uuid('user_id').notNull().references(() => userAccount.id),
    membershipStatus: varchar('membership_status', { length: 30 }).notNull().default('ACTIVE'),
    defaultLegalEntityId: uuid('default_legal_entity_id').references(() => legalEntity.id),
    orgUnitId: uuid('org_unit_id').references(() => orgUnit.id),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('uk_membership').on(t.tenantId, t.userId)],
);

/** 用户可访问的账套（法人）授权；与 defaultLegalEntityId 共同构成可选账套集合。 */
export const userLegalEntityGrant = pgTable(
  'user_legal_entity_grant',
  {
    id: uuid('id').primaryKey().$defaultFn(() => uuidv7()),
    tenantId: uuid('tenant_id').notNull().references(() => tenant.id),
    userId: uuid('user_id').notNull().references(() => userAccount.id),
    legalEntityId: uuid('legal_entity_id').notNull().references(() => legalEntity.id),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('uk_user_legal_entity_grant').on(t.tenantId, t.userId, t.legalEntityId)],
);

export const role = pgTable(
  'role',
  {
    id: uuid('id').primaryKey().$defaultFn(() => uuidv7()),
    tenantId: uuid('tenant_id').notNull().references(() => tenant.id),
    roleCode: varchar('role_code', { length: 50 }).notNull(),
    roleName: varchar('role_name', { length: 100 }).notNull(),
    scopeType: varchar('scope_type', { length: 30 }).notNull().default('ALL'),
    scopeConfig: jsonb('scope_config').$type<{ legalEntityIds?: string[]; orgUnitIds?: string[] }>(),
    isSystem: boolean('is_system').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('uk_role_code').on(t.tenantId, t.roleCode)],
);

export const permission = pgTable(
  'permission',
  {
    id: uuid('id').primaryKey().$defaultFn(() => uuidv7()),
    permissionCode: varchar('permission_code', { length: 100 }).notNull(),
    permissionName: varchar('permission_name', { length: 100 }).notNull(),
    moduleCode: varchar('module_code', { length: 50 }).notNull(),
  },
  (t) => [uniqueIndex('uk_permission_code').on(t.permissionCode)],
);

export const rolePermission = pgTable(
  'role_permission',
  {
    tenantId: uuid('tenant_id').notNull().references(() => tenant.id),
    roleId: uuid('role_id').notNull().references(() => role.id),
    permissionId: uuid('permission_id').notNull().references(() => permission.id),
  },
  (t) => [primaryKey({ columns: [t.roleId, t.permissionId] })],
);

export const userRole = pgTable(
  'user_role',
  {
    id: uuid('id').primaryKey().$defaultFn(() => uuidv7()),
    tenantId: uuid('tenant_id').notNull().references(() => tenant.id),
    userId: uuid('user_id').notNull().references(() => userAccount.id),
    roleId: uuid('role_id').notNull().references(() => role.id),
    validFrom: timestamp('valid_from', { withTimezone: true }).notNull().defaultNow(),
    validTo: timestamp('valid_to', { withTimezone: true }),
  },
  (t) => [uniqueIndex('uk_user_role').on(t.tenantId, t.userId, t.roleId)],
);

/** 管理员为单个用户定制的侧边栏入口；entries 为 null 表示按权限默认显示。 */
export const userNavConfig = pgTable(
  'user_nav_config',
  {
    tenantId: uuid('tenant_id').notNull().references(() => tenant.id),
    userId: uuid('user_id').notNull().references(() => userAccount.id),
    entries: jsonb('entries').$type<string[] | null>(),
    updatedBy: uuid('updated_by').references(() => userAccount.id),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.tenantId, t.userId] })],
);

/** 管理员按角色定制的侧边栏入口；用户个人定制优先于角色定制，两者均受权限交集约束。 */
export const roleNavConfig = pgTable(
  'role_nav_config',
  {
    tenantId: uuid('tenant_id').notNull().references(() => tenant.id),
    roleId: uuid('role_id').notNull().references(() => role.id, { onDelete: 'cascade' }),
    entries: jsonb('entries').$type<string[]>().notNull(),
    updatedBy: uuid('updated_by').references(() => userAccount.id),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.tenantId, t.roleId] })],
);

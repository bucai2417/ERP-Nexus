import { createHash } from 'node:crypto';
import { and, eq, gt, inArray, isNull, lte, or, sql } from 'drizzle-orm';
import { PERMISSIONS, effectiveNavEntries } from '@nexus/shared';
import type { Database } from '../../db/client';
import { legalEntity, permission, role, roleNavConfig, rolePermission, tenant, userAccount, userLegalEntityGrant, userNavConfig, userRole, userTenantMembership } from '../../db/schema';

/** 系统管理员角色码：拥有源码定义的全部权限，不依赖 permission / role_permission 表同步。 */
export const ADMIN_ROLE_CODE = 'ADMIN';
const ALL_PERMISSION_CODES: string[] = [...new Set(Object.values(PERMISSIONS))];

export async function resolvePermissions(tx: Database, tenantId: string, userId: string) {
  const m = userTenantMembership;
  const now = sql`current_timestamp`;
  const rows = await tx
    .select({
      code: permission.permissionCode,
      role: role.roleCode,
      roleId: role.id,
      scope: role.scopeType,
      displayName: userAccount.displayName,
      legalEntityId: m.defaultLegalEntityId,
      orgUnitId: m.orgUnitId,
      mustChangePassword: userAccount.mustChangePassword,
      passwordHash: userAccount.passwordHash,
    })
    .from(m)
    .innerJoin(userAccount, and(eq(userAccount.id, m.userId), eq(userAccount.accountStatus, 'ACTIVE')))
    .innerJoin(tenant, and(eq(tenant.id, m.tenantId), eq(tenant.status, 'ACTIVE')))
    .leftJoin(
      userRole,
      and(
        eq(userRole.tenantId, tenantId),
        eq(userRole.userId, userId),
        lte(userRole.validFrom, now),
        or(isNull(userRole.validTo), gt(userRole.validTo, now)),
      ),
    )
    .leftJoin(role, and(eq(role.tenantId, tenantId), eq(role.id, userRole.roleId)))
    .leftJoin(rolePermission, and(eq(rolePermission.tenantId, tenantId), eq(rolePermission.roleId, role.id)))
    .leftJoin(permission, eq(rolePermission.permissionId, permission.id))
    .where(and(eq(m.tenantId, tenantId), eq(m.userId, userId), eq(m.membershipStatus, 'ACTIVE')));
  if (!rows.length) return null;
  const roles = [...new Set(rows.flatMap((r) => (r.role ? [r.role] : [])))];
  const isAdmin = roles.includes(ADMIN_ROLE_CODE);
  let permissions = [...new Set(rows.flatMap((r) => (r.code ? [r.code] : [])))];
  if (isAdmin) {
    const all = await tx.select({ code: permission.permissionCode }).from(permission);
    permissions = [...new Set([...permissions, ...all.map((p) => p.code), ...ALL_PERMISSION_CODES])];
  }
  const roleIds = [...new Set(rows.flatMap((r) => (r.roleId ? [r.roleId] : [])))];
  const [userNavRow, roleNavRows] = await Promise.all([
    tx
      .select({ entries: userNavConfig.entries })
      .from(userNavConfig)
      .where(and(eq(userNavConfig.tenantId, tenantId), eq(userNavConfig.userId, userId)))
      .limit(1)
      .then((list) => list[0]),
    roleIds.length
      ? tx
          .select({ entries: roleNavConfig.entries })
          .from(roleNavConfig)
          .where(and(eq(roleNavConfig.tenantId, tenantId), inArray(roleNavConfig.roleId, roleIds)))
      : Promise.resolve([]),
  ]);
  const roleEntries = roleNavRows.length
    ? [...new Set(roleNavRows.flatMap((r) => r.entries ?? []))]
    : null;
  const effectiveEntries = userNavRow?.entries
    ? [...new Set(userNavRow.entries)]
    : roleEntries;
  return {
    permissions,
    roles,
    navEntries: effectiveEntries ? effectiveNavEntries(permissions, effectiveEntries) : null,
    displayName: rows[0].displayName,
    legalEntityId: rows[0].legalEntityId,
    orgUnitId: rows[0].orgUnitId,
    mustChangePassword: rows[0].mustChangePassword,
    credentialVersion: createHash('sha256').update(rows[0].passwordHash).digest('hex'),
  };
}

/**
 * 用户当前可访问的具名法人账套（不含共享账套 null，共享账套对所有用户开放）。
 * 默认法人（若 ACTIVE）与显式授权（user_legal_entity_grant 且法人 ACTIVE）取并集，实时查库使撤销授权立即生效。
 */
export async function resolveAccessibleLegalEntities(tx: Database, tenantId: string, userId: string, knownRoles?: readonly string[]) {
  const [membership] = await tx
    .select({ defaultLegalEntityId: userTenantMembership.defaultLegalEntityId })
    .from(userTenantMembership)
    .where(and(eq(userTenantMembership.tenantId, tenantId), eq(userTenantMembership.userId, userId), eq(userTenantMembership.membershipStatus, 'ACTIVE')))
    .limit(1);
  if (!membership) return null;
  const isAdminAccess = knownRoles
    ? knownRoles.includes(ADMIN_ROLE_CODE)
    : (await tx
      .select({ id: role.id })
      .from(userRole)
      .innerJoin(role, and(eq(role.tenantId, tenantId), eq(role.id, userRole.roleId), eq(role.roleCode, ADMIN_ROLE_CODE)))
      .where(and(
        eq(userRole.tenantId, tenantId),
        eq(userRole.userId, userId),
        lte(userRole.validFrom, sql`current_timestamp`),
        or(isNull(userRole.validTo), gt(userRole.validTo, sql`current_timestamp`)),
      ))
      .limit(1)).length > 0;
  if (isAdminAccess) {
    const allActive = await tx
      .select({ id: legalEntity.id, entityCode: legalEntity.entityCode, entityName: legalEntity.entityName, baseCurrency: legalEntity.baseCurrency })
      .from(legalEntity)
      .where(and(eq(legalEntity.tenantId, tenantId), eq(legalEntity.status, 'ACTIVE')))
      .orderBy(legalEntity.entityCode);
    return { defaultEntityId: membership.defaultLegalEntityId, items: allActive, ids: allActive.map((i) => i.id) };
  }
  const [grants, defaults] = await Promise.all([
    tx
      .select({ id: legalEntity.id, entityCode: legalEntity.entityCode, entityName: legalEntity.entityName, baseCurrency: legalEntity.baseCurrency })
      .from(userLegalEntityGrant)
      .innerJoin(legalEntity, and(eq(legalEntity.id, userLegalEntityGrant.legalEntityId), eq(legalEntity.tenantId, tenantId), eq(legalEntity.status, 'ACTIVE')))
      .where(and(eq(userLegalEntityGrant.tenantId, tenantId), eq(userLegalEntityGrant.userId, userId))),
    membership.defaultLegalEntityId
      ? tx
          .select({ id: legalEntity.id, entityCode: legalEntity.entityCode, entityName: legalEntity.entityName, baseCurrency: legalEntity.baseCurrency })
          .from(legalEntity)
          .where(and(eq(legalEntity.tenantId, tenantId), eq(legalEntity.id, membership.defaultLegalEntityId), eq(legalEntity.status, 'ACTIVE')))
          .limit(1)
      : Promise.resolve([]),
  ]);
  const map = new Map<string, { id: string; entityCode: string; entityName: string; baseCurrency: string }>();
  for (const row of [...defaults, ...grants]) map.set(row.id, row);
  const items = [...map.values()].sort((a, b) => a.entityCode.localeCompare(b.entityCode));
  const defaultEntityId = defaults[0]?.id ?? null;
  return { defaultEntityId, items, ids: items.map((i) => i.id) };
}

/** 单次事务内合并权限与法人账套快照，复用已解析角色以避免重复 JOIN 查询。 */
export async function resolveAccessSnapshot(tx: Database, tenantId: string, userId: string) {
  const access = await resolvePermissions(tx, tenantId, userId);
  const books = access ? await resolveAccessibleLegalEntities(tx, tenantId, userId, access.roles) : null;
  return { access, books };
}

/** 校验会话当前账套是否仍被允许：共享账套（null）开放，具名法人必须在实时授权集合内。 */
export function isSessionLegalEntityAllowed(
  access: { defaultEntityId: string | null; ids: string[] } | null,
  legalEntityId: string | null,
): boolean {
  if (!access) return false;
  return legalEntityId === null || access.ids.includes(legalEntityId);
}

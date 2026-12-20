import { createHash } from 'node:crypto';
import { and, eq, gt, isNull, lte, or, sql } from 'drizzle-orm';
import type { Database } from '../../db/client';
import { permission, role, rolePermission, tenant, userAccount, userRole, userTenantMembership } from '../../db/schema';

/** 系统管理员角色码：拥有全部权限，不依赖 role_permission 显式授权。 */
export const ADMIN_ROLE_CODE = 'ADMIN';

export async function resolvePermissions(tx: Database, tenantId: string, userId: string) {
  const m = userTenantMembership;
  const now = sql`current_timestamp`;
  const rows = await tx
    .select({
      code: permission.permissionCode,
      role: role.roleCode,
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
    permissions = [...new Set([...permissions, ...all.map((p) => p.code)])];
  }
  return {
    permissions,
    roles,
    displayName: rows[0].displayName,
    legalEntityId: rows[0].legalEntityId,
    orgUnitId: rows[0].orgUnitId,
    mustChangePassword: rows[0].mustChangePassword,
    credentialVersion: createHash('sha256').update(rows[0].passwordHash).digest('hex'),
  };
}

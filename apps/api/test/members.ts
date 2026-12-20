import { randomUUID } from 'node:crypto';
import { PERMISSIONS } from '@nexus/shared';
import type { Database } from '../src/db/client';
import { permission, role, rolePermission, userAccount, userRole, userTenantMembership } from '../src/db/schema';

export async function addMembers(db: Database, tenantId: string, ids: string[], codes: string[] = [
  PERMISSIONS.WORKFLOW_TASK_APPROVE, PERMISSIONS.SALES_ORDER_APPROVE, PERMISSIONS.PURCHASE_ORDER_APPROVE,
]) {
  await db.insert(userAccount).values(ids.map(id => ({ id, loginName: id, displayName: id, passwordHash: 'disabled-test-login' })));
  await db.insert(userTenantMembership).values(ids.map(userId => ({ userId, tenantId })));
  if (!codes.length) return;
  const [r] = await db.insert(role).values({ tenantId, roleCode: randomUUID(), roleName: '测试角色' }).returning();
  await db.insert(permission).values(codes.map(code => ({ permissionCode: code, permissionName: code, moduleCode: 'test' }))).onConflictDoNothing();
  const permissions = (await db.select().from(permission)).filter(p => codes.includes(p.permissionCode));
  await db.insert(rolePermission).values(permissions.map(p => ({ tenantId, roleId: r.id, permissionId: p.id })));
  await db.insert(userRole).values(ids.map(userId => ({ userId, tenantId, roleId: r.id })));
  return r.id;
}

/** 给已存在的成员追加一个带指定权限的角色（不重复创建账号）。 */
export async function grantRole(db: Database, tenantId: string, userIds: string[], codes: string[]) {
  const [r] = await db.insert(role).values({ tenantId, roleCode: randomUUID(), roleName: '追加测试角色' }).returning();
  await db.insert(permission).values(codes.map(code => ({ permissionCode: code, permissionName: code, moduleCode: 'test' }))).onConflictDoNothing();
  const permissions = (await db.select().from(permission)).filter(p => codes.includes(p.permissionCode));
  await db.insert(rolePermission).values(permissions.map(p => ({ tenantId, roleId: r.id, permissionId: p.id })));
  await db.insert(userRole).values(userIds.map(userId => ({ userId, tenantId, roleId: r.id })));
  return r.id;
}

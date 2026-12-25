import { and, eq, gt, isNull, lte, or, sql, type SQL } from 'drizzle-orm';
import type { Database } from '../db/client';
import { orgUnit, role, userRole, userTenantMembership } from '../db/schema';
import { ADMIN_ROLE_CODE } from '../modules/identity/access';

export type DataScope =
  | { kind: 'ALL' }
  | { kind: 'RESTRICTED'; userId: string; orgUnitIds: string[] };

/** 组织单元下级闭包（含自身），单条递归 CTE，避免逐层查询。 */
async function orgUnitClosure(tx: Database, tenantId: string, rootIds: string[]): Promise<string[]> {
  if (!rootIds.length) return [];
  const result = await tx.execute(sql`
    with recursive tree as (
      select id from org_unit where tenant_id = ${tenantId} and id in (${sql.join(rootIds.map((id) => sql`${id}`), sql`, `)})
      union
      select child.id from org_unit child join tree on child.parent_id = tree.id
      where child.tenant_id = ${tenantId}
    )
    select id from tree
  `);
  const rows = result as unknown as { rows?: { id: string }[] } | { id: string }[];
  const list = Array.isArray(rows) ? rows : (rows.rows ?? []);
  return list.map((r) => r.id);
}

/**
 * 解析用户的数据范围：ADMIN 或任一有效角色 scopeType=ALL → 全集团；
 * 否则合并 SELF / DEPT / DEPT_AND_SUB（按用户所属部门及其下级闭包）。
 * 用户无部门时 DEPT 类范围退化为仅本人。
 */
export async function resolveDataScope(
  tx: Database,
  tenantId: string,
  userId: string,
  orgUnitId: string | null,
): Promise<DataScope> {
  const now = sql`current_timestamp`;
  const grants = await tx
    .select({ roleCode: role.roleCode, scopeType: role.scopeType, scopeConfig: role.scopeConfig })
    .from(userRole)
    .innerJoin(role, and(eq(role.id, userRole.roleId), eq(role.tenantId, tenantId)))
    .where(
      and(
        eq(userRole.tenantId, tenantId),
        eq(userRole.userId, userId),
        lte(userRole.validFrom, now),
        or(isNull(userRole.validTo), gt(userRole.validTo, now)),
      ),
    );
  if (grants.some((g) => g.roleCode === ADMIN_ROLE_CODE || g.scopeType === 'ALL')) return { kind: 'ALL' };
  const scopes = new Set(grants.map((g) => g.scopeType));
  if (!scopes.size) return { kind: 'RESTRICTED', userId, orgUnitIds: [] };
  const roots = new Set<string>();
  for (const grant of grants) {
    if (grant.scopeType === 'CUSTOM') {
      for (const id of grant.scopeConfig?.orgUnitIds ?? []) roots.add(id);
    }
  }
  if (!scopes.has('SELF') || scopes.has('DEPT') || scopes.has('DEPT_AND_SUB')) {
    if (orgUnitId) {
      if (scopes.has('DEPT')) {
        const [unit] = await tx
          .select({ id: orgUnit.id })
          .from(orgUnit)
          .where(and(eq(orgUnit.tenantId, tenantId), eq(orgUnit.id, orgUnitId)))
          .limit(1);
        if (unit) roots.add(unit.id);
      } else {
        for (const id of await orgUnitClosure(tx, tenantId, [orgUnitId])) roots.add(id);
      }
    }
  }
  return { kind: 'RESTRICTED', userId, orgUnitIds: [...roots] };
}

/**
 * 列表查询的“创建人/归属人”数据范围条件。
 * ALL → undefined（不加条件）；RESTRICTED → 本人 OR 授权部门在职成员。
 */
export function createdByScopeCondition(
  column: unknown,
  tenantId: string,
  scope: DataScope,
): SQL | undefined {
  if (scope.kind === 'ALL') return undefined;
  const col = column as Parameters<typeof eq>[0];
  const self = eq(col, scope.userId);
  if (!scope.orgUnitIds.length) return self;
  const memberIds = sql`(select m.user_id from user_tenant_membership m
    where m.tenant_id = ${tenantId} and m.membership_status = 'ACTIVE'
    and m.org_unit_id in (${sql.join(scope.orgUnitIds.map((id) => sql`${id}`), sql`, `)}))`;
  return or(self, sql`${col} in ${memberIds}`) as SQL;
}

/** 详情接口的数据范围校验辅助：查询行所属人员的部门后判断是否越权。 */
export async function canAccessOwner(
  tx: Database,
  tenantId: string,
  scope: DataScope,
  ownerId: string | null,
): Promise<boolean> {
  if (scope.kind === 'ALL') return true;
  if (!ownerId) return false;
  if (ownerId === scope.userId) return true;
  if (!scope.orgUnitIds.length) return false;
  const [row] = await tx
    .select({ orgUnitId: userTenantMembership.orgUnitId })
    .from(userTenantMembership)
    .where(
      and(
        eq(userTenantMembership.tenantId, tenantId),
        eq(userTenantMembership.userId, ownerId),
        eq(userTenantMembership.membershipStatus, 'ACTIVE'),
      ),
    )
    .limit(1);
  return Boolean(row?.orgUnitId && scope.orgUnitIds.includes(row.orgUnitId));
}

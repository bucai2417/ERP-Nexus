import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { and, eq, ilike, inArray, or, sql } from 'drizzle-orm';
import type { RoleCreateInput, RoleNavUpdateInput, RolePermissionsUpdateInput, RoleUpdateInput, UserCreateInput, UserNavUpdateInput, UserResetPasswordInput, UserUpdateInput } from '@nexus/shared';
import { ERROR_CODES, NAV_ENTRIES, NAV_GROUPS, NAV_SUBMENUS, defaultAllowedNavEntries, effectiveNavEntries } from '@nexus/shared';
import * as argon2 from 'argon2';
import { v7 as uuidv7 } from 'uuid';
import type { PageQuery, Paged } from '../../common/pagination';
import { DEFAULT_ADMIN_PASSWORD } from '../../common/default-admin';
import { isUniqueViolation } from '../../common/zod';
import type { Database } from '../../db/client';
import { legalEntity, orgUnit, permission, role, roleNavConfig, rolePermission, userAccount, userLegalEntityGrant, userNavConfig, userRole, userTenantMembership } from '../../db/schema';
import { resolvePermissions } from './access';
import { withTenant } from '../../db/tenant-tx';
import { AuditService } from '../platform/audit.service';
import { DATABASE } from '../platform/database.token';
import type { RequestMeta } from '../organization/organization.service';
import { t, tOr } from '../../common/i18n';

export interface UserListItem {
  id: string;
  loginName: string;
  displayName: string;
  email: string | null;
  accountStatus: string;
  lastLoginAt: Date | null;
  orgUnitId: string | null;
  orgUnitName: string | null;
  defaultLegalEntityId: string | null;
  defaultLegalEntityName: string | null;
  legalEntityIds: string[];
  roles: { id: string; code: string; name: string }[];
}

function groupKeyOf(key: string): string {
  return NAV_GROUPS.find((group) => group.entries.some((entry) => entry.key === key))?.key ?? '';
}

export interface RoleListItem {
  id: string;
  roleCode: string;
  roleName: string;
  scopeType: string;
  isSystem: boolean;
  permissionCount: number;
  userCount: number;
}

@Injectable()
export class IdentityAdminService {
  constructor(
    @Inject(DATABASE) private readonly database: Database,
    private readonly audit: AuditService,
  ) {}

  async listUsers(tenantId: string, query: PageQuery): Promise<Paged<UserListItem>> {
    return withTenant(this.database, tenantId, async (tx) => {
      const base = and(
        eq(userTenantMembership.tenantId, tenantId),
        query.keyword
          ? or(
              ilike(userAccount.loginName, `%${query.keyword}%`),
              ilike(userAccount.displayName, `%${query.keyword}%`),
            )
          : undefined,
      );

      const [countRow] = await tx
        .select({ count: sql<number>`count(*)::int` })
        .from(userAccount)
        .innerJoin(userTenantMembership, eq(userTenantMembership.userId, userAccount.id))
        .where(base);

      const rows = await tx
        .select({
          id: userAccount.id,
          loginName: userAccount.loginName,
          displayName: userAccount.displayName,
          email: userAccount.email,
          accountStatus: userAccount.accountStatus,
          lastLoginAt: userAccount.lastLoginAt,
          orgUnitId: userTenantMembership.orgUnitId,
          orgUnitName: orgUnit.orgName,
          defaultLegalEntityId: userTenantMembership.defaultLegalEntityId,
          defaultLegalEntityName: legalEntity.entityName,
        })
        .from(userAccount)
        .innerJoin(userTenantMembership, eq(userTenantMembership.userId, userAccount.id))
        .leftJoin(orgUnit, and(eq(orgUnit.tenantId, tenantId), eq(orgUnit.id, userTenantMembership.orgUnitId)))
        .leftJoin(legalEntity, and(eq(legalEntity.tenantId, tenantId), eq(legalEntity.id, userTenantMembership.defaultLegalEntityId)))
        .where(base)
        .orderBy(userAccount.loginName)
        .limit(query.size)
        .offset((query.page - 1) * query.size);

      const ids = rows.map((r) => r.id);
      const roleRows =
        ids.length > 0
          ? await tx
              .select({
                userId: userRole.userId,
                id: role.id,
                code: role.roleCode,
                name: role.roleName,
              })
              .from(userRole)
              .innerJoin(role, eq(userRole.roleId, role.id))
              .where(and(eq(userRole.tenantId, tenantId), inArray(userRole.userId, ids)))
          : [];

      const roleMap = new Map<string, { id: string; code: string; name: string }[]>();
      for (const r of roleRows) {
        const list = roleMap.get(r.userId) ?? [];
        list.push({ id: r.id, code: r.code, name: r.name });
        roleMap.set(r.userId, list);
      }

      const grantRows = ids.length > 0
        ? await tx
            .select({ userId: userLegalEntityGrant.userId, legalEntityId: userLegalEntityGrant.legalEntityId })
            .from(userLegalEntityGrant)
            .where(and(eq(userLegalEntityGrant.tenantId, tenantId), inArray(userLegalEntityGrant.userId, ids)))
        : [];
      const grantMap = new Map<string, string[]>();
      for (const g of grantRows) {
        const list = grantMap.get(g.userId) ?? [];
        list.push(g.legalEntityId);
        grantMap.set(g.userId, list);
      }
      const items: UserListItem[] = rows.map((r) => ({
        ...r,
        legalEntityIds: [...new Set([
          ...(r.defaultLegalEntityId ? [r.defaultLegalEntityId] : []),
          ...(grantMap.get(r.id) ?? []),
        ])],
        roles: roleMap.get(r.id) ?? [],
      }));
      return { items, total: countRow?.count ?? 0, page: query.page, size: query.size };
    });
  }

  async createUser(
    tenantId: string,
    actorId: string,
    input: UserCreateInput,
    meta: RequestMeta,
  ): Promise<{ id: string; loginName: string }> {
    const existing = await this.database
      .select({ id: userAccount.id })
      .from(userAccount)
      .where(eq(userAccount.loginName, input.loginName))
      .limit(1);
    if (existing.length > 0) {
      throw new ConflictException({ code: ERROR_CODES.CONFLICT_DUPLICATE, message: t('err.the-login-name-already-exists') });
    }

    await this.assertRolesInTenant(tenantId, input.roleIds);
    if (input.orgUnitId) await this.assertOrgUnitInTenant(tenantId, input.orgUnitId);
    const legalEntityIds = [...new Set([
      ...(input.legalEntityIds ?? []),
      ...(input.defaultLegalEntityId ? [input.defaultLegalEntityId] : []),
    ])];
    await this.assertLegalEntitiesInTenant(tenantId, [...legalEntityIds, ...(input.defaultLegalEntityId ? [input.defaultLegalEntityId] : [])]);
    const passwordHash = await argon2.hash(input.password, { type: argon2.argon2id });

    try {
      return await withTenant(this.database, tenantId, async (tx) => {
        const [created] = await tx
          .insert(userAccount)
          .values({
            loginName: input.loginName,
            displayName: input.displayName,
            email: input.email || null,
            passwordHash,
          })
          .returning({ id: userAccount.id, loginName: userAccount.loginName });

        await tx.insert(userTenantMembership).values({
          tenantId, userId: created.id, orgUnitId: input.orgUnitId ?? null, defaultLegalEntityId: input.defaultLegalEntityId ?? null,
        });
        if (legalEntityIds.length > 0) {
          await tx.insert(userLegalEntityGrant).values(
            legalEntityIds.map((legalEntityId) => ({ tenantId, userId: created.id, legalEntityId })),
          );
        }

        if (input.roleIds.length > 0) {
          await tx.insert(userRole).values(
            input.roleIds.map((roleId) => ({ tenantId, userId: created.id, roleId })),
          );
        }

        await this.audit.record(tx, {
          tenantId,
          userId: actorId,
          action: 'identity.user.create',
          resourceType: 'user_account',
          resourceId: created.id,
          payload: { loginName: input.loginName, displayName: input.displayName, roleIds: input.roleIds, orgUnitId: input.orgUnitId ?? null, legalEntityIds, defaultLegalEntityId: input.defaultLegalEntityId ?? null },
          ...meta,
        });
        return created;
      });
    } catch (err) {
      if (isUniqueViolation(err)) {
        throw new ConflictException({ code: ERROR_CODES.CONFLICT_DUPLICATE, message: t('err.the-login-name-already-exists') });
      }
      throw err;
    }
  }

  async updateUser(
    tenantId: string,
    actorId: string,
    targetId: string,
    input: UserUpdateInput,
    meta: RequestMeta,
  ): Promise<{ ok: true }> {
    await this.assertUserInTenant(tenantId, targetId);

    if (input.accountStatus === 'DISABLED' && targetId === actorId) {
      throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message: t('err.you-cannot-disable-the-account-you-are-signed-') });
    }
    if (input.roleIds && targetId === actorId) {
      throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message: t('err.you-cannot-change-the-role-of-the-account-you-') });
    }
    if (input.roleIds) {
      await this.assertRolesInTenant(tenantId, input.roleIds);
    }
    if (input.orgUnitId) {
      await this.assertOrgUnitInTenant(tenantId, input.orgUnitId);
    }
    await this.assertLegalEntitiesInTenant(tenantId, input.legalEntityIds);
    await this.assertLegalEntitiesInTenant(tenantId, input.defaultLegalEntityId ? [input.defaultLegalEntityId] : undefined);

    await withTenant(this.database, tenantId, async (tx) => {
      if (input.accountStatus === 'DISABLED' || input.roleIds !== undefined) {
        await this.assertNotLastAdmin(tx, tenantId, targetId, input);
      }
      if (input.displayName !== undefined || input.accountStatus !== undefined) {
        await tx
          .update(userAccount)
          .set({
            ...(input.displayName !== undefined ? { displayName: input.displayName } : {}),
            ...(input.accountStatus !== undefined ? { accountStatus: input.accountStatus } : {}),
            updatedAt: new Date(),
          })
          .where(eq(userAccount.id, targetId));
      }
      if (input.orgUnitId !== undefined || input.defaultLegalEntityId !== undefined) {
        await tx
          .update(userTenantMembership)
          .set({
            ...(input.orgUnitId !== undefined ? { orgUnitId: input.orgUnitId } : {}),
            ...(input.defaultLegalEntityId !== undefined ? { defaultLegalEntityId: input.defaultLegalEntityId } : {}),
          })
          .where(and(eq(userTenantMembership.tenantId, tenantId), eq(userTenantMembership.userId, targetId)));
      }
      if (input.legalEntityIds !== undefined) {
        const merged = [...new Set([
          ...input.legalEntityIds,
          ...(input.defaultLegalEntityId ? [input.defaultLegalEntityId] : []),
        ])];
        await tx.delete(userLegalEntityGrant)
          .where(and(eq(userLegalEntityGrant.tenantId, tenantId), eq(userLegalEntityGrant.userId, targetId)));
        if (merged.length > 0) {
          await tx.insert(userLegalEntityGrant).values(
            merged.map((legalEntityId) => ({ tenantId, userId: targetId, legalEntityId })),
          );
        }
      }
      if (input.roleIds) {
        await tx
          .delete(userRole)
          .where(and(eq(userRole.tenantId, tenantId), eq(userRole.userId, targetId)));
        if (input.roleIds.length > 0) {
          await tx
            .insert(userRole)
            .values(input.roleIds.map((roleId) => ({ tenantId, userId: targetId, roleId })));
        }
      }
      await this.audit.record(tx, {
        tenantId,
        userId: actorId,
        action: 'identity.user.update',
        resourceType: 'user_account',
        resourceId: targetId,
        payload: { ...input },
        ...meta,
      });
    });
    return { ok: true };
  }

  async resetUserPassword(
    tenantId: string,
    actorId: string,
    targetId: string,
    input: UserResetPasswordInput,
    meta: RequestMeta,
  ): Promise<{ ok: true }> {
    if (targetId === actorId) {
      throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message: t('err.resetOwnPasswordNotAllowed') });
    }
    if (input.newPassword === DEFAULT_ADMIN_PASSWORD) {
      throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message: t('err.resetPasswordDefaultForbidden') });
    }
    await this.assertUserInTenant(tenantId, targetId);
    const passwordHash = await argon2.hash(input.newPassword, { type: argon2.argon2id });
    await withTenant(this.database, tenantId, async (tx) => {
      const [account] = await tx
        .update(userAccount)
        .set({
          passwordHash,
          mustChangePassword: true,
          failedLoginAttempts: 0,
          lockedUntil: null,
          updatedAt: new Date(),
        })
        .where(eq(userAccount.id, targetId))
        .returning({ loginName: userAccount.loginName });
      await this.audit.record(tx, {
        tenantId,
        userId: actorId,
        action: 'identity.user.password.reset',
        resourceType: 'user_account',
        resourceId: targetId,
        payload: { loginName: account?.loginName ?? null, mustChangePassword: true, existingSessionsInvalidated: true },
        ...meta,
      });
    });
    return { ok: true };
  }

  async listRoles(tenantId: string): Promise<RoleListItem[]> {
    return withTenant(this.database, tenantId, async (tx) => {
      const rows = await tx
        .select({
          id: role.id,
          roleCode: role.roleCode,
          roleName: role.roleName,
          scopeType: role.scopeType,
          isSystem: role.isSystem,
          permissionCount: sql<number>`count(${rolePermission.permissionId})::int`,
          userCount: sql<number>`(select count(distinct ur.user_id)::int from user_role ur where ur.tenant_id = ${tenantId} and ur.role_id = ${role.id})`,
        })
        .from(role)
        .leftJoin(rolePermission, eq(rolePermission.roleId, role.id))
        .where(eq(role.tenantId, tenantId))
        .groupBy(role.id, role.roleCode, role.roleName, role.scopeType, role.isSystem)
        .orderBy(role.roleCode);
      return rows;
    });
  }

  async listPermissions() {
    const rows = await this.database
      .select({
        id: permission.id,
        permissionCode: permission.permissionCode,
        permissionName: permission.permissionName,
        moduleCode: permission.moduleCode,
      })
      .from(permission)
      .orderBy(permission.moduleCode, permission.permissionCode);
    return rows.map((row) => ({
      ...row,
      permissionName: tOr('perm.' + row.permissionCode, row.permissionName),
    }));
  }

  async getRolePermissions(tenantId: string, roleId: string) {
    return withTenant(this.database, tenantId, async (tx) => {
      const [roleRow] = await tx
        .select({ id: role.id, roleCode: role.roleCode, roleName: role.roleName, isSystem: role.isSystem })
        .from(role)
        .where(and(eq(role.tenantId, tenantId), eq(role.id, roleId)))
        .limit(1);
      if (!roleRow) throw new NotFoundException({ code: ERROR_CODES.SYSTEM_NOT_FOUND, message: t('err.the-role-does-not-exist') });
      const rows = await tx
        .select({ permissionId: rolePermission.permissionId })
        .from(rolePermission)
        .where(and(eq(rolePermission.tenantId, tenantId), eq(rolePermission.roleId, roleId)));
      return { role: roleRow, permissionIds: rows.map((r) => r.permissionId) };
    });
  }

  async setRolePermissions(
    tenantId: string,
    actorId: string,
    roleId: string,
    input: RolePermissionsUpdateInput,
    meta: RequestMeta,
  ) {
    return withTenant(this.database, tenantId, async (tx) => {
      const [roleRow] = await tx
        .select({ id: role.id, roleCode: role.roleCode, roleName: role.roleName, isSystem: role.isSystem })
        .from(role)
        .where(and(eq(role.tenantId, tenantId), eq(role.id, roleId)))
        .limit(1);
      if (!roleRow) throw new NotFoundException({ code: ERROR_CODES.SYSTEM_NOT_FOUND, message: t('err.the-role-does-not-exist') });
      if (roleRow.isSystem) {
        throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message: t('err.permissions-of-a-built-in-role-cannot-be-chang') });
      }
      const ids = [...new Set(input.permissionIds)];
      if (ids.length > 0) {
        const valid = await tx.select({ id: permission.id }).from(permission).where(inArray(permission.id, ids));
        if (valid.length !== ids.length) {
          throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message: t('err.the-request-contains-a-permission-that-does-no') });
        }
      }
      await tx.delete(rolePermission).where(and(eq(rolePermission.tenantId, tenantId), eq(rolePermission.roleId, roleId)));
      if (ids.length > 0) {
        await tx.insert(rolePermission).values(ids.map((permissionId) => ({ tenantId, roleId, permissionId })));
      }
      await this.audit.record(tx, {
        tenantId,
        userId: actorId,
        action: 'identity.role.permissions.update',
        resourceType: 'role',
        resourceId: roleId,
        payload: { roleCode: roleRow.roleCode, permissionCount: ids.length },
        ...meta,
      });
      return { ok: true as const, permissionCount: ids.length };
    });
  }

  async createRole(tenantId: string, actorId: string, input: RoleCreateInput, meta: RequestMeta) {
    try {
      return await withTenant(this.database, tenantId, async (tx) => {
        const [created] = await tx
          .insert(role)
          .values({ tenantId, roleCode: input.roleCode, roleName: input.roleName, scopeType: input.scopeType ?? 'ALL', isSystem: false })
          .returning({ id: role.id, roleCode: role.roleCode, roleName: role.roleName, scopeType: role.scopeType, isSystem: role.isSystem });
        await this.audit.record(tx, {
          tenantId,
          userId: actorId,
          action: 'identity.role.create',
          resourceType: 'role',
          resourceId: created.id,
          payload: { roleCode: input.roleCode, roleName: input.roleName, scopeType: created.scopeType },
          ...meta,
        });
        return created;
      });
    } catch (err) {
      if (isUniqueViolation(err)) {
        throw new ConflictException({ code: ERROR_CODES.CONFLICT_DUPLICATE, message: t('err.the-role-code-already-exists') });
      }
      throw err;
    }
  }

  async updateRole(tenantId: string, actorId: string, roleId: string, input: RoleUpdateInput, meta: RequestMeta) {
    return withTenant(this.database, tenantId, async (tx) => {
      const [roleRow] = await tx
        .select({ id: role.id, roleCode: role.roleCode, roleName: role.roleName, scopeType: role.scopeType, isSystem: role.isSystem })
        .from(role)
        .where(and(eq(role.tenantId, tenantId), eq(role.id, roleId)))
        .for('update');
      if (!roleRow) throw new NotFoundException({ code: ERROR_CODES.SYSTEM_NOT_FOUND, message: t('err.the-role-does-not-exist') });
      if (roleRow.isSystem) {
        throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message: t('err.a-built-in-role-cannot-be-modified') });
      }
      const [updated] = await tx
        .update(role)
        .set({
          ...(input.roleName !== undefined ? { roleName: input.roleName } : {}),
          ...(input.scopeType !== undefined ? { scopeType: input.scopeType } : {}),
        })
        .where(and(eq(role.tenantId, tenantId), eq(role.id, roleId)))
        .returning({ id: role.id, roleCode: role.roleCode, roleName: role.roleName, scopeType: role.scopeType, isSystem: role.isSystem });
      await this.audit.record(tx, {
        tenantId,
        userId: actorId,
        action: 'identity.role.update',
        resourceType: 'role',
        resourceId: roleId,
        payload: {
          roleCode: roleRow.roleCode,
          before: { roleName: roleRow.roleName, scopeType: roleRow.scopeType },
          after: { roleName: updated.roleName, scopeType: updated.scopeType },
        },
        ...meta,
      });
      return updated;
    });
  }

  async deleteRole(tenantId: string, actorId: string, roleId: string, meta: RequestMeta) {
    return withTenant(this.database, tenantId, async (tx) => {
      const [roleRow] = await tx
        .select({ id: role.id, roleCode: role.roleCode, roleName: role.roleName, isSystem: role.isSystem })
        .from(role)
        .where(and(eq(role.tenantId, tenantId), eq(role.id, roleId)))
        .for('update');
      if (!roleRow) throw new NotFoundException({ code: ERROR_CODES.SYSTEM_NOT_FOUND, message: t('err.the-role-does-not-exist') });
      if (roleRow.isSystem) {
        throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message: t('err.a-built-in-role-cannot-be-deleted') });
      }
      const [assigned] = await tx
        .select({ count: sql<number>`count(distinct ${userRole.userId})::int` })
        .from(userRole)
        .where(and(eq(userRole.tenantId, tenantId), eq(userRole.roleId, roleId)));
      if ((assigned?.count ?? 0) > 0) {
        throw new ConflictException({ code: ERROR_CODES.CONFLICT_DUPLICATE, message: t('err.this-role-is-assigned-to-users-remove-the-assi') });
      }
      await tx.delete(rolePermission).where(and(eq(rolePermission.tenantId, tenantId), eq(rolePermission.roleId, roleId)));
      await tx.delete(role).where(and(eq(role.tenantId, tenantId), eq(role.id, roleId)));
      await this.audit.record(tx, {
        tenantId,
        userId: actorId,
        action: 'identity.role.delete',
        resourceType: 'role',
        resourceId: roleId,
        payload: { roleCode: roleRow.roleCode, roleName: roleRow.roleName },
        ...meta,
      });
      return { ok: true as const };
    });
  }

  async listNavOptions() {
    return {
      groups: NAV_GROUPS.map((group) => ({ key: group.key, labelKey: group.labelKey })),
      submenus: NAV_SUBMENUS,
      entries: NAV_ENTRIES.map((entry) => ({
        key: entry.key,
        labelKey: entry.labelKey,
        groupKey: groupKeyOf(entry.key),
        parentKey: entry.parentKey ?? null,
        need: entry.need ?? null,
      })),
    };
  }

  private validateNavEntries(entries: string[]): string[] {
    const unique = [...new Set(entries)];
    if (unique.some((key) => !NAV_ENTRIES.some((entry) => entry.key === key))) {
      throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message: t('err.nav.invalidEntries') });
    }
    return unique;
  }

  async getRoleNav(tenantId: string, roleId: string) {
    return withTenant(this.database, tenantId, async (tx) => {
      const [roleRow] = await tx
        .select({ id: role.id, roleCode: role.roleCode, roleName: role.roleName })
        .from(role)
        .where(and(eq(role.tenantId, tenantId), eq(role.id, roleId)))
        .limit(1);
      if (!roleRow) throw new NotFoundException({ code: ERROR_CODES.SYSTEM_NOT_FOUND, message: t('err.the-role-does-not-exist') });
      const [row] = await tx
        .select({ entries: roleNavConfig.entries })
        .from(roleNavConfig)
        .where(and(eq(roleNavConfig.tenantId, tenantId), eq(roleNavConfig.roleId, roleId)))
        .limit(1);
      const allowedKeys = roleRow.roleCode === 'ADMIN'
        ? NAV_ENTRIES.map((entry) => entry.key)
        : await tx
            .select({ code: permission.permissionCode })
            .from(rolePermission)
            .innerJoin(permission, eq(permission.id, rolePermission.permissionId))
            .where(and(eq(rolePermission.tenantId, tenantId), eq(rolePermission.roleId, roleId)))
            .then((perms) => defaultAllowedNavEntries(perms.map((p) => p.code)));
      return {
        roleId,
        roleCode: roleRow.roleCode,
        entries: row?.entries ?? null,
        allowedByPermissions: allowedKeys,
        effective: row?.entries ? allowedKeys.filter((key) => row.entries.includes(key)) : allowedKeys,
      };
    });
  }

  async updateRoleNav(
    tenantId: string,
    actorId: string,
    roleId: string,
    input: RoleNavUpdateInput,
    meta: RequestMeta,
  ) {
    const entries = this.validateNavEntries(input.entries);
    await withTenant(this.database, tenantId, async (tx) => {
      const [roleRow] = await tx
        .select({ id: role.id, roleCode: role.roleCode })
        .from(role)
        .where(and(eq(role.tenantId, tenantId), eq(role.id, roleId)))
        .limit(1);
      if (!roleRow) throw new NotFoundException({ code: ERROR_CODES.SYSTEM_NOT_FOUND, message: t('err.the-role-does-not-exist') });
      if (roleRow.roleCode === 'ADMIN') {
        throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message: t('err.nav.adminRoleLocked') });
      }
      await tx
        .insert(roleNavConfig)
        .values({ tenantId, roleId, entries, updatedBy: actorId, updatedAt: new Date() })
        .onConflictDoUpdate({
          target: [roleNavConfig.tenantId, roleNavConfig.roleId],
          set: { entries, updatedBy: actorId, updatedAt: new Date() },
        });
      await this.audit.record(tx, {
        tenantId,
        userId: actorId,
        action: 'identity.role.nav.update',
        resourceType: 'role',
        resourceId: roleId,
        payload: { roleCode: roleRow.roleCode, entries, reset: input.mode === 'role' },
        ...meta,
      });
    });
    return this.getRoleNav(tenantId, roleId);
  }

  async resetRoleNav(tenantId: string, actorId: string, roleId: string, meta: RequestMeta) {
    await withTenant(this.database, tenantId, async (tx) => {
      const [roleRow] = await tx
        .select({ id: role.id, roleCode: role.roleCode })
        .from(role)
        .where(and(eq(role.tenantId, tenantId), eq(role.id, roleId)))
        .limit(1);
      if (!roleRow) throw new NotFoundException({ code: ERROR_CODES.SYSTEM_NOT_FOUND, message: t('err.the-role-does-not-exist') });
      await tx.delete(roleNavConfig).where(and(eq(roleNavConfig.tenantId, tenantId), eq(roleNavConfig.roleId, roleId)));
      await this.audit.record(tx, {
        tenantId,
        userId: actorId,
        action: 'identity.role.nav.reset',
        resourceType: 'role',
        resourceId: roleId,
        payload: { roleCode: roleRow.roleCode },
        ...meta,
      });
    });
    return this.getRoleNav(tenantId, roleId);
  }

  async getUserNav(tenantId: string, targetId: string) {
    await this.assertUserInTenant(tenantId, targetId);
    return withTenant(this.database, tenantId, async (tx) => {
      const access = await resolvePermissions(tx, tenantId, targetId);
      if (!access) throw new NotFoundException({ code: ERROR_CODES.SYSTEM_NOT_FOUND, message: t('err.the-user-does-not-exist') });
      const [row] = await tx
        .select({ entries: userNavConfig.entries })
        .from(userNavConfig)
        .where(and(eq(userNavConfig.tenantId, tenantId), eq(userNavConfig.userId, targetId)))
        .limit(1);
      return {
        userId: targetId,
        entries: row?.entries ?? null,
        effective: access.navEntries ?? defaultAllowedNavEntries(access.permissions),
        allowedByPermissions: defaultAllowedNavEntries(access.permissions),
        inheritedFromRoles: effectiveNavEntries(access.permissions, null),
      };
    });
  }

  async updateUserNav(
    tenantId: string,
    actorId: string,
    targetId: string,
    input: UserNavUpdateInput,
    meta: RequestMeta,
  ) {
    await this.assertUserInTenant(tenantId, targetId);
    const entries = this.validateNavEntries(input.entries);
    await withTenant(this.database, tenantId, async (tx) => {
      await tx
        .insert(userNavConfig)
        .values({ tenantId, userId: targetId, entries, updatedBy: actorId, updatedAt: new Date() })
        .onConflictDoUpdate({
          target: [userNavConfig.tenantId, userNavConfig.userId],
          set: { entries, updatedBy: actorId, updatedAt: new Date() },
        });
      await this.audit.record(tx, {
        tenantId,
        userId: actorId,
        action: 'identity.user.nav.update',
        resourceType: 'user_account',
        resourceId: targetId,
        payload: { entries, mode: 'custom' },
        ...meta,
      });
    });
    return this.getUserNav(tenantId, targetId);
  }

  async resetUserNav(tenantId: string, actorId: string, targetId: string, meta: RequestMeta) {
    await this.assertUserInTenant(tenantId, targetId);
    await withTenant(this.database, tenantId, async (tx) => {
      await tx.delete(userNavConfig).where(and(eq(userNavConfig.tenantId, tenantId), eq(userNavConfig.userId, targetId)));
      await this.audit.record(tx, {
        tenantId,
        userId: actorId,
        action: 'identity.user.nav.reset',
        resourceType: 'user_account',
        resourceId: targetId,
        payload: { mode: 'role' },
        ...meta,
      });
    });
    return this.getUserNav(tenantId, targetId);
  }

  private async assertNotLastAdmin(tx: Database, tenantId: string, targetId: string, input: UserUpdateInput) {
    const [adminRole] = await tx
      .select({ id: role.id })
      .from(role)
      .where(and(eq(role.tenantId, tenantId), eq(role.roleCode, 'ADMIN')))
      .limit(1);
    if (!adminRole) return;
    const targetRoles = await tx
      .select({ roleId: userRole.roleId })
      .from(userRole)
      .where(and(eq(userRole.tenantId, tenantId), eq(userRole.userId, targetId)));
    if (!targetRoles.some((r) => r.roleId === adminRole.id)) return;
    const losesAdmin =
      (input.roleIds !== undefined && !input.roleIds.includes(adminRole.id)) || input.accountStatus === 'DISABLED';
    if (!losesAdmin) return;
    const [others] = await tx
      .select({ count: sql<number>`count(distinct ${userRole.userId})::int` })
      .from(userRole)
      .innerJoin(userAccount, eq(userAccount.id, userRole.userId))
      .innerJoin(
        userTenantMembership,
        and(
          eq(userTenantMembership.userId, userAccount.id),
          eq(userTenantMembership.tenantId, tenantId),
          eq(userTenantMembership.membershipStatus, 'ACTIVE'),
        ),
      )
      .where(
        and(
          eq(userRole.tenantId, tenantId),
          eq(userRole.roleId, adminRole.id),
          eq(userAccount.accountStatus, 'ACTIVE'),
          sql`${userRole.userId} <> ${targetId}`,
        ),
      );
    if ((others?.count ?? 0) === 0) {
      throw new BadRequestException({
        code: ERROR_CODES.VALIDATION_FAILED,
        message: '至少保留一名启用状态的系统管理员（ADMIN 角色）',
      });
    }
  }

  private async assertUserInTenant(tenantId: string, userId: string): Promise<void> {
    const [row] = await withTenant(this.database, tenantId, (tx) =>
      tx
        .select({ id: userTenantMembership.id })
        .from(userTenantMembership)
        .where(and(eq(userTenantMembership.tenantId, tenantId), eq(userTenantMembership.userId, userId)))
        .limit(1),
    );
    if (!row) {
      throw new NotFoundException({ code: ERROR_CODES.SYSTEM_NOT_FOUND, message: t('err.the-user-does-not-exist') });
    }
  }

  private async assertRolesInTenant(tenantId: string, roleIds: string[]): Promise<void> {
    if (roleIds.length === 0) return;
    const rows = await withTenant(this.database, tenantId, (tx) =>
      tx
        .select({ id: role.id })
        .from(role)
        .where(and(eq(role.tenantId, tenantId), inArray(role.id, roleIds))),
    );
    if (rows.length !== new Set(roleIds).size) {
      throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message: t('err.the-role-does-not-exist-or-belongs-to-another-') });
    }
  }

  private async assertLegalEntitiesInTenant(tenantId: string, legalEntityIds?: string[]): Promise<void> {
    const ids = [...new Set(legalEntityIds ?? [])];
    if (ids.length === 0) return;
    const rows = await withTenant(this.database, tenantId, (tx) =>
      tx
        .select({ id: legalEntity.id })
        .from(legalEntity)
        .where(and(eq(legalEntity.tenantId, tenantId), eq(legalEntity.status, 'ACTIVE'), inArray(legalEntity.id, ids))),
    );
    if (rows.length !== ids.length) {
      throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message: t('err.legalEntity.notInTenant') });
    }
  }

  private async assertOrgUnitInTenant(tenantId: string, orgUnitId: string): Promise<void> {
    const rows = await withTenant(this.database, tenantId, (tx) =>
      tx
        .select({ id: orgUnit.id })
        .from(orgUnit)
        .where(and(eq(orgUnit.tenantId, tenantId), eq(orgUnit.id, orgUnitId))),
    );
    if (rows.length === 0) {
      throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message: t('err.the-department-does-not-exist-or-belongs-to-an') });
    }
  }
}

import path from 'node:path';
import { randomUUID } from 'node:crypto';
import * as argon2 from 'argon2';
import { PGlite } from '@electric-sql/pglite';
import { and, eq, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { beforeAll, describe, expect, it } from 'vitest';
import * as schema from '../src/db/schema';
import type { Database } from '../src/db/client';
import { AuditService } from '../src/modules/platform/audit.service';
import { IdentityAdminService } from '../src/modules/identity/identity-admin.service';
import { resolvePermissions } from '../src/modules/identity/access';

const db = drizzle(new PGlite(), { schema }) as unknown as Database;
const audit = new AuditService(db);
const identity = new IdentityAdminService(db, audit);
let tenantAId = '';
let tenantBId = '';
const actorId = randomUUID();

let permissionA = '';
let permissionB = '';

async function ensurePermission(code: string, name: string, moduleCode: string) {
  const [existing] = await db.select().from(schema.permission)
    .where(eq(schema.permission.permissionCode, code)).limit(1);
  if (existing) return existing;
  const [created] = await db.insert(schema.permission)
    .values({ permissionCode: code, permissionName: name, moduleCode }).returning();
  return created;
}

beforeAll(async () => {
  await db.execute(sql`set row_security = off`);
  await migrate(db as never, { migrationsFolder: path.resolve(__dirname, '../migrations') });
  const [tA] = await db.insert(schema.tenant).values({ tenantCode: 'STA', tenantName: '设置租户A' }).returning();
  const [tB] = await db.insert(schema.tenant).values({ tenantCode: 'STB', tenantName: '设置租户B' }).returning();
  tenantAId = tA.id;
  tenantBId = tB.id;
  const [pA] = await db.insert(schema.permission).values({ permissionCode: 'test:alpha:view', permissionName: 'Alpha 查看', moduleCode: 'test' }).returning();
  const [pB] = await db.insert(schema.permission).values({ permissionCode: 'test:beta:manage', permissionName: 'Beta 管理', moduleCode: 'test' }).returning();
  permissionA = pA.id;
  permissionB = pB.id;
});

describe('系统设置：角色权限与审计查询', () => {
  it('新建角色、配置权限、读取权限、审计留痕', async () => {
    const created = await identity.createRole(tenantAId, actorId, { roleCode: 'SALES_MGR', roleName: '销售经理' }, {});
    expect(created.roleCode).toBe('SALES_MGR');
    await expect(identity.createRole(tenantAId, actorId, { roleCode: 'SALES_MGR', roleName: '重复' }, {})).rejects.toMatchObject({ status: 409 });
    const saved = await identity.setRolePermissions(tenantAId, actorId, created.id, { permissionIds: [permissionA, permissionB] }, {});
    expect(saved.permissionCount).toBe(2);
    const got = await identity.getRolePermissions(tenantAId, created.id);
    expect(got.permissionIds.sort()).toEqual([permissionA, permissionB].sort());
    const perms = await identity.listPermissions();
    expect(perms.length).toBeGreaterThanOrEqual(2);
    const roles = await identity.listRoles(tenantAId);
    expect(roles.find((r) => r.id === created.id)?.permissionCount).toBe(2);
  });

  it('系统内置角色权限不可修改；错误权限 ID 被拒', async () => {
    const [sys] = await db.insert(schema.role).values({ tenantId: tenantAId, roleCode: 'ADMIN', roleName: '管理员', isSystem: true }).returning();
    await expect(identity.setRolePermissions(tenantAId, actorId, sys.id, { permissionIds: [permissionA] }, {})).rejects.toMatchObject({ status: 400 });
    const role = await identity.createRole(tenantAId, actorId, { roleCode: 'TEMP', roleName: '临时角色' }, {});
    await expect(identity.setRolePermissions(tenantAId, actorId, role.id, { permissionIds: [randomUUID()] }, {})).rejects.toMatchObject({ status: 400 });
    expect((await identity.getRolePermissions(tenantBId, role.id).catch((e) => e)).status).toBe(404);
  });

  it('审计日志按租户过滤、按关键字搜索、可按动作回查', async () => {
    await db.transaction(async (tx) => {
      await audit.record(tx as unknown as Database, {
        tenantId: tenantAId,
        userId: actorId,
        action: 'test.sample.action',
        resourceType: 'sample',
        resourceId: 'res-1',
        payload: { foo: 'bar' },
      });
    });
    const listA = await audit.listEvents(tenantAId, { page: 1, size: 20, keyword: 'sample' });
    expect(listA.total).toBeGreaterThanOrEqual(1);
    expect(listA.items.some((e) => e.action === 'test.sample.action')).toBe(true);
    const listB = await audit.listEvents(tenantBId, { page: 1, size: 20, keyword: 'sample' });
    expect(listB.total).toBe(0);
  });

  it('角色可重命名与删除；已分配用户的角色不可删；系统内置角色不可改删；返回用户数', async () => {
    const role = await identity.createRole(tenantAId, actorId, { roleCode: 'OPS_VIEW', roleName: '运营查看' }, {});
    const updated = await identity.updateRole(tenantAId, actorId, role.id, { roleName: '运营专员' }, {});
    expect(updated.roleName).toBe('运营专员');

    const [sys] = await db.insert(schema.role).values({ tenantId: tenantAId, roleCode: 'SYS_LOCK', roleName: '系统锁定角色', isSystem: true }).returning();
    await expect(identity.updateRole(tenantAId, actorId, sys.id, { roleName: '改' }, {})).rejects.toMatchObject({ status: 400 });
    await expect(identity.deleteRole(tenantAId, actorId, sys.id, {})).rejects.toMatchObject({ status: 400 });

    const user = await identity.createUser(tenantAId, actorId, {
      loginName: 'ops_user', displayName: '运营用户', password: 'Passw0rd!', roleIds: [role.id],
    }, {});
    const roles = await identity.listRoles(tenantAId);
    expect(roles.find((r) => r.id === role.id)).toMatchObject({ permissionCount: 0, userCount: 1 });
    await expect(identity.deleteRole(tenantAId, actorId, role.id, {})).rejects.toMatchObject({ status: 409 });

    await identity.updateUser(tenantAId, actorId, user.id, { roleIds: [] }, {});
    await identity.deleteRole(tenantAId, actorId, role.id, {});
    expect((await identity.listRoles(tenantAId)).some((r) => r.id === role.id)).toBe(false);
  });

  it('管理员重置用户密码：强制下次改密、清空失败计数、不能重置自己或使用演示默认密码', async () => {
    const user = await identity.createUser(tenantAId, actorId, {
      loginName: 'reset_user', displayName: '重置用户', password: 'OldPassw0rd!', roleIds: [],
    }, {});
    await db.update(schema.userAccount).set({ failedLoginAttempts: 5, lockedUntil: new Date(Date.now() + 60_000) }).where(eq(schema.userAccount.id, user.id));

    await expect(identity.resetUserPassword(tenantAId, actorId, actorId, { newPassword: 'NewPassw0rd!' }, {})).rejects.toMatchObject({ status: 400 });
    await expect(identity.resetUserPassword(tenantAId, actorId, user.id, { newPassword: 'Admin@123456' }, {})).rejects.toMatchObject({ status: 400 });
    await expect(identity.resetUserPassword(tenantAId, actorId, randomUUID(), { newPassword: 'NewPassw0rd!' }, {})).rejects.toMatchObject({ status: 404 });

    await identity.resetUserPassword(tenantAId, actorId, user.id, { newPassword: 'NewPassw0rd!' }, {});
    const [account] = await db.select().from(schema.userAccount).where(eq(schema.userAccount.id, user.id));
    expect(account.mustChangePassword).toBe(true);
    expect(account.failedLoginAttempts).toBe(0);
    expect(account.lockedUntil).toBeNull();
    expect(await argon2.verify(account.passwordHash, 'NewPassw0rd!')).toBe(true);
    expect(await argon2.verify(account.passwordHash, 'OldPassw0rd!')).toBe(false);
    const events = await audit.listEvents(tenantAId, { page: 1, size: 20, keyword: 'password.reset' });
    expect(events.items.some((e) => e.action === 'identity.user.password.reset' && e.resourceId === user.id)).toBe(true);
  });

  it('不能修改当前登录账号的角色；最后一名启用管理员不可停用或被撤销 ADMIN 角色', async () => {
    const [adminRole] = await db.select().from(schema.role).where(eq(schema.role.roleCode, 'ADMIN')).limit(1);
    expect(adminRole).toBeTruthy();
    const u1 = await identity.createUser(tenantAId, actorId, {
      loginName: 'admin_one', displayName: '管理员一', password: 'Passw0rd!', roleIds: [adminRole.id],
    }, {});
    const u2 = await identity.createUser(tenantAId, actorId, {
      loginName: 'admin_two', displayName: '管理员二', password: 'Passw0rd!', roleIds: [adminRole.id],
    }, {});
    // 自己不能改自己的角色
    await expect(identity.updateUser(tenantAId, u1.id, u1.id, { roleIds: [] }, {})).rejects.toMatchObject({ status: 400 });
    // 停用其中一名后，另一名成为最后一名启用管理员，不可再停用或撤销 ADMIN
    await identity.updateUser(tenantAId, actorId, u1.id, { accountStatus: 'DISABLED' }, {});
    await expect(identity.updateUser(tenantAId, actorId, u2.id, { accountStatus: 'DISABLED' }, {})).rejects.toMatchObject({ status: 400 });
    await expect(identity.updateUser(tenantAId, actorId, u2.id, { roleIds: [] }, {})).rejects.toMatchObject({ status: 400 });
    // 恢复第一名管理员后，第二名可被撤销 ADMIN
    await identity.updateUser(tenantAId, actorId, u1.id, { accountStatus: 'ACTIVE' }, {});
    await identity.updateUser(tenantAId, actorId, u2.id, { roleIds: [] }, {});
  });

  it('按用户配置侧边栏入口：与权限取交集、会话实时生效、租户隔离、恢复默认与审计', async () => {
    const kbPermission = await ensurePermission('ai:config:manage', 'AI 配置', 'ai');
    const salesPermission = await ensurePermission('sales:order:view', '销售订单查看', 'sales');
    const role = await identity.createRole(tenantAId, actorId, { roleCode: 'NAV_SALES', roleName: '销售查看' }, {});
    await identity.setRolePermissions(tenantAId, actorId, role.id, { permissionIds: [salesPermission.id] }, {});
    const adminActor = await identity.createUser(tenantAId, actorId, {
      loginName: 'nav_admin_actor', displayName: '导航管理员', password: 'Passw0rd!', roleIds: [],
    }, {});
    const user = await identity.createUser(tenantAId, adminActor.id, {
      loginName: 'nav_sales_user', displayName: '销售用户', password: 'Passw0rd!', roleIds: [role.id],
    }, {});

    const options = await identity.listNavOptions();
    expect(options.entries.some((e) => e.key === '/knowledge')).toBe(true);
    expect(options.entries.find((e) => e.key === '/knowledge')?.need).toBe('ai:config:manage');

    const initial = await identity.getUserNav(tenantAId, user.id);
    expect(initial.entries).toBeNull();
    expect(initial.allowedByPermissions).toContain('/sales/orders');
    expect(initial.allowedByPermissions).not.toContain('/knowledge');

    const saved = await identity.updateUserNav(tenantAId, adminActor.id, user.id, {
      entries: ['/', '/knowledge', '/sales/orders', '/settings'],
    }, {});
    expect(saved.entries).toEqual(['/', '/knowledge', '/sales/orders', '/settings']);
    expect(saved.effective).toEqual(['/', '/sales/orders']);
    expect(saved.effective).not.toContain('/knowledge');
    expect(saved.effective).not.toContain('/settings');

    const access = await resolvePermissions(db as never, tenantAId, user.id);
    expect(access?.navEntries).toEqual(['/', '/sales/orders']);

    await expect(identity.getUserNav(tenantBId, user.id)).rejects.toMatchObject({ status: 404 });
    await expect(identity.updateUserNav(tenantBId, actorId, user.id, { entries: null }, {})).rejects.toMatchObject({ status: 404 });
    await expect(identity.updateUserNav(tenantAId, adminActor.id, user.id, { entries: ['/unknown'] }, {})).rejects.toMatchObject({ status: 400 });

    const reset = await identity.resetUserNav(tenantAId, adminActor.id, user.id, {});
    expect(reset.entries).toBeNull();
    expect(reset.effective).toEqual(reset.allowedByPermissions);

    const events = await audit.listEvents(tenantAId, { page: 1, size: 20, keyword: 'identity.user.nav.update' });
    expect(events.items.some((e) => e.action === 'identity.user.nav.update' && e.resourceId === user.id)).toBe(true);
  });

  it('角色侧边栏入口优先于权限默认；用户单独覆盖优先于角色；管理员角色不可裁剪', async () => {
    const salesPermission = await ensurePermission('sales:order:view', '销售订单查看', 'sales');
    const invoicePermission = await ensurePermission('finance:invoice:view', '发票查看', 'finance');
    const role = await identity.createRole(tenantAId, actorId, { roleCode: 'ROLE_NAV', roleName: '导航角色' }, {});
    await identity.setRolePermissions(tenantAId, actorId, role.id, { permissionIds: [salesPermission.id, invoicePermission.id] }, {});
    const actor = await identity.createUser(tenantAId, actorId, {
      loginName: 'nav_role_actor', displayName: '导航配置员', password: 'Passw0rd!', roleIds: [],
    }, {});
    const user = await identity.createUser(tenantAId, actor.id, {
      loginName: 'nav_role_member', displayName: '导航成员', password: 'Passw0rd!', roleIds: [role.id],
    }, {});

    const roleNav = await identity.updateRoleNav(tenantAId, actor.id, role.id, { entries: ['/', '/sales/orders', '/knowledge'] }, {});
    expect(roleNav.effective).toEqual(['/', '/sales/orders']);
    let access = await resolvePermissions(db as never, tenantAId, user.id);
    expect(access?.navEntries).toEqual(['/', '/sales/orders']);

    const userNav = await identity.updateUserNav(tenantAId, actor.id, user.id, { entries: ['/finance', '/inventory'] }, {});
    expect(userNav.effective).toEqual(['/finance']);
    access = await resolvePermissions(db as never, tenantAId, user.id);
    expect(access?.navEntries).toEqual(['/finance']);

    await identity.resetUserNav(tenantAId, actor.id, user.id, {});
    access = await resolvePermissions(db as never, tenantAId, user.id);
    expect(access?.navEntries).toEqual(['/', '/sales/orders']);

    await identity.resetRoleNav(tenantAId, actor.id, role.id, {});
    access = await resolvePermissions(db as never, tenantAId, user.id);
    expect(access?.navEntries).toBeNull();

    const [adminRole] = await db.select().from(schema.role).where(and(eq(schema.role.tenantId, tenantAId), eq(schema.role.roleCode, 'ADMIN'))).limit(1);
    await expect(identity.updateRoleNav(tenantAId, actor.id, adminRole.id, { entries: ['/'] }, {})).rejects.toMatchObject({ status: 400 });
    await expect(identity.getRoleNav(tenantBId, role.id)).rejects.toMatchObject({ status: 404 });
    const roleEvents = await audit.listEvents(tenantAId, { page: 1, size: 20, keyword: 'identity.role.nav.update' });
    expect(roleEvents.items.some((e) => e.action === 'identity.role.nav.update' && e.resourceId === role.id)).toBe(true);
  });
});

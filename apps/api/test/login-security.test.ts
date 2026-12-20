import 'reflect-metadata';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import * as argon2 from 'argon2';
import { eq, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { Reflector } from '@nestjs/core';
import type { ExecutionContext } from '@nestjs/common';
import type { FastifyReply } from 'fastify';
import { beforeAll, afterAll, describe, expect, it } from 'vitest';
import { changePasswordSchema, SESSION_COOKIE } from '@nexus/shared';
import * as schema from '../src/db/schema';
import type { Database } from '../src/db/client';
import { sessionStore } from '../src/common/session-store';
import { DEFAULT_ADMIN_PASSWORD } from '../src/common/default-admin';
import { LoginRateLimiter } from '../src/common/login-rate-limit';
import { AuthService } from '../src/modules/identity/auth.service';
import { AuthController } from '../src/modules/identity/auth.controller';
import { SessionGuard, type AuthenticatedRequest } from '../src/modules/identity/session.guard';
import { AuditService } from '../src/modules/platform/audit.service';

const pg = new PGlite();
const db = drizzle(pg, { schema }) as unknown as Database;
const audit = new AuditService(db);
const auth = new AuthService(db, audit, { maxFailedAttempts: 3, lockMinutes: 15, ipMaxAttempts: 2, ipWindowSeconds: 60 });
const guard = new SessionGuard(new Reflector(), db);
let tenantId = '';
const password = 'Security@Test2026';

async function member(name: string, mustChangePassword = false) {
  const [user] = await db.insert(schema.userAccount).values({
    loginName: name, displayName: '登录安全测试', passwordHash: await argon2.hash(password), mustChangePassword,
  }).returning();
  await db.insert(schema.userTenantMembership).values({ tenantId, userId: user.id });
  return user;
}

function request(sid: string, url: string): AuthenticatedRequest {
  return { cookies: { [SESSION_COOKIE]: sid }, url, ip: '127.0.0.1' } as AuthenticatedRequest;
}

function context(req: AuthenticatedRequest): ExecutionContext {
  return {
    getHandler: () => AuthController.prototype.me,
    getClass: () => AuthController,
    switchToHttp: () => ({ getRequest: () => req }),
  } as unknown as ExecutionContext;
}

beforeAll(async () => {
  await migrate(db as never, { migrationsFolder: path.resolve(__dirname, '../migrations') });
  const [tenant] = await db.insert(schema.tenant).values({ tenantCode: 'LOGIN-SECURITY', tenantName: '登录安全租户' }).returning();
  tenantId = tenant.id;
});
afterAll(async () => { auth.onModuleDestroy(); await pg.close(); });

describe('登录锁定与限流', () => {
  it('连续失败达到阈值锁定，重建服务后仍锁定；过期后成功清零', async () => {
    const user = await member('locked');
    await expect(auth.login('locked', 'Wrong@Test2026')).rejects.toMatchObject({ status: 401 });
    await expect(auth.login('locked', 'Wrong@Test2026')).rejects.toMatchObject({ status: 401 });
    const locked = await auth.login('locked', 'Wrong@Test2026').catch(e => e);
    expect(locked.getStatus()).toBe(429);
    expect(locked.getResponse().code).toBe('AUTH_ACCOUNT_LOCKED');
    const restarted = new AuthService(db, audit);
    await expect(restarted.login('locked', password)).rejects.toMatchObject({ status: 429 });
    restarted.onModuleDestroy();
    await db.update(schema.userAccount).set({ lockedUntil: new Date(Date.now() - 1000) }).where(eq(schema.userAccount.id, user.id));
    expect((await auth.login('locked', password)).sid).toBeTruthy();
    const [row] = await db.select().from(schema.userAccount).where(eq(schema.userAccount.id, user.id));
    expect(row.failedLoginAttempts).toBe(0);
    expect(row.lockedUntil).toBeNull();
    const events = await db.select().from(schema.auditEvent);
    expect(events.some(e => e.action === 'auth.login.locked')).toBe(true);
    expect(JSON.stringify(events)).not.toContain(password);
  });

  it('并发失败原子递增且不会丢失，第三次失败触发持久锁定', async () => {
    const user = await member('concurrent');
    const results = await Promise.allSettled(Array.from({ length: 3 }, () => auth.login('concurrent', 'Wrong@Test2026')));
    expect(results.every(r => r.status === 'rejected')).toBe(true);
    const [row] = await db.select().from(schema.userAccount).where(eq(schema.userAccount.id, user.id));
    expect(row.failedLoginAttempts).toBe(3);
    expect(row.lockedUntil!.getTime()).toBeGreaterThan(Date.now());
  });

  it('不存在的账号也受 IP 限流；不同 IP 独立，过期窗口恢复', async () => {
    await expect(auth.login('missing', password, undefined, '192.0.2.1')).rejects.toMatchObject({ status: 401 });
    await expect(auth.login('missing', password, undefined, '192.0.2.1')).rejects.toMatchObject({ status: 401 });
    await expect(auth.login('missing', password, undefined, '192.0.2.1')).rejects.toMatchObject({ status: 429 });
    await expect(auth.login('missing', password, undefined, '192.0.2.2')).rejects.toMatchObject({ status: 401 });
    const limiter = new LoginRateLimiter(1, 60);
    const now = Date.now;
    let clock = now();
    Date.now = () => clock;
    try {
      await limiter.consume('192.0.2.3');
      await expect(limiter.consume('192.0.2.3')).rejects.toMatchObject({ status: 429 });
      clock += 60_001;
      await limiter.consume('192.0.2.3');
    } finally { Date.now = now; limiter.close(); }
  });

  it('不合法的登录参数也在校验前计入 IP 窗口', async () => {
    const controller = new AuthController(auth);
    const req = { ip: '192.0.2.4' } as AuthenticatedRequest;
    await expect(controller.login(req, {}, {} as FastifyReply)).rejects.toMatchObject({ status: 400 });
    await expect(controller.login(req, {}, {} as FastifyReply)).rejects.toMatchObject({ status: 400 });
    await expect(controller.login(req, {}, {} as FastifyReply)).rejects.toMatchObject({ status: 429 });
  });
});

describe('强制改密与会话失效', () => {
  it('强制改密允许 me/退出/改密，禁止业务接口，并不回显内部凭据版本', async () => {
    await member('forced', true);
    const login = await auth.login('forced', password);
    expect(login.mustChangePassword).toBe(true);
    const me = request(login.sid, '/api/v1/auth/me');
    expect(await guard.canActivate(context(me))).toBe(true);
    expect(me.session!.mustChangePassword).toBe(true);
    expect(me.session!.credentialVersion).toBeUndefined();
    for (const url of ['/api/v1/auth/logout', '/api/v1/auth/change-password']) {
      expect(await guard.canActivate(context(request(login.sid, url)))).toBe(true);
    }
    const denied = await guard.canActivate(context(request(login.sid, '/api/v1/sales/orders'))).catch(e => e);
    expect(denied.getStatus()).toBe(403);
    expect(denied.getResponse().code).toBe('AUTH_PASSWORD_CHANGE_REQUIRED');
  });

  it('数据库标记变更立即约束已有会话；不信任缓存中的 mustChangePassword', async () => {
    const user = await member('live-policy');
    const login = await auth.login('live-policy', password);
    await db.update(schema.userAccount).set({ mustChangePassword: true }).where(eq(schema.userAccount.id, user.id));
    await expect(guard.canActivate(context(request(login.sid, '/api/v1/inventory/summary')))).rejects.toMatchObject({ status: 403 });
  });

  it('核对当前密码、禁止相同/默认密码、确认新密码，改密撤销全部旧会话', async () => {
    const user = await member('change', true);
    const a = await auth.login('change', password);
    const b = await auth.login('change', password);
    await expect(auth.changePassword(tenantId, user.id, 'Wrong@Test2026', 'New@Test2026')).rejects.toMatchObject({ status: 400 });
    await expect(auth.changePassword(tenantId, user.id, password, password)).rejects.toMatchObject({ status: 400 });
    await expect(auth.changePassword(tenantId, user.id, password, DEFAULT_ADMIN_PASSWORD)).rejects.toMatchObject({ status: 400 });
    const { currentPassword, newPassword } = changePasswordSchema.parse({ currentPassword: password, newPassword: 'New@Test2026' });
    expect(await auth.changePassword(tenantId, user.id, currentPassword, newPassword)).toEqual({ ok: true });
    await expect(guard.canActivate(context(request(a.sid, '/api/v1/auth/me')))).rejects.toMatchObject({ status: 401 });
    await expect(guard.canActivate(context(request(b.sid, '/api/v1/auth/me')))).rejects.toMatchObject({ status: 401 });
    expect(await sessionStore.get(a.sid)).toBeNull();
    expect((await auth.login('change', 'New@Test2026')).mustChangePassword).toBe(false);
    const [row] = await db.select().from(schema.userAccount).where(eq(schema.userAccount.id, user.id));
    expect(await argon2.verify(row.passwordHash, 'New@Test2026')).toBe(true);
    expect(row.mustChangePassword).toBe(false);
    expect(changePasswordSchema.safeParse({ currentPassword: password, newPassword: password }).success).toBe(false);
  });

  it('公开默认密码在生产模式被标记，开发模式不改变管理员口令', async () => {
    const [admin] = await db.insert(schema.userAccount).values({
      loginName: 'admin', displayName: '管理员', passwordHash: await argon2.hash(DEFAULT_ADMIN_PASSWORD),
    }).returning();
    await db.insert(schema.userTenantMembership).values({ tenantId, userId: admin.id });
    const prior = process.env.NODE_ENV;
    try {
      process.env.NODE_ENV = 'development';
      expect(await auth.enforceProductionPasswordPolicy()).toBe(false);
      process.env.NODE_ENV = 'production';
      expect(await auth.enforceProductionPasswordPolicy()).toBe(true);
      expect(await auth.enforceProductionPasswordPolicy()).toBe(false);
      expect((await auth.login('admin', DEFAULT_ADMIN_PASSWORD)).mustChangePassword).toBe(true);
    } finally {
      if (prior === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = prior;
    }
  });
});

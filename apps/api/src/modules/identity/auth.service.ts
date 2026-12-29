import { BadRequestException, ForbiddenException, HttpException, Inject, Injectable, Optional, UnauthorizedException } from '@nestjs/common';
import { ERROR_CODES } from '@nexus/shared';
import * as argon2 from 'argon2';
import { and, eq, sql } from 'drizzle-orm';
import { LoginRateLimiter } from '../../common/login-rate-limit';
import { resolveAccessSnapshot, resolveAccessibleLegalEntities } from './access';
import { v7 as uuidv7 } from 'uuid';
import { DEFAULT_ADMIN_PASSWORD } from '../../common/default-admin';
import { sessionStore } from '../../common/session-store';
import { generateTotpSecret, otpauthUrl, verifyTotp } from '../../common/totp';
import { config, sessionTtlSeconds } from '../../config';
import type { Database } from '../../db/client';
import {
  legalEntity,
  tenant,
  userAccount,
  userTenantMembership,
} from '../../db/schema';
import { withTenant } from '../../db/tenant-tx';
import { AuditService } from '../platform/audit.service';
import { DATABASE } from '../platform/database.token';
import { t } from '../../common/i18n';

/** 固定成本 Argon2 校验用的预生成哈希，避免不存在账号时响应耗时泄露账号是否存在。 */
const DUMMY_PASSWORD_HASH = '$argon2id$v=19$m=65536,t=3,p=1$P3HHKG0J70z2A847RQ+Heg$zF1Eh99MfhnS8cOroK5POPy9WAdtijGVxykO++WtElo';
const WEAK_PASSWORDS = new Set(['12345678', 'password', 'password1', 'qwerty123', 'admin12345', '11111111', 'abc12345']);

export function hashPassword(password: string): Promise<string> {
  return argon2.hash(password, {
    type: argon2.argon2id,
    memoryCost: Number(process.env.NEXUS_ARGON2_MEMORY_COST ?? 65536),
    timeCost: Number(process.env.NEXUS_ARGON2_TIME_COST ?? 3),
    parallelism: 1,
  });
}

export function assertPasswordStrength(password: string): void {
  if (WEAK_PASSWORDS.has(password.toLowerCase())) throw invalid('密码过于简单，请更换更复杂的密码');
  const kinds = [/[a-z]/, /[A-Z]/, /\d/, /[^a-zA-Z0-9]/].filter((re) => re.test(password)).length;
  if (kinds < 2) throw invalid('密码需包含至少两类字符（大小写字母、数字或符号）');
}

function invalidCredentials(): UnauthorizedException {
  return new UnauthorizedException({ code: ERROR_CODES.AUTH_INVALID_CREDENTIALS, message: '用户名或密码错误' });
}

function invalid(message: string): BadRequestException {
  return new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message });
}

export interface LoginSecurityOptions {
  /** 连续失败多少次锁定账号（默认 NEXUS_LOGIN_MAX_ATTEMPTS=5） */
  maxFailedAttempts?: number;
  /** 锁定时长（分钟，默认 NEXUS_LOGIN_LOCK_MINUTES=15） */
  lockMinutes?: number;
  /** 同一 IP 在窗口内的登录尝试上限（默认 NEXUS_LOGIN_IP_MAX_ATTEMPTS=30） */
  ipMaxAttempts?: number;
  /** IP 限流窗口（秒，默认 NEXUS_LOGIN_IP_WINDOW_SECONDS=300） */
  ipWindowSeconds?: number;
}

@Injectable()
export class AuthService {
  private readonly maxFailedAttempts: number;
  private readonly lockMs: number;
  private readonly rateLimiter: LoginRateLimiter;

  constructor(
    @Inject(DATABASE) private readonly database: Database,
    private readonly audit?: AuditService,
    @Optional() options?: LoginSecurityOptions,
  ) {
    this.maxFailedAttempts = Math.max(1, options?.maxFailedAttempts ?? config.login.maxFailedAttempts);
    this.lockMs = Math.max(0, options?.lockMinutes ?? config.login.lockMinutes) * 60_000;
    const maxAttempts = options?.ipMaxAttempts ?? config.login.ipMaxAttempts;
    const windowSeconds = options?.ipWindowSeconds ?? config.login.ipWindowSeconds;
    this.rateLimiter = new LoginRateLimiter(maxAttempts, windowSeconds, config.sessionDriver === 'redis' ? config.redisUrl : undefined);
  }

  checkLoginRate(ip: string): Promise<void> {
    return this.rateLimiter.consume(ip);
  }

  onModuleDestroy(): void {
    this.rateLimiter.close();
  }

  private lockError(minutes: number): HttpException {
    return new HttpException(
      { code: ERROR_CODES.AUTH_ACCOUNT_LOCKED, message: `登录失败次数过多，账号已锁定，请在约 ${minutes} 分钟后重试` },
      429,
    );
  }

  private async registerFailure(user: typeof userAccount.$inferSelect): Promise<{ locked: boolean; attempts: number }> {
    const attempts = sql<number>`case when ${userAccount.lockedUntil} <= current_timestamp then 1 else ${userAccount.failedLoginAttempts} + 1 end`;
    const [updated] = await this.database.update(userAccount).set({
      failedLoginAttempts: attempts,
      lockedUntil: sql`case when ${attempts} >= ${this.maxFailedAttempts}
        then current_timestamp + ${this.lockMs} * interval '1 millisecond' else null end`,
      updatedAt: new Date(),
    }).where(and(
      eq(userAccount.id, user.id), eq(userAccount.passwordHash, user.passwordHash),
      sql`(${userAccount.lockedUntil} is null or ${userAccount.lockedUntil} <= current_timestamp)`,
    )).returning({ attempts: userAccount.failedLoginAttempts, lockedUntil: userAccount.lockedUntil });
    if (!updated) {
      const [current] = await this.database.select({ lockedUntil: userAccount.lockedUntil }).from(userAccount).where(eq(userAccount.id, user.id));
      if (current?.lockedUntil && current.lockedUntil.getTime() > Date.now()) throw this.lockError(Math.ceil(this.lockMs / 60000));
      throw invalidCredentials();
    }
    const locked = updated.lockedUntil !== null;
    await this.recordAuditForUser(user.id, locked ? 'auth.login.locked' : 'auth.login.failed', {
      failedAttempts: updated.attempts,
    });
    return { locked, attempts: updated.attempts };
  }

  async login(loginName: string, password: string, totp?: string, ip?: string): Promise<{ sid: string; mustChangePassword: boolean }> {
    if (ip) await this.checkLoginRate(ip);
    const [user] = await this.database
      .select()
      .from(userAccount)
      .where(eq(userAccount.loginName, loginName))
      .limit(1);
    if (!user || user.accountStatus !== 'ACTIVE') {
      await argon2.verify(DUMMY_PASSWORD_HASH, password).catch(() => false);
      throw invalidCredentials();
    }

    const now = Date.now();
    if (user.lockedUntil && user.lockedUntil.getTime() > now) {
      throw this.lockError(Math.max(1, Math.ceil((user.lockedUntil.getTime() - now) / 60000)));
    }
    const lockMinutes = Math.max(1, Math.ceil(this.lockMs / 60000));

    const passwordOk = await argon2.verify(user.passwordHash, password).catch(() => false);
    if (!passwordOk) {
      const failure = await this.registerFailure(user);
      if (failure.locked) throw this.lockError(lockMinutes);
      throw invalidCredentials();
    }

    if (user.mfaEnabled) {
      const code = (totp ?? '').trim();
      if (!code) {
        throw new UnauthorizedException({ code: ERROR_CODES.AUTH_MFA_REQUIRED, message: t('err.enter-the-one-time-code') });
      }
      if (!user.mfaSecret || !verifyTotp(user.mfaSecret, code)) {
        const failure = await this.registerFailure(user);
        if (failure.locked) throw this.lockError(lockMinutes);
        throw new UnauthorizedException({ code: ERROR_CODES.AUTH_MFA_INVALID, message: t('err.the-one-time-code-is-wrong-or-has-expired') });
      }
    }

    const [membership] = await this.database
      .select()
      .from(userTenantMembership)
      .where(and(eq(userTenantMembership.userId, user.id), eq(userTenantMembership.membershipStatus, 'ACTIVE')))
      .limit(1);
    if (!membership || membership.membershipStatus !== 'ACTIVE') throw invalidCredentials();

    const tenantId = membership.tenantId;

    const [tenantRow] = await this.database.select().from(tenant).where(eq(tenant.id, tenantId)).limit(1);

    // 以下查询涉及启用 RLS 的表，必须在租户上下文中执行；默认法人若已停用则回退到共享账套，避免锁死登录
    let legalEntityId: string | null = null;
    let legalEntityName: string | null = null;
    if (membership.defaultLegalEntityId) {
      const entityId = membership.defaultLegalEntityId;
      const [le] = await withTenant(this.database, tenantId, (tx) =>
        tx.select().from(legalEntity).where(and(eq(legalEntity.id, entityId), eq(legalEntity.tenantId, tenantId), eq(legalEntity.status, 'ACTIVE'))).limit(1),
      );
      if (le) {
        legalEntityId = le.id;
        legalEntityName = le.entityName;
      }
    }

    if (!tenantRow || tenantRow.status !== 'ACTIVE') throw invalidCredentials();
    const { access, books } = await withTenant(this.database, tenantId, (tx) =>
      resolveAccessSnapshot(tx, tenantId, user.id),
    );
    if (!access) throw invalidCredentials();

    const [accepted] = await this.database.update(userAccount).set({
      failedLoginAttempts: 0, lockedUntil: null, lastLoginAt: new Date(), updatedAt: new Date(),
      ...(process.env.NODE_ENV === 'production' && password === DEFAULT_ADMIN_PASSWORD ? { mustChangePassword: true } : {}),
    }).where(and(
      eq(userAccount.id, user.id), eq(userAccount.passwordHash, user.passwordHash), eq(userAccount.accountStatus, 'ACTIVE'),
      sql`(${userAccount.lockedUntil} is null or ${userAccount.lockedUntil} <= current_timestamp)`,
    )).returning({ mustChangePassword: userAccount.mustChangePassword });
    if (!accepted) throw invalidCredentials();
    await this.recordAudit(tenantId, user.id, 'auth.login.success', {});
    const sid = uuidv7();
    await sessionStore.set(
      sid,
      {
        userId: user.id,
        loginName: user.loginName,
        displayName: user.displayName,
        tenantId,
        tenantName: tenantRow?.tenantName ?? '',
        legalEntityId,
        legalEntityName,
        legalEntityIds: books?.ids ?? [],
        roles: access.roles,
        permissions: access.permissions,
        navEntries: access.navEntries,
        orgUnitId: access.orgUnitId ?? null,
        mustChangePassword: accepted.mustChangePassword,
        credentialVersion: access.credentialVersion,
      },
      sessionTtlSeconds,
    );

    return { sid, mustChangePassword: accepted.mustChangePassword };
  }

  /** 用户自行修改密码；成功后清除「必须修改初始密码」标记。 */
  async changePassword(tenantId: string, userId: string, currentPassword: string, newPassword: string): Promise<{ ok: true }> {
    const [user] = await this.database.select().from(userAccount).where(eq(userAccount.id, userId)).limit(1);
    if (!user || user.accountStatus !== 'ACTIVE') throw invalidCredentials();
    if (user.lockedUntil && user.lockedUntil.getTime() > Date.now()) throw this.lockError(Math.ceil(this.lockMs / 60000));
    const ok = await argon2.verify(user.passwordHash, currentPassword).catch(() => false);
    if (!ok) {
      const failure = await this.registerFailure(user);
      if (failure.locked) throw this.lockError(Math.ceil(this.lockMs / 60000));
      throw new BadRequestException({ code: ERROR_CODES.AUTH_INVALID_CREDENTIALS, message: t('err.the-current-password-is-incorrect') });
    }
    if (currentPassword === newPassword) throw invalid('新密码不能与当前密码相同');
    if (newPassword.length < 8 || newPassword.length > 128) throw invalid('新密码长度须为 8–128 位');
    if (newPassword === DEFAULT_ADMIN_PASSWORD) throw invalid('不能使用公开的演示默认密码');
    assertPasswordStrength(newPassword);
    const passwordHash = await hashPassword(newPassword);
    await withTenant(this.database, tenantId, async (tx) => {
      const [updated] = await tx.update(userAccount).set({
        passwordHash, mustChangePassword: false, failedLoginAttempts: 0, lockedUntil: null, updatedAt: new Date(),
      }).where(and(eq(userAccount.id, userId), eq(userAccount.passwordHash, user.passwordHash),
        sql`(${userAccount.lockedUntil} is null or ${userAccount.lockedUntil} <= current_timestamp)`,
      )).returning({ id: userAccount.id });
      if (!updated) throw invalid('账号安全状态已变化，请重新登录');
      await this.audit?.record(tx, {
        tenantId, userId, action: 'auth.password.change', resourceType: 'user_account', resourceId: userId, payload: {},
      });
    });
    return { ok: true };
  }

  /** 切换当前会话的账套：仅允许切换到已授权且启用的法人账套，或共享账套（null）。 */
  async switchLegalEntity(
    sid: string,
    tenantId: string,
    userId: string,
    legalEntityId: string | null,
    meta: { requestId?: string | null; clientIp?: string | null } = {},
  ) {
    const session = await sessionStore.get(sid);
    if (!session || session.userId !== userId || session.tenantId !== tenantId) {
      throw new UnauthorizedException({ code: ERROR_CODES.AUTH_SESSION_EXPIRED, message: t('err.not-signed-in-or-the-session-has-expired') });
    }
    const result = await withTenant(this.database, tenantId, async (tx) => {
      const books = await resolveAccessibleLegalEntities(tx, tenantId, userId);
      if (!books) {
        throw new UnauthorizedException({ code: ERROR_CODES.AUTH_SESSION_EXPIRED, message: t('err.your-membership-status-changed-please-sign-in-') });
      }
      if (legalEntityId !== null && !books.ids.includes(legalEntityId)) {
        throw new ForbiddenException({ code: ERROR_CODES.PERM_DENIED, message: t('err.legalEntity.notAuthorized') });
      }
      const target = legalEntityId === null ? null : books.items.find((b) => b.id === legalEntityId)!;
      const updated = {
        ...session,
        legalEntityId: target?.id ?? null,
        legalEntityName: target?.entityName ?? null,
        legalEntityIds: books.ids,
      };
      await sessionStore.set(sid, updated, sessionTtlSeconds);
      if (this.audit) {
        await this.audit.record(tx, {
          tenantId,
          userId,
          action: 'auth.legal_entity.switch',
          resourceType: 'legal_entity',
          resourceId: target?.id ?? null,
          payload: { fromLegalEntityId: session.legalEntityId, toLegalEntityId: target?.id ?? null, entityCode: target?.entityCode ?? null },
          ...meta,
        });
      }
      const { credentialVersion: _credentialVersion, ...publicUser } = updated;
      return publicUser;
    });
    return result;
  }

  /**
   * 生产环境启动时的默认密码检查：若管理员仍在使用演示默认密码，则标记「下次登录必须改密」。
   * 配合 SessionGuard（未改密前禁止其他接口）与前端强制弹窗形成闭环。
   */
  async enforceProductionPasswordPolicy(): Promise<boolean> {
    if (process.env.NODE_ENV !== 'production') return false;
    const [admin] = await this.database.select().from(userAccount).where(eq(userAccount.loginName, 'admin')).limit(1);
    if (!admin) return false;
    const stillDefault = await argon2.verify(admin.passwordHash, DEFAULT_ADMIN_PASSWORD).catch(() => false);
    if (stillDefault && !admin.mustChangePassword) {
      await this.database
        .update(userAccount)
        .set({ mustChangePassword: true, updatedAt: new Date() })
        .where(and(eq(userAccount.id, admin.id), eq(userAccount.passwordHash, admin.passwordHash)));
      console.error('[security] 管理员仍使用演示默认密码，已要求修改；改密前仅允许会话查询、退出与修改密码。');
      return true;
    }
    return false;
  }

  // ------------------------------------------------------------------ MFA (TOTP)

  async mfaStatus(userId: string): Promise<{ enabled: boolean }> {
    const [user] = await this.database
      .select({ mfaEnabled: userAccount.mfaEnabled })
      .from(userAccount)
      .where(eq(userAccount.id, userId))
      .limit(1);
    if (!user) throw invalidCredentials();
    return { enabled: user.mfaEnabled };
  }

  /** 生成绑定密钥（尚未启用，需用动态验证码确认）。 */
  async mfaSetup(tenantId: string, userId: string): Promise<{ secret: string; otpauthUrl: string }> {
    const [user] = await this.database.select().from(userAccount).where(eq(userAccount.id, userId)).limit(1);
    if (!user) throw invalidCredentials();
    if (user.mfaEnabled) throw invalid('两步验证已启用，请先停用后再重新绑定');
    const secret = generateTotpSecret();
    await this.database
      .update(userAccount)
      .set({ mfaSecret: secret, updatedAt: new Date() })
      .where(eq(userAccount.id, userId));
    await this.recordAudit(tenantId, userId, 'auth.mfa.setup', {});
    return { secret, otpauthUrl: otpauthUrl('NEXUS ERP', user.loginName, secret) };
  }

  async mfaEnable(tenantId: string, userId: string, code: string): Promise<{ enabled: true }> {
    const [user] = await this.database.select().from(userAccount).where(eq(userAccount.id, userId)).limit(1);
    if (!user) throw invalidCredentials();
    if (user.mfaEnabled) throw invalid('两步验证已启用');
    if (!user.mfaSecret) throw invalid('请先获取绑定密钥');
    if (!verifyTotp(user.mfaSecret, code)) {
      throw new BadRequestException({ code: ERROR_CODES.AUTH_MFA_INVALID, message: t('err.the-verification-code-is-wrong-or-has-expired') });
    }
    await this.database
      .update(userAccount)
      .set({ mfaEnabled: true, mfaEnabledAt: new Date(), updatedAt: new Date() })
      .where(eq(userAccount.id, userId));
    await this.recordAudit(tenantId, userId, 'auth.mfa.enable', {});
    return { enabled: true };
  }

  async mfaDisable(tenantId: string, userId: string, code: string): Promise<{ enabled: false }> {
    const [user] = await this.database.select().from(userAccount).where(eq(userAccount.id, userId)).limit(1);
    if (!user) throw invalidCredentials();
    if (!user.mfaEnabled) throw invalid('两步验证未启用');
    if (!user.mfaSecret || !verifyTotp(user.mfaSecret, code)) {
      throw new BadRequestException({ code: ERROR_CODES.AUTH_MFA_INVALID, message: t('err.the-verification-code-is-wrong-or-has-expired') });
    }
    await this.database
      .update(userAccount)
      .set({ mfaEnabled: false, mfaSecret: null, mfaEnabledAt: null, updatedAt: new Date() })
      .where(eq(userAccount.id, userId));
    await this.recordAudit(tenantId, userId, 'auth.mfa.disable', {});
    return { enabled: false };
  }

  private async recordAuditForUser(userId: string, action: string, payload: Record<string, unknown>): Promise<void> {
    if (!this.audit) return;
    const [m] = await this.database
      .select({ tenantId: userTenantMembership.tenantId })
      .from(userTenantMembership)
      .where(eq(userTenantMembership.userId, userId))
      .limit(1);
    if (!m) return;
    await this.recordAudit(m.tenantId, userId, action, payload);
  }

  private async recordAudit(tenantId: string, userId: string, action: string, payload: Record<string, unknown>) {
    if (!this.audit) return;
    await withTenant(this.database, tenantId, async (tx) => {
      await this.audit!.record(tx, {
        tenantId,
        userId,
        action,
        resourceType: 'user_account',
        resourceId: userId,
        payload,
      });
    });
  }
}

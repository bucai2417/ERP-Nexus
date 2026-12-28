import { CanActivate, ExecutionContext, ForbiddenException, Inject, Injectable, UnauthorizedException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { eq } from 'drizzle-orm';
import type { Database } from '../../db/client';
import { apiToken, tenant as tenantTable, userAccount } from '../../db/schema';
import { withTenant } from '../../db/tenant-tx';
import { DATABASE } from '../platform/database.token';
import { isSessionLegalEntityAllowed, resolveAccessibleLegalEntities, resolvePermissions } from './access';
import { Reflector } from '@nestjs/core';
import { ERROR_CODES, SESSION_COOKIE } from '@nexus/shared';
import type { FastifyRequest } from 'fastify';
import { IS_PUBLIC } from '../../common/public.decorator';
import { sessionStore, type SessionData } from '../../common/session-store';
import { t } from '../../common/i18n';

export interface AuthenticatedRequest extends FastifyRequest {
  session?: SessionData;
}

@Injectable()
export class SessionGuard implements CanActivate {
  constructor(private readonly reflector: Reflector, @Inject(DATABASE) private readonly database: Database) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) return true;

    const req = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const authHeader = req.headers?.authorization;
    if (typeof authHeader === 'string' && authHeader.toLowerCase().startsWith('bearer ')) {
      const raw = authHeader.slice(7).trim();
      const tokenHash = createHash('sha256').update(raw).digest('hex');
      const [tokenRow] = await this.database.select().from(apiToken).where(eq(apiToken.tokenHash, tokenHash)).limit(1);
      if (!tokenRow || tokenRow.revokedAt || (tokenRow.expiresAt && tokenRow.expiresAt.getTime() < Date.now())) {
        throw new UnauthorizedException({ code: ERROR_CODES.AUTH_SESSION_EXPIRED, message: t('err.not-signed-in-or-the-session-has-expired') });
      }
      await this.database.update(apiToken).set({ lastUsedAt: new Date() }).where(eq(apiToken.id, tokenRow.id));
      const [account] = await this.database.select({ loginName: userAccount.loginName, displayName: userAccount.displayName }).from(userAccount).where(eq(userAccount.id, tokenRow.userId)).limit(1);
      const [tenantRow] = await this.database.select({ tenantName: tenantTable.tenantName }).from(tenantTable).where(eq(tenantTable.id, tokenRow.tenantId)).limit(1);
      const { access, books } = await withTenant(this.database, tokenRow.tenantId, async (tx) => ({
        access: await resolvePermissions(tx, tokenRow.tenantId, tokenRow.userId),
        books: await resolveAccessibleLegalEntities(tx, tokenRow.tenantId, tokenRow.userId),
      }));
      if (!access) {
        throw new UnauthorizedException({ code: ERROR_CODES.AUTH_SESSION_EXPIRED, message: t('err.not-signed-in-or-the-session-has-expired') });
      }
      const scopedPermissions = tokenRow.scopes && tokenRow.scopes.length && !tokenRow.scopes.includes('*')
        ? access.permissions.filter((p) => tokenRow.scopes!.includes(p))
        : access.permissions;
      req.session = {
        userId: tokenRow.userId,
        loginName: account?.loginName ?? 'api-token',
        displayName: account?.displayName ?? 'API Token',
        tenantId: tokenRow.tenantId,
        tenantName: tenantRow?.tenantName ?? '',
        legalEntityId: tokenRow.legalEntityId ?? null,
        legalEntityName: null,
        legalEntityIds: books?.ids ?? [],
        roles: access.roles,
        permissions: scopedPermissions,
        navEntries: access.navEntries,
        orgUnitId: access.orgUnitId ?? null,
        mustChangePassword: false,
      };
      return true;
    }
    const sid = req.cookies?.[SESSION_COOKIE];
    if (!sid) {
      throw new UnauthorizedException({ code: ERROR_CODES.AUTH_SESSION_EXPIRED, message: t('err.not-signed-in-or-the-session-has-expired') });
    }
    const session = await sessionStore.get(sid);
    if (!session) {
      throw new UnauthorizedException({ code: ERROR_CODES.AUTH_SESSION_EXPIRED, message: t('err.not-signed-in-or-the-session-has-expired') });
    }
    const { access, books } = await withTenant(this.database, session.tenantId, async (tx) => ({
      access: await resolvePermissions(tx, session.tenantId, session.userId),
      books: await resolveAccessibleLegalEntities(tx, session.tenantId, session.userId),
    }));
    if (!access || !isSessionLegalEntityAllowed(books, session.legalEntityId)) {
      await sessionStore.del(sid);
      throw new UnauthorizedException({ code: ERROR_CODES.AUTH_SESSION_EXPIRED, message: t('err.your-membership-status-changed-please-sign-in-') });
    }
    const { credentialVersion, legalEntityId: _defaultEntityId, ...publicAccess } = access;
    if (session.credentialVersion !== credentialVersion) {
      await sessionStore.del(sid);
      throw new UnauthorizedException({ code: ERROR_CODES.AUTH_SESSION_EXPIRED, message: t('err.the-password-changed-please-sign-in-again') });
    }
    req.session = {
      ...session,
      ...publicAccess,
      legalEntityId: session.legalEntityId,
      legalEntityName: session.legalEntityId ? (books?.items.find((b) => b.id === session.legalEntityId)?.entityName ?? null) : null,
      legalEntityIds: books?.ids ?? [],
    };
    delete req.session.credentialVersion;
    // 初始/默认密码未修改前，只允许查看会话、退出与修改密码本身
    if (access.mustChangePassword) {
      const urlPath = (req.url ?? '').split('?')[0];
      const allowed = ['/api/v1/auth/me', '/api/v1/auth/logout', '/api/v1/auth/change-password'];
      if (!allowed.includes(urlPath)) {
        throw new ForbiddenException({ code: ERROR_CODES.AUTH_PASSWORD_CHANGE_REQUIRED, message: t('err.change-the-initial-password-before-continuing') });
      }
    }
    return true;
  }
}

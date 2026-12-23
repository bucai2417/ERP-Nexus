import { CanActivate, ExecutionContext, ForbiddenException, Inject, Injectable, UnauthorizedException } from '@nestjs/common';
import type { Database } from '../../db/client';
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

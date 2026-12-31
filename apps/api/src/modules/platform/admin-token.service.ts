import { ForbiddenException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { and, desc, eq, gte, sql } from 'drizzle-orm';
import { ERROR_CODES, PERMISSIONS as P } from '@nexus/shared';
import type { Database } from '../../db/client';
import { apiToken, apiTokenUsageLog, userAccount } from '../../db/schema';
import { withTenant } from '../../db/tenant-tx';
import { t } from '../../common/i18n';
import { DATABASE } from './database.token';
import { AuditService } from './audit.service';

export interface AdminActor {
  tenantId: string;
  userId: string;
  permissions: string[];
}

function assertManage(actor: AdminActor) {
  if (!actor.permissions.includes(P.PLATFORM_TENANT_MANAGE)) {
    throw new ForbiddenException({ code: ERROR_CODES.PERM_DENIED, message: t('err.insufficient-permission') });
  }
}

@Injectable()
export class AdminTokenService {
  constructor(
    @Inject(DATABASE) private readonly database: Database,
    private readonly audit: AuditService,
  ) {}

  async listTokens(actor: AdminActor, includesRevoked = false, limit = 100) {
    assertManage(actor);
    const cap = Math.min(200, Math.max(1, Math.floor(limit)));
    return withTenant(this.database, actor.tenantId, async tx => {
      const where = and(
        eq(apiToken.tenantId, actor.tenantId),
        includesRevoked ? undefined : sql`${apiToken.revokedAt} is null`,
      );
      const rows = await tx.select({
        id: apiToken.id, name: apiToken.name, tokenPrefix: apiToken.tokenPrefix,
        userId: apiToken.userId, userName: userAccount.displayName, loginName: userAccount.loginName,
        scopes: apiToken.scopes, legalEntityId: apiToken.legalEntityId,
        rateLimitPerMinute: apiToken.rateLimitPerMinute, dailyQuota: apiToken.dailyQuota, callCount: apiToken.callCount,
        expiresAt: apiToken.expiresAt, revokedAt: apiToken.revokedAt,
        lastUsedAt: apiToken.lastUsedAt, createdAt: apiToken.createdAt,
        neverExpires: sql<boolean>`${apiToken.expiresAt} is null`,
      }).from(apiToken)
        .leftJoin(userAccount, eq(userAccount.id, apiToken.userId))
        .where(where)
        .orderBy(desc(apiToken.createdAt)).limit(cap);
      const [stats] = await tx.select({
        active: sql<number>`count(*) filter (where ${apiToken.revokedAt} is null)::int`,
        revoked: sql<number>`count(*) filter (where ${apiToken.revokedAt} is not null)::int`,
        expired: sql<number>`count(*) filter (where ${apiToken.revokedAt} is null and ${apiToken.expiresAt} is not null and ${apiToken.expiresAt} < now())::int`,
        neverExpires: sql<number>`count(*) filter (where ${apiToken.revokedAt} is null and ${apiToken.expiresAt} is null)::int`,
        neverUsed: sql<number>`count(*) filter (where ${apiToken.revokedAt} is null and ${apiToken.lastUsedAt} is null)::int`,
      }).from(apiToken).where(eq(apiToken.tenantId, actor.tenantId));
      return { items: rows, stats };
    });
  }

  async tokenUsage(actor: AdminActor, tokenId: string, days = 7) {
    assertManage(actor);
    const span = Math.min(90, Math.max(1, Math.floor(days)));
    const since = new Date(Date.now() - span * 86400_000);
    return withTenant(this.database, actor.tenantId, async tx => {
      const [token] = await tx.select({ id: apiToken.id, name: apiToken.name, callCount: apiToken.callCount })
        .from(apiToken).where(and(eq(apiToken.id, tokenId), eq(apiToken.tenantId, actor.tenantId))).limit(1);
      if (!token) throw new NotFoundException({ code: ERROR_CODES.SYSTEM_NOT_FOUND, message: t('err.the-api-token-does-not-exist') });
      const rows = await tx.select({
        route: apiTokenUsageLog.route, method: apiTokenUsageLog.method,
        statusCode: apiTokenUsageLog.statusCode,
        calls: sql<number>`count(*)::int`,
        avgDurationMs: sql<number>`coalesce(round(avg(${apiTokenUsageLog.durationMs}))::int, 0)`,
      }).from(apiTokenUsageLog)
        .where(and(
          eq(apiTokenUsageLog.tenantId, actor.tenantId),
          eq(apiTokenUsageLog.tokenId, tokenId),
          gte(apiTokenUsageLog.createdAt, since),
        ))
        .groupBy(apiTokenUsageLog.route, apiTokenUsageLog.method, apiTokenUsageLog.statusCode)
        .orderBy(desc(sql`count(*)`)).limit(50);
      const [totals] = await tx.select({
        calls: sql<number>`count(*)::int`,
        errors: sql<number>`count(*) filter (where ${apiTokenUsageLog.statusCode} >= 400)::int`,
        avgDurationMs: sql<number>`coalesce(round(avg(${apiTokenUsageLog.durationMs}))::int, 0)`,
      }).from(apiTokenUsageLog)
        .where(and(
          eq(apiTokenUsageLog.tenantId, actor.tenantId),
          eq(apiTokenUsageLog.tokenId, tokenId),
          gte(apiTokenUsageLog.createdAt, since),
        ));
      return { tokenId, tokenName: token.name, callCount: Number(token.callCount), days: span, totals, routes: rows };
    });
  }

  async revokeToken(actor: AdminActor, id: string) {
    assertManage(actor);
    return withTenant(this.database, actor.tenantId, async tx => {
      const [row] = await tx.update(apiToken)
        .set({ revokedAt: new Date() })
        .where(and(eq(apiToken.id, id), eq(apiToken.tenantId, actor.tenantId), sql`${apiToken.revokedAt} is null`))
        .returning();
      if (!row) throw new NotFoundException({ code: ERROR_CODES.SYSTEM_NOT_FOUND, message: t('err.the-api-token-does-not-exist') });
      await this.audit.record(tx, {
        tenantId: actor.tenantId, userId: actor.userId,
        action: 'platform.api_token.admin_revoke', resourceType: 'api_token', resourceId: id,
        payload: { name: row.name, ownerUserId: row.userId },
      });
      return { id: row.id, revokedAt: row.revokedAt };
    });
  }

  async revokeStaleTokens(actor: AdminActor, unusedDays = 30, includeNeverExpiring = false) {
    assertManage(actor);
    const days = Math.min(365, Math.max(1, Math.floor(unusedDays)));
    const cutoff = new Date(Date.now() - days * 86400_000);
    return withTenant(this.database, actor.tenantId, async tx => {
      const rows = await tx.update(apiToken)
        .set({ revokedAt: new Date() })
        .where(and(
          eq(apiToken.tenantId, actor.tenantId),
          sql`${apiToken.revokedAt} is null`,
          sql`coalesce(${apiToken.lastUsedAt}, ${apiToken.createdAt}) < ${cutoff}`,
          includeNeverExpiring ? undefined : sql`${apiToken.expiresAt} is not null`,
        ))
        .returning({ id: apiToken.id, name: apiToken.name });
      if (rows.length) {
        await this.audit.record(tx, {
          tenantId: actor.tenantId, userId: actor.userId,
          action: 'platform.api_token.admin_revoke_stale', resourceType: 'api_token',
          payload: { unusedDays: days, includeNeverExpiring, count: rows.length, ids: rows.map(r => r.id) },
        });
      }
      return { count: rows.length, items: rows };
    });
  }
}

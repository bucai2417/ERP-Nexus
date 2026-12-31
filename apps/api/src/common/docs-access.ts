import { createHash } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { eq } from 'drizzle-orm';
import { ERROR_CODES, PERMISSIONS as P, SESSION_COOKIE } from '@nexus/shared';
import { config } from '../config';
import type { Database } from '../db/client';
import { apiToken } from '../db/schema';
import { withTenant } from '../db/tenant-tx';
import { resolveAccessSnapshot } from '../modules/identity/access';
import { sessionStore } from './session-store';

const DOCS_PATHS = ['/api/docs', '/api/docs-json', '/api/docs/static'];

function isDocsPath(path: string): boolean {
  return DOCS_PATHS.some(p => path === p || path.startsWith(`${p}/`));
}

/** Swagger 文档入口仅限管理员或审计查看角色；生产默认关闭，需显式 NEXUS_DOCS_ENABLED=true。 */
export function registerDocsAccess(server: FastifyInstance, database: Database): void {
  server.addHook('onRequest', async (req, reply) => {
    const path = req.url.split('?')[0];
    if (!isDocsPath(path)) return;
    if (config.security.production && process.env.NEXUS_DOCS_ENABLED !== 'true') {
      return reply.code(404).send({ code: 'NOT_FOUND', message: 'Not Found' });
    }
    const authHeader = req.headers.authorization;
    let tenantId: string | null = null;
    let userId: string | null = null;
    let scopes: string[] | null = null;
    let credentialVersion: string | undefined;
    if (typeof authHeader === 'string' && authHeader.toLowerCase().startsWith('bearer ')) {
      const hash = createHash('sha256').update(authHeader.slice(7).trim()).digest('hex');
      const [row] = await database.select().from(apiToken).where(eq(apiToken.tokenHash, hash)).limit(1);
      if (!row || row.revokedAt || (row.expiresAt && row.expiresAt.getTime() < Date.now())) {
        return reply.code(401).send({ code: ERROR_CODES.AUTH_SESSION_EXPIRED, message: '未登录或登录状态已过期' });
      }
      tenantId = row.tenantId;
      userId = row.userId;
      scopes = row.scopes;
    } else {
      const sid = (req.cookies as Record<string, string | undefined> | undefined)?.[SESSION_COOKIE];
      const session = sid ? await sessionStore.get(sid) : null;
      if (!session) {
        return reply.code(401).send({ code: ERROR_CODES.AUTH_SESSION_EXPIRED, message: '未登录或登录状态已过期' });
      }
      tenantId = session.tenantId;
      userId = session.userId;
      credentialVersion = session.credentialVersion;
    }
    const { access } = await withTenant(database, tenantId!, (tx) => resolveAccessSnapshot(tx, tenantId!, userId!));
    if (!access || (credentialVersion && access.credentialVersion !== credentialVersion)) {
      return reply.code(401).send({ code: ERROR_CODES.AUTH_SESSION_EXPIRED, message: '登录状态已失效，请重新登录' });
    }
    const permissions = scopes && scopes.length && !scopes.includes('*')
      ? access.permissions.filter(p => scopes!.includes(p))
      : access.permissions;
    if (!permissions.includes(P.PLATFORM_TENANT_MANAGE) && !permissions.includes(P.SYSTEM_AUDIT_VIEW)) {
      return reply.code(403).send({ code: ERROR_CODES.PERM_DENIED, message: '权限不足' });
    }
  });
}

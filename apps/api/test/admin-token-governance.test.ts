import path from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { and, eq, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PERMISSIONS as P } from '@nexus/shared';
import * as schema from '../src/db/schema';
import type { Database } from '../src/db/client';
import { AuditService } from '../src/modules/platform/audit.service';
import { AdminTokenService } from '../src/modules/platform/admin-token.service';
import { AdminTokenController } from '../src/modules/platform/admin-token.controller';

const pg = new PGlite();
const db = drizzle(pg, { schema }) as unknown as Database;
const audit = new AuditService(db);
const service = new AdminTokenService(db, audit);
const controller = new AdminTokenController(service);

let tenantId = '';
let otherTenantId = '';
let adminId = '';
let viewerId = '';
let staleId = '';
let freshId = '';

const admin = { tenantId: '', userId: '', permissions: [P.SYSTEM_AUDIT_VIEW, P.PLATFORM_TENANT_MANAGE] };
const viewer = { tenantId: '', userId: '', permissions: [P.SYSTEM_AUDIT_VIEW] };
const reqOf = (actor: typeof admin) => ({ session: { ...actor, roles: [] }, id: 'req-admin-token', ip: '127.0.0.1' } as never);

beforeAll(async () => {
  await db.execute(sql`set row_security = off`);
  await migrate(db as never, { migrationsFolder: path.resolve(__dirname, '../migrations') });
  const [t1, t2] = await db.insert(schema.tenant).values([
    { tenantCode: 'TOK-1', tenantName: 'Token 治理租户' },
    { tenantCode: 'TOK-2', tenantName: '隔离租户' },
  ]).returning();
  tenantId = t1.id;
  otherTenantId = t2.id;
  admin.tenantId = tenantId;
  viewer.tenantId = tenantId;
  const [u1, u2] = await db.insert(schema.userAccount).values([
    { loginName: 'tok-admin', displayName: 'Token 管理员', passwordHash: 'x' },
    { loginName: 'tok-viewer', displayName: '只读审计', passwordHash: 'x' },
  ]).returning();
  adminId = u1.id;
  viewerId = u2.id;
  admin.userId = adminId;
  viewer.userId = viewerId;
  await db.insert(schema.userTenantMembership).values([
    { tenantId, userId: adminId }, { tenantId, userId: viewerId },
  ]);
  const old = new Date(Date.now() - 60 * 86400_000);
  const [stale, fresh, other] = await db.insert(schema.apiToken).values([
    {
      tenantId, userId: viewerId, name: '闲置 Token', tokenPrefix: 'nxpat_stale', tokenHash: 'hash-stale',
      createdAt: old, lastUsedAt: null, expiresAt: new Date(Date.now() + 86400_000),
    },
    {
      tenantId, userId: adminId, name: '活跃 Token', tokenPrefix: 'nxpat_fresh', tokenHash: 'hash-fresh',
      lastUsedAt: new Date(),
    },
    {
      tenantId: otherTenantId, userId: viewerId, name: '他租户 Token', tokenPrefix: 'nxpat_other', tokenHash: 'hash-other',
      createdAt: old, lastUsedAt: old,
    },
  ]).returning();
  staleId = stale.id;
  freshId = fresh.id;
});

afterAll(async () => {
  await pg.close();
});

describe('管理员 API Token 治理', () => {
  it('只读审计无法查看或吊销 Token', async () => {
    await expect(controller.list(reqOf(viewer))).rejects.toMatchObject({ response: { code: 'PERM_DENIED' } });
    await expect(controller.revoke(reqOf(viewer), freshId)).rejects.toMatchObject({ response: { code: 'PERM_DENIED' } });
    await expect(controller.revokeStale(reqOf(viewer))).rejects.toMatchObject({ response: { code: 'PERM_DENIED' } });
  });

  it('列表按租户隔离并输出安全统计', async () => {
    const r = await controller.list(reqOf(admin));
    expect(r.items.length).toBe(2);
    expect(r.items.every(x => x.name !== '他租户 Token')).toBe(true);
    expect(r.stats.active).toBe(2);
    expect(r.stats.neverExpires).toBe(1);
    expect(r.stats.neverUsed).toBe(1);
  });

  it('单个吊销与批量吊销闲置 Token 均写审计', async () => {
    const one = await controller.revoke(reqOf(admin), freshId);
    expect(one.revokedAt).toBeTruthy();
    const stale = await controller.revokeStale(reqOf(admin), 30, false);
    expect(stale.count).toBe(1);
    expect(stale.items[0].id).toBe(staleId);
    const [other] = await db.select().from(schema.apiToken).where(eq(schema.apiToken.id, staleId));
    expect(other.revokedAt).toBeTruthy();
    const audits = await db.select().from(schema.auditEvent)
      .where(and(eq(schema.auditEvent.tenantId, tenantId), eq(schema.auditEvent.action, 'platform.api_token.admin_revoke_stale')));
    expect(audits.length).toBe(1);
  });
});

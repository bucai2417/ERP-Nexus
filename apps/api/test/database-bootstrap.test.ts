import path from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PERMISSIONS as P } from '@nexus/shared';
import * as schema from '../src/db/schema';
import type { Database } from '../src/db/client';
import { seedDatabase } from '../src/db/seed-core';
import { AuditService } from '../src/modules/platform/audit.service';
import { BackupService } from '../src/modules/backup/backup.service';
import { DatabaseAdminService } from '../src/modules/platform/database-admin.service';

const pg = new PGlite();
const memDb = drizzle(pg, { schema });
const db = memDb as unknown as Database;
const audit = new AuditService(db);
const backups = new BackupService(db, audit);
const admin = new DatabaseAdminService(db, audit, backups);

const manager = { tenantId: '', userId: '', permissions: [P.PLATFORM_TENANT_MANAGE] };
const viewer = { tenantId: '', userId: '', permissions: [P.SYSTEM_AUDIT_VIEW] };

beforeAll(async () => {
  await memDb.execute(sql`set row_security = off`);
  await migrate(memDb, { migrationsFolder: path.resolve(__dirname, '../migrations') });
  const [t] = await memDb.insert(schema.tenant).values({ tenantCode: 'BOOT-1', tenantName: '启动引导租户' }).returning();
  manager.tenantId = t.id;
  viewer.tenantId = t.id;
  const [u] = await memDb.insert(schema.userAccount).values([
    { loginName: 'bootstrap-admin', displayName: '启动管理员', passwordHash: 'x' },
  ]).returning();
  manager.userId = u.id;
  viewer.userId = u.id;
});

afterAll(async () => {
  await pg.close();
});

describe('database bootstrap & connection guard', () => {
  it('seeds permissions, demo tenant and admin idempotently', async () => {
    await seedDatabase(db);
    const admins = await memDb.select().from(schema.userAccount)
      .where(sql`${schema.userAccount.loginName} = 'admin'`);
    expect(admins.length).toBe(1);
    const tenants = await memDb.select().from(schema.tenant)
      .where(sql`${schema.tenant.tenantCode} = 'DEMO'`);
    expect(tenants.length).toBe(1);
    const perms = await memDb.select().from(schema.permission);
    expect(perms.length).toBeGreaterThan(60);
  });

  it('reports pglite fallback fields only to authorized managers', async () => {
    await expect(admin.status(viewer)).rejects.toMatchObject({ status: 403 });
    const status = await admin.status(manager);
    expect(status.driver).toBe('pglite');
    expect(status.mode).toBe('pglite-fallback');
    expect(typeof status.pgliteDataDir).toBe('string');
    expect(typeof status.canSwitch).toBe('boolean');
    expect(status.migrationCount).toBeGreaterThan(0);
  });
});

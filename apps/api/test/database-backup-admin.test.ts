import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { eq, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { BadRequestException } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PERMISSIONS as P } from '@nexus/shared';
import * as schema from '../src/db/schema';
import type { Database } from '../src/db/client';
import { AuditService } from '../src/modules/platform/audit.service';
import { BackupService } from '../src/modules/backup/backup.service';
import { DatabaseAdminService } from '../src/modules/platform/database-admin.service';
import { DatabaseAdminController } from '../src/modules/platform/database-admin.controller';
import { BackupController } from '../src/modules/backup/backup.controller';

const pg = new PGlite();
const db = drizzle(pg, { schema }) as unknown as Database;
const audit = new AuditService(db);
const backups = new BackupService(db, audit);
const admin = new DatabaseAdminService(db, audit, backups);
const adminController = new DatabaseAdminController(admin);
const backupController = new BackupController(backups);

const backupDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-dbadmin-'));
let tenantId = '';
let otherTenantId = '';
let adminId = '';

const manager = { tenantId: '', userId: '', permissions: [P.SYSTEM_AUDIT_VIEW, P.PLATFORM_TENANT_MANAGE, P.BACKUP_MANAGE] };
const viewer = { tenantId: '', userId: '', permissions: [P.SYSTEM_AUDIT_VIEW, P.BACKUP_MANAGE] };
const reqOf = (actor: typeof manager) => ({ session: { ...actor, roles: [] }, id: 'req-db-admin', ip: '127.0.0.1' } as never);

beforeAll(async () => {
  process.env.NEXUS_BACKUP_DIR = backupDir;
  await db.execute(sql`set row_security = off`);
  await migrate(db as never, { migrationsFolder: path.resolve(__dirname, '../migrations') });
  const [t1, t2] = await db.insert(schema.tenant).values([
    { tenantCode: 'DBA-1', tenantName: '数据库管理租户' },
    { tenantCode: 'DBA-2', tenantName: '隔离租户' },
  ]).returning();
  tenantId = t1.id;
  otherTenantId = t2.id;
  manager.tenantId = tenantId;
  viewer.tenantId = tenantId;
  const [u] = await db.insert(schema.userAccount).values([
    { loginName: 'dba-admin', displayName: '数据库管理员', passwordHash: 'x' },
  ]).returning();
  adminId = u.id;
  manager.userId = adminId;
  viewer.userId = adminId;
  await db.insert(schema.userTenantMembership).values([
    { tenantId, userId: adminId }, { tenantId: otherTenantId, userId: adminId },
  ]);
});

afterAll(async () => {
  await pg.close();
  fs.rmSync(backupDir, { recursive: true, force: true });
  delete process.env.NEXUS_BACKUP_DIR;
});

describe('database admin & backup chain', () => {
  it('rejects non-manager for status, diagnostics, test, apply and backup', async () => {
    await expect(admin.status(viewer)).rejects.toThrow();
    await expect(admin.diagnostics(viewer)).rejects.toThrow();
    await expect(admin.testConnection(viewer, 'postgresql://u:p@localhost:5432/db')).rejects.toThrow();
    await expect(admin.applyConnection(viewer, 'postgresql://u:p@localhost:5432/db')).rejects.toThrow();
    await expect(admin.createBackup(viewer)).rejects.toThrow();
    await expect(adminController.status({ session: { ...viewer, roles: [] } } as never)).rejects.toThrow();
  });

  it('validates connection URL strictly', async () => {
    for (const bad of ['mysql://localhost/db', 'postgresql://', ' postgres://localhost/db', 'postgresql://localhost/']) {
      await expect(admin.testConnection(manager, bad)).rejects.toMatchObject({ status: 400 });
    }
    const checked = await admin.testConnection(manager, 'postgresql://nobody:nobody@127.0.0.1:1/nonexistent?connect_timeout=1', 1000);
    expect(checked.ok).toBe(false);
    expect(checked.error).toBeTruthy();
  });

  it('reports status and diagnostics', async () => {
    const status = await adminController.status(reqOf(manager));
    expect(status.driver).toBe('pglite');
    expect(status.productionReady).toBe(false);
    expect(status.migrationCount).toBeGreaterThan(0);
    expect(status.serverVersion).toBeTruthy();
    expect(Number(status.databaseSize)).toBeGreaterThan(0);
    expect(status.latencyMs).toBeGreaterThanOrEqual(0);
    const diag = await adminController.diagnostics(reqOf(manager));
    expect(diag.ready).toBe(false);
    expect(diag.checks.find(c => c.name === '业务表结构')?.ok).toBe(true);
  });

  it('measures database and per-table storage sizes with permission checks', async () => {
    await expect(adminController.sizes(reqOf(viewer))).rejects.toThrow();
    const sizes = await adminController.sizes(reqOf(manager));
    expect(sizes.driver).toBe('pglite');
    expect(sizes.databaseSize).toBeGreaterThan(0);
    expect(sizes.relationBytes).toBeGreaterThan(0);
    expect(sizes.totalSize).toBeTruthy();
    expect(sizes.backupDirBytes).toBeGreaterThanOrEqual(0);
    expect(sizes.items.length).toBeGreaterThan(10);
    expect(sizes.items.some(i => i.tableName === 'tenant' && i.totalBytes > 0)).toBe(true);
    for (const item of sizes.items) {
      expect(item.tableBytes).toBeGreaterThanOrEqual(0);
      expect(item.indexBytes).toBeGreaterThanOrEqual(0);
      expect(item.totalBytes).toBeGreaterThanOrEqual(item.tableBytes);
      expect(item.totalSize).toBeTruthy();
    }
    const limited = await adminController.sizes(reqOf(manager), '3');
    expect(limited.items.length).toBe(3);
  });

  it('configures database capacity limit, warning threshold and remaining usage', async () => {

    const initial = await adminController.capacityPolicy(reqOf(manager));
    expect(initial.limitBytes).toBeNull();
    expect(initial.warnThresholdPct).toBe(80);

    const saved = await adminController.setCapacityPolicy(reqOf(manager), { limitBytes: 256 * 1024 ** 2, warnThresholdPct: 50 });
    expect(saved.limitBytes).toBe(256 * 1024 ** 2);
    expect(saved.limitSource).toBe('configured');
    expect(saved.warnThresholdPct).toBe(50);

    const sizes = await adminController.sizes(reqOf(manager), '5');
    expect(sizes.limitBytes).toBe(256 * 1024 ** 2);
    expect(sizes.remainingBytes).toBeGreaterThan(0);
    expect(sizes.usagePct).toBeGreaterThan(0);
    expect(sizes.usagePct).toBeLessThan(100);
    expect(sizes.exceeded).toBe(false);
    expect(sizes.warning).toBe(false);

    const cleared = await adminController.setCapacityPolicy(reqOf(manager), { limitBytes: null });
    expect(cleared.limitBytes).toBeNull();
    const afterClear = await adminController.sizes(reqOf(manager), '3');
    expect(afterClear.remainingBytes).toBeNull();
    expect(afterClear.usagePct).toBeNull();
  });

  it('creates, lists, imports and restores tenant backups', async () => {
    await db.insert(schema.orgUnit).values({ tenantId, unitCode: 'DBA-ORG', unitName: '测试部门', orgCode: 'DBA-ORG-1', orgName: '测试部门' });
    const row = await adminController.backup(reqOf(manager), { note: '管理员手动备份' });
    expect(row.tenantId).toBe(tenantId);
    expect(row.size).toBeGreaterThan(0);
    const list = await backupController.list(reqOf(viewer));
    expect(list.items.some(b => b.id === row.id)).toBe(true);

    const { buffer } = await backups.download(tenantId, row.id);
    const raw = buffer.toString('utf8');
    const imported = await backupController.importFile(reqOf(manager), { content: raw, note: '导入副本' });
    expect(imported.tenantId).toBe(tenantId);
    expect(imported.note).toContain('导入');

    await expect(backupController.importFile(reqOf(manager), {
      content: JSON.stringify({ version: 1, tenantId: otherTenantId, tables: {} }),
    })).rejects.toMatchObject({ status: 400 });

    await db.delete(schema.orgUnit).where(eq(schema.orgUnit.tenantId, tenantId));
    const restored = await backupController.restore(reqOf(manager), row.id);
    expect(restored.ok).toBe(true);
    const orgs = await db.select().from(schema.orgUnit).where(eq(schema.orgUnit.tenantId, tenantId));
    expect(orgs.some(o => o.orgCode === 'DBA-ORG-1')).toBe(true);
  });

  it('manages auto backup policy and prunes old backups', async () => {
    const initial = await backupController.getPolicy(reqOf(manager));
    expect(initial.enabled).toBe(false);
    const saved = await backupController.setPolicy(reqOf(manager), { enabled: true, intervalHours: 6, keepCount: 1 });
    expect(saved.enabled).toBe(true);
    expect(saved.intervalHours).toBe(6);
    const first = await backups.create(tenantId, adminId, { note: '旧备份' }, { requestId: 'test', clientIp: null });
    const second = await backups.create(tenantId, adminId, { note: '新备份' }, { requestId: 'test', clientIp: null });
    await db.update(schema.backupPolicy).set({ lastRunAt: new Date(Date.now() - 10 * 3600_000) })
      .where(eq(schema.backupPolicy.tenantId, tenantId));
    const result = await backups.runAutoBackups();
    expect(result.created).toBeGreaterThanOrEqual(1);
    expect(result.pruned).toBeGreaterThanOrEqual(1);
    expect(first.id).not.toBe(second.id);
    const list = await backups.list(tenantId);
    expect(list.items.length).toBeLessThanOrEqual(1);
  });
});

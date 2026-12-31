import { BadRequestException, ForbiddenException, HttpException, Inject, Injectable, ServiceUnavailableException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { Client } from 'pg';
import { sql } from 'drizzle-orm';
import { ERROR_CODES, PERMISSIONS as P } from '@nexus/shared';
import type { Database } from '../../db/client';
import { driver as activeDriver, persistDatabaseUrl } from '../../db/client';
import { config } from '../../config';
import { LoginRateLimiter } from '../../common/login-rate-limit';
import { t } from '../../common/i18n';
import { withTenant } from '../../db/tenant-tx';
import { DATABASE } from './database.token';
import { AuditService } from './audit.service';
import { BackupService } from '../backup/backup.service';

export interface DatabaseAdminActor {
  tenantId: string;
  userId: string;
  permissions: string[];
}

const VALID_URL = /^postgres(?:ql)?:\/\//i;

function rowsOf<T>(res: unknown): T[] {
  if (Array.isArray(res)) return res as T[];
  return ((res as { rows?: T[] } | null)?.rows ?? []) as T[];
}

function assertCanManage(actor: DatabaseAdminActor) {
  if (!actor.permissions.includes(P.PLATFORM_TENANT_MANAGE)) {
    throw new ForbiddenException({ code: ERROR_CODES.PERM_DENIED, message: t('err.insufficient-permission') });
  }
}

function parseConnectionUrl(raw: string): URL {
  if (!VALID_URL.test(raw) || raw.length > 1000) {
    throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message: t('err.dbAdmin.invalidUrl') });
  }
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message: t('err.dbAdmin.invalidUrl') });
  }
  if (!url.hostname || !url.pathname.slice(1)) {
    throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message: t('err.dbAdmin.invalidUrl') });
  }
  if (url.searchParams.has('sslmode') && !['disable', 'allow', 'prefer', 'require', 'verify-ca', 'verify-full'].includes(url.searchParams.get('sslmode')!)) {
    throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message: t('err.dbAdmin.invalidUrl') });
  }
  return url;
}

@Injectable()
export class DatabaseAdminService {
  private readonly connectionLimiter = new LoginRateLimiter(
    12,
    300,
    config.sessionDriver === 'redis' ? config.redisUrl : undefined,
    'dbadmin:connection',
  );

  constructor(
    @Inject(DATABASE) private readonly database: Database,
    private readonly audit: AuditService,
    private readonly backups: BackupService,
  ) {}

  private async assertConnectionRate(actor: DatabaseAdminActor): Promise<void> {
    try {
      await this.connectionLimiter.consume(createHash('sha256').update(actor.userId).digest('hex'));
    } catch (err) {
      if (err instanceof HttpException && err.getStatus() === 429) {
        throw new HttpException({
          code: 'DBADMIN_TOO_MANY_ATTEMPTS',
          message: t('err.dbAdmin.tooManyAttempts'),
        }, 429);
      }
      throw err;
    }
  }

  async status(actor: DatabaseAdminActor) {
    assertCanManage(actor);
    let serverVersion: string | null = null;
    let latencyMs: number | null = null;
    let poolMax = Number(process.env.NEXUS_PG_POOL_MAX ?? 20);
    let connections: { total: number; active: number; idle: number } | null = null;
    let databaseSize: string | null = null;
    const t0 = Date.now();
    const res = await this.database.execute(sql`select version() as v, pg_database_size(current_database()) as size`);
    latencyMs = Date.now() - t0;
    const row = rowsOf<{ v: string; size: string }>(res)[0];
    serverVersion = row?.v ?? null;
    databaseSize = row?.size ?? null;
    if (activeDriver === 'postgres') {
      try {
        const stat = await this.database.execute(sql`
          select count(*)::int as total,
            count(*) filter (where state = 'active')::int as active,
            count(*) filter (where state = 'idle')::int as idle
          from pg_stat_activity where datname = current_database()
        `);
        const s = rowsOf<Record<string, number>>(stat)[0];
        connections = { total: s?.total ?? 0, active: s?.active ?? 0, idle: s?.idle ?? 0 };
      } catch {
        connections = null;
      }
    }
    return {
      driver: activeDriver,
      mode: config.databaseUrl ? 'external' : 'pglite-fallback',
      configured: Boolean(config.databaseUrl),
      serverVersion,
      databaseSize,
      latencyMs,
      poolMax,
      connections,
      sessionDriver: config.sessionDriver,
      migrationCount: this.migrationCount(),
      productionReady: activeDriver === 'postgres' && config.sessionDriver === 'redis',
      pgliteDataDir: activeDriver === 'pglite' ? (process.env.PGLITE_DIR || '.data/pglite') : null,
      canSwitch: process.env.NODE_ENV !== 'production' && activeDriver !== 'postgres',
    };
  }

  private migrationCount(): number {
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const fs = require('node:fs') as typeof import('node:fs');
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const path = require('node:path') as typeof import('node:path');
      const candidates = [
        path.resolve(process.cwd(), 'migrations/meta/_journal.json'),
        path.resolve(process.cwd(), '../../migrations/meta/_journal.json'),
        path.resolve(process.cwd(), '../../../apps/api/migrations/meta/_journal.json'),
        path.resolve(__dirname, '../../../migrations/meta/_journal.json'),
      ];
      for (const file of candidates) {
        if (!fs.existsSync(file)) continue;
        return (JSON.parse(fs.readFileSync(file, 'utf8')).entries ?? []).length as number;
      }
      return 0;
    } catch {
      return 0;
    }
  }

  async testConnection(actor: DatabaseAdminActor, rawUrl: string, connectTimeoutMs = 5000) {
    assertCanManage(actor);
    await this.assertConnectionRate(actor);
    const url = parseConnectionUrl(rawUrl);
    return this.probeConnection(url, connectTimeoutMs);
  }

  private async probeConnection(url: URL, connectTimeoutMs: number) {
    const timeout = Math.min(15000, Math.max(1000, Math.floor(connectTimeoutMs)));
    const client = new Client({ connectionString: url.toString(), connectionTimeoutMillis: timeout });
    try {
      const t0 = Date.now();
      await client.connect();
      await client.query('select 1');
      const res = await client.query<{ v: string; size: string; rls: boolean }>(
        `select version() as v, pg_database_size(current_database()) as size`,
      );
      await client.query(`select tablename from pg_tables where schemaname='public' limit 1`);
      const latencyMs = Date.now() - t0;
      return { ok: true, latencyMs, serverVersion: res.rows[0]?.v ?? null, databaseSize: res.rows[0]?.size ?? null };
    } catch (err) {
      return {
        ok: false,
        latencyMs: null,
        error: (err instanceof Error ? err.message : String(err)).slice(0, 300),
      };
    } finally {
      await client.end().catch(() => undefined);
    }
  }

  async applyConnection(actor: DatabaseAdminActor, rawUrl: string) {
    assertCanManage(actor);
    await this.assertConnectionRate(actor);
    const url = parseConnectionUrl(rawUrl);
    const checked = await this.probeConnection(url, 5000);
    if (!checked.ok) throw new ServiceUnavailableException({ code: 'DB_CONNECT_FAILED', message: checked.error ?? t('err.dbAdmin.connectFailed') });
    persistDatabaseUrl(url.toString());
    await withTenant(this.database, actor.tenantId, (tx) => this.audit.record(tx, {
      tenantId: actor.tenantId, userId: actor.userId,
      action: 'platform.database.config_update',
      resourceType: 'database_config',
      payload: { host: url.host, database: url.pathname.slice(1), sslmode: url.searchParams.get('sslmode') ?? 'default' },
    }));
    return {
      applied: true,
      requiresRestart: true,
      hint: t('err.dbAdmin.restartRequired'),
      tested: checked,
    };
  }

  /** 管理员手动创建租户逻辑备份，复用 BackupService 的 PG/PGlite 通用导出。 */
  async createBackup(actor: DatabaseAdminActor, note?: string) {
    assertCanManage(actor);
    return this.backups.create(actor.tenantId, actor.userId, { note }, {
      requestId: 'db-admin', clientIp: null,
    });
  }

  /** 当前库所有业务表占用排行（含表本身、索引与 TOAST），用 pg_total_relation_size 实测。 */
  async tableSizes(actor: DatabaseAdminActor, limit = 200) {
    assertCanManage(actor);
    const cap = Math.min(500, Math.max(1, Math.floor(Number.isFinite(limit) ? limit : 200)));
    const res = await this.database.execute(sql`
      select c.relname as table_name,
        c.reltuples::bigint as estimated_rows,
        coalesce(pg_total_relation_size(c.oid), 0)::bigint as total_bytes,
        coalesce(pg_relation_size(c.oid), 0)::bigint as table_bytes,
        coalesce(pg_indexes_size(c.oid), 0)::bigint as index_bytes,
        pg_size_pretty(coalesce(pg_total_relation_size(c.oid), 0)) as total_size
      from pg_class c
      join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relkind in ('r', 'p', 'm')
      order by total_bytes desc, c.relname
      limit ${cap}
    `);
    const items = rowsOf<{
      table_name: string; estimated_rows: string | number; total_bytes: string | number;
      table_bytes: string | number; index_bytes: string | number; total_size: string;
    }>(res).map(r => ({
      tableName: r.table_name,
      estimatedRows: Math.max(0, Number(r.estimated_rows ?? 0)),
      totalBytes: Number(r.total_bytes ?? 0),
      tableBytes: Number(r.table_bytes ?? 0),
      indexBytes: Number(r.index_bytes ?? 0),
      totalSize: r.total_size,
    }));
    const totalBytes = items.reduce((sum, i) => sum + i.totalBytes, 0);
    const sizeRow = rowsOf<{ size: string; pretty: string }>(await this.database.execute(sql`
      select pg_database_size(current_database()) as size,
        pg_size_pretty(pg_database_size(current_database())) as pretty
    `))[0];
    const databaseSize = Number(sizeRow?.size ?? 0);
    const policy = await this.capacityPolicy();
    const limitBytes = policy?.limitBytes ?? this.defaultLimitBytes();
    const usagePct = limitBytes && limitBytes > 0 ? Math.min(100, (databaseSize / limitBytes) * 100) : null;
    const warnThresholdPct = policy?.warnThresholdPct ?? 80;
    return {
      driver: activeDriver,
      databaseSize,
      relationBytes: totalBytes,
      totalSize: sizeRow?.pretty ?? '0 bytes',
      backupDirBytes: this.backupDirBytes(),
      limitBytes,
      limitSource: policy?.limitBytes ? 'configured' : 'environment',
      warnThresholdPct,
      remainingBytes: limitBytes && limitBytes > 0 ? Math.max(0, limitBytes - databaseSize) : null,
      usagePct: usagePct === null ? null : Math.round(usagePct * 10) / 10,
      exceeded: usagePct !== null && usagePct >= 100,
      warning: usagePct !== null && usagePct >= warnThresholdPct,
      items,
    };
  }

  private defaultLimitBytes(): number | null {
    const raw = process.env.NEXUS_DB_SIZE_LIMIT_BYTES;
    if (!raw) return null;
    const n = Number(raw);
    return Number.isFinite(n) && n > 0 ? Math.floor(n) : null;
  }

  private async capacityPolicy() {
    const res = await this.database.execute(sql`select limit_bytes, warn_threshold_pct from database_capacity_policy where id = 1`);
    const row = rowsOf<{ limit_bytes: string | number | null; warn_threshold_pct: number }>(res)[0];
    if (!row) return null;
    return {
      limitBytes: row.limit_bytes === null || row.limit_bytes === undefined ? null : Number(row.limit_bytes),
      warnThresholdPct: Number(row.warn_threshold_pct ?? 80),
    };
  }

  async getCapacityPolicy(actor: DatabaseAdminActor) {
    assertCanManage(actor);
    const policy = await this.capacityPolicy();
    return {
      limitBytes: policy?.limitBytes ?? this.defaultLimitBytes(),
      limitSource: policy?.limitBytes ? 'configured' : 'environment',
      warnThresholdPct: policy?.warnThresholdPct ?? 80,
    };
  }

  async setCapacityPolicy(actor: DatabaseAdminActor, input: { limitBytes?: number | null; warnThresholdPct?: number }) {
    assertCanManage(actor);
    const limitBytes = input.limitBytes === null ? null : input.limitBytes;
    if (limitBytes !== null && limitBytes !== undefined && (!Number.isSafeInteger(limitBytes) || limitBytes < 1024 * 1024)) {
      throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message: t('err.dbAdmin.invalidLimit') });
    }
    const warnThresholdPct = input.warnThresholdPct ?? 80;
    if (!Number.isInteger(warnThresholdPct) || warnThresholdPct < 1 || warnThresholdPct > 100) {
      throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message: t('err.dbAdmin.invalidThreshold') });
    }
    await this.database.execute(sql`
      insert into database_capacity_policy (id, limit_bytes, warn_threshold_pct, updated_by, updated_at)
      values (1, ${limitBytes ?? null}, ${warnThresholdPct}, ${actor.userId}, now())
      on conflict (id) do update set
        limit_bytes = excluded.limit_bytes,
        warn_threshold_pct = excluded.warn_threshold_pct,
        updated_by = excluded.updated_by,
        updated_at = now()
    `);
    await withTenant(this.database, actor.tenantId, (tx) => this.audit.record(tx, {
      tenantId: actor.tenantId, userId: actor.userId,
      action: 'platform.database.capacity_policy_update',
      resourceType: 'database_capacity_policy',
      resourceId: '1',
      payload: { limitBytes, warnThresholdPct },
    }));
    return this.getCapacityPolicy(actor);
  }

  private backupDirBytes(): number {
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const fs = require('node:fs') as typeof import('node:fs');
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const path = require('node:path') as typeof import('node:path');
      const root = process.env.NEXUS_BACKUP_DIR || path.resolve(process.cwd(), '.data/backups');
      if (!fs.existsSync(root)) return 0;
      let total = 0;
      for (const name of fs.readdirSync(root)) {
        const stat = fs.statSync(path.join(root, name));
        if (stat.isFile()) total += stat.size;
      }
      return total;
    } catch {
      return 0;
    }
  }

  async diagnostics(actor: DatabaseAdminActor) {
    assertCanManage(actor);
    const checks: { name: string; ok: boolean; detail: string }[] = [];
    checks.push({
      name: 'PostgreSQL 连接池',
      ok: activeDriver === 'postgres',
      detail: activeDriver === 'postgres' ? `pg.Pool(max=${Number(process.env.NEXUS_PG_POOL_MAX ?? 20)})` : '当前为 PGlite 单连接回退，仅用于本机开发',
    });
    checks.push({
      name: 'Redis 会话驱动',
      ok: config.sessionDriver === 'redis',
      detail: config.sessionDriver === 'redis' ? 'Redis 会话已启用' : '内存会话仅适用于单实例开发环境',
    });
    checks.push({
      name: '生产安全配置',
      ok: process.env.NODE_ENV !== 'production' || Boolean(process.env.NEXUS_PUBLIC_ORIGIN && process.env.NEXUS_SECRET_KEY && process.env.NEXUS_SECRET_KEY.length >= 32),
      detail: process.env.NODE_ENV === 'production' ? '生产变量已校验' : '非生产模式',
    });
    const count = await this.database.execute(sql`
      select count(*)::int as n from information_schema.tables where table_schema = 'public'
    `);
    const tableCount = Number(rowsOf<{ n: number }>(count)[0]?.n ?? 0);
    checks.push({ name: '业务表结构', ok: tableCount > 0, detail: `public schema 共 ${tableCount} 张表` });
    return { checks, ready: checks.every(c => c.ok) };
  }
}

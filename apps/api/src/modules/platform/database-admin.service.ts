import { BadRequestException, ForbiddenException, Inject, Injectable, ServiceUnavailableException } from '@nestjs/common';
import { Client } from 'pg';
import { sql } from 'drizzle-orm';
import { ERROR_CODES, PERMISSIONS as P } from '@nexus/shared';
import type { Database } from '../../db/client';
import { driver as activeDriver, persistDatabaseUrl } from '../../db/client';
import { config } from '../../config';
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
  constructor(
    @Inject(DATABASE) private readonly database: Database,
    private readonly audit: AuditService,
    private readonly backups: BackupService,
  ) {}

  async status(actor: DatabaseAdminActor) {
    assertCanManage(actor);
    let serverVersion: string | null = null;
    let latencyMs: number | null = null;
    let poolMax = Number(process.env.NEXUS_PG_POOL_MAX ?? 20);
    let connections: { total: number; active: number; idle: number } | null = null;
    let databaseSize: string | null = null;
    if (activeDriver === 'postgres') {
      const t0 = Date.now();
      const res = await this.database.execute(sql`select version() as v, pg_database_size(current_database()) as size`);
      latencyMs = Date.now() - t0;
      const row = rowsOf<{ v: string; size: string }>(res)[0];
      serverVersion = row?.v ?? null;
      databaseSize = row?.size ?? null;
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
    const url = parseConnectionUrl(rawUrl);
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
    const url = parseConnectionUrl(rawUrl);
    const checked = await this.testConnection(actor, url.toString());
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

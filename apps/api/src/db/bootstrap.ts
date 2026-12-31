import fs from 'node:fs';
import path from 'node:path';
import { sql } from 'drizzle-orm';
import { config } from '../config';
import { db, driver } from './client';
import type { Database } from './client';

const BOOTSTRAP_LOCK_KEY = "hashtext('nexus_bootstrap')";

export function migrationsFolder(): string {
  const candidates = [
    path.resolve(process.cwd(), 'migrations/meta/_journal.json'),
    path.resolve(__dirname, '../../migrations/meta/_journal.json'),
  ].map((file) => path.dirname(file));
  return candidates.find((dir) => fs.existsSync(path.join(dir, 'meta/_journal.json')))
    ?? path.resolve(process.cwd(), 'migrations');
}

async function withBootstrapLock<T>(fn: () => Promise<T>): Promise<T> {
  if (driver !== 'postgres') return fn();
  await db.execute(sql`select pg_advisory_lock(${sql.raw(BOOTSTRAP_LOCK_KEY)})`);
  try {
    return await fn();
  } finally {
    await db.execute(sql`select pg_advisory_unlock(${sql.raw(BOOTSTRAP_LOCK_KEY)})`).catch(() => undefined);
  }
}

/** 启动前幂等执行迁移与基础种子；多实例 PostgreSQL 通过 advisory lock 串行化。 */
export async function bootstrapDatabase(database: Database = db, targetDriver = driver): Promise<void> {
  if (process.env.NEXUS_OPENAPI_ONLY === '1') return;
  const run = async () => {
    // 迁移账号为表 owner，关闭 RLS 以免策略影响 DDL/种子
    await database.execute(sql`set row_security = off`);
    const folder = migrationsFolder();
    if (targetDriver === 'postgres') {
      const { migrate } = await import('drizzle-orm/node-postgres/migrator');
      await migrate(database, { migrationsFolder: folder });
    } else {
      const { migrate } = await import('drizzle-orm/pglite/migrator');
      await migrate(database as never, { migrationsFolder: folder });
    }
    const { seedDatabase } = await import('./seed-core');
    await seedDatabase(database);
  };
  if (targetDriver === 'postgres' && database === db) {
    await withBootstrapLock(run);
  } else {
    await run();
  }
}

export function bootstrapMode() {
  return {
    driver,
    mode: config.databaseUrl ? 'external' : 'pglite-fallback',
  };
}

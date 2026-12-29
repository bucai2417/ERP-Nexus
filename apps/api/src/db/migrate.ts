import fs from 'node:fs';
import path from 'node:path';
import { sql } from 'drizzle-orm';
import { config } from '../config';

async function main(): Promise<void> {
  const candidates = [
    path.resolve(process.cwd(), 'migrations/meta/_journal.json'),
    path.resolve(__dirname, '../../migrations/meta/_journal.json'),
  ].map(p => path.dirname(p));
  const migrationsFolder = candidates.find(dir => fs.existsSync(path.join(dir, 'meta/_journal.json')))
    ?? path.resolve(process.cwd(), 'migrations');
  const { db, driver } = await import('./client');
  // 迁移账号为表 owner，关闭 RLS 以免策略影响 DDL/种子
  await db.execute(sql`set row_security = off`);
  if (config.databaseUrl) {
    const { migrate } = await import('drizzle-orm/node-postgres/migrator');
    await migrate(db, { migrationsFolder });
  } else {
    const { migrate } = await import('drizzle-orm/pglite/migrator');
    await migrate(db as never, { migrationsFolder });
  }
  console.log(`[migrate] migrations applied, driver=${driver}`);
  process.exit(0);
}

main().catch((err) => {
  console.error('[migrate] failed:', err);
  process.exit(1);
});

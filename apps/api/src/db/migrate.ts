import { sql } from 'drizzle-orm';
import { db, driver } from './client';
import { migrationsFolder } from './bootstrap';

async function main(): Promise<void> {
  const folder = migrationsFolder();
  // 迁移账号为表 owner，关闭 RLS 以免策略影响 DDL/种子
  await db.execute(sql`set row_security = off`);
  if (driver === 'postgres') {
    const { migrate } = await import('drizzle-orm/node-postgres/migrator');
    await migrate(db, { migrationsFolder: folder });
  } else {
    const { migrate } = await import('drizzle-orm/pglite/migrator');
    await migrate(db as never, { migrationsFolder: folder });
  }
  console.log(`[migrate] migrations applied, driver=${driver}`);
  process.exit(0);
}

main().catch((err) => {
  console.error('[migrate] failed:', err);
  process.exit(1);
});

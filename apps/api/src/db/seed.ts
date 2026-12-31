import { sql } from 'drizzle-orm';
import { db } from './client';
import { seedDatabase } from './seed-core';

async function main(): Promise<void> {
  await db.execute(sql`set row_security = off`);
  await seedDatabase(db);
  process.exit(0);
}

main().catch((err) => {
  console.error('[seed] failed:', err);
  process.exit(1);
});

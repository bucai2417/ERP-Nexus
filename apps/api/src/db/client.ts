import fs from 'node:fs';
import path from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { vector } from '@electric-sql/pglite/vector';
import { drizzle as drizzlePg, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { drizzle as drizzlePglite } from 'drizzle-orm/pglite';
import { Pool } from 'pg';
import { config } from '../config';
import * as schema from './schema';

export type Database = NodePgDatabase<typeof schema>;

function createDb(): { db: Database; driver: 'postgres' | 'pglite' } {
  if (process.env.NEXUS_OPENAPI_ONLY === '1') {
    return { db: drizzlePglite(new PGlite({ extensions: { vector } }), { schema }) as unknown as Database, driver: 'pglite' };
  }
  if (config.databaseUrl) {
    const pool = new Pool({ connectionString: config.databaseUrl });
    return { db: drizzlePg(pool, { schema }), driver: 'postgres' };
  }
  const dataDir = path.resolve(process.cwd(), process.env.PGLITE_DIR || '.data/pglite');
  fs.mkdirSync(dataDir, { recursive: true });
  const client = new PGlite(dataDir, { extensions: { vector } });
  return { db: drizzlePglite(client, { schema }) as unknown as Database, driver: 'pglite' };
}

const created = createDb();

export const db: Database = created.db;
export const driver: 'postgres' | 'pglite' = created.driver;

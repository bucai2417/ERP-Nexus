import { pgTable, bigint, integer, timestamp, uuid } from 'drizzle-orm/pg-core';

export const databaseCapacityPolicy = pgTable('database_capacity_policy', {
  id: integer('id').primaryKey(),
  limitBytes: bigint('limit_bytes', { mode: 'number' }),
  warnThresholdPct: integer('warn_threshold_pct').notNull().default(80),
  updatedBy: uuid('updated_by'),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

import { sql } from 'drizzle-orm';
import type { Database } from './client';

/**
 * 在租户上下文中执行事务：SET LOCAL app.tenant_id 供 RLS 策略使用（规格书 53C.3）。
 * 业务查询仍必须显式带 tenant_id 条件（服务层校验，53C.2）。
 */
export async function withTenant<T>(
  database: Database,
  tenantId: string,
  fn: (tx: Database) => Promise<T>,
): Promise<T> {
  return database.transaction(async (tx) => {
    await tx.execute(sql`select set_config('app.tenant_id', ${tenantId}, true)`);
    return fn(tx as unknown as Database);
  }) as Promise<T>;
}

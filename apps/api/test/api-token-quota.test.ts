import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as schema from '../src/db/schema';
import type { Database } from '../src/db/client';
import { ApiTokenRateLimiter } from '../src/common/api-token-rate-limit';
import { assertSafeOutboundUrl, isPrivateOutboundAddress } from '../src/common/safe-outbound';

const pg = new PGlite();
const memory = drizzle(pg, { schema });
const db = memory as unknown as Database;

beforeAll(async () => {
  await migrate(memory, { migrationsFolder: path.resolve(__dirname, '../migrations') });
  await db.execute(sql`set row_security = off`);
}, 30000);
afterAll(() => pg.close());

describe('API Token 配额与出站安全', () => {
  it('每分钟与每日配额原子计数，超限 429，0 表示不限', async () => {
    const limiter = new ApiTokenRateLimiter(undefined);
    const id = randomUUID();
    for (let i = 0; i < 2; i++) await expect(limiter.consume(id, 2, 3)).resolves.toBeUndefined();
    await expect(limiter.consume(id, 2, 3)).rejects.toMatchObject({ status: 429 });
    await expect(limiter.consume(id, 0, 0)).resolves.toBeUndefined();
    limiter.close();
  });

  it('迁移 0082 创建配额列与用量日志表并启用 RLS', async () => {
    const [tenant] = await db.insert(schema.tenant).values({ tenantCode: 'QUOTA-1', tenantName: '配额租户' }).returning();
    const [token] = await db.insert(schema.apiToken).values({
      tenantId: tenant.id, userId: randomUUID(), name: '集成 Token', tokenPrefix: 'nxpat_abc', tokenHash: 'a'.repeat(64),
      rateLimitPerMinute: 60, dailyQuota: 1000,
    }).returning();
    expect(token.callCount).toBe(0);
    expect(token.rateLimitPerMinute).toBe(60);
    await db.insert(schema.apiTokenUsageLog).values({
      tenantId: tenant.id, tokenId: token.id, method: 'GET', route: '/api/v1/sales/orders',
      statusCode: 200, durationMs: 12, requestId: 'req-1',
    });
    const [row] = await db.select().from(schema.apiTokenUsageLog).where(eq(schema.apiTokenUsageLog.tenantId, tenant.id));
    expect(row.route).toBe('/api/v1/sales/orders');
    const policies = await db.execute(sql`select relrowsecurity from pg_class where relname='api_token_usage_log'`);
    expect((policies as unknown as { rows: { relrowsecurity: boolean }[] }).rows[0].relrowsecurity).toBe(true);
  });

  it('出站地址拦截环回、内网与元数据地址', async () => {
    expect(isPrivateOutboundAddress('http://127.0.0.1/hook')).toBe(true);
    expect(isPrivateOutboundAddress('http://169.254.169.254/latest')).toBe(true);
    expect(isPrivateOutboundAddress('http://10.0.0.8/api')).toBe(true);
    expect(isPrivateOutboundAddress('https://api.example.com/v1')).toBe(false);
    await expect(assertSafeOutboundUrl('http://169.254.169.254/latest/meta-data')).rejects.toThrow();
    await expect(assertSafeOutboundUrl('file:///etc/passwd')).rejects.toThrow();
    await expect(assertSafeOutboundUrl('https://api.example.com/v1')).resolves.toBeInstanceOf(URL);
  });
});

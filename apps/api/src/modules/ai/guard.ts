import { and, eq, sql } from 'drizzle-orm';
import type { Database } from '../../db/client';
import { aiUsageDaily } from '../../db/schema';
import { withTenant } from '../../db/tenant-tx';

export interface GuardState {
  signatures: Map<string, number>;
  failures: Map<string, number>;
}

export function createGuardState(): GuardState {
  return { signatures: new Map(), failures: new Map() };
}

export function detectLoop(state: GuardState, signature: string, limit = 3): boolean {
  const count = (state.signatures.get(signature) ?? 0) + 1;
  state.signatures.set(signature, count);
  return count >= limit;
}

export function detectRepeatedFailure(state: GuardState, tool: string, limit = 3): boolean {
  const count = (state.failures.get(tool) ?? 0) + 1;
  state.failures.set(tool, count);
  return count >= limit;
}

export function resetFailures(state: GuardState, tool: string) {
  state.failures.delete(tool);
}

export async function checkDailyQuota(
  db: Database, tenantId: string, userId: string, dailyTokenLimit: number,
): Promise<{ allowed: boolean; used: number; limit: number }> {
  const usageDate = new Date().toISOString().slice(0, 10);
  return withTenant(db, tenantId, async tx => {
    await tx.execute(sqlUser(userId));
    const [row] = await tx.insert(aiUsageDaily)
      .values({ tenantId, userId, usageDate, inputTokens: 0, outputTokens: 0, requestCount: 0 })
      .onConflictDoNothing()
      .returning();
    const current = row ?? (await tx.select().from(aiUsageDaily).where(andDay(tenantId, userId, usageDate)).limit(1))[0];
    const used = (current?.inputTokens ?? 0) + (current?.outputTokens ?? 0);
    return { allowed: used < dailyTokenLimit, used, limit: dailyTokenLimit };
  });
}

export async function recordTokenUsage(
  db: Database, tenantId: string, userId: string, inputTokens: number, outputTokens: number,
) {
  const usageDate = new Date().toISOString().slice(0, 10);
  return withTenant(db, tenantId, async tx => {
    await tx.execute(sqlUser(userId));
    await tx.insert(aiUsageDaily)
      .values({ tenantId, userId, usageDate, inputTokens, outputTokens, requestCount: 1 })
      .onConflictDoUpdate({
        target: [aiUsageDaily.tenantId, aiUsageDaily.userId, aiUsageDaily.usageDate],
        set: {
          inputTokens: sqlInc(aiUsageDaily.inputTokens, inputTokens),
          outputTokens: sqlInc(aiUsageDaily.outputTokens, outputTokens),
          requestCount: sqlInc(aiUsageDaily.requestCount, 1),
          updatedAt: new Date(),
        },
      });
  });
}

function andDay(tenantId: string, userId: string, usageDate: string) {
  return and(eq(aiUsageDaily.tenantId, tenantId), eq(aiUsageDaily.userId, userId), eq(aiUsageDaily.usageDate, usageDate));
}
function sqlUser(userId: string) {
  return sql`select set_config('app.user_id', ${userId}, true)`;
}
function sqlInc(column: unknown, delta: number) {
  return sql`${column} + ${delta}`;
}

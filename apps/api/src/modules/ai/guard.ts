import { and, eq, sql } from 'drizzle-orm';
import type { Database } from '../../db/client';
import { aiModelUsageDaily, aiUsageDaily } from '../../db/schema';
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

export interface UsageDimension {
  providerId?: string | null;
  providerName?: string;
  model?: string;
  inputPrice?: string;
  outputPrice?: string;
}

/** 按每百万 token 单价（USD）计算成本，返回整数微美元（1e-6 USD），全程整数运算避免浮点误差。 */
export function costMicrosFor(tokens: number, pricePerMillion: string | undefined | null): number {
  const raw = (pricePerMillion ?? '').trim();
  if (!raw) return 0;
  const match = /^(\d{1,8})(?:\.(\d{1,4}))?$/.exec(raw);
  if (!match) return 0;
  const fraction = (match[2] ?? '').padEnd(4, '0');
  const units = BigInt(match[1]) * 10000n + BigInt(fraction);
  const micros = (BigInt(Math.max(0, Math.floor(tokens))) * units + 5000n) / 10000n;
  return Number(micros);
}

export async function recordTokenUsage(
  db: Database, tenantId: string, userId: string, inputTokens: number, outputTokens: number,
  dimension?: UsageDimension,
) {
  const usageDate = new Date().toISOString().slice(0, 10);
  const costMicros = dimension?.model
    ? costMicrosFor(inputTokens, dimension.inputPrice) + costMicrosFor(outputTokens, dimension.outputPrice)
    : 0;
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
    if (dimension?.model) {
      const providerId = dimension.providerId ?? null;
      const providerKey = providerId ?? 'env';
      const providerName = dimension.providerName ?? (providerId ? '' : 'env');
      await tx.insert(aiModelUsageDaily)
        .values({
          tenantId, userId, usageDate, providerKey, providerId, providerName,
          model: dimension.model, inputTokens, outputTokens, requestCount: 1, costMicros,
        })
        .onConflictDoUpdate({
          target: [
            aiModelUsageDaily.tenantId, aiModelUsageDaily.userId, aiModelUsageDaily.usageDate,
            aiModelUsageDaily.providerKey, aiModelUsageDaily.model,
          ],
          set: {
            inputTokens: sqlInc(aiModelUsageDaily.inputTokens, inputTokens),
            outputTokens: sqlInc(aiModelUsageDaily.outputTokens, outputTokens),
            requestCount: sqlInc(aiModelUsageDaily.requestCount, 1),
            costMicros: sqlInc(aiModelUsageDaily.costMicros, costMicros),
            providerName: dimension.providerName ?? sql`${aiModelUsageDaily.providerName}`,
            updatedAt: new Date(),
          },
        });
    }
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

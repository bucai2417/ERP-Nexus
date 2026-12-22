import { createHash } from 'node:crypto';
import { ConflictException } from '@nestjs/common';
import { ERROR_CODES } from '@nexus/shared';
import { and, eq, lt } from 'drizzle-orm';
import type { Database } from '../db/client';
import { idempotencyKey } from '../db/schema';
import { t } from '../common/i18n';

export async function idempotent<T>(tx: Database, tenantId: string, key: string | undefined, request: unknown, apply: () => Promise<T>): Promise<T> {
  if (!key) return apply();
  const scope = and(eq(idempotencyKey.tenantId, tenantId), eq(idempotencyKey.key, key));
  const requestHash = createHash('sha256').update(JSON.stringify(request)).digest('hex');
  await tx.delete(idempotencyKey).where(and(scope, lt(idempotencyKey.expiresAt, new Date())));
  const [claim] = await tx.insert(idempotencyKey).values({
    tenantId, key, requestHash, expiresAt: new Date(Date.now() + 86400000),
  }).onConflictDoNothing().returning({ id: idempotencyKey.id });
  if (!claim) {
    const [prior] = await tx.select().from(idempotencyKey).where(scope);
    if (prior.requestHash !== requestHash || !prior.responseStatus) {
      throw new ConflictException({ code: ERROR_CODES.CONFLICT_IDEMPOTENCY, message: t('err.this-idempotency-key-was-already-used-for-anot') });
    }
    return prior.responseBody as T;
  }
  const response = await apply();
  await tx.update(idempotencyKey).set({ responseBody: response, responseStatus: 201 }).where(scope);
  return response;
}

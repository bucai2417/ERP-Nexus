import { and, eq, sql } from 'drizzle-orm';
import type { Database } from '../db/client';
import { documentSequence } from '../db/schema';

/** 单据编号生成（规格 53C.5）：document_sequence 单行 UPDATE 递增，格式 PREFIX-YYYYMM-0001 */
export async function nextDocumentNo(tx: Database, tenantId: string, scope: string, prefix: string): Promise<string> {
  const now = new Date();
  const periodKey = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}`;
  await tx.insert(documentSequence).values({ tenantId, scope, periodKey, nextVal: 1 }).onConflictDoNothing();
  const [row] = await tx
    .update(documentSequence)
    .set({ nextVal: sql`${documentSequence.nextVal} + 1` })
    .where(
      and(
        eq(documentSequence.tenantId, tenantId),
        eq(documentSequence.scope, scope),
        eq(documentSequence.periodKey, periodKey),
      ),
    )
    .returning();
  const seq = (row?.nextVal ?? 1) - 1;
  return `${prefix}-${periodKey}-${String(seq).padStart(4, '0')}`;
}

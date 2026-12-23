import { eq, isNull, type SQL } from 'drizzle-orm';
import type { PgColumn } from 'drizzle-orm/pg-core';

/**
 * 账套条件：
 * - string：指定法人账套
 * - null：共享账套（legal_entity_id IS NULL）
 * - undefined：不限制账套（仅用于内部跨账套汇总或显式声明的场景；HTTP 层必须显式传当前账套）
 */
export function legalEntityCond(column: PgColumn, legalEntityId: string | null | undefined): SQL | undefined {
  if (legalEntityId === undefined) return undefined;
  return legalEntityId === null ? isNull(column) : eq(column, legalEntityId);
}

/** 凭证编号序列按账套隔离：共享账套沿用原 JOURNAL_ENTRY，具名法人使用独立序列。 */
export function journalSequenceScope(legalEntityId: string | null | undefined): string {
  return legalEntityId ? `JOURNAL_ENTRY:${legalEntityId}` : 'JOURNAL_ENTRY';
}

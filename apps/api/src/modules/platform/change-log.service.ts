import { Inject, Injectable } from '@nestjs/common';
import { and, desc, eq, sql } from 'drizzle-orm';
import type { Database } from '../../db/client';
import { fieldChangeLog, userAccount } from '../../db/schema';
import { withTenant } from '../../db/tenant-tx';
import { DATABASE } from './database.token';

export interface ChangeLogEntryInput {
  field: string;
  fieldLabel?: string | null;
  oldValue?: unknown;
  newValue?: unknown;
}

function valueText(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  if (value instanceof Date) return value.toISOString();
  return JSON.stringify(value);
}

/** 字段级变更历史：由业务事务同事务写入，详情页按实体回放。 */
@Injectable()
export class ChangeLogService {
  constructor(@Inject(DATABASE) private readonly database: Database) {}

  async recordChanges(
    tx: Database,
    input: {
      tenantId: string;
      entityType: string;
      entityId: string;
      entityNo?: string | null;
      changedBy?: string | null;
      changes: ChangeLogEntryInput[];
    },
  ): Promise<number> {
    const rows = input.changes
      .map((c) => ({ ...c, oldText: valueText(c.oldValue), newText: valueText(c.newValue) }))
      .filter((c) => c.oldText !== c.newText)
      .map((c) => ({
        tenantId: input.tenantId,
        entityType: input.entityType,
        entityId: input.entityId,
        entityNo: input.entityNo ?? null,
        field: c.field,
        fieldLabel: c.fieldLabel ?? null,
        oldValue: c.oldText,
        newValue: c.newText,
        changedBy: input.changedBy ?? null,
      }));
    if (rows.length === 0) return 0;
    await tx.insert(fieldChangeLog).values(rows);
    return rows.length;
  }

  /** 对比更新前后对象，仅记录实际发生变化的字段。 */
  async recordDiff(
    tx: Database,
    input: {
      tenantId: string;
      entityType: string;
      entityId: string;
      entityNo?: string | null;
      changedBy?: string | null;
      before: Record<string, unknown>;
      after: Record<string, unknown>;
      fields: readonly (readonly [string, string])[];
    },
  ): Promise<number> {
    return this.recordChanges(tx, {
      ...input,
      changes: input.fields.map(([field, fieldLabel]) => ({
        field,
        fieldLabel,
        oldValue: input.before[field],
        newValue: input.after[field],
      })),
    });
  }

  async list(tenantId: string, query: { entityType: string; entityId: string; page?: number; size?: number }) {
    const page = Math.max(1, query.page ?? 1);
    const size = Math.min(100, Math.max(1, query.size ?? 50));
    return withTenant(this.database, tenantId, async (tx) => {
      const where = and(
        eq(fieldChangeLog.tenantId, tenantId),
        eq(fieldChangeLog.entityType, query.entityType),
        eq(fieldChangeLog.entityId, query.entityId),
      );
      const [countRow] = await tx.select({ count: sql<number>`count(*)::int` }).from(fieldChangeLog).where(where);
      const items = await tx
        .select({
          id: fieldChangeLog.id,
          entityType: fieldChangeLog.entityType,
          entityId: fieldChangeLog.entityId,
          entityNo: fieldChangeLog.entityNo,
          field: fieldChangeLog.field,
          fieldLabel: fieldChangeLog.fieldLabel,
          oldValue: fieldChangeLog.oldValue,
          newValue: fieldChangeLog.newValue,
          changedBy: fieldChangeLog.changedBy,
          changedByName: userAccount.displayName,
          changedAt: fieldChangeLog.changedAt,
        })
        .from(fieldChangeLog)
        .leftJoin(userAccount, eq(userAccount.id, fieldChangeLog.changedBy))
        .where(where)
        .orderBy(desc(fieldChangeLog.changedAt), desc(fieldChangeLog.id))
        .limit(size)
        .offset((page - 1) * size);
      return { items, total: countRow?.count ?? 0, page, size };
    });
  }
}

import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import { and, eq, sql } from 'drizzle-orm';
import { Decimal } from 'decimal.js';
import { accountingPeriodSchema, accountingPeriodActionSchema, accountingPeriodQuerySchema, ERROR_CODES } from '@nexus/shared';
import { parseOrThrow } from '../../common/zod';
import { t } from '../../common/i18n';
import { legalEntityCond } from '../../common/books';
import type { Database } from '../../db/client';
import { accountingPeriod, journalEntry, journalLine, periodClosing } from '../../db/schema';
import { withTenant } from '../../db/tenant-tx';
import { AuditService } from '../platform/audit.service';
import { DATABASE } from '../platform/database.token';

const periodWhere = (tenantId: string, period: string, bookId: string | null) => and(
  eq(accountingPeriod.tenantId, tenantId),
  eq(accountingPeriod.period, period),
  legalEntityCond(accountingPeriod.legalEntityId, bookId),
)!;

async function ensurePeriod(tx: Database, tenantId: string, period: string, bookId: string | null) {
  parseOrThrow(accountingPeriodSchema, period);
  await tx.insert(accountingPeriod).values({ tenantId, legalEntityId: bookId, period })
    .onConflictDoNothing({
      target: [accountingPeriod.tenantId, accountingPeriod.legalEntityId, accountingPeriod.period],
    });
}

export async function assertOpenPeriod(
  tx: Database,
  tenantId: string,
  date: string,
  legalEntityId?: string | null,
  options?: { skipCarryForwardCheck?: boolean },
) {
  const bookId = legalEntityId ?? null;
  const period = date.slice(0, 7);
  await ensurePeriod(tx, tenantId, period, bookId);
  // 共享锁持有到业务事务提交；关账使用排他锁，避免检查与写入之间被关闭。账套之间互不阻塞。
  const [row] = await tx.select().from(accountingPeriod).where(periodWhere(tenantId, period, bookId)).for('share');
  if (row.status !== 'OPEN') throw new BadRequestException({
    code: ERROR_CODES.FINANCE_PERIOD_CLOSED,
    message: t('err.period.closedPosting', { period }),
  });
  if (options?.skipCarryForwardCheck) return;
  // 已结转损益的期间损益科目已清零，继续记账会让结转结果失真。
  const [closing] = await tx.select({ id: periodClosing.id }).from(periodClosing)
    .where(and(
      eq(periodClosing.tenantId, tenantId),
      eq(periodClosing.period, period),
      legalEntityCond(periodClosing.legalEntityId, bookId),
    )).limit(1);
  if (closing) throw new BadRequestException({
    code: ERROR_CODES.FINANCE_PERIOD_CLOSED,
    message: t('err.period.closedCarried', { period }),
  });
}

@Injectable()
export class AccountingPeriodService {
  constructor(@Inject(DATABASE) private readonly database: Database, private readonly audit: AuditService) {}

  async list(tenantId: string, year: number, legalEntityId: string | null = null) {
    parseOrThrow(accountingPeriodQuerySchema, { year });
    const bookId = legalEntityId ?? null;
    return withTenant(this.database, tenantId, async tx => {
      const rows = await tx.select().from(accountingPeriod)
        .where(and(
          eq(accountingPeriod.tenantId, tenantId),
          legalEntityCond(accountingPeriod.legalEntityId, bookId),
          sql`${accountingPeriod.period} like ${`${year}-%`}`,
        ));
      const closings = await tx.select().from(periodClosing)
        .where(and(
          eq(periodClosing.tenantId, tenantId),
          legalEntityCond(periodClosing.legalEntityId, bookId),
          sql`${periodClosing.period} like ${`${year}-%`}`,
        ));
      const month = sql<string>`to_char(${journalEntry.voucherDate}, 'YYYY-MM')`;
      const totals = await tx.select({ period: month, entryCount: sql<number>`count(*)::int`,
        totalDebit: sql<string>`coalesce(sum(${journalEntry.totalDebit}), 0)::text`,
        totalCredit: sql<string>`coalesce(sum(${journalEntry.totalCredit}), 0)::text`,
      }).from(journalEntry).where(and(eq(journalEntry.tenantId, tenantId), eq(journalEntry.status, 'POSTED'),
        legalEntityCond(journalEntry.legalEntityId, bookId),
        sql`${journalEntry.voucherDate} >= ${`${year}-01-01`}::date and ${journalEntry.voucherDate} <= ${`${year}-12-31`}::date`,
      )).groupBy(month);
      return { year, legalEntityId: bookId, items: Array.from({ length: 12 }, (_, i) => {
        const period = `${year}-${String(i + 1).padStart(2, '0')}`;
        const row = rows.find(r => r.period === period);
        const total = totals.find(r => r.period === period);
        const closing = closings.find(r => r.period === period);
        return { period, status: row?.status ?? 'OPEN', reason: row?.reason ?? null,
          closedAt: row?.closedAt ?? null, closedBy: row?.closedBy ?? null,
          reopenedAt: row?.reopenedAt ?? null, reopenedBy: row?.reopenedBy ?? null,
          entryCount: total?.entryCount ?? 0, totalDebit: total?.totalDebit ?? '0.000000', totalCredit: total?.totalCredit ?? '0.000000',
          carriedForward: Boolean(closing),
          closingEntryId: closing?.entryId ?? null,
          netProfit: closing?.netProfit ?? null,
        };
      }) };
    });
  }

  async changeStatus(
    tenantId: string,
    actorId: string,
    period: string,
    status: 'OPEN' | 'CLOSED',
    reason: string,
    meta: { requestId?: string | null; clientIp?: string | null },
    legalEntityId: string | null = null,
  ) {
    reason = parseOrThrow(accountingPeriodActionSchema, { reason }).reason;
    const bookId = legalEntityId ?? null;
    return withTenant(this.database, tenantId, async tx => {
      await ensurePeriod(tx, tenantId, period, bookId);
      const [row] = await tx.select().from(accountingPeriod).where(periodWhere(tenantId, period, bookId)).for('update');
      if (row.status === status) return row;
      if (status === 'CLOSED') {
        const bookEntry = and(
          eq(journalEntry.tenantId, tenantId),
          legalEntityCond(journalEntry.legalEntityId, bookId),
          sql`to_char(${journalEntry.voucherDate}, 'YYYY-MM') = ${period}`,
        );
        const [draft] = await tx.select({ id: journalEntry.id }).from(journalEntry)
          .where(and(bookEntry, eq(journalEntry.status, 'DRAFT'))).limit(1);
        if (draft) throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED,
          message: t('err.period.closeDrafts', { period }) });
        const entries = await tx.select({ id: journalEntry.id, totalDebit: journalEntry.totalDebit, totalCredit: journalEntry.totalCredit })
          .from(journalEntry).where(and(bookEntry, eq(journalEntry.status, 'POSTED')));
        const lines = await tx.select({ entryId: journalLine.entryId, debit: sql<string>`sum(${journalLine.debit})::text`,
          credit: sql<string>`sum(${journalLine.credit})::text`, count: sql<number>`count(*)::int`,
        }).from(journalLine).innerJoin(journalEntry, and(
          eq(journalEntry.id, journalLine.entryId), eq(journalEntry.tenantId, tenantId),
          legalEntityCond(journalEntry.legalEntityId, bookId),
        ))
          .where(and(bookEntry, eq(journalLine.tenantId, tenantId), eq(journalEntry.status, 'POSTED'))).groupBy(journalLine.entryId);
        const byId = new Map(lines.map(l => [l.entryId, l]));
        const bad = entries.some(e => {
          const l = byId.get(e.id);
          return !l || l.count < 2 || !new Decimal(e.totalDebit).eq(e.totalCredit)
            || !new Decimal(l.debit).eq(e.totalDebit) || !new Decimal(l.credit).eq(e.totalCredit);
        });
        if (bad) throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED,
          message: t('err.period.closeUnbalanced', { period }) });
      }
      const now = new Date();
      const [updated] = await tx.update(accountingPeriod).set({ status, reason, updatedAt: now,
        ...(status === 'CLOSED' ? { closedAt: now, closedBy: actorId } : { reopenedAt: now, reopenedBy: actorId }),
      }).where(eq(accountingPeriod.id, row.id)).returning();
      await this.audit.record(tx, { tenantId, userId: actorId, action: status === 'CLOSED' ? 'finance.period.close' : 'finance.period.reopen',
        resourceType: 'accounting_period', resourceId: row.id, payload: { period, legalEntityId: bookId, from: row.status, to: status, reason }, ...meta });
      return updated;
    });
  }
}

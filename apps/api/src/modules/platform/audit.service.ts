import { Inject, Injectable } from '@nestjs/common';
import { and, desc, eq, ilike, or, sql } from 'drizzle-orm';
import type { PageQuery } from '../../common/pagination';
import type { Database } from '../../db/client';
import { auditEvent, outboxEvent, userAccount } from '../../db/schema';
import { withTenant } from '../../db/tenant-tx';
import { DATABASE } from './database.token';

export interface AuditInput {
  tenantId: string;
  userId?: string | null;
  action: string;
  resourceType: string;
  resourceId?: string | null;
  payload?: Record<string, unknown>;
  requestId?: string | null;
  clientIp?: string | null;
}

/**
 * 审计写入链路（规格书 53C.7）：与业务事务同事务写 audit_event + outbox_event，
 * 保证不丢失且不拖慢主流程（由 OutboxWorker 异步推进事件状态）。
 */
@Injectable()
export class AuditService {
  constructor(@Inject(DATABASE) private readonly database: Database) {}

  async record(tx: Database, input: AuditInput): Promise<void> {
    await tx.insert(auditEvent).values({
      tenantId: input.tenantId,
      userId: input.userId ?? null,
      action: input.action,
      resourceType: input.resourceType,
      resourceId: input.resourceId ?? null,
      payload: input.payload ?? {},
      requestId: input.requestId ?? null,
      clientIp: input.clientIp ?? null,
    });
    await tx.insert(outboxEvent).values({
      tenantId: input.tenantId,
      eventType: `audit.${input.action}`,
      aggregateType: input.resourceType,
      aggregateId: input.resourceId ?? '-',
      payload: input.payload ?? {},
    });
  }

  async listEvents(tenantId: string, query: PageQuery) {
    return withTenant(this.database, tenantId, async (tx) => {
      const where = query.keyword
        ? and(
            eq(auditEvent.tenantId, tenantId),
            or(
              ilike(auditEvent.action, `%${query.keyword}%`),
              ilike(auditEvent.resourceType, `%${query.keyword}%`),
              ilike(auditEvent.resourceId, `%${query.keyword}%`),
            ),
          )
        : eq(auditEvent.tenantId, tenantId);
      const [countRow] = await tx.select({ count: sql<number>`count(*)::int` }).from(auditEvent).where(where);
      const items = await tx
        .select({
          id: auditEvent.id,
          userId: auditEvent.userId,
          userName: userAccount.displayName,
          action: auditEvent.action,
          resourceType: auditEvent.resourceType,
          resourceId: auditEvent.resourceId,
          payload: auditEvent.payload,
          requestId: auditEvent.requestId,
          occurredAt: auditEvent.occurredAt,
        })
        .from(auditEvent)
        .leftJoin(userAccount, eq(userAccount.id, auditEvent.userId))
        .where(where)
        .orderBy(desc(auditEvent.occurredAt), desc(auditEvent.id))
        .limit(query.size)
        .offset((query.page - 1) * query.size);
      return { items, total: countRow?.count ?? 0, page: query.page, size: query.size };
    });
  }
}

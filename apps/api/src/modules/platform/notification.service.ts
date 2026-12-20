import { Inject, Injectable } from '@nestjs/common';
import { and, desc, eq, isNull, sql } from 'drizzle-orm';
import type { PageQuery } from '../../common/pagination';
import type { Database } from '../../db/client';
import { notification } from '../../db/schema';
import { withTenant } from '../../db/tenant-tx';
import { DATABASE } from './database.token';

@Injectable()
export class NotificationService {
  constructor(@Inject(DATABASE) private readonly database: Database) {}

  async list(tenantId: string, userId: string, query: PageQuery) {
    return withTenant(this.database, tenantId, async (tx) => {
      const where = and(eq(notification.tenantId, tenantId), eq(notification.userId, userId));
      const [countRow] = await tx.select({ count: sql<number>`count(*)::int` }).from(notification).where(where);
      const items = await tx
        .select()
        .from(notification)
        .where(where)
        .orderBy(desc(notification.createdAt), desc(notification.id))
        .limit(query.size)
        .offset((query.page - 1) * query.size);
      return { items, total: countRow?.count ?? 0, page: query.page, size: query.size };
    });
  }

  async unreadCount(tenantId: string, userId: string) {
    return withTenant(this.database, tenantId, async (tx) => {
      const [row] = await tx
        .select({ count: sql<number>`count(*)::int` })
        .from(notification)
        .where(and(eq(notification.tenantId, tenantId), eq(notification.userId, userId), isNull(notification.readAt)));
      return { count: row?.count ?? 0 };
    });
  }

  async markRead(tenantId: string, userId: string, id: string) {
    return withTenant(this.database, tenantId, async (tx) => {
      await tx
        .update(notification)
        .set({ readAt: new Date() })
        .where(
          and(
            eq(notification.tenantId, tenantId),
            eq(notification.userId, userId),
            eq(notification.id, id),
            isNull(notification.readAt),
          ),
        );
      return { ok: true as const };
    });
  }

  async markAllRead(tenantId: string, userId: string) {
    return withTenant(this.database, tenantId, async (tx) => {
      await tx
        .update(notification)
        .set({ readAt: new Date() })
        .where(and(eq(notification.tenantId, tenantId), eq(notification.userId, userId), isNull(notification.readAt)));
      return { ok: true as const };
    });
  }
}

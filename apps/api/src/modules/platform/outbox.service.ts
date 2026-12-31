import { createHmac } from 'node:crypto';
import { BadRequestException, ForbiddenException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { and, desc, eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { ERROR_CODES, PERMISSIONS as P } from '@nexus/shared';
import type { Database } from '../../db/client';
import { outboxDelivery, outboxEvent, outboxSubscription } from '../../db/schema';
import { withTenant } from '../../db/tenant-tx';
import { encryptSecrets, decryptSecrets } from '../../common/secret-box';
import { t } from '../../common/i18n';
import { AuditService } from './audit.service';
import { DATABASE } from './database.token';

export const outboxSubscriptionSchema = z.object({
  name: z.string().trim().min(1).max(120),
  eventPattern: z.string().trim().min(1).max(120).default('*'),
  targetUrl: z.string().trim().url().max(500),
  secret: z.string().max(500).optional(),
  enabled: z.boolean().default(true),
}).strict();

export const outboxSubscriptionUpdateSchema = outboxSubscriptionSchema.partial().strict();

export interface WebhookFetcher {
  (url: string, init: { method: 'POST'; headers: Record<string, string>; body: string; signal: AbortSignal }): Promise<{ status: number }>;
}

export function isSafeWebhookUrl(raw: string): boolean {
  try {
    const url = new URL(raw);
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return false;
    if (url.username || url.password || url.search || url.hash) return false;
    const host = url.hostname.toLowerCase();
    if (host === 'localhost' || host === '127.0.0.1' || host === '[::1]' || host === '::1') {
      return process.env.NODE_ENV !== 'production' || process.env.NEXUS_WEBHOOK_ALLOW_LOCALHOST === 'true';
    }
    if (process.env.NEXUS_WEBHOOK_ALLOW_PRIVATE === 'true') return true;
    if (/^10\./.test(host) || /^192\.168\./.test(host) || /^169\.254\./.test(host)) return false;
    if (/^172\.(1[6-9]|2\d|3[01])\./.test(host)) return false;
    if (host.includes(':')) return false;
    return true;
  } catch {
    return false;
  }
}

export function matchesPattern(pattern: string, eventType: string): boolean {
  if (pattern === '*') return true;
  const regex = new RegExp('^' + pattern.split('*').map(s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('.*') + '$');
  return regex.test(eventType);
}

export function eventId(event: { id: string; createdAt: Date }): string {
  return `${event.id}:${event.createdAt.getTime()}`;
}

export function signPayload(secret: string, body: string): string {
  return createHmac('sha256', secret).update(body).digest('hex');
}

@Injectable()
export class OutboxService {
  constructor(
    @Inject(DATABASE) private readonly database: Database,
    private readonly audit: AuditService,
  ) {}

  private scoped<T>(actor: { tenantId: string; userId: string; permissions: string[] }, fn: (tx: Database) => Promise<T>) {
    return withTenant(this.database, actor.tenantId, async tx => {
      await tx.execute(sql`select set_config('app.user_id', ${actor.userId}, true)`);
      if (!actor.permissions.includes(P.PLATFORM_TENANT_MANAGE)) throw new ForbiddenException(t('err.insufficient-permission'));
      return fn(tx);
    });
  }

  async listSubscriptions(actor: { tenantId: string; userId: string; permissions: string[] }, page: number, size: number) {
    return this.scoped(actor, async tx => {
      const where = eq(outboxSubscription.tenantId, actor.tenantId);
      const [count] = await tx.select({ n: sql<number>`count(*)::int` }).from(outboxSubscription).where(where);
      const items = await tx.select({
        id: outboxSubscription.id, name: outboxSubscription.name, eventPattern: outboxSubscription.eventPattern,
        targetUrl: outboxSubscription.targetUrl, enabled: outboxSubscription.enabled,
        hasSecret: outboxSubscription.secretEncrypted, createdAt: outboxSubscription.createdAt,
      }).from(outboxSubscription).where(where)
        .orderBy(desc(outboxSubscription.createdAt), desc(outboxSubscription.id))
        .limit(size).offset((page - 1) * size);
      return {
        items: items.map(({ hasSecret, ...rest }) => ({ ...rest, hasSecret: Boolean(hasSecret) })),
        total: count?.n ?? 0, page, size,
      };
    });
  }

  async createSubscription(
    actor: { tenantId: string; userId: string; permissions: string[] },
    input: z.infer<typeof outboxSubscriptionSchema>,
  ) {
    if (!isSafeWebhookUrl(input.targetUrl)) {
      throw new BadRequestException(t('err.outbox.unsafeUrl'));
    }
    const id = crypto.randomUUID();
    return this.scoped(actor, async tx => {
      await tx.insert(outboxSubscription).values({
        id, tenantId: actor.tenantId, createdBy: actor.userId, name: input.name,
        eventPattern: input.eventPattern, targetUrl: input.targetUrl,
        secretEncrypted: input.secret ? encryptSecrets({ webhook: input.secret }) : null,
        enabled: input.enabled,
      });
      await this.audit.record(tx, {
        tenantId: actor.tenantId, userId: actor.userId, action: 'outbox.subscription.create',
        resourceType: 'outbox_subscription', resourceId: id,
        payload: { name: input.name, eventPattern: input.eventPattern, targetUrl: input.targetUrl, hasSecret: Boolean(input.secret) },
      });
      return { id, name: input.name, eventPattern: input.eventPattern, targetUrl: input.targetUrl, enabled: input.enabled };
    });
  }

  async updateSubscription(
    actor: { tenantId: string; userId: string; permissions: string[] },
    id: string, input: z.infer<typeof outboxSubscriptionUpdateSchema>,
  ) {
    if (input.targetUrl && !isSafeWebhookUrl(input.targetUrl)) throw new BadRequestException(t('err.outbox.unsafeUrl'));
    return this.scoped(actor, async tx => {
      const [row] = await tx.select().from(outboxSubscription)
        .where(and(eq(outboxSubscription.tenantId, actor.tenantId), eq(outboxSubscription.id, id))).limit(1);
      if (!row) throw new NotFoundException(t('err.outbox.subscriptionNotFound'));
      await tx.update(outboxSubscription).set({
        name: input.name ?? row.name,
        eventPattern: input.eventPattern ?? row.eventPattern,
        targetUrl: input.targetUrl ?? row.targetUrl,
        enabled: input.enabled ?? row.enabled,
        secretEncrypted: input.secret ? encryptSecrets({ webhook: input.secret }) : row.secretEncrypted,
        updatedAt: new Date(),
      }).where(and(eq(outboxSubscription.tenantId, actor.tenantId), eq(outboxSubscription.id, id)));
      await this.audit.record(tx, {
        tenantId: actor.tenantId, userId: actor.userId, action: 'outbox.subscription.update',
        resourceType: 'outbox_subscription', resourceId: id, payload: { enabled: input.enabled ?? row.enabled },
      });
      return { ok: true as const };
    });
  }

  async deleteSubscription(actor: { tenantId: string; userId: string; permissions: string[] }, id: string) {
    return this.scoped(actor, async tx => {
      const [deleted] = await tx.delete(outboxSubscription)
        .where(and(eq(outboxSubscription.tenantId, actor.tenantId), eq(outboxSubscription.id, id))).returning();
      if (!deleted) throw new NotFoundException(t('err.outbox.subscriptionNotFound'));
      await this.audit.record(tx, {
        tenantId: actor.tenantId, userId: actor.userId, action: 'outbox.subscription.delete',
        resourceType: 'outbox_subscription', resourceId: id, payload: { name: deleted.name },
      });
      return { ok: true as const };
    });
  }

  async deliveries(actor: { tenantId: string; userId: string; permissions: string[] }, page: number, size: number) {
    return this.scoped(actor, async tx => {
      const where = eq(outboxDelivery.tenantId, actor.tenantId);
      const [count] = await tx.select({ n: sql<number>`count(*)::int` }).from(outboxDelivery).where(where);
      const items = await tx.select().from(outboxDelivery).where(where)
        .orderBy(desc(outboxDelivery.createdAt), desc(outboxDelivery.id)).limit(size).offset((page - 1) * size);
      return { items, total: count?.n ?? 0, page, size };
    });
  }

  async fanOut(tx: Database, event: typeof outboxEvent.$inferSelect) {
    const subscriptions = await tx.select().from(outboxSubscription)
      .where(and(eq(outboxSubscription.tenantId, event.tenantId), eq(outboxSubscription.enabled, true)));
    let created = 0;
    for (const sub of subscriptions) {
      if (!matchesPattern(sub.eventPattern, event.eventType)) continue;
      if (!isSafeWebhookUrl(sub.targetUrl)) continue;
      await tx.insert(outboxDelivery).values({
        tenantId: event.tenantId, eventId: event.id, subscriptionId: sub.id,
        status: 'PENDING', nextAttemptAt: new Date(),
      }).onConflictDoNothing();
      created++;
    }
    return created;
  }

  /** 管理员重放死信投递：仅重置 DEAD 记录为 PENDING，不重建事件，幂等安全。 */
  async replayDeadDelivery(actor: { tenantId: string; userId: string; permissions: string[] }, id: string) {
    return this.scoped(actor, async tx => {
      const [row] = await tx.update(outboxDelivery)
        .set({ status: 'PENDING', attempts: 0, lastError: null, lastStatus: null, nextAttemptAt: new Date() })
        .where(and(
          eq(outboxDelivery.id, id),
          eq(outboxDelivery.tenantId, actor.tenantId),
          eq(outboxDelivery.status, 'DEAD'),
        ))
        .returning({ id: outboxDelivery.id, eventId: outboxDelivery.eventId });
      if (!row) throw new NotFoundException({ code: ERROR_CODES.SYSTEM_NOT_FOUND, message: '死信投递不存在' });
      await tx.update(outboxEvent)
        .set({ status: 'PROCESSING', deadAt: null, lastError: null })
        .where(eq(outboxEvent.id, row.eventId));
      await this.audit.record(tx, {
        tenantId: actor.tenantId, userId: actor.userId,
        action: 'platform.outbox.replay_dead', resourceType: 'outbox_delivery', resourceId: id,
        payload: { eventId: row.eventId },
      });
      return { id: row.id, status: 'PENDING' };
    });
  }

  secretFor(sub: typeof outboxSubscription.$inferSelect): string | null {
    return decryptSecrets(sub.secretEncrypted).webhook ?? null;
  }

  async secretForTx(tx: Database, subscriptionId: string): Promise<string | null> {
    const [sub] = await tx.select({ secretEncrypted: outboxSubscription.secretEncrypted })
      .from(outboxSubscription).where(eq(outboxSubscription.id, subscriptionId)).limit(1);
    return sub ? decryptSecrets(sub.secretEncrypted).webhook ?? null : null;
  }
}

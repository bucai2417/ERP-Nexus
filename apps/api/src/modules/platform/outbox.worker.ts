import { Inject, Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { and, asc, eq, isNull, lte, or, sql } from 'drizzle-orm';
import type { Database } from '../../db/client';
import { withTenant } from '../../db/tenant-tx';
import { outboxDelivery, outboxEvent, outboxSubscription } from '../../db/schema';
import { DATABASE } from './database.token';
import { OutboxService, signPayload } from './outbox.service';

const MAX_ATTEMPTS = 5;
const RETRY_BASE_MS = 5000;
const REQUEST_TIMEOUT_MS = 8000;

@Injectable()
export class OutboxWorker implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(OutboxWorker.name);
  private timer?: NodeJS.Timeout;
  private busy = false;

  constructor(
    @Inject(DATABASE) private readonly database: Database,
    private readonly outbox: OutboxService,
  ) {}

  onModuleInit(): void {
    this.timer = setInterval(() => void this.tick(), 3000);
    this.timer.unref?.();
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }

  async tick(): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    try {
      await this.fanOut();
      await this.deliver();
    } catch (err) {
      this.logger.warn(`outbox tick failed: ${(err as Error).message}`);
    } finally {
      this.busy = false;
    }
  }

  private async fanOut(): Promise<void> {
    const pending = await this.database.select().from(outboxEvent)
      .where(and(eq(outboxEvent.status, 'PENDING'), isNull(outboxEvent.nextAttemptAt)))
      .orderBy(asc(outboxEvent.createdAt)).limit(20);
    for (const event of pending) {
      try {
        await withTenant(this.database, event.tenantId, async tx => {
          const claimed = await tx.update(outboxEvent)
            .set({ status: 'FANNING', nextAttemptAt: new Date(Date.now() + 60000) })
            .where(and(eq(outboxEvent.id, event.id), eq(outboxEvent.status, 'PENDING'), isNull(outboxEvent.nextAttemptAt)))
            .returning({ id: outboxEvent.id });
          if (!claimed.length) return;
          const count = await this.outbox.fanOut(tx, event);
          await tx.update(outboxEvent)
            .set({ status: count ? 'PROCESSING' : 'PUBLISHED', attempts: event.attempts + 1,
              lastError: null, nextAttemptAt: null, publishedAt: count ? null : new Date() })
            .where(eq(outboxEvent.id, event.id));
        });
      } catch (err) {
        await withTenant(this.database, event.tenantId, tx => this.markEventRetry(tx, event, (err as Error).message));
      }
    }
  }

  private async deliver(): Promise<void> {
    const due = await this.database.select({
      delivery: outboxDelivery, event: outboxEvent, subscription: outboxSubscription,
    }).from(outboxDelivery)
      .innerJoin(outboxEvent, eq(outboxEvent.id, outboxDelivery.eventId))
      .innerJoin(outboxSubscription, eq(outboxSubscription.id, outboxDelivery.subscriptionId))
      .where(and(
        eq(outboxDelivery.status, 'PENDING'),
        eq(outboxSubscription.enabled, true),
        or(isNull(outboxDelivery.nextAttemptAt), lte(outboxDelivery.nextAttemptAt, new Date())),
      ))
      .orderBy(asc(outboxDelivery.createdAt)).limit(20);

    for (const { delivery, event, subscription } of due) {
      const body = JSON.stringify({
        id: event.id, tenantId: event.tenantId, eventType: event.eventType,
        aggregateType: event.aggregateType, aggregateId: event.aggregateId,
        payload: event.payload, createdAt: event.createdAt.toISOString(),
      });
      const secret = await withTenant(this.database, delivery.tenantId, tx =>
        this.outbox.secretForTx(tx, delivery.subscriptionId));
      const timestamp = String(Date.now());
      const nonce = delivery.id;
      const headers: Record<string, string> = {
        'content-type': 'application/json',
        'x-nexus-event-id': event.id,
        'x-nexus-event-type': event.eventType,
        'x-nexus-delivery-id': delivery.id,
        'x-nexus-timestamp': timestamp,
        'x-nexus-nonce': nonce,
      };
      if (secret) headers['x-nexus-signature'] = `sha256=${signPayload(secret, body)}`;
      let status = 0;
      let error: string | null = null;
      try {
        const response = await fetch(subscription.targetUrl, {
          method: 'POST', headers, body,
          signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
          redirect: 'error',
        });
        status = response.status;
        if (status < 200 || status >= 300) error = `HTTP ${status}`;
      } catch (err) {
        error = (err as Error).message.slice(0, 500);
      }
      const attempts = delivery.attempts + 1;
      const exhausted = !error || attempts >= MAX_ATTEMPTS;
      await withTenant(this.database, delivery.tenantId, async tx => {
        const claimed = await tx.update(outboxDelivery).set({
          attempts, status: error ? (exhausted ? 'DEAD' : 'PENDING') : 'DELIVERED',
          lastError: error, lastStatus: status,
          deliveredAt: error ? null : new Date(),
          nextAttemptAt: error && !exhausted ? new Date(Date.now() + RETRY_BASE_MS * 2 ** (attempts - 1)) : null,
        }).where(and(
          eq(outboxDelivery.id, delivery.id),
          eq(outboxDelivery.status, 'PENDING'),
          sql`${outboxDelivery.attempts} = ${delivery.attempts}`,
        )).returning({ id: outboxDelivery.id });
        if (!claimed.length) return;
        await tx.update(outboxEvent)
          .set({ status: sql`case
              when exists (select 1 from outbox_delivery d where d.event_id = ${event.id} and d.status = 'PENDING') then 'PROCESSING'
              when exists (select 1 from outbox_delivery d where d.event_id = ${event.id} and d.status = 'DEAD') then 'DEAD'
              else 'PUBLISHED' end`,
            lastError: sql`case
              when exists (select 1 from outbox_delivery d where d.event_id = ${event.id} and d.status = 'DEAD') then 'delivery dead-lettered'
              else null end`,
            publishedAt: sql`case
              when not exists (select 1 from outbox_delivery d where d.event_id = ${event.id} and d.status in ('PENDING','DEAD'))
              then now() else null end`,
            deadAt: sql`case
              when exists (select 1 from outbox_delivery d where d.event_id = ${event.id} and d.status = 'DEAD')
              then coalesce(${outboxEvent.deadAt}, now()) else null end` })
          .where(eq(outboxEvent.id, event.id));
      });
      if (error) this.logger.warn(`outbox delivery ${delivery.id} failed: ${error}`);
    }

    await this.database.execute(sql`
      update outbox_event e
      set status = case
            when exists (select 1 from outbox_delivery d where d.event_id = e.id and d.status = 'PENDING') then 'PROCESSING'
            when exists (select 1 from outbox_delivery d where d.event_id = e.id and d.status = 'DEAD') then 'DEAD'
            else 'PUBLISHED'
          end,
          published_at = case
            when not exists (select 1 from outbox_delivery d where d.event_id = e.id and d.status in ('PENDING', 'DEAD'))
            then now() else null end,
          dead_at = case
            when exists (select 1 from outbox_delivery d where d.event_id = e.id and d.status = 'DEAD')
            then coalesce(dead_at, now()) else null end,
          last_error = case
            when exists (select 1 from outbox_delivery d where d.event_id = e.id and d.status = 'DEAD')
            then 'delivery dead-lettered' else null end
      where e.status = 'PROCESSING'
        and not exists (select 1 from outbox_delivery d where d.event_id = e.id and d.status = 'PENDING')
    `);
  }

  private async markEventRetry(tx: Database, event: typeof outboxEvent.$inferSelect, error: string) {
    const attempts = event.attempts + 1;
    const dead = attempts >= MAX_ATTEMPTS;
    await tx.update(outboxEvent).set({
      status: dead ? 'DEAD' : 'PENDING', attempts, lastError: error.slice(0, 500),
      nextAttemptAt: dead ? null : new Date(Date.now() + RETRY_BASE_MS * 2 ** (attempts - 1)),
      deadAt: dead ? new Date() : null,
    }).where(eq(outboxEvent.id, event.id));
    this.logger.warn(`outbox fan-out ${event.id} failed: ${error}`);
  }
}

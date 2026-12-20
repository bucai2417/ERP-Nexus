import { Inject, Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import type { Database } from '../../db/client';
import { outboxEvent } from '../../db/schema';
import { DATABASE } from './database.token';

/**
 * Outbox 投递 worker（骨架实现：轮询 + 日志投递）。
 * 达到规模后替换为 BullMQ 消费者，仅改本文件（ADR-010）。
 */
@Injectable()
export class OutboxWorker implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(OutboxWorker.name);
  private timer?: NodeJS.Timeout;
  private busy = false;

  constructor(@Inject(DATABASE) private readonly database: Database) {}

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
      const pending = await this.database
        .select()
        .from(outboxEvent)
        .where(eq(outboxEvent.status, 'PENDING'))
        .limit(20);
      for (const event of pending) {
        this.logger.log(`deliver ${event.eventType} ${event.aggregateType}/${event.aggregateId}`);
        await this.database
          .update(outboxEvent)
          .set({ status: 'PUBLISHED', publishedAt: new Date() })
          .where(eq(outboxEvent.id, event.id));
      }
    } catch (err) {
      this.logger.warn(`outbox tick failed: ${(err as Error).message}`);
    } finally {
      this.busy = false;
    }
  }
}

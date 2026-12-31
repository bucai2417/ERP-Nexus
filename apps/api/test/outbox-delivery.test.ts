import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PERMISSIONS as P } from '@nexus/shared';
import * as schema from '../src/db/schema';
import type { Database } from '../src/db/client';
import { addMembers } from './members';
import { AuditService } from '../src/modules/platform/audit.service';
import { isSafeWebhookUrl, matchesPattern, OutboxService, signPayload } from '../src/modules/platform/outbox.service';
import { OutboxController } from '../src/modules/platform/outbox.controller';
import { OutboxWorker } from '../src/modules/platform/outbox.worker';

const pg = new PGlite();
const memory = drizzle(pg, { schema });
const db = memory as unknown as Database;
const audit = new AuditService(db);
const outbox = new OutboxService(db, audit);
const worker = new OutboxWorker(db, outbox);
const owner = { tenantId: randomUUID(), userId: randomUUID(), permissions: Object.values(P) };
const outsider = { tenantId: randomUUID(), userId: randomUUID(), permissions: Object.values(P) };
const noPerm = { tenantId: owner.tenantId, userId: owner.userId, permissions: [P.AI_ASSISTANT_USE] };
const received: { body: string; signature?: string }[] = [];

beforeAll(async () => {
  await migrate(memory, { migrationsFolder: path.resolve(__dirname, '../migrations') });
  await db.insert(schema.tenant).values([
    { id: owner.tenantId, tenantName: 'Outbox租户A', tenantCode: owner.tenantId },
    { id: outsider.tenantId, tenantName: 'Outbox租户B', tenantCode: outsider.tenantId },
  ]);
  await addMembers(db, owner.tenantId, [owner.userId], owner.permissions);
  await addMembers(db, outsider.tenantId, [outsider.userId], outsider.permissions);
}, 30000);
afterAll(() => pg.close());

describe('Outbox 可靠投递', () => {
  it('URL 白名单与事件模式匹配', () => {
    expect(isSafeWebhookUrl('https://hooks.example.com/events')).toBe(true);
    expect(isSafeWebhookUrl('http://127.0.0.1:9999/hook')).toBe(process.env.NODE_ENV !== 'production');
    expect(isSafeWebhookUrl('http://169.254.169.254/latest/meta-data')).toBe(false);
    expect(isSafeWebhookUrl('http://10.0.0.1/hook')).toBe(false);
    expect(isSafeWebhookUrl('https://user:pass@example.com/hook')).toBe(false);
    expect(isSafeWebhookUrl('file:///etc/passwd')).toBe(false);
    expect(matchesPattern('audit.*', 'audit.sales.create')).toBe(true);
    expect(matchesPattern('audit.*', 'finance.post')).toBe(false);
    expect(signPayload('secret', 'body')).toMatch(/^[a-f0-9]{64}$/);
  });

  it('订阅 CRUD、租户隔离与权限校验', async () => {
    await expect(outbox.createSubscription(noPerm, {
      name: 'x', eventPattern: '*', targetUrl: 'https://example.com/hook', enabled: true,
    })).rejects.toMatchObject({ status: 403 });
    await expect(outbox.createSubscription(owner, {
      name: 'x', eventPattern: '*', targetUrl: 'http://192.168.1.10/hook', enabled: true,
    })).rejects.toMatchObject({ status: 400 });

    const created = await outbox.createSubscription(owner, {
      name: '审计推送', eventPattern: 'audit.*', targetUrl: 'https://example.com/hook',
      secret: '{{SECRET_5tcagp8h}}', enabled: true,
    });
    const list = await outbox.listSubscriptions(owner, 1, 20);
    expect(list.total).toBe(1);
    expect(list.items[0].hasSecret).toBe(true);
    expect(JSON.stringify(list)).not.toContain('whsec');
    expect(await outbox.listSubscriptions(outsider, 1, 20)).toMatchObject({ total: 0 });
    await expect(outbox.updateSubscription(outsider, created.id, { enabled: false })).rejects.toMatchObject({ status: 404 });
    expect(await outbox.deleteSubscription(owner, created.id)).toEqual({ ok: true });
  });

  it('真实 Webhook 扇出、签名、失败重试与死信', async () => {
    const server = createServer(async (req, res) => {
      let body = '';
      for await (const chunk of req) body += chunk;
      received.push({ body, signature: req.headers['x-nexus-signature'] as string | undefined });
      const payload = JSON.parse(body) as { eventType: string };
      res.writeHead(payload.eventType.includes('fail') ? 500 : 200);
      res.end('ok');
    });
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
    const addr = server.address();
    if (!addr || typeof addr === 'string') throw new Error('无法启动本机 Webhook 服务');
    const url = `http://127.0.0.1:${addr.port}/hook`;
    try {
      const sub = await outbox.createSubscription(owner, {
        name: '本机接收', eventPattern: 'audit.*', targetUrl: url, secret: 'sign-key', enabled: true,
      });
      await audit.record(db, {
        tenantId: owner.tenantId, userId: owner.userId, action: 'outbox.test.success',
        resourceType: 'test', resourceId: randomUUID(), payload: { ok: true },
      });
      await worker.tick();
      await worker.tick();
      expect(received.length).toBeGreaterThan(0);
      expect(received[0].signature).toBe(`sha256=${signPayload('sign-key', received[0].body)}`);
      const deliveries = await outbox.deliveries(owner, 1, 20);
      expect(deliveries.items.some(d => d.status === 'DELIVERED' && d.lastStatus === 200)).toBe(true);
      const [events] = await db.select().from(schema.outboxEvent)
        .where(eq(schema.outboxEvent.eventType, 'audit.outbox.test.success'));
      expect(events.status).toBe('PUBLISHED');
      expect(events.publishedAt).toBeTruthy();

      await audit.record(db, {
        tenantId: owner.tenantId, userId: owner.userId, action: 'outbox.test.fail',
        resourceType: 'test', resourceId: randomUUID(), payload: { ok: false },
      });
      await worker.tick();
      await worker.tick();
      await worker.tick();
      const [failed] = await db.select().from(schema.outboxEvent)
        .where(eq(schema.outboxEvent.eventType, 'audit.outbox.test.fail'));
      expect(failed.status).toBe('PROCESSING');
      expect(failed.attempts).toBe(1);
      const allDeliveries = await outbox.deliveries(owner, 1, 50);
      expect(allDeliveries.items.some(d => d.status === 'PENDING' && d.lastStatus === 500 && d.nextAttemptAt)).toBe(true);
      await outbox.deleteSubscription(owner, sub.id);
      expect(await outbox.deliveries(owner, 1, 50)).toMatchObject({ total: 0 });
    } finally {
      server.closeAllConnections();
      server.close();
    }
  }, 30000);

  it('死信投递可通过控制器重放回 PENDING 且事件恢复处理态', async () => {
    const [ev] = await db.insert(schema.outboxEvent).values({
      tenantId: owner.tenantId, eventType: 'audit.dead.replay', aggregateType: 'test',
      aggregateId: randomUUID(), payload: {}, status: 'DEAD', attempts: 5, deadAt: new Date(),
    }).returning();
    const [sub] = await db.insert(schema.outboxSubscription).values({
      tenantId: owner.tenantId, name: '死信订阅', eventPattern: '*',
      targetUrl: 'https://example.com/hook', enabled: true, createdBy: owner.userId,
    }).returning();
    const [delivery] = await db.insert(schema.outboxDelivery).values({
      tenantId: owner.tenantId, eventId: ev.id, subscriptionId: sub.id,
      status: 'DEAD', attempts: 5, lastError: 'HTTP 500',
    }).returning();
    const controller = new OutboxController(outbox);
    const res = await controller.replay({ session: owner } as never, delivery.id);
    expect(res).toEqual({ id: delivery.id, status: 'PENDING' });
    const [after] = await db.select().from(schema.outboxDelivery).where(eq(schema.outboxDelivery.id, delivery.id));
    expect(after.attempts).toBe(0);
    expect(after.status).toBe('PENDING');
    await outbox.deleteSubscription(owner, sub.id);
  });
});

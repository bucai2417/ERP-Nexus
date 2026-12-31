import net from 'node:net';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { eq, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PERMISSIONS as P } from '@nexus/shared';
import * as schema from '../src/db/schema';
import type { Database } from '../src/db/client';
import { AuditService } from '../src/modules/platform/audit.service';
import { NotificationChannelService } from '../src/modules/platform/notification-channel.service';
import { pushNotification } from '../src/modules/platform/notification-sink';
import { isValidEmail, sendSmtpMail } from '../src/common/smtp-mailer';

const db = drizzle(new PGlite(), { schema }) as unknown as Database;
const audit = new AuditService(db);
const channels = new NotificationChannelService(db, audit);
const actor = { tenantId: '', userId: randomUUID(), permissions: [P.NOTIFICATION_CHANNEL_MANAGE] };
const meta = { requestId: 'test-email', clientIp: '127.0.0.1' };

let server: net.Server;
let port = 0;
const received: string[] = [];
const commands: string[] = [];

beforeAll(async () => {
  await db.execute(sql`set row_security = off`);
  await migrate(db as never, { migrationsFolder: path.resolve(__dirname, '../migrations') });
  const [tenant] = await db.insert(schema.tenant).values({ tenantCode: 'EML-1', tenantName: '邮件租户' }).returning();
  actor.tenantId = tenant.id;
  const [user] = await db.insert(schema.userAccount).values({
    loginName: 'email-user', displayName: '邮件用户', passwordHash: 'x',
  }).returning();
  actor.userId = user.id;

  server = net.createServer((socket) => {
    let inData = false;
    let buffer = '';
    socket.write('220 mock.local ESMTP\r\n');
    socket.on('data', (chunk) => {
      buffer += chunk.toString('utf8');
      while (buffer.includes('\r\n')) {
        const idx = buffer.indexOf('\r\n');
        const line = buffer.slice(0, idx);
        buffer = buffer.slice(idx + 2);
        const clean = line.endsWith('\r') ? line.slice(0, -1) : line;
        if (inData) {
          if (clean === '.') { inData = false; socket.write('250 OK queued\r\n'); }
          else received.push(clean);
          continue;
        }
        const cmd = clean.toUpperCase();
        commands.push(clean);
        if (cmd.startsWith('EHLO')) socket.write('250-mock.local\r\n250 AUTH PLAIN LOGIN\r\n');
        else if (cmd.startsWith('AUTH LOGIN')) socket.write('334 VXNlcm5hbWU6\r\n');
        else if (cmd === 'QUIT') { socket.write('221 Bye\r\n'); socket.end(); }
        else if (cmd === 'DATA') { inData = true; socket.write('354 End data with <CR><LF>.<CR><LF>\r\n'); }
        else socket.write('250 OK\r\n');
      }
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  port = (server.address() as net.AddressInfo).port;
});

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

describe('邮箱通知渠道与用户通知邮箱', () => {
  it('校验邮箱格式', () => {
    expect(isValidEmail('user@example.com')).toBe(true);
    expect(isValidEmail('bad@@example.com')).toBe(false);
    expect(isValidEmail('a@b')).toBe(false);
  }, 20000);

  it('SMTP 客户端完成 EHLO/认证/投递并拒绝非法地址', async () => {
    await expect(sendSmtpMail({
      host: '127.0.0.1', port, user: 'u', password: 'p', from: 'noreply@example.com', secure: false,
    }, { to: 'invalid-email', subject: 'x', text: 'y' })).rejects.toThrow();
    await sendSmtpMail({
      host: '127.0.0.1', port, user: 'u', password: 'p', from: 'noreply@example.com', secure: false,
    }, { to: 'user@example.com', subject: '审批通知', text: '您有一条待办审批' });
    expect(received.join('\n')).toContain('Subject: =?UTF-8?B?');
    expect(commands.join('\n')).toContain('RCPT TO:<user@example.com>');
  }, 20000);

  it('保存加密的 SMTP 配置、按用户邮箱生成邮件投递并在发送后脱敏回显', async () => {
    await db.update(schema.userAccount).set({ notifyEmail: 'staff@example.com' })
      .where(eq(schema.userAccount.id, actor.userId));
    const saved = await channels.upsertChannel(actor.tenantId, actor.userId, {
      channelType: 'EMAIL', webhookUrl: '', smtpHost: '127.0.0.1', smtpPort: port,
      smtpUser: 'smtp-user', smtpPassword: 'super-secret-key', smtpFrom: 'noreply@example.com',
      smtpSecure: false, enabled: true,
    }, meta);
    expect(saved.channelType).toBe('EMAIL');
    expect(saved.hasSmtpPassword).toBe(true);
    expect(JSON.stringify(saved)).not.toContain('super-secret-key');
    const raw = await db.select().from(schema.notificationChannel)
      .where(eq(schema.notificationChannel.tenantId, actor.tenantId));
    expect(raw[0].smtpSecretEncrypted).toContain('v1.');
    expect(raw[0].smtpSecretEncrypted).not.toContain('super-secret-key');

    await db.execute(sql`set row_security = off`);
    await pushNotification(db as never, {
      tenantId: actor.tenantId, userId: actor.userId, title: '测试邮件通知', content: '合同审批通过',
    });
    const dispatches = await db.select().from(schema.notificationDispatch)
      .where(eq(schema.notificationDispatch.tenantId, actor.tenantId));
    expect(dispatches).toHaveLength(1);
    expect(dispatches[0].recipientEmail).toBe('staff@example.com');

    const result = await channels.dispatchAll();
    expect(result.sent).toBeGreaterThanOrEqual(1);
    expect(commands.join('\n')).toContain('RCPT TO:<staff@example.com>');
  }, 20000);
});

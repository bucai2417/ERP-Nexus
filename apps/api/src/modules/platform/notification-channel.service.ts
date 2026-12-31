import { BadRequestException, Inject, Injectable, Logger } from '@nestjs/common';
import { createHmac } from 'node:crypto';
import { and, asc, eq, sql } from 'drizzle-orm';
import type { NotificationChannelUpsertInput } from '@nexus/shared';
import type { Database } from '../../db/client';
import { notificationChannel, notificationDispatch, tenant, userAccount, userTenantMembership } from '../../db/schema';
import { withTenant } from '../../db/tenant-tx';
import { isSafeWebhookUrl } from './outbox.service';
import { decryptSecrets, encryptSecrets } from '../../common/secret-box';
import { sendSmtpMail, isValidEmail, type SmtpConfig } from '../../common/smtp-mailer';
import { AuditService } from './audit.service';

const CHANNEL_HOSTS: Record<string, { hosts: string[]; queryKeys: string[] }> = {
  WECOM: { hosts: ['qyapi.weixin.qq.com'], queryKeys: ['key'] },
  DINGTALK: { hosts: ['oapi.dingtalk.com'], queryKeys: ['access_token', 'timestamp', 'sign'] },
};

function isSafeChannelUrl(channelType: string, raw: string): boolean {
  if (channelType === 'EMAIL') return true;
  if (channelType === 'GENERIC') return isSafeWebhookUrl(raw);
  const policy = CHANNEL_HOSTS[channelType];
  if (!policy) return false;
  try {
    const url = new URL(raw);
    if (url.protocol !== 'https:') return false;
    if (url.username || url.password || url.hash) return false;
    if (!policy.hosts.includes(url.hostname.toLowerCase())) return false;
    for (const key of url.searchParams.keys()) {
      if (!policy.queryKeys.includes(key)) return false;
    }
    return true;
  } catch {
    return false;
  }
}
import { DATABASE } from './database.token';
import { t } from '../../common/i18n';

export interface ChannelRequestMeta {
  requestId?: string | null;
  clientIp?: string | null;
}

type ChannelRow = typeof notificationChannel.$inferSelect;

function readSecret(row: ChannelRow): string | null {
  if (row.secretEncrypted) return decryptSecrets(row.secretEncrypted).secret ?? null;
  return row.secret ?? null;
}

function readSmtpSecret(row: ChannelRow): string | null {
  return row.smtpSecretEncrypted ? decryptSecrets(row.smtpSecretEncrypted).secret ?? null : null;
}

function encodeSecret(plain: string | null): string | null {
  return plain ? encryptSecrets({ secret: plain }) : null;
}

@Injectable()
export class NotificationChannelService {
  private readonly logger = new Logger(NotificationChannelService.name);
  private busy = false;

  constructor(
    @Inject(DATABASE) private readonly database: Database,
    private readonly audit: AuditService,
  ) {}

  private view(row: ChannelRow) {
    return {
      id: row.id,
      tenantId: row.tenantId,
      channelType: row.channelType,
      webhookUrl: row.webhookUrl,
      enabled: row.enabled,
      hasSecret: Boolean(readSecret(row)),
      smtpHost: row.smtpHost,
      smtpPort: row.smtpPort,
      smtpUser: row.smtpUser,
      smtpFrom: row.smtpFrom,
      smtpSecure: row.smtpSecure,
      hasSmtpPassword: Boolean(readSmtpSecret(row)),
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    };
  }

  async getChannel(tenantId: string) {
    return withTenant(this.database, tenantId, async (tx) => {
      const [row] = await tx.select().from(notificationChannel).where(eq(notificationChannel.tenantId, tenantId)).limit(1);
      return row ? this.view(row) : null;
    });
  }

  async upsertChannel(tenantId: string, actorId: string, input: NotificationChannelUpsertInput, meta: ChannelRequestMeta) {
    if (input.channelType !== 'EMAIL' && !isSafeChannelUrl(input.channelType, input.webhookUrl)) {
      throw new BadRequestException({ code: 'VALIDATION_FAILED', message: t('err.outbox.unsafeUrl') });
    }
    if (input.channelType === 'EMAIL' && input.smtpFrom && !isValidEmail(input.smtpFrom)) {
      throw new BadRequestException({ code: 'VALIDATION_FAILED', message: t('err.notification.invalidEmail') });
    }
    return withTenant(this.database, tenantId, async (tx) => {
      const [existing] = await tx.select().from(notificationChannel).where(eq(notificationChannel.tenantId, tenantId)).limit(1);
      const plainSecret = input.secret === undefined ? (existing ? readSecret(existing) : null) : input.secret || null;
      const secretEncrypted = encodeSecret(plainSecret);
      const plainSmtpPassword = input.smtpPassword === undefined
        ? (existing ? readSmtpSecret(existing) : null)
        : input.smtpPassword || null;
      const smtpSecretEncrypted = encodeSecret(plainSmtpPassword);
      const isEmail = input.channelType === 'EMAIL';
      const values = {
        tenantId,
        channelType: input.channelType,
        webhookUrl: isEmail ? '' : input.webhookUrl,
        secret: null,
        secretEncrypted: isEmail ? null : secretEncrypted,
        smtpHost: isEmail ? input.smtpHost?.trim() || null : null,
        smtpPort: isEmail ? input.smtpPort ?? null : null,
        smtpUser: isEmail ? input.smtpUser?.trim() || null : null,
        smtpSecretEncrypted: isEmail ? smtpSecretEncrypted : null,
        smtpFrom: isEmail ? input.smtpFrom?.trim() || null : null,
        smtpSecure: isEmail ? Boolean(input.smtpSecure) : false,
        enabled: input.enabled,
      };
      const [row] = await tx
        .insert(notificationChannel)
        .values(values)
        .onConflictDoUpdate({
          target: notificationChannel.tenantId,
          set: { ...values, updatedAt: new Date() },
        })
        .returning();
      await this.audit.record(tx, {
        tenantId,
        userId: actorId,
        action: 'notification.channel.upsert',
        resourceType: 'notification_channel',
        resourceId: row.id,
        payload: {
          channelType: row.channelType, enabled: row.enabled,
          hasSecret: Boolean(row.secretEncrypted), hasSmtpPassword: Boolean(row.smtpSecretEncrypted),
        },
        ...meta,
      });
      return this.view(row);
    });
  }

  private smtpConfigOf(channel: ChannelRow): SmtpConfig {
    if (!channel.smtpHost || !channel.smtpPort || !channel.smtpFrom) {
      throw new Error('SMTP 服务器配置不完整');
    }
    return {
      host: channel.smtpHost,
      port: channel.smtpPort,
      user: channel.smtpUser,
      password: readSmtpSecret(channel),
      from: channel.smtpFrom,
      secure: channel.smtpSecure,
    };
  }

  private async deliver(
    channel: ChannelRow,
    input: { title: string; content?: string | null; link?: string | null; recipientEmail?: string | null },
  ) {
    if (channel.channelType === 'EMAIL') {
      const config = this.smtpConfigOf(channel);
      const to = input.recipientEmail;
      if (!to) throw new Error('收件人邮箱未设置');
      const lines = [input.title, input.content, input.link ? `查看详情：${input.link}` : null].filter(Boolean);
      await sendSmtpMail(config, { to, subject: input.title, text: lines.join('\n') });
      return;
    }
    if (!isSafeChannelUrl(channel.channelType, channel.webhookUrl)) throw new Error('Webhook 地址不安全');
    const channelSecret = readSecret(channel);
    const text = [input.title, input.content, input.link].filter(Boolean).join('\n');
    let url = channel.webhookUrl;
    let body: unknown;
    if (channel.channelType === 'GENERIC') {
      body = { title: input.title, content: input.content ?? null, link: input.link ?? null, source: 'NEXUS_ERP' };
    } else {
      body = { msgtype: 'text', text: { content: text } };
    }
    if (channel.channelType === 'DINGTALK' && channelSecret) {
      const timestamp = Date.now();
      const sign = encodeURIComponent(
        createHmac('sha256', channelSecret).update(`${timestamp}\n${channelSecret}`).digest('base64'),
      );
      url += `${url.includes('?') ? '&' : '?'}timestamp=${timestamp}&sign=${sign}`;
    }
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (channelSecret) headers['x-nexus-signature'] = `sha256=${createHmac('sha256', channelSecret).update(JSON.stringify(body)).digest('hex')}`;
    const res = await fetch(url, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(5000),
      redirect: 'error',
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const textBody = await res.text();
    try {
      const parsed = JSON.parse(textBody) as { errcode?: number; errmsg?: string };
      if (typeof parsed.errcode === 'number' && parsed.errcode !== 0) {
        throw new Error(parsed.errmsg || `errcode ${parsed.errcode}`);
      }
    } catch (err) {
      if (!(err instanceof SyntaxError)) throw err;
    }
  }

  async sendTest(tenantId: string) {
    const raw = await withTenant(this.database, tenantId, async (tx) => {
      const [row] = await tx.select().from(notificationChannel).where(eq(notificationChannel.tenantId, tenantId)).limit(1);
      return row ?? null;
    });
    if (!raw) throw new BadRequestException({ code: 'VALIDATION_FAILED', message: t('err.configure-a-message-channel-first') });
    try {
      const recipient = raw.channelType === 'EMAIL' ? await this.testRecipientEmail(tenantId) : null;
      await this.deliver(raw, {
        title: 'NEXUS ERP 消息通道测试',
        content: `测试时间：${new Date().toLocaleString('zh-CN', { hour12: false })}`,
        link: null,
        recipientEmail: recipient,
      });
      return { ok: true };
    } catch (err) {
      return { ok: false, error: (err as Error).message.slice(0, 300) };
    }
  }

  private async testRecipientEmail(tenantId: string): Promise<string> {
    return withTenant(this.database, tenantId, async (tx) => {
      const rows = await tx
        .select({ email: userAccount.notifyEmail })
        .from(userAccount)
        .innerJoin(userTenantMembership, eq(userTenantMembership.userId, userAccount.id))
        .where(eq(userTenantMembership.tenantId, tenantId))
        .limit(20);
      const email = rows.map(r => r.email).find((v): v is string => Boolean(v && isValidEmail(v)));
      if (!email) throw new Error('当前租户没有用户设置接收通知邮箱');
      return email;
    });
  }

  /** 投递待发送的通知到企业微信 / 钉钉 / 通用 Webhook / 邮箱，失败最多重试 3 次。 */
  async dispatchAll(): Promise<{ sent: number; failed: number; skipped: number }> {
    if (this.busy) return { sent: 0, failed: 0, skipped: 0 };
    this.busy = true;
    let sent = 0;
    let failed = 0;
    let skipped = 0;
    try {
      const tenants = await this.database.select({ id: tenant.id }).from(tenant);
      for (const t of tenants) {
        const pending = await withTenant(this.database, t.id, async (tx) =>
          tx
            .select()
            .from(notificationDispatch)
            .where(and(
              eq(notificationDispatch.tenantId, t.id),
              eq(notificationDispatch.status, 'PENDING'),
              sql`${notificationDispatch.nextRetryAt} is null or ${notificationDispatch.nextRetryAt} <= now()`,
            ))
            .orderBy(asc(notificationDispatch.createdAt))
            .limit(10),
        );
        if (!pending.length) continue;
        const channel = await withTenant(this.database, t.id, async (tx) => {
          const [row] = await tx.select().from(notificationChannel).where(eq(notificationChannel.tenantId, t.id)).limit(1);
          return row ?? null;
        });
        for (const item of pending) {
          if (!channel || !channel.enabled) {
            await this.mark(t.id, item.id, 'SKIPPED', item.attempts, null);
            skipped += 1;
            continue;
          }
          try {
            await this.deliver(channel, {
              title: item.title, content: item.content, link: item.link,
              recipientEmail: channel.channelType === 'EMAIL' ? item.recipientEmail : null,
            });
            await this.mark(t.id, item.id, 'SENT', item.attempts + 1, null);
            sent += 1;
          } catch (err) {
            const attempts = item.attempts + 1;
            const message = (err as Error).message.slice(0, 480);
            const backoffMs = Math.min(60_000, 1000 * 2 ** (attempts - 1));
            if (attempts < 3) {
              await this.mark(t.id, item.id, 'PENDING', attempts, message, new Date(Date.now() + backoffMs));
            } else {
              await this.mark(t.id, item.id, 'FAILED', attempts, message);
            }
            failed += 1;
            this.logger.warn(`dispatch ${item.id} failed (attempt ${attempts}): ${message}`);
          }
        }
      }
    } finally {
      this.busy = false;
    }
    return { sent, failed, skipped };
  }

  private async mark(tenantId: string, id: string, status: string, attempts: number, lastError: string | null, nextRetryAt: Date | null = null) {
    await withTenant(this.database, tenantId, async (tx) => {
      await tx
        .update(notificationDispatch)
        .set({ status, attempts, lastError, nextRetryAt, ...(status === 'SENT' ? { sentAt: new Date() } : {}) })
        .where(and(eq(notificationDispatch.tenantId, tenantId), eq(notificationDispatch.id, id)));
    });
  }
}

import { createHash } from 'node:crypto';
import { HttpException, ServiceUnavailableException } from '@nestjs/common';
import Redis from 'ioredis';
import { t } from '../common/i18n';

export class LoginRateLimiter {
  private readonly entries = new Map<string, { count: number; expiresAt: number }>();
  private readonly redis?: Redis;

  constructor(
    private readonly limit: number,
    private readonly windowSeconds: number,
    redisUrl?: string,
    private readonly keyPrefix = 'auth:ip',
  ) {
    if (redisUrl) this.redis = new Redis(redisUrl, { lazyConnect: true, maxRetriesPerRequest: 1, enableOfflineQueue: false });
  }

  async consume(ip: string): Promise<void> {
    const key = `${this.keyPrefix}:${createHash('sha256').update(ip).digest('hex')}`;
    let count: number;
    let remaining: number;
    if (this.redis) {
      try {
        if (this.redis.status === 'wait') await this.redis.connect();
        const result = await this.redis.eval(
          "local n=redis.call('INCR',KEYS[1]); if n==1 then redis.call('EXPIRE',KEYS[1],ARGV[1]) end; return {n,redis.call('TTL',KEYS[1])}",
          1, key, this.windowSeconds,
        ) as [number, number];
        [count, remaining] = result;
      } catch {
        throw new ServiceUnavailableException(t('err.the-login-protection-service-is-temporarily-un'));
      }
    } else {
      const now = Date.now();
      for (const [expiredKey, entry] of this.entries) if (entry.expiresAt <= now) this.entries.delete(expiredKey);
      const existing = this.entries.get(key);
      if (!existing && this.entries.size >= 5000) throw new ServiceUnavailableException(t('err.too-many-login-attempts-please-try-again-later'));
      const entry = existing ?? { count: 0, expiresAt: now + this.windowSeconds * 1000 };
      entry.count += 1;
      this.entries.set(key, entry);
      count = entry.count;
      remaining = Math.max(1, Math.ceil((entry.expiresAt - now) / 1000));
    }
    if (count > this.limit) {
      throw new HttpException({
        code: 'AUTH_TOO_MANY_ATTEMPTS',
        message: `登录尝试过于频繁，请在 ${remaining} 秒后重试`,
        retryAfterSeconds: remaining,
      }, 429);
    }
  }

  close(): void {
    this.redis?.disconnect();
  }
}

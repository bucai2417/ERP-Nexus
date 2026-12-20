import { createHash } from 'node:crypto';
import { HttpException, ServiceUnavailableException } from '@nestjs/common';
import Redis from 'ioredis';

export class LoginRateLimiter {
  private readonly entries = new Map<string, { count: number; expiresAt: number }>();
  private readonly redis?: Redis;

  constructor(
    private readonly limit: number,
    private readonly windowSeconds: number,
    redisUrl?: string,
  ) {
    if (redisUrl) this.redis = new Redis(redisUrl, { lazyConnect: true, maxRetriesPerRequest: 1, enableOfflineQueue: false });
  }

  async consume(ip: string): Promise<void> {
    const key = `auth:ip:${createHash('sha256').update(ip).digest('hex')}`;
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
        throw new ServiceUnavailableException('登录防护服务暂不可用，请稍后重试');
      }
    } else {
      const now = Date.now();
      for (const [expiredKey, entry] of this.entries) if (entry.expiresAt <= now) this.entries.delete(expiredKey);
      const existing = this.entries.get(key);
      if (!existing && this.entries.size >= 5000) throw new ServiceUnavailableException('登录请求过多，请稍后重试');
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

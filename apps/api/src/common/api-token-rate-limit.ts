import { HttpException } from '@nestjs/common';
import Redis from 'ioredis';
import { config } from '../config';

/** 按 Token 维度的每分钟/每日配额，Redis Lua 原子扣减，无 Redis 时单机内存降级。 */
export class ApiTokenRateLimiter {
  private readonly entries = new Map<string, { minute: number; day: number; minuteReset: number; dayReset: number }>();
  private readonly redis?: Redis;

  constructor(redisUrl = config.sessionDriver === 'redis' ? config.redisUrl : undefined) {
    if (redisUrl) this.redis = new Redis(redisUrl, { lazyConnect: true, maxRetriesPerRequest: 1, enableOfflineQueue: false });
  }

  async consume(tokenId: string, rateLimitPerMinute: number | null, dailyQuota: number | null): Promise<void> {
    const rpm = rateLimitPerMinute && rateLimitPerMinute > 0 ? rateLimitPerMinute : 0;
    const daily = dailyQuota && dailyQuota > 0 ? dailyQuota : 0;
    if (!rpm && !daily) return;
    const now = Date.now();
    const minuteKey = `api:rpm:${tokenId}:${Math.floor(now / 60_000)}`;
    const dayKey = `api:day:${tokenId}:${new Date(now).toISOString().slice(0, 10)}`;
    let minuteCount = 0;
    let dayCount = 0;
    let retryAfter = 60;
    if (this.redis) {
      try {
        if (this.redis.status === 'wait') await this.redis.connect();
        const script = `
          local m = 0
          local d = 0
          if tonumber(ARGV[1]) > 0 then
            m = redis.call('INCR', KEYS[1])
            if m == 1 then redis.call('EXPIRE', KEYS[1], 60) end
          end
          if tonumber(ARGV[2]) > 0 then
            d = redis.call('INCR', KEYS[2])
            if d == 1 then redis.call('EXPIRE', KEYS[2], 86400) end
          end
          return {m, d}
        `;
        const res = await this.redis.eval(script, 2, minuteKey, dayKey, rpm, daily) as [number, number];
        [minuteCount, dayCount] = res;
      } catch {
        // 限流后端不可用时默认拒绝，避免配额绕过
        throw new HttpException({ code: 'API_TOKEN_LIMIT_UNAVAILABLE', message: '接口限流服务暂时不可用' }, 503);
      }
    } else {
      if (this.entries.size > 10000) {
        for (const [k, v] of this.entries) if (v.minuteReset <= now && v.dayReset <= now) this.entries.delete(k);
      }
      const entry = this.entries.get(tokenId) ?? { minute: 0, day: 0, minuteReset: 0, dayReset: 0 };
      if (entry.minuteReset <= now) { entry.minute = 0; entry.minuteReset = now + 60_000; }
      if (entry.dayReset <= now) { entry.day = 0; entry.dayReset = now + 86400_000; }
      if (rpm) entry.minute += 1;
      if (daily) entry.day += 1;
      this.entries.set(tokenId, entry);
      minuteCount = entry.minute;
      dayCount = entry.day;
      retryAfter = Math.max(1, Math.ceil((entry.minuteReset - now) / 1000));
    }
    if ((rpm && minuteCount > rpm) || (daily && dayCount > daily)) {
      throw new HttpException({
        code: 'API_TOKEN_RATE_LIMIT',
        message: 'API Token 调用配额已用尽，请稍后重试',
        retryAfterSeconds: retryAfter,
      }, 429);
    }
  }

  close(): void {
    this.redis?.disconnect();
  }
}

export const apiTokenRateLimiter = new ApiTokenRateLimiter();

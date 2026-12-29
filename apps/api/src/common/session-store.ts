import { config } from '../config';

export interface SessionData {
  userId: string;
  loginName: string;
  displayName: string;
  tenantId: string;
  tenantName: string;
  legalEntityId: string | null;
  legalEntityName: string | null;
  legalEntityIds?: string[];
  roles: string[];
  permissions: string[];
  orgUnitId?: string | null;
  mustChangePassword?: boolean;
  credentialVersion?: string;
  navEntries?: string[] | null;
}

export interface SessionStore {
  set(sid: string, data: SessionData, ttlSeconds: number): Promise<string[]>;
  get(sid: string): Promise<SessionData | null>;
  del(sid: string): Promise<void>;
}

const MAX_CONCURRENT_SESSIONS = Math.max(1, Number(process.env.NEXUS_MAX_SESSIONS_PER_USER ?? 5));

class MemorySessionStore implements SessionStore {
  private map = new Map<string, { data: SessionData; expiresAt: number }>();
  private byUser = new Map<string, string[]>();

  async set(sid: string, data: SessionData, ttlSeconds: number): Promise<string[]> {
    this.map.set(sid, { data, expiresAt: Date.now() + ttlSeconds * 1000 });
    const list = (this.byUser.get(data.userId) ?? []).filter((id) => id !== sid);
    list.push(sid);
    const evicted: string[] = [];
    while (list.length > MAX_CONCURRENT_SESSIONS) {
      const old = list.shift();
      if (old) {
        this.map.delete(old);
        evicted.push(old);
      }
    }
    this.byUser.set(data.userId, list);
    return evicted;
  }

  async get(sid: string): Promise<SessionData | null> {
    const entry = this.map.get(sid);
    if (!entry) return null;
    if (entry.expiresAt < Date.now()) {
      await this.del(sid);
      return null;
    }
    return entry.data;
  }

  async del(sid: string): Promise<void> {
    const entry = this.map.get(sid);
    this.map.delete(sid);
    if (!entry) return;
    const list = this.byUser.get(entry.data.userId);
    if (list) {
      const next = list.filter((id) => id !== sid);
      if (next.length) this.byUser.set(entry.data.userId, next);
      else this.byUser.delete(entry.data.userId);
    }
  }
}

interface MinimalRedis {
  set(key: string, value: string, mode: 'EX', ttl: number): Promise<unknown>;
  get(key: string): Promise<string | null>;
  del(key: string): Promise<unknown>;
  lrange(key: string, start: number, stop: number): Promise<string[]>;
  lrem(key: string, count: number, value: string): Promise<unknown>;
  rpush(key: string, value: string): Promise<unknown>;
  ltrim(key: string, start: number, stop: number): Promise<unknown>;
  expire(key: string, ttl: number): Promise<unknown>;
}

class RedisSessionStore implements SessionStore {
  private client: MinimalRedis;

  constructor(url: string) {
    const RedisCtor = require('ioredis');
    this.client = new RedisCtor(url, { maxRetriesPerRequest: 1 }) as MinimalRedis;
  }

  private indexKey(userId: string): string {
    return `sess:user:${userId}`;
  }

  async set(sid: string, data: SessionData, ttlSeconds: number): Promise<string[]> {
    await this.client.set(`sess:${sid}`, JSON.stringify(data), 'EX', ttlSeconds);
    const key = this.indexKey(data.userId);
    await this.client.lrem(key, 0, sid);
    await this.client.rpush(key, sid);
    const list = await this.client.lrange(key, 0, -1);
    const evicted = list.slice(0, Math.max(0, list.length - MAX_CONCURRENT_SESSIONS));
    for (const old of evicted) await this.client.del(`sess:${old}`);
    await this.client.ltrim(key, -MAX_CONCURRENT_SESSIONS, -1);
    await this.client.expire(key, ttlSeconds);
    return evicted;
  }

  async get(sid: string): Promise<SessionData | null> {
    const raw = await this.client.get(`sess:${sid}`);
    return raw ? (JSON.parse(raw) as SessionData) : null;
  }

  async del(sid: string): Promise<void> {
    const raw = await this.client.get(`sess:${sid}`);
    if (raw) {
      const data = JSON.parse(raw) as SessionData;
      await this.client.lrem(this.indexKey(data.userId), 0, sid);
    }
    await this.client.del(`sess:${sid}`);
  }
}

export const sessionStore: SessionStore =
  config.sessionDriver === 'redis' ? new RedisSessionStore(config.redisUrl) : new MemorySessionStore();

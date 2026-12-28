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
  set(sid: string, data: SessionData, ttlSeconds: number): Promise<void>;
  get(sid: string): Promise<SessionData | null>;
  del(sid: string): Promise<void>;
}

class MemorySessionStore implements SessionStore {
  private map = new Map<string, { data: SessionData; expiresAt: number }>();

  async set(sid: string, data: SessionData, ttlSeconds: number): Promise<void> {
    this.map.set(sid, { data, expiresAt: Date.now() + ttlSeconds * 1000 });
  }

  async get(sid: string): Promise<SessionData | null> {
    const entry = this.map.get(sid);
    if (!entry) return null;
    if (entry.expiresAt < Date.now()) {
      this.map.delete(sid);
      return null;
    }
    return entry.data;
  }

  async del(sid: string): Promise<void> {
    this.map.delete(sid);
  }
}

interface MinimalRedis {
  set(key: string, value: string, mode: 'EX', ttl: number): Promise<unknown>;
  get(key: string): Promise<string | null>;
  del(key: string): Promise<unknown>;
}

class RedisSessionStore implements SessionStore {
  private client: MinimalRedis;

  constructor(url: string) {
    const RedisCtor = require('ioredis');
    this.client = new RedisCtor(url, { maxRetriesPerRequest: 1 }) as MinimalRedis;
  }

  async set(sid: string, data: SessionData, ttlSeconds: number): Promise<void> {
    await this.client.set(`sess:${sid}`, JSON.stringify(data), 'EX', ttlSeconds);
  }

  async get(sid: string): Promise<SessionData | null> {
    const raw = await this.client.get(`sess:${sid}`);
    return raw ? (JSON.parse(raw) as SessionData) : null;
  }

  async del(sid: string): Promise<void> {
    await this.client.del(`sess:${sid}`);
  }
}

export const sessionStore: SessionStore =
  config.sessionDriver === 'redis' ? new RedisSessionStore(config.redisUrl) : new MemorySessionStore();

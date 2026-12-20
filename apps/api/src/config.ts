import fs from 'node:fs';
import path from 'node:path';
import { parseHttpSecurity } from './common/security-config';

function loadEnvFiles(): void {
  const candidates = [
    path.resolve(process.cwd(), '.env'),
    path.resolve(process.cwd(), '../../.env'),
  ];
  for (const file of candidates) {
    if (!fs.existsSync(file)) continue;
    const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/);
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const eq = trimmed.indexOf('=');
      if (eq <= 0) continue;
      const key = trimmed.slice(0, eq).trim();
      const value = trimmed.slice(eq + 1).trim();
      if (!(key in process.env)) process.env[key] = value;
    }
  }
}

loadEnvFiles();

for (const name of ['DATABASE_URL', 'REDIS_URL', 'NEXUS_SECRET_KEY', 'NEXUS_ADMIN_PASSWORD']) {
  const file = process.env[`${name}_FILE`];
  if (!process.env[name] && file) process.env[name] = fs.readFileSync(file, 'utf8').replace(/\r?\n$/, '');
}


function positiveInteger(name: string, defaultValue: number): number {
  const raw = process.env[name];
  if (raw === undefined) return defaultValue;
  const value = Number(raw);
  if (!Number.isSafeInteger(value) || value <= 0) throw new Error(`${name} 必须是正整数`);
  return value;
}

export const config = {
  security: parseHttpSecurity(process.env),
  port: parseInt(process.env.PORT ?? '3001', 10),
  databaseUrl: process.env.DATABASE_URL || undefined,
  sessionDriver: (process.env.SESSION_DRIVER ?? 'memory') as 'memory' | 'redis',
  redisUrl: process.env.REDIS_URL ?? 'redis://localhost:6379',
  sessionTtlHours: parseInt(process.env.SESSION_TTL_HOURS ?? '12', 10),
  login: {
    maxFailedAttempts: positiveInteger('NEXUS_LOGIN_MAX_ATTEMPTS', 5),
    lockMinutes: positiveInteger('NEXUS_LOGIN_LOCK_MINUTES', 15),
    ipMaxAttempts: positiveInteger('NEXUS_LOGIN_IP_MAX_ATTEMPTS', 30),
    ipWindowSeconds: positiveInteger('NEXUS_LOGIN_IP_WINDOW_SECONDS', 300),
  },
  ai: {
    endpoint: process.env.NEXUS_AI_BASE_URL?.trim(),
    model: process.env.NEXUS_AI_MODEL?.trim(),
    key: process.env.NEXUS_AI_KEY,
    tenants: (process.env.NEXUS_AI_TENANTS ?? '').split(',').map(id => id.trim()).filter(Boolean),
  },
};

export const sessionTtlSeconds = config.sessionTtlHours * 3600;

import { isIP } from 'node:net';

export function parseHttpSecurity(env: Record<string, string | undefined>) {
  const production = env.NODE_ENV === 'production';
  const raw = env.NEXUS_PUBLIC_ORIGIN;
  const defaults = ['http://localhost:3001', 'http://127.0.0.1:3001', 'http://localhost:5173', 'http://127.0.0.1:5173'];
  const origins = raw ? raw.split(',').map(value => value.trim()) : production ? [] : defaults;
  for (const origin of origins) {
    const url = new URL(origin);
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash
      || url.hostname.includes('*') || url.pathname !== '/' || origin !== url.origin || (production && url.protocol !== 'https:')) {
      throw new Error('NEXUS_PUBLIC_ORIGIN 必须是完整来源地址，不含路径、凭据或通配符；生产必须使用 HTTPS');
    }
  }
  const trustProxy = (env.NEXUS_TRUST_PROXY ?? '').split(',').map(value => value.trim()).filter(Boolean);
  for (const value of trustProxy) {
    const [address, prefix, extra] = value.split('/');
    const version = isIP(address);
    if (!version || extra !== undefined || (prefix !== undefined
      && (!/^\d+$/.test(prefix) || Number(prefix) < 1 || Number(prefix) > (version === 4 ? 32 : 128)))) {
      throw new Error('NEXUS_TRUST_PROXY 只能指定明确的代理 IP 或非全网 CIDR，禁止 true 或通配符');
    }
  }
  return { production, origins, secureCookies: production, trustProxy };
}

export function assertProductionSettings(env: Record<string, string | undefined>) {
  const security = parseHttpSecurity(env);
  if (!security.production) return;
  if (security.origins.length !== 1) throw new Error('生产启动必须配置唯一 NEXUS_PUBLIC_ORIGIN');
  if (!env.DATABASE_URL || !/^postgres(?:ql)?:\/\//.test(env.DATABASE_URL)) throw new Error('生产启动必须配置 PostgreSQL DATABASE_URL');
  if (env.SESSION_DRIVER !== 'redis' || !env.REDIS_URL || !/^rediss?:\/\//.test(env.REDIS_URL)) {
    throw new Error('生产启动必须配置 Redis 会话及 REDIS_URL');
  }
  if (!env.NEXUS_SECRET_KEY || env.NEXUS_SECRET_KEY.length < 32) throw new Error('生产启动必须配置至少 32 位的稳定 NEXUS_SECRET_KEY');
}

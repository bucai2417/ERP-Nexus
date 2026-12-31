import Fastify from 'fastify';
import cookie from '@fastify/cookie';
import { describe, expect, it } from 'vitest';
import { registerHttpSecurity } from '../src/common/http-security';
import { parseHttpSecurity, assertProductionSettings } from '../src/common/security-config';

async function server(production = false) {
  const app = Fastify({ trustProxy: ['127.0.0.1'] });
  await app.register(cookie);
  registerHttpSecurity(app, { origins: ['https://erp.example.test', 'http://localhost:5173'], secureCookies: production });
  for (const path of ['/api/v1/auth/login', '/api/v1/sales/orders', '/api/v1/portal/token/feedback', '/api/v1/ai/mcp']) {
    app.route({ method: ['POST', 'PUT', 'PATCH', 'DELETE'], url: path, handler: async (_, reply) => {
      reply.setCookie('nx_sid', 'test', { httpOnly: true, sameSite: 'lax', secure: production, path: '/' });
      return { ok: true };
    } });
  }
  app.get('/api/v1/health', async () => ({ ok: true }));
  app.get('/api/v1/attachments/id/download', async () => 'file');
  return app;
}

describe('HTTP 写请求来源保护', () => {
  it('登录、业务、公开门户全部拒绝缺失防护头和跨站来源', async () => {
    const app = await server();
    try {
      for (const url of ['/api/v1/auth/login', '/api/v1/sales/orders', '/api/v1/portal/token/feedback', '/api/v1/ai/mcp']) {
        for (const method of ['POST', 'PUT', 'PATCH', 'DELETE'] as const) {
          expect((await app.inject({ method, url })).statusCode).toBe(403);
          expect((await app.inject({ method, url, headers: { 'x-nexus-csrf': '1', origin: 'https://evil.example.test' } })).statusCode).toBe(403);
          expect((await app.inject({ method, url, headers: { 'x-nexus-csrf': '1', origin: 'null' } })).statusCode).toBe(403);
          expect((await app.inject({ method, url, headers: { 'x-nexus-csrf': '1', 'sec-fetch-site': 'cross-site' } })).statusCode).toBe(403);
          expect((await app.inject({ method, url, headers: { 'x-nexus-csrf': '1', origin: 'http://localhost:5173' } })).statusCode).toBe(200);
          expect((await app.inject({ method, url, headers: { 'x-nexus-csrf': '1' } })).statusCode).toBe(200);
        }
      }
    } finally { await app.close(); }
  });

  it('标准 Bearer nxpat_ 调用开放接口写请求免 CSRF 头，但跨站仍拒绝', async () => {
    const app = await server();
    try {
      const bearer = `Bearer nxpat_${'a'.repeat(48)}`;
      const allowed = await app.inject({ method: 'POST', url: '/api/v1/sales/orders', headers: { authorization: bearer } });
      expect(allowed.statusCode).toBe(200);
      expect((await app.inject({ method: 'POST', url: '/api/v1/ai/mcp', headers: { authorization: bearer } })).statusCode).toBe(200);
      expect((await app.inject({ method: 'POST', url: '/api/v1/sales/orders', headers: { authorization: bearer, 'sec-fetch-site': 'cross-site' } })).statusCode).toBe(403);
      expect((await app.inject({ method: 'POST', url: '/api/v1/sales/orders', headers: { authorization: bearer, origin: 'https://evil.example.test' } })).statusCode).toBe(403);
      expect((await app.inject({ method: 'POST', url: '/api/v1/sales/orders', headers: { authorization: 'Bearer short-token' } })).statusCode).toBe(403);
    } finally { await app.close(); }
  });

  it('跨站预检没有CORS授权，GET健康检查与下载不要求防护头', async () => {
    const app = await server();
    try {
      const preflight = await app.inject({ method: 'OPTIONS', url: '/api/v1/sales/orders', headers: {
        origin: 'https://evil.example.test', 'access-control-request-method': 'POST', 'access-control-request-headers': 'x-nexus-csrf',
      } });
      expect(preflight.headers['access-control-allow-origin']).toBeUndefined();
      expect((await app.inject('/api/v1/health')).statusCode).toBe(200);
      expect((await app.inject('/api/v1/attachments/id/download')).statusCode).toBe(200);
    } finally { await app.close(); }
  });

  it('生产拒绝HTTP写入，可信代理HTTPS才可写，Cookie与安全响应头正确', async () => {
    const app = await server(true);
    try {
      const headers = { 'x-nexus-csrf': '1', origin: 'https://erp.example.test' };
      expect((await app.inject({ method: 'POST', url: '/api/v1/auth/login', headers })).statusCode).toBe(403);
      const res = await app.inject({ method: 'POST', url: '/api/v1/auth/login', headers: { ...headers, 'x-forwarded-proto': 'https' } });
      expect(res.statusCode).toBe(200);
      expect(res.headers['set-cookie']).toContain('Secure');
      expect(res.headers['set-cookie']).toContain('HttpOnly');
      expect(res.headers['strict-transport-security']).toContain('max-age=31536000');
      expect(res.headers['x-content-type-options']).toBe('nosniff');
      const spoofed = await app.inject({ method: 'POST', url: '/api/v1/auth/login', remoteAddress: '192.0.2.2',
        headers: { ...headers, 'x-forwarded-proto': 'https' } });
      expect(spoofed.statusCode).toBe(403);
    } finally { await app.close(); }
  });
});

describe('生产配置边界', () => {
  it('开发兼容3001/5173，生产拒绝缺失配置和不安全来源及代理', () => {
    expect(parseHttpSecurity({}).origins).toContain('http://localhost:5173');
    for (const origin of ['http://erp.example.test', 'https://*.example.test', 'https://erp.example.test/path', 'https://name:pass@erp.example.test']) {
      expect(() => parseHttpSecurity({ NODE_ENV: 'production', NEXUS_PUBLIC_ORIGIN: origin })).toThrow();
    }
    for (const proxy of ['true', '*', '0.0.0.0/0', '::/0', '127.0.0.1/99']) {
      expect(() => parseHttpSecurity({ NEXUS_TRUST_PROXY: proxy })).toThrow();
    }
    expect(() => assertProductionSettings({ NODE_ENV: 'production' })).toThrow();
    const env = { NODE_ENV: 'production', NEXUS_PUBLIC_ORIGIN: 'https://erp.example.test',
      NEXUS_TRUST_PROXY: '172.29.50.2', DATABASE_URL: 'postgres://app:secret@postgres/nexus', SESSION_DRIVER: 'redis',
      REDIS_URL: 'redis://:secret@redis:6379', NEXUS_SECRET_KEY: 'a'.repeat(32) };
    expect(() => assertProductionSettings(env)).not.toThrow();
    expect(() => assertProductionSettings({ ...env, SESSION_DRIVER: 'memory' })).toThrow();
    expect(() => assertProductionSettings({ ...env, DATABASE_URL: '' })).toThrow();
  });
});

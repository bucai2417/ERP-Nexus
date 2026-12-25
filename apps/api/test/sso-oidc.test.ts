import 'reflect-metadata';
import http from 'node:http';
import path from 'node:path';
import { createPrivateKey, generateKeyPairSync, randomUUID, sign as signData } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as schema from '../src/db/schema';
import type { Database } from '../src/db/client';
import { sessionStore } from '../src/common/session-store';
import { encryptSecrets } from '../src/common/secret-box';
import { AuditService } from '../src/modules/platform/audit.service';
import { SsoService } from '../src/modules/identity/sso.service';

const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const privateDer = privateKey.export({ format: 'der', type: 'pkcs8' }) as Buffer;
const publicJwk = publicKey.export({ format: 'jwk' }) as Record<string, unknown>;
const publicJwkWithKid = { ...publicJwk, kid: 'test-key', alg: 'RS256', use: 'sig' };

const pg = new PGlite();
const db = drizzle(pg, { schema }) as unknown as Database;
const audit = new AuditService(db);
const service = new SsoService(db, audit);

let tenantId = '';
let ssoConfigId = '';
let providerBase = '';
let fakeServer: http.Server;
let issuedIdToken = '';
let issuedNonce = '';
let tokenRequests = 0;
const clientId = 'nexus-test-client';
const clientSecret = 'test-secret-value';
const origin = 'http://localhost:3001';

function signJwt(payload: Record<string, unknown>): string {
  const header = Buffer.from(JSON.stringify({ alg: 'RS256', typ: 'JWT', kid: 'test-key' })).toString('base64url');
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = signData('RSA-SHA256', Buffer.from(`${header}.${body}`), createPrivateKey({ key: privateDer, format: 'der', type: 'pkcs8' })).toString('base64url');
  return `${header}.${body}.${sig}`;
}

beforeAll(async () => {
  await migrate(db as never, { migrationsFolder: path.resolve(__dirname, '../migrations') });
  const [t] = await db.insert(schema.tenant).values({ tenantCode: 'SSO', tenantName: 'SSO 测试租户' }).returning();
  tenantId = t.id;
  fakeServer = http.createServer((req, res) => {
    if (req.url === '/.well-known/jwks.json') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ keys: [publicJwkWithKid] }));
      return;
    }
    if (req.url === '/token' && req.method === 'POST') {
      tokenRequests += 1;
      let raw = '';
      req.on('data', (chunk) => { raw += chunk; });
      req.on('end', () => {
        const params = new URLSearchParams(raw);
        if (params.get('client_id') !== clientId || params.get('client_secret') !== clientSecret) {
          res.writeHead(401, { 'content-type': 'application/json' });
          res.end(JSON.stringify({ error: 'invalid_client' }));
          return;
        }
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ access_token: 'fake-access-token', id_token: issuedIdToken }));
      });
      return;
    }
    if (req.url === '/userinfo') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ sub: 'oidc-sub-1', email: 'sso.user@example.com', name: 'SSO 用户' }));
      return;
    }
    res.writeHead(404);
    res.end();
  });
  await new Promise<void>((resolve) => fakeServer.listen(0, '127.0.0.1', () => resolve()));
  const address = fakeServer.address();
  providerBase = `http://127.0.0.1:${typeof address === 'object' && address ? address.port : 0}`;
  const [cfg] = await db.insert(schema.ssoConfig).values({
    tenantId, providerType: 'OIDC', name: '测试 OIDC', issuer: providerBase,
    clientId, clientSecret: encryptSecrets({ clientSecret }), autoCreateUser: true, enabled: true,
  }).returning();
  ssoConfigId = cfg.id;
});
afterAll(async () => {
  await new Promise<void>((resolve) => fakeServer.close(() => resolve()));
  await pg.close();
});

describe('OIDC SSO 登录链路', () => {
  it('start 生成带 state/nonce 的授权 URL 且禁止重放 state', async () => {
    const providers = await service.listProviders();
    expect(providers.find((p) => p.id === ssoConfigId)?.hasClientSecret).toBe(true);
    const started = await service.start(ssoConfigId, origin);
    const url = new URL(started.url);
    expect(url.searchParams.get('response_type')).toBe('code');
    expect(url.searchParams.get('client_id')).toBe(clientId);
    expect(url.searchParams.get('state')).toBe(started.state);
    expect(url.searchParams.get('nonce')).toBeTruthy();
    expect(url.searchParams.get('scope')).toBe('openid profile email');
    issuedIdToken = '';
    await expect(service.callback('code', started.state, origin, '127.0.0.1')).rejects.toMatchObject({ status: 401 });
  });

  it('合法 id_token 完成签名校验、自动建户、会话与审计；state 不可二次使用', async () => {
    const started = await service.start(ssoConfigId, origin);
    const nonce = new URL(started.url).searchParams.get('nonce')!;
    issuedNonce = nonce;
    issuedIdToken = signJwt({
      iss: providerBase, aud: clientId, sub: 'oidc-sub-1', email: 'sso.user@example.com',
      name: 'SSO 用户', nonce: issuedNonce, iat: Math.floor(Date.now() / 1000), exp: Math.floor(Date.now() / 1000) + 300,
    });
    const beforeRequests = tokenRequests;
    const result = await service.callback('auth-code-1', started.state, origin, '127.0.0.1');
    expect(result.redirectTo).toBe('/');
    expect(result.sid).toBeTruthy();
    const session = await sessionStore.get(result.sid);
    expect(session?.loginName).toBe('sso.user@example.com');
    expect(session?.displayName).toBe('SSO 用户');
    expect(session?.credentialVersion).toBeTruthy();
    expect(tokenRequests).toBe(beforeRequests + 1);
    const [user] = await db.select().from(schema.userAccount).where(eq(schema.userAccount.loginName, 'sso.user@example.com'));
    expect(user.email).toBe('sso.user@example.com');
    const logs = await db.select().from(schema.auditEvent).where(eq(schema.auditEvent.action, 'auth.sso.login'));
    expect(logs.length).toBe(1);
    await expect(service.callback('auth-code-1', started.state, origin, '127.0.0.1')).rejects.toMatchObject({ status: 400 });
  });

  it('拒绝 nonce 不匹配、issuer 伪造、过期与篡改签名的 id_token', async () => {
    const cases: Array<{ payload: Record<string, unknown>; tampered?: boolean }> = [
      { payload: { iss: providerBase, aud: clientId, sub: 'oidc-sub-1', nonce: 'wrong-nonce', iat: Math.floor(Date.now() / 1000), exp: Math.floor(Date.now() / 1000) + 300 } },
      { payload: { iss: 'https://evil.example.com', aud: clientId, sub: 'oidc-sub-1', nonce: '', iat: Math.floor(Date.now() / 1000), exp: Math.floor(Date.now() / 1000) + 300 } },
      { payload: { iss: providerBase, aud: clientId, sub: 'oidc-sub-1', nonce: '', iat: Math.floor(Date.now() / 1000) - 600, exp: Math.floor(Date.now() / 1000) - 300 } },
      { payload: { iss: providerBase, aud: clientId, sub: 'oidc-sub-1', nonce: '', iat: Math.floor(Date.now() / 1000), exp: Math.floor(Date.now() / 1000) + 300 }, tampered: true },
    ];
    for (const c of cases) {
      const started = await service.start(ssoConfigId, origin);
      const nonce = new URL(started.url).searchParams.get('nonce')!;
      const payload = { ...c.payload, nonce: c.payload.nonce === 'wrong-nonce' ? 'wrong-nonce' : nonce };
      let token = signJwt(payload);
      if (c.tampered) {
        const parts = token.split('.');
        const forged = Buffer.from(JSON.stringify({ ...payload, sub: 'attacker' })).toString('base64url');
        token = `${parts[0]}.${forged}.${parts[2]}`;
      }
      issuedIdToken = token;
      await expect(service.callback('auth-code', started.state, origin, '127.0.0.1')).rejects.toMatchObject({ status: 401 });
    }
  });

  it('回调超过速率限制时返回 429', async () => {
    let hit = false;
    for (let i = 0; i < 35; i++) {
      try {
        await service.callback('code', 'invalid-state', origin, '192.0.2.77');
      } catch (err) {
        if ((err as { status?: number }).status === 429) { hit = true; break; }
      }
    }
    expect(hit).toBe(true);
  });

  it('saveClientSecret 加密写入并支持清空', async () => {
    const actorUuid = randomUUID();
    const saved = await service.saveClientSecret(tenantId, actorUuid, ssoConfigId, 'rotated-secret');
    expect(saved.hasClientSecret).toBe(true);
    const [row] = await db.select().from(schema.ssoConfig).where(eq(schema.ssoConfig.id, ssoConfigId));
    expect(row.clientSecret).not.toContain('rotated-secret');
    const cleared = await service.saveClientSecret(tenantId, actorUuid, ssoConfigId, null);
    expect(cleared.hasClientSecret).toBe(false);
  });
});

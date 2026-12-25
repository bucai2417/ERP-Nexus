import { BadRequestException, Inject, Injectable, UnauthorizedException } from '@nestjs/common';
import { createHash, createPublicKey, randomBytes, verify as verifySignature, type JsonWebKey, type KeyObject } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import * as argon2 from 'argon2';
import { ERROR_CODES } from '@nexus/shared';
import type { Database } from '../../db/client';
import { legalEntity, ssoConfig, tenant, userAccount, userTenantMembership } from '../../db/schema';
import { withTenant } from '../../db/tenant-tx';
import { sessionStore } from '../../common/session-store';
import { config, sessionTtlSeconds } from '../../config';
import { decryptSecrets, encryptSecrets } from '../../common/secret-box';
import { LoginRateLimiter } from '../../common/login-rate-limit';
import { resolveAccessibleLegalEntities, resolvePermissions } from './access';
import { buildAuthnRequest, encodeRedirectAuthnRequest, normalizeCertificate, verifySamlResponse } from './saml';
import { DATABASE } from '../platform/database.token';
import { AuditService } from '../platform/audit.service';

interface PendingState {
  providerId: string;
  protocol: 'OIDC' | 'SAML';
  nonce: string;
  requestId?: string;
  expiresAt: number;
}

const pendingStates = new Map<string, PendingState>();
const jwksCache = new Map<string, { fetchedAt: number; keys: JsonWebKey[] }>();

function fail(status: number, message: string): never {
  throw new (status === 401 ? UnauthorizedException : BadRequestException)({
    code: status === 401 ? ERROR_CODES.AUTH_INVALID_CREDENTIALS : ERROR_CODES.VALIDATION_FAILED,
    message,
  });
}

function validateHttpsUrl(value: string | null | undefined, label: string): string {
  if (!value) return fail(400, `请配置 ${label}`);
  const raw = String(value);
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return fail(400, `${label} 不是合法 URL`);
  }
  if (url.protocol !== 'https:' && !(url.hostname === 'localhost' || url.hostname === '127.0.0.1')) {
    return fail(400, `${label} 必须使用 HTTPS（本机调试除外）`);
  }
  return raw;
}

function jwkToKeyObject(jwk: JsonWebKey): KeyObject {
  return createPublicKey({ key: jwk, format: 'jwk' });
}

async function loadJwks(issuer: string): Promise<JsonWebKey[]> {
  const cached = jwksCache.get(issuer);
  if (cached && Date.now() - cached.fetchedAt < 10 * 60_000) return cached.keys;
  const url = validateHttpsUrl(`${issuer.replace(/\/+$/, '')}/.well-known/jwks.json`, 'JWKS 地址');
  const res = await fetch(url, { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(8000) });
  if (!res.ok) fail(401, 'SSO JWKS 获取失败');
  const data = await res.json() as { keys?: JsonWebKey[] };
  const keys = Array.isArray(data.keys) ? data.keys : [];
  if (!keys.length) fail(401, 'SSO JWKS 为空');
  jwksCache.set(issuer, { fetchedAt: Date.now(), keys });
  return keys;
}

async function verifyIdToken(
  idToken: string,
  issuer: string,
  clientId: string,
  nonce: string,
  nowSeconds: number,
): Promise<Record<string, unknown>> {
  const parts = idToken.split('.');
  if (parts.length !== 3) fail(401, 'SSO id_token 格式无效');
  let header: { alg?: string; kid?: string };
  let claims: Record<string, unknown>;
  try {
    header = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8')) as { alg?: string; kid?: string };
    claims = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8')) as Record<string, unknown>;
  } catch {
    fail(401, 'SSO id_token 解析失败');
  }
  if (header.alg !== 'RS256' && header.alg !== 'ES256') fail(401, 'SSO id_token 签名算法不受支持');
  if (String(claims.iss ?? '') !== issuer) fail(401, 'SSO id_token issuer 不匹配');
  const aud = claims.aud;
  const audiences = Array.isArray(aud) ? aud.map(String) : [String(aud ?? '')];
  if (!audiences.includes(clientId)) fail(401, 'SSO id_token audience 不匹配');
  if (typeof claims.exp !== 'number' || claims.exp <= nowSeconds) fail(401, 'SSO id_token 已过期');
  if (typeof claims.iat !== 'number' || claims.iat > nowSeconds + 60) fail(401, 'SSO id_token 签发时间无效');
  if (String(claims.nonce ?? '') !== nonce) fail(401, 'SSO id_token nonce 不匹配');

  const keys = await loadJwks(issuer);
  const candidates = header.kid ? keys.filter((k) => k.kid === header.kid) : keys;
  const signature = Buffer.from(parts[2], 'base64url');
  const signed = Buffer.from(`${parts[0]}.${parts[1]}`, 'utf8');
  let verified = false;
  for (const jwk of candidates) {
    if (String(jwk.kty ?? '') === 'RSA' && header.alg !== 'RS256') continue;
    if (String(jwk.kty ?? '') === 'EC' && header.alg !== 'ES256') continue;
    if (String(jwk.alg ?? header.alg) !== header.alg) continue;
    try {
      const keyObject = jwkToKeyObject(jwk as JsonWebKey);
      const algorithm = header.alg === 'RS256' ? 'RSA-SHA256' : 'sha256';
      const keyInput = header.alg === 'ES256'
        ? { key: keyObject, dsaEncoding: 'ieee-p1363' as const }
        : keyObject;
      const ok = verifySignature(algorithm, signed, keyInput, signature);
      if (ok) {
        verified = true;
        break;
      }
    } catch {
      continue;
    }
  }
  if (!verified) fail(401, 'SSO id_token 签名校验失败');
  return claims;
}

@Injectable()
export class SsoService {
  private readonly callbackLimiter = new LoginRateLimiter(
    30, 300, config.sessionDriver === 'redis' ? config.redisUrl : undefined, 'sso:ip',
  );

  constructor(
    @Inject(DATABASE) private readonly database: Database,
    private readonly audit: AuditService,
  ) {}

  /** 登录页用的公开提供方清单：仅暴露 ID、名称、协议与跳转地址，不含任何配置凭据。 */
  async listPublicProviders() {
    const configs = await this.database.select().from(ssoConfig)
      .where(eq(ssoConfig.enabled, true)).orderBy(ssoConfig.name);
    return configs.map((c) => ({
      id: c.id, name: c.name, providerType: c.providerType,
      loginUrl: `/api/v1/auth/sso/start?providerId=${c.id}`,
    }));
  }

  async listProviders() {
    const configs = await this.database.select().from(ssoConfig).orderBy(ssoConfig.name);
    return configs.map((c) => ({
      id: c.id, name: c.name, providerType: c.providerType, issuer: c.issuer,
      clientId: c.clientId, entryUrl: c.entryUrl, enabled: c.enabled,
      autoCreateUser: c.autoCreateUser, hasClientSecret: Boolean(decryptSecrets(c.clientSecret).clientSecret),
      samlEntityId: c.samlEntityId, samlSsoUrl: c.samlSsoUrl,
      hasSamlCertificate: Boolean(c.samlCertificate),
      loginUrl: c.enabled ? `/api/v1/auth/sso/start?providerId=${c.id}` : null,
    }));
  }

  async saveClientSecret(tenantId: string, actorId: string, configId: string, clientSecret: string | null) {
    return withTenant(this.database, tenantId, async (tx) => {
      const [row] = await tx.update(ssoConfig).set({
        clientSecret: clientSecret ? encryptSecrets({ clientSecret }) : null, updatedAt: new Date(),
      }).where(and(eq(ssoConfig.tenantId, tenantId), eq(ssoConfig.id, configId))).returning();
      if (!row) fail(400, 'SSO 配置不存在');
      await this.audit.record(tx, {
        tenantId, userId: actorId, action: 'platform.sso_config.secret', resourceType: 'sso_config',
        resourceId: configId, payload: { cleared: !clientSecret },
      });
      return { id: row.id, hasClientSecret: Boolean(clientSecret) };
    });
  }

  async start(providerId: string, publicOrigin: string) {
    const [cfg] = await this.database.select().from(ssoConfig).where(and(eq(ssoConfig.id, providerId), eq(ssoConfig.enabled, true)));
    if (!cfg) fail(400, 'SSO 提供方不存在或未启用');
    const stateKey = randomBytes(24).toString('hex');
    const nonce = randomBytes(24).toString('hex');
    const now = Date.now();
    for (const [key, value] of pendingStates) if (value.expiresAt < now) pendingStates.delete(key);

    if (cfg.providerType === 'SAML') {
      const ssoUrl = validateHttpsUrl(cfg.samlSsoUrl, 'SAML SSO 地址');
      const entityId = cfg.samlEntityId?.trim();
      if (!entityId) fail(400, 'SAML 提供方缺少 SP EntityId');
      if (!cfg.samlCertificate) fail(400, 'SAML 提供方缺少 IdP 证书');
      try { normalizeCertificate(cfg.samlCertificate); } catch { fail(400, 'SAML IdP 证书格式无效'); }
      const acsUrl = validateHttpsUrl(cfg.redirectUri ?? `${publicOrigin.replace(/\/+$/, '')}/api/v1/auth/sso/saml/acs`, 'SAML ACS 地址');
      const requestId = `_${randomBytes(21).toString('hex')}`;
      const xml = buildAuthnRequest({
        id: requestId,
        issueInstant: new Date(now).toISOString(),
        destination: ssoUrl, acsUrl, entityId, relayState: stateKey,
      });
      pendingStates.set(stateKey, { providerId: cfg.id, protocol: 'SAML', nonce, requestId, expiresAt: now + 10 * 60_000 });
      const url = new URL(ssoUrl);
      url.searchParams.set('SAMLRequest', encodeRedirectAuthnRequest(xml));
      url.searchParams.set('RelayState', stateKey);
      return { url: url.toString(), state: stateKey, requestId, redirectUri: acsUrl, protocol: 'SAML' };
    }

    if (cfg.providerType !== 'OIDC') fail(400, '不支持的 SSO 协议');
    if (!cfg.issuer) fail(400, 'SSO 提供方缺少 issuer');
    if (!cfg.clientId || !decryptSecrets(cfg.clientSecret).clientSecret) fail(400, 'SSO 提供方缺少 clientId 或 clientSecret');
    const authUrl = validateHttpsUrl(cfg.authorizationUrl ?? `${cfg.issuer.replace(/\/+$/, '')}/authorize`, '授权地址');
    const redirectUri = validateHttpsUrl(cfg.redirectUri ?? `${publicOrigin.replace(/\/+$/, '')}/api/v1/auth/sso/callback`, '回调地址');
    pendingStates.set(stateKey, { providerId: cfg.id, protocol: 'OIDC', nonce, expiresAt: now + 10 * 60_000 });
    const url = new URL(authUrl);
    url.searchParams.set('response_type', 'code');
    url.searchParams.set('client_id', cfg.clientId);
    url.searchParams.set('redirect_uri', redirectUri);
    url.searchParams.set('scope', cfg.scopes ?? 'openid profile email');
    url.searchParams.set('state', stateKey);
    url.searchParams.set('nonce', nonce);
    return { url: url.toString(), state: stateKey, redirectUri, protocol: 'OIDC' };
  }

  async callback(code: string, state: string, publicOrigin: string, clientIp: string) {
    await this.callbackLimiter.consume(clientIp);
    const pending = pendingStates.get(state);
    pendingStates.delete(state);
    if (!pending || pending.protocol !== 'OIDC' || pending.expiresAt < Date.now()) fail(400, 'SSO state 无效或已过期，请重新发起登录');
    const [cfg] = await this.database.select().from(ssoConfig).where(and(eq(ssoConfig.id, pending.providerId), eq(ssoConfig.enabled, true)));
    if (!cfg || !cfg.issuer) fail(400, 'SSO 配置已停用或缺少 issuer');
    const clientSecret = decryptSecrets(cfg.clientSecret).clientSecret;
    if (!cfg.clientId || !clientSecret) fail(400, 'SSO 配置缺少凭据');
    const redirectUri = validateHttpsUrl(cfg.redirectUri ?? `${publicOrigin.replace(/\/+$/, '')}/api/v1/auth/sso/callback`, '回调地址');
    const tokenUrl = validateHttpsUrl(cfg.tokenUrl ?? `${cfg.issuer.replace(/\/+$/, '')}/token`, '令牌地址');
    const body = new URLSearchParams({
      grant_type: 'authorization_code', code, redirect_uri: redirectUri,
      client_id: cfg.clientId, client_secret: clientSecret,
    });
    const tokenRes = await fetch(tokenUrl, {
      method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
      body: body.toString(), signal: AbortSignal.timeout(8000),
    });
    if (!tokenRes.ok) fail(401, 'SSO 令牌交换失败');
    const tokenData = await tokenRes.json() as { access_token?: string; id_token?: string; token_type?: string };
    if (!tokenData.id_token) fail(401, 'SSO 未返回 id_token，无法验证身份');
    const claims = await verifyIdToken(tokenData.id_token, cfg.issuer, cfg.clientId, pending.nonce, Math.floor(Date.now() / 1000));
    const accessToken = tokenData.access_token;
    const userinfoUrl = cfg.userinfoUrl ?? `${cfg.issuer.replace(/\/+$/, '')}/userinfo`;
    if (accessToken) {
      const userRes = await fetch(validateHttpsUrl(userinfoUrl, '用户信息地址'), {
        headers: { authorization: `Bearer ${accessToken}`, accept: 'application/json' },
        signal: AbortSignal.timeout(8000),
      });
      if (userRes.ok) {
        const info = await userRes.json() as Record<string, unknown>;
        if (String(info.sub ?? '') && String(info.sub ?? '') !== String(claims.sub ?? '')) fail(401, 'SSO userinfo 身份与 id_token 不一致');
        Object.assign(claims, info);
      }
    }
    const subject = String(claims.sub ?? '');
    const email = String(claims.email ?? '').toLowerCase().trim();
    if (!subject && !email) fail(401, 'SSO 身份信息缺少 sub 或 email');
    const displayName = String(claims.name ?? claims.preferred_username ?? email.split('@')[0] ?? subject);
    return this.issueSession(cfg, subject, email, displayName, { provider: cfg.name, protocol: 'OIDC' });
  }

  async samlCallback(samlResponse: string, relayState: string, publicOrigin: string, clientIp: string) {
    await this.callbackLimiter.consume(clientIp);
    const pending = pendingStates.get(relayState);
    pendingStates.delete(relayState);
    if (!pending || pending.protocol !== 'SAML' || !pending.requestId || pending.expiresAt < Date.now()) {
      fail(400, 'SAML RelayState 无效或已过期，请重新发起登录');
    }
    const [cfg] = await this.database.select().from(ssoConfig).where(and(eq(ssoConfig.id, pending.providerId), eq(ssoConfig.enabled, true)));
    if (!cfg || cfg.providerType !== 'SAML') fail(400, 'SAML 配置已停用或不存在');
    if (!cfg.samlEntityId || !cfg.samlCertificate) fail(400, 'SAML 配置缺少 SP EntityId 或 IdP 证书');
    const acsUrl = validateHttpsUrl(cfg.redirectUri ?? `${publicOrigin.replace(/\/+$/, '')}/api/v1/auth/sso/saml/acs`, 'SAML ACS 地址');
    let xml: string;
    try {
      xml = Buffer.from(samlResponse, 'base64').toString('utf8');
    } catch {
      fail(401, 'SAML Response 编码无效');
    }
    let assertion;
    try {
      assertion = verifySamlResponse(xml, normalizeCertificate(cfg.samlCertificate), {
        entityId: cfg.samlEntityId, acsUrl, requestId: pending.requestId, nowMs: Date.now(),
      });
    } catch (error) {
      fail(401, `SAML 断言校验失败：${error instanceof Error ? error.message : '未知错误'}`);
    }
    const attrs = assertion.attributes;
    const emailAttr = Object.entries(attrs).find(([k]) => /^email|mail$/i.test(k))?.[1]?.[0]
      ?? assertion.nameId;
    const email = (emailAttr ?? '').toLowerCase().trim();
    const subject = assertion.nameId;
    const displayName = attrs.displayName?.[0] ?? attrs.name?.[0] ?? attrs.cn?.[0]
      ?? (email.includes('@') ? email.split('@')[0] : subject);
    return this.issueSession(cfg, subject, email, displayName, { provider: cfg.name, protocol: 'SAML' });
  }

  private async issueSession(
    cfg: typeof ssoConfig.$inferSelect,
    subject: string,
    email: string,
    displayName: string,
    auditPayload: Record<string, unknown>,
  ) {
    let [user] = email
      ? await this.database.select().from(userAccount).where(eq(userAccount.email, email)).limit(1)
      : await this.database.select().from(userAccount).where(eq(userAccount.loginName, `sso:${subject}`)).limit(1);
    if (!user && email) {
      const [byLogin] = await this.database.select().from(userAccount).where(eq(userAccount.loginName, email)).limit(1);
      user = byLogin ?? undefined;
    }
    if (!user) {
      if (!cfg.autoCreateUser) fail(401, 'SSO 账号未绑定本地用户，请联系管理员');
      const passwordHash = await argon2.hash(randomBytes(32).toString('hex'), { type: argon2.argon2id });
      const [tenantRow] = await this.database.select().from(tenant).where(eq(tenant.status, 'ACTIVE')).limit(1);
      if (!tenantRow) fail(401, '系统无可用租户');
      const loginName = email || `sso:${subject}`;
      const [created] = await this.database.insert(userAccount).values({
        loginName, displayName, email: email || null, passwordHash, accountStatus: 'ACTIVE',
      }).returning();
      await this.database.insert(userTenantMembership).values({ tenantId: tenantRow.id, userId: created.id }).onConflictDoNothing();
      user = created;
    }
    if (user.accountStatus !== 'ACTIVE') fail(401, '账号已停用');

    const [membership] = await this.database.select().from(userTenantMembership)
      .where(and(eq(userTenantMembership.userId, user.id), eq(userTenantMembership.membershipStatus, 'ACTIVE'))).limit(1);
    if (!membership) fail(401, '账号未加入任何租户');
    const [tenantRow] = await this.database.select().from(tenant).where(and(eq(tenant.id, membership.tenantId), eq(tenant.status, 'ACTIVE'))).limit(1);
    if (!tenantRow) fail(401, '租户未启用');

    let legalEntityId: string | null = null;
    let legalEntityName: string | null = null;
    if (membership.defaultLegalEntityId) {
      const entityId = membership.defaultLegalEntityId;
      const [le] = await withTenant(this.database, membership.tenantId, (tx) =>
        tx.select().from(legalEntity).where(and(eq(legalEntity.id, entityId), eq(legalEntity.tenantId, membership.tenantId), eq(legalEntity.status, 'ACTIVE'))).limit(1));
      if (le) { legalEntityId = le.id; legalEntityName = le.entityName; }
    }
    const authContext = await withTenant(this.database, membership.tenantId, async (tx) => ({
      access: await resolvePermissions(tx, membership.tenantId, user!.id),
      books: await resolveAccessibleLegalEntities(tx, membership.tenantId, user!.id),
    }));
    const access = authContext.access;
    if (!access) fail(401, '无法解析用户权限');
    await withTenant(this.database, membership.tenantId, async (tx) => {
      await this.audit.record(tx, {
        tenantId: membership.tenantId, userId: user!.id, action: 'auth.sso.login', resourceType: 'sso_config',
        resourceId: cfg.id, payload: { ...auditPayload, loginName: user!.loginName },
      });
    });
    await this.database.update(userAccount).set({ lastLoginAt: new Date(), updatedAt: new Date() }).where(eq(userAccount.id, user.id));
    const sid = createHash('sha256').update(`sso:${randomBytes(32).toString('hex')}`).digest('hex');
    await sessionStore.set(sid, {
      userId: user.id, loginName: user.loginName, displayName: user.displayName,
      tenantId: membership.tenantId, tenantName: tenantRow.tenantName,
      legalEntityId, legalEntityName, legalEntityIds: authContext.books?.ids ?? [],
      roles: access.roles, permissions: access.permissions,
      orgUnitId: access.orgUnitId ?? null,
      mustChangePassword: user.mustChangePassword,
      credentialVersion: createHash('sha256').update(user.passwordHash).digest('hex'),
    }, sessionTtlSeconds);
    return { sid, redirectTo: '/' };
  }
}

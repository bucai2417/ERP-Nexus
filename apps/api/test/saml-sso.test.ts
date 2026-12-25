import 'reflect-metadata';
import path from 'node:path';
import { createHash, createPrivateKey, sign as signData } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as schema from '../src/db/schema';
import type { Database } from '../src/db/client';
import { sessionStore } from '../src/common/session-store';
import { AuditService } from '../src/modules/platform/audit.service';
import { SsoService } from '../src/modules/identity/sso.service';
import { buildAuthnRequest, encodeRedirectAuthnRequest, parseXml } from '../src/modules/identity/saml';
import fixture from './fixtures/saml-test-key.json';

const privateKey = createPrivateKey({ key: fixture.privateKey, format: 'pem' });
const certificatePem = `-----BEGIN CERTIFICATE-----\n${fixture.certificate.match(/.{1,64}/g)?.join('\n')}\n-----END CERTIFICATE-----\n`;
const origin = 'http://localhost:3001';
const entityId = 'urn:nexus:sp:test';
const acsUrl = `${origin}/api/v1/auth/sso/saml/acs`;
const ssoUrl = `${origin}/api/v1/mock-idp/sso`;
const idpEntityId = 'urn:nexus:idp:test';

const pg = new PGlite();
const db = drizzle(pg, { schema }) as unknown as Database;
const service = new SsoService(db, new AuditService(db));

let tenantId = '';
let configId = '';

function xmlEscape(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&apos;');
}

function buildSignedAssertion(input: {
  assertionId: string;
  requestId: string;
  nameId: string;
  audience?: string;
  destination?: string;
  recipient?: string;
  notBefore?: string;
  notOnOrAfter?: string;
  status?: string;
  tamperSignature?: boolean;
}): string {
  const now = new Date();
  const notBefore = input.notBefore ?? new Date(now.getTime() - 60_000).toISOString();
  const notOnOrAfter = input.notOnOrAfter ?? new Date(now.getTime() + 5 * 60_000).toISOString();
  const audience = input.audience ?? entityId;
  const destination = input.destination ?? acsUrl;
  const recipient = input.recipient ?? acsUrl;
  const status = input.status ?? 'urn:oasis:names:tc:SAML:2.0:status:Success';
  const assertionBody = [
    `<saml:Issuer>${idpEntityId}</saml:Issuer>`,
    '<saml:Subject>',
    `<saml:NameID Format="urn:oasis:names:tc:SAML:1.1:nameid-format:emailAddress">${xmlEscape(input.nameId)}</saml:NameID>`,
    `<saml:SubjectConfirmation Method="urn:oasis:names:tc:SAML:2.0:cm:bearer"><saml:SubjectConfirmationData InResponseTo="${xmlEscape(input.requestId)}" NotOnOrAfter="${notOnOrAfter}" Recipient="${xmlEscape(recipient)}"></saml:SubjectConfirmationData></saml:SubjectConfirmation>`,
    '</saml:Subject>',
    `<saml:Conditions NotBefore="${notBefore}" NotOnOrAfter="${notOnOrAfter}">`,
    `<saml:AudienceRestriction><saml:Audience>${xmlEscape(audience)}</saml:Audience></saml:AudienceRestriction>`,
    '</saml:Conditions>',
    '<saml:AuthnStatement AuthnInstant="' + now.toISOString() + '" SessionIndex="_sess1"><saml:AuthnContext><saml:AuthnContextClassRef>urn:oasis:names:tc:SAML:2.0:ac:classes:PasswordProtectedTransport</saml:AuthnContextClassRef></saml:AuthnContext></saml:AuthnStatement>',
    '<saml:AttributeStatement><saml:Attribute Name="displayName"><saml:AttributeValue>SAML 用户</saml:AttributeValue></saml:Attribute></saml:AttributeStatement>',
  ].join('');
  const unsignedAssertion = `<saml:Assertion xmlns:saml="urn:oasis:names:tc:SAML:2.0:assertion" ID="${xmlEscape(input.assertionId)}" IssueInstant="${now.toISOString()}" Version="2.0">${assertionBody}</saml:Assertion>`;
  const canonicalize = (xml: string) => {
    const root = parseXml(xml);
    const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');
    const walk = (node: typeof root, skipSig: boolean): string => {
      if (skipSig && node.name.endsWith(':Signature')) return '';
      const ns = Object.entries(node.attrs).filter(([k]) => k === 'xmlns' || k.startsWith('xmlns:'))
        .sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, v]) => ` ${k}="${esc(v)}"`).join('');
      const attrs = Object.entries(node.attrs).filter(([k]) => !k.startsWith('xmlns'))
        .sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, v]) => ` ${k}="${esc(v)}"`).join('');
      const content = node.text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
        + node.children.map((c) => walk(c, skipSig)).join('');
      return content ? `<${node.name}${ns}${attrs}>${content}</${node.name}>` : `<${node.name}${ns}${attrs}/>`;
    };
    return walk(root, false);
  };
  const digest = createHash('sha256').update(Buffer.from(canonicalize(unsignedAssertion), 'utf8')).digest('base64');
  const signedInfo = '<ds:SignedInfo xmlns:ds="http://www.w3.org/2000/09/xmldsig#">'
    + '<ds:CanonicalizationMethod Algorithm="http://www.w3.org/2001/10/xml-exc-c14n#"/>'
    + '<ds:SignatureMethod Algorithm="http://www.w3.org/2001/04/xmldsig-more#rsa-sha256"/>'
    + `<ds:Reference URI="#${xmlEscape(input.assertionId)}"><ds:Transforms><ds:Transform Algorithm="http://www.w3.org/2000/09/xmldsig#enveloped-signature"/></ds:Transforms>`
    + '<ds:DigestMethod Algorithm="http://www.w3.org/2001/04/xmlenc#sha256"/>'
    + `<ds:DigestValue>${digest}</ds:DigestValue></ds:Reference></ds:SignedInfo>`;
  let signature = signData('RSA-SHA256', Buffer.from(signedInfo, 'utf8'), privateKey).toString('base64');
  if (input.tamperSignature) signature = Buffer.from('tampered-signature').toString('base64');
  const signatureXml = `<ds:Signature xmlns:ds="http://www.w3.org/2000/09/xmldsig#">${signedInfo}<ds:SignatureValue>${signature}</ds:SignatureValue></ds:Signature>`;
  const signedAssertion = `<saml:Assertion xmlns:saml="urn:oasis:names:tc:SAML:2.0:assertion" ID="${xmlEscape(input.assertionId)}" IssueInstant="${now.toISOString()}" Version="2.0">${signatureXml}${assertionBody}</saml:Assertion>`;
  return `<samlp:Response xmlns:samlp="urn:oasis:names:tc:SAML:2.0:protocol" xmlns:saml="urn:oasis:names:tc:SAML:2.0:assertion" ID="_resp1" Version="2.0" IssueInstant="${now.toISOString()}" Destination="${xmlEscape(destination)}">`
    + `<saml:Issuer>${idpEntityId}</saml:Issuer>`
    + `<samlp:Status><samlp:StatusCode Value="${xmlEscape(status)}"/></samlp:Status>`
    + `${signedAssertion}</samlp:Response>`;
}

beforeAll(async () => {
  await migrate(db as never, { migrationsFolder: path.resolve(__dirname, '../migrations') });
  const [t] = await db.insert(schema.tenant).values({ tenantCode: 'SAML', tenantName: 'SAML 测试租户' }).returning();
  tenantId = t.id;
  const [cfg] = await db.insert(schema.ssoConfig).values({
    tenantId, providerType: 'SAML', name: '测试 SAML', enabled: true,
    samlEntityId: entityId, samlSsoUrl: ssoUrl, samlCertificate: certificatePem,
    redirectUri: acsUrl, autoCreateUser: true,
  }).returning();
  configId = cfg.id;
});
afterAll(async () => {
  await pg.close();
});

describe('SAML 2.0 SP 登录链路', () => {
  it('start 生成 deflate+base64url AuthnRequest 与 RelayState', async () => {
    const providers = await service.listProviders();
    expect(providers.find((p) => p.id === configId)?.hasSamlCertificate).toBe(true);
    const started = await service.start(configId, origin);
    expect(started.protocol).toBe('SAML');
    expect(started.redirectUri).toBe(acsUrl);
    const url = new URL(started.url);
    expect(url.searchParams.get('RelayState')).toBe(started.state);
    const deflated = Buffer.from(url.searchParams.get('SAMLRequest')!, 'base64url');
    const { inflateRawSync } = await import('node:zlib');
    const xml = inflateRawSync(deflated).toString('utf8');
    const root = parseXml(xml);
    expect(root.name).toBe('samlp:AuthnRequest');
    expect(root.attrs.ID).toBe(started.requestId);
    expect(root.attrs.Destination).toBe(ssoUrl);
    expect(root.attrs.ProtocolBinding).toBe('urn:oasis:names:tc:SAML:2.0:bindings:HTTP-POST');
    expect(buildAuthnRequest({ id: '_x', issueInstant: new Date().toISOString(), destination: ssoUrl, acsUrl, entityId, relayState: 's' })).toContain(`<saml:Issuer>${entityId}</saml:Issuer>`);
    expect(encodeRedirectAuthnRequest(xml)).toBeTruthy();
  });

  it('合法签名断言完成验签、自动建户、会话与审计；RelayState 不可重放', async () => {
    const started = await service.start(configId, origin);
    const responseXml = buildSignedAssertion({ assertionId: '_a1', requestId: started.requestId!, nameId: 'saml.user@example.com' });
    const result = await service.samlCallback(Buffer.from(responseXml).toString('base64'), started.state, origin, '127.0.0.1');
    expect(result.redirectTo).toBe('/');
    const session = await sessionStore.get(result.sid);
    expect(session?.loginName).toBe('saml.user@example.com');
    expect(session?.displayName).toBe('SAML 用户');
    expect(session?.credentialVersion).toBeTruthy();
    const [user] = await db.select().from(schema.userAccount).where(eq(schema.userAccount.loginName, 'saml.user@example.com'));
    expect(user.email).toBe('saml.user@example.com');
    const logs = await db.select().from(schema.auditEvent).where(eq(schema.auditEvent.action, 'auth.sso.login'));
    expect(logs.length).toBe(1);
    expect(logs[0].payload).toMatchObject({ protocol: 'SAML' });
    await expect(service.samlCallback(Buffer.from(responseXml).toString('base64'), started.state, origin, '127.0.0.1')).rejects.toMatchObject({ status: 400 });
  });

  it('拒绝篡改签名、错误 Audience/Destination/Recipient/InResponseTo、过期与失败状态', async () => {
    const cases: Array<{ build: (requestId: string) => string }> = [
      { build: (rid) => buildSignedAssertion({ assertionId: '_a2', requestId: rid, nameId: 'saml.user@example.com', tamperSignature: true }) },
      { build: (rid) => buildSignedAssertion({ assertionId: '_a3', requestId: rid, nameId: 'saml.user@example.com', audience: 'urn:evil:sp' }) },
      { build: (rid) => buildSignedAssertion({ assertionId: '_a4', requestId: rid, nameId: 'saml.user@example.com', destination: `${origin}/api/v1/evil` }) },
      { build: (rid) => buildSignedAssertion({ assertionId: '_a5', requestId: rid, nameId: 'saml.user@example.com', recipient: `${origin}/api/v1/evil` }) },
      { build: () => buildSignedAssertion({ assertionId: '_a6', requestId: '_other-request', nameId: 'saml.user@example.com' }) },
      { build: (rid) => buildSignedAssertion({ assertionId: '_a7', requestId: rid, nameId: 'saml.user@example.com', notOnOrAfter: new Date(Date.now() - 10 * 60_000).toISOString() }) },
      { build: (rid) => buildSignedAssertion({ assertionId: '_a8', requestId: rid, nameId: 'saml.user@example.com', status: 'urn:oasis:names:tc:SAML:2.0:status:Responder' }) },
    ];
    for (const c of cases) {
      const started = await service.start(configId, origin);
      const encoded = Buffer.from(c.build(started.requestId!)).toString('base64');
      await expect(service.samlCallback(encoded, started.state, origin, '127.0.0.1')).rejects.toMatchObject({ status: 401 });
    }
  });

  it('SAML ACS 回调超过速率限制时返回 429', async () => {
    let hit = false;
    for (let i = 0; i < 35; i++) {
      try {
        await service.samlCallback('aW52YWxpZA==', 'invalid-state', origin, '192.0.2.99');
      } catch (err) {
        if ((err as { status?: number }).status === 429) { hit = true; break; }
      }
    }
    expect(hit).toBe(true);
  });
});

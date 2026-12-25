import { createHash, verify as verifySignature, X509Certificate } from 'node:crypto';
import { deflateRawSync } from 'node:zlib';

const BASE64_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

function toBase64Url(input: Buffer | string): string {
  const buf = typeof input === 'string' ? Buffer.from(input, 'utf8') : input;
  return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64(input: string): Buffer {
  return Buffer.from(input.replace(/\s+/g, ''), 'base64');
}

function xmlEscape(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&apos;');
}

/** 极简 XML 节点解析器：支持属性、文本、子节点与同级同名节点，仅用于受签名保护的 SAML 断言。 */
export interface XmlNode {
  name: string;
  attrs: Record<string, string>;
  text: string;
  children: XmlNode[];
}

export function parseXml(xml: string): XmlNode {
  const root: XmlNode = { name: '#root', attrs: {}, text: '', children: [] };
  const stack: XmlNode[] = [root];
  const token = /<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!\[CDATA\[([\s\S]*?)\]\]>|<\/([A-Za-z_][\w:.-]*)\s*>|<([A-Za-z_][\w:.-]*)((?:\s+[A-Za-z_][\w:.-]*\s*=\s*"[^"]*")*)\s*(\/?)>|([^<]+)/g;
  let match: RegExpExecArray | null;
  while ((match = token.exec(xml)) !== null) {
    const parent = stack[stack.length - 1];
    if (match[2]) {
      if (stack.length > 1) stack.pop();
    } else if (match[3]) {
      const attrs: Record<string, string> = {};
      const attrRe = /([A-Za-z_][\w:.-]*)\s*=\s*"([^"]*)"/g;
      let attr: RegExpExecArray | null;
      while ((attr = attrRe.exec(match[4])) !== null) attrs[attr[1]] = decodeXmlEntities(attr[2]);
      const node: XmlNode = { name: match[3], attrs, text: '', children: [] };
      parent.children.push(node);
      if (!match[5]) stack.push(node);
    } else if (match[1] !== undefined) {
      parent.text += match[1];
    } else if (match[6]) {
      parent.text += decodeXmlEntities(match[6]);
    }
  }
  if (stack.length !== 1) throw new Error('XML 结构无效');
  return root.children[0];
}

function decodeXmlEntities(value: string): string {
  return value.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'").replace(/&amp;/g, '&');
}

function localName(name: string): string {
  return name.includes(':') ? name.slice(name.indexOf(':') + 1) : name;
}

function descendants(node: XmlNode, name: string): XmlNode[] {
  const out: XmlNode[] = [];
  if (localName(node.name) === name) out.push(node);
  for (const child of node.children) out.push(...descendants(child, name));
  return out;
}

function childOf(node: XmlNode, name: string): XmlNode | undefined {
  return node.children.find((c) => localName(c.name) === name);
}

function escapeText(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\r/g, '&#xD;');
}

/** Exclusive C14N 子集：子集顶点渲染所有 visibly utilized 命名空间，后代仅渲染与父级不同的绑定。 */
function canonicalize(
  node: XmlNode,
  skipEnvelopedSignature = false,
  inheritedNs: Record<string, string> = {},
  isApex = false,
): string {
  const ns: Record<string, string> = { ...inheritedNs };
  for (const [k, v] of Object.entries(node.attrs)) {
    if (k === 'xmlns') ns[''] = v;
    else if (k.startsWith('xmlns:')) ns[k.slice(6)] = v;
  }
  const prefixOf = (name: string) => (name.includes(':') ? name.slice(0, name.indexOf(':')) : '');
  const attrEntries = Object.entries(node.attrs).filter(([k]) => k !== 'xmlns' && !k.startsWith('xmlns:'));
  const used = new Set<string>([prefixOf(node.name)]);
  for (const [k] of attrEntries) if (k.includes(':')) used.add(prefixOf(k));
  const nsDecl = [...used].filter((p) => ns[p] && (isApex || inheritedNs[p] !== ns[p])).sort()
    .map((p) => ` xmlns${p ? `:${p}` : ''}="${xmlEscape(ns[p])}"`).join('');
  const attrs = attrEntries.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([k, v]) => ` ${k}="${xmlEscape(v)}"`).join('');
  const children = node.children
    .filter((c) => !(skipEnvelopedSignature && localName(c.name) === 'Signature'))
    .map((c) => canonicalize(c, skipEnvelopedSignature, ns)).join('');
  const content = `${escapeText(node.text)}${children}`;
  return content ? `<${node.name}${nsDecl}${attrs}>${content}</${node.name}>` : `<${node.name}${nsDecl}${attrs}/>`;
}

function inheritedNamespaces(target: XmlNode, root: XmlNode): Record<string, string> {
  const path: XmlNode[] = [];
  const find = (cur: XmlNode): boolean => {
    if (cur === target) return true;
    for (const child of cur.children) {
      path.push(child);
      if (find(child)) return true;
      path.pop();
    }
    return false;
  };
  find(root);
  const ns: Record<string, string> = {};
  for (const node of path) {
    for (const [k, v] of Object.entries(node.attrs)) {
      if (k === 'xmlns') ns[''] = v;
      else if (k.startsWith('xmlns:')) ns[k.slice(6)] = v;
    }
  }
  return ns;
}

export function buildAuthnRequest(input: {
  id: string;
  issueInstant: string;
  destination: string;
  acsUrl: string;
  entityId: string;
  relayState: string;
}): string {
  return [
    '<samlp:AuthnRequest xmlns:samlp="urn:oasis:names:tc:SAML:2.0:protocol"',
    ' xmlns:saml="urn:oasis:names:tc:SAML:2.0:assertion"',
    ` ID="${xmlEscape(input.id)}" Version="2.0" IssueInstant="${xmlEscape(input.issueInstant)}"`,
    ` Destination="${xmlEscape(input.destination)}" ForceAuthn="false" IsPassive="false"`,
    ' ProtocolBinding="urn:oasis:names:tc:SAML:2.0:bindings:HTTP-POST">',
    `<saml:Issuer>${xmlEscape(input.entityId)}</saml:Issuer>`,
    '<samlp:NameIDPolicy Format="urn:oasis:names:tc:SAML:1.1:nameid-format:emailAddress" AllowCreate="true"/>',
    '</samlp:AuthnRequest>',
  ].join('');
}

export function encodeRedirectAuthnRequest(xml: string): string {
  return toBase64Url(deflateRawSync(Buffer.from(xml, 'utf8'), { level: 9 }));
}

export interface SamlAssertionResult {
  nameId: string;
  nameIdFormat: string;
  attributes: Record<string, string[]>;
  audience: string;
  inResponseTo: string | null;
  sessionNotOnOrAfter: string | null;
}

/** 校验 SAML Response 内嵌断言的 XML 签名、摘要、受众、时间窗与 InResponseTo。 */
export function verifySamlResponse(
  responseXml: string,
  certificatePem: string,
  expected: { entityId: string; acsUrl: string; requestId: string; nowMs: number; clockSkewMs?: number },
): SamlAssertionResult {
  const skew = expected.clockSkewMs ?? 120_000;
  const root = parseXml(responseXml);
  if (localName(root.name) !== 'Response') throw new Error('SAML 响应根节点无效');
  const destination = root.attrs.Destination;
  if (destination && destination !== expected.acsUrl) throw new Error('SAML Destination 不匹配');
  const status = descendants(root, 'StatusCode')[0];
  if (status?.attrs.Value && status.attrs.Value !== 'urn:oasis:names:tc:SAML:2.0:status:Success') {
    throw new Error('SAML 身份提供方返回失败状态');
  }
  const assertions = descendants(root, 'Assertion');
  if (assertions.length !== 1) throw new Error('SAML 响应必须包含唯一断言');
  const assertion = assertions[0];
  const signedInfo = descendants(assertion, 'SignedInfo')[0];
  const signatureValue = descendants(assertion, 'SignatureValue')[0];
  if (!signedInfo || !signatureValue?.text) throw new Error('SAML 断言缺少 XML 签名');
  const signature = descendants(assertion, 'Signature')[0];
  const sigAlgorithm = descendants(signedInfo, 'SignatureMethod')[0]?.attrs.Algorithm ?? '';
  const digestAlgorithm = descendants(signedInfo, 'DigestMethod')[0]?.attrs.Algorithm ?? '';
  const digestValue = descendants(signedInfo, 'DigestValue')[0]?.text ?? '';
  const reference = descendants(signedInfo, 'Reference')[0];
  if (!signature || !reference || !reference.attrs.URI) throw new Error('SAML 签名引用无效');
  if (sigAlgorithm !== 'http://www.w3.org/2001/04/xmldsig-more#rsa-sha256') throw new Error('不支持的 SAML 签名算法');
  if (digestAlgorithm !== 'http://www.w3.org/2001/04/xmlenc#sha256') throw new Error('不支持的 SAML 摘要算法');

  const cert = new X509Certificate(certificatePem);
  const signedInfoCanonical = canonicalize(signedInfo, false, inheritedNamespaces(signedInfo, root), true);
  if (!verifySignature('RSA-SHA256', Buffer.from(signedInfoCanonical, 'utf8'), cert.publicKey, fromBase64(signatureValue.text))) {
    throw new Error('SAML 断言签名校验失败');
  }
  const refId = reference.attrs.URI.replace(/^#/, '');
  const target = refId === assertion.attrs.ID ? assertion : descendants(assertion, '*').find((n) => n.attrs.ID === refId);
  // 仅允许对断言本身或断言内元素引用，防止签名覆盖 Response 外层后断言被替换。
  const targetElement = refId === assertion.attrs.ID ? assertion : target;
  if (!targetElement) throw new Error('SAML 签名引用目标不存在');
  const digest = createHash('sha256').update(Buffer.from(canonicalize(targetElement), 'utf8')).digest('base64');
  const expectedDigest = digestValue.replace(/\s+/g, '');
  let computedDigest = createHash('sha256').update(Buffer.from(canonicalize(targetElement, refId === assertion.attrs.ID, inheritedNamespaces(targetElement, root), true), 'utf8')).digest('base64');
  if (computedDigest !== expectedDigest) {
    computedDigest = createHash('sha256').update(Buffer.from(canonicalize(targetElement), 'utf8')).digest('base64');
  }
  if (computedDigest !== expectedDigest) throw new Error('SAML 断言摘要校验失败');

  const conditions = childOf(assertion, 'Conditions');
  const notBefore = conditions?.attrs.NotBefore;
  const notOnOrAfter = conditions?.attrs.NotOnOrAfter;
  const now = expected.nowMs;
  if (!notOnOrAfter || Date.parse(notOnOrAfter) + skew <= now) throw new Error('SAML 断言已过期');
  if (notBefore && Date.parse(notBefore) - skew > now) throw new Error('SAML 断言尚未生效');
  const audiences = descendants(assertion, 'Audience').map((n) => n.text.trim());
  if (!audiences.includes(expected.entityId)) throw new Error('SAML Audience 不匹配');
  const subjectConfirmation = descendants(assertion, 'SubjectConfirmationData')
    .find((n) => n.attrs.Recipient === expected.acsUrl || !n.attrs.Recipient);
  if (!subjectConfirmation) throw new Error('SAML SubjectConfirmation 不匹配');
  if (subjectConfirmation.attrs.Recipient && subjectConfirmation.attrs.Recipient !== expected.acsUrl) {
    throw new Error('SAML Recipient 不匹配');
  }
  if (subjectConfirmation.attrs.NotOnOrAfter && Date.parse(subjectConfirmation.attrs.NotOnOrAfter) + skew <= now) {
    throw new Error('SAML SubjectConfirmation 已过期');
  }
  const inResponseTo = subjectConfirmation.attrs.InResponseTo ?? null;
  if (inResponseTo !== expected.requestId) throw new Error('SAML InResponseTo 不匹配');
  const nameIdNode = childOf(childOf(assertion, 'Subject') ?? { name: '', attrs: {}, text: '', children: [] }, 'NameID');
  const nameId = nameIdNode?.text.trim() ?? '';
  if (!nameId) throw new Error('SAML 断言缺少 NameID');
  const attributes: Record<string, string[]> = {};
  for (const attr of descendants(assertion, 'Attribute')) {
    const key = attr.attrs.Name;
    if (!key) continue;
    attributes[key] = descendants(attr, 'AttributeValue').map((v) => v.text.trim()).filter(Boolean);
  }
  return {
    nameId,
    nameIdFormat: nameIdNode?.attrs.Format ?? '',
    attributes,
    audience: expected.entityId,
    inResponseTo,
    sessionNotOnOrAfter: conditions?.attrs.SessionNotOnOrAfter ?? null,
  };
}

export function normalizeCertificate(value: string): string {
  const cleaned = value.replace(/-----BEGIN CERTIFICATE-----|-----END CERTIFICATE-----/g, '').replace(/\s+/g, '');
  if (!cleaned || !/^[A-Za-z0-9+/=]+$/.test(cleaned)) throw new Error('SAML 证书格式无效');
  const pem = `-----BEGIN CERTIFICATE-----\n${cleaned.match(/.{1,64}/g)?.join('\n') ?? ''}\n-----END CERTIFICATE-----\n`;
  new X509Certificate(pem);
  return pem;
}

export { BASE64_CHARS };

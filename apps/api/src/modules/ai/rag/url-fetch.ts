import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { extractHtmlTitle, htmlToText } from './parsers';

export interface FetchedUrlDocument {
  title: string;
  text: string;
  finalUrl: string;
  contentType: string;
}

const MAX_URL_BYTES = 2 * 1024 * 1024;
const MAX_REDIRECTS = 3;
const ALLOWED_TYPES = ['text/html', 'application/xhtml+xml', 'text/plain', 'text/markdown', 'text/csv', 'application/json'];

function ipv4Blocked(ip: string): boolean {
  const parts = ip.split('.').map(Number);
  if (parts.length !== 4 || parts.some(n => !Number.isInteger(n) || n < 0 || n > 255)) return true;
  const [a, b, c] = parts;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a === 192 && b === 0 && (c === 0 || c === 2)) return true;
  if (a === 198 && (b === 18 || b === 19)) return true;
  if (a === 198 && b === 51 && c === 100) return true;
  if (a === 203 && b === 0 && c === 113) return true;
  return a >= 224;
}

function ipv6Blocked(ip: string): boolean {
  const lower = ip.toLowerCase().replace(/^\[|\]$/g, '');
  if (lower === '::' || lower === '::1') return true;
  const mappedV4 = lower.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
  if (mappedV4) return ipv4Blocked(mappedV4[1]);
  const mappedHex = lower.match(/^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
  if (mappedHex) {
    const hi = parseInt(mappedHex[1], 16);
    const lo = parseInt(mappedHex[2], 16);
    return ipv4Blocked(`${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`);
  }
  return lower.startsWith('fc') || lower.startsWith('fd') || /^fe[89ab]/.test(lower) || lower.startsWith('ff');
}

function isMetadataAddress(address: string): boolean {
  const lower = address.toLowerCase();
  return lower === '169.254.169.254' || lower === '::ffff:a9fe:a9fe' || lower === 'fd00:ec2::254';
}

export function parseSafeUrl(raw: string): URL {
  if (!raw || raw.length > 1000) throw new Error('URL 长度不合法');
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    throw new Error('URL 格式不合法');
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new Error('仅支持 http/https 链接');
  if (url.username || url.password) throw new Error('URL 不允许包含凭据');
  url.hash = '';
  return url;
}

/** 抓取前 SSRF 校验：解析全部 A/AAAA 记录，拒绝内网、回环、链路本地与元数据地址。 */
export async function assertUrlAllowed(raw: string): Promise<URL> {
  const url = parseSafeUrl(raw);
  const allowPrivate = process.env.NEXUS_KB_URL_ALLOW_PRIVATE === '1';
  const host = url.hostname.replace(/^\[|\]$/g, '');
  if (host === 'localhost') {
    if (!allowPrivate) throw new Error('不允许抓取本机或内网地址');
    return url;
  }
  let addresses: string[];
  if (isIP(host)) {
    addresses = [host];
  } else {
    try {
      const found = await lookup(host, { all: true, verbatim: true });
      addresses = found.map(item => item.address);
    } catch {
      throw new Error('域名解析失败');
    }
  }
  if (!addresses.length) throw new Error('域名解析失败');
  for (const address of addresses) {
    const blocked = address.includes(':') ? ipv6Blocked(address) : ipv4Blocked(address);
    if (!blocked) continue;
    if (allowPrivate && !isMetadataAddress(address)) continue;
    throw new Error('目标地址属于内网或保留网段，已拒绝访问');
  }
  return url;
}

async function readLimited(response: Response, limit: number): Promise<Buffer> {
  if (!response.body) return Buffer.alloc(0);
  const reader = response.body.getReader();
  const chunks: Buffer[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > limit) {
      try { await reader.cancel(); } catch { /* ignore */ }
      throw new Error(`页面内容超过 ${Math.round(limit / 1024 / 1024)}MB 上限`);
    }
    chunks.push(Buffer.from(value));
  }
  return Buffer.concat(chunks);
}

export async function fetchUrlDocument(rawUrl: string): Promise<FetchedUrlDocument> {
  let current = await assertUrlAllowed(rawUrl);
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const response = await fetch(current.toString(), {
      method: 'GET',
      redirect: 'manual',
      signal: AbortSignal.timeout(10000),
      headers: {
        'user-agent': 'NexusERP-KB/1.0',
        accept: 'text/html,application/xhtml+xml,text/plain,text/markdown,application/json,text/csv;q=0.9,*/*;q=0.1',
      },
    });
    if ([301, 302, 303, 307, 308].includes(response.status)) {
      const location = response.headers.get('location');
      if (!location) throw new Error('重定向缺少目标地址');
      if (hop === MAX_REDIRECTS) throw new Error('重定向次数过多');
      current = await assertUrlAllowed(new URL(location, current).toString());
      continue;
    }
    if (!response.ok) throw new Error(`抓取失败：HTTP ${response.status}`);
    const contentType = (response.headers.get('content-type') ?? 'text/html').split(';')[0].trim().toLowerCase();
    if (!ALLOWED_TYPES.includes(contentType) && !contentType.endsWith('+xml') && !contentType.startsWith('text/')) {
      throw new Error(`不支持的内容类型：${contentType}`);
    }
    const buffer = await readLimited(response, MAX_URL_BYTES);
    const body = buffer.toString('utf8');
    const isHtml = contentType.includes('html') || contentType.endsWith('+xml');
    const text = isHtml ? htmlToText(body) : body.trim();
    if (!text) throw new Error('页面没有可提取的文本内容');
    const title = (isHtml ? extractHtmlTitle(body) : '') || `${current.hostname}${current.pathname}`;
    return { title: title.slice(0, 200), text, finalUrl: current.toString(), contentType };
  }
  throw new Error('重定向次数过多');
}

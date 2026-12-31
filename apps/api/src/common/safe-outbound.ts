import { isIP } from 'node:net';
import { lookup } from 'node:dns/promises';
import { isSafeWebhookUrl } from '../modules/platform/outbox.service';

function isPrivateIp(ip: string): boolean {
  const v = isIP(ip);
  if (v === 4) {
    const [a, b] = ip.split('.').map(Number);
    return a === 0 || a === 10 || a === 127 || a === 169 && b === 254 || a === 172 && b >= 16 && b <= 31
      || a === 192 && b === 168 || a === 100 && b >= 64 && b <= 127 || a >= 224;
  }
  if (v === 6) {
    const lower = ip.toLowerCase();
    return lower === '::1' || lower === '::' || lower.startsWith('fc') || lower.startsWith('fd')
      || lower.startsWith('fe80') || lower.startsWith('::ffff:');
  }
  return true;
}

/** 禁止内网/元数据/环回地址，生产环境额外做 DNS 解析校验防止 DNS rebinding。 */
export async function assertSafeOutboundUrl(raw: string): Promise<URL> {
  if (!isSafeWebhookUrl(raw) || raw.length > 1000) throw new Error('目标地址不在允许的出站白名单内');
  const url = new URL(raw);
  const host = url.hostname.toLowerCase();
  if (isIP(host)) {
    if (isPrivateIp(host)) throw new Error('目标地址解析到内网或保留地址');
    return url;
  }
  if (process.env.NODE_ENV !== 'production' || process.env.NEXUS_WEBHOOK_ALLOW_PRIVATE === 'true') return url;
  const addresses = await lookup(host, { all: true });
  if (!addresses.length || addresses.some(a => isPrivateIp(a.address))) {
    throw new Error('目标主机解析到内网或保留地址');
  }
  return url;
}

export async function safeOutboundFetch(raw: string, init: RequestInit): Promise<Response> {
  const url = await assertSafeOutboundUrl(raw);
  return fetch(url.toString(), { ...init, redirect: 'error' });
}

/** 判断 IP 字面量或 URL 中的主机是否为内网/保留地址。 */
export function isPrivateOutboundAddress(raw: string): boolean {
  if (isIP(raw)) return isPrivateIp(raw);
  try {
    const host = new URL(raw).hostname.toLowerCase();
    if (isIP(host)) return isPrivateIp(host);
    return false;
  } catch {
    return true;
  }
}

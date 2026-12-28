import { createHash } from 'node:crypto';
import { scrub } from '../agent-model';

const DEFAULT_BASE = 'https://open.feishu.cn';
const MAX_JSON_BYTES = 2 * 1024 * 1024;
const TOKEN_TIMEOUT_MS = 10000;
const API_TIMEOUT_MS = 15000;

export class FeishuApiError extends Error {
  constructor(public readonly code: number, message: string) {
    super(message);
    this.name = 'FeishuApiError';
  }
}

export interface FeishuWikiSpace {
  spaceId: string;
  name: string;
  description: string;
}

export interface FeishuWikiNode {
  nodeToken: string;
  objType: string;
  objToken: string;
  title: string;
  parentNodeToken: string | null;
  hasChild: boolean;
  spaceId: string | null;
}

interface CachedToken {
  token: string;
  expiresAt: number;
}

const tokenCache = new Map<string, CachedToken>();

/** 飞书开放平台地址固定为官方域名；仅允许测试时显式开启本机回环地址。 */
export function feishuBaseUrl(): string {
  const raw = (process.env.NEXUS_FEISHU_API_BASE ?? '').trim();
  if (!raw) return DEFAULT_BASE;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error('飞书 API 地址配置无效');
  }
  const local = url.hostname === 'localhost' || url.hostname === '127.0.0.1' || url.hostname === '::1' || url.hostname === '[::1]';
  if (url.protocol === 'https:') return url.origin;
  if (url.protocol === 'http:' && local && process.env.NEXUS_FEISHU_ALLOW_LOCAL === '1') return url.origin;
  throw new Error('飞书 API 地址仅允许 HTTPS 或本机测试地址');
}

async function readJson(response: Response): Promise<Record<string, unknown>> {
  if (!response.body) return {};
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > MAX_JSON_BYTES) {
      try { await reader.cancel(); } catch { /* ignore */ }
      throw new Error('飞书响应超过大小上限');
    }
    chunks.push(value);
  }
  const text = Buffer.concat(chunks.map(chunk => Buffer.from(chunk))).toString('utf8');
  if (!text) return {};
  try {
    const parsed = JSON.parse(text) as unknown;
    return parsed && typeof parsed === 'object' ? parsed as Record<string, unknown> : {};
  } catch {
    throw new Error('飞书返回了无效的 JSON 响应');
  }
}

async function request(
  method: 'GET' | 'POST', url: string, token: string | null, body?: unknown, timeoutMs = API_TIMEOUT_MS,
): Promise<Record<string, unknown>> {
  const response = await fetch(url, {
    method,
    redirect: 'error',
    signal: AbortSignal.timeout(timeoutMs),
    headers: {
      accept: 'application/json',
      ...(body !== undefined ? { 'content-type': 'application/json; charset=utf-8' } : {}),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const json = await readJson(response);
  const code = typeof json.code === 'number' ? json.code : response.ok ? 0 : response.status;
  if (!response.ok && code === 0) {
    throw new FeishuApiError(response.status, `飞书接口请求失败（HTTP ${response.status}）`);
  }
  if (code !== 0) {
    const raw = typeof json.msg === 'string' ? json.msg : `飞书接口返回错误 ${code}`;
    throw new FeishuApiError(code, scrub(raw).slice(0, 300));
  }
  return json;
}

export async function getTenantAccessToken(appId: string, appSecret: string): Promise<string> {
  const base = feishuBaseUrl();
  const key = `${base}|${appId}|${createHash('sha256').update(appSecret).digest('hex').slice(0, 16)}`;
  const now = Date.now();
  const cached = tokenCache.get(key);
  if (cached && cached.expiresAt > now) return cached.token;
  const json = await request(
    'POST', `${base}/open-apis/auth/v3/tenant_access_token/internal`, null,
    { app_id: appId, app_secret: appSecret }, TOKEN_TIMEOUT_MS,
  );
  const token = typeof json.tenant_access_token === 'string' ? json.tenant_access_token : '';
  if (!token) throw new FeishuApiError(-1, '飞书未返回访问令牌');
  const expireRaw = Number(json.expire ?? 7200);
  const expire = Number.isFinite(expireRaw) ? Math.max(60, Math.min(7200, expireRaw) - 120) : 7080;
  tokenCache.set(key, { token, expiresAt: now + expire * 1000 });
  return token;
}

export async function listWikiSpaces(token: string, pageToken?: string, pageSize = 50): Promise<{
  items: FeishuWikiSpace[]; hasMore: boolean; pageToken: string;
}> {
  const params = new URLSearchParams({ page_size: String(Math.max(1, Math.min(50, pageSize))) });
  if (pageToken) params.set('page_token', pageToken);
  const json = await request('GET', `${feishuBaseUrl()}/open-apis/wiki/v2/spaces?${params.toString()}`, token);
  const data = (json.data ?? {}) as Record<string, unknown>;
  const rows = Array.isArray(data.items) ? data.items : [];
  const items: FeishuWikiSpace[] = [];
  for (const row of rows) {
    if (!row || typeof row !== 'object') continue;
    const item = row as Record<string, unknown>;
    const spaceId = String(item.space_id ?? '').trim();
    if (!spaceId) continue;
    items.push({ spaceId, name: String(item.name ?? spaceId).slice(0, 200), description: String(item.description ?? '').slice(0, 500) });
  }
  return {
    items,
    hasMore: Boolean(data.has_more),
    pageToken: typeof data.page_token === 'string' ? data.page_token : '',
  };
}

function mapNode(row: unknown): FeishuWikiNode | null {
  if (!row || typeof row !== 'object') return null;
  const node = row as Record<string, unknown>;
  const nodeToken = String(node.node_token ?? '').trim();
  if (!nodeToken) return null;
  return {
    nodeToken,
    objType: String(node.obj_type ?? '').trim(),
    objToken: String(node.obj_token ?? '').trim(),
    title: String(node.title ?? '').trim().slice(0, 200),
    parentNodeToken: typeof node.parent_node_token === 'string' && node.parent_node_token ? node.parent_node_token : null,
    hasChild: Boolean(node.has_child),
    spaceId: typeof node.space_id === 'string' && node.space_id ? node.space_id : null,
  };
}

export async function listWikiNodes(
  token: string, spaceId: string, parentNodeToken?: string, pageToken?: string,
): Promise<{ items: FeishuWikiNode[]; hasMore: boolean; pageToken: string }> {
  const params = new URLSearchParams({ page_size: '50' });
  if (parentNodeToken) params.set('parent_node_token', parentNodeToken);
  if (pageToken) params.set('page_token', pageToken);
  const json = await request(
    'GET',
    `${feishuBaseUrl()}/open-apis/wiki/v2/spaces/${encodeURIComponent(spaceId)}/nodes?${params.toString()}`,
    token,
  );
  const data = (json.data ?? {}) as Record<string, unknown>;
  const rows = Array.isArray(data.items) ? data.items : [];
  const items: FeishuWikiNode[] = [];
  for (const row of rows) {
    const node = mapNode(row);
    if (node) items.push({ ...node, spaceId: node.spaceId ?? spaceId });
  }
  return {
    items,
    hasMore: Boolean(data.has_more),
    pageToken: typeof data.page_token === 'string' ? data.page_token : '',
  };
}

export async function getWikiNode(token: string, nodeToken: string): Promise<FeishuWikiNode> {
  const json = await request(
    'GET', `${feishuBaseUrl()}/open-apis/wiki/v2/spaces/get_node?token=${encodeURIComponent(nodeToken)}`, token,
  );
  const data = (json.data ?? {}) as Record<string, unknown>;
  const node = mapNode(data.node);
  if (!node) throw new FeishuApiError(-1, '飞书未返回知识节点');
  return node;
}

export async function getDocxRawContent(token: string, documentId: string): Promise<string> {
  const json = await request(
    'GET',
    `${feishuBaseUrl()}/open-apis/docx/v1/documents/${encodeURIComponent(documentId)}/raw_content`,
    token,
  );
  const data = (json.data ?? {}) as Record<string, unknown>;
  return typeof data.content === 'string' ? data.content : '';
}

export async function testFeishuConnection(appId: string, appSecret: string): Promise<{ spaces: number; firstSpace: string | null }> {
  const token = await getTenantAccessToken(appId, appSecret);
  const page = await listWikiSpaces(token, undefined, 1);
  return { spaces: page.items.length, firstSpace: page.items[0]?.name ?? null };
}

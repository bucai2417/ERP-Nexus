const LOCAL_HOSTS = ['localhost', '127.0.0.1', '[::1]'];

export type ModelEndpointProblem = 'empty' | 'url' | 'query' | 'protocol';

/** 模型服务地址仅允许 https:// 或本机回环 http；禁止账号密码、查询串与锚点。 */
export function modelEndpointProblem(endpoint: string | undefined): ModelEndpointProblem | null {
  if (!endpoint) return 'empty';
  if (!URL.canParse(endpoint)) return 'url';
  const url = new URL(endpoint);
  if (url.username || url.password || url.search || url.hash) return 'query';
  if (url.protocol === 'https:') return null;
  if (url.protocol === 'http:' && LOCAL_HOSTS.includes(url.hostname)) return null;
  return 'protocol';
}

export function assertSafeEndpoint(endpoint: string | undefined): boolean {
  return modelEndpointProblem(endpoint) === null;
}

/** 接受用户粘贴的完整接口地址，补全协议并统一成渠道根地址（例如去掉 /chat/completions、/models、/embeddings 与末尾斜杠）。 */
export function normalizeModelBaseUrl(raw: string | undefined): string {
  let value = (raw ?? '').trim();
  if (!value) return '';
  if (!/^[a-z][a-z\d+.-]*:\/\//i.test(value)) {
    const local = /^(localhost|127\.0\.0\.1|\[::1\])(?=[:/]|$)/i.test(value);
    value = `${local ? 'http' : 'https'}://${value}`;
  }
  value = value.replace(/\/+$/, '');
  value = value.replace(/\/(chat\/completions|completions|models|embeddings)$/i, '');
  value = value.replace(/\/+$/, '');
  return value;
}

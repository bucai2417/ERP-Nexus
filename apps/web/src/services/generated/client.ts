import createClient from 'openapi-fetch';
import type { paths } from './openapi';

// 由 openapi.json 自动生成的强类型客户端（cookie 会话）
export const openapiClient = createClient<paths>({
  baseUrl: typeof window === 'undefined' ? '' : window.location.origin,
  credentials: 'include',
  headers: { 'X-Nexus-CSRF': '1' },
});

import type { FastifyInstance } from 'fastify';

export interface HttpSecurityOptions {
  origins: string[];
  secureCookies: boolean;
}

const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ');

export function registerHttpSecurity(server: FastifyInstance, options: HttpSecurityOptions): void {
  server.addHook('onRequest', async (req, reply) => {
    reply.header('X-Content-Type-Options', 'nosniff');
    reply.header('Referrer-Policy', 'same-origin');
    reply.header('X-Frame-Options', 'DENY');
    reply.header('X-Robots-Tag', 'noindex, nofollow');
    reply.header('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    reply.header('Cross-Origin-Opener-Policy', 'same-origin');
    if (options.secureCookies) reply.header('Content-Security-Policy', CSP);
    else reply.header('Content-Security-Policy-Report-Only', CSP);
    if (req.url.split('?')[0].startsWith('/api/v1')) reply.header('Cache-Control', 'no-store');
    if (options.secureCookies && req.protocol === 'https') reply.header('Strict-Transport-Security', 'max-age=31536000');
    if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) return;
    if (options.secureCookies && req.protocol !== 'https') {
      return reply.code(403).send({ code: 'HTTPS_REQUIRED', message: '生产写操作必须通过 HTTPS' });
    }
    // IdP 的 SAML HTTP-POST Binding 无法携带自定义 CSRF 头，改由 XML 签名、一次性 RelayState 与 InResponseTo 防护。
    if (req.url.split('?')[0] === '/api/v1/auth/sso/saml/acs') return;
    const origin = req.headers.origin;
    const site = req.headers['sec-fetch-site'];
    // 外部程序使用 Bearer API Token 调用开放接口，不带浏览器 CSRF 头；跨站浏览器请求仍被拒绝。
    const urlPath = req.url.split('?')[0];
    const isApiBearerWrite = urlPath.startsWith('/api/v1/')
      && typeof req.headers.authorization === 'string'
      && /^Bearer nxpat_[a-f0-9]{48}$/i.test(req.headers.authorization.trim());
    if (site === 'cross-site') {
      return reply.code(403).send({ code: 'CSRF_REJECTED', message: '请求来源验证失败，请从系统页面操作' });
    }
    if (!isApiBearerWrite && (req.headers['x-nexus-csrf'] !== '1'
      || (origin !== undefined && (typeof origin !== 'string' || !options.origins.includes(origin))))) {
      return reply.code(403).send({ code: 'CSRF_REJECTED', message: '请求来源验证失败，请从系统页面操作' });
    }
    if (isApiBearerWrite && origin !== undefined && (typeof origin !== 'string' || !options.origins.includes(origin))) {
      return reply.code(403).send({ code: 'CSRF_REJECTED', message: '请求来源验证失败，请从系统页面操作' });
    }
    if (req.url.split('?')[0].startsWith('/api/v1/attachments') && req.headers['content-length']) {
      const declared = Number(req.headers['content-length']);
      if (Number.isFinite(declared) && declared > 55 * 1024 * 1024) {
        return reply.code(413).send({ code: 'PAYLOAD_TOO_LARGE', message: '上传文件超过 50MB 上限' });
      }
    }
  });
}

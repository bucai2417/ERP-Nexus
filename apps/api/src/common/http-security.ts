import type { FastifyInstance } from 'fastify';

export interface HttpSecurityOptions {
  origins: string[];
  secureCookies: boolean;
}

export function registerHttpSecurity(server: FastifyInstance, options: HttpSecurityOptions): void {
  server.addHook('onRequest', async (req, reply) => {
    reply.header('X-Content-Type-Options', 'nosniff');
    reply.header('Referrer-Policy', 'same-origin');
    reply.header('X-Frame-Options', 'DENY');
    if (options.secureCookies && req.protocol === 'https') reply.header('Strict-Transport-Security', 'max-age=31536000');
    if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) return;
    if (options.secureCookies && req.protocol !== 'https') {
      return reply.code(403).send({ code: 'HTTPS_REQUIRED', message: '生产写操作必须通过 HTTPS' });
    }
    // IdP 的 SAML HTTP-POST Binding 无法携带自定义 CSRF 头，改由 XML 签名、一次性 RelayState 与 InResponseTo 防护。
    if (req.url.split('?')[0] === '/api/v1/auth/sso/saml/acs') return;
    const origin = req.headers.origin;
    const site = req.headers['sec-fetch-site'];
    // 自定义头阻止跨站表单；不开放 CORS，跨站脚本预检不能获得凭据写入权限。
    if (req.headers['x-nexus-csrf'] !== '1' || site === 'cross-site'
      || (origin !== undefined && (typeof origin !== 'string' || !options.origins.includes(origin)))) {
      return reply.code(403).send({ code: 'CSRF_REJECTED', message: '请求来源验证失败，请从系统页面操作' });
    }
  });
}

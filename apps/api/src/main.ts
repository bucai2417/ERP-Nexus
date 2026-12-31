import 'reflect-metadata';
import fs from 'node:fs';
import path from 'node:path';
import fastifyCookie from '@fastify/cookie';
import fastifyMultipart from '@fastify/multipart';
import fastifyStatic from '@fastify/static';
import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { SwaggerModule } from '@nestjs/swagger';
import { AppModule } from './app.module';
import { config } from './config';
import { registerHttpSecurity } from './common/http-security';
import { registerDocsAccess } from './common/docs-access';
import { DATABASE } from './modules/platform/database.token';
import { LOCALE_HEADER, resolveLocale, runWithLocale } from './common/i18n';
import { registerRequestMetrics } from './common/observability';
import { assertProductionSettings } from './common/security-config';
import { bootstrapDatabase } from './db/bootstrap';
import { createOpenApiDocument } from './openapi-document';
import { AuthService } from './modules/identity/auth.service';
import { SchedulerService } from './modules/scheduler/scheduler.service';
import { AiToolCatalog } from './modules/ai/ai-tool-catalog';

interface FastifyLikeRequest {
  method: string;
  url: string;
}

interface FastifyLikeReply {
  sendFile: (name: string) => Promise<void> | void;
}

async function bootstrap(): Promise<void> {
  assertProductionSettings(process.env);
  await bootstrapDatabase();
  // 附件上传为 JSON Base64（上限 5MB），放宽 Fastify 默认 1MB 请求体限制。
  const app = await NestFactory.create<NestFastifyApplication>(
    AppModule,
    new FastifyAdapter({ bodyLimit: 10 * 1024 * 1024, trustProxy: config.security.trustProxy.length ? config.security.trustProxy : false }),
  );
  await app.register(fastifyCookie as never);
  await app.register(fastifyMultipart as never, {
    limits: { fileSize: 50 * 1024 * 1024, files: 1, fields: 10 },
  });
  registerHttpSecurity(app.getHttpAdapter().getInstance(), config.security);
  registerRequestMetrics(app.getHttpAdapter().getInstance());
  app.setGlobalPrefix('api/v1');

  // 请求级 locale：前端每个请求带 X-Nexus-Locale，服务内用 t() 输出对应语言的业务文案。
  const localeInstance = app.getHttpAdapter().getInstance() as unknown as {
    addHook: (name: string, fn: (req: { headers: Record<string, unknown> }, reply: unknown, done: () => void) => void) => void;
  };
  localeInstance.addHook('onRequest', (req, _reply, done) => {
    runWithLocale(resolveLocale(req.headers[LOCALE_HEADER]), done);
  });

  registerDocsAccess(app.getHttpAdapter().getInstance(), app.get(DATABASE));
  const openApiDocument = createOpenApiDocument(app);
  SwaggerModule.setup('api/docs', app, openApiDocument);
  app.get(AiToolCatalog).initializeFromApp(app);

  const webDist = path.resolve(process.cwd(), '../web/dist');
  if (fs.existsSync(path.join(webDist, 'index.html'))) {
    await app.register(fastifyStatic as never, { root: webDist, prefix: '/' });
    // SPA fallback：无扩展名的页面路由 → index.html（/api 与静态资源放行）
    const instance = app.getHttpAdapter().getInstance() as unknown as {
      addHook: (name: string, fn: (req: FastifyLikeRequest, reply: FastifyLikeReply) => Promise<void>) => void;
    };
    instance.addHook('onRequest', async (req, reply) => {
      if (req.method !== 'GET') return;
      const urlPath = req.url.split('?')[0];
      if (urlPath.startsWith('/api') || urlPath === '/') return;
      if (path.extname(urlPath)) return;
      await reply.sendFile('index.html');
    });
    console.log(`[api] serving web static files from ${webDist}`);
  } else {
    console.log('[api] web/dist not found, API-only mode (run "pnpm build" to serve the frontend)');
  }

  // 生产环境默认密码策略：若管理员仍在使用演示默认密码，标记为「下次登录强制修改」（改密前仅允许 /auth/me、logout、change-password）。
  if (process.env.NODE_ENV === 'production' && !process.env.NEXUS_OPENAPI_ONLY) {
    await app.get(AuthService).enforceProductionPasswordPolicy();
  }

  await app.listen(config.port, '0.0.0.0');
  console.log(`[api] listening on http://localhost:${config.port} (frontend + /api/v1)`);

  // 作业调度中心：每 60 秒检查到期任务（NEXUS_SCHEDULER_TICK_MS 可调，0 关闭）。
  // 内置任务（审批超时自动转办、库存余额校验）周期可在「系统设置 → 调度任务」中调整；
  // 旧环境变量 NEXUS_ESCALATION_INTERVAL_MS 仍可覆盖超时转办周期。
  const scheduler = app.get(SchedulerService);
  await scheduler.ensureJobs();
  const tickMs = Number(process.env.NEXUS_SCHEDULER_TICK_MS ?? 60 * 1000);
  if (!process.env.NEXUS_OPENAPI_ONLY && Number.isFinite(tickMs) && tickMs > 0) {
    setInterval(() => {
      scheduler.tick().catch((err) => console.error('[scheduler] tick failed:', err));
    }, tickMs).unref();
    setTimeout(() => {
      scheduler.tick().catch((err) => console.error('[scheduler] initial tick failed:', err));
    }, 3000).unref();
  }
}

bootstrap().catch((err) => {
  console.error('[api] bootstrap failed:', err);
  process.exit(1);
});

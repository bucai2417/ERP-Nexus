import type { FastifyInstance } from 'fastify';

interface RouteMetric {
  count: number;
  errorCount: number;
  totalDurationMs: number;
  maxDurationMs: number;
}

const startedAt = Date.now();
const routes = new Map<string, RouteMetric>();
let totalRequests = 0;
let errorRequests = 0;
const requestStarts = new WeakMap<object, bigint>();
const MAX_ROUTES = 200;

function logJson(level: 'info' | 'error', fields: Record<string, unknown>) {
  const line = `${JSON.stringify({ time: new Date().toISOString(), level, ...fields })}\n`;
  if (level === 'error') process.stderr.write(line);
  else process.stdout.write(line);
}

export function recordRequest(method: string, route: string, statusCode: number, durationMs: number) {
  totalRequests += 1;
  const isError = statusCode >= 500;
  if (isError) errorRequests += 1;
  const statusClass = `${Math.floor(statusCode / 100)}xx`;
  const key = `${method} ${route} ${statusClass}`;
  const current = routes.get(key);
  if (!current && routes.size >= MAX_ROUTES) return;
  const metric = current ?? { count: 0, errorCount: 0, totalDurationMs: 0, maxDurationMs: 0 };
  metric.count += 1;
  if (isError) metric.errorCount += 1;
  metric.totalDurationMs += durationMs;
  metric.maxDurationMs = Math.max(metric.maxDurationMs, durationMs);
  routes.set(key, metric);
}

export function resetMetrics() {
  routes.clear();
  totalRequests = 0;
  errorRequests = 0;
}

export function getMetricsSnapshot() {
  const memory = process.memoryUsage();
  const byRoute = [...routes.entries()]
    .map(([key, metric]) => {
      const parts = key.split(' ');
      const statusClass = parts.pop() ?? '';
      const method = parts.shift() ?? '';
      const route = parts.join(' ');
      return {
        method,
        route,
        statusClass,
        count: metric.count,
        errorCount: metric.errorCount,
        totalDurationMs: Number(metric.totalDurationMs.toFixed(3)),
        maxDurationMs: Number(metric.maxDurationMs.toFixed(3)),
      };
    })
    .sort((a, b) => b.count - a.count || a.route.localeCompare(b.route));
  return {
    uptimeSeconds: Math.floor((Date.now() - startedAt) / 1000),
    startedAt: new Date(startedAt).toISOString(),
    node: process.version,
    memory: {
      rss: memory.rss,
      heapUsed: memory.heapUsed,
      heapTotal: memory.heapTotal,
      external: memory.external,
    },
    requests: {
      total: totalRequests,
      errors: errorRequests,
      byRoute,
    },
  };
}

export const slowQueryThresholdMs = Number(process.env.NEXUS_SLOW_QUERY_MS ?? 0);

/** 仅当显式开启 NEXUS_SLOW_QUERY_MS 时记录慢查询的 EXPLAIN (ANALYZE, BUFFERS) 摘要（PG 专用）。 */
export async function explainSlowQuery(
  execute: (query: string) => Promise<unknown>,
  query: string,
  durationMs: number,
): Promise<void> {
  if (!Number.isFinite(slowQueryThresholdMs) || slowQueryThresholdMs <= 0 || durationMs < slowQueryThresholdMs) return;
  try {
    const rows = await execute(`EXPLAIN (ANALYZE, BUFFERS) ${query}`);
    logJson('error', { event: 'slow_query', durationMs: Number(durationMs.toFixed(2)), plan: rows });
  } catch {
    logJson('error', { event: 'slow_query', durationMs: Number(durationMs.toFixed(2)) });
  }
}

export function registerRequestMetrics(app: FastifyInstance) {
  app.addHook('onRequest', async (request) => {
    requestStarts.set(request, process.hrtime.bigint());
  });
  app.addHook('onResponse', async (request, reply) => {
    const start = requestStarts.get(request);
    const durationMs = start ? Number(process.hrtime.bigint() - start) / 1e6 : 0;
    const route = request.routeOptions?.url ?? 'unmatched';
    recordRequest(request.method, route, reply.statusCode, durationMs);
    const session = (request as unknown as { session?: { userId?: string; tenantId?: string } }).session;
    logJson('info', {
      event: 'http_request',
      requestId: request.id,
      method: request.method,
      route,
      statusCode: reply.statusCode,
      durationMs: Number(durationMs.toFixed(2)),
      ...(session?.userId ? { userId: session.userId } : {}),
      ...(session?.tenantId ? { tenantId: session.tenantId } : {}),
    });
  });
  app.addHook('onError', async (request, reply, error) => {
    const statusCode = typeof (error as { statusCode?: unknown }).statusCode === 'number'
      ? (error as { statusCode: number }).statusCode
      : reply.statusCode >= 400 ? reply.statusCode : 500;
    logJson('error', {
      event: 'http_error',
      requestId: request.id,
      method: request.method,
      route: request.routeOptions?.url ?? 'unmatched',
      statusCode,
      error: error.message,
    });
  });
}

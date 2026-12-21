import Fastify from 'fastify';
import { beforeEach, describe, expect, it } from 'vitest';
import { getMetricsSnapshot, registerRequestMetrics, resetMetrics } from '../src/common/observability';

describe('结构化日志与请求指标', () => {
  beforeEach(() => resetMetrics());

  it('按路由模板聚合请求，区分 2xx/5xx，并包含运行时内存信息', async () => {
    const app = Fastify();
    registerRequestMetrics(app);
    app.get('/api/v1/items/:id', async () => ({ ok: true }));
    app.get('/api/v1/fail', async () => { throw new Error('boom'); });
    try {
      await app.inject('/api/v1/items/one');
      await app.inject('/api/v1/items/two');
      await app.inject('/api/v1/fail');
      await app.inject('/api/v1/not-found');

      const snapshot = getMetricsSnapshot();
      expect(snapshot.requests.total).toBe(4);
      expect(snapshot.requests.errors).toBe(1);
      expect(snapshot.memory.rss).toBeGreaterThan(0);
      expect(snapshot.uptimeSeconds).toBeGreaterThanOrEqual(0);

      const items = snapshot.requests.byRoute.find((row) => row.route === '/api/v1/items/:id');
      expect(items).toMatchObject({ method: 'GET', statusClass: '2xx', count: 2, errorCount: 0 });
      expect(items?.totalDurationMs).toBeGreaterThanOrEqual(0);
      expect(items?.maxDurationMs).toBeGreaterThanOrEqual(0);

      const failed = snapshot.requests.byRoute.find((row) => row.route === '/api/v1/fail');
      expect(failed).toMatchObject({ statusClass: '5xx', count: 1, errorCount: 1 });

      const unmatched = snapshot.requests.byRoute.find((row) => row.route === 'unmatched');
      expect(unmatched).toMatchObject({ statusClass: '4xx', count: 1, errorCount: 0 });
    } finally {
      await app.close();
    }
  });
});

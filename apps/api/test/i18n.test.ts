import Fastify from 'fastify';
import { describe, expect, it } from 'vitest';
import { currentLocale, LOCALE_HEADER, resolveLocale, runWithLocale, t } from '../src/common/i18n';

async function server() {
  const app = Fastify();
  app.addHook('onRequest', (req, _reply, done) => {
    runWithLocale(resolveLocale((req.headers as Record<string, unknown>)[LOCALE_HEADER]), done);
  });
  app.get('/probe', async () => ({
    locale: currentLocale(),
    typeLabel: t('alert.type.LOW_STOCK'),
    title: t('alert.lowStock.title', { material: 'M-001' }),
    unknown: t('no.such.key'),
  }));
  return app;
}

describe('请求级 locale', () => {
  it('未带头时回落到中文', async () => {
    const app = await server();
    try {
      const body = (await app.inject({ method: 'GET', url: '/probe' })).json();
      expect(body.locale).toBe('zh-CN');
      expect(body.typeLabel).toBe('库存预警');
      expect(body.title).toBe('库存低水位：M-001');
    } finally {
      await app.close();
    }
  });

  it('带 en-US 头时输出英文且占位符正确替换', async () => {
    const app = await server();
    try {
      const body = (await app.inject({ method: 'GET', url: '/probe', headers: { 'x-nexus-locale': 'en-US' } })).json();
      expect(body.locale).toBe('en-US');
      expect(body.typeLabel).toBe('Low stock');
      expect(body.title).toBe('Low stock: M-001');
    } finally {
      await app.close();
    }
  });

  it('未知语言与数组头都安全回落', () => {
    expect(resolveLocale(undefined)).toBe('zh-CN');
    expect(resolveLocale('fr-FR')).toBe('zh-CN');
    expect(resolveLocale('')).toBe('zh-CN');
    expect(resolveLocale(['en-GB', 'zh-CN'])).toBe('en-US');
  });

  it('缺失词条回落到中文再回落到 key', () => {
    runWithLocale('en-US', () => {
      expect(t('no.such.key')).toBe('no.such.key');
      expect(t('alert.risk.high')).toBe('High');
    });
  });

  it('并发请求各自保持自己的 locale，不互相串扰', async () => {
    const app = await server();
    try {
      const [zh, en] = await Promise.all([
        app.inject({ method: 'GET', url: '/probe' }),
        app.inject({ method: 'GET', url: '/probe', headers: { 'x-nexus-locale': 'en-US' } }),
      ]);
      expect(zh.json().typeLabel).toBe('库存预警');
      expect(en.json().typeLabel).toBe('Low stock');
    } finally {
      await app.close();
    }
  });

  it('请求之外（调度任务等）默认中文', () => {
    expect(currentLocale()).toBe('zh-CN');
    expect(t('briefing.notificationTitle', { period: '2026-12' })).toBe('【经营简报】2026-12');
  });
});

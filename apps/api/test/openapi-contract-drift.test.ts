import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { describeContracts } from '../src/openapi-contracts';

const root = path.resolve(__dirname, '../../..');
const published = JSON.parse(fs.readFileSync(path.join(root, 'openapi.json'), 'utf8')) as {
  paths: Record<string, Record<string, { operationId?: string; security?: unknown[]; parameters?: unknown[] }>>;
};

function operations(doc: typeof published) {
  const keys: string[] = [];
  for (const [p, item] of Object.entries(doc.paths)) {
    for (const verb of ['get', 'post', 'put', 'patch', 'delete'] as const) {
      if (item[verb]) keys.push(`${verb.toUpperCase()} ${p}`);
    }
  }
  return keys.sort();
}

describe('OpenAPI 契约漂移', () => {
  it('已发布 openapi.json 全部操作均在契约注册表登记', () => {
    const keys = operations(published);
    expect(keys.length).toBeGreaterThan(400);
    expect(() => describeContracts(JSON.parse(JSON.stringify(published)) as never)).not.toThrow();
  });

  it('公开与受保护操作的安全声明区分 Cookie 与 Bearer nxpat_', () => {
    const protectedOp = published.paths['/api/v1/sales/orders']?.get;
    const publicOp = published.paths['/api/v1/health']?.get;
    expect(protectedOp?.security).toEqual([{ nx_sid: [] }, { nxpat_: [] }]);
    expect(publicOp?.security).toEqual([]);
    const write = published.paths['/api/v1/sales/orders']?.post;
    expect(write?.parameters?.some((p: any) => p.name === 'X-Nexus-CSRF' && p.required === false)).toBe(true);
  });

  it('文档安全方案包含 Bearer nxpat_', () => {
    const raw = fs.readFileSync(path.join(root, 'apps/api/src/openapi-document.ts'), 'utf8');
    expect(raw).toContain("addBearerAuth({ type: 'http', scheme: 'bearer', bearerFormat: 'nxpat_' }, 'nxpat_')");
  });
});

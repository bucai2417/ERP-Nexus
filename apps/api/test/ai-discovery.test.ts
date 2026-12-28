import { describe, expect, it } from 'vitest';
import { Reflector } from '@nestjs/core';
import type { OpenAPIObject } from '@nestjs/swagger';
import { z } from 'zod';
import { attachAgentMetadata } from '../src/openapi-document';
import { RequireAnyPermissions, RequirePermissions } from '../src/common/permissions.decorator';
import { discoverOpenApiTools } from '../src/modules/ai/tool-discovery';
import { ToolRegistry, confirmKey, tenantContext } from '../src/modules/ai/tool-spec';
import type { AgentToolTransport } from '../src/modules/ai/tool-transport';
import { AuditService } from '../src/modules/platform/audit.service';

const op = (overrides: Record<string, unknown> = {}) => ({
  operationId: 'SalesOrderController_listOrders',
  tags: ['sales'],
  security: [{ nx_sid: [] }],
  parameters: [
    { name: 'page', in: 'query', schema: { type: 'integer', minimum: 1 } },
    { name: 'size', in: 'query', schema: { type: 'integer', maximum: 100 } },
    { name: 'keyword', in: 'query', schema: { type: 'string' } },
  ],
  responses: { 200: { description: '成功', content: { 'application/json': { schema: { type: 'object', properties: { items: { type: 'array', items: { type: 'object' } } } } } } } },
  ...overrides,
});

const document = (paths: Record<string, unknown>): OpenAPIObject => ({
  openapi: '3.0.0', info: { title: 'test', version: '1' }, paths: paths as OpenAPIObject['paths'],
});

const fakeTransport: AgentToolTransport = {
  get: async (path, query) => ({
    status: 200,
    body: { items: Array.from({ length: 30 }, (_, i) => ({ id: `row-${i}` })), path, query, note: '凭据已脱敏' },
  }),
};

describe('契约驱动工具自动发现', () => {
  it('新登记只读 GET 路由自动出现工具，写/资金/敏感字段/公开路由被排除', () => {
    const specs = discoverOpenApiTools(document({
      '/api/v1/sales/orders': { get: op() },
      '/api/v1/finance/payments': { get: op({ tags: ['finance'], parameters: [] }) },
      '/api/v1/sales/orders/{id}/confirm': { post: op() },
      '/api/v1/ai/config': { get: op({ tags: ['ai'], parameters: [] }) },
      '/api/v1/health': { get: op({ tags: ['health'], security: [], parameters: [] }) },
      '/api/v1/integrations': { get: op({ tags: ['integrations'], parameters: [] }) },
      '/api/v1/purchase/orders': { get: op({ tags: ['purchase'], parameters: [], 'x-nexus-agent': { expose: 'deny' } }) },
      '/api/v1/inventory/secrets': { get: op({ tags: ['inventory'], parameters: [], responses: { 200: { content: { 'application/json': { schema: { type: 'object', properties: { apiKey: { type: 'string' } } } } } } } }) },
    }));
    expect(specs.map(s => s.name)).toEqual(['get_sales_sales_orders']);
    expect(specs[0].source).toBe('openapi');
    expect(specs[0].risk).toBe('safe');
    expect(Object.keys((specs[0].argsSchema as z.ZodObject<Record<string, z.ZodTypeAny>>).shape)).toEqual(['page', 'size', 'keyword']);
  });

  it('执行时限制行数、脱敏敏感字段并包裹不可信数据标记', async () => {
    const [spec] = discoverOpenApiTools(document({ '/api/v1/sales/orders': { get: op() } }));
    const ctx = tenantContext(null as never, new AuditService(null as never),
      { tenantId: 't1', userId: 'u1', permissions: ['sales:order:view'], legalEntityId: null },
      { trace: [] });
    ctx.transport = fakeTransport;
    ctx.cookie = 'nx_sid=test';
    const registry = new ToolRegistry();
    await expect(registry.call(spec, { page: 1, size: 100, keyword: 'abc' }, ctx)).rejects.toThrow('参数不正确');
    const result = await registry.call(spec, { page: 1, size: 20, keyword: 'abc' }, ctx);
    expect(result.content).toContain('<untrusted_data>');
    expect(result.content).not.toContain('sk-leak');
    expect((result.content.match(/row-\d+/g) ?? []).length).toBe(20);
    expect(ctx.trace).toHaveLength(2);
    expect(ctx.trace[1]).toMatchObject({ tool: spec.name, status: 'ok', source: 'openapi' });
  });

  it('参数白名单、权限交集、租户策略与危险工具确认', async () => {
    const [spec] = discoverOpenApiTools(document({ '/api/v1/sales/orders': { get: op({ 'x-nexus-agent': { requiredPermissions: ['sales:order:view'], summary: '查询销售订单' } }) } }));
    const registry = new ToolRegistry();
    registry.register(spec);
    const actor = { tenantId: 't1', userId: 'u1', permissions: ['ai:assistant:use'], legalEntityId: null };
    expect(registry.list(actor)).toHaveLength(0);
    expect(registry.list({ ...actor, permissions: ['sales:order:view'] })).toHaveLength(1);
    expect(registry.list({ ...actor, permissions: ['sales:order:view'] }, { [spec.name]: { enabled: false, requireConfirm: false } })).toHaveLength(0);
    const ctx = tenantContext(null as never, new AuditService(null as never),
      { ...actor, permissions: ['sales:order:view'] }, { trace: [] });
    await expect(registry.call(spec, { unknown: 1 }, ctx)).rejects.toThrow('参数不正确');
    expect(spec.description).toBe('查询销售订单');
    expect(confirmKey('tool_a', { b: 2, a: 1 })).toBe(confirmKey('tool_a', { a: 1, b: 2 }));

    const danger: typeof spec = {
      ...spec, name: 'danger_tool', risk: 'danger', needsConfirm: true,
      handler: async () => 'done',
    };
    registry.register(danger);
    const first = await registry.call(danger, {}, ctx);
    expect(first.confirmRequired?.key).toBe(confirmKey('danger_tool', {}));
    ctx.confirmedKeys.add(first.confirmRequired!.key);
    const second = await registry.call(danger, {}, ctx);
    expect(second.content).toBe('done');
  });

  it('路径参数按模板校验并替换，不作为查询参数透传', async () => {
    const [spec] = discoverOpenApiTools(document({
      '/api/v1/extended/boms/{id}/lines': { get: op({
        tags: ['extended'],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
        'x-nexus-agent': { requiredPermissions: ['manufacturing:view'] },
      }) },
    }));
    expect(spec.name).toBe('get_extended_extended_boms_id_lines');
    let seenPath = '';
    let seenQuery: Record<string, unknown> = {};
    const ctx = tenantContext(null as never, new AuditService(null as never),
      { tenantId: 't1', userId: 'u1', permissions: ['manufacturing:view'], legalEntityId: null },
      { trace: [] });
    ctx.transport = {
      get: async (path, query) => {
        seenPath = path;
        seenQuery = query;
        return { status: 200, body: { items: [] } };
      },
    };
    const registry = new ToolRegistry();
    await expect(registry.call(spec, { id: 'not-a-uuid' }, ctx)).rejects.toThrow('参数不正确');
    const id = '7d6b1f8e-4c39-4f0e-9a5f-0c3f6b7e9a12';
    const result = await registry.call(spec, { id }, ctx);
    expect(result.content).toContain('<untrusted_data>');
    expect(seenPath).toBe(`/api/v1/extended/boms/${id}/lines`);
    expect(seenQuery.id).toBeUndefined();
  });

  it('requiredAnyPermissions 满足任一即可，无权限时拒绝调用', async () => {
    const [spec] = discoverOpenApiTools(document({
      '/api/v1/org/legal-entities': { get: op({
        tags: ['organization'], parameters: [],
        'x-nexus-agent': { requiredPermissions: [], requiredAnyPermissions: ['platform:org:view', 'identity:user:manage'] },
      }) },
    }));
    const registry = new ToolRegistry();
    registry.register(spec);
    const base = { tenantId: 't1', userId: 'u1', legalEntityId: null };
    expect(registry.list({ ...base, permissions: ['platform:org:view'] })).toHaveLength(1);
    expect(registry.list({ ...base, permissions: ['identity:user:manage'] })).toHaveLength(1);
    expect(registry.list({ ...base, permissions: ['sales:order:view'] })).toHaveLength(0);
    const ctx = tenantContext(null as never, new AuditService(null as never),
      { ...base, permissions: ['sales:order:view'] }, { trace: [] });
    await expect(registry.call(spec, {}, ctx)).rejects.toThrow('无执行权限');
  });

  it('类级权限写入工具元数据，方法级声明覆盖类级', () => {
    class FakeReportController {
      list() { return null; }
      custom() { return null; }
    }
    RequirePermissions('report:dashboard:view')(FakeReportController);
    RequireAnyPermissions('platform:org:view', 'identity:user:manage')(
      FakeReportController.prototype, 'custom',
      Object.getOwnPropertyDescriptor(FakeReportController.prototype, 'custom')!,
    );
    const reflector = new Reflector();
    const app = {
      get: (token: unknown) => {
        if (token === Reflector) return reflector;
        throw new Error('unexpected token');
      },
      container: {
        getModules: () => new Map([['m', {
          controllers: new Map([['c', { instance: new FakeReportController(), metatype: FakeReportController }]]),
        }]]),
      },
    };
    const doc = {
      openapi: '3.0.0', info: { title: 't', version: '1' },
      paths: {
        '/api/v1/reports/orders': { get: { operationId: 'FakeReportController_list' } },
        '/api/v1/custom': { get: { operationId: 'FakeReportController_custom' } },
      },
    };
    attachAgentMetadata(app as never, doc as never);
    expect(doc.paths['/api/v1/reports/orders'].get['x-nexus-agent'])
      .toMatchObject({ requiredPermissions: ['report:dashboard:view'] });
    expect(doc.paths['/api/v1/custom'].get['x-nexus-agent'])
      .toMatchObject({ requiredPermissions: ['report:dashboard:view'], requiredAnyPermissions: ['platform:org:view', 'identity:user:manage'] });
  });
});

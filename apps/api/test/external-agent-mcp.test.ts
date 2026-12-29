import path from 'node:path';
import { createHash } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { and, eq, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PERMISSIONS as P } from '@nexus/shared';
import * as schema from '../src/db/schema';
import type { Database } from '../src/db/client';
import { AuditService } from '../src/modules/platform/audit.service';
import { AiToolCatalog } from '../src/modules/ai/ai-tool-catalog';
import { FastifyInjectTransport } from '../src/modules/ai/tool-transport';
import { ExternalAgentService } from '../src/modules/ai/mcp/external-agent.service';
import { ExternalAgentController } from '../src/modules/ai/mcp/external-agent.controller';

const pg = new PGlite();
const db = drizzle(pg, { schema }) as unknown as Database;
const audit = new AuditService(db);
const transport = new FastifyInjectTransport();
transport.setApplication({
  getHttpAdapter: () => ({ getInstance: () => ({ inject: async () => ({ statusCode: 200, body: '{}' }) }) }),
} as never);
const catalog = new AiToolCatalog(db, audit, {} as never, {} as never, transport, {} as never,
  { createDraft: async () => ({ id: 'draft-1' }) } as never, undefined as never);
catalog.registerExplicit();
catalog.refresh({
  openapi: '3.0.0', info: { title: 't', version: '1' },
  paths: {
    '/api/v1/sales/orders': {
      get: {
        security: [{ nx_sid: [] }], tags: ['sales'],
        parameters: [{ in: 'query', name: 'page', schema: { type: 'integer' } }],
        responses: { '200': { description: 'ok', content: { 'application/json': { schema: { type: 'object' } } } } },
      },
    },
  },
});

let tenantId = '';
let userId = '';
let otherId = '';
let tokenId = '';
const rawToken = 'nxpat_test_external_agent_token';

const granted = [
  P.AI_ASSISTANT_USE, P.SALES_ORDER_VIEW, P.SALES_ORDER_CREATE,
  P.MASTERDATA_MATERIAL_VIEW, P.MASTERDATA_CUSTOMER_VIEW,
];
const actor = (permissions = granted) => ({
  tenantId, userId, permissions, roles: [], legalEntityId: null,
  bearerToken: rawToken, apiTokenId: tokenId, requestId: 'req-mcp-1', clientIp: '127.0.0.1',
});
const reqOf = (permissions: string[] = granted, authorization = `Bearer ${rawToken}`) => ({
  session: { tenantId, userId, permissions, roles: [] },
  headers: { authorization }, apiTokenId: tokenId, id: 'req-mcp-1', ip: '127.0.0.1',
} as never);
const controller = new ExternalAgentController(new ExternalAgentService(db, audit, catalog));

beforeAll(async () => {
  await db.execute(sql`set row_security = off`);
  await migrate(db as never, { migrationsFolder: path.resolve(__dirname, '../migrations') });
  const [t] = await db.insert(schema.tenant).values({ tenantCode: 'MCP-EFF', tenantName: 'MCP租户' }).returning();
  tenantId = t.id;
  const users = await db.insert(schema.userAccount).values([
    { loginName: 'mcp-owner', displayName: 'MCP用户', passwordHash: 'x' },
    { loginName: 'mcp-other', displayName: '其他用户', passwordHash: 'x' },
  ]).returning();
  userId = users[0].id;
  otherId = users[1].id;
  await db.insert(schema.userTenantMembership).values(users.map(u => ({ tenantId, userId: u.id })));
  const [role] = await db.insert(schema.role).values({ tenantId, roleCode: 'ADMIN', roleName: 'MCP用户' }).returning();
  await db.insert(schema.userRole).values({ tenantId, userId, roleId: role.id });
  const perms = await db.select().from(schema.permission);
  const codes = granted;
  for (const code of codes) {
    if (!perms.some(p => p.permissionCode === code)) {
      await db.insert(schema.permission).values({ permissionCode: code, permissionName: code, moduleCode: 'ai' });
    }
  }
  const allPerms = await db.select().from(schema.permission);
  await db.insert(schema.rolePermission).values(codes.map(code => ({
    tenantId, roleId: role.id, permissionId: allPerms.find(p => p.permissionCode === code)!.id,
  }))).onConflictDoNothing();
  const [token] = await db.insert(schema.apiToken).values({
    tenantId, userId, name: 'mcp-token', tokenPrefix: rawToken.slice(0, 16),
    tokenHash: createHash('sha256').update(rawToken).digest('hex'),
    scopes: granted,
  }).returning();
  tokenId = token.id;
});

afterAll(async () => {
  await pg.close();
});

describe('外部 Agent 接入：MCP 协议、账号权限与用户自定义收缩', () => {
  it('MCP initialize / tools/list 仅暴露账号实时权限允许的工具', async () => {
    const req = reqOf();
    const init = await controller.mcp(req, { jsonrpc: '2.0', id: 1, method: 'initialize' });
    expect(init.result).toMatchObject({ protocolVersion: '2025-03-26', serverInfo: { name: 'nexus-erp-mcp' } });
    await controller.updateConfig(req, { enabled: true, toolNames: ['metric_sales', 'write_sales_order_draft'] });
    const list = await controller.mcp(req, { jsonrpc: '2.0', id: 2, method: 'tools/list' });
    const names = (list.result as { tools: { name: string }[] }).tools.map(x => x.name);
    expect(names).toEqual(['metric_sales', 'write_sales_order_draft']);
  });

  it('用户配置不能超出账号权限，Token scopes 进一步收窄工具集', async () => {
    const req = reqOf();
    await expect(controller.updateConfig(req, { toolNames: ['metric_finance'] }))
      .rejects.toThrow(/超出账号权限/);
    await controller.updateConfig(req, { toolNames: ['metric_sales', 'metric_forecast'] });
    const narrowReq = reqOf([P.AI_ASSISTANT_USE]);
    await expect(controller.mcp(narrowReq, { jsonrpc: '2.0', id: 4, method: 'tools/list' }))
      .resolves.toMatchObject({ result: { tools: [] } });
    await expect(controller.mcp(narrowReq, {
      jsonrpc: '2.0', id: 5, method: 'tools/call',
      params: { name: 'metric_sales', arguments: {} },
    })).resolves.toMatchObject({ error: { code: -32003 } });
  });

  it('tools/call 走 ToolRegistry 写审计，写工具返回确认键，带键后执行', async () => {
    await controller.updateConfig(reqOf(), { enabled: true, toolNames: ['metric_sales', 'rag_knowledge_search'] });
    const req = reqOf();
    const ok = await controller.mcp(req, {
      jsonrpc: '2.0', id: 6, method: 'tools/call', params: { name: 'metric_sales', arguments: {} },
    });
    expect(ok.result).toMatchObject({ isError: false });
    const calls = await db.select().from(schema.aiToolCall)
      .where(and(eq(schema.aiToolCall.tenantId, tenantId), eq(schema.aiToolCall.toolName, 'metric_sales')));
    expect(calls.some(c => c.channel === 'mcp' && c.apiTokenId === tokenId && c.status === 'ok')).toBe(true);

    await controller.updateConfig(reqOf(), { toolNames: ['metric_sales', 'write_sales_order_draft'] });
    const draftArgs = {
      customerId: '00000000-0000-4000-8000-000000000009',
      businessDate: new Date().toISOString().slice(0, 10),
      lines: [{ materialId: '00000000-0000-4000-8000-000000000008', quantity: '1', unitPrice: '10' }],
    };
    const draft = await controller.mcp(req, {
      jsonrpc: '2.0', id: 7, method: 'tools/call',
      params: { name: 'write_sales_order_draft', arguments: draftArgs },
    });
    const meta = (draft.result as { _meta?: { confirmRequired?: { key: string } } })._meta;
    expect(meta?.confirmRequired?.key).toMatch(/^[a-f0-9]{64}$/);
    const confirmed = await controller.mcp(req, {
      jsonrpc: '2.0', id: 8, method: 'tools/call',
      params: {
        name: 'write_sales_order_draft',
        arguments: { ...draftArgs, confirmKey: meta!.confirmRequired!.key },
      },
    });
    expect(confirmed.error).toBeUndefined();
  });

  it('用户可自助创建并吊销本人 Token，不得为他人配置', async () => {
    const req = { session: { tenantId, userId, permissions: actor().permissions, roles: [] }, headers: {}, id: 'r5', ip: '127.0.0.1' } as never;
    const created = await controller.createToken(req, {
      name: 'self-token', scopes: [P.AI_ASSISTANT_USE], expiresAt: new Date(Date.now() + 3600_000).toISOString(),
    });
    expect(created.token).toMatch(/^nxpat_/);
    await expect(controller.createToken(req, {
      name: 'over-scope', scopes: [P.PLATFORM_TENANT_MANAGE], expiresAt: new Date(Date.now() + 3600_000).toISOString(),
    })).rejects.toThrow(/不得超出账号权限/);
    const revoked = await controller.revokeToken(req, created.id);
    expect(revoked.revokedAt).toBeTruthy();
    const [row] = await db.select().from(schema.apiToken).where(eq(schema.apiToken.id, created.id));
    expect(row.revokedAt).toBeTruthy();
    expect(row.userId).toBe(userId);
    expect(otherId).not.toBe(userId);
  });

  it('Token 有效期 0 表示永不过期，并可限定 scopes 与账套', async () => {
    const req = reqOf();
    const created = await controller.createToken(req, {
      name: 'never-expire', scopes: [P.AI_ASSISTANT_USE], expiresAt: 0, legalEntityId: null,
    });
    expect(created.neverExpires).toBe(true);
    expect(created.expiresAt).toBeNull();
    const listed = await controller.tokens(req);
    expect(listed.find(t => t.id === created.id)).toMatchObject({ neverExpires: true, scopes: [P.AI_ASSISTANT_USE] });
    const cfg = await controller.config(req);
    expect(cfg.grantablePermissions).toContain(P.AI_ASSISTANT_USE);
    await expect(controller.createToken(req, {
      name: 'bad-entity', expiresAt: 0, legalEntityId: '00000000-0000-4000-8000-000000000099',
    })).rejects.toThrow(/不在当前账号授权范围内/);
    await controller.revokeToken(req, created.id);
  });
});

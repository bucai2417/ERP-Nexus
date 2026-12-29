import { Body, Controller, Get, Param, Patch, Post, Req } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { PERMISSIONS as P, aiExternalAccessSchema, aiSelfApiTokenSchema } from '@nexus/shared';
import { RequirePermissions } from '../../../common/permissions.decorator';
import { parseOrThrow } from '../../../common/zod';
import type { AuthenticatedRequest } from '../../identity/session.guard';
import { ExternalAgentService, type ExternalActor } from './external-agent.service';

const actorOf = (req: AuthenticatedRequest): ExternalActor => {
  const session = req.session!;
  const auth = req.headers?.authorization;
  return {
    tenantId: session.tenantId,
    userId: session.userId,
    permissions: session.permissions,
    roles: session.roles,
    orgUnitId: session.orgUnitId ?? null,
    legalEntityId: session.legalEntityId ?? null,
    bearerToken: typeof auth === 'string' && auth.toLowerCase().startsWith('bearer ')
      ? auth.slice(7).trim()
      : undefined,
    apiTokenId: req.apiTokenId ?? null,
    requestId: req.id,
    clientIp: req.ip,
  };
};

@ApiTags('ai')
@Controller('ai')
export class ExternalAgentController {
  constructor(private readonly service: ExternalAgentService) {}

  @Get('external-access')
  @RequirePermissions(P.AI_ASSISTANT_USE)
  config(@Req() req: AuthenticatedRequest) {
    return this.service.getConfig(actorOf(req));
  }

  @Patch('external-access')
  @RequirePermissions(P.AI_ASSISTANT_USE)
  updateConfig(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    return this.service.updateConfig(actorOf(req), parseOrThrow(aiExternalAccessSchema, body));
  }

  @Get('external-access/tokens')
  @RequirePermissions(P.AI_ASSISTANT_USE)
  tokens(@Req() req: AuthenticatedRequest) {
    return this.service.listSelfTokens(actorOf(req));
  }

  @Post('external-access/tokens')
  @RequirePermissions(P.AI_ASSISTANT_USE)
  createToken(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    return this.service.createSelfToken(actorOf(req), parseOrThrow(aiSelfApiTokenSchema, body));
  }

  @Post('external-access/tokens/:id/revoke')
  @RequirePermissions(P.AI_ASSISTANT_USE)
  revokeToken(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.service.revokeSelfToken(actorOf(req), id);
  }

  @Post('mcp')
  @RequirePermissions(P.AI_ASSISTANT_USE)
  mcp(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    return this.handleMcp(actorOf(req), body);
  }

  @Get('mcp')
  @RequirePermissions(P.AI_ASSISTANT_USE)
  mcpInfo(@Req() req: AuthenticatedRequest) {
    return {
      protocolVersion: '2025-03-26',
      capabilities: { tools: { listChanged: false } },
      serverInfo: { name: 'nexus-erp-mcp', version: '1.0.0' },
      transport: 'streamable-http-jsonrpc',
      auth: 'Bearer nxpat_* API Token',
      endpoint: '/api/v1/ai/mcp',
    };
  }

  private async handleMcp(actor: ExternalActor, body: unknown) {
    const rpc = body as { jsonrpc?: unknown; id?: unknown; method?: unknown; params?: unknown };
    if (!rpc || rpc.jsonrpc !== '2.0' || typeof rpc.method !== 'string') {
      return { jsonrpc: '2.0', id: rpc?.id ?? null, error: { code: -32600, message: 'Invalid Request' } };
    }
    const id = rpc.id ?? null;
    try {
      switch (rpc.method) {
        case 'initialize':
          return {
            jsonrpc: '2.0', id,
            result: {
              protocolVersion: '2025-03-26',
              capabilities: { tools: { listChanged: false } },
              serverInfo: { name: 'nexus-erp-mcp', version: '1.0.0' },
              instructions: '按账号实时权限与用户配置提供工具；写操作返回 confirmRequired 时需带 confirmKey 再次调用。',
            },
          };
        case 'ping':
          return { jsonrpc: '2.0', id, result: {} };
        case 'tools/list':
          return { jsonrpc: '2.0', id, result: { tools: await this.service.listTools(actor) } };
        case 'tools/call': {
          const params = (rpc.params ?? {}) as { name?: unknown; arguments?: unknown };
          if (typeof params.name !== 'string') {
            return { jsonrpc: '2.0', id, error: { code: -32602, message: 'Invalid params: name is required' } };
          }
          const result = await this.service.callTool(actor, params.name, (params.arguments ?? {}) as Record<string, unknown>);
          return { jsonrpc: '2.0', id, result };
        }
        default:
          return { jsonrpc: '2.0', id, error: { code: -32601, message: `Method not found: ${rpc.method}` } };
      }
    } catch (err) {
      const message = err instanceof Error ? err.message.slice(0, 300) : '工具调用失败';
      const code = err instanceof Error && err.name === 'ToolDeniedError' ? -32003 : -32000;
      return { jsonrpc: '2.0', id, error: { code, message } };
    }
  }
}

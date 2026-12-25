import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { Reflector } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { describeContracts } from './openapi-contracts';
import { AGENT_TOOL_META, type AgentToolMeta } from './common/agent-tool.decorator';
import { REQUIRED_PERMISSIONS } from './common/permissions.decorator';

export function attachAgentMetadata(app: NestFastifyApplication, document: ReturnType<typeof describeContracts>) {
  const reflector = app.get(Reflector);
  const byOperationId = new Map<string, { permissions: string[]; agent?: AgentToolMeta }>();
  const container = (app as unknown as { container: { getModules(): Map<string, { controllers: Map<string, { instance?: object }> }> } }).container;
  for (const module of container.getModules().values()) {
    for (const wrapper of module.controllers.values()) {
      const instance = wrapper.instance as object | undefined;
      if (!instance || typeof instance !== 'object') continue;
      let proto = Object.getPrototypeOf(instance);
      while (proto && proto !== Object.prototype) {
        for (const name of Object.getOwnPropertyNames(proto)) {
          if (name === 'constructor') continue;
          const method = (instance as Record<string, unknown>)[name];
          if (typeof method !== 'function') continue;
          const meta = reflector.get<AgentToolMeta>(AGENT_TOOL_META, method);
          const permissions = reflector.get<string[]>(REQUIRED_PERMISSIONS, method);
          if (!meta && !permissions) continue;
          byOperationId.set(`${instance.constructor.name}_${method.name}`, { permissions: permissions ?? [], agent: meta });
        }
        proto = Object.getPrototypeOf(proto);
      }
    }
  }
  for (const item of Object.values(document.paths)) {
    for (const op of Object.values(item)) {
      if (!op || typeof op !== 'object' || !('operationId' in op)) continue;
      const found = byOperationId.get(op.operationId as string);
      if (!found) continue;
      op['x-nexus-agent'] = {
        requiredPermissions: found.permissions,
        ...(found.agent ?? {}),
      };
    }
  }
  return document;
}

export function createOpenApiDocument(app: NestFastifyApplication) {
  const config = new DocumentBuilder()
    .setTitle('NEXUS ERP API')
    .setDescription('NEXUS ERP 开放接口文档（由 NestJS 控制器元数据自动生成）')
    .setVersion('1.0')
    .addCookieAuth('nx_sid', { type: 'apiKey', in: 'cookie', name: 'nx_sid' }, 'nx_sid')
    .addTag('sales', '销售订单')
    .addTag('purchase', '采购订单')
    .addTag('inventory', '库存')
    .addTag('reports', '经营报表')
    .addTag('ai', '智能助手')
    .addTag('finance', '财务')
    .addTag('expense', '费用报销')
    .addTag('audit', '审计')
    .addTag('auth', '认证')
    .addTag('identity', '身份与用户')
    .addTag('organization', '组织')
    .addTag('workflow', '工作流与审批')
    .addTag('masterdata', '主数据')
    .addTag('automation', '业务自动化')
    .build();
  return attachAgentMetadata(app, describeContracts(SwaggerModule.createDocument(app, config)));
}

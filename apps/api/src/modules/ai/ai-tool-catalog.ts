import { Inject, Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { ModuleRef } from '@nestjs/core';
import type { OpenAPIObject } from '@nestjs/swagger';
import { config } from '../../config';
import { AuditService } from '../platform/audit.service';
import { DATABASE } from '../platform/database.token';
import { createOpenApiDocument } from '../../openapi-document';
import type { Database } from '../../db/client';
import { SalesOrderService } from '../sales/sales-order.service';
import { PurchaseOrderService } from '../purchase/purchase-order.service';
import { AgentModel } from './agent-model';
import { AiConfigService } from './config.service';
import type { Principal } from './metrics';
import { buildExplicitTools } from './explicit-tools';
import { discoverOpenApiTools } from './tool-discovery';
import { FastifyInjectTransport, type AgentToolTransport } from './tool-transport';
import { ToolRegistry, type ToolPolicy, type ToolSpec } from './tool-spec';

@Injectable()
export class AiToolCatalog implements OnApplicationBootstrap {
  private readonly registry = new ToolRegistry();
  private readonly logger = new Logger(AiToolCatalog.name);
  private discovered: ToolSpec[] = [];

  constructor(
    @Inject(DATABASE) private readonly db: Database,
    private readonly audit: AuditService,
    private readonly configService: AiConfigService,
    private readonly model: AgentModel,
    private readonly transport: FastifyInjectTransport,
    private readonly moduleRef: ModuleRef,
    private readonly sales: SalesOrderService,
    private readonly purchase: PurchaseOrderService,
  ) {}

  onApplicationBootstrap() {
    this.registerExplicit();
  }

  /** 由 main.ts 在 Nest 应用初始化完成后注入实例并刷新契约驱动的只读工具目录。 */
  initializeFromApp(app: NestFastifyApplication) {
    this.transport.setApplication(app);
    this.refresh(createOpenApiDocument(app));
    this.logger.log(`OpenAPI 工具自动发现完成：${this.discovered.length} 个只读工具`);
  }

  registerExplicit() {
    for (const spec of buildExplicitTools(this.db, { sales: this.sales, purchase: this.purchase, knowledge: true })) {
      this.registry.register(spec);
    }
  }

  refresh(document: OpenAPIObject) {
    this.discovered = discoverOpenApiTools(document);
    for (const spec of this.discovered) this.registry.register(spec);
    return this.discovered;
  }

  get toolRegistry() {
    return this.registry;
  }

  private transportOverride: AgentToolTransport | null = null;

  get transportClient(): AgentToolTransport {
    return this.transportOverride ?? this.transport;
  }

  setTransportClient(client: AgentToolTransport) {
    this.transportOverride = client;
  }

  async catalog(actor: Principal) {
    const effective = await this.configService.effective(actor.tenantId, actor.userId, actor.permissions).catch(() => null);
    const activePolicy = effective?.policy ?? {};
    const tenantWhitelisted = config.ai.tenants.includes(actor.tenantId);
    return {
      modelAvailable: Boolean(effective && tenantWhitelisted),
      tenantWhitelisted,
      tools: this.registry.list(actor, activePolicy).map(spec => ({
        name: spec.name,
        title: spec.title,
        description: spec.description,
        source: spec.source,
        risk: spec.risk,
        tags: spec.tags,
        requiredPermissions: spec.requiredPermissions,
        needsConfirm: spec.needsConfirm,
        enabled: activePolicy[spec.name]?.enabled !== false,
        requireConfirm: activePolicy[spec.name]?.requireConfirm ?? false,
      })),
    };
  }
}

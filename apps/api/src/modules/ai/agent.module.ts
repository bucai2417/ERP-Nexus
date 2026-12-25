import { Module } from '@nestjs/common';
import { SalesModule } from '../sales/sales.module';
import { PurchaseModule } from '../purchase/purchase.module';
import { AgentController } from './agent.controller';
import { AiConfigController } from './ai-config.controller';
import { AiKnowledgeController } from './ai-knowledge.controller';
import { AgentService } from './agent.service';
import { AgentModel } from './agent-model';
import { AiConfigService } from './config.service';
import { AiToolCatalog } from './ai-tool-catalog';
import { AiKnowledgeService } from './knowledge.service';
import { FastifyInjectTransport } from './tool-transport';
import { ReportsController } from './reports.controller';

@Module({
  imports: [SalesModule, PurchaseModule],
  controllers: [AgentController, AiConfigController, AiKnowledgeController, ReportsController],
  providers: [AgentService, AgentModel, AiConfigService, AiToolCatalog, AiKnowledgeService, FastifyInjectTransport],
})
export class AgentModule {}

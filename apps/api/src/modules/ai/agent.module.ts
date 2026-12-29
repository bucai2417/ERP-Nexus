import { Module } from '@nestjs/common';
import { SalesModule } from '../sales/sales.module';
import { PurchaseModule } from '../purchase/purchase.module';
import { AgentController } from './agent.controller';
import { AiConfigController } from './ai-config.controller';
import { AiInsightsController } from './ai-insights.controller';
import { AiInsightsService } from './ai-insights.service';
import { AiKnowledgeController } from './ai-knowledge.controller';
import { AgentService } from './agent.service';
import { AgentModel } from './agent-model';
import { AiConfigService } from './config.service';
import { AiToolCatalog } from './ai-tool-catalog';
import { AiKnowledgeService } from './knowledge.service';
import { FastifyInjectTransport } from './tool-transport';
import { ReportsController } from './reports.controller';
import { RagController } from './rag/controller';
import { RagKnowledgeService } from './rag/service';
import { EmbeddingController } from './rag/embedding.controller';
import { EmbeddingProviderService } from './rag/embedding-provider.service';
import { LocalEmbeddingRuntime } from './rag/local-embedding';
import { VectorStore } from './rag/vector-store';
import { ModelRegistryService } from './rag/model-registry.service';
import { RagChatController } from './rag/chat.controller';
import { ChatAttachmentController } from './rag/chat-attachment.controller';
import { ModelController } from './rag/model.controller';
import { RagChatService } from './rag/chat.service';
import { ChatAttachmentService } from './rag/chat-attachment.service';
import { KbConnectorController } from './rag/connector.controller';
import { KbConnectorService } from './rag/connector.service';
import { AiScheduledTaskModule } from './scheduled-task/ai-scheduled-task.module';

@Module({
  imports: [SalesModule, PurchaseModule, AiScheduledTaskModule],
  controllers: [
    AgentController, AiConfigController, AiKnowledgeController, ReportsController,
    RagController, EmbeddingController, RagChatController, ChatAttachmentController, ModelController,
    KbConnectorController, AiInsightsController,
  ],
  providers: [
    AgentService, AgentModel, AiConfigService, AiToolCatalog, AiKnowledgeService, FastifyInjectTransport,
    RagKnowledgeService, EmbeddingProviderService, LocalEmbeddingRuntime, VectorStore, ModelRegistryService,
    RagChatService, ChatAttachmentService, KbConnectorService, AiInsightsService,
  ],
  exports: [RagKnowledgeService, EmbeddingProviderService, VectorStore, KbConnectorService, RagChatService, AiToolCatalog, AiScheduledTaskModule],
})
export class AgentModule {}

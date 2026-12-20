import { Module } from '@nestjs/common';
import { SalesModule } from '../sales/sales.module';
import { PurchaseModule } from '../purchase/purchase.module';
import { AgentController } from './agent.controller';
import { AgentService } from './agent.service';
import { AgentModel } from './agent-model';
import { ReportsController } from './reports.controller';

@Module({ imports: [SalesModule, PurchaseModule], controllers: [AgentController, ReportsController], providers: [AgentService, AgentModel] })
export class AgentModule {}

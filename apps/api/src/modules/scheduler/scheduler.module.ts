import { Module } from '@nestjs/common';
import { AgentModule } from '../ai/agent.module';
import { AutomationModule } from '../automation/automation.module';
import { InsightsModule } from '../insights/insights.module';
import { SubscriptionModule } from '../subscriptions/subscription.module';
import { WorkflowModule } from '../workflow/workflow.module';
import { PlatformModule } from '../platform/platform.module';
import { BackupModule } from '../backup/backup.module';
import { SchedulerController } from './scheduler.controller';
import { SchedulerService } from './scheduler.service';

@Module({
  imports: [WorkflowModule, SubscriptionModule, AutomationModule, InsightsModule, AgentModule, PlatformModule, BackupModule],
  controllers: [SchedulerController],
  providers: [SchedulerService],
})
export class SchedulerModule {}

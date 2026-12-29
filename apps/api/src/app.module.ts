import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { PermissionsGuard } from './common/permissions.guard';
import { AgentModule } from './modules/ai/agent.module';
import { ExternalAgentModule } from './modules/ai/mcp/external-agent.module';
import { AlertsModule } from './modules/alerts/alerts.module';
import { AttachmentModule } from './modules/attachments/attachment.module';
import { AutomationModule } from './modules/automation/automation.module';
import { BackupModule } from './modules/backup/backup.module';
import { CrmModule } from './modules/crm/crm.module';
import { CustomFieldModule } from './modules/custom-fields/custom-field.module';
import { DataModule } from './modules/data/data.module';
import { IntegrationModule } from './modules/integrations/integration.module';
import { InsightsModule } from './modules/insights/insights.module';
import { ExpenseModule } from './modules/expense/expense.module';
import { ExtendedModule } from './modules/extended/extended.module';
import { FinanceModule } from './modules/finance/finance.module';
import { FinanceDepthModule } from './modules/finance-depth/finance-depth.module';
import { FulfillmentModule } from './modules/fulfillment/fulfillment.module';
import { FundsModule } from './modules/funds/funds.module';
import { GapClosure2Module } from './modules/gap-closure-2/gap-closure-2.module';
import { AuthModule } from './modules/identity/auth.module';
import { SessionGuard } from './modules/identity/session.guard';
import { HealthModule } from './modules/health/health.module';
import { InventoryModule } from './modules/inventory/inventory.module';
import { MasterDataModule } from './modules/masterdata/masterdata.module';
import { OrganizationModule } from './modules/organization/organization.module';
import { DatabaseModule } from './modules/platform/database.module';
import { PlatformModule } from './modules/platform/platform.module';
import { OpsModule } from './modules/platform/ops.module';
import { PlanningModule } from './modules/planning/planning.module';
import { PortalModule } from './modules/portal/portal.module';
import { PrintModule } from './modules/print/print.module';
import { PurchaseModule } from './modules/purchase/purchase.module';
import { ReturnsModule } from './modules/returns/returns.module';
import { SalesModule } from './modules/sales/sales.module';
import { SchedulerModule } from './modules/scheduler/scheduler.module';
import { SubscriptionModule } from './modules/subscriptions/subscription.module';
import { WorkflowModule } from './modules/workflow/workflow.module';

@Module({
  imports: [
    DatabaseModule,
    PlatformModule,
    OpsModule,
    HealthModule,
    AuthModule,
    OrganizationModule,
    WorkflowModule,
    MasterDataModule,
    SalesModule,
    PurchaseModule,
    InventoryModule,
    AgentModule,
    ExternalAgentModule,
    FinanceModule,
    FulfillmentModule,
    ExpenseModule,
    ExtendedModule,
    CrmModule,
    AlertsModule,
    ReturnsModule,
    FundsModule,
    PlanningModule,
    PortalModule,
    DataModule,
    PrintModule,
    AttachmentModule,
    SchedulerModule,
    CustomFieldModule,
    SubscriptionModule,
    BackupModule,
    IntegrationModule,
    AutomationModule,
    InsightsModule,
    GapClosure2Module,
    FinanceDepthModule,
  ],
  providers: [
    { provide: APP_GUARD, useClass: SessionGuard },
    { provide: APP_GUARD, useClass: PermissionsGuard },
  ],
})
export class AppModule {}

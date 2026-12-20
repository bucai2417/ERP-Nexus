import { Module } from '@nestjs/common';
import { FinanceModule } from '../finance/finance.module';
import { PurchaseModule } from '../purchase/purchase.module';
import { AutomationController } from './automation.controller';
import { AutomationService } from './automation.service';

@Module({
  imports: [FinanceModule, PurchaseModule],
  controllers: [AutomationController],
  providers: [AutomationService],
  exports: [AutomationService],
})
export class AutomationModule {}

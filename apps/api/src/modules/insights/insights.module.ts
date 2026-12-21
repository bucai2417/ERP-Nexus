import { Module } from '@nestjs/common';
import { FinanceModule } from '../finance/finance.module';
import { InventoryModule } from '../inventory/inventory.module';
import { BiController } from './bi.controller';
import { BiService } from './bi.service';
import { BriefingService } from './briefing.service';
import { InsightsController } from './insights.controller';
import { SearchService } from './search.service';

@Module({
  imports: [FinanceModule, InventoryModule],
  controllers: [InsightsController, BiController],
  providers: [BriefingService, SearchService, BiService],
  exports: [BriefingService],
})
export class InsightsModule {}

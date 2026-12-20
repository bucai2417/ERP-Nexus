import { Module } from '@nestjs/common';
import { InsightsController } from './insights.controller';
import { BriefingService } from './briefing.service';
import { SearchService } from './search.service';

@Module({
  controllers: [InsightsController],
  providers: [BriefingService, SearchService],
  exports: [BriefingService],
})
export class InsightsModule {}

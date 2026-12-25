import { Module } from '@nestjs/common';
import { FinanceDepthController } from './finance-depth.controller';
import { FinanceDepthService } from './finance-depth.service';

@Module({
  controllers: [FinanceDepthController],
  providers: [FinanceDepthService],
  exports: [FinanceDepthService],
})
export class FinanceDepthModule {}

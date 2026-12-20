import { Module } from '@nestjs/common';
import { MrpService } from './mrp.service';
import { PlanningController } from './planning.controller';

@Module({
  controllers: [PlanningController],
  providers: [MrpService],
})
export class PlanningModule {}

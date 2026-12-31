import { Module } from '@nestjs/common';
import { PlatformModule } from '../platform/platform.module';
import { PurchaseModule } from '../purchase/purchase.module';
import { MrpService } from './mrp.service';
import { MrpPurchaseService } from './mrp-purchase.service';
import { PlanningController } from './planning.controller';

@Module({
  imports: [PlatformModule, PurchaseModule],
  controllers: [PlanningController],
  providers: [MrpService, MrpPurchaseService],
})
export class PlanningModule {}

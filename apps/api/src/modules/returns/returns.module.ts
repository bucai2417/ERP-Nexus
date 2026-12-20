import { Module } from '@nestjs/common';
import { InventoryModule } from '../inventory/inventory.module';
import { PurchaseReturnController, SalesReturnController } from './returns.controller';
import { ReturnsService } from './returns.service';

@Module({
  imports: [InventoryModule],
  controllers: [SalesReturnController, PurchaseReturnController],
  providers: [ReturnsService],
})
export class ReturnsModule {}

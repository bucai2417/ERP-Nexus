import { Module } from '@nestjs/common';
import { InventoryModule } from '../inventory/inventory.module';
import { FulfillmentService } from './fulfillment.service';
import { PurchaseReceiptController, SalesDeliveryController } from './fulfillment.controller';

@Module({
  imports: [InventoryModule],
  controllers: [PurchaseReceiptController, SalesDeliveryController],
  providers: [FulfillmentService],
  exports: [FulfillmentService],
})
export class FulfillmentModule {}

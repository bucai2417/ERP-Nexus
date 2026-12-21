import { Module } from '@nestjs/common';
import { InventoryModule } from '../inventory/inventory.module';
import { ExtendedController } from './extended.controller';
import { ExtendedService } from './extended.service';

@Module({
  imports: [InventoryModule],
  controllers: [ExtendedController],
  providers: [ExtendedService],
  exports: [ExtendedService],
})
export class ExtendedModule {}

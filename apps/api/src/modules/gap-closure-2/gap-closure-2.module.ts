import { Module } from '@nestjs/common';
import {
  GapExtendedController,
  GapFinanceController,
  GapFundsController,
  GapInventoryController,
  GapManufacturingController,
  GapPlatformController,
  GapPurchaseController,
  GapSalesController,
  GapTaxController,
} from './gap-closure-2.controller';
import { GapClosure2Service } from './gap-closure-2.service';

@Module({
  controllers: [
    GapFinanceController,
    GapTaxController,
    GapFundsController,
    GapPurchaseController,
    GapManufacturingController,
    GapInventoryController,
    GapSalesController,
    GapExtendedController,
    GapPlatformController,
  ],
  providers: [GapClosure2Service],
  exports: [GapClosure2Service],
})
export class GapClosure2Module {}

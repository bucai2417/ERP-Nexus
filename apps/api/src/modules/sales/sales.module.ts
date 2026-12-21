import { Module } from '@nestjs/common';
import { WorkflowModule } from '../workflow/workflow.module';
import { QuotationController } from './quotation.controller';
import { QuotationService } from './quotation.service';
import { SalesOrderController } from './sales-order.controller';
import { SalesOrderService } from './sales-order.service';

@Module({
  imports: [WorkflowModule],
  controllers: [SalesOrderController, QuotationController],
  providers: [SalesOrderService, QuotationService],
  exports: [SalesOrderService],
})
export class SalesModule {}

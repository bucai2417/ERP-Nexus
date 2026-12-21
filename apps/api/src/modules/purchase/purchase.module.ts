import { Module } from '@nestjs/common';
import { WorkflowModule } from '../workflow/workflow.module';
import { PurchaseOrderController } from './purchase-order.controller';
import { PurchaseOrderService } from './purchase-order.service';
import { PurchaseRequisitionController } from './purchase-requisition.controller';
import { PurchaseRequisitionService } from './purchase-requisition.service';

@Module({
  imports: [WorkflowModule],
  controllers: [PurchaseOrderController, PurchaseRequisitionController],
  providers: [PurchaseOrderService, PurchaseRequisitionService],
  exports: [PurchaseOrderService],
})
export class PurchaseModule {}

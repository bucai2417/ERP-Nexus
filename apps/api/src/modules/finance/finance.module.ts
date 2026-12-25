import { Module } from '@nestjs/common';
import { FinanceController } from './finance.controller';
import { FinanceService } from './finance.service';
import { LedgerController } from './ledger.controller';
import { LedgerService } from './ledger.service';
import { AccountingPeriodController, FiscalYearController } from './accounting-period.controller';
import { AccountingPeriodService } from './accounting-period.service';
import { ConsolidationController } from './consolidation.controller';
import { ConsolidationService } from './consolidation.service';

@Module({
  controllers: [FinanceController, LedgerController, AccountingPeriodController, FiscalYearController, ConsolidationController],
  providers: [FinanceService, LedgerService, AccountingPeriodService, ConsolidationService],
  exports: [FinanceService, LedgerService],
})
export class FinanceModule {}

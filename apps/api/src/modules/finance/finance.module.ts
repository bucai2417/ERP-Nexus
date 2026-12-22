import { Module } from '@nestjs/common';
import { FinanceController } from './finance.controller';
import { FinanceService } from './finance.service';
import { LedgerController } from './ledger.controller';
import { LedgerService } from './ledger.service';
import { AccountingPeriodController, FiscalYearController } from './accounting-period.controller';
import { AccountingPeriodService } from './accounting-period.service';

@Module({
  controllers: [FinanceController, LedgerController, AccountingPeriodController, FiscalYearController],
  providers: [FinanceService, LedgerService, AccountingPeriodService],
  exports: [FinanceService, LedgerService],
})
export class FinanceModule {}

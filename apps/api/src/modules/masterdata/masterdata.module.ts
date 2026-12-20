import { Module } from '@nestjs/common';
import { MasterDataController } from './masterdata.controller';
import { MasterDataService } from './masterdata.service';

@Module({
  controllers: [MasterDataController],
  providers: [MasterDataService],
  exports: [MasterDataService],
})
export class MasterDataModule {}

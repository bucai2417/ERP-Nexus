import { Module } from '@nestjs/common';
import { MasterDataModule } from '../masterdata/masterdata.module';
import { DataController } from './data.controller';
import { DataService } from './data.service';

@Module({
  imports: [MasterDataModule],
  controllers: [DataController],
  providers: [DataService],
})
export class DataModule {}

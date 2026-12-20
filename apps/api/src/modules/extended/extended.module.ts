import { Module } from '@nestjs/common';
import { ExtendedController } from './extended.controller';
import { ExtendedService } from './extended.service';

@Module({
  controllers: [ExtendedController],
  providers: [ExtendedService],
  exports: [ExtendedService],
})
export class ExtendedModule {}

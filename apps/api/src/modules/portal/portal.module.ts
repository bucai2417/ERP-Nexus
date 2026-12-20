import { Module } from '@nestjs/common';
import { PortalPublicController, PortalTokensController } from './portal.controller';
import { PortalService } from './portal.service';

@Module({
  controllers: [PortalTokensController, PortalPublicController],
  providers: [PortalService],
})
export class PortalModule {}

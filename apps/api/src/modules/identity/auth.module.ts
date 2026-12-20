import { Module } from '@nestjs/common';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { IdentityAdminController } from './identity-admin.controller';
import { IdentityAdminService } from './identity-admin.service';

@Module({
  controllers: [AuthController, IdentityAdminController],
  providers: [AuthService, IdentityAdminService],
})
export class AuthModule {}

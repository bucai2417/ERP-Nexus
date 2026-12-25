import { Module } from '@nestjs/common';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { IdentityAdminController } from './identity-admin.controller';
import { IdentityAdminService } from './identity-admin.service';
import { SsoController } from './sso.controller';
import { SsoService } from './sso.service';

@Module({
  controllers: [AuthController, IdentityAdminController, SsoController],
  providers: [AuthService, IdentityAdminService, SsoService],
})
export class AuthModule {}

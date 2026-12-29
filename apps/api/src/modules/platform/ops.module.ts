import { Module } from '@nestjs/common';
import { BackupModule } from '../backup/backup.module';
import { AdminTokenController } from './admin-token.controller';
import { AdminTokenService } from './admin-token.service';
import { DatabaseAdminController } from './database-admin.controller';
import { DatabaseAdminService } from './database-admin.service';
import { OpsController } from './ops.controller';
import { OpsService } from './ops.service';

@Module({
  imports: [BackupModule],
  controllers: [OpsController, AdminTokenController, DatabaseAdminController],
  providers: [OpsService, AdminTokenService, DatabaseAdminService],
  exports: [OpsService, AdminTokenService, DatabaseAdminService],
})
export class OpsModule {}

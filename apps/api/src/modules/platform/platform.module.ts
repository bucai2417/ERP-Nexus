import { Global, Module } from '@nestjs/common';
import { AuditController } from './audit.controller';
import { AuditService } from './audit.service';
import { ChangeLogService } from './change-log.service';
import { NotificationChannelController } from './notification-channel.controller';
import { NotificationChannelService } from './notification-channel.service';
import { NotificationChannelWorker } from './notification-channel.worker';
import { NotificationController } from './notification.controller';
import { NotificationService } from './notification.service';
import { OutboxController } from './outbox.controller';
import { OutboxService } from './outbox.service';
import { OutboxWorker } from './outbox.worker';

@Global()
@Module({
  controllers: [AuditController, NotificationController, NotificationChannelController, OutboxController],
  providers: [AuditService, ChangeLogService, NotificationService, OutboxService, OutboxWorker, NotificationChannelService, NotificationChannelWorker],
  exports: [AuditService, ChangeLogService, NotificationService, NotificationChannelService, OutboxService],
})
export class PlatformModule {}

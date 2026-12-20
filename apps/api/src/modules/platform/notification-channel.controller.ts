import { Body, Controller, Get, Post, Put, Req } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { PERMISSIONS, notificationChannelUpsertSchema } from '@nexus/shared';
import { RequirePermissions } from '../../common/permissions.decorator';
import { parseOrThrow } from '../../common/zod';
import type { AuthenticatedRequest } from '../identity/session.guard';
import { NotificationChannelService } from './notification-channel.service';

@ApiTags('notifications')
@Controller('notifications/channel')
export class NotificationChannelController {
  constructor(private readonly channelService: NotificationChannelService) {}

  @Get()
  @RequirePermissions(PERMISSIONS.NOTIFICATION_CHANNEL_MANAGE)
  get(@Req() req: AuthenticatedRequest) {
    return this.channelService.getChannel(req.session!.tenantId);
  }

  @Put()
  @RequirePermissions(PERMISSIONS.NOTIFICATION_CHANNEL_MANAGE)
  upsert(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    return this.channelService.upsertChannel(
      req.session!.tenantId,
      req.session!.userId,
      parseOrThrow(notificationChannelUpsertSchema, body),
      { requestId: req.id, clientIp: req.ip },
    );
  }

  @Post('test')
  @RequirePermissions(PERMISSIONS.NOTIFICATION_CHANNEL_MANAGE)
  test(@Req() req: AuthenticatedRequest) {
    return this.channelService.sendTest(req.session!.tenantId);
  }
}

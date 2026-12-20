import { Controller, Get, Param, Post, Query, Req } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { parsePageQuery } from '../../common/pagination';
import type { AuthenticatedRequest } from '../identity/session.guard';
import { NotificationService } from './notification.service';

@ApiTags('notifications')
@Controller('notifications')
export class NotificationController {
  constructor(private readonly notificationService: NotificationService) {}

  @Get()
  list(@Req() req: AuthenticatedRequest, @Query() query: Record<string, unknown>) {
    return this.notificationService.list(req.session!.tenantId, req.session!.userId, parsePageQuery(query));
  }

  @Get('unread-count')
  unreadCount(@Req() req: AuthenticatedRequest) {
    return this.notificationService.unreadCount(req.session!.tenantId, req.session!.userId);
  }

  @Post('read-all')
  markAllRead(@Req() req: AuthenticatedRequest) {
    return this.notificationService.markAllRead(req.session!.tenantId, req.session!.userId);
  }

  @Post(':id/read')
  markRead(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.notificationService.markRead(req.session!.tenantId, req.session!.userId, id);
  }
}

import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post, Query, Req } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { PERMISSIONS as P } from '@nexus/shared';
import { RequirePermissions } from '../../common/permissions.decorator';
import { parsePageQuery } from '../../common/pagination';
import { parseOrThrow } from '../../common/zod';
import type { AuthenticatedRequest } from '../identity/session.guard';
import { OutboxService, outboxSubscriptionSchema, outboxSubscriptionUpdateSchema } from './outbox.service';

@ApiTags('platform')
@Controller('platform/outbox')
@RequirePermissions(P.PLATFORM_TENANT_MANAGE)
export class OutboxController {
  constructor(private readonly outbox: OutboxService) {}

  @Get('subscriptions')
  subscriptions(@Req() req: AuthenticatedRequest, @Query() query: Record<string, unknown>) {
    const { page, size } = parsePageQuery(query);
    return this.outbox.listSubscriptions(req.session!, page, size);
  }

  @Post('subscriptions')
  create(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    return this.outbox.createSubscription(req.session!, parseOrThrow(outboxSubscriptionSchema, body));
  }

  @Patch('subscriptions/:id')
  update(@Req() req: AuthenticatedRequest, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    return this.outbox.updateSubscription(req.session!, id, parseOrThrow(outboxSubscriptionUpdateSchema, body));
  }

  @Delete('subscriptions/:id')
  remove(@Req() req: AuthenticatedRequest, @Param('id', ParseUUIDPipe) id: string) {
    return this.outbox.deleteSubscription(req.session!, id);
  }

  @Get('deliveries')
  deliveries(@Req() req: AuthenticatedRequest, @Query() query: Record<string, unknown>) {
    const { page, size } = parsePageQuery(query);
    return this.outbox.deliveries(req.session!, page, size);
  }

  @Post('deliveries/:id/replay')
  replay(@Req() req: AuthenticatedRequest, @Param('id', ParseUUIDPipe) id: string) {
    return this.outbox.replayDeadDelivery(req.session!, id);
  }
}

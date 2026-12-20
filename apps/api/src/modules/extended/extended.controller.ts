import { Body, Controller, ForbiddenException, Get, Param, Patch, Post, Query, Req } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { accountingPeriodSchema } from '@nexus/shared';
import { z } from 'zod';
import { parsePageQuery } from '../../common/pagination';
import { parseOrThrow } from '../../common/zod';
import type { AuthenticatedRequest } from '../identity/session.guard';
import { ExtendedService, extendedPermission } from './extended.service';

const payloadSchema = z.record(z.string(), z.unknown());

@ApiTags('extended')
@Controller('extended')
export class ExtendedController {
  constructor(private readonly extendedService: ExtendedService) {}

  private check(req: AuthenticatedRequest, entity: string, action: 'view' | 'manage') {
    const perm = extendedPermission(entity, action);
    if (!req.session!.permissions.includes(perm)) {
      throw new ForbiddenException({ code: 'PERM_DENIED', message: '权限不足' });
    }
  }

  @Get('assets/depreciation')
  assetDepreciation(@Req() req: AuthenticatedRequest, @Query('asOf') asOf?: string) {
    this.check(req, 'assets', 'view');
    return this.extendedService.assetDepreciation(
      req.session!.tenantId,
      asOf ? parseOrThrow(accountingPeriodSchema, asOf) : undefined,
    );
  }

  @Get(':entity')
  list(@Req() req: AuthenticatedRequest, @Param('entity') entity: string, @Query() query: Record<string, unknown>) {
    this.check(req, entity, 'view');
    const page = parsePageQuery(query);
    return this.extendedService.list(entity, req.session!.tenantId, {
      ...page,
      status: typeof query.status === 'string' ? query.status : undefined,
    });
  }

  @Post(':entity')
  create(@Req() req: AuthenticatedRequest, @Param('entity') entity: string, @Body() body: unknown) {
    this.check(req, entity, 'manage');
    return this.extendedService.create(entity, req.session!.tenantId, req.session!.userId, parseOrThrow(payloadSchema, body), {
      requestId: req.id,
      clientIp: req.ip,
    });
  }

  @Patch(':entity/:id')
  update(
    @Req() req: AuthenticatedRequest,
    @Param('entity') entity: string,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    this.check(req, entity, 'manage');
    return this.extendedService.update(entity, req.session!.tenantId, req.session!.userId, id, parseOrThrow(payloadSchema, body), {
      requestId: req.id,
      clientIp: req.ip,
    });
  }
}

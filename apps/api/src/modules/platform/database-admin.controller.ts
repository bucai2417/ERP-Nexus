import { Body, Controller, Get, Post, Put, Query, Req } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { PERMISSIONS as P } from '@nexus/shared';
import { RequirePermissions } from '../../common/permissions.decorator';
import { parseOrThrow } from '../../common/zod';
import type { AuthenticatedRequest } from '../identity/session.guard';
import { DatabaseAdminService } from './database-admin.service';

const testSchema = z.object({
  connectionUrl: z.string().min(10).max(1000),
  timeoutMs: z.number().int().min(1000).max(15000).optional(),
}).strict();
const applySchema = z.object({ connectionUrl: z.string().min(10).max(1000) }).strict();
const backupSchema = z.object({ note: z.string().trim().max(200).optional() }).strict();
const capacityPolicySchema = z.object({
  limitBytes: z.number().int().min(1024 * 1024).max(1024 ** 5).nullable().optional(),
  warnThresholdPct: z.number().int().min(1).max(100).optional(),
}).strict();

@ApiTags('system')
@Controller('system/database')
@RequirePermissions(P.SYSTEM_AUDIT_VIEW)
export class DatabaseAdminController {
  constructor(private readonly admin: DatabaseAdminService) {}

  private actorOf(req: AuthenticatedRequest) {
    return { tenantId: req.session!.tenantId, userId: req.session!.userId, permissions: req.session!.permissions };
  }

  @Get('status')
  status(@Req() req: AuthenticatedRequest) {
    return this.admin.status(this.actorOf(req));
  }

  @Get('diagnostics')
  diagnostics(@Req() req: AuthenticatedRequest) {
    return this.admin.diagnostics(this.actorOf(req));
  }

  @Get('sizes')
  sizes(@Req() req: AuthenticatedRequest, @Query('limit') limit?: string) {
    return this.admin.tableSizes(this.actorOf(req), Number(limit ?? 200));
  }

  @Get('capacity-policy')
  capacityPolicy(@Req() req: AuthenticatedRequest) {
    return this.admin.getCapacityPolicy(this.actorOf(req));
  }

  @Put('capacity-policy')
  setCapacityPolicy(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    const input = parseOrThrow(capacityPolicySchema, body ?? {});
    return this.admin.setCapacityPolicy(this.actorOf(req), input);
  }

  @Post('test')
  test(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    const input = parseOrThrow(testSchema, body ?? {});
    return this.admin.testConnection(this.actorOf(req), input.connectionUrl, input.timeoutMs);
  }

  @Post('apply')
  apply(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    const input = parseOrThrow(applySchema, body ?? {});
    return this.admin.applyConnection(this.actorOf(req), input.connectionUrl);
  }

  @Post('backup')
  backup(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    const input = parseOrThrow(backupSchema, body ?? {});
    return this.admin.createBackup(this.actorOf(req), input.note);
  }
}

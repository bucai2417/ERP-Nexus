import { Body, Controller, Delete, Get, Param, Post, Query, Req } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { consolidationEliminationCreateSchema, PERMISSIONS } from '@nexus/shared';
import { RequirePermissions } from '../../common/permissions.decorator';
import { parseOrThrow } from '../../common/zod';
import type { AuthenticatedRequest } from '../identity/session.guard';
import { ConsolidationService } from './consolidation.service';

@ApiTags('finance')
@Controller('finance/consolidation')
export class ConsolidationController {
  constructor(private readonly consolidationService: ConsolidationService) {}

  @Get('report')
  @RequirePermissions(PERMISSIONS.FINANCE_CONSOLIDATION_VIEW)
  report(@Req() req: AuthenticatedRequest, @Query('period') period?: string) {
    return this.consolidationService.report(req.session!.tenantId, period);
  }

  @Get('intercompany')
  @RequirePermissions(PERMISSIONS.FINANCE_CONSOLIDATION_VIEW)
  intercompany(@Req() req: AuthenticatedRequest, @Query('period') period?: string) {
    return this.consolidationService.intercompany(req.session!.tenantId, period);
  }

  @Get('cash-flow')
  @RequirePermissions(PERMISSIONS.FINANCE_CONSOLIDATION_VIEW)
  cashFlow(@Req() req: AuthenticatedRequest, @Query('period') period?: string) {
    return this.consolidationService.cashFlow(req.session!.tenantId, period);
  }

  @Get('eliminations')
  @RequirePermissions(PERMISSIONS.FINANCE_CONSOLIDATION_VIEW)
  eliminations(@Req() req: AuthenticatedRequest, @Query('period') period?: string) {
    return this.consolidationService.listEliminations(req.session!.tenantId, period);
  }

  @Post('eliminations')
  @RequirePermissions(PERMISSIONS.FINANCE_CONSOLIDATION_MANAGE)
  createElimination(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    return this.consolidationService.createElimination(
      req.session!.tenantId,
      req.session!.userId,
      parseOrThrow(consolidationEliminationCreateSchema, body),
      { requestId: req.id, clientIp: req.ip },
    );
  }

  @Delete('eliminations/:id')
  @RequirePermissions(PERMISSIONS.FINANCE_CONSOLIDATION_MANAGE)
  deleteElimination(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.consolidationService.deleteElimination(req.session!.tenantId, req.session!.userId, id, {
      requestId: req.id,
      clientIp: req.ip,
    });
  }
}

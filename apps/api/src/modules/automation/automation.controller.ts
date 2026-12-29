import { Body, Controller, Delete, Get, Param, Patch, Post, Query, Req } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import {
  PERMISSIONS,
  automationRetrySchema,
  automationRuleCreateSchema,
  automationRuleDryRunSchema,
  automationRuleUpdateSchema,
  reorderPolicyCreateSchema,
  reorderPolicyUpdateSchema,
} from '@nexus/shared';
import { parsePageQuery } from '../../common/pagination';
import { RequirePermissions } from '../../common/permissions.decorator';
import { parseOrThrow } from '../../common/zod';
import type { AuthenticatedRequest } from '../identity/session.guard';
import { AutomationService } from './automation.service';

function meta(req: AuthenticatedRequest) {
  return { requestId: req.id, clientIp: req.ip };
}

@ApiTags('automation')
@Controller('automation')
export class AutomationController {
  constructor(private readonly automationService: AutomationService) {}

  @Get('rules')
  @RequirePermissions(PERMISSIONS.AUTOMATION_VIEW)
  listRules(@Req() req: AuthenticatedRequest) {
    return this.automationService.listRules(req.session!.tenantId);
  }

  @Post('rules')
  @RequirePermissions(PERMISSIONS.AUTOMATION_MANAGE)
  createRule(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    return this.automationService.createRule(
      req.session!.tenantId,
      req.session!.userId,
      parseOrThrow(automationRuleCreateSchema, body),
      meta(req),
    );
  }

  @Patch('rules/:id')
  @RequirePermissions(PERMISSIONS.AUTOMATION_MANAGE)
  updateRule(@Req() req: AuthenticatedRequest, @Param('id') id: string, @Body() body: unknown) {
    return this.automationService.updateRule(
      req.session!.tenantId,
      req.session!.userId,
      id,
      parseOrThrow(automationRuleUpdateSchema, body),
      meta(req),
    );
  }

  @Delete('rules/:id')
  @RequirePermissions(PERMISSIONS.AUTOMATION_MANAGE)
  deleteRule(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.automationService.deleteRule(req.session!.tenantId, req.session!.userId, id, meta(req));
  }

  @Post('rules/dry-run')
  @RequirePermissions(PERMISSIONS.AUTOMATION_MANAGE)
  dryRun(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    return this.automationService.dryRun(
      req.session!.tenantId, req.session!.userId, parseOrThrow(automationRuleDryRunSchema, body), meta(req),
    );
  }

  @Get('runs')
  @RequirePermissions(PERMISSIONS.AUTOMATION_VIEW)
  listRuns(@Req() req: AuthenticatedRequest, @Query() query: Record<string, unknown>) {
    const page = parsePageQuery(query);
    return this.automationService.listRuns(req.session!.tenantId, {
      page: page.page,
      size: page.size,
      kind: typeof query.kind === 'string' && query.kind ? query.kind : undefined,
      status: typeof query.status === 'string' && query.status ? query.status : undefined,
      ruleId: typeof query.ruleId === 'string' && query.ruleId ? query.ruleId : undefined,
      entityNo: typeof query.entityNo === 'string' && query.entityNo ? query.entityNo : undefined,
    });
  }

  @Post('runs/retry')
  @RequirePermissions(PERMISSIONS.AUTOMATION_MANAGE)
  retryRuns(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    return this.automationService.retryRuns(
      req.session!.tenantId, req.session!.userId, parseOrThrow(automationRetrySchema, body).runIds, meta(req),
    );
  }

  @Get('dead-letters')
  @RequirePermissions(PERMISSIONS.AUTOMATION_MANAGE)
  listDeadLetters(@Req() req: AuthenticatedRequest, @Query() query: Record<string, unknown>) {
    return this.automationService.listDeadLetters(
      req.session!.tenantId, typeof query.status === 'string' && query.status ? query.status : 'OPEN',
    );
  }

  @Get('replenish/policies')
  @RequirePermissions(PERMISSIONS.AUTOMATION_VIEW)
  listPolicies(@Req() req: AuthenticatedRequest) {
    return this.automationService.listPolicies(req.session!.tenantId);
  }

  @Post('replenish/policies')
  @RequirePermissions(PERMISSIONS.AUTOMATION_MANAGE)
  createPolicy(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    return this.automationService.createPolicy(
      req.session!.tenantId,
      req.session!.userId,
      parseOrThrow(reorderPolicyCreateSchema, body),
      meta(req),
    );
  }

  @Patch('replenish/policies/:id')
  @RequirePermissions(PERMISSIONS.AUTOMATION_MANAGE)
  updatePolicy(@Req() req: AuthenticatedRequest, @Param('id') id: string, @Body() body: unknown) {
    return this.automationService.updatePolicy(
      req.session!.tenantId,
      req.session!.userId,
      id,
      parseOrThrow(reorderPolicyUpdateSchema, body),
      meta(req),
    );
  }

  @Delete('replenish/policies/:id')
  @RequirePermissions(PERMISSIONS.AUTOMATION_MANAGE)
  deletePolicy(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.automationService.deletePolicy(req.session!.tenantId, req.session!.userId, id, meta(req));
  }

  @Post('replenish/run')
  @RequirePermissions(PERMISSIONS.AUTOMATION_MANAGE)
  runReplenish(@Req() req: AuthenticatedRequest) {
    return this.automationService.runReplenish(req.session!.tenantId, req.session!.userId, meta(req));
  }
}

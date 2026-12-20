import { Body, Controller, Get, Param, Patch, Post, Query, Req } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import {
  PERMISSIONS,
  workflowDefinitionCreateSchema,
  workflowDefinitionUpdateSchema,
  workflowDelegationCreateSchema,
  workflowEscalationSchema,
  workflowInstanceSubmitSchema,
  workflowInstanceWithdrawSchema,
  workflowTaskActionSchema,
  workflowBatchActionSchema,
} from '@nexus/shared';
import { parsePageQuery } from '../../common/pagination';
import { RequirePermissions } from '../../common/permissions.decorator';
import { parseOrThrow } from '../../common/zod';
import type { AuthenticatedRequest } from '../identity/session.guard';
import { WorkflowService, type WorkflowInstanceQuery, type WorkflowTaskQuery } from './workflow.service';

@ApiTags('workflow')
@Controller('workflow')
export class WorkflowController {
  constructor(private readonly workflowService: WorkflowService) {}

  @Get('summary')
  getMySummary(@Req() req: AuthenticatedRequest) {
    return this.workflowService.getMySummary(req.session!.tenantId, req.session!.userId);
  }

  @Get('definitions')
  @RequirePermissions(PERMISSIONS.WORKFLOW_DEFINITION_VIEW)
  listDefinitions(@Req() req: AuthenticatedRequest, @Query() query: Record<string, unknown>) {
    return this.workflowService.listDefinitions(req.session!.tenantId, parsePageQuery(query));
  }

  @Get('definitions/:id')
  @RequirePermissions(PERMISSIONS.WORKFLOW_DEFINITION_VIEW)
  getDefinition(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.workflowService.getDefinitionDetail(req.session!.tenantId, id);
  }

  @Post('definitions')
  @RequirePermissions(PERMISSIONS.WORKFLOW_DEFINITION_MANAGE)
  createDefinition(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    const input = parseOrThrow(workflowDefinitionCreateSchema, body);
    return this.workflowService.createDefinition(req.session!.tenantId, req.session!.userId, input, {
      requestId: req.id,
      clientIp: req.ip,
    });
  }

  @Patch('definitions/:id')
  @RequirePermissions(PERMISSIONS.WORKFLOW_DEFINITION_MANAGE)
  updateDefinition(@Req() req: AuthenticatedRequest, @Param('id') id: string, @Body() body: unknown) {
    const input = parseOrThrow(workflowDefinitionUpdateSchema, body);
    return this.workflowService.updateDefinition(req.session!.tenantId, req.session!.userId, id, input, {
      requestId: req.id,
      clientIp: req.ip,
    });
  }

  @Post('definitions/:id/publish')
  @RequirePermissions(PERMISSIONS.WORKFLOW_DEFINITION_MANAGE)
  publishDefinition(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.workflowService.publishDefinition(req.session!.tenantId, req.session!.userId, id, {
      requestId: req.id,
      clientIp: req.ip,
    });
  }

  @Get('instances/my')
  listMyInstances(@Req() req: AuthenticatedRequest, @Query() query: Record<string, unknown>) {
    return this.workflowService.listMyInstances(req.session!.tenantId, req.session!.userId, this.instanceQuery(query));
  }

  @Get('instances')
  @RequirePermissions(PERMISSIONS.WORKFLOW_INSTANCE_VIEW)
  listInstances(@Req() req: AuthenticatedRequest, @Query() query: Record<string, unknown>) {
    return this.workflowService.listInstances(req.session!.tenantId, this.instanceQuery(query));
  }

  @Post('instances')
  @RequirePermissions(PERMISSIONS.WORKFLOW_INSTANCE_START)
  submitInstance(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    const input = parseOrThrow(workflowInstanceSubmitSchema, body);
    return this.workflowService.submitInstance(req.session!.tenantId, req.session!.userId, input, {
      requestId: req.id,
      clientIp: req.ip,
    });
  }

  @Get('instances/:id')
  getInstanceDetail(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.workflowService.getInstanceDetail(req.session!.tenantId, id, {
      userId: req.session!.userId,
      permissions: req.session!.permissions,
    });
  }

  @Post('instances/:id/withdraw')
  withdrawInstance(@Req() req: AuthenticatedRequest, @Param('id') id: string, @Body() body: unknown) {
    const input = parseOrThrow(workflowInstanceWithdrawSchema, body ?? {});
    return this.workflowService.withdrawInstance(req.session!.tenantId, req.session!.userId, id, input, {
      requestId: req.id,
      clientIp: req.ip,
    });
  }

  @Get('tasks/my')
  listMyTasks(@Req() req: AuthenticatedRequest, @Query() query: Record<string, unknown>) {
    const page = parsePageQuery(query);
    const taskQuery: WorkflowTaskQuery = {
      ...page,
      status: typeof query.status === 'string' ? query.status : undefined,
    };
    return this.workflowService.listMyTasks(req.session!.tenantId, req.session!.userId, taskQuery);
  }

  @Post('tasks/batch-approve')
  @RequirePermissions(PERMISSIONS.WORKFLOW_TASK_APPROVE)
  batchApprove(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    const input = parseOrThrow(workflowBatchActionSchema, body);
    return this.workflowService.batchApproveTasks(
      req.session!.tenantId,
      req.session!.userId,
      input.taskIds,
      input.comment,
      { requestId: req.id, clientIp: req.ip },
    );
  }

  @Post('tasks/:id/approve')
  @RequirePermissions(PERMISSIONS.WORKFLOW_TASK_APPROVE)
  approveTask(@Req() req: AuthenticatedRequest, @Param('id') id: string, @Body() body: unknown) {
    const input = parseOrThrow(workflowTaskActionSchema, body ?? {});
    return this.workflowService.approveTask(req.session!.tenantId, req.session!.userId, id, input, {
      requestId: req.id,
      clientIp: req.ip,
    });
  }

  @Post('tasks/:id/reject')
  @RequirePermissions(PERMISSIONS.WORKFLOW_TASK_APPROVE)
  rejectTask(@Req() req: AuthenticatedRequest, @Param('id') id: string, @Body() body: unknown) {
    const input = parseOrThrow(workflowTaskActionSchema, body ?? {});
    return this.workflowService.rejectTask(req.session!.tenantId, req.session!.userId, id, input, {
      requestId: req.id,
      clientIp: req.ip,
    });
  }

  @Get('delegations')
  listDelegations(@Req() req: AuthenticatedRequest) {
    return this.workflowService.listDelegations(req.session!.tenantId, req.session!.userId);
  }

  @Post('delegations')
  createDelegation(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    const input = parseOrThrow(workflowDelegationCreateSchema, body);
    return this.workflowService.createDelegation(req.session!.tenantId, req.session!.userId, input, {
      requestId: req.id,
      clientIp: req.ip,
    });
  }

  @Post('delegations/:id/revoke')
  revokeDelegation(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.workflowService.revokeDelegation(req.session!.tenantId, req.session!.userId, id, {
      requestId: req.id,
      clientIp: req.ip,
    });
  }

  @Post('escalations/run')
  @RequirePermissions(PERMISSIONS.WORKFLOW_DEFINITION_MANAGE)
  runEscalations(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    const input = parseOrThrow(workflowEscalationSchema, body ?? {});
    return this.workflowService.escalateOverdue(req.session!.tenantId, req.session!.userId, input.timeoutHours ?? 24, {
      requestId: req.id,
      clientIp: req.ip,
    });
  }

  private instanceQuery(query: Record<string, unknown>): WorkflowInstanceQuery {
    const page = parsePageQuery(query);
    return { ...page, status: typeof query.status === 'string' ? query.status : undefined };
  }
}

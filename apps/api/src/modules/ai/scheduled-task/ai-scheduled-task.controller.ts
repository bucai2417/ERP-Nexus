import { BadRequestException, Body, Controller, Delete, Get, Param, Patch, Post, Query, Req } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import {
  ERROR_CODES, PERMISSIONS as P,
  aiScheduledTaskBatchSchema,
  aiScheduledTaskCloneSchema,
  aiScheduledTaskCommandSchema,
  aiScheduledTaskCreateSchema,
  aiScheduledTaskFromChatSchema,
  aiScheduledTaskTodoSchema,
  aiScheduledTaskUpdateSchema,
  aiWorkflowTemplateApplySchema,
} from '@nexus/shared';
import { RequirePermissions } from '../../../common/permissions.decorator';
import { parseOrThrow } from '../../../common/zod';
import type { AuthenticatedRequest } from '../../identity/session.guard';
import { AiScheduledTaskService, type TaskActor } from './ai-scheduled-task.service';

function actorOf(req: AuthenticatedRequest): TaskActor {
  return {
    tenantId: req.session!.tenantId,
    userId: req.session!.userId,
    permissions: req.session!.permissions,
    roles: req.session!.roles,
    orgUnitId: req.session!.orgUnitId ?? null,
  };
}

function metaOf(req: AuthenticatedRequest) {
  return { requestId: req.id, clientIp: req.ip };
}

@ApiTags('ai')
@Controller('ai/scheduled-tasks')
@RequirePermissions(P.AI_ASSISTANT_USE)
export class AiScheduledTaskController {
  constructor(private readonly service: AiScheduledTaskService) {}

  @Get('templates')
  templates() {
    return this.service.listTemplates();
  }

  @Post('templates/apply')
  applyTemplate(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    return this.service.applyTemplate(actorOf(req), parseOrThrow(aiWorkflowTemplateApplySchema, body), metaOf(req));
  }

  @Post('batch')
  batch(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    return this.service.batch(actorOf(req), parseOrThrow(aiScheduledTaskBatchSchema, body), metaOf(req));
  }

  @Post('command')
  command(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    return this.service.command(actorOf(req), parseOrThrow(aiScheduledTaskCommandSchema, body), metaOf(req));
  }

  @Post('todos')
  todoFromRun(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    return this.service.todoFromRun(actorOf(req), parseOrThrow(aiScheduledTaskTodoSchema, body), metaOf(req));
  }

  @Get('schedule/preview')
  preview(@Query() query: Record<string, unknown>) {
    let config: unknown = null;
    try {
      config = typeof query.scheduleConfig === 'string' ? JSON.parse(query.scheduleConfig) : null;
    } catch {
      throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message: '频率配置格式不合法' });
    }
    return this.service.preview({ scheduleConfig: config });
  }

  @Get()
  list(@Req() req: AuthenticatedRequest) {
    return this.service.list(actorOf(req));
  }

  @Post()
  create(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    return this.service.create(actorOf(req), parseOrThrow(aiScheduledTaskCreateSchema, body), metaOf(req));
  }

  @Post('from-chat')
  createFromChat(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    return this.service.create(actorOf(req), parseOrThrow(aiScheduledTaskFromChatSchema, body), metaOf(req));
  }

  @Get(':id')
  get(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.service.get(actorOf(req), id);
  }

  @Patch(':id')
  update(@Req() req: AuthenticatedRequest, @Param('id') id: string, @Body() body: unknown) {
    return this.service.update(actorOf(req), id, parseOrThrow(aiScheduledTaskUpdateSchema, body ?? {}), metaOf(req));
  }

  @Delete(':id')
  remove(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.service.remove(actorOf(req), id, metaOf(req));
  }

  @Post(':id/run')
  runNow(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.service.runNow(actorOf(req), id, metaOf(req));
  }

  @Post(':id/clone')
  clone(@Req() req: AuthenticatedRequest, @Param('id') id: string, @Body() body: unknown) {
    return this.service.clone(actorOf(req), id, parseOrThrow(aiScheduledTaskCloneSchema, body), metaOf(req));
  }

  @Get(':id/runs')
  listRuns(@Req() req: AuthenticatedRequest, @Param('id') id: string, @Query() query: Record<string, unknown>) {
    return this.service.listRuns(actorOf(req), id, {
      status: typeof query.status === 'string' && query.status ? query.status : undefined,
      triggerType: typeof query.triggerType === 'string' && query.triggerType ? query.triggerType : undefined,
      limit: typeof query.limit === 'string' ? Number(query.limit) : undefined,
    });
  }
}

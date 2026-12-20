import { Body, Controller, Get, Param, Patch, Post, Req } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { PERMISSIONS, scheduledJobUpdateSchema } from '@nexus/shared';
import { RequirePermissions } from '../../common/permissions.decorator';
import { parseOrThrow } from '../../common/zod';
import type { AuthenticatedRequest } from '../identity/session.guard';
import { SchedulerService } from './scheduler.service';

@ApiTags('scheduler')
@Controller('scheduler')
export class SchedulerController {
  constructor(private readonly schedulerService: SchedulerService) {}

  @Get('jobs')
  @RequirePermissions(PERMISSIONS.SYSTEM_JOB_VIEW)
  listJobs() {
    return this.schedulerService.listJobs();
  }

  @Get('jobs/:id/runs')
  @RequirePermissions(PERMISSIONS.SYSTEM_JOB_VIEW)
  listRuns(@Param('id') id: string) {
    return this.schedulerService.listRuns(id);
  }

  @Patch('jobs/:id')
  @RequirePermissions(PERMISSIONS.SYSTEM_JOB_MANAGE)
  updateJob(@Param('id') id: string, @Body() body: unknown) {
    return this.schedulerService.updateJob(id, parseOrThrow(scheduledJobUpdateSchema, body ?? {}));
  }

  @Post('jobs/:id/run')
  @RequirePermissions(PERMISSIONS.SYSTEM_JOB_MANAGE)
  run(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.schedulerService.runJobById(id, 'MANUAL', req.session!.userId);
  }
}

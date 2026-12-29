import { Body, Controller, Delete, Get, Param, Post, Req, Res } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { PERMISSIONS, backupCreateSchema } from '@nexus/shared';
import { RequirePermissions } from '../../common/permissions.decorator';
import { parseOrThrow } from '../../common/zod';
import type { AuthenticatedRequest } from '../identity/session.guard';
import { BackupService } from './backup.service';

function meta(req: AuthenticatedRequest) {
  return { requestId: req.id, clientIp: req.ip };
}

const policySchema = z.object({
  enabled: z.boolean(),
  intervalHours: z.number().int().min(1).max(720),
  keepCount: z.number().int().min(1).max(100),
}).strict();
const importSchema = z.object({
  content: z.string().min(2).max(12 * 1024 * 1024),
  note: z.string().trim().max(200).optional(),
}).strict();

@ApiTags('backup')
@Controller('backup')
@RequirePermissions(PERMISSIONS.BACKUP_MANAGE)
export class BackupController {
  constructor(private readonly backupService: BackupService) {}

  @Get('list')
  list(@Req() req: AuthenticatedRequest) {
    return this.backupService.list(req.session!.tenantId);
  }

  @Get('policy')
  getPolicy(@Req() req: AuthenticatedRequest) {
    return this.backupService.getPolicy(req.session!.tenantId);
  }

  @Post('policy')
  setPolicy(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    return this.backupService.setPolicy(
      req.session!.tenantId, req.session!.userId, parseOrThrow(policySchema, body ?? {}), meta(req),
    );
  }

  @Post('import')
  importFile(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    const input = parseOrThrow(importSchema, body ?? {});
    return this.backupService.importFile(req.session!.tenantId, req.session!.userId, input.content, input.note, meta(req));
  }

  @Post('create')
  create(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    return this.backupService.create(
      req.session!.tenantId,
      req.session!.userId,
      parseOrThrow(backupCreateSchema, body ?? {}),
      meta(req),
    );
  }

  @Get(':id/download')
  async download(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Res({ passthrough: true }) res: { header: (name: string, value: string) => void },
  ) {
    const { fileName, buffer } = await this.backupService.download(req.session!.tenantId, id);
    res.header('Content-Type', 'application/json; charset=utf-8');
    res.header('Content-Disposition', `attachment; filename="${fileName}"`);
    return buffer;
  }

  @Post(':id/restore')
  restore(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.backupService.restore(req.session!.tenantId, req.session!.userId, id, meta(req));
  }

  @Delete(':id')
  remove(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.backupService.remove(req.session!.tenantId, req.session!.userId, id, meta(req));
  }
}

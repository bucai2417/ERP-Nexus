import { Body, Controller, Delete, Get, Param, Post, Req, Res } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { PERMISSIONS, backupCreateSchema } from '@nexus/shared';
import { RequirePermissions } from '../../common/permissions.decorator';
import { parseOrThrow } from '../../common/zod';
import type { AuthenticatedRequest } from '../identity/session.guard';
import { BackupService } from './backup.service';

function meta(req: AuthenticatedRequest) {
  return { requestId: req.id, clientIp: req.ip };
}

@ApiTags('backup')
@Controller('backup')
@RequirePermissions(PERMISSIONS.BACKUP_MANAGE)
export class BackupController {
  constructor(private readonly backupService: BackupService) {}

  @Get('list')
  list(@Req() req: AuthenticatedRequest) {
    return this.backupService.list(req.session!.tenantId);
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

import { Controller, ForbiddenException, Param, Post, Req } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { AuthenticatedRequest } from '../identity/session.guard';
import { CrmService } from './crm.service';

@ApiTags('crm')
@Controller('crm')
export class CrmController {
  constructor(private readonly crmService: CrmService) {}

  @Post('leads/:id/convert')
  convertLead(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    if (!req.session!.permissions.includes('crm:manage')) {
      throw new ForbiddenException({ code: 'PERM_DENIED', message: '权限不足' });
    }
    return this.crmService.convertLead(req.session!.tenantId, req.session!.userId, id, {
      requestId: req.id,
      clientIp: req.ip,
    });
  }
}

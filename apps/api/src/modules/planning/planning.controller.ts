import { Controller, Get, Req } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { RequirePermissions } from '../../common/permissions.decorator';
import type { AuthenticatedRequest } from '../identity/session.guard';
import { MrpService } from './mrp.service';

@ApiTags('manufacturing')
@Controller('manufacturing')
export class PlanningController {
  constructor(private readonly mrpService: MrpService) {}

  @Get('mrp')
  @RequirePermissions('manufacturing:view')
  mrp(@Req() req: AuthenticatedRequest) {
    return this.mrpService.getMaterialRequirements(req.session!.tenantId);
  }
}

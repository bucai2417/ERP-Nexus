import { Controller, Get, Param, Post, Query, Req } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { PERMISSIONS as P } from '@nexus/shared';
import { RequirePermissions } from '../../common/permissions.decorator';
import type { AuthenticatedRequest } from '../identity/session.guard';
import { AdminTokenService } from './admin-token.service';

@ApiTags('system')
@Controller('system/admin-tokens')
@RequirePermissions(P.SYSTEM_AUDIT_VIEW)
export class AdminTokenController {
  constructor(private readonly tokens: AdminTokenService) {}

  private actorOf(req: AuthenticatedRequest) {
    return { tenantId: req.session!.tenantId, userId: req.session!.userId, permissions: req.session!.permissions };
  }

  @Get('list')
  list(@Req() req: AuthenticatedRequest, @Query('includeRevoked') includeRevoked?: string, @Query('limit') limit?: string) {
    return this.tokens.listTokens(this.actorOf(req), includeRevoked === 'true', Number(limit ?? 100));
  }

  @Get(':id/usage')
  usage(@Req() req: AuthenticatedRequest, @Param('id') id: string, @Query('days') days?: string) {
    return this.tokens.tokenUsage(this.actorOf(req), id, Number(days ?? 7));
  }

  @Post('revoke-stale')
  revokeStale(@Req() req: AuthenticatedRequest, @Query('unusedDays') unusedDays?: string, @Query('includeNeverExpiring') includeNever?: string) {
    return this.tokens.revokeStaleTokens(this.actorOf(req), Number(unusedDays ?? 30), includeNever === 'true');
  }

  @Post(':id/revoke')
  revoke(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.tokens.revokeToken(this.actorOf(req), id);
  }
}

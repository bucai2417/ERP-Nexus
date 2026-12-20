import { Controller, Get, Inject, Query, Req } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { AuthenticatedRequest } from '../identity/session.guard';
import { BriefingService } from './briefing.service';
import { SearchService } from './search.service';

@ApiTags('insights')
@Controller()
export class InsightsController {
  constructor(
    @Inject(BriefingService) private readonly briefingService: BriefingService,
    @Inject(SearchService) private readonly searchService: SearchService,
  ) {}

  /** 全局搜索：登录即可访问，结果按用户权限与数据范围裁剪。 */
  @Get('search')
  search(@Req() req: AuthenticatedRequest, @Query('q') q: string) {
    const session = req.session!;
    return this.searchService.search(
      { tenantId: session.tenantId, userId: session.userId, permissions: session.permissions, orgUnitId: session.orgUnitId ?? null },
      typeof q === 'string' ? q : '',
    );
  }

  /** 经营简报：登录即可访问，指标按权限纳入。 */
  @Get('briefing')
  briefing(@Req() req: AuthenticatedRequest) {
    const session = req.session!;
    return this.briefingService.build({
      tenantId: session.tenantId,
      userId: session.userId,
      permissions: session.permissions,
      legalEntityId: session.legalEntityId ?? null,
    });
  }
}

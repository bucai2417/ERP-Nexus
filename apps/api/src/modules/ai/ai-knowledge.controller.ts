import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post, Query, Req } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { PERMISSIONS as P } from '@nexus/shared';
import { RequirePermissions } from '../../common/permissions.decorator';
import { parsePageQuery } from '../../common/pagination';
import { parseOrThrow } from '../../common/zod';
import { z } from 'zod';
import type { AuthenticatedRequest } from '../identity/session.guard';
import { AiKnowledgeService, knowledgeDocSchema, knowledgeUpdateSchema } from './knowledge.service';

@ApiTags('ai')
@Controller('ai')
@RequirePermissions(P.AI_CONFIG_MANAGE)
export class AiKnowledgeController {
  constructor(private readonly knowledge: AiKnowledgeService) {}

  @Get('knowledge')
  list(@Req() req: AuthenticatedRequest, @Query() query: Record<string, unknown>) {
    const { page, size } = parsePageQuery(query);
    return this.knowledge.list(req.session!, page, size);
  }

  @Post('knowledge')
  create(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    return this.knowledge.create(req.session!, parseOrThrow(knowledgeDocSchema, body));
  }

  @Patch('knowledge/:id')
  update(@Req() req: AuthenticatedRequest, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    return this.knowledge.update(req.session!, id, parseOrThrow(knowledgeUpdateSchema, body));
  }

  @Delete('knowledge/:id')
  remove(@Req() req: AuthenticatedRequest, @Param('id', ParseUUIDPipe) id: string) {
    return this.knowledge.remove(req.session!, id);
  }

  @Get('knowledge/search')
  @RequirePermissions(P.AI_ASSISTANT_USE)
  search(@Req() req: AuthenticatedRequest, @Query() query: Record<string, unknown>) {
    const q = typeof query.q === 'string' ? query.q.trim().slice(0, 500) : '';
    const limit = Math.min(10, Math.max(1, Number(query.limit ?? 5) || 5));
    return this.knowledge.search(req.session!, q, limit);
  }
}

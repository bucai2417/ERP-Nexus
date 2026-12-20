import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Query, Req } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { PERMISSIONS as P, agentQuestionSchema } from '@nexus/shared';
import { parsePageQuery } from '../../common/pagination';
import { RequirePermissions } from '../../common/permissions.decorator';
import { parseOrThrow } from '../../common/zod';
import type { AuthenticatedRequest } from '../identity/session.guard';
import { AgentService } from './agent.service';

@ApiTags('ai')
@Controller('ai')
@RequirePermissions(P.AI_ASSISTANT_USE)
export class AgentController {
  constructor(private readonly assistant: AgentService) {}

  @Get('capabilities')
  capabilities(@Req() req: AuthenticatedRequest) {
    return this.assistant.capabilities(req.session!);
  }

  @Get('conversations')
  conversations(@Req() req: AuthenticatedRequest, @Query() query: Record<string, unknown>) {
    const { page, size } = parsePageQuery(query);
    return this.assistant.conversations(req.session!, page, size);
  }

  @Get('conversations/:id')
  history(@Req() req: AuthenticatedRequest, @Param('id', ParseUUIDPipe) id: string, @Query() query: Record<string, unknown>) {
    const { page, size } = parsePageQuery(query);
    return this.assistant.history(req.session!, id, page, size);
  }

  @Post('questions')
  ask(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    return this.assistant.ask(req.session!, parseOrThrow(agentQuestionSchema, body), { requestId: req.id, clientIp: req.ip });
  }

  @Post('proposals/:id/confirm')
  @RequirePermissions(P.AI_ASSISTANT_USE, P.AI_PROPOSAL_CONFIRM)
  confirm(@Req() req: AuthenticatedRequest, @Param('id', ParseUUIDPipe) id: string) {
    return this.assistant.decide(req.session!, id, 'confirm', { requestId: req.id, clientIp: req.ip });
  }

  @Post('proposals/:id/cancel')
  cancel(@Req() req: AuthenticatedRequest, @Param('id', ParseUUIDPipe) id: string) {
    return this.assistant.decide(req.session!, id, 'cancel', { requestId: req.id, clientIp: req.ip });
  }
}

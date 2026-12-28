import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post, Query, Req } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import {
  PERMISSIONS as P,
  aiChatFeedbackSchema, aiConversationShareSchema, aiFeedbackUpdateSchema,
  aiPromptLibraryCreateSchema, aiPromptLibraryImportSchema, aiPromptLibraryUpdateSchema,
} from '@nexus/shared';
import { RequirePermissions } from '../../common/permissions.decorator';
import { parseOrThrow } from '../../common/zod';
import type { AuthenticatedRequest } from '../identity/session.guard';
import { AiInsightsService } from './ai-insights.service';

const metaOf = (req: AuthenticatedRequest) => ({ requestId: req.id, clientIp: req.ip });

@ApiTags('ai')
@Controller('ai')
export class AiInsightsController {
  constructor(private readonly insights: AiInsightsService) {}

  @Post('chat/turns/:id/feedback')
  @RequirePermissions(P.AI_ASSISTANT_USE)
  submitFeedback(@Req() req: AuthenticatedRequest, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    return this.insights.submitFeedback(req.session!, id, parseOrThrow(aiChatFeedbackSchema, body));
  }

  @Get('feedback')
  @RequirePermissions(P.AI_CONFIG_MANAGE)
  listFeedback(@Req() req: AuthenticatedRequest, @Query() query: Record<string, unknown>) {
    return this.insights.listFeedback(req.session!, {
      rating: typeof query.rating === 'string' ? query.rating : undefined,
      status: typeof query.status === 'string' ? query.status : undefined,
      keyword: typeof query.keyword === 'string' ? query.keyword : undefined,
      days: query.days,
      page: Number(query.page ?? 1) || 1,
      size: Number(query.size ?? 20) || 20,
    });
  }

  @Patch('feedback/:id')
  @RequirePermissions(P.AI_CONFIG_MANAGE)
  updateFeedback(@Req() req: AuthenticatedRequest, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    return this.insights.updateFeedback(req.session!, id, parseOrThrow(aiFeedbackUpdateSchema, body), metaOf(req));
  }

  @Get('prompts/library')
  @RequirePermissions(P.AI_ASSISTANT_USE)
  listLibrary(@Req() req: AuthenticatedRequest, @Query() query: Record<string, unknown>) {
    return this.insights.listLibrary(req.session!, {
      keyword: typeof query.keyword === 'string' ? query.keyword : undefined,
      kind: typeof query.kind === 'string' ? query.kind : undefined,
      includeDisabled: query.includeDisabled === 'true' || query.includeDisabled === '1',
    });
  }

  @Post('prompts/library')
  @RequirePermissions(P.AI_CONFIG_MANAGE)
  createLibraryItem(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    return this.insights.createLibraryItem(req.session!, parseOrThrow(aiPromptLibraryCreateSchema, body), metaOf(req));
  }

  @Post('prompts/library/import')
  @RequirePermissions(P.AI_CONFIG_MANAGE)
  importLibrary(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    return this.insights.importLibraryItems(req.session!, parseOrThrow(aiPromptLibraryImportSchema, body), metaOf(req));
  }

  @Patch('prompts/library/:id')
  @RequirePermissions(P.AI_CONFIG_MANAGE)
  updateLibraryItem(@Req() req: AuthenticatedRequest, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    return this.insights.updateLibraryItem(req.session!, id, parseOrThrow(aiPromptLibraryUpdateSchema, body), metaOf(req));
  }

  @Delete('prompts/library/:id')
  @RequirePermissions(P.AI_CONFIG_MANAGE)
  deleteLibraryItem(@Req() req: AuthenticatedRequest, @Param('id', ParseUUIDPipe) id: string) {
    return this.insights.deleteLibraryItem(req.session!, id, metaOf(req));
  }

  @Post('prompts/library/:id/use')
  @RequirePermissions(P.AI_ASSISTANT_USE)
  useLibraryItem(@Req() req: AuthenticatedRequest, @Param('id', ParseUUIDPipe) id: string) {
    return this.insights.useLibraryItem(req.session!, id);
  }

  @Post('chat/conversations/:id/share')
  @RequirePermissions(P.AI_ASSISTANT_USE)
  createShare(@Req() req: AuthenticatedRequest, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    return this.insights.createShare(
      req.session!, id, parseOrThrow(aiConversationShareSchema, body ?? {}), metaOf(req),
    );
  }

  @Get('chat/conversations/:id/shares')
  @RequirePermissions(P.AI_ASSISTANT_USE)
  listShares(@Req() req: AuthenticatedRequest, @Param('id', ParseUUIDPipe) id: string) {
    return this.insights.listShares(req.session!, id);
  }

  @Delete('chat/shares/:id')
  @RequirePermissions(P.AI_ASSISTANT_USE)
  revokeShare(@Req() req: AuthenticatedRequest, @Param('id', ParseUUIDPipe) id: string) {
    return this.insights.revokeShare(req.session!, id, metaOf(req));
  }

  @Get('chat/shares/:token')
  @RequirePermissions(P.AI_ASSISTANT_USE)
  sharedConversation(@Req() req: AuthenticatedRequest, @Param('token') token: string) {
    return this.insights.getShared(req.session!, token);
  }

  @Get('audit')
  @RequirePermissions(P.AI_CONFIG_MANAGE)
  audit(@Req() req: AuthenticatedRequest, @Query() query: Record<string, unknown>) {
    return this.insights.auditView(req.session!, query.days);
  }
}

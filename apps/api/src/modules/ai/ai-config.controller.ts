import { Body, Controller, Get, Patch, Post, Query, Req } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import {
  PERMISSIONS as P,
  aiAgentConfigSchema,
  aiPromptSchema,
  aiProviderConfigSchema,
  aiToolPolicyBatchSchema,
  aiToolPolicyResetSchema,
  aiToolPolicySchema,
  aiUserPreferenceSchema,
} from '@nexus/shared';
import { RequirePermissions } from '../../common/permissions.decorator';
import { parseOrThrow } from '../../common/zod';
import type { AuthenticatedRequest } from '../identity/session.guard';
import { AiConfigService } from './config.service';

@ApiTags('ai')
@Controller('ai')
export class AiConfigController {
  constructor(private readonly config: AiConfigService) {}

  @Get('config')
  @RequirePermissions(P.AI_CONFIG_MANAGE)
  view(@Req() req: AuthenticatedRequest) {
    return this.config.view(req.session!.tenantId);
  }

  @Patch('config/provider')
  @RequirePermissions(P.AI_CONFIG_MANAGE)
  updateProvider(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    return this.config.updateProvider(req.session!.tenantId, req.session!.userId,
      parseOrThrow(aiProviderConfigSchema, body), { requestId: req.id, clientIp: req.ip });
  }

  @Patch('config/agent')
  @RequirePermissions(P.AI_CONFIG_MANAGE)
  updateAgent(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    return this.config.updateAgent(req.session!.tenantId, req.session!.userId,
      parseOrThrow(aiAgentConfigSchema, body), { requestId: req.id, clientIp: req.ip });
  }

  @Patch('config/policies')
  @RequirePermissions(P.AI_CONFIG_MANAGE)
  updatePolicy(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    return this.config.updatePolicy(req.session!.tenantId, req.session!.userId,
      parseOrThrow(aiToolPolicySchema, body), { requestId: req.id, clientIp: req.ip });
  }

  @Patch('config/policies/batch')
  @RequirePermissions(P.AI_CONFIG_MANAGE)
  updatePolicies(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    return this.config.updatePolicies(req.session!.tenantId, req.session!.userId,
      parseOrThrow(aiToolPolicyBatchSchema, body), { requestId: req.id, clientIp: req.ip });
  }

  @Post('config/policies/reset')
  @RequirePermissions(P.AI_CONFIG_MANAGE)
  resetPolicies(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    return this.config.resetPolicies(req.session!.tenantId, req.session!.userId,
      parseOrThrow(aiToolPolicyResetSchema, body), { requestId: req.id, clientIp: req.ip });
  }

  @Patch('config/prompts')
  @RequirePermissions(P.AI_CONFIG_MANAGE)
  updatePrompt(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    return this.config.updatePrompt(req.session!.tenantId, req.session!.userId,
      parseOrThrow(aiPromptSchema, body), { requestId: req.id, clientIp: req.ip });
  }

  @Post('config/test')
  @RequirePermissions(P.AI_CONFIG_MANAGE)
  testProvider(@Req() req: AuthenticatedRequest) {
    return this.config.testProvider(req.session!.tenantId, req.session!.userId, { requestId: req.id, clientIp: req.ip });
  }

  @Get('preferences')
  @RequirePermissions(P.AI_ASSISTANT_USE)
  preferences(@Req() req: AuthenticatedRequest) {
    return this.config.preferences(req.session!.tenantId, req.session!.userId);
  }

  @Get('usage')
  @RequirePermissions(P.AI_ASSISTANT_USE)
  usage(@Req() req: AuthenticatedRequest, @Query('days') days?: string, @Query('userId') userId?: string) {
    return this.config.usage(req.session!.tenantId, req.session!.userId, req.session!.permissions, days, userId);
  }

  @Patch('preferences')
  @RequirePermissions(P.AI_ASSISTANT_USE)
  updatePreferences(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    return this.config.updatePreferences(req.session!.tenantId, req.session!.userId,
      parseOrThrow(aiUserPreferenceSchema, body));
  }
}

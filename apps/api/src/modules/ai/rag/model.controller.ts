import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post, Req } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { PERMISSIONS as P } from '@nexus/shared';
import { RequirePermissions } from '../../../common/permissions.decorator';
import { parseOrThrow } from '../../../common/zod';
import type { AuthenticatedRequest } from '../../identity/session.guard';
import { RagChatService } from './chat.service';
import {
  ModelRegistryService, modelCreateSchema, modelProviderSchema, modelProviderUpdateSchema,
  modelTestSchema, modelUpdateSchema,
} from './model-registry.service';

@ApiTags('ai')
@Controller('ai/models')
@RequirePermissions(P.AI_ASSISTANT_USE)
export class ModelController {
  constructor(
    private readonly models: ModelRegistryService,
    private readonly chat: RagChatService,
  ) {}

  @Get()
  catalog(@Req() req: AuthenticatedRequest) {
    return this.chat.modelCatalog(req.session!);
  }

  @Get('manage')
  @RequirePermissions(P.AI_CONFIG_MANAGE)
  list(@Req() req: AuthenticatedRequest) {
    return this.models.list(req.session!);
  }

  @Post()
  @RequirePermissions(P.AI_CONFIG_MANAGE)
  create(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    return this.models.create(req.session!, parseOrThrow(modelProviderSchema, body));
  }

  @Patch(':id')
  @RequirePermissions(P.AI_CONFIG_MANAGE)
  update(@Req() req: AuthenticatedRequest, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    return this.models.update(req.session!, id, parseOrThrow(modelProviderUpdateSchema, body));
  }

  @Delete(':id')
  @RequirePermissions(P.AI_CONFIG_MANAGE)
  remove(@Req() req: AuthenticatedRequest, @Param('id', ParseUUIDPipe) id: string) {
    return this.models.remove(req.session!, id);
  }

  @Post(':id/test')
  @RequirePermissions(P.AI_CONFIG_MANAGE)
  test(@Req() req: AuthenticatedRequest, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    return this.models.test(req.session!, id, parseOrThrow(modelTestSchema, body ?? {}));
  }

  @Post(':id/discover')
  @RequirePermissions(P.AI_CONFIG_MANAGE)
  discover(@Req() req: AuthenticatedRequest, @Param('id', ParseUUIDPipe) id: string) {
    return this.models.discover(req.session!, id);
  }

  @Post(':id/models')
  @RequirePermissions(P.AI_CONFIG_MANAGE)
  addModel(@Req() req: AuthenticatedRequest, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    return this.models.addModel(req.session!, id, parseOrThrow(modelCreateSchema, body));
  }

  @Patch(':id/models/:modelRowId')
  @RequirePermissions(P.AI_CONFIG_MANAGE)
  updateModel(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('modelRowId', ParseUUIDPipe) modelRowId: string,
    @Body() body: unknown,
  ) {
    return this.models.updateModel(req.session!, id, modelRowId, parseOrThrow(modelUpdateSchema, body));
  }

  @Delete(':id/models/:modelRowId')
  @RequirePermissions(P.AI_CONFIG_MANAGE)
  removeModel(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('modelRowId', ParseUUIDPipe) modelRowId: string,
  ) {
    return this.models.removeModel(req.session!, id, modelRowId);
  }
}

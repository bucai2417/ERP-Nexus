import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post, Query, Req } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { PERMISSIONS as P } from '@nexus/shared';
import { RequirePermissions } from '../../../common/permissions.decorator';
import { parseOrThrow } from '../../../common/zod';
import type { AuthenticatedRequest } from '../../identity/session.guard';
import {
  EmbeddingProviderService, embeddingProviderSchema, embeddingProviderUpdateSchema,
} from './embedding-provider.service';

const localDownloadSchema = z.object({ model: z.string().trim().min(1).max(200) }).strict();

@ApiTags('ai')
@Controller('ai/embeddings')
@RequirePermissions(P.AI_CONFIG_MANAGE)
export class EmbeddingController {
  constructor(private readonly embeddings: EmbeddingProviderService) {}

  @Get()
  list(@Req() req: AuthenticatedRequest) {
    return this.embeddings.list(req.session!);
  }

  @Post()
  create(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    return this.embeddings.create(req.session!, parseOrThrow(embeddingProviderSchema, body));
  }

  @Patch(':id')
  update(@Req() req: AuthenticatedRequest, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    return this.embeddings.update(req.session!, id, parseOrThrow(embeddingProviderUpdateSchema, body));
  }

  @Delete(':id')
  remove(@Req() req: AuthenticatedRequest, @Param('id', ParseUUIDPipe) id: string) {
    return this.embeddings.remove(req.session!, id);
  }

  @Post(':id/test')

  test(@Req() req: AuthenticatedRequest, @Param('id', ParseUUIDPipe) id: string) {
    return this.embeddings.test(req.session!, id);
  }

  @Get('local/models')
  localModels(@Req() req: AuthenticatedRequest, @Query('refresh') refresh?: string) {
    return this.embeddings.localModels(req.session!, refresh === '1' || refresh === 'true');
  }

  @Post('local/models/download')
  downloadLocalModel(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    return this.embeddings.downloadLocalModel(req.session!, parseOrThrow(localDownloadSchema, body).model);
  }
}

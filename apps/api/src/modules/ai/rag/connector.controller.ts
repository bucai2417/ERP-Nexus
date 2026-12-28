import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post, Req } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { PERMISSIONS as P } from '@nexus/shared';
import { RequirePermissions } from '../../../common/permissions.decorator';
import { parseOrThrow } from '../../../common/zod';
import type { AuthenticatedRequest } from '../../identity/session.guard';
import {
  KbConnectorService, kbConnectorCreateSchema, kbConnectorDiscoverSchema, kbConnectorUpdateSchema,
} from './connector.service';

@ApiTags('ai')
@Controller('ai/rag/connectors')
@RequirePermissions(P.AI_CONFIG_MANAGE)
export class KbConnectorController {
  constructor(private readonly connectors: KbConnectorService) {}

  @Get()
  list(@Req() req: AuthenticatedRequest) {
    return this.connectors.list(req.session!);
  }

  @Post()
  create(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    return this.connectors.create(req.session!, parseOrThrow(kbConnectorCreateSchema, body));
  }

  @Patch(':id')
  update(@Req() req: AuthenticatedRequest, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    return this.connectors.update(req.session!, id, parseOrThrow(kbConnectorUpdateSchema, body));
  }

  @Delete(':id')
  remove(@Req() req: AuthenticatedRequest, @Param('id', ParseUUIDPipe) id: string) {
    return this.connectors.remove(req.session!, id);
  }

  @Post(':id/test')
  test(@Req() req: AuthenticatedRequest, @Param('id', ParseUUIDPipe) id: string) {
    return this.connectors.test(req.session!, id);
  }

  @Post(':id/sync')
  sync(@Req() req: AuthenticatedRequest, @Param('id', ParseUUIDPipe) id: string) {
    return this.connectors.sync(req.session!, id);
  }

  @Post(':id/discover')
  discover(@Req() req: AuthenticatedRequest, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    return this.connectors.discover(req.session!, id, parseOrThrow(kbConnectorDiscoverSchema, body ?? {}));
  }
}

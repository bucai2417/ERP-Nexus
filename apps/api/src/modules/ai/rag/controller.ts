import {
  BadRequestException, Body, Controller, Delete, Get, Param, ParseIntPipe, ParseUUIDPipe, Patch, Post, Query, Req,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { PERMISSIONS as P } from '@nexus/shared';
import { RequireAnyPermissions, RequirePermissions } from '../../../common/permissions.decorator';
import { parseOrThrow } from '../../../common/zod';
import type { AuthenticatedRequest } from '../../identity/session.guard';
import {
  kbBatchSchema, kbDocumentSchema, kbDocumentUpdateSchema, kbImportSchema, kbSpaceSchema, kbUrlSchema,
  MAX_UPLOAD_BYTES, RagKnowledgeService,
} from './service';

const base64Schema = z.string().min(1).max(Math.ceil(MAX_UPLOAD_BYTES * 4 / 3) + 16);

const uploadSchema = z.object({
  spaceId: z.string().uuid(),
  fileName: z.string().trim().min(1).max(260),
  mimeType: z.string().trim().max(120).optional(),
  contentBase64: base64Schema,
  category: z.string().trim().min(1).max(60).optional(),
  acl: z.array(z.string().trim().min(1).max(100)).max(50).optional(),
  tags: z.array(z.string().trim().min(1).max(40)).max(20).optional(),
  title: z.string().trim().min(1).max(200).optional(),
}).strict();

const replaceFileSchema = z.object({
  fileName: z.string().trim().min(1).max(260),
  mimeType: z.string().trim().max(120).optional(),
  contentBase64: base64Schema,
}).strict();

function decodeBase64(contentBase64: string): Buffer {
  let buffer: Buffer;
  try {
    buffer = Buffer.from(contentBase64, 'base64');
  } catch {
    throw new BadRequestException('文件内容不是有效的 Base64 编码');
  }
  if (!buffer.length) throw new BadRequestException('文件内容为空');
  if (buffer.length > MAX_UPLOAD_BYTES) throw new BadRequestException('文件超过 8MB 上限');
  return buffer;
}

@ApiTags('ai')
@Controller('ai/rag')
export class RagController {
  constructor(private readonly rag: RagKnowledgeService) {}

  @Get('spaces')
  @RequireAnyPermissions(P.AI_KNOWLEDGE_USE, P.AI_ASSISTANT_USE)
  spaces(@Req() req: AuthenticatedRequest) {
    return this.rag.spaces(req.session!);
  }

  @Post('spaces')
  @RequirePermissions(P.AI_CONFIG_MANAGE)
  createSpace(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    return this.rag.createSpace(req.session!, parseOrThrow(kbSpaceSchema, body));
  }

  @Patch('spaces/:id')
  @RequirePermissions(P.AI_CONFIG_MANAGE)
  updateSpace(@Req() req: AuthenticatedRequest, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    return this.rag.updateSpace(req.session!, id, parseOrThrow(kbSpaceSchema.partial(), body));
  }

  @Post('spaces/:id/reindex')
  @RequirePermissions(P.AI_CONFIG_MANAGE)
  reindexSpace(@Req() req: AuthenticatedRequest, @Param('id', ParseUUIDPipe) id: string) {
    return this.rag.reindexSpace(req.session!, id);
  }

  @Delete('spaces/:id')
  @RequirePermissions(P.AI_CONFIG_MANAGE)
  removeSpace(@Req() req: AuthenticatedRequest, @Param('id', ParseUUIDPipe) id: string) {
    return this.rag.removeSpace(req.session!, id);
  }

  @Get('documents')
  @RequireAnyPermissions(P.AI_KNOWLEDGE_USE, P.AI_ASSISTANT_USE)
  documents(@Req() req: AuthenticatedRequest, @Query() query: Record<string, unknown>) {
    return this.rag.documents(req.session!, {
      spaceId: typeof query.spaceId === 'string' ? query.spaceId : undefined,
      keyword: typeof query.keyword === 'string' ? query.keyword : undefined,
      kind: typeof query.kind === 'string' ? query.kind : undefined,
      category: typeof query.category === 'string' ? query.category : undefined,
      tag: typeof query.tag === 'string' ? query.tag : undefined,
      source: typeof query.source === 'string' ? query.source : undefined,
      page: Number(query.page ?? 1) || 1,
      size: Number(query.size ?? 20) || 20,
    });
  }

  @Get('documents/:id')
  @RequireAnyPermissions(P.AI_KNOWLEDGE_USE, P.AI_ASSISTANT_USE)
  document(@Req() req: AuthenticatedRequest, @Param('id', ParseUUIDPipe) id: string) {
    return this.rag.documentDetail(req.session!, id);
  }

  @Post('documents')
  @RequirePermissions(P.AI_CONFIG_MANAGE)
  createDocument(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    return this.rag.createDocument(req.session!, parseOrThrow(kbDocumentSchema, body));
  }

  @Post('documents/upload')
  @RequirePermissions(P.AI_CONFIG_MANAGE)
  uploadDocument(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    const input = parseOrThrow(uploadSchema, body);
    const buffer = decodeBase64(input.contentBase64);
    return this.rag.uploadDocument(req.session!, {
      spaceId: input.spaceId, fileName: input.fileName, mimeType: input.mimeType, buffer,
      category: input.category, acl: input.acl, tags: input.tags, title: input.title,
    });
  }

  @Post('documents/url')
  @RequirePermissions(P.AI_CONFIG_MANAGE)
  createUrlDocument(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    return this.rag.createUrlDocument(req.session!, parseOrThrow(kbUrlSchema, body));
  }

  @Post('documents/import')
  @RequirePermissions(P.AI_CONFIG_MANAGE)
  importDocuments(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    return this.rag.importDocuments(req.session!, parseOrThrow(kbImportSchema, body));
  }

  @Post('documents/batch')
  @RequirePermissions(P.AI_CONFIG_MANAGE)
  batchDocuments(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    return this.rag.batchDocuments(req.session!, parseOrThrow(kbBatchSchema, body));
  }

  @Patch('documents/:id')
  @RequirePermissions(P.AI_CONFIG_MANAGE)
  updateDocument(@Req() req: AuthenticatedRequest, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    return this.rag.updateDocument(req.session!, id, parseOrThrow(kbDocumentUpdateSchema, body));
  }

  @Post('documents/:id/reindex')
  @RequirePermissions(P.AI_CONFIG_MANAGE)
  reindexDocument(@Req() req: AuthenticatedRequest, @Param('id', ParseUUIDPipe) id: string) {
    return this.rag.reindexDocument(req.session!, id);
  }

  @Post('documents/:id/sync')
  @RequirePermissions(P.AI_CONFIG_MANAGE)
  syncDocument(@Req() req: AuthenticatedRequest, @Param('id', ParseUUIDPipe) id: string) {
    return this.rag.syncDocument(req.session!, id);
  }

  @Get('documents/:id/file')
  @RequireAnyPermissions(P.AI_KNOWLEDGE_USE, P.AI_ASSISTANT_USE)
  downloadFile(@Req() req: AuthenticatedRequest, @Param('id', ParseUUIDPipe) id: string) {
    return this.rag.downloadDocumentFile(req.session!, id);
  }

  @Post('documents/:id/file')
  @RequirePermissions(P.AI_CONFIG_MANAGE)
  replaceFile(@Req() req: AuthenticatedRequest, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    const input = parseOrThrow(replaceFileSchema, body);
    const buffer = decodeBase64(input.contentBase64);
    return this.rag.replaceDocumentFile(req.session!, id, {
      fileName: input.fileName, mimeType: input.mimeType, buffer,
    });
  }

  @Get('documents/:id/versions')
  @RequireAnyPermissions(P.AI_KNOWLEDGE_USE, P.AI_ASSISTANT_USE)
  versions(@Req() req: AuthenticatedRequest, @Param('id', ParseUUIDPipe) id: string) {
    return this.rag.documentVersions(req.session!, id);
  }

  @Get('documents/:id/versions/:version')
  @RequireAnyPermissions(P.AI_KNOWLEDGE_USE, P.AI_ASSISTANT_USE)
  versionDetail(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('version', ParseIntPipe) version: number,
  ) {
    return this.rag.documentVersionDetail(req.session!, id, version);
  }

  @Post('documents/:id/versions/:version/restore')
  @RequirePermissions(P.AI_CONFIG_MANAGE)
  restoreVersion(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('version', ParseIntPipe) version: number,
  ) {
    return this.rag.restoreVersion(req.session!, id, version);
  }

  @Delete('documents/:id')
  @RequirePermissions(P.AI_CONFIG_MANAGE)
  removeDocument(@Req() req: AuthenticatedRequest, @Param('id', ParseUUIDPipe) id: string) {
    return this.rag.removeDocument(req.session!, id);
  }

  @Post('search')
  @RequireAnyPermissions(P.AI_KNOWLEDGE_USE, P.AI_ASSISTANT_USE)
  search(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    const input = parseOrThrow(z.object({
      question: z.string().trim().min(1).max(1000),
      spaceIds: z.array(z.string().uuid()).max(20).optional(),
      limit: z.number().int().min(1).max(12).optional(),
      mode: z.enum(['hybrid', 'keyword', 'vector']).optional(),
    }).strict(), body);
    return this.rag.search(req.session!, input.question, {
      spaceIds: input.spaceIds, limit: input.limit, mode: input.mode,
    });
  }

  @Post('evaluate')
  @RequirePermissions(P.AI_CONFIG_MANAGE)
  evaluate(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    const input = parseOrThrow(z.object({
      cases: z.array(z.object({ question: z.string().trim().min(1).max(1000), expectedDocIds: z.array(z.string().uuid()).min(1).max(10) })).min(1).max(30),
    }).strict(), body);
    return this.rag.evaluate(req.session!, input.cases);
  }

  @Get('sync-log')
  @RequirePermissions(P.AI_CONFIG_MANAGE)
  syncLog(@Req() req: AuthenticatedRequest, @Query() query: Record<string, unknown>) {
    return this.rag.syncLog(
      req.session!,
      Number(query.limit ?? 30) || 30,
      typeof query.spaceId === 'string' && query.spaceId ? query.spaceId : undefined,
    );
  }
}

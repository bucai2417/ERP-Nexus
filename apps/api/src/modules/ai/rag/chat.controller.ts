import { randomUUID } from 'node:crypto';
import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query, Req, Res } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { FastifyReply } from 'fastify';
import { z } from 'zod';
import { PERMISSIONS as P, aiCompareSchema, aiRunResumeSchema } from '@nexus/shared';
import { RequirePermissions } from '../../../common/permissions.decorator';
import { parseOrThrow } from '../../../common/zod';
import type { AuthenticatedRequest } from '../../identity/session.guard';
import { describeModelFailure } from '../model-errors';
import {
  chatPreferenceSchema, chatRequestSchema, conversationPatchSchema, outputStyleSchema, ragModeSchema, RagChatService,
} from './chat.service';

const createConversationSchema = z.object({
  title: z.string().trim().min(1).max(100).optional(),
  model: z.string().trim().max(200).nullable().optional(),
  providerId: z.string().uuid().nullable().optional(),
  ragMode: ragModeSchema.optional(),
  outputStyle: outputStyleSchema.optional(),
  kbIds: z.array(z.string().uuid()).max(20).optional(),
}).strict();

const metaOf = (req: AuthenticatedRequest, abortSignal?: AbortSignal) => ({
  requestId: req.id, clientIp: req.ip, abortSignal,
  cookie: typeof req.headers.cookie === 'string' ? req.headers.cookie : undefined,
  locale: typeof req.headers['x-nexus-locale'] === 'string' ? req.headers['x-nexus-locale'] : undefined,
});

@ApiTags('ai')
@Controller('ai/chat')
@RequirePermissions(P.AI_ASSISTANT_USE)
export class RagChatController {
  constructor(private readonly chat: RagChatService) {}

  @Get('preferences')
  preferences(@Req() req: AuthenticatedRequest) {
    return this.chat.preferences(req.session!);
  }

  @Patch('preferences')
  updatePreferences(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    return this.chat.updatePreferences(req.session!, parseOrThrow(chatPreferenceSchema, body));
  }

  @Get('conversations')
  conversations(@Req() req: AuthenticatedRequest, @Query() query: Record<string, unknown>) {
    return this.chat.conversations(req.session!, {
      keyword: typeof query.keyword === 'string' ? query.keyword : undefined,
      archived: query.archived === 'true' || query.archived === '1' ? true : undefined,
      page: Number(query.page ?? 1) || 1,
      size: Number(query.size ?? 50) || 50,
    });
  }

  @Post('conversations')
  createConversation(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    const input = body && typeof body === 'object' && Object.keys(body as object).length
      ? parseOrThrow(createConversationSchema, body) : undefined;
    return this.chat.createConversation(req.session!, input);
  }

  @Get('conversations/:id')
  history(@Req() req: AuthenticatedRequest, @Param('id', ParseUUIDPipe) id: string, @Query() query: Record<string, unknown>) {
    return this.chat.history(req.session!, id, Number(query.limit ?? 100) || 100);
  }

  @Patch('conversations/:id')
  patchConversation(@Req() req: AuthenticatedRequest, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    return this.chat.patchConversation(req.session!, id, parseOrThrow(conversationPatchSchema, body));
  }

  @Post('conversations/:id/delete')
  removeConversation(@Req() req: AuthenticatedRequest, @Param('id', ParseUUIDPipe) id: string) {
    return this.chat.deleteConversation(req.session!, id);
  }

  @Post('conversations/:id/clear')
  clearConversation(@Req() req: AuthenticatedRequest, @Param('id', ParseUUIDPipe) id: string) {
    return this.chat.clearConversation(req.session!, id);
  }

  @Post('conversations/:id/compact')
  compactConversation(@Req() req: AuthenticatedRequest, @Param('id', ParseUUIDPipe) id: string) {
    return this.chat.compactConversation(req.session!, id, metaOf(req));
  }

  @Get('conversations/:id/export')
  exportConversation(@Req() req: AuthenticatedRequest, @Param('id', ParseUUIDPipe) id: string) {
    return this.chat.exportMarkdown(req.session!, id);
  }

  @Post('conversations/:id/auto-title')
  autoTitle(@Req() req: AuthenticatedRequest, @Param('id', ParseUUIDPipe) id: string) {
    return this.chat.autoTitle(req.session!, id, metaOf(req));
  }

  @Post('compare')
  compare(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    return this.chat.compare(req.session!, parseOrThrow(aiCompareSchema, body), metaOf(req));
  }

  @Post('ask')
  ask(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    const request = parseOrThrow(chatRequestSchema, body);
    return this.chat.ask(req.session!, request, metaOf(req), () => undefined, randomUUID());
  }

  @Post('stream')
  async stream(@Req() req: AuthenticatedRequest, @Res({ passthrough: false }) reply: FastifyReply, @Body() body: unknown) {
    const query = req.query as Record<string, unknown>;
    const replayRunId = typeof query.runId === 'string' ? query.runId : '';
    if (replayRunId) {
      const lastEventId = req.headers['last-event-id'];
      const rawSeq = typeof lastEventId === 'string' ? lastEventId : query.afterSeq;
      const afterSeq = Math.max(0, Math.min(10000, Number(rawSeq) || 0));
      await this.streamRun(req, reply, replayRunId, afterSeq);
      return;
    }
    const request = parseOrThrow(chatRequestSchema, body);
    const { runId } = await this.chat.startRun(req.session!, request, metaOf(req));
    await this.streamRun(req, reply, runId, 0);
  }

  @Get('runs/active')
  activeRuns(@Req() req: AuthenticatedRequest) {
    return this.chat.activeRuns(req.session!);
  }

  @Get('runs/:runId/stream')
  async streamRunById(
    @Req() req: AuthenticatedRequest, @Res({ passthrough: false }) reply: FastifyReply,
    @Param('runId', ParseUUIDPipe) runId: string, @Query() query: Record<string, unknown>,
  ) {
    const lastEventId = req.headers['last-event-id'];
    const rawSeq = typeof lastEventId === 'string' ? lastEventId : query.afterSeq;
    const afterSeq = Math.max(0, Math.min(10000, Number(rawSeq) || 0));
    await this.streamRun(req, reply, runId, afterSeq);
  }

  @Post('runs/:runId/stop')
  stopRun(@Req() req: AuthenticatedRequest, @Param('runId', ParseUUIDPipe) runId: string) {
    return this.chat.stopRun(req.session!, runId);
  }

  private async streamRun(req: AuthenticatedRequest, reply: FastifyReply, runId: string, afterSeq: number) {
    reply.hijack();
    reply.raw.writeHead(200, {
      'content-type': 'text/event-stream; charset=utf-8',
      'cache-control': 'no-cache, no-transform',
      connection: 'keep-alive',
      'x-accel-buffering': 'no',
      'x-nexus-run-id': runId,
    });
    const clientAbort = new AbortController();
    req.raw.on('close', () => {
      if (!reply.raw.writableEnded) clientAbort.abort();
    });
    const send = (event: string, data: unknown) => {
      if (reply.raw.writableEnded || reply.raw.destroyed) return;
      const record = data && typeof data === 'object' ? data as Record<string, unknown> : {};
      const id = typeof record.seq === 'number' ? `\nid: ${record.seq}` : '';
      reply.raw.write(`event: ${event}${id}\ndata: ${JSON.stringify(data)}\n\n`);
    };
    try {
      await this.chat.attachRun(req.session!, runId, afterSeq, send, clientAbort.signal);
    } catch (error) {
      if (!clientAbort.signal.aborted) send('error', { ...describeModelFailure(error), runId });
    } finally {
      if (!reply.raw.writableEnded) reply.raw.end();
    }
  }

  @Get('runs/:runId/events')
  runEvents(@Req() req: AuthenticatedRequest, @Param('runId', ParseUUIDPipe) runId: string, @Query() query: Record<string, unknown>) {
    const afterSeq = Math.max(0, Math.min(10000, Number(query.afterSeq ?? 0) || 0));
    return this.chat.runEvents(req.session!, runId, afterSeq);
  }

  @Post('runs/:runId/resume')
  resume(@Req() req: AuthenticatedRequest, @Param('runId', ParseUUIDPipe) runId: string, @Body() body: unknown) {
    return this.chat.resumeRun(req.session!, runId, parseOrThrow(aiRunResumeSchema, body), metaOf(req));
  }
}

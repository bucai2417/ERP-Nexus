import { randomUUID } from 'node:crypto';
import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query, Req, Res } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { FastifyReply } from 'fastify';
import { PERMISSIONS as P, agentQuestionSchema, aiRunResumeSchema } from '@nexus/shared';
import { t } from '../../common/i18n';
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

  @Patch('conversations/:id')
  rename(@Req() req: AuthenticatedRequest, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    const title = typeof (body as { title?: unknown })?.title === 'string' ? (body as { title: string }).title : '';
    return this.assistant.renameConversation(req.session!, id, title);
  }

  @Post('conversations/:id/delete')
  remove(@Req() req: AuthenticatedRequest, @Param('id', ParseUUIDPipe) id: string) {
    return this.assistant.deleteConversation(req.session!, id);
  }

  @Get('runs/:runId/events')
  runEvents(@Req() req: AuthenticatedRequest, @Param('runId', ParseUUIDPipe) runId: string, @Query() query: Record<string, unknown>) {
    const afterSeq = Math.max(0, Math.min(10000, Number(query.afterSeq ?? 0) || 0));
    return this.assistant.runEvents(req.session!, runId, afterSeq);
  }

  @Get('tools')
  tools(@Req() req: AuthenticatedRequest) {
    return this.assistant.toolCatalog(req.session!);
  }

  @Post('questions')
  ask(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    return this.assistant.ask(req.session!, parseOrThrow(agentQuestionSchema, body), {
      requestId: req.id, clientIp: req.ip,
      cookie: typeof req.headers.cookie === 'string' ? req.headers.cookie : undefined,
      locale: typeof req.headers['x-nexus-locale'] === 'string' ? req.headers['x-nexus-locale'] : undefined,
    });
  }

  @Post('stream')
  async stream(@Req() req: AuthenticatedRequest, @Res({ passthrough: false }) reply: FastifyReply, @Body() body: unknown) {
    const question = parseOrThrow(agentQuestionSchema, body);
    const runId = randomUUID();
    const lastEventId = req.headers['last-event-id'];
    const rawSeq = typeof lastEventId === 'string' ? lastEventId : (req.query as Record<string, unknown>)?.afterSeq;
    const afterSeq = Math.max(0, Math.min(10000, Number(rawSeq) || 0));
    reply.hijack();
    reply.raw.writeHead(200, {
      'content-type': 'text/event-stream; charset=utf-8',
      'cache-control': 'no-cache, no-transform',
      connection: 'keep-alive',
      'x-accel-buffering': 'no',
    });
    const controller = new AbortController();
    req.raw.on('close', () => {
      if (!reply.raw.writableEnded) controller.abort();
    });
    const send = (event: string, data: unknown) => {
      if (!reply.raw.writableEnded) {
        const record = data && typeof data === 'object' ? data as Record<string, unknown> : {};
        const id = typeof record.seq === 'number' ? `\nid: ${record.seq}` : '';
        reply.raw.write(`event: ${event}${id}\ndata: ${JSON.stringify(data)}\n\n`);
      }
    };
    try {
      if (question.runId && afterSeq > 0) {
        const replay = await this.assistant.runEvents(req.session!, question.runId, afterSeq);
        for (const item of replay.items) send(item.event, item.data);
        if (!replay.items.some(item => item.event === 'end')) send('end', { status: 'REPLAYED', runId: question.runId });
        return;
      }
      await this.assistant.askStream(req.session!, question, {
        requestId: req.id, clientIp: req.ip, abortSignal: controller.signal,
        cookie: typeof req.headers.cookie === 'string' ? req.headers.cookie : undefined,
        locale: typeof req.headers['x-nexus-locale'] === 'string' ? req.headers['x-nexus-locale'] : undefined,
      }, (event) => send(event.event, event.data), runId);
    } catch (error) {
      send('error', { message: error instanceof Error ? error.message : t('ai.answer.error') });
    } finally {
      reply.raw.end();
    }
  }

  @Post('runs/:runId/resume')
  resume(@Req() req: AuthenticatedRequest, @Param('runId', ParseUUIDPipe) runId: string, @Body() body: unknown) {
    return this.assistant.resumeRun(req.session!, runId, parseOrThrow(aiRunResumeSchema, body), {
      requestId: req.id, clientIp: req.ip,
      cookie: typeof req.headers.cookie === 'string' ? req.headers.cookie : undefined,
      locale: typeof req.headers['x-nexus-locale'] === 'string' ? req.headers['x-nexus-locale'] : undefined,
    });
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

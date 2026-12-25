import { Body, Controller, Get, Param, Post, Query, Req, Res } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { SESSION_COOKIE } from '@nexus/shared';
import type { FastifyReply } from 'fastify';
import { Public } from '../../common/public.decorator';
import { parseOrThrow } from '../../common/zod';
import { config, sessionTtlSeconds } from '../../config';
import { sessionCookieOptions } from '../../common/session-cookie';
import { RequirePermissions } from '../../common/permissions.decorator';
import type { AuthenticatedRequest } from './session.guard';
import { SsoService } from './sso.service';

@ApiTags('auth')
@Controller('auth/sso')
export class SsoController {
  constructor(private readonly service: SsoService) {}

  @Public()
  @Get('providers')
  providers() {
    return this.service.listPublicProviders();
  }

  @Get('configs')
  @RequirePermissions('platform:tenant:manage')
  configs() {
    return this.service.listProviders();
  }

  @Post('configs/:id/secret')
  @RequirePermissions('platform:tenant:manage')
  saveSecret(@Req() req: AuthenticatedRequest, @Param('id') id: string, @Body() body: unknown) {
    const input = parseOrThrow(z.object({ clientSecret: z.string().min(1).max(500).nullable() }), body);
    return this.service.saveClientSecret(req.session!.tenantId, req.session!.userId, id, input.clientSecret);
  }

  @Public()
  @Get('start')
  start(@Query('providerId') providerId: string) {
    const origin = config.security.origins[0] ?? 'http://localhost:3001';
    return this.service.start(providerId, origin);
  }

  @Public()
  @Get('callback')
  async callback(
    @Query('code') code: string,
    @Query('state') state: string,
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    const origin = config.security.origins[0] ?? 'http://localhost:3001';
    const { sid, redirectTo } = await this.service.callback(code ?? '', state ?? '', origin, req.ip ?? 'unknown');
    reply.setCookie(SESSION_COOKIE, sid, { ...sessionCookieOptions, maxAge: sessionTtlSeconds });
    reply.redirect(`${origin}${redirectTo}`);
  }

  @Public()
  @Post('saml/acs')
  async samlAcs(
    @Body() body: unknown,
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    const form = body && typeof body === 'object' ? body as Record<string, unknown> : {};
    const samlResponse = typeof form.SAMLResponse === 'string' ? form.SAMLResponse : '';
    const relayState = typeof form.RelayState === 'string' ? form.RelayState : '';
    const origin = config.security.origins[0] ?? 'http://localhost:3001';
    const { sid, redirectTo } = await this.service.samlCallback(samlResponse, relayState, origin, req.ip ?? 'unknown');
    reply.setCookie(SESSION_COOKIE, sid, { ...sessionCookieOptions, maxAge: sessionTtlSeconds });
    reply.redirect(`${origin}${redirectTo}`);
  }
}

import { BadRequestException, Body, Controller, Get, Inject, Post, Put, Req, Res } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { eq } from 'drizzle-orm';
import { ERROR_CODES, SESSION_COOKIE, changePasswordSchema, loginSchema, mfaCodeSchema, switchLegalEntitySchema, userNotifyEmailSchema, type SessionUser } from '@nexus/shared';
import { DATABASE } from '../platform/database.token';
import type { Database } from '../../db/client';
import { userAccount } from '../../db/schema';
import { withTenant } from '../../db/tenant-tx';
import { AuditService } from '../platform/audit.service';
import { isValidEmail } from '../../common/smtp-mailer';
import type { FastifyReply } from 'fastify';
import { Public } from '../../common/public.decorator';
import { sessionStore } from '../../common/session-store';
import { parseOrThrow } from '../../common/zod';
import { sessionTtlSeconds } from '../../config';
import { sessionCookieOptions } from '../../common/session-cookie';
import { DEFAULT_ADMIN_PASSWORD } from '../../common/default-admin';
import { t } from '../../common/i18n';
import type { AuthenticatedRequest } from './session.guard';
import { AuthService } from './auth.service';

@ApiTags('auth')
@Controller('auth')
export class AuthController {
  constructor(
    private readonly authService: AuthService,
    @Inject(DATABASE) private readonly database: Database,
    private readonly audit: AuditService,
  ) {}

  @Public()
  @Get('demo-hint')
  demoHint(): { loginName: string; password: string } | null {
    if (process.env.NODE_ENV === 'production') return null;
    return { loginName: 'admin', password: DEFAULT_ADMIN_PASSWORD };
  }

  @Public()
  @Post('login')
  async login(
    @Req() req: AuthenticatedRequest,
    @Body() body: unknown,
    @Res({ passthrough: true }) reply: FastifyReply,
  ): Promise<{ ok: true }> {
    await this.authService.checkLoginRate(req.ip);
    const parsed = loginSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException({
        code: ERROR_CODES.VALIDATION_FAILED,
        message: '请输入用户名与至少 8 位密码',
        fieldErrors: parsed.error.flatten().fieldErrors,
      });
    }
    const oldSid = req.cookies?.[SESSION_COOKIE];
    const { sid } = await this.authService.login(
      parsed.data.loginName,
      parsed.data.password,
      parsed.data.totp || undefined,
    );
    if (oldSid) await sessionStore.del(oldSid);
    reply.setCookie(SESSION_COOKIE, sid, {
      ...sessionCookieOptions,
      maxAge: sessionTtlSeconds,
    });
    return { ok: true };
  }

  @Post('logout')
  async logout(
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ): Promise<{ ok: true }> {
    const sid = req.cookies?.[SESSION_COOKIE];
    if (sid) await sessionStore.del(sid);
    reply.clearCookie(SESSION_COOKIE, sessionCookieOptions);
    return { ok: true };
  }

  @Get('me')
  me(@Req() req: AuthenticatedRequest): { user: SessionUser } {
    return { user: req.session! };
  }

  @Get('me/notify-email')
  async getNotifyEmail(@Req() req: AuthenticatedRequest): Promise<{ notifyEmail: string | null }> {
    return withTenant(this.database, req.session!.tenantId, async (tx) => {
      const [row] = await tx
        .select({ email: userAccount.notifyEmail })
        .from(userAccount)
        .where(eq(userAccount.id, req.session!.userId))
        .limit(1);
      return { notifyEmail: row?.email ?? null };
    });
  }

  @Put('me/notify-email')
  async setNotifyEmail(
    @Req() req: AuthenticatedRequest,
    @Body() body: unknown,
  ): Promise<{ notifyEmail: string | null }> {
    const input = parseOrThrow(userNotifyEmailSchema, body);
    if (input.notifyEmail && !isValidEmail(input.notifyEmail)) {
      throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message: t('err.notification.invalidEmail') });
    }
    return withTenant(this.database, req.session!.tenantId, async (tx) => {
      const [row] = await tx
        .update(userAccount)
        .set({ notifyEmail: input.notifyEmail, updatedAt: new Date() })
        .where(eq(userAccount.id, req.session!.userId))
        .returning({ email: userAccount.notifyEmail });
      await this.audit.record(tx, {
        tenantId: req.session!.tenantId,
        userId: req.session!.userId,
        action: 'user.notify_email.update',
        resourceType: 'user_account',
        resourceId: req.session!.userId,
        payload: { hasEmail: Boolean(row?.email) },
        requestId: req.id,
        clientIp: req.ip,
      });
      return { notifyEmail: row?.email ?? null };
    });
  }

  @Post('switch-legal-entity')
  async switchLegalEntity(
    @Req() req: AuthenticatedRequest,
    @Body() body: unknown,
  ): Promise<{ user: SessionUser }> {
    const input = parseOrThrow(switchLegalEntitySchema, body);
    const sid = req.cookies?.[SESSION_COOKIE];
    if (!sid) {
      throw new BadRequestException({ code: ERROR_CODES.AUTH_SESSION_EXPIRED, message: t('err.not-signed-in-or-the-session-has-expired') });
    }
    const user = await this.authService.switchLegalEntity(sid, req.session!.tenantId, req.session!.userId, input.legalEntityId, {
      requestId: req.id,
      clientIp: req.ip,
    });
    return { user: user as unknown as SessionUser };
  }

  @Post('change-password')
  async changePassword(
    @Req() req: AuthenticatedRequest,
    @Body() body: unknown,
    @Res({ passthrough: true }) reply: FastifyReply,
  ): Promise<{ ok: true }> {
    await this.authService.checkLoginRate(req.ip);
    const input = parseOrThrow(changePasswordSchema, body);
    const result = await this.authService.changePassword(
      req.session!.tenantId,
      req.session!.userId,
      input.currentPassword,
      input.newPassword,
    );
    const sid = req.cookies?.[SESSION_COOKIE];
    if (sid) await sessionStore.del(sid);
    reply.clearCookie(SESSION_COOKIE, sessionCookieOptions);
    return result;
  }

  @Get('mfa/status')
  mfaStatus(@Req() req: AuthenticatedRequest) {
    return this.authService.mfaStatus(req.session!.userId);
  }

  @Post('mfa/setup')
  mfaSetup(@Req() req: AuthenticatedRequest) {
    return this.authService.mfaSetup(req.session!.tenantId, req.session!.userId);
  }

  @Post('mfa/enable')
  mfaEnable(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    const input = parseOrThrow(mfaCodeSchema, body ?? {});
    return this.authService.mfaEnable(req.session!.tenantId, req.session!.userId, input.code);
  }

  @Post('mfa/disable')
  mfaDisable(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    const input = parseOrThrow(mfaCodeSchema, body ?? {});
    return this.authService.mfaDisable(req.session!.tenantId, req.session!.userId, input.code);
  }
}

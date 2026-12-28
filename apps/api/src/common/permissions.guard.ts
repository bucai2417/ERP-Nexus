import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ERROR_CODES } from '@nexus/shared';
import type { AuthenticatedRequest } from '../modules/identity/session.guard';
import { REQUIRED_ANY_PERMISSIONS, REQUIRED_PERMISSIONS } from './permissions.decorator';
import { t } from '../common/i18n';

@Injectable()
export class PermissionsGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const targets = [context.getHandler(), context.getClass()];
    const required = this.reflector.getAllAndOverride<string[]>(REQUIRED_PERMISSIONS, targets) ?? [];
    const requiredAny = this.reflector.getAllAndOverride<string[]>(REQUIRED_ANY_PERMISSIONS, targets) ?? [];
    if (required.length === 0 && requiredAny.length === 0) return true;

    const req = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const granted = new Set(req.session?.permissions ?? []);
    const denied = () => {
      throw new ForbiddenException({ code: ERROR_CODES.PERM_DENIED, message: t('err.insufficient-permission') });
    };
    if (required.length > 0 && !required.every((code) => granted.has(code))) denied();
    if (requiredAny.length > 0 && !requiredAny.some((code) => granted.has(code))) denied();
    return true;
  }
}

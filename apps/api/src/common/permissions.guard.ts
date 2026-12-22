import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ERROR_CODES } from '@nexus/shared';
import type { AuthenticatedRequest } from '../modules/identity/session.guard';
import { REQUIRED_PERMISSIONS } from './permissions.decorator';
import { t } from '../common/i18n';

@Injectable()
export class PermissionsGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const required =
      this.reflector.getAllAndOverride<string[]>(REQUIRED_PERMISSIONS, [
        context.getHandler(),
        context.getClass(),
      ]) ?? [];
    if (required.length === 0) return true;

    const req = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const granted = new Set(req.session?.permissions ?? []);
    if (!required.every((code) => granted.has(code))) {
      throw new ForbiddenException({ code: ERROR_CODES.PERM_DENIED, message: t('err.insufficient-permission') });
    }
    return true;
  }
}

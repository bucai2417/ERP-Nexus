import { Body, Controller, Delete, ForbiddenException, Get, Param, Patch, Post, Query, Req } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { ERROR_CODES, PERMISSIONS, roleCreateSchema, roleNavUpdateSchema, rolePermissionsUpdateSchema, roleUpdateSchema, userCreateSchema, userNavUpdateSchema, userResetPasswordSchema, userUpdateSchema } from '@nexus/shared';
import { parsePageQuery } from '../../common/pagination';
import { RequireAnyPermissions, RequirePermissions } from '../../common/permissions.decorator';
import { parseOrThrow } from '../../common/zod';
import type { AuthenticatedRequest } from './session.guard';
import { IdentityAdminService } from './identity-admin.service';
import { t } from '../../common/i18n';

@ApiTags('identity')
@Controller('identity')
export class IdentityAdminController {
  constructor(private readonly identityAdmin: IdentityAdminService) {}

  @Get('users')
  @RequirePermissions(PERMISSIONS.IDENTITY_USER_MANAGE)
  listUsers(@Req() req: AuthenticatedRequest, @Query() query: Record<string, unknown>) {
    return this.identityAdmin.listUsers(req.session!.tenantId, parsePageQuery(query));
  }

  @Post('users')
  @RequirePermissions(PERMISSIONS.IDENTITY_USER_MANAGE)
  createUser(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    const input = parseOrThrow(userCreateSchema, body);
    return this.identityAdmin.createUser(req.session!.tenantId, req.session!.userId, input, {
      requestId: req.id,
      clientIp: req.ip,
    });
  }

  @Patch('users/:id')
  @RequirePermissions(PERMISSIONS.IDENTITY_USER_MANAGE)
  updateUser(@Req() req: AuthenticatedRequest, @Param('id') id: string, @Body() body: unknown) {
    const input = parseOrThrow(userUpdateSchema, body);
    return this.identityAdmin.updateUser(req.session!.tenantId, req.session!.userId, id, input, {
      requestId: req.id,
      clientIp: req.ip,
    });
  }

  @Post('users/:id/reset-password')
  @RequirePermissions(PERMISSIONS.IDENTITY_USER_MANAGE)
  resetUserPassword(@Req() req: AuthenticatedRequest, @Param('id') id: string, @Body() body: unknown) {
    return this.identityAdmin.resetUserPassword(
      req.session!.tenantId,
      req.session!.userId,
      id,
      parseOrThrow(userResetPasswordSchema, body),
      { requestId: req.id, clientIp: req.ip },
    );
  }

  @Get('nav/options')
  @RequirePermissions(PERMISSIONS.IDENTITY_USER_MANAGE)
  navOptions() {
    return this.identityAdmin.listNavOptions();
  }

  @Get('users/:id/nav')
  @RequirePermissions(PERMISSIONS.IDENTITY_USER_MANAGE)
  getUserNav(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.identityAdmin.getUserNav(req.session!.tenantId, id);
  }

  @Patch('users/:id/nav')
  @RequirePermissions(PERMISSIONS.IDENTITY_USER_MANAGE)
  updateUserNav(@Req() req: AuthenticatedRequest, @Param('id') id: string, @Body() body: unknown) {
    return this.identityAdmin.updateUserNav(
      req.session!.tenantId,
      req.session!.userId,
      id,
      parseOrThrow(userNavUpdateSchema, body),
      { requestId: req.id, clientIp: req.ip },
    );
  }

  @Post('users/:id/nav/reset')
  @RequirePermissions(PERMISSIONS.IDENTITY_USER_MANAGE)
  resetUserNav(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.identityAdmin.resetUserNav(req.session!.tenantId, req.session!.userId, id, {
      requestId: req.id, clientIp: req.ip,
    });
  }

  @Get('roles/:id/nav')
  @RequirePermissions(PERMISSIONS.IDENTITY_ROLE_MANAGE)
  getRoleNav(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.identityAdmin.getRoleNav(req.session!.tenantId, id);
  }

  @Patch('roles/:id/nav')
  @RequirePermissions(PERMISSIONS.IDENTITY_ROLE_MANAGE)
  updateRoleNav(@Req() req: AuthenticatedRequest, @Param('id') id: string, @Body() body: unknown) {
    return this.identityAdmin.updateRoleNav(
      req.session!.tenantId,
      req.session!.userId,
      id,
      parseOrThrow(roleNavUpdateSchema, body),
      { requestId: req.id, clientIp: req.ip },
    );
  }

  @Post('roles/:id/nav/reset')
  @RequirePermissions(PERMISSIONS.IDENTITY_ROLE_MANAGE)
  resetRoleNav(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.identityAdmin.resetRoleNav(req.session!.tenantId, req.session!.userId, id, {
      requestId: req.id, clientIp: req.ip,
    });
  }

  @Get('roles')
  @RequireAnyPermissions(PERMISSIONS.IDENTITY_USER_MANAGE, PERMISSIONS.IDENTITY_ROLE_MANAGE)
  listRoles(@Req() req: AuthenticatedRequest) {
    const perms = req.session!.permissions;
    if (!perms.includes(PERMISSIONS.IDENTITY_USER_MANAGE) && !perms.includes(PERMISSIONS.IDENTITY_ROLE_MANAGE)) {
      throw new ForbiddenException({ code: ERROR_CODES.PERM_DENIED, message: t('err.insufficient-permission') });
    }
    return this.identityAdmin.listRoles(req.session!.tenantId);
  }

  @Get('permissions')
  @RequirePermissions(PERMISSIONS.IDENTITY_ROLE_MANAGE)
  listPermissions() {
    return this.identityAdmin.listPermissions();
  }

  @Get('roles/:id/permissions')
  @RequirePermissions(PERMISSIONS.IDENTITY_ROLE_MANAGE)
  getRolePermissions(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.identityAdmin.getRolePermissions(req.session!.tenantId, id);
  }

  @Patch('roles/:id/permissions')
  @RequirePermissions(PERMISSIONS.IDENTITY_ROLE_MANAGE)
  setRolePermissions(@Req() req: AuthenticatedRequest, @Param('id') id: string, @Body() body: unknown) {
    return this.identityAdmin.setRolePermissions(
      req.session!.tenantId,
      req.session!.userId,
      id,
      parseOrThrow(rolePermissionsUpdateSchema, body),
      { requestId: req.id, clientIp: req.ip },
    );
  }

  @Post('roles')
  @RequirePermissions(PERMISSIONS.IDENTITY_ROLE_MANAGE)
  createRole(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    return this.identityAdmin.createRole(
      req.session!.tenantId,
      req.session!.userId,
      parseOrThrow(roleCreateSchema, body),
      { requestId: req.id, clientIp: req.ip },
    );
  }

  @Patch('roles/:id')
  @RequirePermissions(PERMISSIONS.IDENTITY_ROLE_MANAGE)
  updateRole(@Req() req: AuthenticatedRequest, @Param('id') id: string, @Body() body: unknown) {
    return this.identityAdmin.updateRole(
      req.session!.tenantId,
      req.session!.userId,
      id,
      parseOrThrow(roleUpdateSchema, body),
      { requestId: req.id, clientIp: req.ip },
    );
  }

  @Delete('roles/:id')
  @RequirePermissions(PERMISSIONS.IDENTITY_ROLE_MANAGE)
  deleteRole(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.identityAdmin.deleteRole(req.session!.tenantId, req.session!.userId, id, {
      requestId: req.id,
      clientIp: req.ip,
    });
  }
}

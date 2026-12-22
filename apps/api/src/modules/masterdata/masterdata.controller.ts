import { BadRequestException, Body, Controller, ForbiddenException, Get, Param, Patch, Post, Query, Req } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import {
  PERMISSIONS,
  ERROR_CODES,
  customerCreateSchema,
  customerUpdateSchema,
  materialCreateSchema,
  materialUpdateSchema,
  supplierCreateSchema,
  supplierUpdateSchema,
} from '@nexus/shared';
import { parsePageQuery } from '../../common/pagination';
import { RequirePermissions } from '../../common/permissions.decorator';
import { parseOrThrow } from '../../common/zod';
import type { AuthenticatedRequest } from '../identity/session.guard';
import { MasterDataService } from './masterdata.service';
import { t } from '../../common/i18n';

@ApiTags('masterdata')
@Controller('masterdata')
export class MasterDataController {
  constructor(private readonly masterDataService: MasterDataService) {}

  @Get('customers')
  @RequirePermissions(PERMISSIONS.MASTERDATA_CUSTOMER_VIEW)
  listCustomers(@Req() req: AuthenticatedRequest, @Query() query: Record<string, unknown>) {
    return this.masterDataService.listCustomers(req.session!.tenantId, parsePageQuery(query));
  }

  @Post('customers')
  @RequirePermissions(PERMISSIONS.MASTERDATA_CUSTOMER_MANAGE)
  createCustomer(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    return this.masterDataService.createCustomer(
      req.session!.tenantId,
      req.session!.userId,
      parseOrThrow(customerCreateSchema, body),
      { requestId: req.id, clientIp: req.ip },
    );
  }

  @Patch('customers/:id')
  @RequirePermissions(PERMISSIONS.MASTERDATA_CUSTOMER_MANAGE)
  updateCustomer(@Req() req: AuthenticatedRequest, @Param('id') id: string, @Body() body: unknown) {
    return this.masterDataService.updateCustomer(
      req.session!.tenantId,
      req.session!.userId,
      id,
      parseOrThrow(customerUpdateSchema, body),
      { requestId: req.id, clientIp: req.ip },
    );
  }

  @Get('suppliers')
  @RequirePermissions(PERMISSIONS.MASTERDATA_SUPPLIER_VIEW)
  listSuppliers(@Req() req: AuthenticatedRequest, @Query() query: Record<string, unknown>) {
    return this.masterDataService.listSuppliers(req.session!.tenantId, parsePageQuery(query));
  }

  @Post('suppliers')
  @RequirePermissions(PERMISSIONS.MASTERDATA_SUPPLIER_MANAGE)
  createSupplier(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    return this.masterDataService.createSupplier(
      req.session!.tenantId,
      req.session!.userId,
      parseOrThrow(supplierCreateSchema, body),
      { requestId: req.id, clientIp: req.ip },
    );
  }

  @Patch('suppliers/:id')
  @RequirePermissions(PERMISSIONS.MASTERDATA_SUPPLIER_MANAGE)
  updateSupplier(@Req() req: AuthenticatedRequest, @Param('id') id: string, @Body() body: unknown) {
    return this.masterDataService.updateSupplier(
      req.session!.tenantId,
      req.session!.userId,
      id,
      parseOrThrow(supplierUpdateSchema, body),
      { requestId: req.id, clientIp: req.ip },
    );
  }

  @Get('materials')
  @RequirePermissions(PERMISSIONS.MASTERDATA_MATERIAL_VIEW)
  listMaterials(@Req() req: AuthenticatedRequest, @Query() query: Record<string, unknown>) {
    return this.masterDataService.listMaterials(req.session!.tenantId, parsePageQuery(query));
  }

  @Post('materials')
  @RequirePermissions(PERMISSIONS.MASTERDATA_MATERIAL_MANAGE)
  createMaterial(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    return this.masterDataService.createMaterial(
      req.session!.tenantId,
      req.session!.userId,
      parseOrThrow(materialCreateSchema, body),
      { requestId: req.id, clientIp: req.ip },
    );
  }

  @Patch('materials/:id')
  @RequirePermissions(PERMISSIONS.MASTERDATA_MATERIAL_MANAGE)
  updateMaterial(@Req() req: AuthenticatedRequest, @Param('id') id: string, @Body() body: unknown) {
    return this.masterDataService.updateMaterial(
      req.session!.tenantId,
      req.session!.userId,
      id,
      parseOrThrow(materialUpdateSchema, body),
      { requestId: req.id, clientIp: req.ip },
    );
  }

  @Post('import/:kind')
  importMasterData(@Req() req: AuthenticatedRequest, @Param('kind') kind: string, @Body() body: unknown) {
    const config: Record<string, { kind: 'customer' | 'supplier' | 'material'; permission: string }> = {
      customers: { kind: 'customer', permission: PERMISSIONS.MASTERDATA_CUSTOMER_MANAGE },
      suppliers: { kind: 'supplier', permission: PERMISSIONS.MASTERDATA_SUPPLIER_MANAGE },
      materials: { kind: 'material', permission: PERMISSIONS.MASTERDATA_MATERIAL_MANAGE },
    };
    const target = config[kind];
    if (!target) throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message: t('err.unsupported-import-type') });
    if (!req.session!.permissions.includes(target.permission)) {
      throw new ForbiddenException({ code: ERROR_CODES.PERM_DENIED, message: t('err.insufficient-permission') });
    }
    const items = parseOrThrow(z.object({ items: z.array(z.unknown()).min(1).max(500) }), body).items;
    return this.masterDataService.importMasterData(target.kind, req.session!.tenantId, req.session!.userId, items, {
      requestId: req.id,
      clientIp: req.ip,
    });
  }
}

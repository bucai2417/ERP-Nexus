import { BadRequestException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { and, eq, sql } from 'drizzle-orm';
import { Decimal } from 'decimal.js';
import { z } from 'zod';
import { ERROR_CODES, PERMISSIONS as P } from '@nexus/shared';
import { idempotent } from '../../common/idempotency';
import type { Database } from '../../db/client';
import { material, purchaseOrder, supplier } from '../../db/schema';
import { withTenant } from '../../db/tenant-tx';
import { t } from '../../common/i18n';
import { AuditService } from '../platform/audit.service';
import { DATABASE } from '../platform/database.token';
import { PurchaseOrderService } from '../purchase/purchase-order.service';
import { MrpService } from './mrp.service';

export const mrpGeneratePurchaseSchema = z.object({
  supplierId: z.string().uuid(),
  materialIds: z.array(z.string().uuid()).min(1).max(100).optional(),
  businessDate: z.string().date().optional(),
  remark: z.string().max(500).optional(),
  idempotencyKey: z.string().trim().min(8).max(100).optional(),
}).strict();

export type MrpGeneratePurchaseInput = z.infer<typeof mrpGeneratePurchaseSchema>;

@Injectable()
export class MrpPurchaseService {
  constructor(
    @Inject(DATABASE) private readonly database: Database,
    private readonly mrp: MrpService,
    private readonly purchase: PurchaseOrderService,
    private readonly audit: AuditService,
  ) {}

  async generatePurchaseOrder(
    actor: { tenantId: string; userId: string; permissions: string[] },
    input: MrpGeneratePurchaseInput,
    meta: { requestId?: string | null; clientIp?: string | null },
  ) {
    if (!actor.permissions.includes(P.PURCHASE_ORDER_CREATE)) {
      throw new BadRequestException({ code: ERROR_CODES.PERM_DENIED, message: t('err.insufficient-permission') });
    }
    const plan = await this.mrp.getMaterialRequirements(actor.tenantId);
    return withTenant(this.database, actor.tenantId, (tx) => idempotent(tx, actor.tenantId, input.idempotencyKey,
      ['mrp.generate_purchase', actor.userId, input], async () => {
        const [sup] = await tx.select().from(supplier)
          .where(and(eq(supplier.tenantId, actor.tenantId), eq(supplier.id, input.supplierId), eq(supplier.status, 'ACTIVE'))).limit(1);
        if (!sup) throw new NotFoundException({ code: ERROR_CODES.SYSTEM_NOT_FOUND, message: t('err.the-supplier-does-not-exist') });
        const wanted = input.materialIds ? new Set(input.materialIds) : null;
        const lines = plan.items
          .filter((i) => new Decimal(i.suggestedPurchase).gt(0) && (!wanted || wanted.has(i.materialId)))
          .map((i) => ({
            materialId: i.materialId,
            quantity: i.suggestedPurchase,
            unitPrice: i.standardPrice ?? '0',
            taxRate: '0',
          }));
        if (!lines.length) {
          throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message: 'MRP 无采购缺口，无需生成采购订单' });
        }
        const mats = await tx.select({ id: material.id, materialCode: material.materialCode })
          .from(material).where(eq(material.tenantId, actor.tenantId));
        const codeOf = new Map(mats.map((m) => [m.id, m.materialCode]));
        const order = await this.purchase.createDraft(tx, actor.tenantId, actor.userId, {
          supplierId: input.supplierId,
          businessDate: input.businessDate ?? new Date().toISOString().slice(0, 10),
          remark: input.remark ?? '由 MRP 缺口自动生成',
          lines,
        }, null, meta);
        await this.audit.record(tx, {
          tenantId: actor.tenantId, userId: actor.userId,
          action: 'mrp.purchase_order.generate', resourceType: 'purchase_order', resourceId: order.id,
          payload: { supplierId: input.supplierId, materialCodes: lines.map((l) => codeOf.get(l.materialId) ?? l.materialId), count: lines.length },
          ...meta,
        });
        return order;
      }));
  }
}

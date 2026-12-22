import {
  BadRequestException,
  ConflictException,
  HttpException,
  Inject,
  Injectable,
  NotFoundException,
  OnModuleInit,
} from '@nestjs/common';
import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import { Decimal } from 'decimal.js';
import {
  ERROR_CODES,
  type AutomationRuleCreateInput,
  type AutomationRuleUpdateInput,
  type ReorderPolicyCreateInput,
  type ReorderPolicyUpdateInput,
} from '@nexus/shared';
import { registerAutomationHandler, type AutomationEvent } from '../../common/automation-bus';
import { isUniqueViolation } from '../../common/zod';
import type { Database } from '../../db/client';
import {
  automationRule,
  automationRun,
  inventoryBalance,
  material,
  purchaseOrder,
  purchaseOrderLine,
  reorderPolicy,
  salesOrder,
  supplier,
  tenant,
  warehouse,
} from '../../db/schema';
import { withTenant } from '../../db/tenant-tx';
import { FinanceService } from '../finance/finance.service';
import { AuditService } from '../platform/audit.service';
import { pushNotification } from '../platform/notification-sink';
import { DATABASE } from '../platform/database.token';
import { PurchaseOrderService } from '../purchase/purchase-order.service';
import { t } from '../../common/i18n';

export interface AutomationRequestMeta {
  requestId?: string | null;
  clientIp?: string | null;
}

@Injectable()
export class AutomationService implements OnModuleInit {
  constructor(
    @Inject(DATABASE) private readonly database: Database,
    private readonly audit: AuditService,
    private readonly finance: FinanceService,
    private readonly purchase: PurchaseOrderService,
  ) {}

  onModuleInit(): void {
    registerAutomationHandler((event) => this.processEvent(event));
  }

  // ------------------------------------------------------------------ 规则

  async listRules(tenantId: string) {
    return withTenant(this.database, tenantId, async (tx) => {
      const items = await tx
        .select()
        .from(automationRule)
        .where(eq(automationRule.tenantId, tenantId))
        .orderBy(desc(automationRule.createdAt), desc(automationRule.id));
      return { items };
    });
  }

  async createRule(tenantId: string, actorId: string, input: AutomationRuleCreateInput, meta: AutomationRequestMeta) {
    return withTenant(this.database, tenantId, async (tx) => {
      const [row] = await tx
        .insert(automationRule)
        .values({
          tenantId,
          name: input.name,
          triggerType: input.triggerType,
          actionType: input.actionType,
          conditions: (input.conditions ?? {}) as Record<string, unknown>,
          enabled: input.enabled ?? true,
          createdBy: actorId,
        })
        .returning()
        .catch((error: unknown) => {
          if (isUniqueViolation(error)) {
            throw new ConflictException({ code: ERROR_CODES.CONFLICT_DUPLICATE, message: t('err.an-automation-rule-with-the-same-name-already-') });
          }
          throw error;
        });
      await this.audit.record(tx, {
        tenantId,
        userId: actorId,
        action: 'automation.rule.create',
        resourceType: 'automation_rule',
        resourceId: row.id,
        payload: { name: row.name, triggerType: row.triggerType, actionType: row.actionType },
        ...meta,
      });
      return row;
    });
  }

  async updateRule(
    tenantId: string,
    actorId: string,
    id: string,
    input: AutomationRuleUpdateInput,
    meta: AutomationRequestMeta,
  ) {
    return withTenant(this.database, tenantId, async (tx) => {
      const [existing] = await tx
        .select()
        .from(automationRule)
        .where(and(eq(automationRule.tenantId, tenantId), eq(automationRule.id, id)))
        .limit(1);
      if (!existing) throw new NotFoundException({ code: ERROR_CODES.SYSTEM_NOT_FOUND, message: t('err.the-automation-rule-does-not-exist') });
      const actionType = input.actionType ?? existing.actionType;
      const orderTrigger =
        existing.triggerType.startsWith('SALES_ORDER') || existing.triggerType.startsWith('PURCHASE_ORDER');
      if (actionType === 'AUTO_INVOICE' && !orderTrigger) {
        throw new BadRequestException({
          code: ERROR_CODES.VALIDATION_FAILED,
          message: '自动开票仅支持订单类触发（销售/采购订单批准或完成）',
        });
      }
      const [row] = await tx
        .update(automationRule)
        .set({
          ...(input.name !== undefined ? { name: input.name } : {}),
          ...(input.conditions !== undefined ? { conditions: input.conditions as Record<string, unknown> } : {}),
          ...(input.actionType !== undefined ? { actionType: input.actionType } : {}),
          ...(input.enabled !== undefined ? { enabled: input.enabled } : {}),
          updatedAt: new Date(),
        })
        .where(and(eq(automationRule.tenantId, tenantId), eq(automationRule.id, id)))
        .returning()
        .catch((error: unknown) => {
          if (isUniqueViolation(error)) {
            throw new ConflictException({ code: ERROR_CODES.CONFLICT_DUPLICATE, message: t('err.an-automation-rule-with-the-same-name-already-') });
          }
          throw error;
        });
      await this.audit.record(tx, {
        tenantId,
        userId: actorId,
        action: 'automation.rule.update',
        resourceType: 'automation_rule',
        resourceId: id,
        payload: { name: row.name, enabled: row.enabled },
        ...meta,
      });
      return row;
    });
  }

  async deleteRule(tenantId: string, actorId: string, id: string, meta: AutomationRequestMeta) {
    return withTenant(this.database, tenantId, async (tx) => {
      const [row] = await tx
        .delete(automationRule)
        .where(and(eq(automationRule.tenantId, tenantId), eq(automationRule.id, id)))
        .returning();
      if (!row) throw new NotFoundException({ code: ERROR_CODES.SYSTEM_NOT_FOUND, message: t('err.the-automation-rule-does-not-exist') });
      await this.audit.record(tx, {
        tenantId,
        userId: actorId,
        action: 'automation.rule.delete',
        resourceType: 'automation_rule',
        resourceId: id,
        payload: { name: row.name },
        ...meta,
      });
      return { ok: true as const };
    });
  }

  async listRuns(tenantId: string, query: { page: number; size: number; kind?: string }) {
    return withTenant(this.database, tenantId, async (tx) => {
      const conditions = [eq(automationRun.tenantId, tenantId)];
      if (query.kind) conditions.push(eq(automationRun.kind, query.kind));
      const where = and(...conditions);
      const [countRow] = await tx.select({ count: sql<number>`count(*)::int` }).from(automationRun).where(where);
      const items = await tx
        .select()
        .from(automationRun)
        .where(where)
        .orderBy(desc(automationRun.createdAt), desc(automationRun.id))
        .limit(query.size)
        .offset((query.page - 1) * query.size);
      return { items, total: countRow?.count ?? 0, page: query.page, size: query.size };
    });
  }

  // ------------------------------------------------------------------ 事件处理

  /**
   * 处理一个业务事件：匹配启用的规则 → 条件过滤 → 去重 → 执行动作 → 写运行日志。
   * 运行在独立租户事务中（业务事务已提交后由事件总线调用）。
   */
  async processEvent(event: AutomationEvent): Promise<void> {
    await withTenant(this.database, event.tenantId, async (tx) => {
      const rules = await tx
        .select()
        .from(automationRule)
        .where(
          and(
            eq(automationRule.tenantId, event.tenantId),
            eq(automationRule.triggerType, event.triggerType),
            eq(automationRule.enabled, true),
          ),
        )
        .orderBy(automationRule.id)
        .for('update');
      for (const rule of rules) {
        const cond = (rule.conditions ?? {}) as { minAmount?: string; maxAmount?: string };
        let passes = true;
        try {
          const amount = new Decimal(event.amount || '0');
          if (cond.minAmount && amount.lt(cond.minAmount)) passes = false;
          if (cond.maxAmount && amount.gt(cond.maxAmount)) passes = false;
        } catch {
          passes = false;
        }
        if (!passes) continue;

        // 同规则 + 同单据仅成功处理一次（幂等去重）
        const [dup] = await tx
          .select({ id: automationRun.id })
          .from(automationRun)
          .where(
            and(
              eq(automationRun.tenantId, event.tenantId),
              eq(automationRun.ruleId, rule.id),
              eq(automationRun.entityId, event.entityId),
              inArray(automationRun.status, ['SUCCESS', 'SKIPPED']),
            ),
          )
          .limit(1);
        if (dup) continue;

        let status: 'SUCCESS' | 'FAILED' | 'SKIPPED';
        let message: string;
        try {
          // 单个动作失败时回滚到保存点，外层事务仍可记录失败并继续其他规则。
          ({ status, message } = await tx.transaction((actionTx) => this.executeRule(actionTx, event, rule)));
        } catch (err) {
          status = err instanceof ConflictException ? 'SKIPPED' : 'FAILED';
          message = err instanceof HttpException ? err.message.slice(0, 400) : '执行失败，请检查服务日志';
          if (!(err instanceof HttpException)) console.error('[automation] rule', rule.id, err);
        }

        await tx.insert(automationRun).values({
          tenantId: event.tenantId,
          ruleId: rule.id,
          ruleName: rule.name,
          kind: 'RULE',
          triggerType: event.triggerType,
          entityType: event.entityType,
          entityId: event.entityId,
          entityNo: event.entityNo ?? null,
          actionType: rule.actionType,
          status,
          message: message || null,
        });
        if (status === 'SUCCESS') {
          await tx
            .update(automationRule)
            .set({ runCount: sql`${automationRule.runCount} + 1`, lastRunAt: new Date() })
            .where(and(eq(automationRule.tenantId, event.tenantId), eq(automationRule.id, rule.id)));
        }
        await this.audit.record(tx, {
          tenantId: event.tenantId,
          userId: null,
          action: 'automation.run',
          resourceType: 'automation_rule',
          resourceId: rule.id,
          payload: {
            rule: rule.name,
            trigger: event.triggerType,
            entityNo: event.entityNo ?? null,
            action: rule.actionType,
            status,
          },
        });
      }
    });
  }

  private async executeRule(
    tx: Database,
    event: AutomationEvent,
    rule: typeof automationRule.$inferSelect,
  ): Promise<{ status: 'SUCCESS' | 'SKIPPED'; message: string }> {
    if (rule.actionType === 'NOTIFY') {
      if (!event.ownerId) return { status: 'SKIPPED', message: '无可通知对象（单据无创建人）' };
      await pushNotification(tx, {
        tenantId: event.tenantId,
        userId: event.ownerId,
        type: 'AUTOMATION',
        title: `【自动化】${rule.name}`,
        content: `${event.entityNo ?? event.entityType} 金额 ${event.amount} 触发规则「${rule.name}」${event.detail ? `：${event.detail}` : ''}`,
        link: event.link ?? null,
      });
      return { status: 'SUCCESS', message: '已发送站内通知' };
    }
    if (rule.actionType !== 'AUTO_INVOICE') return { status: 'SKIPPED', message: `未知动作 ${rule.actionType}` };

    const sales = event.triggerType.startsWith('SALES_ORDER');
    const table = sales ? salesOrder : purchaseOrder;
    const [order] = await tx
      .select({ status: table.status, legalEntityId: table.legalEntityId, createdBy: table.createdBy })
      .from(table)
      .where(and(eq(table.tenantId, event.tenantId), eq(table.id, event.entityId)));
    if (!order || !['APPROVED', 'COMPLETED'].includes(order.status)) {
      return { status: 'SKIPPED', message: '订单不存在或状态不允许开票' };
    }
    const actorId = event.ownerId ?? order.createdBy ?? rule.createdBy;
    if (!actorId) return { status: 'SKIPPED', message: '缺少开票人' };
    const invoice = await this.finance.createInvoiceInTx(tx, event.tenantId, actorId, order.legalEntityId, {
      invoiceType: sales ? 'SALES' : 'PURCHASE',
      sourceOrderId: event.entityId,
      invoiceDate: new Date().toISOString().slice(0, 10),
      remark: `自动化规则：${rule.name}`,
    }, {});
    return { status: 'SUCCESS', message: `已自动开具发票 ${invoice.invoiceNo}` };
  }

  // ------------------------------------------------------------------ 再订货点补货

  async listPolicies(tenantId: string) {
    return withTenant(this.database, tenantId, async (tx) => {
      const items = await tx
        .select({
          id: reorderPolicy.id,
          tenantId: reorderPolicy.tenantId,
          warehouseId: reorderPolicy.warehouseId,
          warehouseName: warehouse.warehouseName,
          materialId: reorderPolicy.materialId,
          materialCode: material.materialCode,
          materialName: material.materialName,
          uomCode: material.uomCode,
          supplierId: reorderPolicy.supplierId,
          supplierName: supplier.supplierName,
          minQty: reorderPolicy.minQty,
          maxQty: reorderPolicy.maxQty,
          enabled: reorderPolicy.enabled,
          lastTriggeredAt: reorderPolicy.lastTriggeredAt,
          createdAt: reorderPolicy.createdAt,
        })
        .from(reorderPolicy)
        .leftJoin(warehouse, and(eq(warehouse.id, reorderPolicy.warehouseId), eq(warehouse.tenantId, tenantId)))
        .leftJoin(material, and(eq(material.id, reorderPolicy.materialId), eq(material.tenantId, tenantId)))
        .leftJoin(supplier, and(eq(supplier.id, reorderPolicy.supplierId), eq(supplier.tenantId, tenantId)))
        .where(eq(reorderPolicy.tenantId, tenantId))
        .orderBy(desc(reorderPolicy.createdAt), desc(reorderPolicy.id));
      return { items };
    });
  }

  private async validateRefs(
    tx: Database,
    tenantId: string,
    warehouseId: string,
    materialId?: string,
    supplierId?: string,
  ) {
    const [wh] = await tx
      .select({ status: warehouse.status })
      .from(warehouse)
      .where(and(eq(warehouse.tenantId, tenantId), eq(warehouse.id, warehouseId)))
      .limit(1);
    if (!wh || wh.status !== 'ACTIVE') {
      throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message: t('err.the-warehouse-does-not-exist-or-is-disabled') });
    }
    if (materialId) {
      const [mat] = await tx
        .select({ status: material.status, materialType: material.materialType })
        .from(material)
        .where(and(eq(material.tenantId, tenantId), eq(material.id, materialId)))
        .limit(1);
      if (!mat || mat.status !== 'ACTIVE' || mat.materialType === 'SERVICE') {
        throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message: t('err.the-material-does-not-exist-is-disabled-or-is-') });
      }
    }
    if (supplierId) {
      const [sup] = await tx
        .select({ status: supplier.status })
        .from(supplier)
        .where(and(eq(supplier.tenantId, tenantId), eq(supplier.id, supplierId)))
        .limit(1);
      if (!sup || sup.status !== 'ACTIVE') {
        throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message: t('err.the-supplier-does-not-exist-or-is-disabled') });
      }
    }
  }

  async createPolicy(tenantId: string, actorId: string, input: ReorderPolicyCreateInput, meta: AutomationRequestMeta) {
    return withTenant(this.database, tenantId, async (tx) => {
      await this.validateRefs(tx, tenantId, input.warehouseId, input.materialId, input.supplierId);
      const [row] = await tx
        .insert(reorderPolicy)
        .values({
          tenantId,
          warehouseId: input.warehouseId,
          materialId: input.materialId,
          supplierId: input.supplierId,
          minQty: new Decimal(input.minQty).toFixed(6),
          maxQty: new Decimal(input.maxQty).toFixed(6),
          enabled: input.enabled ?? true,
          createdBy: actorId,
        })
        .returning()
        .catch((error: unknown) => {
          if (isUniqueViolation(error)) {
            throw new ConflictException({ code: ERROR_CODES.CONFLICT_DUPLICATE, message: t('err.a-replenishment-policy-already-exists-for-this') });
          }
          throw error;
        });
      await this.audit.record(tx, {
        tenantId,
        userId: actorId,
        action: 'automation.reorder.create',
        resourceType: 'reorder_policy',
        resourceId: row.id,
        payload: { warehouseId: row.warehouseId, materialId: row.materialId, minQty: row.minQty, maxQty: row.maxQty },
        ...meta,
      });
      return row;
    });
  }

  async updatePolicy(
    tenantId: string,
    actorId: string,
    id: string,
    input: ReorderPolicyUpdateInput,
    meta: AutomationRequestMeta,
  ) {
    return withTenant(this.database, tenantId, async (tx) => {
      const [existing] = await tx
        .select()
        .from(reorderPolicy)
        .where(and(eq(reorderPolicy.tenantId, tenantId), eq(reorderPolicy.id, id)))
        .limit(1);
      if (!existing) throw new NotFoundException({ code: ERROR_CODES.SYSTEM_NOT_FOUND, message: t('err.the-replenishment-policy-does-not-exist') });
      if (input.supplierId !== undefined) {
        await this.validateRefs(tx, tenantId, existing.warehouseId, undefined, input.supplierId);
      }
      const minQty = input.minQty !== undefined ? new Decimal(input.minQty) : new Decimal(existing.minQty);
      const maxQty = input.maxQty !== undefined ? new Decimal(input.maxQty) : new Decimal(existing.maxQty);
      if (maxQty.lte(minQty)) {
        throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message: t('err.the-replenishment-target-must-be-greater-than-') });
      }
      const [row] = await tx
        .update(reorderPolicy)
        .set({
          ...(input.supplierId !== undefined ? { supplierId: input.supplierId } : {}),
          ...(input.minQty !== undefined ? { minQty: minQty.toFixed(6) } : {}),
          ...(input.maxQty !== undefined ? { maxQty: maxQty.toFixed(6) } : {}),
          ...(input.enabled !== undefined ? { enabled: input.enabled } : {}),
          updatedAt: new Date(),
        })
        .where(and(eq(reorderPolicy.tenantId, tenantId), eq(reorderPolicy.id, id)))
        .returning();
      await this.audit.record(tx, {
        tenantId,
        userId: actorId,
        action: 'automation.reorder.update',
        resourceType: 'reorder_policy',
        resourceId: id,
        payload: { minQty: row.minQty, maxQty: row.maxQty, enabled: row.enabled },
        ...meta,
      });
      return row;
    });
  }

  async deletePolicy(tenantId: string, actorId: string, id: string, meta: AutomationRequestMeta) {
    return withTenant(this.database, tenantId, async (tx) => {
      const [row] = await tx
        .delete(reorderPolicy)
        .where(and(eq(reorderPolicy.tenantId, tenantId), eq(reorderPolicy.id, id)))
        .returning();
      if (!row) throw new NotFoundException({ code: ERROR_CODES.SYSTEM_NOT_FOUND, message: t('err.the-replenishment-policy-does-not-exist') });
      await this.audit.record(tx, {
        tenantId,
        userId: actorId,
        action: 'automation.reorder.delete',
        resourceType: 'reorder_policy',
        resourceId: id,
        payload: { materialId: row.materialId },
        ...meta,
      });
      return { ok: true as const };
    });
  }

  /**
   * 再订货点检查：可用量（结存 − 预留）≤ 再订货点时，按「补货至」数量生成采购订单草稿。
   * 若该供应商已有未完结的采购单（草稿 / 审批中 / 已批准）包含同一物料，则跳过避免重复补货。
   */
  async runReplenish(tenantId: string, actorId: string | null, meta: AutomationRequestMeta = {}) {
    return withTenant(this.database, tenantId, async (tx) => this.replenishInTx(tx, tenantId, actorId, meta));
  }

  private async replenishInTx(tx: Database, tenantId: string, actorId: string | null, meta: AutomationRequestMeta) {
    const policies = await tx
      .select()
      .from(reorderPolicy)
      .where(and(eq(reorderPolicy.tenantId, tenantId), eq(reorderPolicy.enabled, true)))
      .orderBy(reorderPolicy.id)
      .for('update');
    let checked = 0;
    let triggered = 0;
    let skipped = 0;
    let failed = 0;
    const today = new Date().toISOString().slice(0, 10);
    for (const policy of policies) {
      checked += 1;
      const [mat] = await tx
        .select()
        .from(material)
        .where(and(eq(material.tenantId, tenantId), eq(material.id, policy.materialId)))
        .limit(1);
      const [sup] = await tx
        .select({ status: supplier.status })
        .from(supplier)
        .where(and(eq(supplier.tenantId, tenantId), eq(supplier.id, policy.supplierId)))
        .limit(1);
      const [wh] = await tx
        .select({ name: warehouse.warehouseName, status: warehouse.status })
        .from(warehouse)
        .where(and(eq(warehouse.tenantId, tenantId), eq(warehouse.id, policy.warehouseId)))
        .limit(1);
      if (
        !mat ||
        !sup ||
        !wh ||
        mat.status !== 'ACTIVE' ||
        sup.status !== 'ACTIVE' ||
        wh.status !== 'ACTIVE' ||
        mat.materialType === 'SERVICE'
      ) {
        skipped += 1;
        continue;
      }
      const [bal] = await tx
        .select({ qty: inventoryBalance.qty, reservedQty: inventoryBalance.reservedQty })
        .from(inventoryBalance)
        .where(
          and(
            eq(inventoryBalance.tenantId, tenantId),
            eq(inventoryBalance.warehouseId, policy.warehouseId),
            eq(inventoryBalance.materialId, policy.materialId),
          ),
        )
        .limit(1);
      const available = new Decimal(bal?.qty ?? '0').minus(new Decimal(bal?.reservedQty ?? '0'));
      if (available.gt(policy.minQty)) {
        skipped += 1;
        continue;
      }
      const [openLine] = await tx
        .select({ id: purchaseOrderLine.id })
        .from(purchaseOrderLine)
        .innerJoin(
          purchaseOrder,
          and(eq(purchaseOrder.id, purchaseOrderLine.orderId), eq(purchaseOrder.tenantId, tenantId)),
        )
        .where(
          and(
            eq(purchaseOrderLine.tenantId, tenantId),
            eq(purchaseOrderLine.materialId, policy.materialId),
            eq(purchaseOrder.supplierId, policy.supplierId),
            inArray(purchaseOrder.status, ['DRAFT', 'PENDING_APPROVAL', 'APPROVED']),
          ),
        )
        .limit(1);
      if (openLine) {
        skipped += 1;
        continue;
      }
      const orderQty = new Decimal(policy.maxQty).minus(available);
      if (orderQty.lte(0)) {
        skipped += 1;
        continue;
      }
      const label = `再订货点补货 · ${wh.name ?? ''}/${mat.materialCode}`.slice(0, 100);
      const run = {
        tenantId, ruleId: policy.id, ruleName: label, kind: 'REPLENISH',
        triggerType: 'REORDER_POINT', actionType: 'CREATE_DRAFT_PO',
      };
      try {
        const creator = policy.createdBy ?? actorId;
        if (!creator) throw new BadRequestException(t('err.the-replenishment-policy-has-no-creator'));
        await tx.transaction(async (draftTx) => {
          const created = await this.purchase.createDraft(draftTx, tenantId, creator, {
            supplierId: policy.supplierId,
            businessDate: today,
            remark: `自动补货：${wh.name} / ${mat.materialName}（再订货点 ${new Decimal(policy.minQty).toFixed()}，补货至 ${new Decimal(policy.maxQty).toFixed()}）`,
            lines: [{
              materialId: policy.materialId,
              quantity: orderQty.toFixed(6),
              unitPrice: mat.standardPrice,
              taxRate: mat.taxRate,
            }],
          }, null, meta);
          await draftTx.update(reorderPolicy)
            .set({ lastTriggeredAt: new Date(), updatedAt: new Date() })
            .where(and(eq(reorderPolicy.tenantId, tenantId), eq(reorderPolicy.id, policy.id)));
          await draftTx.insert(automationRun).values({
            ...run,
            entityType: 'purchase-order',
            entityId: created.id,
            entityNo: created.documentNo,
            status: 'SUCCESS',
            message: `可用 ${available.toFixed()} ≤ 再订货点 ${new Decimal(policy.minQty).toFixed()}，补货 ${orderQty.toFixed()} 已生成采购草稿`,
          });
          await this.audit.record(draftTx, {
            tenantId,
            userId: actorId,
            action: 'automation.replenish.create',
            resourceType: 'purchase_order',
            resourceId: created.id,
            payload: { documentNo: created.documentNo, materialId: policy.materialId, quantity: orderQty.toFixed(6) },
            ...meta,
          });
        });
        triggered += 1;
      } catch (err) {
        if (!(err instanceof HttpException)) console.error('[automation] replenish', policy.id, err);
        await tx.insert(automationRun).values({
          ...run,
          entityType: 'reorder-policy',
          entityId: policy.id,
          status: 'FAILED',
          message: err instanceof HttpException ? err.message.slice(0, 400) : '生成采购草稿失败，请检查服务日志',
        });
        failed += 1;
      }
    }
    return { checked, triggered, skipped, failed };
  }

  async runReplenishAllTenants() {
    const tenants = await this.database.select({ id: tenant.id }).from(tenant);
    const totals = { tenants: tenants.length, checked: 0, triggered: 0, skipped: 0, failed: 0 };
    for (const t of tenants) {
      const result = await this.runReplenish(t.id, null, {});
      totals.checked += result.checked;
      totals.triggered += result.triggered;
      totals.skipped += result.skipped;
      totals.failed += result.failed;
    }
    return totals;
  }
}

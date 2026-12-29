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
  type AutomationActionConfig,
  type AutomationRuleCreateInput,
  type AutomationRuleUpdateInput,
  type ReorderPolicyCreateInput,
  type ReorderPolicyUpdateInput,
} from '@nexus/shared';
import { registerAutomationHandler, type AutomationEvent } from '../../common/automation-bus';
import { nextDocumentNo } from '../../common/document-number';
import { isUniqueViolation } from '../../common/zod';
import type { Database } from '../../db/client';
import {
  aiScheduledTask,
  aiScheduledTaskRun,
  automationDeadLetter,
  automationRule,
  automationRun,
  deliveryOrder,
  deliveryOrderLine,
  financePayment,
  inventoryBalance,
  invoice,
  material,
  purchaseOrder,
  purchaseOrderLine,
  reorderPolicy,
  role,
  salesOrder,
  salesOrderLine,
  supplier,
  tenant,
  userRole,
  userTenantMembership,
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

type RuleRow = typeof automationRule.$inferSelect;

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

  /** 在已有事务内建立局部回滚边界（保存点），避免嵌套 BEGIN 破坏单连接事务。 */
  private withSavepoint<T>(tx: Database, fn: (savepointTx: Database) => Promise<T>): Promise<T> {
    return (tx as unknown as { transaction: (cb: (t: unknown) => Promise<T>) => Promise<T> })
      .transaction((savepointTx) => fn(savepointTx as Database));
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
          actionConfig: (input.actionConfig ?? null) as Record<string, unknown> | null,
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
      this.assertActionTrigger(existing.triggerType, actionType);
      const [row] = await tx
        .update(automationRule)
        .set({
          ...(input.name !== undefined ? { name: input.name } : {}),
          ...(input.conditions !== undefined ? { conditions: input.conditions as Record<string, unknown> } : {}),
          ...(input.actionConfig !== undefined ? { actionConfig: (input.actionConfig ?? null) as Record<string, unknown> | null } : {}),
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

  private assertActionTrigger(triggerType: string, actionType: string) {
    if (actionType === 'AUTO_INVOICE' && !(triggerType.startsWith('SALES_ORDER') || triggerType.startsWith('PURCHASE_ORDER'))) {
      throw new BadRequestException({
        code: ERROR_CODES.VALIDATION_FAILED,
        message: '自动开票仅支持订单类触发（销售/采购订单批准或完成）',
      });
    }
    if (actionType === 'CREATE_DRAFT_DELIVERY' && !triggerType.startsWith('SALES_ORDER')) {
      throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message: '生成发货单草稿仅支持销售订单触发' });
    }
    if (actionType === 'CREATE_DRAFT_PO' && !triggerType.startsWith('PURCHASE_ORDER')) {
      throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message: '生成采购订单草稿仅支持采购订单触发' });
    }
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

  async listRuns(tenantId: string, query: {
    page: number; size: number; kind?: string; status?: string; ruleId?: string; entityNo?: string;
  }) {
    return withTenant(this.database, tenantId, async (tx) => {
      const conditions = [eq(automationRun.tenantId, tenantId)];
      if (query.kind) conditions.push(eq(automationRun.kind, query.kind));
      if (query.status) conditions.push(eq(automationRun.status, query.status));
      if (query.ruleId) conditions.push(eq(automationRun.ruleId, query.ruleId));
      if (query.entityNo) conditions.push(sql`${automationRun.entityNo} ilike ${'%' + query.entityNo.slice(0, 80) + '%'}`);
      const where = and(...conditions);
      const [countRow] = await tx.select({ count: sql<number>`count(*)::int` }).from(automationRun).where(where);
      const items = await tx
        .select()
        .from(automationRun)
        .where(where)
        .orderBy(desc(automationRun.createdAt), desc(automationRun.id))
        .limit(query.size)
        .offset((query.page - 1) * query.size);
      const statsRows = await tx
        .select({ status: automationRun.status, count: sql<number>`count(*)::int` })
        .from(automationRun)
        .where(eq(automationRun.tenantId, tenantId))
        .groupBy(automationRun.status);
      const stats = { SUCCESS: 0, FAILED: 0, SKIPPED: 0 };
      for (const row of statsRows) {
        if (row.status in stats) stats[row.status as keyof typeof stats] = row.count;
      }
      return { items, total: countRow?.count ?? 0, page: query.page, size: query.size, stats };
    });
  }

  /** 将业务事件补全扩展属性（客户/供应商/物料/仓库/状态/部门/发起人），供全量规则条件匹配。 */
  private async enrichEvent(event: AutomationEvent): Promise<AutomationEvent> {
    try {
      return await this.loadEvent(event.tenantId, event.triggerType, event.entityId);
    } catch {
      return event;
    }
  }

  private async loadEvent(tenantId: string, triggerType: string, entityId: string): Promise<AutomationEvent> {
    return withTenant(this.database, tenantId, async (tx) => {
      const salesTrigger = triggerType.startsWith('SALES_ORDER');
      const orderTrigger = salesTrigger || triggerType.startsWith('PURCHASE_ORDER');
      if (orderTrigger) {
        const table = salesTrigger ? salesOrder : purchaseOrder;
        const [order] = await tx.select().from(table)
          .where(and(eq(table.tenantId, tenantId), eq(table.id, entityId))).limit(1);
        if (!order) throw new NotFoundException({ code: ERROR_CODES.SYSTEM_NOT_FOUND, message: '单据不存在' });
        const partyId = salesTrigger ? (order as typeof salesOrder.$inferSelect).customerId : (order as typeof purchaseOrder.$inferSelect).supplierId;
        const lineTable = salesTrigger ? salesOrderLine : purchaseOrderLine;
        const lines = await tx.select({ materialId: lineTable.materialId }).from(lineTable)
          .where(and(eq(lineTable.tenantId, tenantId), eq(lineTable.orderId, entityId))).limit(20);
        const attrs: Record<string, string | null> = {
          partyId, status: order.status, initiatorId: order.createdBy ?? null,
          materialId: lines[0]?.materialId ?? null,
        };
        const [member] = await tx.select({ orgUnitId: userTenantMembership.orgUnitId })
          .from(userTenantMembership)
          .where(and(eq(userTenantMembership.tenantId, tenantId), eq(userTenantMembership.userId, order.createdBy ?? '')))
          .limit(1);
        attrs.orgUnitId = member?.orgUnitId ?? null;
        return {
          tenantId, triggerType: triggerType as AutomationEvent['triggerType'],
          entityType: salesTrigger ? 'sales-order' : 'purchase-order',
          entityId, entityNo: order.documentNo, amount: order.totalAmount,
          ownerId: order.createdBy ?? null, link: salesTrigger ? '/sales/orders' : '/purchase/orders',
          attrs,
        };
      }
      if (triggerType === 'INVOICE_ISSUED') {
        const [row] = await tx.select().from(invoice)
          .where(and(eq(invoice.tenantId, tenantId), eq(invoice.id, entityId))).limit(1);
        if (!row) throw new NotFoundException({ code: ERROR_CODES.SYSTEM_NOT_FOUND, message: '发票不存在' });
        const [order] = await tx.select({ status: salesOrder.status }).from(salesOrder)
          .where(and(eq(salesOrder.tenantId, tenantId), eq(salesOrder.id, row.sourceOrderId))).limit(1);
        return {
          tenantId, triggerType, entityType: 'invoice', entityId, entityNo: row.invoiceNo,
          amount: row.totalAmount, ownerId: row.createdBy ?? null, link: '/finance',
          attrs: { partyId: null, status: row.status, initiatorId: row.createdBy ?? null, orderStatus: order?.status ?? null },
        };
      }
      if (triggerType === 'PAYMENT_REGISTERED') {
        const [row] = await tx.select().from(financePayment)
          .where(and(eq(financePayment.tenantId, tenantId), eq(financePayment.id, entityId))).limit(1);
        if (!row) throw new NotFoundException({ code: ERROR_CODES.SYSTEM_NOT_FOUND, message: '收付款不存在' });
        return {
          tenantId, triggerType, entityType: 'finance_payment',
          entityId, entityNo: row.paymentNo, amount: row.amount,
          ownerId: row.createdBy ?? null, link: '/finance',
          attrs: { status: row.status ?? null, initiatorId: row.createdBy ?? null },
        };
      }
      const [run] = await tx.select().from(aiScheduledTaskRun)
        .where(and(eq(aiScheduledTaskRun.tenantId, tenantId), eq(aiScheduledTaskRun.id, entityId))).limit(1);
      if (!run) throw new NotFoundException({ code: ERROR_CODES.SYSTEM_NOT_FOUND, message: 'AI 定时任务运行记录不存在' });
      const [task] = await tx.select().from(aiScheduledTask)
        .where(and(eq(aiScheduledTask.tenantId, tenantId), eq(aiScheduledTask.id, run.taskId))).limit(1);
      return {
        tenantId, triggerType: 'AI_TASK_SUCCEEDED', entityType: 'ai_scheduled_task_run',
        entityId, entityNo: task?.name ?? 'AI 定时任务', amount: '0',
        ownerId: task?.createdBy ?? null, link: '/automation',
        attrs: { status: run.status, initiatorId: task?.createdBy ?? null },
      };
    });
  }

  /** 试运行：按已保存规则对指定单据求命中与预期动作，不产生写操作与运行日志。 */
  async dryRun(tenantId: string, actorId: string, input: { triggerType: string; entityId: string }, meta: AutomationRequestMeta) {
    const event = await this.loadEvent(tenantId, input.triggerType, input.entityId);
    return withTenant(this.database, tenantId, async (tx) => {
      const rules = await tx.select().from(automationRule)
        .where(and(
          eq(automationRule.tenantId, tenantId),
          eq(automationRule.triggerType, event.triggerType),
          eq(automationRule.enabled, true),
        ))
        .orderBy(automationRule.id);
      const items = rules.map((rule) => {
        const matched = this.matches(rule, event);
        return {
          ruleId: rule.id, ruleName: rule.name, actionType: rule.actionType,
          matched: matched.ok, reason: matched.reason,
        };
      });
      await this.audit.record(tx, {
        tenantId, userId: actorId, action: 'automation.rule.dry_run',
        resourceType: 'automation_rule', resourceId: null,
        payload: { triggerType: event.triggerType, entityNo: event.entityNo, matched: items.filter(i => i.matched).length },
        ...meta,
      });
      return { entityNo: event.entityNo, amount: event.amount, items };
    });
  }

  /** 读取并立即重试失败运行记录（最多 3 次），成功后关闭对应死信。 */
  async retryRuns(tenantId: string, actorId: string, runIds: string[], meta: AutomationRequestMeta) {
    return withTenant(this.database, tenantId, async (tx) => {
      const runs = await tx.select().from(automationRun)
        .where(and(
          eq(automationRun.tenantId, tenantId),
          eq(automationRun.status, 'FAILED'),
          inArray(automationRun.id, runIds),
        ))
        .limit(20);
      let retried = 0;
      let succeeded = 0;
      let failed = 0;
      for (const run of runs) {
        const payload = run.eventPayload as Record<string, unknown> | null;
        if (!payload || !run.ruleId || typeof payload.triggerType !== 'string' || typeof payload.entityId !== 'string') continue;
        const [rule] = await tx.select().from(automationRule)
          .where(and(eq(automationRule.tenantId, tenantId), eq(automationRule.id, run.ruleId))).limit(1);
        if (!rule || !rule.enabled) continue;
        const event = this.eventFromPayload(tenantId, payload);
        const [dedup] = await tx.select({ id: automationRun.id }).from(automationRun)
          .where(and(
            eq(automationRun.tenantId, tenantId), eq(automationRun.ruleId, rule.id),
            eq(automationRun.entityId, event.entityId), eq(automationRun.status, 'SUCCESS'),
          )).limit(1);
        if (dedup) continue;
        let status: 'SUCCESS' | 'FAILED' | 'SKIPPED' = 'FAILED';
        let message = '重试执行失败，请检查服务日志';
        try {
          ({ status, message } = await this.withSavepoint(tx, (actionTx) => this.executeRule(actionTx, event, rule)));
        } catch (err) {
          status = err instanceof ConflictException ? 'SKIPPED' : 'FAILED';
          message = err instanceof HttpException ? err.message.slice(0, 400) : message;
          if (!(err instanceof HttpException)) console.error('[automation] retry', run.id, err);
        }
        await tx.insert(automationRun).values({
          tenantId, ruleId: rule.id, ruleName: rule.name, kind: 'RULE',
          triggerType: event.triggerType, entityType: event.entityType,
          entityId: event.entityId, entityNo: event.entityNo, actionType: rule.actionType,
          status, message, retryCount: run.retryCount + 1, attemptNo: run.attemptNo + 1,
          eventPayload: payload as Record<string, unknown>,
        });
        if (status === 'SUCCESS') {
          await tx.update(automationRule)
            .set({ runCount: sql`${automationRule.runCount} + 1`, lastRunAt: new Date() })
            .where(and(eq(automationRule.tenantId, tenantId), eq(automationRule.id, rule.id)));
          await tx.update(automationDeadLetter)
            .set({ status: 'RESOLVED', updatedAt: new Date() })
            .where(and(eq(automationDeadLetter.tenantId, tenantId), eq(automationDeadLetter.runId, run.id)));
          succeeded += 1;
        } else failed += 1;
        retried += 1;
      }
      await this.audit.record(tx, {
        tenantId, userId: actorId, action: 'automation.run.retry',
        resourceType: 'automation_run', resourceId: null,
        payload: { requested: runIds.length, retried, succeeded, failed }, ...meta,
      });
      return { retried, succeeded, failed };
    });
  }

  async listDeadLetters(tenantId: string, status = 'OPEN') {
    return withTenant(this.database, tenantId, async (tx) => ({
      items: await tx.select().from(automationDeadLetter)
        .where(and(eq(automationDeadLetter.tenantId, tenantId), eq(automationDeadLetter.status, status)))
        .orderBy(desc(automationDeadLetter.createdAt)).limit(50),
    }));
  }

  // ------------------------------------------------------------------ 事件处理

  /**
   * 处理一个业务事件：匹配启用的规则 → 条件过滤 → 去重 → 执行动作 → 写运行日志。
   * 运行在独立租户事务中（业务事务已提交后由事件总线调用）。
   */
  async processEvent(rawEvent: AutomationEvent): Promise<void> {
    const event = await this.enrichEvent(rawEvent);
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
        const matched = this.matches(rule, event);
        if (!matched.ok) continue;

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
          ({ status, message } = await this.withSavepoint(tx, (actionTx) => this.executeRule(actionTx, event, rule)));
        } catch (err) {
          status = err instanceof ConflictException ? 'SKIPPED' : 'FAILED';
          message = err instanceof HttpException ? err.message.slice(0, 400) : '执行失败，请检查服务日志';
          if (!(err instanceof HttpException)) console.error('[automation] rule', rule.id, err);
        }

        const [run] = await tx.insert(automationRun).values({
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
          eventPayload: this.payloadOf(event),
        }).returning({ id: automationRun.id });

        if (status === 'FAILED') {
          await this.onFailure(tx, event, rule, run.id, message);
        }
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

  private matches(rule: RuleRow, event: AutomationEvent): { ok: boolean; reason: string } {
    const cond = (rule.conditions ?? {}) as {
      minAmount?: string; maxAmount?: string; partyId?: string; warehouseId?: string;
      materialId?: string; status?: string; orgUnitId?: string; initiatorId?: string;
    };
    let amount: Decimal;
    try {
      amount = new Decimal(event.amount || '0');
    } catch {
      return { ok: false, reason: '事件金额非法' };
    }
    if (cond.minAmount && amount.lt(cond.minAmount)) return { ok: false, reason: '金额低于下限' };
    if (cond.maxAmount && amount.gt(cond.maxAmount)) return { ok: false, reason: '金额高于上限' };
    const attrs = event.attrs ?? {};
    const checks: [string | undefined, string | null | undefined, string][] = [
      [cond.partyId, attrs.partyId ?? null, '客户/供应商不匹配'],
      [cond.warehouseId, attrs.warehouseId ?? null, '仓库不匹配'],
      [cond.materialId, attrs.materialId ?? null, '物料不匹配'],
      [cond.status, attrs.status ?? null, '单据状态不匹配'],
      [cond.orgUnitId, attrs.orgUnitId ?? null, '发起部门不匹配'],
      [cond.initiatorId, attrs.initiatorId ?? event.ownerId ?? null, '发起人不匹配'],
    ];
    for (const [expected, actual, reason] of checks) {
      if (expected && expected !== actual) return { ok: false, reason };
    }
    return { ok: true, reason: '命中' };
  }

  private payloadOf(event: Omit<AutomationEvent, 'triggerType'> & { triggerType: string }) {
    return {
      triggerType: event.triggerType, entityType: event.entityType, entityId: event.entityId,
      entityNo: event.entityNo ?? null, amount: event.amount, ownerId: event.ownerId ?? null,
      link: event.link ?? null, detail: event.detail ?? null, attrs: event.attrs ?? {},
    };
  }

  private eventFromPayload(tenantId: string, payload: Record<string, unknown>): AutomationEvent {
    return {
      tenantId,
      triggerType: payload.triggerType as AutomationEvent['triggerType'],
      entityType: String(payload.entityType ?? ''),
      entityId: String(payload.entityId),
      entityNo: payload.entityNo ? String(payload.entityNo) : null,
      amount: String(payload.amount ?? '0'),
      ownerId: payload.ownerId ? String(payload.ownerId) : null,
      link: payload.link ? String(payload.link) : null,
      detail: payload.detail ? String(payload.detail) : null,
      attrs: (payload.attrs ?? {}) as Record<string, string | null>,
    };
  }

  private async onFailure(
    tx: Database, event: AutomationEvent, rule: { id: string; name: string; actionType: string },
    runId: string, message: string,
  ): Promise<void> {
    await tx.insert(automationDeadLetter).values({
      tenantId: event.tenantId, ruleId: rule.id, ruleName: rule.name, runId,
      triggerType: event.triggerType, entityType: event.entityType,
      entityId: event.entityId, entityNo: event.entityNo ?? null,
      actionType: rule.actionType, eventPayload: this.payloadOf(event),
      error: message.slice(0, 500), attempts: 1, status: 'OPEN',
    });
    const admins = await tx
      .select({ userId: userRole.userId })
      .from(userRole)
      .innerJoin(role, and(eq(role.id, userRole.roleId), eq(role.tenantId, event.tenantId)))
      .where(eq(role.roleCode, 'ADMIN'))
      .limit(5);
    for (const admin of admins) {
      await pushNotification(tx, {
        tenantId: event.tenantId,
        userId: admin.userId,
        type: 'AUTOMATION_FAILURE',
        title: `【自动化告警】规则「${rule.name}」执行失败`,
        content: `${event.entityNo ?? event.entityType}：${message.slice(0, 300)}，可在自动化中心重试`,
        link: '/automation',
      });
    }
  }

  private async notifyTargets(
    tx: Database, event: AutomationEvent, rule: RuleRow,
    config: AutomationActionConfig, title: string, content: string,
  ): Promise<number> {
    let userIds: string[] = [];
    if (config.userId) {
      userIds = [config.userId];
    } else if (config.roleId || config.orgUnitId) {
      const conditions = [eq(userTenantMembership.tenantId, event.tenantId), eq(userTenantMembership.membershipStatus, 'ACTIVE')];
      if (config.orgUnitId) conditions.push(eq(userTenantMembership.orgUnitId, config.orgUnitId));
      const members = await tx.select({ userId: userTenantMembership.userId }).from(userTenantMembership).where(and(...conditions));
      let eligible = new Set(members.map(m => m.userId));
      if (config.roleId) {
        const assigned = await tx.select({ userId: userRole.userId }).from(userRole)
          .where(and(eq(userRole.tenantId, event.tenantId), eq(userRole.roleId, config.roleId)));
        eligible = new Set(assigned.map(a => a.userId).filter(id => eligible.has(id)));
      }
      userIds = [...eligible].slice(0, 100);
    } else if (event.ownerId) {
      userIds = [event.ownerId];
    }
    if (!userIds.length) return 0;
    const type = rule.actionType === 'CREATE_TODO' ? 'AUTOMATION_TODO' : 'AUTOMATION';
    for (const userId of userIds) {
      await pushNotification(tx, {
        tenantId: event.tenantId, userId, type,
        title, content, link: event.link ?? null,
      });
    }
    return userIds.length;
  }

  private async executeRule(
    tx: Database,
    event: AutomationEvent,
    rule: typeof automationRule.$inferSelect,
  ): Promise<{ status: 'SUCCESS' | 'SKIPPED'; message: string }> {
    const config = (rule.actionConfig ?? {}) as AutomationActionConfig;
    if (rule.actionType === 'NOTIFY' || rule.actionType === 'CREATE_TODO') {
      const title = config.title?.trim() || `【自动化${rule.actionType === 'CREATE_TODO' ? '待办' : ''}】${rule.name}`;
      const content = config.content?.trim() || `${event.entityNo ?? event.entityType} 金额 ${event.amount} 触发规则「${rule.name}」${event.detail ? `：${event.detail}` : ''}`;
      const count = await this.notifyTargets(tx, event, rule, config, title, content);
      if (!count) return { status: 'SKIPPED', message: '无可通知对象（请检查规则接收人或单据创建人）' };
      return { status: 'SUCCESS', message: `已发送${rule.actionType === 'CREATE_TODO' ? '待办提醒' : '站内通知'} ${count} 条` };
    }
    if (rule.actionType === 'CREATE_DRAFT_PO') {
      if (!event.triggerType.startsWith('PURCHASE_ORDER')) return { status: 'SKIPPED', message: '仅支持采购订单触发' };
      const [order] = await tx.select().from(purchaseOrder)
        .where(and(eq(purchaseOrder.tenantId, event.tenantId), eq(purchaseOrder.id, event.entityId))).limit(1);
      if (!order) return { status: 'SKIPPED', message: '采购订单不存在' };
      const lines = await tx.select().from(purchaseOrderLine)
        .where(and(eq(purchaseOrderLine.tenantId, event.tenantId), eq(purchaseOrderLine.orderId, event.entityId)));
      const supplierId = config.supplierId ?? order.supplierId;
      const [sup] = await tx.select({ status: supplier.status }).from(supplier)
        .where(and(eq(supplier.tenantId, event.tenantId), eq(supplier.id, supplierId))).limit(1);
      if (!sup || sup.status !== 'ACTIVE') {
        throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message: '下游采购供应商不存在或已停用' });
      }
      const creator = event.ownerId ?? order.createdBy ?? rule.createdBy;
      if (!creator) return { status: 'SKIPPED', message: '缺少单据创建人' };
      const [existing] = await tx.select({ id: purchaseOrder.id }).from(purchaseOrder)
        .where(and(eq(purchaseOrder.tenantId, event.tenantId), eq(purchaseOrder.remark, `自动化规则：${rule.name} · ${order.documentNo}`)))
        .limit(1);
      if (existing) return { status: 'SKIPPED', message: '已生成下游采购草稿，跳过重复创建' };
      const created = await this.purchase.createDraft(tx, event.tenantId, creator, {
        supplierId,
        businessDate: new Date().toISOString().slice(0, 10),
        remark: `自动化规则：${rule.name} · ${order.documentNo}`.slice(0, 500),
        lines: lines.map(l => ({
          materialId: l.materialId, quantity: l.quantity, unitPrice: l.unitPrice, taxRate: l.taxRate,
        })),
      }, order.legalEntityId, {});
      return { status: 'SUCCESS', message: `已生成采购订单草稿 ${created.documentNo}` };
    }
    if (rule.actionType === 'CREATE_DRAFT_DELIVERY') {
      if (!event.triggerType.startsWith('SALES_ORDER')) return { status: 'SKIPPED', message: '仅支持销售订单触发' };
      const [order] = await tx.select().from(salesOrder)
        .where(and(eq(salesOrder.tenantId, event.tenantId), eq(salesOrder.id, event.entityId))).limit(1);
      if (!order || !['APPROVED', 'COMPLETED'].includes(order.status)) {
        return { status: 'SKIPPED', message: '销售订单不存在或状态不允许发货' };
      }
      const warehouseId = config.warehouseId;
      if (!warehouseId) return { status: 'SKIPPED', message: '请在动作配置中指定发货仓库' };
      const [wh] = await tx.select({ status: warehouse.status }).from(warehouse)
        .where(and(eq(warehouse.tenantId, event.tenantId), eq(warehouse.id, warehouseId))).limit(1);
      if (!wh || wh.status !== 'ACTIVE') return { status: 'SKIPPED', message: '发货仓库不存在或已停用' };
      const [existing] = await tx.select({ id: deliveryOrder.id }).from(deliveryOrder)
        .where(and(eq(deliveryOrder.tenantId, event.tenantId), eq(deliveryOrder.remark, `自动化规则：${rule.name} · ${order.documentNo}`)))
        .limit(1);
      if (existing) return { status: 'SKIPPED', message: '已生成发货单草稿，跳过重复创建' };
      const lines = await tx.select().from(salesOrderLine)
        .where(and(eq(salesOrderLine.tenantId, event.tenantId), eq(salesOrderLine.orderId, event.entityId)));
      if (!lines.length) return { status: 'SKIPPED', message: '销售订单无明细行' };
      const today = new Date().toISOString().slice(0, 10);
      const documentNo = await nextDocumentNo(tx, event.tenantId, 'DELIVERY_ORDER', 'DO');
      const [delivery] = await tx.insert(deliveryOrder).values({
        tenantId: event.tenantId, legalEntityId: order.legalEntityId, documentNo,
        salesOrderId: order.id, warehouseId, deliveryDate: today,
        remark: `自动化规则：${rule.name} · ${order.documentNo}`.slice(0, 500),
        createdBy: event.ownerId ?? order.createdBy ?? rule.createdBy ?? null,
      }).returning();
      let seq = 0;
      for (const line of lines) {
        seq += 1;
        await tx.insert(deliveryOrderLine).values({
          tenantId: event.tenantId, deliveryOrderId: delivery.id, lineNo: seq,
          salesOrderLineId: line.id, materialId: line.materialId, quantity: line.quantity,
        });
      }
      return { status: 'SUCCESS', message: `已生成发货单草稿 ${documentNo}（仓库待确认）` };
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
      const minQty = new Decimal(input.minQty ?? existing.minQty);
      const maxQty = new Decimal(input.maxQty ?? existing.maxQty);
      if (input.minQty || input.maxQty) await this.validateRefs(tx, tenantId, existing.warehouseId, undefined, input.supplierId);
      if (input.supplierId) await this.validateRefs(tx, tenantId, existing.warehouseId, undefined, input.supplierId);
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
        await this.withSavepoint(tx, async (draftTx) => {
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
        const [runRow] = await tx.insert(automationRun).values({
          ...run,
          entityType: 'reorder-policy',
          entityId: policy.id,
          status: 'FAILED',
          message: err instanceof HttpException ? err.message.slice(0, 400) : '生成采购草稿失败，请检查服务日志',
        }).returning({ id: automationRun.id });
        await this.onFailure(tx, {
          tenantId, triggerType: 'SALES_ORDER_APPROVED', entityType: 'reorder-policy',
          entityId: policy.id, amount: '0', ownerId: actorId,
        }, { id: policy.id, name: label, actionType: 'CREATE_DRAFT_PO' },
        runRow.id, err instanceof HttpException ? err.message.slice(0, 400) : '生成采购草稿失败');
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

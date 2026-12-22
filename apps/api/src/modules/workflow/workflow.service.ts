import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { and, asc, desc, eq, gt, ilike, inArray, isNull, lte, or, sql } from 'drizzle-orm';
import { Decimal } from 'decimal.js';
import type {
  WorkflowCondition,
  WorkflowDefinitionCreateInput,
  WorkflowDefinitionUpdateInput,
  WorkflowDelegationCreateInput,
  WorkflowInstanceSubmitInput,
  WorkflowNode,
  WorkflowTaskActionInput,
  WorkflowBatchItem,
  WorkflowInstanceWithdrawInput,
} from '@nexus/shared';
import { ERROR_CODES, PERMISSIONS, workflowNodesSchema } from '@nexus/shared';
import type { PageQuery } from '../../common/pagination';
import { isUniqueViolation, parseOrThrow } from '../../common/zod';
import type { Database } from '../../db/client';
import {
  expenseClaim,
  permission,
  purchaseOrder,
  role,
  rolePermission,
  salesOrder,
  tenant,
  userAccount,
  userRole,
  userTenantMembership,
  workflowCcRecord,
  workflowDefinition,
  workflowDefinitionVersion,
  workflowDelegation,
  workflowInstance,
  workflowTask,
  workflowTaskAction,
  workflowVariable,
} from '../../db/schema';
import { withTenant } from '../../db/tenant-tx';
import { emitAutomationEvent } from '../../common/automation-bus';
import { statusLabel } from '../../common/change-log-labels';
import { AuditService } from '../platform/audit.service';
import { ChangeLogService } from '../platform/change-log.service';
import { pushNotification } from '../platform/notification-sink';
import { DATABASE } from '../platform/database.token';
import { t } from '../../common/i18n';

export interface WorkflowRequestMeta {
  requestId?: string | null;
  clientIp?: string | null;
}

export type WorkflowInstanceQuery = PageQuery & { status?: string };
export type WorkflowTaskQuery = PageQuery & { status?: string };

type Instance = typeof workflowInstance.$inferSelect;
type LockedOrder = { tenantId: string; id: string; documentNo: string; totalAmount: string } & (
  | { businessType: 'SALES_ORDER'; customerId: string; customerName: string | null }
  | { businessType: 'PURCHASE_ORDER'; supplierId: string; supplierName: string | null }
);

const taskInstanceJoin = and(
  eq(workflowTask.instanceId, workflowInstance.id),
  eq(workflowTask.tenantId, workflowInstance.tenantId),
);
const initiatorJoin = and(
  eq(workflowInstance.initiatorId, userTenantMembership.userId),
  eq(workflowInstance.tenantId, userTenantMembership.tenantId),
);

function invalid(message: string): never {
  throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message });
}

function conflict(): never {
  throw new ConflictException({ code: ERROR_CODES.CONFLICT_IDEMPOTENCY, message: t('err.the-document-link-or-approval-status-has-chang') });
}

function orderPermission(businessType: string) {
  if (businessType === 'SALES_ORDER') return PERMISSIONS.SALES_ORDER_APPROVE;
  if (businessType === 'PURCHASE_ORDER') return PERMISSIONS.PURCHASE_ORDER_APPROVE;
  return null;
}

function checkedNodes(input: WorkflowNode[]): WorkflowNode[] {
  return parseOrThrow(workflowNodesSchema, input).map((node) => {
    const assigneeIds = node.assigneeIds.map((id) => id.toLowerCase());
    if (new Set(assigneeIds).size !== assigneeIds.length) invalid('节点处理人不能重复');
    return { ...node, assigneeIds };
  });
}

function asDecimal(value: unknown) {
  if (typeof value === 'number' && Number.isFinite(value)) return new Decimal(value);
  if (typeof value === 'string' && /^-?\d+(?:\.\d+)?$/.test(value)) return new Decimal(value);
  invalid('审批条件需要有效的十进制数值');
}

function conditionPasses(condition: WorkflowCondition | undefined, variables: Record<string, unknown>): boolean {
  if (!condition) return true;
  const { field, op, value } = condition;
  const actual = variables[field];
  if (!Object.hasOwn(variables, field) || actual == null) return false;
  const equal = (expected: unknown) => field === 'amount'
    ? asDecimal(actual).eq(asDecimal(expected))
    : String(actual) === String(expected);
  switch (op) {
    case 'eq': return equal(value);
    case 'ne': return !equal(value);
    case 'gt': return asDecimal(actual).gt(asDecimal(value));
    case 'gte': return asDecimal(actual).gte(asDecimal(value));
    case 'lt': return asDecimal(actual).lt(asDecimal(value));
    case 'lte': return asDecimal(actual).lte(asDecimal(value));
    case 'in': return Array.isArray(value) && value.some(equal);
    case 'contains': return String(actual).includes(String(value));
  }
}

@Injectable()
export class WorkflowService {
  constructor(
    @Inject(DATABASE) private readonly database: Database,
    private readonly audit: AuditService,
    private readonly changeLog?: ChangeLogService,
  ) {}

  // ---------------------------------------------------------------- definitions

  async listDefinitions(tenantId: string, query: PageQuery) {
    return withTenant(this.database, tenantId, async (tx) => {
      const where = and(
        eq(workflowDefinition.tenantId, tenantId),
        query.keyword ? or(
          ilike(workflowDefinition.definitionCode, `%${query.keyword}%`),
          ilike(workflowDefinition.definitionName, `%${query.keyword}%`),
        ) : undefined,
      );
      const [countRow] = await tx.select({ count: sql<number>`count(*)::int` }).from(workflowDefinition).where(where);
      const items = await tx
        .select()
        .from(workflowDefinition)
        .where(where)
        .orderBy(desc(workflowDefinition.createdAt), desc(workflowDefinition.id))
        .limit(query.size)
        .offset((query.page - 1) * query.size);

      const ids = items.map((d) => d.id);
      const versions = ids.length
        ? await tx
            .select({
              definitionId: workflowDefinitionVersion.definitionId,
              versionNo: workflowDefinitionVersion.versionNo,
              status: workflowDefinitionVersion.status,
            })
            .from(workflowDefinitionVersion)
            .where(and(eq(workflowDefinitionVersion.tenantId, tenantId), inArray(workflowDefinitionVersion.definitionId, ids)))
            .orderBy(desc(workflowDefinitionVersion.versionNo))
        : [];
      const enriched = items.map((d) => {
        const vs = versions.filter((v) => v.definitionId === d.id);
        const latest = vs[0];
        const published = vs.find((v) => v.status === 'PUBLISHED');
        return {
          ...d,
          latestVersionNo: latest?.versionNo ?? null,
          latestVersionStatus: latest?.status ?? null,
          publishedVersionNo: published?.versionNo ?? null,
        };
      });
      return { items: enriched, total: countRow?.count ?? 0, page: query.page, size: query.size };
    });
  }

  private async definition(tx: Database, tenantId: string, id: string, lock?: 'share' | 'update') {
    const query = tx.select().from(workflowDefinition)
      .where(and(eq(workflowDefinition.tenantId, tenantId), eq(workflowDefinition.id, id)));
    const [def] = await (lock ? query.for(lock) : query);
    if (!def) throw new NotFoundException({ code: ERROR_CODES.SYSTEM_NOT_FOUND, message: t('err.the-workflow-definition-does-not-exist') });
    return def;
  }

  private versions(tx: Database, tenantId: string, id: string) {
    return tx.select().from(workflowDefinitionVersion)
      .where(and(eq(workflowDefinitionVersion.tenantId, tenantId), eq(workflowDefinitionVersion.definitionId, id)))
      .orderBy(desc(workflowDefinitionVersion.versionNo));
  }

  async getDefinitionDetail(tenantId: string, id: string) {
    return withTenant(this.database, tenantId, async (tx) => {
      const def = await this.definition(tx, tenantId, id);
      return { ...def, versions: await this.versions(tx, tenantId, id) };
    });
  }

  async createDefinition(
    tenantId: string,
    actorId: string,
    input: WorkflowDefinitionCreateInput,
    meta: WorkflowRequestMeta,
  ) {
    try {
      return await withTenant(this.database, tenantId, async (tx) => {
        const nodes = checkedNodes(input.nodes);
        await this.requireMembers(tx, tenantId, actorId, nodes);
        const [def] = await tx
          .insert(workflowDefinition)
          .values({
            tenantId,
            definitionCode: input.definitionCode,
            definitionName: input.definitionName,
            businessType: input.businessType,
            description: input.description ?? null,
            status: 'DRAFT',
            createdBy: actorId,
          })
          .returning();
        const [ver] = await tx
          .insert(workflowDefinitionVersion)
          .values({ tenantId, definitionId: def.id, versionNo: 1, nodes, status: 'DRAFT', createdBy: actorId })
          .returning();
        await this.audit.record(tx, {
          tenantId,
          userId: actorId,
          action: 'workflow.definition.create',
          resourceType: 'workflow_definition',
          resourceId: def.id,
          payload: { definitionCode: def.definitionCode, definitionName: def.definitionName },
          ...meta,
        });
        return { ...def, versions: [ver] };
      });
    } catch (err) {
      if (isUniqueViolation(err)) {
        throw new ConflictException({ code: ERROR_CODES.CONFLICT_DUPLICATE, message: t('err.the-workflow-code-already-exists') });
      }
      throw err;
    }
  }

  async updateDefinition(
    tenantId: string,
    actorId: string,
    id: string,
    input: WorkflowDefinitionUpdateInput,
    meta: WorkflowRequestMeta,
  ) {
    return withTenant(this.database, tenantId, async (tx) => {
      await this.definition(tx, tenantId, id, 'update');
      const nodes = input.nodes ? checkedNodes(input.nodes) : undefined;
      await this.requireMembers(tx, tenantId, actorId, nodes);
      const patch: Partial<typeof workflowDefinition.$inferInsert> = { updatedAt: new Date() };
      if (input.definitionName !== undefined) patch.definitionName = input.definitionName;
      if (input.description !== undefined) patch.description = input.description;
      const [updated] = await tx.update(workflowDefinition).set(patch)
        .where(and(eq(workflowDefinition.tenantId, tenantId), eq(workflowDefinition.id, id)))
        .returning();
      if (nodes) {
        const [latest] = await this.versions(tx, tenantId, id).limit(1);
        await tx.insert(workflowDefinitionVersion).values({
          tenantId,
          definitionId: id,
          versionNo: (latest?.versionNo ?? 0) + 1,
          nodes,
          status: 'DRAFT',
          createdBy: actorId,
        });
      }
      await this.audit.record(tx, {
        tenantId,
        userId: actorId,
        action: 'workflow.definition.update',
        resourceType: 'workflow_definition',
        resourceId: id,
        payload: { definitionName: input.definitionName ?? null, nodesChanged: Boolean(nodes) },
        ...meta,
      });
      return { ...updated, versions: await this.versions(tx, tenantId, id) };
    });
  }

  async publishDefinition(tenantId: string, actorId: string, id: string, meta: WorkflowRequestMeta) {
    return withTenant(this.database, tenantId, async (tx) => {
      await this.definition(tx, tenantId, id, 'update');
      const [draft] = await this.versions(tx, tenantId, id).limit(1);
      if (draft?.status !== 'DRAFT') invalid('没有可发布的草稿版本');
      await this.requireMembers(tx, tenantId, actorId, checkedNodes(draft.nodes));
      const scope = and(eq(workflowDefinitionVersion.tenantId, tenantId), eq(workflowDefinitionVersion.definitionId, id));
      await tx.update(workflowDefinitionVersion).set({ status: 'ARCHIVED' })
        .where(and(scope, eq(workflowDefinitionVersion.status, 'PUBLISHED')));
      const [published] = await tx.update(workflowDefinitionVersion)
        .set({ status: 'PUBLISHED', publishedAt: new Date() })
        .where(and(scope, eq(workflowDefinitionVersion.id, draft.id), eq(workflowDefinitionVersion.status, 'DRAFT')))
        .returning();
      if (!published) conflict();
      const [updated] = await tx.update(workflowDefinition)
        .set({ status: 'ACTIVE', updatedAt: new Date() })
        .where(and(eq(workflowDefinition.tenantId, tenantId), eq(workflowDefinition.id, id)))
        .returning();
      await this.audit.record(tx, {
        tenantId,
        userId: actorId,
        action: 'workflow.definition.publish',
        resourceType: 'workflow_definition',
        resourceId: id,
        payload: { versionNo: published.versionNo },
        ...meta,
      });
      return { ...updated, version: published };
    });
  }

  // ---------------------------------------------------------------- instances

  async submitInstance(
    tenantId: string,
    initiatorId: string,
    input: WorkflowInstanceSubmitInput,
    meta: WorkflowRequestMeta = {},
  ) {
    return withTenant(this.database, tenantId, async (tx) => {
      const def = await this.definition(tx, tenantId, input.definitionId, 'share');
      // 必须以库中定义为准，不接受请求体或 variables 声明的业务类型、内部提交标记。
      const normalizedType = def.businessType.trim().toUpperCase();
      if (orderPermission(normalizedType) || normalizedType === 'EXPENSE_CLAIM') {
        throw new ForbiddenException({ code: ERROR_CODES.PERM_DENIED, message: t('err.submit-the-approval-from-the-corresponding-bus') });
      }
      const id = await this.startInstance(tx, def, initiatorId, input, meta);
      return this.loadDetail(tx, tenantId, id);
    });
  }

  /** 仅供订单服务在持有订单行锁的事务内调用。流程类型、关联、金额均来自服务端。 */
  async submitOrderInTx(tx: Database, actorId: string, order: LockedOrder, meta: WorkflowRequestMeta) {
    const [def] = await tx.select().from(workflowDefinition)
      .where(and(
        eq(workflowDefinition.tenantId, order.tenantId),
        eq(workflowDefinition.businessType, order.businessType),
        eq(workflowDefinition.status, 'ACTIVE'),
      ))
      .orderBy(desc(workflowDefinition.createdAt), desc(workflowDefinition.id))
      .limit(1)
      .for('share');
    if (!def) invalid(`请先在审批中心配置并发布业务类型为 ${order.businessType} 的审批流程`);
    const sales = order.businessType === 'SALES_ORDER';
    const title = sales
      ? `销售订单 ${order.documentNo} - ${order.customerName ?? ''}`
      : `采购订单 ${order.documentNo} - ${order.supplierName ?? ''}`;
    return this.startInstance(tx, def, actorId, {
      title: Array.from(title).slice(0, 200).join(''),
      businessId: order.id,
      businessNo: order.documentNo,
      variables: sales
        ? { amount: order.totalAmount, customerId: order.customerId }
        : { amount: order.totalAmount, supplierId: order.supplierId },
    }, meta);
  }

  /** 仅供费用报销服务在持有报销单行锁的事务内调用。 */
  async submitExpenseInTx(
    tx: Database,
    tenantId: string,
    actorId: string,
    claim: { id: string; documentNo: string; totalAmount: string },
    meta: WorkflowRequestMeta = {},
  ) {
    const [def] = await tx
      .select()
      .from(workflowDefinition)
      .where(
        and(
          eq(workflowDefinition.tenantId, tenantId),
          eq(workflowDefinition.businessType, 'EXPENSE_CLAIM'),
          eq(workflowDefinition.status, 'ACTIVE'),
        ),
      )
      .orderBy(desc(workflowDefinition.createdAt), desc(workflowDefinition.id))
      .limit(1)
      .for('share');
    if (!def) invalid('请先在审批中心配置并发布业务类型为 EXPENSE_CLAIM 的审批流程');
    return this.startInstance(
      tx,
      def,
      actorId,
      {
        title: Array.from(`费用报销 ${claim.documentNo}`).slice(0, 200).join(''),
        businessId: claim.id,
        businessNo: claim.documentNo,
        variables: { amount: claim.totalAmount },
      },
      meta,
    );
  }

  private async startInstance(
    tx: Database,
    def: typeof workflowDefinition.$inferSelect,
    initiatorId: string,
    input: Omit<WorkflowInstanceSubmitInput, 'definitionId'>,
    meta: WorkflowRequestMeta,
  ) {
    const { tenantId } = def;
    if (def.status !== 'ACTIVE') invalid('流程定义未启用，无法提交');
    const [version] = await tx.select().from(workflowDefinitionVersion)
      .where(and(
        eq(workflowDefinitionVersion.tenantId, tenantId),
        eq(workflowDefinitionVersion.definitionId, def.id),
        eq(workflowDefinitionVersion.status, 'PUBLISHED'),
      ))
      .orderBy(desc(workflowDefinitionVersion.versionNo))
      .limit(1);
    if (!version) invalid('流程定义没有已发布版本');
    const nodes = checkedNodes(version.nodes);
    await this.requireMembers(tx, tenantId, initiatorId, nodes);
    const variables = input.variables ?? {};
    const [instance] = await tx.insert(workflowInstance).values({
      tenantId,
      definitionId: def.id,
      definitionVersionId: version.id,
      businessType: def.businessType,
      businessId: input.businessId ?? null,
      businessNo: input.businessNo ?? null,
      title: input.title,
      initiatorId,
      status: 'RUNNING',
      variables,
    }).returning();
    const entries = Object.entries(variables);
    if (entries.length) {
      await tx.insert(workflowVariable).values(
        entries.map(([name, valueJson]) => ({ tenantId, instanceId: instance.id, name, valueJson })),
      );
    }
    await tx.insert(workflowTaskAction).values({ tenantId, instanceId: instance.id, actorId: initiatorId, action: 'SUBMIT' });
    await this.advance(tx, instance, nodes, initiatorId);
    await this.audit.record(tx, {
      tenantId,
      userId: initiatorId,
      action: 'workflow.instance.submit',
      resourceType: 'workflow_instance',
      resourceId: instance.id,
      payload: { definitionId: def.id, title: input.title, businessType: def.businessType },
      ...meta,
    });
    return instance.id;
  }

  async withdrawInstance(
    tenantId: string,
    actorId: string,
    instanceId: string,
    input: WorkflowInstanceWithdrawInput,
    meta: WorkflowRequestMeta,
  ) {
    return withTenant(this.database, tenantId, async (tx) => {
      const instance = await this.lockRunningInstance(tx, tenantId, instanceId);
      if (instance.initiatorId !== actorId) {
        throw new ForbiddenException({ code: ERROR_CODES.PERM_DENIED, message: t('err.only-the-initiator-can-withdraw') });
      }
      await this.requireMembers(tx, tenantId, actorId);
      await this.finish(tx, instance, 'WITHDRAWN', actorId);
      await tx.insert(workflowTaskAction).values({
        tenantId, instanceId, actorId, action: 'WITHDRAW', comment: input.comment ?? null,
      });
      await this.audit.record(tx, {
        tenantId,
        userId: actorId,
        action: 'workflow.instance.withdraw',
        resourceType: 'workflow_instance',
        resourceId: instanceId,
        payload: { comment: input.comment ?? null },
        ...meta,
      });
      return this.loadDetail(tx, tenantId, instanceId);
    });
  }

  async listMyInstances(tenantId: string, userId: string, query: WorkflowInstanceQuery) {
    return this.queryInstances(tenantId, query, userId);
  }

  async listInstances(tenantId: string, query: WorkflowInstanceQuery) {
    return this.queryInstances(tenantId, query);
  }

  async getInstanceDetail(tenantId: string, instanceId: string, actor: { userId: string; permissions: string[] }) {
    return withTenant(this.database, tenantId, async (tx) => {
      const detail = await this.loadDetail(tx, tenantId, instanceId);
      const delegatorIds = await this.activeDelegatorIds(tx, tenantId, actor.userId);
      const allowed =
        detail.instance.initiatorId === actor.userId ||
        detail.tasks.some((t) => t.assigneeId === actor.userId || delegatorIds.includes(t.assigneeId)) ||
        detail.ccRecords.some((c) => c.userId === actor.userId) ||
        actor.permissions.includes(PERMISSIONS.WORKFLOW_INSTANCE_VIEW);
      if (!allowed) throw new ForbiddenException({ code: ERROR_CODES.PERM_DENIED, message: t('err.no-permission-to-view-this-approval-instance') });
      return detail;
    });
  }

  // ---------------------------------------------------------------- delegations

  private async activeDelegatorIds(tx: Database, tenantId: string, delegateId: string): Promise<string[]> {
    const now = new Date();
    const rows = await tx
      .select({ delegatorId: workflowDelegation.delegatorId })
      .from(workflowDelegation)
      .where(
        and(
          eq(workflowDelegation.tenantId, tenantId),
          eq(workflowDelegation.delegateId, delegateId),
          eq(workflowDelegation.status, 'ACTIVE'),
          lte(workflowDelegation.startAt, now),
          gt(workflowDelegation.endAt, now),
        ),
      );
    return rows.map((r) => r.delegatorId);
  }

  private async hasActiveDelegation(tx: Database, tenantId: string, delegatorId: string, delegateId: string) {
    const now = new Date();
    const [row] = await tx
      .select({ id: workflowDelegation.id })
      .from(workflowDelegation)
      .where(
        and(
          eq(workflowDelegation.tenantId, tenantId),
          eq(workflowDelegation.delegatorId, delegatorId),
          eq(workflowDelegation.delegateId, delegateId),
          eq(workflowDelegation.status, 'ACTIVE'),
          lte(workflowDelegation.startAt, now),
          gt(workflowDelegation.endAt, now),
        ),
      )
      .limit(1);
    return Boolean(row);
  }

  async listDelegations(tenantId: string, userId: string) {
    return withTenant(this.database, tenantId, async (tx) => {
      const rows = await tx
        .select()
        .from(workflowDelegation)
        .where(
          and(
            eq(workflowDelegation.tenantId, tenantId),
            or(eq(workflowDelegation.delegatorId, userId), eq(workflowDelegation.delegateId, userId)),
          ),
        )
        .orderBy(desc(workflowDelegation.createdAt), desc(workflowDelegation.id));
      const names = await this.memberNames(tx, tenantId, rows.flatMap((r) => [r.delegatorId, r.delegateId]));
      const now = Date.now();
      const items = rows.map((r) => ({
        ...r,
        delegatorName: names.get(r.delegatorId) ?? null,
        delegateName: names.get(r.delegateId) ?? null,
        effective: r.status === 'ACTIVE' && new Date(r.startAt).getTime() <= now && new Date(r.endAt).getTime() > now,
      }));
      return { items };
    });
  }

  async createDelegation(tenantId: string, actorId: string, input: WorkflowDelegationCreateInput, meta: WorkflowRequestMeta) {
    if (input.delegateId === actorId) invalid('不能委托给自己');
    const startAt = new Date(input.startAt);
    const endAt = new Date(input.endAt);
    if (Number.isNaN(startAt.getTime()) || Number.isNaN(endAt.getTime()) || startAt >= endAt) invalid('委托时间区间不合法');
    return withTenant(this.database, tenantId, async (tx) => {
      const [member] = await tx
        .select({ id: userAccount.id, displayName: userAccount.displayName })
        .from(userTenantMembership)
        .innerJoin(userAccount, eq(userTenantMembership.userId, userAccount.id))
        .where(
          and(
            eq(userTenantMembership.tenantId, tenantId),
            eq(userTenantMembership.userId, input.delegateId),
            eq(userTenantMembership.membershipStatus, 'ACTIVE'),
            eq(userAccount.accountStatus, 'ACTIVE'),
          ),
        )
        .limit(1);
      if (!member) invalid('受托人必须是本租户活跃成员');
      const [overlap] = await tx
        .select({ id: workflowDelegation.id })
        .from(workflowDelegation)
        .where(
          and(
            eq(workflowDelegation.tenantId, tenantId),
            eq(workflowDelegation.delegatorId, actorId),
            eq(workflowDelegation.status, 'ACTIVE'),
            lte(workflowDelegation.startAt, endAt),
            gt(workflowDelegation.endAt, startAt),
          ),
        )
        .limit(1);
      if (overlap) throw new ConflictException({ code: ERROR_CODES.CONFLICT_DUPLICATE, message: t('err.an-active-delegation-already-exists-for-this-p') });
      const [row] = await tx
        .insert(workflowDelegation)
        .values({ tenantId, delegatorId: actorId, delegateId: input.delegateId, startAt, endAt, status: 'ACTIVE' })
        .returning();
      await this.audit.record(tx, {
        tenantId,
        userId: actorId,
        action: 'workflow.delegation.create',
        resourceType: 'workflow_delegation',
        resourceId: row.id,
        payload: { delegateId: input.delegateId, delegateName: member.displayName, startAt: startAt.toISOString(), endAt: endAt.toISOString() },
        ...meta,
      });
      const names = await this.memberNames(tx, tenantId, [actorId, input.delegateId]);
      const now = Date.now();
      return {
        ...row,
        delegatorName: names.get(actorId) ?? null,
        delegateName: names.get(input.delegateId) ?? null,
        effective: startAt.getTime() <= now && endAt.getTime() > now,
      };
    });
  }

  async revokeDelegation(tenantId: string, actorId: string, id: string, meta: WorkflowRequestMeta) {
    return withTenant(this.database, tenantId, async (tx) => {
      const [row] = await tx
        .select()
        .from(workflowDelegation)
        .where(and(eq(workflowDelegation.tenantId, tenantId), eq(workflowDelegation.id, id)))
        .for('update');
      if (!row || (row.delegatorId !== actorId && row.delegateId !== actorId)) {
        throw new NotFoundException({ code: ERROR_CODES.SYSTEM_NOT_FOUND, message: t('err.the-delegation-record-does-not-exist') });
      }
      if (row.status !== 'ACTIVE') invalid('该委托已撤销');
      const [updated] = await tx
        .update(workflowDelegation)
        .set({ status: 'REVOKED' })
        .where(eq(workflowDelegation.id, id))
        .returning();
      await this.audit.record(tx, {
        tenantId,
        userId: actorId,
        action: 'workflow.delegation.revoke',
        resourceType: 'workflow_delegation',
        resourceId: row.id,
        payload: { delegatorId: row.delegatorId, delegateId: row.delegateId },
        ...meta,
      });
      const names = await this.memberNames(tx, tenantId, [row.delegatorId, row.delegateId]);
      return {
        ...updated,
        delegatorName: names.get(row.delegatorId) ?? null,
        delegateName: names.get(row.delegateId) ?? null,
        effective: false,
      };
    });
  }

  // ---------------------------------------------------------------- escalation

  private async activeDelegateId(tx: Database, tenantId: string, delegatorId: string): Promise<string | null> {
    const now = new Date();
    const [row] = await tx
      .select({ delegateId: workflowDelegation.delegateId })
      .from(workflowDelegation)
      .where(
        and(
          eq(workflowDelegation.tenantId, tenantId),
          eq(workflowDelegation.delegatorId, delegatorId),
          eq(workflowDelegation.status, 'ACTIVE'),
          lte(workflowDelegation.startAt, now),
          gt(workflowDelegation.endAt, now),
        ),
      )
      .limit(1);
    return row?.delegateId ?? null;
  }

  /** 租户内仍有效的审批授权成员（用于超时兜底转办候选）。 */
  private async eligibleTenantApprovers(tx: Database, tenantId: string, instance: Instance) {
    const required = orderPermission(instance.businessType);
    const codes = required ? [PERMISSIONS.WORKFLOW_TASK_APPROVE, required] : [PERMISSIONS.WORKFLOW_TASK_APPROVE];
    const grants = await tx
      .select({ userId: userRole.userId, code: permission.permissionCode })
      .from(userRole)
      .innerJoin(role, and(eq(userRole.roleId, role.id), eq(role.tenantId, tenantId)))
      .innerJoin(rolePermission, and(eq(rolePermission.roleId, role.id), eq(rolePermission.tenantId, tenantId)))
      .innerJoin(permission, eq(rolePermission.permissionId, permission.id))
      .where(
        and(
          eq(userRole.tenantId, tenantId),
          lte(userRole.validFrom, sql`statement_timestamp()`),
          or(isNull(userRole.validTo), gt(userRole.validTo, sql`statement_timestamp()`)),
          inArray(permission.permissionCode, codes),
        ),
      )
      .for('share');
    const workflow = new Set(grants.filter((g) => g.code === PERMISSIONS.WORKFLOW_TASK_APPROVE).map((g) => g.userId));
    const business = required ? new Set(grants.filter((g) => g.code === required).map((g) => g.userId)) : workflow;
    const granted = [...workflow].filter((id) => business.has(id));
    if (!granted.length) return [];
    const members = await tx
      .select({ id: userAccount.id })
      .from(userTenantMembership)
      .innerJoin(userAccount, eq(userTenantMembership.userId, userAccount.id))
      .where(
        and(
          eq(userTenantMembership.tenantId, tenantId),
          inArray(userTenantMembership.userId, granted),
          eq(userTenantMembership.membershipStatus, 'ACTIVE'),
          eq(userAccount.accountStatus, 'ACTIVE'),
        ),
      );
    return members.map((m) => m.id).filter((id) => id !== instance.initiatorId);
  }

  /**
   * 审批超时转办：超过 timeoutHours 的待办，
   * 1) 处理人有生效委托 → 提醒受托人代为处理；
   * 2) 或签节点 → 自动转交给其他有权限的成员（排除本步骤已有待办者）；
   * 3) 其余 → 给处理人发送超时提醒。每个任务只处理一次（写 TASK 动作标记）。
   */
  async escalateOverdue(tenantId: string, actorId: string | null, timeoutHours = 24, meta: WorkflowRequestMeta = {}) {
    const SYSTEM_ACTOR = '00000000-0000-0000-0000-000000000000';
    return withTenant(this.database, tenantId, async (tx) => {
      const now = new Date();
      const cutoff = new Date(now.getTime() - timeoutHours * 3600 * 1000);
      const rows = await tx
        .select({
          id: workflowTask.id,
          instanceId: workflowTask.instanceId,
          nodeKey: workflowTask.nodeKey,
          nodeName: workflowTask.nodeName,
          stepNo: workflowTask.stepNo,
          assigneeId: workflowTask.assigneeId,
          createdAt: workflowTask.createdAt,
        })
        .from(workflowTask)
        .innerJoin(workflowInstance, taskInstanceJoin)
        .where(
          and(
            eq(workflowTask.tenantId, tenantId),
            eq(workflowTask.status, 'PENDING'),
            eq(workflowInstance.status, 'RUNNING'),
            lte(workflowTask.createdAt, cutoff),
          ),
        )
        .orderBy(asc(workflowTask.createdAt))
        .limit(200);
      let escalated = 0;
      let reminded = 0;
      let skipped = 0;
      for (const row of rows) {
        const [handled] = await tx
          .select({ id: workflowTaskAction.id })
          .from(workflowTaskAction)
          .where(
            and(
              eq(workflowTaskAction.tenantId, tenantId),
              eq(workflowTaskAction.taskId, row.id),
              inArray(workflowTaskAction.action, ['TRANSFER', 'ESCALATE_REMIND']),
            ),
          )
          .limit(1);
        if (handled) {
          skipped += 1;
          continue;
        }
        const instance = await this.lockRunningInstance(tx, tenantId, row.instanceId).catch(() => null);
        if (!instance) {
          skipped += 1;
          continue;
        }
        const version = await this.instanceVersion(tx, instance);
        if (!version) {
          skipped += 1;
          continue;
        }
        const nodes = checkedNodes(version.nodes);
        const node = nodes[row.stepNo - 1];
        if (!node || node.type !== 'APPROVAL' || node.key !== row.nodeKey) {
          skipped += 1;
          continue;
        }

        const delegateId = await this.activeDelegateId(tx, tenantId, row.assigneeId);
        if (delegateId && delegateId !== instance.initiatorId) {
          await tx.insert(workflowTaskAction).values({
            tenantId, instanceId: instance.id, taskId: row.id, actorId: SYSTEM_ACTOR,
            action: 'ESCALATE_REMIND', comment: '存在生效委托，提醒受托人处理',
          });
          await pushNotification(tx, {
            tenantId, userId: delegateId, type: 'APPROVAL_REMIND',
            title: `审批超时（受托处理）：${instance.title}`,
            content: `节点：${row.nodeName}，原处理人已超时，您作为受托人可代为审批`,
            link: '/workflow',
          });
          reminded += 1;
          continue;
        }

        if (node.mode !== 'ALL') {
          const eligible = await this.eligibleTenantApprovers(tx, tenantId, instance);
          const stepPending = await tx
            .select({ assigneeId: workflowTask.assigneeId })
            .from(workflowTask)
            .where(
              and(
                eq(workflowTask.tenantId, tenantId),
                eq(workflowTask.instanceId, instance.id),
                eq(workflowTask.stepNo, row.stepNo),
                eq(workflowTask.status, 'PENDING'),
              ),
            );
          const busy = new Set(stepPending.map((t) => t.assigneeId));
          const fallback = eligible.find((id) => id !== row.assigneeId && !busy.has(id));
          if (fallback) {
            const [moved] = await tx
              .update(workflowTask)
              .set({ assigneeId: fallback })
              .where(
                and(
                  eq(workflowTask.tenantId, tenantId),
                  eq(workflowTask.id, row.id),
                  eq(workflowTask.status, 'PENDING'),
                  eq(workflowTask.assigneeId, row.assigneeId),
                ),
              )
              .returning({ id: workflowTask.id });
            if (!moved) {
              skipped += 1;
              continue;
            }
            await tx.insert(workflowTaskAction).values({
              tenantId, instanceId: instance.id, taskId: row.id, actorId: SYSTEM_ACTOR,
              action: 'TRANSFER', comment: `超时自动转办（超过 ${timeoutHours} 小时）`,
            });
            await pushNotification(tx, {
              tenantId, userId: fallback, type: 'APPROVAL_ESCALATED',
              title: `超时转办：${instance.title}`,
              content: `原处理人超时未处理，已自动转交给您 · 节点：${row.nodeName}`,
              link: '/workflow',
            });
            await this.audit.record(tx, {
              tenantId, userId: actorId ?? SYSTEM_ACTOR, action: 'workflow.task.transfer',
              resourceType: 'workflow_task', resourceId: row.id,
              payload: { instanceId: instance.id, from: row.assigneeId, to: fallback, timeoutHours },
              ...meta,
            });
            escalated += 1;
            continue;
          }
        }

        await tx.insert(workflowTaskAction).values({
          tenantId, instanceId: instance.id, taskId: row.id, actorId: SYSTEM_ACTOR,
          action: 'ESCALATE_REMIND', comment: '超时提醒',
        });
        await pushNotification(tx, {
          tenantId, userId: row.assigneeId, type: 'APPROVAL_REMIND',
          title: `审批超时提醒：${instance.title}`,
          content: `节点：${row.nodeName}，已等待超过 ${timeoutHours} 小时，请尽快处理`,
          link: '/workflow',
        });
        reminded += 1;
      }
      return { escalated, reminded, skipped };
    });
  }

  /** 定时任务入口：遍历所有租户执行超时转办。 */
  async escalateAllTenants(timeoutHours = 24) {
    const tenants = await this.database.select({ id: tenant.id }).from(tenant);
    let escalated = 0;
    let reminded = 0;
    for (const t of tenants) {
      const result = await this.escalateOverdue(t.id, null, timeoutHours, {});
      escalated += result.escalated;
      reminded += result.reminded;
    }
    return { tenants: tenants.length, escalated, reminded };
  }

  private async memberNames(tx: Database, tenantId: string, userIds: string[]) {
    const ids = [...new Set(userIds)];
    if (!ids.length) return new Map<string, string>();
    const rows = await tx
      .select({ userId: userTenantMembership.userId, displayName: userAccount.displayName })
      .from(userTenantMembership)
      .innerJoin(userAccount, eq(userTenantMembership.userId, userAccount.id))
      .where(and(eq(userTenantMembership.tenantId, tenantId), inArray(userTenantMembership.userId, ids)));
    return new Map(rows.map((r) => [r.userId, r.displayName]));
  }

  // ---------------------------------------------------------------- tasks

  async listMyTasks(tenantId: string, userId: string, query: WorkflowTaskQuery) {
    return withTenant(this.database, tenantId, async (tx) => {
      const status = query.status === 'ALL' ? undefined : query.status || 'PENDING';
      const delegatorIds = await this.activeDelegatorIds(tx, tenantId, userId);
      const where = and(
        eq(workflowTask.tenantId, tenantId),
        inArray(workflowTask.assigneeId, [userId, ...delegatorIds]),
        status ? eq(workflowTask.status, status) : undefined,
        query.keyword ? ilike(workflowInstance.title, `%${query.keyword}%`) : undefined,
      );
      const [countRow] = await tx.select({ count: sql<number>`count(*)::int` }).from(workflowTask)
        .innerJoin(workflowInstance, taskInstanceJoin).where(where);
      const items = await tx
        .select({
          id: workflowTask.id,
          instanceId: workflowTask.instanceId,
          nodeKey: workflowTask.nodeKey,
          nodeName: workflowTask.nodeName,
          stepNo: workflowTask.stepNo,
          status: workflowTask.status,
          assigneeId: workflowTask.assigneeId,
          createdAt: workflowTask.createdAt,
          instance: {
            id: workflowInstance.id,
            title: workflowInstance.title,
            businessType: workflowInstance.businessType,
            businessNo: workflowInstance.businessNo,
            status: workflowInstance.status,
            initiatorId: workflowInstance.initiatorId,
            initiatorName: userAccount.displayName,
            createdAt: workflowInstance.createdAt,
          },
        })
        .from(workflowTask)
        .innerJoin(workflowInstance, taskInstanceJoin)
        .leftJoin(userTenantMembership, initiatorJoin)
        .leftJoin(userAccount, eq(userTenantMembership.userId, userAccount.id))
        .where(where)
        .orderBy(desc(workflowTask.createdAt), desc(workflowTask.id))
        .limit(query.size)
        .offset((query.page - 1) * query.size);
      const names = await this.memberNames(tx, tenantId, items.map((i) => i.assigneeId));
      return {
        items: items.map((i) => ({
          ...i,
          assigneeName: names.get(i.assigneeId) ?? null,
          delegatedFrom: i.assigneeId !== userId ? i.assigneeId : null,
          delegatedFromName: i.assigneeId !== userId ? (names.get(i.assigneeId) ?? null) : null,
        })),
        total: countRow?.count ?? 0,
        page: query.page,
        size: query.size,
      };
    });
  }

  async approveTask(tenantId: string, actorId: string, taskId: string, input: WorkflowTaskActionInput, meta: WorkflowRequestMeta) {
    return this.actOnTask(tenantId, actorId, taskId, 'APPROVE', input, meta);
  }

  async rejectTask(tenantId: string, actorId: string, taskId: string, input: WorkflowTaskActionInput, meta: WorkflowRequestMeta) {
    return this.actOnTask(tenantId, actorId, taskId, 'REJECT', input, meta);
  }

  /**
   * 批量审批：逐条复用单条审批的全部校验（处理人/受托人、禁止自审、节点权限），
   * 单条失败不影响其他任务；返回每条结果。单条失败不重试，由前端展示后交用户处理。
   */
  async batchApproveTasks(
    tenantId: string,
    actorId: string,
    taskIds: string[],
    comment: string | undefined,
    meta: WorkflowRequestMeta,
  ): Promise<{ succeeded: number; failed: number; items: WorkflowBatchItem[] }> {
    const items: WorkflowBatchItem[] = [];
    for (const taskId of new Set(taskIds)) {
      try {
        const detail = await this.approveTask(tenantId, actorId, taskId, { comment }, meta);
        items.push({ taskId, ok: true, businessNo: detail.instance.businessNo ?? null, message: null });
      } catch (error) {
        items.push({
          taskId,
          ok: false,
          businessNo: null,
          message: error instanceof HttpException
            ? (error.getResponse() as { message?: string }).message ?? error.message
            : '处理失败，请稍后重试',
        });
      }
    }
    return { succeeded: items.filter((i) => i.ok).length, failed: items.filter((i) => !i.ok).length, items };
  }

  private async actOnTask(
    tenantId: string,
    actorId: string,
    taskId: string,
    action: 'APPROVE' | 'REJECT',
    input: WorkflowTaskActionInput,
    meta: WorkflowRequestMeta,
  ) {
    const detail = await withTenant(this.database, tenantId, async (tx) => {
      // 只读定位实例。审批、驳回、撤回统一先锁实例，避免或签互锁和会签丢失推进。
      const [task] = await tx.select().from(workflowTask)
        .where(and(eq(workflowTask.tenantId, tenantId), eq(workflowTask.id, taskId)));
      if (!task) throw new NotFoundException({ code: ERROR_CODES.SYSTEM_NOT_FOUND, message: t('err.the-approval-task-does-not-exist') });
      const effectiveAssigneeId = task.assigneeId;
      const actingAsDelegate = task.assigneeId !== actorId;
      if (actingAsDelegate && !(await this.hasActiveDelegation(tx, tenantId, task.assigneeId, actorId))) {
        throw new ForbiddenException({ code: ERROR_CODES.PERM_DENIED, message: t('err.only-the-task-assignee-or-a-valid-delegate-can') });
      }
      if (task.status !== 'PENDING') invalid('该审批任务已处理');
      const instance = await this.lockRunningInstance(tx, tenantId, task.instanceId);
      if (instance.currentStepNo !== task.stepNo || instance.currentNodeKey !== task.nodeKey) conflict();
      const version = await this.instanceVersion(tx, instance);
      if (!version) invalid('审批版本不存在');
      const nodes = checkedNodes(version.nodes);
      const node = nodes[task.stepNo - 1];
      let assigneeAllowed = Boolean(node && node.type === 'APPROVAL' && node.key === task.nodeKey && node.assigneeIds.includes(effectiveAssigneeId));
      if (!assigneeAllowed && node && node.type === 'APPROVAL' && node.key === task.nodeKey) {
        const [transferred] = await tx
          .select({ id: workflowTaskAction.id })
          .from(workflowTaskAction)
          .where(
            and(
              eq(workflowTaskAction.tenantId, tenantId),
              eq(workflowTaskAction.taskId, task.id),
              eq(workflowTaskAction.action, 'TRANSFER'),
            ),
          )
          .limit(1);
        assigneeAllowed = Boolean(transferred);
      }
      if (!assigneeAllowed) conflict();
      await this.requireMembers(tx, tenantId, actorId);
      const eligible = await this.eligibleApprovers(tx, instance, [effectiveAssigneeId]);
      if (!eligible.length) {
        throw new ForbiddenException({ code: ERROR_CODES.PERM_DENIED, message: t('err.the-order-initiator-or-a-member-without-approv') });
      }

      const step = and(
        eq(workflowTask.tenantId, tenantId), eq(workflowTask.instanceId, instance.id),
        eq(workflowTask.nodeKey, task.nodeKey), eq(workflowTask.stepNo, task.stepNo),
      );
      const pending = and(step, eq(workflowTask.status, 'PENDING'));
      const comment = input.comment ?? null;
      const [changed] = await tx.update(workflowTask)
        .set({ status: action === 'APPROVE' ? 'APPROVED' : 'REJECTED', comment, actedAt: new Date() })
        .where(and(pending, eq(workflowTask.id, task.id), eq(workflowTask.assigneeId, effectiveAssigneeId)))
        .returning({ id: workflowTask.id });
      if (!changed) conflict();
      await tx.insert(workflowTaskAction).values({ tenantId, instanceId: instance.id, taskId, actorId, action, comment });

      if (action === 'REJECT') {
        await this.finish(tx, instance, 'REJECTED', actorId);
      } else if (node.mode === 'ALL') {
        const [approved] = await tx.select({ count: sql<number>`count(distinct ${workflowTask.assigneeId})::int` })
          .from(workflowTask)
          .where(and(step, eq(workflowTask.status, 'APPROVED'), inArray(workflowTask.assigneeId, node.assigneeIds)));
        if (approved.count === node.assigneeIds.length) await this.advance(tx, instance, nodes, actorId);
      } else {
        await tx.update(workflowTask).set({ status: 'CANCELLED' }).where(pending);
        await this.advance(tx, instance, nodes, actorId);
      }
      await this.audit.record(tx, {
        tenantId,
        userId: actorId,
        action: action === 'APPROVE' ? 'workflow.task.approve' : 'workflow.task.reject',
        resourceType: 'workflow_task',
        resourceId: task.id,
        payload: { instanceId: instance.id, nodeKey: task.nodeKey, comment, ...(actingAsDelegate ? { delegatedFrom: effectiveAssigneeId } : {}) },
        ...meta,
      });
      return this.loadDetail(tx, tenantId, instance.id);
    });
    // 订单审批通过（终态）→ 事务提交后触发自动化事件（销售/采购订单批准）。
    if (
      action === 'APPROVE' &&
      detail.instance.status === 'APPROVED' &&
      detail.instance.businessId &&
      (detail.instance.businessType === 'SALES_ORDER' || detail.instance.businessType === 'PURCHASE_ORDER')
    ) {
      const sales = detail.instance.businessType === 'SALES_ORDER';
      const variables = (detail.instance.variables ?? {}) as Record<string, unknown>;
      void emitAutomationEvent({
        tenantId,
        triggerType: sales ? 'SALES_ORDER_APPROVED' : 'PURCHASE_ORDER_APPROVED',
        entityType: sales ? 'sales-order' : 'purchase-order',
        entityId: detail.instance.businessId,
        entityNo: detail.instance.businessNo ?? null,
        amount: String(variables.amount ?? '0'),
        ownerId: detail.instance.initiatorId,
        link: sales ? '/sales/orders' : '/purchase/orders',
      });
    }
    return detail;
  }

  // ---------------------------------------------------------------- summary

  async getMySummary(tenantId: string, userId: string) {
    return withTenant(this.database, tenantId, async (tx) => {
      const delegatorIds = await this.activeDelegatorIds(tx, tenantId, userId);
      const [pending] = await tx
        .select({ count: sql<number>`count(*)::int` })
        .from(workflowTask)
        .innerJoin(workflowInstance, taskInstanceJoin)
        .where(and(
          eq(workflowTask.tenantId, tenantId),
          inArray(workflowTask.assigneeId, [userId, ...delegatorIds]),
          eq(workflowTask.status, 'PENDING'),
        ));
      const [delegated] = delegatorIds.length
        ? await tx
            .select({ count: sql<number>`count(*)::int` })
            .from(workflowTask)
            .innerJoin(workflowInstance, taskInstanceJoin)
            .where(and(
              eq(workflowTask.tenantId, tenantId),
              inArray(workflowTask.assigneeId, delegatorIds),
              eq(workflowTask.status, 'PENDING'),
            ))
        : [{ count: 0 }];
      const rows = await tx
        .select({ status: workflowInstance.status, count: sql<number>`count(*)::int` })
        .from(workflowInstance)
        .where(and(eq(workflowInstance.tenantId, tenantId), eq(workflowInstance.initiatorId, userId)))
        .groupBy(workflowInstance.status);
      const map = Object.fromEntries(rows.map((r) => [r.status, r.count]));
      const total = rows.reduce((sum, r) => sum + r.count, 0);
      return {
        pendingTaskCount: pending?.count ?? 0,
        delegatedTaskCount: delegated?.count ?? 0,
        myInstanceTotal: total,
        myInstanceRunning: map.RUNNING ?? 0,
        myInstanceApproved: map.APPROVED ?? 0,
        myInstanceRejected: map.REJECTED ?? 0,
        myInstanceWithdrawn: map.WITHDRAWN ?? 0,
      };
    });
  }

  // ---------------------------------------------------------------- internals

  private async requireMembers(tx: Database, tenantId: string, actorId: string | null, nodes: WorkflowNode[] = []) {
    const ids = new Set(nodes.flatMap((node) => node.assigneeIds));
    if (actorId) ids.add(actorId);
    if (!ids.size) return;
    const members = await tx.select({ id: userAccount.id })
      .from(userTenantMembership)
      .innerJoin(userAccount, eq(userTenantMembership.userId, userAccount.id))
      .where(and(
        eq(userTenantMembership.tenantId, tenantId), inArray(userTenantMembership.userId, [...ids]),
        eq(userTenantMembership.membershipStatus, 'ACTIVE'), eq(userAccount.accountStatus, 'ACTIVE'),
      ))
      .for('share');
    if (actorId && !members.some((member) => member.id === actorId)) {
      throw new ForbiddenException({ code: ERROR_CODES.PERM_DENIED, message: t('err.the-operator-is-not-an-active-member-of-this-t') });
    }
    if (members.length !== ids.size) invalid('审批人和抄送人必须是本租户活跃成员');
  }

  /** 派单和实际处理均查当前租户下仍有效的授权，不依赖客户端或登录时的权限快照。 */
  private async eligibleApprovers(tx: Database, instance: Instance, ids: string[]) {
    const required = orderPermission(instance.businessType);
    if (!required) return ids;
    const candidates = ids.filter((id) => id !== instance.initiatorId);
    if (!candidates.length) return [];
    const { tenantId } = instance;
    const grants = await tx.select({ userId: userRole.userId, code: permission.permissionCode })
      .from(userRole)
      .innerJoin(role, and(eq(userRole.roleId, role.id), eq(role.tenantId, tenantId)))
      .innerJoin(rolePermission, and(eq(rolePermission.roleId, role.id), eq(rolePermission.tenantId, tenantId)))
      .innerJoin(permission, eq(rolePermission.permissionId, permission.id))
      .where(and(
        eq(userRole.tenantId, tenantId), inArray(userRole.userId, candidates),
        lte(userRole.validFrom, sql`statement_timestamp()`),
        or(isNull(userRole.validTo), gt(userRole.validTo, sql`statement_timestamp()`)),
        inArray(permission.permissionCode, [PERMISSIONS.WORKFLOW_TASK_APPROVE, required]),
      ))
      .for('share');
    const workflow = new Set(grants.filter((g) => g.code === PERMISSIONS.WORKFLOW_TASK_APPROVE).map((g) => g.userId));
    const business = new Set(grants.filter((g) => g.code === required).map((g) => g.userId));
    return candidates.filter((id) => workflow.has(id) && business.has(id));
  }

  private async lockRunningInstance(tx: Database, tenantId: string, id: string) {
    const [instance] = await tx.select().from(workflowInstance)
      .where(and(eq(workflowInstance.tenantId, tenantId), eq(workflowInstance.id, id)))
      .for('update');
    if (!instance) throw new NotFoundException({ code: ERROR_CODES.SYSTEM_NOT_FOUND, message: t('err.the-approval-instance-does-not-exist') });
    if (instance.status !== 'RUNNING') invalid('审批实例已结束');
    return instance;
  }

  private async instanceVersion(tx: Database, instance: Instance) {
    const [version] = await tx.select().from(workflowDefinitionVersion)
      .where(and(
        eq(workflowDefinitionVersion.tenantId, instance.tenantId),
        eq(workflowDefinitionVersion.definitionId, instance.definitionId),
        eq(workflowDefinitionVersion.id, instance.definitionVersionId),
      ));
    return version;
  }

  /** 只有完成过实际审批节点才允许进入通过终态；首次路由未匹配时回滚整个提交。 */
  private async advance(tx: Database, instance: Instance, nodes: WorkflowNode[], actorId?: string | null) {
    const { tenantId, id: instanceId, currentStepNo } = instance;
    const copies: WorkflowNode[] = [];
    let index = currentStepNo;
    for (; index < nodes.length; index++) {
      const node = nodes[index];
      if (!conditionPasses(node.condition, instance.variables)) continue;
      if (node.type === 'APPROVAL') break;
      copies.push(node);
    }
    const next = nodes[index];
    if (!next && currentStepNo === 0) invalid('未匹配到审批节点，无法提交');
    if (currentStepNo > 0) await this.requireMembers(tx, tenantId, null, next ? [...copies, next] : copies);
    if (copies.length) {
      await tx.insert(workflowCcRecord).values(copies.flatMap((node) =>
        node.assigneeIds.map((userId) => ({ tenantId, instanceId, nodeKey: node.key, userId })),
      ));
    }
    if (!next) return this.finish(tx, instance, 'APPROVED', actorId ?? null);

    const ids = await this.eligibleApprovers(tx, instance, next.assigneeIds);
    if (!ids.length || (next.mode === 'ALL' && ids.length !== next.assigneeIds.length)) {
      invalid('审批节点缺少有权限且非发起人的处理人');
    }
    await tx.insert(workflowTask).values(ids.map((assigneeId) => ({
      tenantId, instanceId, nodeKey: next.key, nodeName: next.name, stepNo: index + 1, assigneeId,
    })));
    for (const assigneeId of ids) {
      await pushNotification(tx, {
        tenantId, userId: assigneeId, type: 'APPROVAL_TASK',
        title: `待审批：${instance.title}`, content: `节点：${next.name}`, link: '/workflow',
      });
    }
    const [moved] = await tx.update(workflowInstance)
      .set({ currentNodeKey: next.key, currentStepNo: index + 1, updatedAt: new Date() })
      .where(and(
        eq(workflowInstance.tenantId, tenantId), eq(workflowInstance.id, instanceId),
        eq(workflowInstance.status, 'RUNNING'), eq(workflowInstance.currentStepNo, currentStepNo),
      ))
      .returning({ id: workflowInstance.id });
    if (!moved) conflict();
  }

  private async finish(tx: Database, instance: Instance, status: 'APPROVED' | 'REJECTED' | 'WITHDRAWN', actorId?: string | null) {
    const { tenantId, id, businessId, businessType } = instance;
    const now = new Date();
    const nextStatus = status === 'WITHDRAWN' ? 'DRAFT' : status;
    const [ended] = await tx.update(workflowInstance)
      .set({ status, currentNodeKey: null, completedAt: now, updatedAt: now })
      .where(and(eq(workflowInstance.tenantId, tenantId), eq(workflowInstance.id, id), eq(workflowInstance.status, 'RUNNING')))
      .returning({ id: workflowInstance.id });
    if (!ended) conflict();
    if (status !== 'APPROVED') {
      await tx.update(workflowTask).set({ status: 'CANCELLED' })
        .where(and(eq(workflowTask.tenantId, tenantId), eq(workflowTask.instanceId, id), eq(workflowTask.status, 'PENDING')));
    }
    if (status !== 'WITHDRAWN') {
      await pushNotification(tx, {
        tenantId, userId: instance.initiatorId, type: 'APPROVAL_RESULT',
        title: `审批${status === 'APPROVED' ? '通过' : '驳回'}：${instance.title}`, link: '/workflow',
      });
    }
    if (businessType === 'EXPENSE_CLAIM') {
      if (!businessId) conflict();
      const [updatedClaim] = await tx
        .update(expenseClaim)
        .set({
          status: nextStatus,
          workflowInstanceId: status === 'WITHDRAWN' ? null : id,
          version: sql`${expenseClaim.version} + 1`,
          updatedAt: now,
        })
        .where(
          and(
            eq(expenseClaim.tenantId, tenantId),
            eq(expenseClaim.id, businessId),
            eq(expenseClaim.workflowInstanceId, id),
            eq(expenseClaim.status, 'PENDING_APPROVAL'),
          ),
        )
        .returning({ id: expenseClaim.id });
      if (!updatedClaim) conflict();
      await this.changeLog?.recordChanges(tx, {
        tenantId,
        entityType: 'expense-claim',
        entityId: businessId,
        entityNo: instance.businessNo,
        changedBy: actorId ?? null,
        changes: [{ field: 'status', fieldLabel: '状态', oldValue: statusLabel('PENDING_APPROVAL'), newValue: statusLabel(nextStatus) }],
      });
      return;
    }
    if (!orderPermission(businessType)) return;
    if (!businessId) conflict();
    const order = businessType === 'SALES_ORDER' ? salesOrder : purchaseOrder;
    const [updated] = await tx.update(order)
      .set({
        status: nextStatus,
        workflowInstanceId: status === 'WITHDRAWN' ? null : id,
        version: sql`${order.version} + 1`,
        updatedAt: now,
      })
      .where(and(
        eq(order.tenantId, tenantId), eq(order.id, businessId),
        eq(order.workflowInstanceId, id), eq(order.status, 'PENDING_APPROVAL'),
      ))
      .returning({ id: order.id });
    // 不吞掉迟到回写：任务、实例、动作和审计必须一起回滚。
    if (!updated) conflict();
    await this.changeLog?.recordChanges(tx, {
      tenantId,
      entityType: businessType === 'SALES_ORDER' ? 'sales-order' : 'purchase-order',
      entityId: businessId,
      entityNo: instance.businessNo,
      changedBy: actorId ?? null,
      changes: [{ field: 'status', fieldLabel: '状态', oldValue: statusLabel('PENDING_APPROVAL'), newValue: statusLabel(nextStatus) }],
    });
  }

  private async queryInstances(tenantId: string, query: WorkflowInstanceQuery, initiatorId?: string) {
    return withTenant(this.database, tenantId, async (tx) => {
      const conditions = [eq(workflowInstance.tenantId, tenantId)];
      if (initiatorId) conditions.push(eq(workflowInstance.initiatorId, initiatorId));
      if (query.status && query.status !== 'ALL') conditions.push(eq(workflowInstance.status, query.status));
      if (query.keyword) conditions.push(ilike(workflowInstance.title, `%${query.keyword}%`));
      const where = and(...conditions);
      const [countRow] = await tx.select({ count: sql<number>`count(*)::int` }).from(workflowInstance).where(where);
      const rows = await tx
        .select({
          id: workflowInstance.id,
          definitionId: workflowInstance.definitionId,
          definitionVersionId: workflowInstance.definitionVersionId,
          businessType: workflowInstance.businessType,
          businessId: workflowInstance.businessId,
          businessNo: workflowInstance.businessNo,
          title: workflowInstance.title,
          initiatorId: workflowInstance.initiatorId,
          initiatorName: userAccount.displayName,
          status: workflowInstance.status,
          currentNodeKey: workflowInstance.currentNodeKey,
          currentStepNo: workflowInstance.currentStepNo,
          variables: workflowInstance.variables,
          startedAt: workflowInstance.startedAt,
          completedAt: workflowInstance.completedAt,
          createdAt: workflowInstance.createdAt,
          updatedAt: workflowInstance.updatedAt,
        })
        .from(workflowInstance)
        .leftJoin(userTenantMembership, initiatorJoin)
        .leftJoin(userAccount, eq(userTenantMembership.userId, userAccount.id))
        .where(where)
        .orderBy(desc(workflowInstance.createdAt), desc(workflowInstance.id))
        .limit(query.size)
        .offset((query.page - 1) * query.size);
      const versionIds = [...new Set(rows.map((r) => r.definitionVersionId))];
      const versions = versionIds.length
        ? await tx
            .select({ id: workflowDefinitionVersion.id, nodes: workflowDefinitionVersion.nodes })
            .from(workflowDefinitionVersion)
            .where(and(eq(workflowDefinitionVersion.tenantId, tenantId), inArray(workflowDefinitionVersion.id, versionIds)))
        : [];
      const versionMap = new Map(versions.map((v) => [v.id, v.nodes]));
      const items = rows.map((r) => {
        const nodes = versionMap.get(r.definitionVersionId) ?? [];
        const currentNodeName = r.currentNodeKey ? (nodes.find((n) => n.key === r.currentNodeKey)?.name ?? null) : null;
        return { ...r, currentNodeName };
      });
      return { items, total: countRow?.count ?? 0, page: query.page, size: query.size };
    });
  }

  private async loadDetail(tx: Database, tenantId: string, instanceId: string) {
    const [instance] = await tx.select().from(workflowInstance)
      .where(and(eq(workflowInstance.tenantId, tenantId), eq(workflowInstance.id, instanceId)));
    if (!instance) throw new NotFoundException({ code: ERROR_CODES.SYSTEM_NOT_FOUND, message: t('err.the-approval-instance-does-not-exist') });
    const version = await this.instanceVersion(tx, instance);
    const tasks = await tx.select().from(workflowTask)
      .where(and(eq(workflowTask.tenantId, tenantId), eq(workflowTask.instanceId, instanceId)))
      .orderBy(asc(workflowTask.stepNo), asc(workflowTask.createdAt), asc(workflowTask.id));
    const actions = await tx.select().from(workflowTaskAction)
      .where(and(eq(workflowTaskAction.tenantId, tenantId), eq(workflowTaskAction.instanceId, instanceId)))
      .orderBy(asc(workflowTaskAction.createdAt), asc(workflowTaskAction.id));
    const ccRecords = await tx.select().from(workflowCcRecord)
      .where(and(eq(workflowCcRecord.tenantId, tenantId), eq(workflowCcRecord.instanceId, instanceId)));
    const userIds = [...new Set([
      instance.initiatorId,
      ...tasks.map((t) => t.assigneeId),
      ...actions.map((a) => a.actorId),
      ...ccRecords.map((c) => c.userId),
    ])];
    const users = await tx.select({ id: userAccount.id, displayName: userAccount.displayName })
      .from(userTenantMembership)
      .innerJoin(userAccount, eq(userTenantMembership.userId, userAccount.id))
      .where(and(eq(userTenantMembership.tenantId, tenantId), inArray(userTenantMembership.userId, userIds)));
    const userMap = new Map(users.map((u) => [u.id, u.displayName]));
    const nodes = version?.nodes ?? [];
    const currentNodeName = instance.currentNodeKey
      ? (nodes.find((n) => n.key === instance.currentNodeKey)?.name ?? null)
      : null;
    return {
      instance: { ...instance, initiatorName: userMap.get(instance.initiatorId) ?? null, currentNodeName },
      nodes,
      versionNo: version?.versionNo ?? null,
      tasks: tasks.map((t) => ({ ...t, assigneeName: userMap.get(t.assigneeId) ?? null })),
      actions: actions.map((a) => ({ ...a, actorName: userMap.get(a.actorId) ?? null })),
      ccRecords: ccRecords.map((c) => ({ ...c, userName: userMap.get(c.userId) ?? null })),
    };
  }
}

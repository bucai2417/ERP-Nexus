import { BadRequestException, ConflictException, ForbiddenException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { and, desc, eq, ilike, or, sql } from 'drizzle-orm';
import { Decimal } from 'decimal.js';
import type { ExpenseClaimCreateInput } from '@nexus/shared';
import { ERROR_CODES } from '@nexus/shared';
import { nextDocumentNo } from '../../common/document-number';
import { canAccessOwner, createdByScopeCondition, resolveDataScope } from '../../common/data-scope';
import { statusLabel } from '../../common/change-log-labels';
import type { PageQuery } from '../../common/pagination';
import type { Database } from '../../db/client';
import { expenseClaim, expenseClaimLine, userAccount } from '../../db/schema';
import { withTenant } from '../../db/tenant-tx';
import { AuditService } from '../platform/audit.service';
import { ChangeLogService } from '../platform/change-log.service';
import { DATABASE } from '../platform/database.token';
import { WorkflowService } from '../workflow/workflow.service';
import { t } from '../../common/i18n';
import { legalEntityCond } from '../../common/books';

export interface ExpenseRequestMeta {
  requestId?: string | null;
  clientIp?: string | null;
}

export type ExpenseClaimQuery = PageQuery & { status?: string };

@Injectable()
export class ExpenseService {
  constructor(
    @Inject(DATABASE) private readonly database: Database,
    private readonly audit: AuditService,
    private readonly workflowService: WorkflowService,
    private readonly changeLog?: ChangeLogService,
  ) {}

  async listClaims(tenantId: string, query: ExpenseClaimQuery, actor?: { userId: string; orgUnitId?: string | null; legalEntityId?: string | null }) {
    return withTenant(this.database, tenantId, async (tx) => {
      const conditions = [eq(expenseClaim.tenantId, tenantId)];
      if (query.status && query.status !== 'ALL') conditions.push(eq(expenseClaim.status, query.status));
      if (query.keyword) {
        conditions.push(
          or(
            ilike(expenseClaim.documentNo, `%${query.keyword}%`),
            ilike(userAccount.displayName, `%${query.keyword}%`),
            ilike(expenseClaim.remark, `%${query.keyword}%`),
          )!,
        );
      }
      if (actor?.legalEntityId !== undefined) conditions.push(legalEntityCond(expenseClaim.legalEntityId, actor.legalEntityId)!);
      if (actor) {
        const scope = await resolveDataScope(tx, tenantId, actor.userId, actor.orgUnitId ?? null);
        const scopeCond = createdByScopeCondition(expenseClaim.applicantId, tenantId, scope);
        if (scopeCond) conditions.push(scopeCond);
      }
      const where = and(...conditions);
      const [countRow] = await tx
        .select({ count: sql<number>`count(*)::int` })
        .from(expenseClaim)
        .leftJoin(userAccount, eq(userAccount.id, expenseClaim.applicantId))
        .where(where);
      const rows = await tx
        .select({
          id: expenseClaim.id,
          documentNo: expenseClaim.documentNo,
          applicantId: expenseClaim.applicantId,
          applicantName: userAccount.displayName,
          businessDate: expenseClaim.businessDate,
          status: expenseClaim.status,
          totalAmount: expenseClaim.totalAmount,
          remark: expenseClaim.remark,
          workflowInstanceId: expenseClaim.workflowInstanceId,
          createdAt: expenseClaim.createdAt,
          updatedAt: expenseClaim.updatedAt,
        })
        .from(expenseClaim)
        .leftJoin(userAccount, eq(userAccount.id, expenseClaim.applicantId))
        .where(where)
        .orderBy(desc(expenseClaim.createdAt), desc(expenseClaim.id))
        .limit(query.size)
        .offset((query.page - 1) * query.size);
      return { items: rows, total: countRow?.count ?? 0, page: query.page, size: query.size };
    });
  }

  async getClaim(tenantId: string, id: string, actor?: { userId: string; orgUnitId?: string | null; legalEntityId?: string | null }) {
    return withTenant(this.database, tenantId, async (tx) => {
      const detail = await this.loadDetail(tx, tenantId, id);
      if (actor?.legalEntityId !== undefined && (detail.legalEntityId ?? null) !== actor.legalEntityId) {
        throw new NotFoundException({ code: ERROR_CODES.SYSTEM_NOT_FOUND, message: t('err.the-expense-claim-does-not-exist') });
      }
      if (actor) {
        const scope = await resolveDataScope(tx, tenantId, actor.userId, actor.orgUnitId ?? null);
        if (!(await canAccessOwner(tx, tenantId, scope, detail.applicantId ?? null))) {
          throw new NotFoundException({ code: ERROR_CODES.SYSTEM_NOT_FOUND, message: t('err.the-expense-claim-does-not-exist') });
        }
      }
      return detail;
    });
  }

  async createClaim(tenantId: string, actorId: string, legalEntityId: string | null, input: ExpenseClaimCreateInput, meta: ExpenseRequestMeta) {
    return withTenant(this.database, tenantId, async (tx) => {
      let total = new Decimal(0);
      const lines = input.lines.map((line, idx) => {
        const amount = new Decimal(line.amount).toDecimalPlaces(6, Decimal.ROUND_HALF_UP);
        total = total.plus(amount);
        return {
          lineNo: idx + 1,
          expenseType: line.expenseType,
          description: line.description.trim(),
          amount: amount.toFixed(6),
          occurredDate: line.occurredDate,
          remark: line.remark || null,
        };
      });
      if (total.gte('100000000000000')) {
        throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message: t('err.the-expense-amount-is-out-of-the-allowed-range') });
      }
      const documentNo = await nextDocumentNo(tx, tenantId, 'EXPENSE_CLAIM', 'EC');
      const [claim] = await tx
        .insert(expenseClaim)
        .values({
          tenantId,
          legalEntityId,
          documentNo,
          applicantId: actorId,
          businessDate: input.businessDate,
          status: 'DRAFT',
          totalAmount: total.toFixed(6),
          remark: input.remark || null,
          createdBy: actorId,
        })
        .returning();
      await tx.insert(expenseClaimLine).values(lines.map((l) => ({ tenantId, claimId: claim.id, ...l })));
      await this.audit.record(tx, {
        tenantId,
        userId: actorId,
        action: 'expense.claim.create',
        resourceType: 'expense_claim',
        resourceId: claim.id,
        payload: { documentNo, totalAmount: total.toFixed(6), lineCount: lines.length },
        ...meta,
      });
      return this.loadDetail(tx, tenantId, claim.id);
    });
  }

  async submitClaim(tenantId: string, actorId: string, id: string, meta: ExpenseRequestMeta, legalEntityId?: string | null) {
    return withTenant(this.database, tenantId, async (tx) => {
      const [claim] = await tx
        .select()
        .from(expenseClaim)
        .where(and(eq(expenseClaim.tenantId, tenantId), legalEntityCond(expenseClaim.legalEntityId, legalEntityId), eq(expenseClaim.id, id)))
        .for('update');
      if (!claim) throw new NotFoundException({ code: ERROR_CODES.SYSTEM_NOT_FOUND, message: t('err.the-expense-claim-does-not-exist') });
      if (claim.applicantId !== actorId) {
        throw new ForbiddenException({ code: ERROR_CODES.PERM_DENIED, message: t('err.only-the-applicant-can-submit-the-expense-clai') });
      }
      if (claim.status !== 'DRAFT') {
        throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message: t('err.only-a-draft-expense-claim-can-be-submitted') });
      }
      const wfInstanceId = await this.workflowService.submitExpenseInTx(
        tx,
        tenantId,
        actorId,
        { id: claim.id, documentNo: claim.documentNo, totalAmount: claim.totalAmount },
        meta,
      );
      const [changed] = await tx
        .update(expenseClaim)
        .set({ status: 'PENDING_APPROVAL', workflowInstanceId: wfInstanceId, version: sql`${expenseClaim.version} + 1`, updatedAt: new Date() })
        .where(and(eq(expenseClaim.tenantId, tenantId), eq(expenseClaim.id, id), eq(expenseClaim.status, 'DRAFT')))
        .returning({ id: expenseClaim.id });
      if (!changed) throw new ConflictException({ code: ERROR_CODES.CONFLICT_IDEMPOTENCY, message: t('err.the-expense-claim-status-has-changed') });
      await this.changeLog?.recordChanges(tx, {
        tenantId,
        entityType: 'expense-claim',
        entityId: id,
        entityNo: claim.documentNo,
        changedBy: actorId,
        changes: [{ field: 'status', fieldLabel: '状态', oldValue: statusLabel('DRAFT'), newValue: statusLabel('PENDING_APPROVAL') }],
      });
      await this.audit.record(tx, {
        tenantId,
        userId: actorId,
        action: 'expense.claim.submit',
        resourceType: 'expense_claim',
        resourceId: id,
        payload: { documentNo: claim.documentNo, workflowInstanceId: wfInstanceId },
        ...meta,
      });
      return this.loadDetail(tx, tenantId, id);
    });
  }

  async cancelClaim(tenantId: string, actorId: string, id: string, meta: ExpenseRequestMeta, legalEntityId?: string | null) {
    return withTenant(this.database, tenantId, async (tx) => {
      const [claim] = await tx
        .select()
        .from(expenseClaim)
        .where(and(eq(expenseClaim.tenantId, tenantId), legalEntityCond(expenseClaim.legalEntityId, legalEntityId), eq(expenseClaim.id, id)))
        .for('update');
      if (!claim) throw new NotFoundException({ code: ERROR_CODES.SYSTEM_NOT_FOUND, message: t('err.the-expense-claim-does-not-exist') });
      if (claim.applicantId !== actorId) {
        throw new ForbiddenException({ code: ERROR_CODES.PERM_DENIED, message: t('err.only-the-applicant-can-cancel-the-expense-clai') });
      }
      if (claim.status !== 'DRAFT') {
        throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message: t('err.only-a-draft-expense-claim-can-be-cancelled') });
      }
      await tx
        .update(expenseClaim)
        .set({ status: 'CANCELLED', version: sql`${expenseClaim.version} + 1`, updatedAt: new Date() })
        .where(and(eq(expenseClaim.tenantId, tenantId), eq(expenseClaim.id, id)));
      await this.changeLog?.recordChanges(tx, {
        tenantId,
        entityType: 'expense-claim',
        entityId: id,
        entityNo: claim.documentNo,
        changedBy: actorId,
        changes: [{ field: 'status', fieldLabel: '状态', oldValue: statusLabel('DRAFT'), newValue: statusLabel('CANCELLED') }],
      });
      await this.audit.record(tx, {
        tenantId,
        userId: actorId,
        action: 'expense.claim.cancel',
        resourceType: 'expense_claim',
        resourceId: id,
        payload: { documentNo: claim.documentNo },
        ...meta,
      });
      return this.loadDetail(tx, tenantId, id);
    });
  }

  private async loadDetail(tx: Database, tenantId: string, id: string) {
    const [claim] = await tx
      .select({
        id: expenseClaim.id,
        tenantId: expenseClaim.tenantId,
        legalEntityId: expenseClaim.legalEntityId,
        documentNo: expenseClaim.documentNo,
        applicantId: expenseClaim.applicantId,
        applicantName: userAccount.displayName,
        businessDate: expenseClaim.businessDate,
        status: expenseClaim.status,
        totalAmount: expenseClaim.totalAmount,
        remark: expenseClaim.remark,
        workflowInstanceId: expenseClaim.workflowInstanceId,
        createdAt: expenseClaim.createdAt,
        updatedAt: expenseClaim.updatedAt,
      })
      .from(expenseClaim)
      .leftJoin(userAccount, eq(userAccount.id, expenseClaim.applicantId))
      .where(and(eq(expenseClaim.tenantId, tenantId), eq(expenseClaim.id, id)))
      .limit(1);
    if (!claim) throw new NotFoundException({ code: ERROR_CODES.SYSTEM_NOT_FOUND, message: t('err.the-expense-claim-does-not-exist') });
    const lines = await tx
      .select()
      .from(expenseClaimLine)
      .where(eq(expenseClaimLine.claimId, id))
      .orderBy(expenseClaimLine.lineNo);
    return { ...claim, lines };
  }
}

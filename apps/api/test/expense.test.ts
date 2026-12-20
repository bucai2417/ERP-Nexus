import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { beforeAll, describe, expect, it } from 'vitest';
import { PERMISSIONS as P } from '@nexus/shared';
import * as schema from '../src/db/schema';
import type { Database } from '../src/db/client';
import { addMembers } from './members';
import { AuditService } from '../src/modules/platform/audit.service';
import { WorkflowService } from '../src/modules/workflow/workflow.service';
import { ExpenseService } from '../src/modules/expense/expense.service';

const db = drizzle(new PGlite(), { schema }) as unknown as Database;
const audit = new AuditService(db);
const workflow = new WorkflowService(db, audit);
const expenses = new ExpenseService(db, audit, workflow);

let tenantAId = '';
let tenantBId = '';
const applicantId = randomUUID();
const approverId = randomUUID();

beforeAll(async () => {
  await db.execute(sql`set row_security = off`);
  await migrate(db as never, { migrationsFolder: path.resolve(__dirname, '../migrations') });
  const [tA] = await db.insert(schema.tenant).values({ tenantCode: 'EXA', tenantName: '报销租户A' }).returning();
  const [tB] = await db.insert(schema.tenant).values({ tenantCode: 'EXB', tenantName: '报销租户B' }).returning();
  tenantAId = tA.id;
  tenantBId = tB.id;
  await addMembers(db, tenantAId, [applicantId, approverId], [P.EXPENSE_CLAIM_VIEW, P.EXPENSE_CLAIM_MANAGE, P.WORKFLOW_TASK_APPROVE]);
});

describe('费用报销（接审批流）', () => {
  let claimId = '';

  it('创建报销单：服务端合计金额、EC 编号', async () => {
    const claim = await expenses.createClaim(
      tenantAId, applicantId, null,
      {
        businessDate: '2026-12-18',
        remark: '12 月出差报销',
        lines: [
          { expenseType: 'TRAVEL', description: '高铁票', amount: '100.50', occurredDate: '2026-12-10', remark: '' },
          { expenseType: 'MEAL', description: '工作餐', amount: '20.25', occurredDate: '2026-12-10', remark: '' },
        ],
      },
      {},
    );
    claimId = claim.id;
    expect(claim.status).toBe('DRAFT');
    expect(claim.documentNo).toMatch(/^EC-\d{6}-\d{4}$/);
    expect(claim.totalAmount).toBe('120.750000');
    expect(claim.lines).toHaveLength(2);
  });

  it('未配置 EXPENSE_CLAIM 流程时提交被拒绝', async () => {
    await expect(expenses.submitClaim(tenantAId, applicantId, claimId, {})).rejects.toMatchObject({ status: 400 });
  });

  it('发布流程后提交 → 审批中 → 审批通过回写 APPROVED', async () => {
    const def = await workflow.createDefinition(
      tenantAId, applicantId,
      {
        definitionCode: 'WF-EXPENSE', definitionName: '费用报销审批', businessType: 'EXPENSE_CLAIM',
        nodes: [{ key: 'mgr', name: '部门负责人审批', type: 'APPROVAL', mode: 'ANY', assigneeIds: [approverId] }],
      } as never,
      {},
    );
    await workflow.publishDefinition(tenantAId, applicantId, def.id, {});
    const submitted = await expenses.submitClaim(tenantAId, applicantId, claimId, {});
    expect(submitted.status).toBe('PENDING_APPROVAL');
    expect(submitted.workflowInstanceId).toBeTruthy();

    const tasks = await workflow.listMyTasks(tenantAId, approverId, { page: 1, size: 20 });
    const task = tasks.items.find((t) => t.instanceId === submitted.workflowInstanceId)!;
    await workflow.approveTask(tenantAId, approverId, task.id, { comment: '同意报销' }, {});
    const approved = await expenses.getClaim(tenantAId, claimId);
    expect(approved.status).toBe('APPROVED');
  });

  it('撤回后回到 DRAFT；非申请人不能提交；租户隔离', async () => {
    const draft = await expenses.createClaim(
      tenantAId, applicantId, null,
      { businessDate: '2026-12-18', lines: [{ expenseType: 'OFFICE', description: '办公用品', amount: '30', occurredDate: '2026-12-18', remark: '' }] },
      {},
    );
    const submitted = await expenses.submitClaim(tenantAId, applicantId, draft.id, {});
    await workflow.withdrawInstance(tenantAId, applicantId, submitted.workflowInstanceId!, {}, {});
    const afterWithdraw = await expenses.getClaim(tenantAId, draft.id);
    expect(afterWithdraw.status).toBe('DRAFT');
    await expect(expenses.submitClaim(tenantAId, approverId, draft.id, {})).rejects.toMatchObject({ status: 403 });
    expect((await expenses.listClaims(tenantBId, { page: 1, size: 20 })).total).toBe(0);
    expect((await expenses.listClaims(tenantAId, { page: 1, size: 20 })).total).toBe(2);
  });

  it('草稿可取消，已取消不可再提交', async () => {
    const draft = await expenses.createClaim(
      tenantAId, applicantId, null,
      { businessDate: '2026-12-18', lines: [{ expenseType: 'OTHER', description: '其他', amount: '5', occurredDate: '2026-12-18', remark: '' }] },
      {},
    );
    const cancelled = await expenses.cancelClaim(tenantAId, applicantId, draft.id, {});
    expect(cancelled.status).toBe('CANCELLED');
    await expect(expenses.submitClaim(tenantAId, applicantId, draft.id, {})).rejects.toMatchObject({ status: 400 });
  });
});

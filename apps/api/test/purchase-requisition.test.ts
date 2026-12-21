import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { beforeAll, describe, expect, it } from 'vitest';
import type { Database } from '../src/db/client';
import * as schema from '../src/db/schema';
import { material, supplier, tenant } from '../src/db/schema';
import { AuditService } from '../src/modules/platform/audit.service';
import { WorkflowService } from '../src/modules/workflow/workflow.service';
import { PurchaseOrderService } from '../src/modules/purchase/purchase-order.service';
import { PurchaseRequisitionService } from '../src/modules/purchase/purchase-requisition.service';
import { addMembers } from './members';

const memDb = drizzle(new PGlite(), { schema });
const db = memDb as unknown as Database;
const audit = new AuditService(db);
const workflowService = new WorkflowService(db, audit);
const purchaseOrders = new PurchaseOrderService(db, audit, workflowService);
const requisitions = new PurchaseRequisitionService(db, audit, purchaseOrders);

let tenantAId = '';
let tenantBId = '';
let supplierId = '';
let materialId = '';
const actorId = randomUUID();
const approverId = randomUUID();

beforeAll(async () => {
  await memDb.execute(sql`set row_security = off`);
  await migrate(memDb, { migrationsFolder: path.resolve(__dirname, '../migrations') });
  const [tA] = await memDb.insert(tenant).values({ tenantCode: 'PRA', tenantName: '采购申请租户A' }).returning();
  const [tB] = await memDb.insert(tenant).values({ tenantCode: 'PRB', tenantName: '采购申请租户B' }).returning();
  tenantAId = tA.id;
  tenantBId = tB.id;
  await addMembers(db, tenantAId, [actorId, approverId]);
  const [s] = await memDb.insert(supplier).values({ tenantId: tenantAId, supplierCode: 'PS1', supplierName: '申请供应商一' }).returning();
  supplierId = s.id;
  const [m] = await memDb.insert(material).values({ tenantId: tenantAId, materialCode: 'PM1', materialName: '申请物料一' }).returning();
  materialId = m.id;
});

describe('采购申请单', () => {
  it('创建草稿：生成 PR 编号并服务端重算', async () => {
    const row = await requisitions.createRequisition(tenantAId, actorId, null, {
      supplierId, businessDate: '2026-12-21', currency: 'CNY',
      lines: [{ materialId, quantity: '2', unitPrice: '25.500001', taxRate: '0.13' }],
    }, {});
    expect(row.requisitionNo).toMatch(/^PR-\d{6}-\d{4}$/);
    expect(row).toMatchObject({ status: 'DRAFT', totalAmount: '51.000002', taxAmount: '6.630000', supplierName: '申请供应商一' });
    expect(row.lines[0].amount).toBe('51.000002');
  });

  it('编辑草稿保留编号、版本冲突 409', async () => {
    const draft = (await requisitions.listRequisitions(tenantAId, { page: 1, size: 20, status: 'DRAFT' })).items[0];
    const updated = await requisitions.updateDraft(tenantAId, actorId, draft.id, {
      version: draft.version, supplierId, businessDate: '2026-12-22', remark: '调整申请',
      lines: [{ materialId, quantity: '3', unitPrice: '10', taxRate: '0.13' }],
    }, null, {});
    expect(updated).toMatchObject({
      id: draft.id, requisitionNo: draft.requisitionNo, status: 'DRAFT', version: draft.version + 1,
      remark: '调整申请', totalAmount: '30.000000', taxAmount: '3.900000',
    });
    await expect(requisitions.updateDraft(tenantAId, actorId, draft.id, {
      version: draft.version, supplierId, businessDate: '2026-12-22', lines: [{ materialId, quantity: '1', unitPrice: '10' }],
    }, null, {})).rejects.toMatchObject({ status: 409 });
  });

  it('提交后待审批、自审拦截、审批通过转采购订单草稿、重复转单被拒', async () => {
    const draft = (await requisitions.listRequisitions(tenantAId, { page: 1, size: 20, status: 'DRAFT' })).items[0];
    const submitted = await requisitions.submitRequisition(tenantAId, actorId, draft.id, null, {});
    expect(submitted.status).toBe('PENDING_APPROVAL');
    await expect(requisitions.approveRequisition(tenantAId, actorId, draft.id, {}, null, {})).rejects.toMatchObject({ status: 400 });
    const approved = await requisitions.approveRequisition(tenantAId, approverId, draft.id, { reason: '同意采购' }, null, {});
    expect(approved).toMatchObject({ status: 'APPROVED', reviewedBy: approverId, reviewNote: '同意采购' });
    const converted = await requisitions.convertRequisition(tenantAId, actorId, draft.id, null, {});
    expect(converted.status).toBe('CONVERTED');
    expect(converted.convertedOrderId).toBeTruthy();
    expect(converted.convertedOrderNo).toMatch(/^PO-\d{6}-\d{4}$/);
    const order = await purchaseOrders.getPurchaseOrder(tenantAId, converted.convertedOrderId!);
    expect(order).toMatchObject({ supplierId, status: 'DRAFT', totalAmount: '30.000000' });
    expect(order.lines[0]).toMatchObject({ materialId, quantity: '3.000000', unitPrice: '10.000000' });
    expect(order.remark).toContain(draft.requisitionNo);
    await expect(requisitions.convertRequisition(tenantAId, actorId, draft.id, null, {})).rejects.toMatchObject({ status: 400 });
  });

  it('驳回需原因且不动库存；取消；租户隔离', async () => {
    const row = await requisitions.createRequisition(tenantAId, actorId, null, {
      supplierId, businessDate: '2026-12-21', lines: [{ materialId, quantity: '1', unitPrice: '5' }],
    }, {});
    await requisitions.submitRequisition(tenantAId, actorId, row.id, null, {});
    await expect(requisitions.rejectRequisition(tenantAId, approverId, row.id, { reason: '' }, null, {})).rejects.toMatchObject({ status: 400 });
    const rejected = await requisitions.rejectRequisition(tenantAId, approverId, row.id, { reason: '需求不明确' }, null, {});
    expect(rejected).toMatchObject({ status: 'REJECTED', reviewNote: '需求不明确' });
    const draft = await requisitions.createRequisition(tenantAId, actorId, null, {
      supplierId, businessDate: '2026-12-21', lines: [{ materialId, quantity: '1', unitPrice: '5' }],
    }, {});
    expect((await requisitions.cancelRequisition(tenantAId, actorId, draft.id, null, {})).status).toBe('CANCELLED');
    expect((await requisitions.listRequisitions(tenantBId, { page: 1, size: 20 })).total).toBe(0);
    await expect(requisitions.getRequisition(tenantBId, draft.id)).rejects.toMatchObject({ status: 404 });
  });
});

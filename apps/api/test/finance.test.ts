import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { eq, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { beforeAll, describe, expect, it } from 'vitest';
import * as schema from '../src/db/schema';
import type { Database } from '../src/db/client';
import { AuditService } from '../src/modules/platform/audit.service';
import { FinanceService } from '../src/modules/finance/finance.service';

const memory = drizzle(new PGlite(), { schema });
const db = memory as unknown as Database;
const service = new FinanceService(db, new AuditService(db));
const actorId = randomUUID();
const approverId = randomUUID();

let tenantAId = '';
let tenantBId = '';
let salesId = '';
let purchaseId = '';

beforeAll(async () => {
  await memory.execute(sql`set row_security = off`);
  await migrate(memory, { migrationsFolder: path.resolve(__dirname, '../migrations') });
  const [tA] = await memory.insert(schema.tenant).values({ tenantCode: 'FINA', tenantName: '财务租户A' }).returning();
  const [tB] = await memory.insert(schema.tenant).values({ tenantCode: 'FINB', tenantName: '财务租户B' }).returning();
  tenantAId = tA.id;
  tenantBId = tB.id;
  const [c] = await memory.insert(schema.customer).values({ tenantId: tA.id, customerCode: 'C1', customerName: '客户一' }).returning();
  const [s] = await memory.insert(schema.supplier).values({ tenantId: tA.id, supplierCode: 'S1', supplierName: '供应商一' }).returning();
  const [so] = await memory
    .insert(schema.salesOrder)
    .values({ tenantId: tA.id, documentNo: 'SO-202612-0001', customerId: c.id, businessDate: '2026-12-18', totalAmount: '100.000000', status: 'APPROVED' })
    .returning();
  salesId = so.id;
  const [po] = await memory
    .insert(schema.purchaseOrder)
    .values({ tenantId: tA.id, documentNo: 'PO-202612-0001', supplierId: s.id, businessDate: '2026-12-18', totalAmount: '80.000000', status: 'APPROVED' })
    .returning();
  purchaseId = po.id;
  await memory.insert(schema.salesOrder).values({ tenantId: tA.id, documentNo: 'SO-202612-0002', customerId: c.id, businessDate: '2026-12-18', totalAmount: '999.000000', status: 'DRAFT' });
});

describe('财务：应收应付与收付款', () => {
  it('汇总只统计已批准/完成单据，草稿不计入', async () => {
    const s = await service.getSummary(tenantAId, null);
    expect(s.receivableTotal).toBe('100.000000');
    expect(s.payableTotal).toBe('80.000000');
    expect(s.receivedTotal).toBe('0.000000');
    expect(s.collectionRate).toBe('0.0');
    const recv = await service.listReceivables(tenantAId, null, { page: 1, size: 20 });
    expect(recv.total).toBe(1);
    expect(recv.items[0].documentNo).toBe('SO-202612-0001');
    expect(recv.items[0].paymentStatus).toBe('UNPAID');
    expect(recv.items[0].outstandingAmount).toBe('100.000000');
  });

  it('部分收款 → 台账 PARTIAL，汇总回款率更新；审计写入', async () => {
    const payment = await service.createPayment(
      tenantAId, actorId, null,
      { direction: 'RECEIPT', sourceType: 'SALES_ORDER', sourceId: salesId, amount: '30.000000', paymentDate: '2026-12-18', method: 'TRANSFER' },
      {},
    );
    expect(payment.paymentNo).toMatch(/^RC-\d{6}-\d{4}$/);
    expect(payment.outstandingAfter).toBe('70.000000');
    const s = await service.getSummary(tenantAId, null);
    expect(s.receivedTotal).toBe('30.000000');
    expect(s.receivableOutstanding).toBe('70.000000');
    expect(s.collectionRate).toBe('30.0');
    const recv = await service.listReceivables(tenantAId, null, { page: 1, size: 20 });
    expect(recv.items[0].paymentStatus).toBe('PARTIAL');
    expect(recv.items[0].paidAmount).toBe('30.000000');
    const audits = await memory.select().from(schema.auditEvent);
    expect(audits.some((a) => a.action === 'finance.payment.create')).toBe(true);
  });

  it('超额收款被拒、方向与来源不匹配被拒', async () => {
    await expect(
      service.createPayment(tenantAId, actorId, null, { direction: 'RECEIPT', sourceType: 'SALES_ORDER', sourceId: salesId, amount: '70.000001', paymentDate: '2026-12-18' }, {}),
    ).rejects.toMatchObject({ status: 400 });
    await expect(
      service.createPayment(tenantAId, actorId, null, { direction: 'PAYMENT', sourceType: 'SALES_ORDER', sourceId: salesId, amount: '1', paymentDate: '2026-12-18' }, {}),
    ).rejects.toMatchObject({ status: 400 });
  });

  it('付清后 PAID；付款待审批、驳回释放、自审拦截，审批通过后才计入已付', async () => {
    await service.createPayment(tenantAId, actorId, null, { direction: 'RECEIPT', sourceType: 'SALES_ORDER', sourceId: salesId, amount: '70.000000', paymentDate: '2026-12-18' }, {});
    const recv = await service.listReceivables(tenantAId, null, { page: 1, size: 20 });
    expect(recv.items[0].paymentStatus).toBe('PAID');
    expect(recv.items[0].outstandingAmount).toBe('0.000000');

    const pending = await service.createPayment(tenantAId, actorId, null, { direction: 'PAYMENT', sourceType: 'PURCHASE_ORDER', sourceId: purchaseId, amount: '80.000000', paymentDate: '2026-12-18' }, {});
    expect(pending.paymentNo).toMatch(/^PM-\d{6}-\d{4}$/);
    expect(pending.status).toBe('PENDING_APPROVAL');
    let s = await service.getSummary(tenantAId, null);
    expect(s.payableOutstanding).toBe('80.000000');
    expect(s.paidTotal).toBe('0.000000');
    await expect(service.approvePayment(tenantAId, actorId, pending.id, {}, {})).rejects.toMatchObject({ status: 400 });
    await expect(service.rejectPayment(tenantAId, approverId, pending.id, { reason: '' }, {})).rejects.toMatchObject({ status: 400 });
    const rejected = await service.rejectPayment(tenantAId, approverId, pending.id, { reason: '收款账户有误' }, {});
    expect(rejected).toMatchObject({ status: 'REJECTED', reviewedBy: approverId, reviewNote: '收款账户有误' });
    s = await service.getSummary(tenantAId, null);
    expect(s.payableOutstanding).toBe('80.000000');
    expect(s.paidTotal).toBe('0.000000');

    const resubmitted = await service.createPayment(tenantAId, actorId, null, { direction: 'PAYMENT', sourceType: 'PURCHASE_ORDER', sourceId: purchaseId, amount: '80.000000', paymentDate: '2026-12-18' }, {});
    await expect(service.approvePayment(tenantAId, actorId, resubmitted.id, {}, {})).rejects.toMatchObject({ status: 400 });
    const approved = await service.approvePayment(tenantAId, approverId, resubmitted.id, { reason: '同意付款' }, {});
    expect(approved).toMatchObject({ status: 'APPROVED', reviewedBy: approverId, reviewNote: '同意付款', outstandingAfter: '0.000000' });
    s = await service.getSummary(tenantAId, null);
    expect(s.payableOutstanding).toBe('0.000000');
    expect(s.paidTotal).toBe('80.000000');
    await expect(service.approvePayment(tenantAId, approverId, resubmitted.id, {}, {})).rejects.toMatchObject({ status: 400 });
  });

  it('租户隔离：B 看不到 A 的台账与汇总，也不能给 A 的订单登记', async () => {
    const s = await service.getSummary(tenantBId, null);
    expect(s.receivableTotal).toBe('0.000000');
    expect((await service.listPayments(tenantBId, null, { page: 1, size: 20 })).total).toBe(0);
    await expect(
      service.createPayment(tenantBId, actorId, null, { direction: 'RECEIPT', sourceType: 'SALES_ORDER', sourceId: salesId, amount: '1', paymentDate: '2026-12-18' }, {}),
    ).rejects.toMatchObject({ status: 404 });
  });
});

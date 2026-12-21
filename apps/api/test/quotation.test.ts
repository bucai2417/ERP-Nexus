import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { beforeAll, describe, expect, it } from 'vitest';
import type { Database } from '../src/db/client';
import * as schema from '../src/db/schema';
import { customer, material, tenant } from '../src/db/schema';
import { AuditService } from '../src/modules/platform/audit.service';
import { WorkflowService } from '../src/modules/workflow/workflow.service';
import { SalesOrderService } from '../src/modules/sales/sales-order.service';
import { QuotationService } from '../src/modules/sales/quotation.service';
import { addMembers } from './members';

const memDb = drizzle(new PGlite(), { schema });
const db = memDb as unknown as Database;
const audit = new AuditService(db);
const workflowService = new WorkflowService(db, audit);
const salesService = new SalesOrderService(db, audit, workflowService);
const quotations = new QuotationService(db, audit, salesService);

let tenantAId = '';
let tenantBId = '';
let customerId = '';
let materialId = '';
const actorId = randomUUID();

beforeAll(async () => {
  await memDb.execute(sql`set row_security = off`);
  await migrate(memDb, { migrationsFolder: path.resolve(__dirname, '../migrations') });
  const [tA] = await memDb.insert(tenant).values({ tenantCode: 'QTA', tenantName: '报价租户A' }).returning();
  const [tB] = await memDb.insert(tenant).values({ tenantCode: 'QTB', tenantName: '报价租户B' }).returning();
  tenantAId = tA.id;
  tenantBId = tB.id;
  await addMembers(db, tenantAId, [actorId]);
  const [c] = await memDb.insert(customer).values({ tenantId: tenantAId, customerCode: 'QC1', customerName: '报价客户一' }).returning();
  customerId = c.id;
  const [m] = await memDb.insert(material).values({ tenantId: tenantAId, materialCode: 'QM1', materialName: '报价产品一' }).returning();
  materialId = m.id;
});

describe('销售报价单', () => {
  it('创建草稿：生成 QT 编号并服务端重算金额', async () => {
    const quote = await quotations.createQuotation(tenantAId, actorId, null, {
      customerId, businessDate: '2026-12-21', validUntil: '2027-01-20', currency: 'CNY',
      lines: [{ materialId, quantity: '2', unitPrice: '25.500001', taxRate: '0.13' }],
    }, {});
    expect(quote.quotationNo).toMatch(/^QT-\d{6}-\d{4}$/);
    expect(quote).toMatchObject({ status: 'DRAFT', totalAmount: '51.000002', taxAmount: '6.630000', customerName: '报价客户一' });
    expect(quote.lines).toHaveLength(1);
    expect(quote.lines[0].amount).toBe('51.000002');
  });

  it('编辑草稿保留编号、重算金额、版本冲突 409、非法日期 400', async () => {
    const list = await quotations.listQuotations(tenantAId, { page: 1, size: 20, keyword: '报价客户一' });
    const draft = list.items.find((item) => item.status === 'DRAFT')!;
    const updated = await quotations.updateDraft(tenantAId, actorId, draft.id, {
      version: draft.version, customerId, businessDate: '2026-12-22', validUntil: '', currency: 'USD', remark: '调整报价',
      lines: [{ materialId, quantity: '3', unitPrice: '10', taxRate: '0.13' }],
    }, null, {});
    expect(updated).toMatchObject({
      id: draft.id, quotationNo: draft.quotationNo, version: draft.version + 1, status: 'DRAFT',
      currency: 'USD', remark: '调整报价', totalAmount: '30.000000', taxAmount: '3.900000',
    });
    await expect(quotations.updateDraft(tenantAId, actorId, draft.id, {
      version: draft.version, customerId, businessDate: '2026-12-22', lines: [{ materialId, quantity: '1', unitPrice: '10' }],
    }, null, {})).rejects.toMatchObject({ status: 409 });
    await expect(quotations.updateDraft(tenantAId, actorId, draft.id, {
      version: updated.version, customerId, businessDate: '2026-12-22', validUntil: '2026-12-01',
      lines: [{ materialId, quantity: '1', unitPrice: '10' }],
    }, null, {})).rejects.toMatchObject({ status: 400 });
    expect(await quotations.getQuotation(tenantAId, draft.id)).toEqual(updated);
  });

  it('发送后不可编辑，接受生成销售订单草稿，重复接受被拒', async () => {
    const list = await quotations.listQuotations(tenantAId, { page: 1, size: 20, status: 'DRAFT' });
    const draft = list.items[0];
    const sent = await quotations.sendQuotation(tenantAId, actorId, draft.id, null, {});
    expect(sent.status).toBe('SENT');
    await expect(quotations.updateDraft(tenantAId, actorId, draft.id, {
      version: sent.version, customerId, businessDate: '2026-12-22', lines: [{ materialId, quantity: '1', unitPrice: '10' }],
    }, null, {})).rejects.toMatchObject({ status: 400 });

    const accepted = await quotations.acceptQuotation(tenantAId, actorId, draft.id, null, {});
    expect(accepted.status).toBe('ACCEPTED');
    expect(accepted.convertedOrderId).toBeTruthy();
    expect(accepted.convertedOrderNo).toMatch(/^SO-\d{6}-\d{4}$/);
    const order = await salesService.getSalesOrder(tenantAId, accepted.convertedOrderId!);
    expect(order).toMatchObject({ customerId, status: 'DRAFT', currency: 'USD', totalAmount: '30.000000' });
    expect(order.lines[0]).toMatchObject({ materialId, quantity: '3.000000', unitPrice: '10.000000' });
    expect(order.remark).toContain(draft.quotationNo);
    await expect(quotations.acceptQuotation(tenantAId, actorId, draft.id, null, {})).rejects.toMatchObject({ status: 400 });
  });

  it('取消后不可发送；租户隔离', async () => {
    const quote = await quotations.createQuotation(tenantAId, actorId, null, {
      customerId, businessDate: '2026-12-21', lines: [{ materialId, quantity: '1', unitPrice: '5' }],
    }, {});
    const cancelled = await quotations.cancelQuotation(tenantAId, actorId, quote.id, null, {});
    expect(cancelled.status).toBe('CANCELLED');
    await expect(quotations.sendQuotation(tenantAId, actorId, quote.id, null, {})).rejects.toMatchObject({ status: 400 });
    expect((await quotations.listQuotations(tenantBId, { page: 1, size: 20 })).total).toBe(0);
    await expect(quotations.getQuotation(tenantBId, quote.id)).rejects.toMatchObject({ status: 404 });
  });
});

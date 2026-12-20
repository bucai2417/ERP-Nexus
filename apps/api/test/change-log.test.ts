import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { beforeAll, describe, expect, it } from 'vitest';
import * as schema from '../src/db/schema';
import type { Database } from '../src/db/client';
import { AuditService } from '../src/modules/platform/audit.service';
import { ChangeLogService } from '../src/modules/platform/change-log.service';
import { MasterDataService } from '../src/modules/masterdata/masterdata.service';
import { SalesOrderService } from '../src/modules/sales/sales-order.service';
import { ExpenseService } from '../src/modules/expense/expense.service';
import { WorkflowService } from '../src/modules/workflow/workflow.service';

const db = drizzle(new PGlite(), { schema }) as unknown as Database;
const audit = new AuditService(db);
const changeLog = new ChangeLogService(db);
const masterdata = new MasterDataService(db, audit, changeLog);
const workflow = new WorkflowService(db, audit, changeLog);
const sales = new SalesOrderService(db, audit, workflow, changeLog);
const expenses = new ExpenseService(db, audit, workflow, changeLog);

let tenantAId = '';
let tenantBId = '';
let actorId = '';
let customerId = '';

beforeAll(async () => {
  await db.execute(sql`set row_security = off`);
  await migrate(db as never, { migrationsFolder: path.resolve(__dirname, '../migrations') });
  const [tA] = await db.insert(schema.tenant).values({ tenantCode: 'CLA', tenantName: '变更租户A' }).returning();
  const [tB] = await db.insert(schema.tenant).values({ tenantCode: 'CLB', tenantName: '变更租户B' }).returning();
  tenantAId = tA.id;
  tenantBId = tB.id;
  actorId = randomUUID();
  await db.insert(schema.userAccount).values({ id: actorId, loginName: 'change_actor', displayName: '变更操作员', passwordHash: 'x' });
  const [c] = await db.insert(schema.customer).values({
    tenantId: tA.id,
    customerCode: 'CC-1',
    customerName: '原客户名',
    creditLimit: '1000',
    currency: 'CNY',
  }).returning();
  customerId = c.id;
});

describe('字段级变更历史', () => {
  it('主数据更新只记录实际变化字段，带操作人与租户隔离', async () => {
    await masterdata.updateCustomer(tenantAId, actorId, customerId, { customerName: '新客户名', creditLimit: '2000' }, {});
    const list = await changeLog.list(tenantAId, { entityType: 'customer', entityId: customerId });
    expect(list.items.map((i) => i.field).sort()).toEqual(['creditLimit', 'customerName']);
    const nameEntry = list.items.find((i) => i.field === 'customerName')!;
    expect(nameEntry.oldValue).toBe('原客户名');
    expect(nameEntry.newValue).toBe('新客户名');
    expect(nameEntry.fieldLabel).toBe('客户名称');
    expect(nameEntry.entityNo).toBe('CC-1');
    expect(nameEntry.changedByName).toBe('变更操作员');

    // 无变化更新不产生新记录
    const before = list.total;
    await masterdata.updateCustomer(tenantAId, actorId, customerId, { customerName: '新客户名' }, {});
    const after = await changeLog.list(tenantAId, { entityType: 'customer', entityId: customerId });
    expect(after.total).toBe(before);

    // 租户隔离
    const other = await changeLog.list(tenantBId, { entityType: 'customer', entityId: customerId });
    expect(other.total).toBe(0);
  });

  it('销售订单与费用报销的状态流转写入变更历史', async () => {
    const [m] = await db.insert(schema.material).values({
      tenantId: tenantAId, materialCode: 'CM-1', materialName: '变更物料', materialType: 'GOODS',
    }).returning();
    const order = await sales.createSalesOrder(tenantAId, actorId, {
      customerId,
      businessDate: '2026-12-19',
      lines: [{ materialId: m.id, quantity: '2', unitPrice: '10', taxRate: '0' }],
    }, null, {});
    await sales.cancelSalesOrder(tenantAId, actorId, order.id, {});
    const orderLog = await changeLog.list(tenantAId, { entityType: 'sales-order', entityId: order.id });
    expect(orderLog.total).toBe(1);
    expect(orderLog.items[0]).toMatchObject({ field: 'status', fieldLabel: '状态', oldValue: '草稿', newValue: '已取消' });
    expect(orderLog.items[0].changedByName).toBe('变更操作员');
    expect(orderLog.items[0].entityNo).toBe(order.documentNo);

    const claim = await expenses.createClaim(tenantAId, actorId, null, {
      businessDate: '2026-12-19',
      lines: [{ expenseType: 'TRAVEL', description: '出差', amount: '100', occurredDate: '2026-12-18' }],
    }, {});
    await expenses.cancelClaim(tenantAId, actorId, claim.id, {});
    const claimLog = await changeLog.list(tenantAId, { entityType: 'expense-claim', entityId: claim.id });
    expect(claimLog.items[0]).toMatchObject({ oldValue: '草稿', newValue: '已取消' });
  });
});

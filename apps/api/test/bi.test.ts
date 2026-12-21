import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { eq, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { beforeAll, describe, expect, it } from 'vitest';
import type { Database } from '../src/db/client';
import * as schema from '../src/db/schema';
import { PERMISSIONS } from '@nexus/shared';
import { AuditService } from '../src/modules/platform/audit.service';
import { FinanceService } from '../src/modules/finance/finance.service';
import { InventoryService } from '../src/modules/inventory/inventory.service';
import { BiService } from '../src/modules/insights/bi.service';

const memDb = drizzle(new PGlite(), { schema });
const db = memDb as unknown as Database;
const audit = new AuditService(db);
const financeService = new FinanceService(db, audit);
const inventoryService = new InventoryService(db, audit);
const bi = new BiService(db, financeService, inventoryService);

let tenantAId = '';
let tenantBId = '';
let customerId = '';
let supplierId = '';
let materialId = '';
let warehouseId = '';
let salesOrderId = '';
const actorId = randomUUID();
const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Shanghai' }).format(new Date());
const currentMonth = today.slice(0, 7);
const prevDate = new Date(`${currentMonth}-15T00:00:00Z`);
prevDate.setUTCMonth(prevDate.getUTCMonth() - 1);
const previousMonthDate = prevDate.toISOString().slice(0, 10);

beforeAll(async () => {
  await memDb.execute(sql`set row_security = off`);
  await migrate(memDb, { migrationsFolder: path.resolve(__dirname, '../migrations') });
  const [tA] = await memDb.insert(schema.tenant).values({ tenantCode: 'BIA', tenantName: 'BI租户A' }).returning();
  const [tB] = await memDb.insert(schema.tenant).values({ tenantCode: 'BIB', tenantName: 'BI租户B' }).returning();
  tenantAId = tA.id;
  tenantBId = tB.id;
  const [c] = await memDb.insert(schema.customer).values({ tenantId: tenantAId, customerCode: 'BIC1', customerName: 'BI客户' }).returning();
  customerId = c.id;
  const [s] = await memDb.insert(schema.supplier).values({ tenantId: tenantAId, supplierCode: 'BIS1', supplierName: 'BI供应商' }).returning();
  supplierId = s.id;
  const [m] = await memDb.insert(schema.material).values({ tenantId: tenantAId, materialCode: 'BIM1', materialName: 'BI物料' }).returning();
  materialId = m.id;
  const [w] = await memDb.insert(schema.warehouse).values({ tenantId: tenantAId, warehouseCode: 'BIW1', warehouseName: 'BI仓' }).returning();
  warehouseId = w.id;
  await inventoryService.createMovement(tenantAId, actorId, {
    warehouseId, materialId, direction: 'IN', quantity: '10', unitCost: '5', businessType: 'PURCHASE_IN', businessDate: today,
  }, {});
  await memDb.update(schema.inventoryBalance).set({ reservedQty: '12' })
    .where(eq(schema.inventoryBalance.tenantId, tenantAId));

  const [sales] = await memDb.insert(schema.salesOrder).values({
    tenantId: tenantAId, documentNo: 'SO-BI-1', customerId, businessDate: today, status: 'APPROVED',
    totalAmount: '1000.000000', taxAmount: '0',
  }).returning();
  salesOrderId = sales.id;
  await memDb.insert(schema.salesOrder).values([
    { tenantId: tenantAId, documentNo: 'SO-BI-2', customerId, businessDate: previousMonthDate, status: 'COMPLETED', totalAmount: '500.000000', taxAmount: '0' },
    { tenantId: tenantAId, documentNo: 'SO-BI-3', customerId, businessDate: today, status: 'DRAFT', totalAmount: '100.000000', taxAmount: '0' },
  ]);
  const [purchase] = await memDb.insert(schema.purchaseOrder).values({
    tenantId: tenantAId, documentNo: 'PO-BI-1', supplierId, businessDate: today, status: 'APPROVED',
    totalAmount: '700.000000', taxAmount: '0',
  }).returning();
  await memDb.insert(schema.purchaseOrder).values({
    tenantId: tenantAId, documentNo: 'PO-BI-2', supplierId, businessDate: today, status: 'PENDING_APPROVAL', totalAmount: '100.000000', taxAmount: '0',
  });
  await memDb.insert(schema.financePayment).values([
    {
      tenantId: tenantAId, paymentNo: 'RC-BI-1', direction: 'RECEIPT', sourceType: 'SALES_ORDER',
      sourceId: salesOrderId, sourceNo: 'SO-BI-1', amount: '200.000000', paymentDate: today,
    },
    {
      tenantId: tenantAId, paymentNo: 'PM-BI-1', direction: 'PAYMENT', sourceType: 'PURCHASE_ORDER',
      sourceId: purchase.id, sourceNo: 'PO-BI-1', amount: '300.000000', paymentDate: today,
    },
  ]);
});

describe('BI 分析总览', () => {
  it('返回 12 个月趋势、状态分布、排行、财务与库存，并按租户隔离', async () => {
    const overview = await bi.overview({ tenantId: tenantAId, userId: actorId, permissions: Object.values(PERMISSIONS), legalEntityId: null });
    expect(overview.period.months).toHaveLength(12);
    expect(overview.sales?.trend.find((point) => point.month === currentMonth)?.amount).toBe('1000.000000');
    expect(overview.sales?.trend.find((point) => point.month === previousMonthDate.slice(0, 7))?.amount).toBe('500.000000');
    expect(overview.sales?.statusCounts.find((row) => row.status === 'DRAFT')?.count).toBe(1);
    expect(overview.sales?.topCustomers[0]).toMatchObject({ name: 'BI客户', amount: '1500.000000', orders: 2 });
    expect(overview.purchase?.trend.find((point) => point.month === currentMonth)?.amount).toBe('700.000000');
    expect(overview.purchase?.statusCounts.find((row) => row.status === 'PENDING_APPROVAL')?.count).toBe(1);
    expect(overview.purchase?.topSuppliers[0]).toMatchObject({ name: 'BI供应商', amount: '700.000000', orders: 1 });
    expect(overview.finance).toMatchObject({
      receivableTotal: '1500.000000', receivedTotal: '200.000000', receivableOutstanding: '1300.000000',
      payableTotal: '700.000000', paidTotal: '300.000000', payableOutstanding: '400.000000',
    });
    expect(overview.finance?.receivablesAging.find((row) => row.bucket === '0-30 天')?.amount).toBe('800.000000');
    expect(overview.finance?.receivablesAging.find((row) => row.bucket === '31-60 天')?.amount).toBe('500.000000');
    expect(overview.finance?.payablesAging.find((row) => row.bucket === '0-30 天')?.amount).toBe('400.000000');
    expect(overview.inventory?.totalValue).toBe('50.000000');
    expect(overview.inventory?.summary).toMatchObject({
      warehouseCount: 1, balanceCount: 1, transactionCount: 1, lowStockCount: 1,
      quantityByUnit: [{ unit: 'PCS', quantity: '10.000000' }],
    });
    expect(overview.inventory?.warehouseValues[0]).toMatchObject({ warehouseName: 'BI仓', value: '50.000000', qty: '10.000000' });
    expect(overview.inventory?.lowStock[0]).toMatchObject({ materialCode: 'BIM1', available: '-2.000000' });

    const other = await bi.overview({ tenantId: tenantBId, userId: actorId, permissions: Object.values(PERMISSIONS), legalEntityId: null });
    expect(other.sales?.trend.every((point) => point.amount === '0.000000')).toBe(true);
    expect(other.sales?.topCustomers).toEqual([]);
    expect(other.purchase?.trend.every((point) => point.amount === '0.000000')).toBe(true);
    expect(other.purchase?.topSuppliers).toEqual([]);
    expect(other.finance).toMatchObject({ receivableTotal: '0.000000', payableTotal: '0.000000' });
    expect(other.inventory?.totalValue).toBe('0.000000');
  });

  it('按权限裁剪数据域', async () => {
    const salesOnly = await bi.overview({
      tenantId: tenantAId, userId: actorId,
      permissions: [PERMISSIONS.REPORT_DASHBOARD_VIEW, PERMISSIONS.SALES_ORDER_VIEW], legalEntityId: null,
    });
    expect(salesOnly.sales).not.toBeNull();
    expect(salesOnly.purchase).toBeNull();
    expect(salesOnly.finance).toBeNull();
    expect(salesOnly.inventory).toBeNull();

    const noDomains = await bi.overview({
      tenantId: tenantAId, userId: actorId, permissions: [PERMISSIONS.REPORT_DASHBOARD_VIEW], legalEntityId: null,
    });
    expect(noDomains.sales).toBeNull();
    expect(noDomains.purchase).toBeNull();
    expect(noDomains.finance).toBeNull();
    expect(noDomains.inventory).toBeNull();
  });
});

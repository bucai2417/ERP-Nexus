import path from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { beforeAll, describe, expect, it } from 'vitest';
import * as schema from '../src/db/schema';
import type { Database } from '../src/db/client';
import { AlertsService } from '../src/modules/alerts/alerts.service';

const db = drizzle(new PGlite(), { schema }) as unknown as Database;
const service = new AlertsService(db);

const today = new Date().toISOString().slice(0, 10);
const month = today.slice(0, 7);
const lastMonthDate = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5)) - 2, 15));
const lastMonth = lastMonthDate.toISOString().slice(0, 10);
let tenantId = '';

beforeAll(async () => {
  await db.execute(sql`set row_security = off`);
  await migrate(db as never, { migrationsFolder: path.resolve(__dirname, '../migrations') });
  const [t] = await db.insert(schema.tenant).values({ tenantCode: 'SMA', tenantName: '智能预警租户' }).returning();
  tenantId = t.id;
});

describe('智能预警：销售下滑、客户集中、库存呆滞', () => {
  it('上月有销售而本月无订单时提示下滑；本月单客户占比过高时提示集中', async () => {
    const [c1] = await db.insert(schema.customer).values({ tenantId, customerCode: 'SMA-C1', customerName: '大客户' }).returning();
    const [c2] = await db.insert(schema.customer).values({ tenantId, customerCode: 'SMA-C2', customerName: '小客户' }).returning();
    const [c3] = await db.insert(schema.customer).values({ tenantId, customerCode: 'SMA-C3', customerName: '中客户' }).returning();
    await db.insert(schema.salesOrder).values([
      { tenantId, documentNo: 'SO-SMA-PREV', customerId: c1.id, businessDate: lastMonth, status: 'COMPLETED', totalAmount: '1000', taxAmount: '0' },
    ]);
    let items = (await service.list(tenantId)).items;
    expect(items.find((i) => i.type === 'SALES_DROP')).toMatchObject({ severity: 'CRITICAL', link: '/reports' });
    expect(items.find((i) => i.type === 'SALES_DROP')!.title).toContain('100.0%');
    expect(items.some((i) => i.type === 'CUSTOMER_CONCENTRATED')).toBe(false);

    // 本月 90 / 10：下滑 90%，且大客户占 90%
    await db.insert(schema.salesOrder).values([
      { tenantId, documentNo: 'SO-SMA-CUR-1', customerId: c1.id, businessDate: today, status: 'APPROVED', totalAmount: '90', taxAmount: '0' },
      { tenantId, documentNo: 'SO-SMA-CUR-2', customerId: c2.id, businessDate: today, status: 'APPROVED', totalAmount: '10', taxAmount: '0' },
    ]);
    items = (await service.list(tenantId)).items;
    expect(items.find((i) => i.type === 'SALES_DROP')).toMatchObject({ severity: 'CRITICAL' });
    expect(items.find((i) => i.type === 'CUSTOMER_CONCENTRATED')).toMatchObject({ severity: 'WARNING', link: '/sales/orders' });
    expect(items.find((i) => i.type === 'CUSTOMER_CONCENTRATED')!.title).toContain('90.0%');

    // 补齐到与上月持平 → 不再提示下滑；此时客户乙占 920/1010，集中预警转移到客户乙
    await db.insert(schema.salesOrder).values([
      { tenantId, documentNo: 'SO-SMA-CUR-3', customerId: c2.id, businessDate: today, status: 'APPROVED', totalAmount: '910', taxAmount: '0' },
    ]);
    items = (await service.list(tenantId)).items;
    expect(items.some((i) => i.type === 'SALES_DROP')).toBe(false);
    expect(items.find((i) => i.type === 'CUSTOMER_CONCENTRATED')!.title).toContain('小客户');

    // 分散到三家客户（1000 / 1400 / 1500，最大占比 38.5%）→ 不再提示集中
    await db.insert(schema.salesOrder).values([
      { tenantId, documentNo: 'SO-SMA-CUR-4', customerId: c1.id, businessDate: today, status: 'APPROVED', totalAmount: '910', taxAmount: '0' },
      { tenantId, documentNo: 'SO-SMA-CUR-5', customerId: c2.id, businessDate: today, status: 'APPROVED', totalAmount: '480', taxAmount: '0' },
      { tenantId, documentNo: 'SO-SMA-CUR-6', customerId: c3.id, businessDate: today, status: 'APPROVED', totalAmount: '1500', taxAmount: '0' },
    ]);
    items = (await service.list(tenantId)).items;
    expect(items.some((i) => i.type === 'SALES_DROP')).toBe(false);
    expect(items.some((i) => i.type === 'CUSTOMER_CONCENTRATED')).toBe(false);
  });

  it('有结存但长期无流水的仓库物料提示呆滞；近期有流水则不提示', async () => {
    const [wh] = await db.insert(schema.warehouse).values({ tenantId, warehouseCode: 'SMA-W1', warehouseName: '呆滞仓' }).returning();
    const [stale] = await db.insert(schema.material).values({ tenantId, materialCode: 'SMA-M-STALE', materialName: '呆滞物料' }).returning();
    const [active] = await db.insert(schema.material).values({ tenantId, materialCode: 'SMA-M-ACTIVE', materialName: '流动物料' }).returning();
    const [zero] = await db.insert(schema.material).values({ tenantId, materialCode: 'SMA-M-ZERO', materialName: '零库存物料' }).returning();
    await db.insert(schema.inventoryBalance).values([
      { tenantId, warehouseId: wh.id, materialId: stale.id, qty: '7' },
      { tenantId, warehouseId: wh.id, materialId: active.id, qty: '7' },
      { tenantId, warehouseId: wh.id, materialId: zero.id, qty: '0' },
    ]);
    await db.insert(schema.inventoryTransaction).values({
      tenantId, warehouseId: wh.id, materialId: active.id, businessType: 'OTHER', direction: 'IN', quantity: '7',
      businessDate: today, createdAt: new Date(),
    });
    const items = (await service.list(tenantId)).items.filter((i) => i.type === 'STOCK_STALE');
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ severity: 'INFO', link: '/inventory' });
    expect(items[0].title).toContain('呆滞物料');
  });
});

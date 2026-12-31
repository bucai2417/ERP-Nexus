import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { beforeAll, describe, expect, it } from 'vitest';
import * as schema from '../src/db/schema';
import type { Database } from '../src/db/client';
import { AlertsService } from '../src/modules/alerts/alerts.service';

const memDb = drizzle(new PGlite(), { schema });
const db = memDb as unknown as Database;
const service = new AlertsService(db);

function addDays(base: Date, days: number): string {
  const d = new Date(base.getTime());
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

const today = new Date();
let tenantAId = '';
let tenantBId = '';

beforeAll(async () => {
  await memDb.execute(sql`set row_security = off`);
  await migrate(memDb, { migrationsFolder: path.resolve(__dirname, '../migrations') });
  const [tA] = await memDb.insert(schema.tenant).values({ tenantCode: 'ALA', tenantName: '预警租户A' }).returning();
  const [tB] = await memDb.insert(schema.tenant).values({ tenantCode: 'ALB', tenantName: '预警租户B' }).returning();
  tenantAId = tA.id;
  tenantBId = tB.id;

  const [wh] = await memDb.insert(schema.warehouse).values({ tenantId: tenantAId, warehouseCode: 'W1', warehouseName: '主仓' }).returning();
  const [m1] = await memDb.insert(schema.material).values({ tenantId: tenantAId, materialCode: 'M1', materialName: '低库存物料', uomCode: 'PCS', safetyStock: '1' }).returning();
  const [m2] = await memDb.insert(schema.material).values({ tenantId: tenantAId, materialCode: 'M2', materialName: '满仓物料', uomCode: 'PCS', safetyStock: '1' }).returning();
  await memDb.insert(schema.inventoryBalance).values([
    { tenantId: tenantAId, warehouseId: wh.id, materialId: m1.id, qty: '0', reservedQty: '0' },
    { tenantId: tenantAId, warehouseId: wh.id, materialId: m2.id, qty: '5', reservedQty: '5' },
  ]);

  await memDb.insert(schema.contract).values([
    { tenantId: tenantAId, contractCode: 'HT-A', title: '即将到期合同', status: 'ACTIVE', endDate: addDays(today, 5) },
    { tenantId: tenantAId, contractCode: 'HT-B', title: '已到期合同', status: 'ACTIVE', endDate: addDays(today, -3) },
    { tenantId: tenantAId, contractCode: 'HT-C', title: '远期合同', status: 'ACTIVE', endDate: addDays(today, 120) },
  ]);

  await memDb.insert(schema.budget).values([
    { tenantId: tenantAId, budgetCode: 'BG-A', budgetName: '超支预算', fiscalYear: 2026, totalAmount: '1000', usedAmount: '1200', status: 'ACTIVE' },
    { tenantId: tenantAId, budgetCode: 'BG-B', budgetName: '临界预算', fiscalYear: 2026, totalAmount: '1000', usedAmount: '850', status: 'ACTIVE' },
    { tenantId: tenantAId, budgetCode: 'BG-C', budgetName: '健康预算', fiscalYear: 2026, totalAmount: '1000', usedAmount: '100', status: 'ACTIVE' },
  ]);

  const [def] = await memDb
    .insert(schema.workflowDefinition)
    .values({ tenantId: tenantAId, definitionCode: 'WF-ALERT', definitionName: '预警流程', businessType: 'GENERAL', status: 'ACTIVE' })
    .returning();
  const [ver] = await memDb
    .insert(schema.workflowDefinitionVersion)
    .values({ tenantId: tenantAId, definitionId: def.id, versionNo: 1, nodes: [], status: 'PUBLISHED' })
    .returning();
  const [inst] = await memDb
    .insert(schema.workflowInstance)
    .values({
      tenantId: tenantAId, definitionId: def.id, definitionVersionId: ver.id, businessType: 'GENERAL',
      title: '超时审批单', initiatorId: randomUUID(), status: 'RUNNING',
    })
    .returning();
  await memDb.insert(schema.workflowTask).values({
    tenantId: tenantAId, instanceId: inst.id, nodeKey: 'mgr', nodeName: '经理审批', stepNo: 1,
    assigneeId: randomUUID(), status: 'PENDING', createdAt: new Date(Date.now() - 30 * 3600 * 1000),
  });

  const [cust] = await memDb.insert(schema.customer).values({ tenantId: tenantAId, customerCode: 'C1', customerName: '逾期客户' }).returning();
  const [so] = await memDb
    .insert(schema.salesOrder)
    .values({
      tenantId: tenantAId, documentNo: 'SO-OVERDUE', customerId: cust.id,
      businessDate: addDays(today, -40), status: 'APPROVED', totalAmount: '1000', taxAmount: '0',
    })
    .returning();
  await memDb.insert(schema.financePayment).values({
    tenantId: tenantAId, paymentNo: 'RC-1', direction: 'RECEIPT', sourceType: 'SALES_ORDER', sourceId: so.id,
    sourceNo: 'SO-OVERDUE', amount: '300', paymentDate: addDays(today, -10),
  });

  await memDb.insert(schema.supplier).values([
    { tenantId: tenantAId, supplierCode: 'S-HIGH', supplierName: '高风险供应商', riskLevel: 'HIGH', status: 'ACTIVE' },
    { tenantId: tenantAId, supplierCode: 'S-LOW', supplierName: '低风险供应商', riskLevel: 'LOW', status: 'ACTIVE' },
  ]);
});

describe('预警中心聚合', () => {
  it('六类预警均能识别并按严重级别排序', async () => {
    const data = await service.list(tenantAId);
    const byType = (type: string) => data.items.filter((i) => i.type === type);
    expect(byType('LOW_STOCK')).toHaveLength(2);
    expect(byType('LOW_STOCK').find((i) => i.title.includes('低库存物料'))!.severity).toBe('CRITICAL');
    expect(byType('CONTRACT_EXPIRING')).toHaveLength(2);
    expect(byType('CONTRACT_EXPIRING').some((i) => i.title.includes('已到期') && i.severity === 'CRITICAL')).toBe(true);
    expect(byType('BUDGET_OVERUSED')).toHaveLength(2);
    expect(byType('BUDGET_OVERUSED').some((i) => i.title.includes('超支') && i.severity === 'CRITICAL')).toBe(true);
    expect(byType('APPROVAL_OVERDUE')).toHaveLength(1);
    expect(byType('RECEIVABLE_OVERDUE')).toHaveLength(1);
    expect(byType('RECEIVABLE_OVERDUE')[0].detail).toContain('700.00');
    expect(byType('SUPPLIER_RISK')).toHaveLength(1);

    const order = { CRITICAL: 0, WARNING: 1, INFO: 2 } as const;
    for (let i = 1; i < data.items.length; i++) {
      expect(order[data.items[i - 1].severity]).toBeLessThanOrEqual(order[data.items[i].severity]);
    }
    expect(data.counts.critical + data.counts.warning + data.counts.info).toBe(data.total);
    expect(data.total).toBe(data.items.length);
  });

  it('租户隔离：其它租户看不到本租户预警', async () => {
    const data = await service.list(tenantBId);
    expect(data.total).toBe(0);
    expect(data.items).toHaveLength(0);
  });
});

import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { eq, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import * as schema from '../src/db/schema';
import type { Database } from '../src/db/client';
import { AuditService } from '../src/modules/platform/audit.service';
import { MasterDataService } from '../src/modules/masterdata/masterdata.service';
import { DataService } from '../src/modules/data/data.service';

const memDb = drizzle(new PGlite(), { schema });
const db = memDb as unknown as Database;
const audit = new AuditService(db);
const masterdata = new MasterDataService(db, audit);
const dataService = new DataService(db, audit, masterdata);

let tenantAId = '';
let tenantBId = '';
const actorId = randomUUID();
let deptUserId = '';

beforeAll(async () => {
  await memDb.execute(sql`set row_security = off`);
  await migrate(memDb, { migrationsFolder: path.resolve(__dirname, '../migrations') });
  const [tA] = await memDb.insert(schema.tenant).values({ tenantCode: 'DATA', tenantName: '数据管理租户A' }).returning();
  const [tB] = await memDb.insert(schema.tenant).values({ tenantCode: 'DATB', tenantName: '数据管理租户B' }).returning();
  tenantAId = tA.id;
  tenantBId = tB.id;

  await memDb.insert(schema.customer).values([
    { tenantId: tenantAId, customerCode: 'DC-1', customerName: '数据客户一' },
    { tenantId: tenantAId, customerCode: 'DC-2', customerName: '含,逗号"引号' },
  ]);
  await memDb.insert(schema.supplier).values({ tenantId: tenantAId, supplierCode: 'DS-1', supplierName: '数据供应商' });

  const [org] = await memDb.insert(schema.orgUnit).values({ tenantId: tenantAId, orgCode: 'DA', orgName: '数据部', orgType: 'DEPARTMENT' }).returning();
  const [role] = await memDb.insert(schema.role).values({ tenantId: tenantAId, roleCode: 'DATA_SCOPE', roleName: '数据范围角色', scopeType: 'DEPT' }).returning();
  deptUserId = randomUUID();
  await memDb.insert(schema.userAccount).values({ id: deptUserId, loginName: 'data_dept_user', displayName: '数据部用户', passwordHash: 'x' });
  await memDb.insert(schema.userTenantMembership).values({ tenantId: tenantAId, userId: deptUserId, orgUnitId: org.id });
  await memDb.insert(schema.userRole).values({ tenantId: tenantAId, userId: deptUserId, roleId: role.id });

  const [cust] = await memDb.insert(schema.customer).values({ tenantId: tenantAId, customerCode: 'DC-SO', customerName: '订单客户' }).returning();
  await memDb.insert(schema.salesOrder).values({
    tenantId: tenantAId, documentNo: 'SO-DATA-1', customerId: cust.id, businessDate: '2026-12-18',
    status: 'DRAFT', totalAmount: '10', taxAmount: '0', createdBy: deptUserId,
  });
  await memDb.insert(schema.salesOrder).values({
    tenantId: tenantAId, documentNo: 'SO-DATA-2', customerId: cust.id, businessDate: '2026-12-18',
    status: 'DRAFT', totalAmount: '20', taxAmount: '0', createdBy: randomUUID(),
  });
});

afterAll(() => {
  vi.unstubAllGlobals();
});

describe('数据管理：概览与 CSV 导出', () => {
  it('overview 返回关键实体计数', async () => {
    const o = await dataService.overview(tenantAId);
    expect(o.customers).toBe(3);
    expect(o.suppliers).toBe(1);
    expect(o.salesOrders).toBe(2);
    expect(o.journalEntries).toBe(0);
  });

  it('导出 CSV：BOM、表头、转义、关键字筛选、审计、租户隔离', async () => {
    const result = await dataService.exportCsv(tenantAId, { userId: actorId }, 'customers', { keyword: '数据客户' }, {});
    expect(result.csv.charCodeAt(0)).toBe(0xfeff);
    expect(result.csv).toContain('客户编码,客户名称');
    expect(result.csv).toContain('DC-1,数据客户一');
    expect(result.rowCount).toBe(1);

    const escaped = await dataService.exportCsv(tenantAId, { userId: actorId }, 'customers', { keyword: 'DC-2' }, {});
    expect(escaped.csv).toContain('"含,逗号""引号"');

    const events = await memDb.select().from(schema.auditEvent).where(eq(schema.auditEvent.action, 'data.export'));
    expect(events.length).toBeGreaterThanOrEqual(2);
    expect(events.some((e) => (e.payload as Record<string, unknown>)?.entity === 'customers')).toBe(true);

    const other = await dataService.exportCsv(tenantBId, { userId: actorId }, 'customers', {}, {});
    expect(other.rowCount).toBe(0);
  });

  it('销售订单导出遵循数据范围（部门用户只见本部门）', async () => {
    const result = await dataService.exportCsv(tenantAId, { userId: deptUserId, orgUnitId: null }, 'sales-orders', {}, {});
    expect(result.rowCount).toBe(1);
    expect(result.csv).toContain('SO-DATA-1');
    expect(result.csv).not.toContain('SO-DATA-2');
  });

  it('未知实体被拒', async () => {
    await expect(dataService.exportCsv(tenantAId, { userId: actorId }, 'nope', {}, {})).rejects.toMatchObject({ status: 404 });
  });
});

describe('数据源对接', () => {
  it('创建/列表不泄露令牌；更新令牌可保持或清除；重复编码 409', async () => {
    const created = await dataService.createSource(tenantAId, actorId, {
      code: 'DS-API-1', name: '外部客户接口', sourceType: 'REST_JSON', url: 'http://example.test/customers',
      authType: 'BEARER', authToken: 'secret-token-123', targetKind: 'customers', enabled: true,
    }, {});
    expect(created.hasToken).toBe(true);
    expect(created).not.toHaveProperty('authToken');
    const list = await dataService.listSources(tenantAId);
    expect(list.items[0].hasToken).toBe(true);
    expect(JSON.stringify(list)).not.toContain('secret-token-123');

    const kept = await dataService.updateSource(tenantAId, actorId, created.id, { name: '外部客户接口2' }, {});
    expect(kept.hasToken).toBe(true);
    const cleared = await dataService.updateSource(tenantAId, actorId, created.id, { authToken: '' }, {});
    expect(cleared.hasToken).toBe(false);

    await expect(dataService.createSource(tenantAId, actorId, {
      code: 'DS-API-1', name: '重复', sourceType: 'REST_JSON', url: 'http://example.test/x', authType: 'NONE', targetKind: 'customers', enabled: true,
    }, {})).rejects.toMatchObject({ status: 409 });
  });

  it('REST_JSON 数据源：测试连接、同步导入、运行日志', async () => {
    const created = await dataService.createSource(tenantAId, actorId, {
      code: 'DS-API-2', name: '客户数据源', sourceType: 'REST_JSON', url: 'http://example.test/data',
      authType: 'NONE', targetKind: 'customers', enabled: true,
    }, {});
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true, text: async () => JSON.stringify([{ customerCode: 'SRC-C1', customerName: '数据源客户' }]),
    }));
    const tested = await dataService.testSource(tenantAId, created.id);
    expect(tested).toMatchObject({ ok: true, count: 1 });

    const synced = await dataService.syncSource(tenantAId, actorId, created.id, {});
    expect(synced.run.status).toBe('SUCCESS');
    expect(synced.run.imported).toBe(1);
    const list = await masterdata.listCustomers(tenantAId, { page: 1, size: 20, keyword: 'SRC-C1' });
    expect(list.total).toBe(1);
    const runs = await dataService.listRuns(tenantAId, created.id);
    expect(runs.items).toHaveLength(1);
    expect(runs.items[0].status).toBe('SUCCESS');
  });

  it('CSV_URL 数据源可解析表头并导入；失败记录 FAILED 运行日志', async () => {
    const created = await dataService.createSource(tenantAId, actorId, {
      code: 'DS-CSV-1', name: 'CSV 数据源', sourceType: 'CSV_URL', url: 'http://example.test/data.csv',
      authType: 'NONE', targetKind: 'suppliers', enabled: true,
    }, {});
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true, text: async () => 'supplierCode,supplierName\nSRC-S1,数据源供应商\n',
    }));
    const synced = await dataService.syncSource(tenantAId, actorId, created.id, {});
    expect(synced.run.status).toBe('SUCCESS');
    expect(synced.run.imported).toBe(1);

    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('network down')));
    const failed = await dataService.syncSource(tenantAId, actorId, created.id, {});
    expect(failed.run.status).toBe('FAILED');
    expect(failed.run.message).toContain('network down');
    const runs = await dataService.listRuns(tenantAId, created.id);
    expect(runs.items[0].status).toBe('FAILED');
  });
});

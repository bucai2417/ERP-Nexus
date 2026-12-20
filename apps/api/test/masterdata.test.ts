import path from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { beforeAll, describe, expect, it } from 'vitest';
import type { Database } from '../src/db/client';
import * as schema from '../src/db/schema';
import { tenant } from '../src/db/schema';
import { MasterDataService } from '../src/modules/masterdata/masterdata.service';

const memDb = drizzle(new PGlite(), { schema });
const auditStub = { record: async () => undefined };
const service = new MasterDataService(memDb as unknown as Database, auditStub as never);

let tenantAId = '';
let tenantBId = '';

beforeAll(async () => {
  await memDb.execute(sql`set row_security = off`);
  await migrate(memDb, { migrationsFolder: path.resolve(__dirname, '../migrations') });
  const [tA] = await memDb.insert(tenant).values({ tenantCode: 'MDA', tenantName: '主数据租户A' }).returning();
  const [tB] = await memDb.insert(tenant).values({ tenantCode: 'MDB', tenantName: '主数据租户B' }).returning();
  tenantAId = tA.id;
  tenantBId = tB.id;
});

describe('主数据域', () => {
  it('创建客户并读取（金额按字符串传输）', async () => {
    const row = await service.createCustomer(
      tenantAId,
      'actor',
      {
        customerCode: 'CUST001',
        customerName: '上海示例贸易有限公司',
        customerType: 'ENTERPRISE',
        contactName: '张伟',
        contactPhone: '13800000001',
        creditLimit: '100000.000000',
      },
      {},
    );
    expect(row.customerCode).toBe('CUST001');
    expect(row.creditLimit).toBe('100000.000000');
    const list = await service.listCustomers(tenantAId, { page: 1, size: 20 });
    expect(list.total).toBe(1);
    expect(list.items[0].customerName).toBe('上海示例贸易有限公司');
  });

  it('客户编码重复报 409', async () => {
    await expect(
      service.createCustomer(tenantAId, 'actor', { customerCode: 'CUST001', customerName: '重复客户' }, {}),
    ).rejects.toMatchObject({ status: 409 });
  });

  it('关键词过滤只命中本租户', async () => {
    const hit = await service.listCustomers(tenantAId, { page: 1, size: 20, keyword: '示例' });
    expect(hit.total).toBe(1);
    const miss = await service.listCustomers(tenantBId, { page: 1, size: 20, keyword: '示例' });
    expect(miss.total).toBe(0);
  });

  it('跨租户更新被拒绝', async () => {
    const [row] = (await service.listCustomers(tenantAId, { page: 1, size: 20 })).items;
    await expect(
      service.updateCustomer(tenantBId, 'actor', row.id, { customerName: 'hacked' }, {}),
    ).rejects.toMatchObject({ status: 404 });
    const again = await service.listCustomers(tenantAId, { page: 1, size: 20 });
    expect(again.items[0].customerName).toBe('上海示例贸易有限公司');
  });

  it('更新客户状态与联系人', async () => {
    const [row] = (await service.listCustomers(tenantAId, { page: 1, size: 20 })).items;
    const updated = await service.updateCustomer(tenantAId, 'actor', row.id, { status: 'DISABLED', contactName: '李雷' }, {});
    expect(updated.status).toBe('DISABLED');
    expect(updated.contactName).toBe('李雷');
  });

  it('账号在列表和写入回执只显示后四位，审计不包含账号和电话', async () => {
    const value = '0000000000012345';
    const phone = '13000004927';
    const id = crypto.randomUUID();
    const { AuditService } = await import('../src/modules/platform/audit.service');
    const db = memDb as unknown as Database;
    const live = new MasterDataService(db, new AuditService(db));
    const row = await live.createSupplier(tenantAId, id, { supplierCode: 'SAFE', supplierType: 'ENTERPRISE', supplierName: '脱敏测试', bankAccount: value }, {});
    expect(row.bankAccount).toBe('****2345');
    await live.updateSupplier(tenantAId, id, row.id, { contactPhone: phone }, {});
    expect((await live.listSuppliers(tenantAId, { page: 1, size: 10, keyword: 'SAFE' })).items[0].bankAccount).toBe('****2345');
    const records = JSON.stringify(await memDb.select().from(schema.auditEvent));
    expect(records).not.toContain(value);
    expect(records).not.toContain(phone);
  });

  it('供应商与物料创建/查询正常', async () => {
    const s = await service.createSupplier(
      tenantAId,
      'actor',
      { supplierCode: 'SUP001', supplierName: '苏州示例供应链', supplierType: 'ENTERPRISE', riskLevel: 'LOW' },
      {},
    );
    expect(s.supplierCode).toBe('SUP001');
    const m = await service.createMaterial(
      tenantAId,
      'actor',
      { materialCode: 'MAT001', materialName: 'A4 打印纸', materialType: 'RAW', uomCode: 'BOX', standardPrice: '25.5', taxRate: '0.13' },
      {},
    );
    expect(m.materialCode).toBe('MAT001');
    expect(Number(m.standardPrice)).toBe(25.5);
    expect((await service.listSuppliers(tenantAId, { page: 1, size: 20, keyword: 'SUP001' })).total).toBe(1);
    expect((await service.listMaterials(tenantAId, { page: 1, size: 20 })).total).toBe(1);
  });
});

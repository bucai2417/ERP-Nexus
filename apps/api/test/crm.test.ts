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
import { CrmService } from '../src/modules/crm/crm.service';
import { ExtendedService } from '../src/modules/extended/extended.service';
import { MasterDataService } from '../src/modules/masterdata/masterdata.service';

const db = drizzle(new PGlite(), { schema }) as unknown as Database;
const audit = new AuditService(db);
const crm = new CrmService(db, audit);
const extended = new ExtendedService(db, audit);
const masterdata = new MasterDataService(db, audit);
const actorId = randomUUID();
let tenantAId = '';
let tenantBId = '';

beforeAll(async () => {
  await db.execute(sql`set row_security = off`);
  await migrate(db as never, { migrationsFolder: path.resolve(__dirname, '../migrations') });
  const [tA] = await db.insert(schema.tenant).values({ tenantCode: 'CRMA', tenantName: 'CRM租户A' }).returning();
  const [tB] = await db.insert(schema.tenant).values({ tenantCode: 'CRMB', tenantName: 'CRM租户B' }).returning();
  tenantAId = tA.id;
  tenantBId = tB.id;
});

describe('CRM 线索转化', () => {
  it('线索创建后转化为客户主数据，状态与转化链回写', async () => {
    const lead = await extended.create('crm-leads', tenantAId, actorId, {
      leadCode: 'CRM-L-001', leadName: '张总线索', companyName: '星辰科技有限公司', contactName: '张总',
      phone: '13800000001', email: 'zhang@star.example', source: 'REFERRAL', status: 'QUALIFIED',
    }, {});
    expect(lead.leadCode).toBe('CRM-L-001');
    const result = await crm.convertLead(tenantAId, actorId, String(lead.id), {});
    expect(result.customerCode).toBe('CRM-L-001');
    expect(result.customerName).toBe('星辰科技有限公司');
    const list = await extended.list('crm-leads', tenantAId, { page: 1, size: 20 });
    expect(list.items[0].status).toBe('CONVERTED');
    expect(list.items[0].convertedCustomerId).toBe(result.customerId);
    const customers = await masterdata.listCustomers(tenantAId, { page: 1, size: 20, keyword: '星辰' });
    expect(customers.total).toBe(1);
  });

  it('重复转化返回 409，客户编码冲突返回 409', async () => {
    const lead = await extended.create('crm-leads', tenantAId, actorId, {
      leadCode: 'CRM-L-002', leadName: '李总线索', companyName: '明月贸易',
    }, {});
    await crm.convertLead(tenantAId, actorId, String(lead.id), {});
    await expect(crm.convertLead(tenantAId, actorId, String(lead.id), {})).rejects.toMatchObject({ status: 409 });

    await masterdata.createCustomer(tenantAId, actorId, {
      customerCode: 'CRM-L-003', customerName: '已存在客户',
    }, {});
    const conflict = await extended.create('crm-leads', tenantAId, actorId, {
      leadCode: 'CRM-L-003', leadName: '冲突线索',
    }, {});
    await expect(crm.convertLead(tenantAId, actorId, String(conflict.id), {})).rejects.toMatchObject({ status: 409 });
  });

  it('跨租户线索不可转化（404）', async () => {
    const lead = await extended.create('crm-leads', tenantAId, actorId, {
      leadCode: 'CRM-L-004', leadName: '隔离线索',
    }, {});
    await expect(crm.convertLead(tenantBId, actorId, String(lead.id), {})).rejects.toMatchObject({ status: 404 });
  });

  it('商机与活动可创建并按状态过滤', async () => {
    const opp = await extended.create('crm-opportunities', tenantAId, actorId, {
      opportunityCode: 'CRM-O-001', opportunityName: '年度框架采购', customerName: '星辰科技有限公司',
      amount: '88000.5', stage: 'NEGOTIATION', expectedCloseDate: '2027-01-31', ownerName: '王销售',
    }, {});
    expect(opp.amount).toBe('88000.500000');
    await extended.create('crm-activities', tenantAId, actorId, {
      activityCode: 'CRM-A-001', activityType: 'VISIT', subject: '首次上门拜访', customerName: '星辰科技有限公司',
      ownerName: '王销售', activityDate: '2026-12-18', status: 'DONE',
    }, {});
    expect((await extended.list('crm-opportunities', tenantAId, { page: 1, size: 20, status: 'NEGOTIATION' })).total).toBe(1);
    expect((await extended.list('crm-activities', tenantAId, { page: 1, size: 20, status: 'DONE' })).total).toBe(1);
  });
});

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
import { CustomFieldService } from '../src/modules/custom-fields/custom-field.service';
import { ExtendedService } from '../src/modules/extended/extended.service';

const db = drizzle(new PGlite(), { schema }) as unknown as Database;
const audit = new AuditService(db);
const changeLog = new ChangeLogService(db);
const customFields = new CustomFieldService(db, audit, changeLog);
const masterdata = new MasterDataService(db, audit, changeLog);

let tenantAId = '';
let tenantBId = '';
let customerId = '';
const actorId = randomUUID();

beforeAll(async () => {
  await db.execute(sql`set row_security = off`);
  await migrate(db as never, { migrationsFolder: path.resolve(__dirname, '../migrations') });
  const [tA] = await db.insert(schema.tenant).values({ tenantCode: 'CFA', tenantName: '自定义字段租户A' }).returning();
  const [tB] = await db.insert(schema.tenant).values({ tenantCode: 'CFB', tenantName: '自定义字段租户B' }).returning();
  tenantAId = tA.id;
  tenantBId = tB.id;
  await db.insert(schema.userAccount).values({ id: actorId, loginName: 'cf_actor', displayName: '字段管理员', passwordHash: 'x' });
  const [c] = await db.insert(schema.customer).values({ tenantId: tA.id, customerCode: 'CFC-1', customerName: '字段客户' }).returning();
  customerId = c.id;
});

describe('自定义字段机制', () => {
  it('定义 CRUD：创建、同码冲突 409、更新、按对象筛选与租户隔离', async () => {
    const industry = await customFields.createDefinition(tenantAId, actorId, {
      objectType: 'customer', fieldCode: 'industry', fieldName: '所属行业', fieldType: 'TEXT', required: true, sortOrder: 1,
    }, {});
    expect(industry).toMatchObject({ fieldCode: 'industry', fieldType: 'TEXT', required: true });
    await expect(customFields.createDefinition(tenantAId, actorId, {
      objectType: 'customer', fieldCode: 'industry', fieldName: '重复', fieldType: 'TEXT',
    }, {})).rejects.toMatchObject({ status: 409 });

    const tier = await customFields.createDefinition(tenantAId, actorId, {
      objectType: 'customer', fieldCode: 'tier', fieldName: '客户分级', fieldType: 'SELECT', options: ['A', 'B', 'C'], sortOrder: 2,
    }, {});
    const listed = await customFields.listDefinitions(tenantAId, 'customer');
    expect(listed.items.map((i) => i.fieldCode)).toEqual(['industry', 'tier']);
    expect((await customFields.listDefinitions(tenantAId, 'material')).items).toHaveLength(0);

    const updated = await customFields.updateDefinition(tenantAId, actorId, tier.id, { fieldName: '客户分级（新）', options: ['A', 'B'] }, {});
    expect(updated.fieldName).toBe('客户分级（新）');
    await expect(customFields.updateDefinition(tenantBId, actorId, tier.id, { fieldName: '越权' }, {})).rejects.toMatchObject({ status: 404 });
    expect((await customFields.listDefinitions(tenantBId, 'customer')).items).toHaveLength(0);
  });

  it('值校验与写入：必填 / 类型 / 选项拦截，合法值落库并记字段级变更历史', async () => {
    // 缺少必填 industry
    await expect(customFields.setValues(tenantAId, actorId, {
      objectType: 'customer', objectId: customerId, values: { tier: 'A' },
    }, {})).rejects.toMatchObject({ status: 400 });
    // SELECT 值不在可选项
    await expect(customFields.setValues(tenantAId, actorId, {
      objectType: 'customer', objectId: customerId, values: { industry: '制造', tier: 'Z' },
    }, {})).rejects.toMatchObject({ status: 400 });

    const ok = await customFields.setValues(tenantAId, actorId, {
      objectType: 'customer', objectId: customerId, values: { industry: '制造', tier: 'A', unknownField: '忽略' },
    }, {});
    expect(ok.values).toEqual({ industry: '制造', tier: 'A' });
    expect((await customFields.getValues(tenantAId, 'customer', customerId)).values).toEqual({ industry: '制造', tier: 'A' });

    const log = await changeLog.list(tenantAId, { entityType: 'customer', entityId: customerId });
    const industryLog = log.items.find((i) => i.field === 'custom:industry');
    expect(industryLog).toMatchObject({ fieldLabel: '自定义·所属行业', oldValue: null, newValue: '制造' });

    // 更新值 → 仅记录变化字段
    await customFields.setValues(tenantAId, actorId, {
      objectType: 'customer', objectId: customerId, values: { industry: '制造', tier: 'B' },
    }, {});
    const log2 = await changeLog.list(tenantAId, { entityType: 'customer', entityId: customerId });
    expect(log2.items.find((i) => i.field === 'custom:tier')?.newValue).toBe('B');
    expect(log2.items.filter((i) => i.field === 'custom:industry')).toHaveLength(1);

    // 不存在的对象 / 跨租户对象
    await expect(customFields.setValues(tenantAId, actorId, {
      objectType: 'customer', objectId: randomUUID(), values: { industry: 'x' },
    }, {})).rejects.toMatchObject({ status: 404 });
    await expect(customFields.getValues(tenantBId, 'customer', customerId)).rejects.toMatchObject({ status: 404 });
  });

  it('主数据列表携带 customValues；删除定义后不可再写', async () => {
    const list = await masterdata.listCustomers(tenantAId, { page: 1, size: 20 });
    expect(list.items.find((i) => i.id === customerId)?.customValues).toEqual({ industry: '制造', tier: 'B' });
    expect((await masterdata.listCustomers(tenantBId, { page: 1, size: 20 })).items).toHaveLength(0);

    const defs = await customFields.listDefinitions(tenantAId, 'customer');
    const tier = defs.items.find((d) => d.fieldCode === 'tier')!;
    await customFields.deleteDefinition(tenantAId, actorId, tier.id, {});
    await expect(customFields.deleteDefinition(tenantAId, actorId, tier.id, {})).rejects.toMatchObject({ status: 404 });

    // 已删除的字段不再参与校验与存储（仅保留当前启用定义中的值）
    const next = await customFields.setValues(tenantAId, actorId, {
      objectType: 'customer', objectId: customerId, values: { industry: '服务', tier: 'A' },
    }, {});
    expect(next.values).toEqual({ industry: '服务' });
  });

  it('自定义字段扩展到扩展业务实体（合同）并与扩展列表联动', async () => {
    await customFields.createDefinition(tenantAId, actorId, {
      objectType: 'contract', fieldCode: 'risk_level', fieldName: '合同风险等级', fieldType: 'SELECT', options: ['低', '中', '高'],
    }, {});
    const [ct] = await db.insert(schema.contract).values({
      tenantId: tenantAId, contractCode: 'CF-CT-1', title: '字段合同', amount: '1',
    }).returning();
    await expect(customFields.setValues(tenantAId, actorId, {
      objectType: 'contract', objectId: ct.id, values: { risk_level: '未知' },
    }, {})).rejects.toMatchObject({ status: 400 });
    await customFields.setValues(tenantAId, actorId, {
      objectType: 'contract', objectId: ct.id, values: { risk_level: '高' },
    }, {});
    expect((await customFields.getValues(tenantAId, 'contract', ct.id)).values).toEqual({ risk_level: '高' });
    const log = await changeLog.list(tenantAId, { entityType: 'contract', entityId: ct.id });
    expect(log.items.find((i) => i.field === 'custom:risk_level')?.newValue).toBe('高');

    const extended = new ExtendedService(db, audit);
    const listed = await extended.list('contracts', tenantAId, { page: 1, size: 20, keyword: 'CF-CT-1' });
    const row = listed.items.find((i) => String(i.id) === ct.id) as { customValues?: Record<string, unknown> };
    expect(row.customValues).toEqual({ risk_level: '高' });
  });
});

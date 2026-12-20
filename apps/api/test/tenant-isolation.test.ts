import path from 'node:path';
import { NotFoundException } from '@nestjs/common';
import { PGlite } from '@electric-sql/pglite';
import { sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { beforeAll, describe, expect, it } from 'vitest';
import type { Database } from '../src/db/client';
import * as schema from '../src/db/schema';
import { legalEntity, orgUnit, tenant } from '../src/db/schema';
import { OrganizationService } from '../src/modules/organization/organization.service';

const memDb = drizzle(new PGlite(), { schema });
const auditStub = { record: async () => undefined };
const service = new OrganizationService(memDb as unknown as Database, auditStub as never);

let tenantAId = '';
let tenantBId = '';
let orgBId = '';

beforeAll(async () => {
  await memDb.execute(sql`set row_security = off`);
  await migrate(memDb, { migrationsFolder: path.resolve(__dirname, '../migrations') });

  const [tA] = await memDb.insert(tenant).values({ tenantCode: 'TA', tenantName: '租户A' }).returning();
  const [tB] = await memDb.insert(tenant).values({ tenantCode: 'TB', tenantName: '租户B' }).returning();
  tenantAId = tA.id;
  tenantBId = tB.id;

  const [leA] = await memDb
    .insert(legalEntity)
    .values({ tenantId: tA.id, entityCode: 'A01', entityName: 'A公司' })
    .returning();
  const [leB] = await memDb
    .insert(legalEntity)
    .values({ tenantId: tB.id, entityCode: 'B01', entityName: 'B公司' })
    .returning();

  await memDb
    .insert(orgUnit)
    .values({ tenantId: tA.id, legalEntityId: leA.id, orgCode: 'A1', orgName: 'A总部', orgType: 'HQ' });
  const [orgB] = await memDb
    .insert(orgUnit)
    .values({ tenantId: tB.id, legalEntityId: leB.id, orgCode: 'B1', orgName: 'B总部', orgType: 'HQ' })
    .returning();
  orgBId = orgB.id;
});

describe('租户隔离（服务层，AT001/AT003）', () => {
  it('A 租户只看到自己的组织', async () => {
    const paged = await service.listOrgUnits(tenantAId, { page: 1, size: 20 });
    expect(paged.items.map((i) => i.orgCode)).toEqual(['A1']);
  });

  it('B 租户只看到自己的组织', async () => {
    const paged = await service.listOrgUnits(tenantBId, { page: 1, size: 20 });
    expect(paged.items.map((i) => i.orgCode)).toEqual(['B1']);
  });

  it('新建到 A 的数据对 B 不可见', async () => {
    await service.createOrgUnit(
      tenantAId,
      'actor',
      { orgCode: 'A2', orgName: 'A分部', orgType: 'BRANCH' },
      {},
    );
    const pagedB = await service.listOrgUnits(tenantBId, { page: 1, size: 20 });
    expect(pagedB.items.some((i) => i.orgCode === 'A2')).toBe(false);
    const pagedA = await service.listOrgUnits(tenantAId, { page: 1, size: 20 });
    expect(pagedA.items.some((i) => i.orgCode === 'A2')).toBe(true);
  });

  it('跨租户更新被拒绝且原数据不变', async () => {
    await expect(
      service.updateOrgUnit(tenantAId, 'actor', orgBId, { orgName: 'hacked' }, {}),
    ).rejects.toBeInstanceOf(NotFoundException);
    const pagedB = await service.listOrgUnits(tenantBId, { page: 1, size: 20 });
    expect(pagedB.items.find((i) => i.id === orgBId)?.orgName).toBe('B总部');
  });

  it('关键词过滤不跨越租户边界', async () => {
    const paged = await service.listOrgUnits(tenantAId, { page: 1, size: 20, keyword: 'B' });
    expect(paged.items).toHaveLength(0);
  });

  it('同租户内编码唯一约束生效', async () => {
    await expect(
      service.createOrgUnit(tenantAId, 'actor', { orgCode: 'A1', orgName: '重复', orgType: 'DEPARTMENT' }, {}),
    ).rejects.toMatchObject({ status: 409 });
  });
});

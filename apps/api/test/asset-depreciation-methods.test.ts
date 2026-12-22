import 'reflect-metadata';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as schema from '../src/db/schema';
import type { Database } from '../src/db/client';
import { AuditService } from '../src/modules/platform/audit.service';
import { ExtendedService } from '../src/modules/extended/extended.service';

const pg = new PGlite();
const db = drizzle(pg, { schema }) as unknown as Database;
const audit = new AuditService(db);
const service = new ExtendedService(db, audit, null as never, null as never);
const actorId = randomUUID();
let tenantId = '';

const asset = (code: string, extra: Record<string, unknown> = {}) =>
  service.create('assets', tenantId, actorId, {
    assetCode: code,
    assetName: code,
    originalValue: '12000',
    usefulLifeMonths: 12,
    purchaseDate: '2026-01-15',
    status: 'IN_USE',
    ...extra,
  }, {});

const item = async (id: string, period: string) => {
  const result = await service.assetDepreciation(tenantId, period);
  return result.items.find((row) => row.id === id)!;
};

beforeAll(async () => {
  await migrate(db as never, { migrationsFolder: path.resolve(__dirname, '../migrations') });
  const [t] = await db.insert(schema.tenant).values({ tenantCode: 'DEPMETHOD', tenantName: '折旧方法租户' }).returning();
  tenantId = t.id;
});
afterAll(() => pg.close());

describe('固定资产折旧方法与残值', () => {
  it('无残值直线法保持原有行为（向后兼容）', async () => {
    const a = await asset('DEP-SL');
    expect(await item(a.id, '2026-03')).toMatchObject({
      monthsUsed: 2,
      residualValue: '0.000000',
      depreciationMethod: 'STRAIGHT_LINE',
      depreciableBase: '12000.000000',
      monthlyDepreciation: '1000.000000',
      accumulatedDepreciation: '2000.000000',
      netValue: '10000.000000',
    });
    expect(await item(a.id, '2027-06')).toMatchObject({
      monthsUsed: 12, accumulatedDepreciation: '12000.000000', netValue: '0.000000',
    });
  });

  it('直线法 + 残值：按（原值 − 残值）计提，累计封顶可折旧基数', async () => {
    const a = await asset('DEP-SL-RES', { residualValue: '1200' });
    expect(await item(a.id, '2026-03')).toMatchObject({
      residualValue: '1200.000000',
      depreciableBase: '10800.000000',
      monthlyDepreciation: '900.000000',
      accumulatedDepreciation: '1800.000000',
      netValue: '10200.000000',
    });
    // 计提满 12 个月后累计等于可折旧基数，净值停在残值
    expect(await item(a.id, '2027-06')).toMatchObject({
      accumulatedDepreciation: '10800.000000', netValue: '1200.000000',
    });
  });

  it('双倍余额递减法：前期计提高、逐月递减，累计不超过可折旧基数', async () => {
    const a = await asset('DEP-DDB', { depreciationMethod: 'DOUBLE_DECLINING' });
    const first = await item(a.id, '2026-02');
    const second = await item(a.id, '2026-03');
    expect(first.accumulatedDepreciation).toBe('2000.000000');
    expect(second.accumulatedDepreciation).toBe('3666.666667');
    expect(second.monthlyDepreciation).toBe('1666.666667');
    // 递减：第二个月比第一个月少
    expect(Number(second.monthlyDepreciation)).toBeLessThan(Number(first.monthlyDepreciation));
    const end = await item(a.id, '2027-06');
    expect(Number(end.accumulatedDepreciation)).toBeLessThanOrEqual(12000);
    expect(Number(end.netValue)).toBeGreaterThanOrEqual(0);
  });

  it('年数总和法：按剩余月数加权，期满恰好提足可折旧基数', async () => {
    const a = await asset('DEP-SYD', { depreciationMethod: 'SUM_OF_YEARS_DIGITS' });
    expect(await item(a.id, '2026-02')).toMatchObject({ accumulatedDepreciation: '1846.153846' });
    expect(await item(a.id, '2026-03')).toMatchObject({ accumulatedDepreciation: '3538.461538' });
    expect(await item(a.id, '2027-06')).toMatchObject({
      monthsUsed: 12, accumulatedDepreciation: '12000.000000', netValue: '0.000000',
    });
  });

  it('残值 + 加速法组合：累计仍封顶可折旧基数', async () => {
    const a = await asset('DEP-SYD-RES', { residualValue: '2000', depreciationMethod: 'SUM_OF_YEARS_DIGITS' });
    const end = await item(a.id, '2027-06');
    expect(end.depreciableBase).toBe('10000.000000');
    expect(end.accumulatedDepreciation).toBe('10000.000000');
    expect(end.netValue).toBe('2000.000000');
  });

  it('残值大于或等于原值时被拒绝', async () => {
    await expect(asset('DEP-BAD-EQ', { residualValue: '12000' })).rejects.toMatchObject({ status: 400 });
    await expect(asset('DEP-BAD-GT', { residualValue: '15000' })).rejects.toMatchObject({ status: 400 });
  });

  it('更新时残值与库中原值比较', async () => {
    const a = await asset('DEP-UPD', { originalValue: '1000' });
    await expect(service.update('assets', tenantId, actorId, a.id, { residualValue: '1500' }, {}))
      .rejects.toMatchObject({ status: 400 });
    const updated = await service.update('assets', tenantId, actorId, a.id, { residualValue: '100' }, {});
    expect(updated).toBeTruthy();
  });

  it('购置前不计提', async () => {
    const a = await asset('DEP-BEFORE', { purchaseDate: '2027-01-15', depreciationMethod: 'DOUBLE_DECLINING' });
    expect(await item(a.id, '2026-03')).toMatchObject({
      monthsUsed: 0, accumulatedDepreciation: '0.000000', monthlyDepreciation: '0.000000',
    });
  });
});

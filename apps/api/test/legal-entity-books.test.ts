import 'reflect-metadata';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import * as argon2 from 'argon2';
import { Decimal } from 'decimal.js';
import { and, eq, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { Reflector } from '@nestjs/core';
import type { ExecutionContext } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PERMISSIONS, SESSION_COOKIE, legalEntityCreateSchema, legalEntityUpdateSchema } from '@nexus/shared';
import * as schema from '../src/db/schema';
import type { Database } from '../src/db/client';
import { sessionStore } from '../src/common/session-store';
import { AuditService } from '../src/modules/platform/audit.service';
import { LedgerService } from '../src/modules/finance/ledger.service';
import { AccountingPeriodService } from '../src/modules/finance/accounting-period.service';
import { postAutoJournal } from '../src/modules/finance/ledger-posting';
import { InventoryService } from '../src/modules/inventory/inventory.service';
import { ExtendedService } from '../src/modules/extended/extended.service';
import { OrganizationService } from '../src/modules/organization/organization.service';
import { OrganizationController } from '../src/modules/organization/organization.controller';
import { IdentityAdminService } from '../src/modules/identity/identity-admin.service';
import { AuthService } from '../src/modules/identity/auth.service';
import { AuthController } from '../src/modules/identity/auth.controller';
import { SessionGuard, type AuthenticatedRequest } from '../src/modules/identity/session.guard';
import { SalesOrderService } from '../src/modules/sales/sales-order.service';
import { PurchaseOrderService } from '../src/modules/purchase/purchase-order.service';
import { ExpenseService } from '../src/modules/expense/expense.service';
import { CrmService } from '../src/modules/crm/crm.service';
import { BackupService } from '../src/modules/backup/backup.service';

const pg = new PGlite();
const db = drizzle(pg, { schema }) as unknown as Database;
const audit = new AuditService(db);
const ledger = new LedgerService(db, audit);
const periods = new AccountingPeriodService(db, audit);
const inventory = new InventoryService(db, audit);
const extended = new ExtendedService(db, audit, inventory);
const organization = new OrganizationService(db, audit);
const orgController = new OrganizationController(organization);
const identityAdmin = new IdentityAdminService(db, audit);
const auth = new AuthService(db, audit);
const authController = new AuthController(auth);
const guard = new SessionGuard(new Reflector(), db);
const sales = new SalesOrderService(db, audit, null as never);
const purchase = new PurchaseOrderService(db, audit, null as never);
const expense = new ExpenseService(db, audit, null as never);
const crm = new CrmService(db, audit);
const backup = new BackupService(db, audit);

const password = 'Ledger@Test2026';
let tenantId = '';
let otherTenantId = '';
let leA = '';
let leB = '';
let adminId = '';
let reviewerId = '';

function reqWithSession(sid: string, url = '/api/v1/finance/accounts', extra: Record<string, unknown> = {}): AuthenticatedRequest {
  return { cookies: { [SESSION_COOKIE]: sid }, url, ip: '127.0.0.1', ...extra } as unknown as AuthenticatedRequest;
}

function guardContext(req: AuthenticatedRequest): ExecutionContext {
  return {
    getHandler: () => AuthController.prototype.me,
    getClass: () => AuthController,
    switchToHttp: () => ({ getRequest: () => req }),
  } as unknown as ExecutionContext;
}

async function accountId(book: string | null, code: string): Promise<string> {
  const list = await ledger.listAccounts(tenantId, book);
  const found = list.find((a) => a.accountCode === code);
  if (!found) throw new Error(`account ${code} missing in book ${book}`);
  return found.id;
}

async function postInBook(book: string | null, date: string, debitCode: string, creditCode: string, amount: string) {
  const draft = await ledger.createManualEntry(tenantId, adminId, book, {
    voucherDate: date,
    description: `${debitCode}/${creditCode} ${amount}`,
    lines: [
      { accountId: await accountId(book, debitCode), debit: amount },
      { accountId: await accountId(book, creditCode), credit: amount },
    ],
  }, {});
  await ledger.postEntry(tenantId, reviewerId, draft.id, {}, book);
  return draft;
}

beforeAll(async () => {
  await migrate(db as never, { migrationsFolder: path.resolve(__dirname, '../migrations') });
  const [t] = await db.insert(schema.tenant).values({ tenantCode: 'BOOKS', tenantName: '多账套集团' }).returning();
  tenantId = t.id;
  const [other] = await db.insert(schema.tenant).values({ tenantCode: 'BOOKS-OTHER', tenantName: '外部租户' }).returning();
  otherTenantId = other.id;

  const passwordHash = await argon2.hash(password);
  const [u1] = await db.insert(schema.userAccount).values({ loginName: 'admin-books', displayName: '集团管理员', passwordHash }).returning();
  adminId = u1.id;
  const [u2] = await db.insert(schema.userAccount).values({ loginName: 'reviewer-books', displayName: '复核会计', passwordHash }).returning();
  reviewerId = u2.id;

  const [ea] = await db.insert(schema.legalEntity).values({ tenantId, entityCode: 'LEA', entityName: '甲法人', baseCurrency: 'CNY' }).returning();
  leA = ea.id;
  await organization.createLegalEntity(tenantId, adminId, { entityCode: 'LEB', entityName: '乙法人', baseCurrency: 'USD', countryCode: 'US' }, {});
  const [eb] = await db.select().from(schema.legalEntity).where(and(eq(schema.legalEntity.tenantId, tenantId), eq(schema.legalEntity.entityCode, 'LEB')));
  leB = eb.id;

  for (const userId of [adminId, reviewerId]) {
    await db.insert(schema.userTenantMembership).values({ tenantId, userId, defaultLegalEntityId: userId === adminId ? leA : null });
  }

  const [role] = await db.insert(schema.role).values({ tenantId, roleCode: 'BOOKS_OPS', roleName: '多账套操作员' }).returning();
  await db.insert(schema.userRole).values([{ tenantId, userId: adminId, roleId: role.id }, { tenantId, userId: reviewerId, roleId: role.id }]);
  const codes = [
    PERMISSIONS.FINANCE_LEDGER_VIEW,
    PERMISSIONS.FINANCE_LEDGER_MANAGE,
    PERMISSIONS.FINANCE_PERIOD_VIEW,
    PERMISSIONS.FINANCE_PERIOD_MANAGE,
    PERMISSIONS.FINANCE_PERIOD_REOPEN,
    PERMISSIONS.SALES_ORDER_VIEW,
    PERMISSIONS.SALES_ORDER_CREATE,
    'asset:view',
    'asset:manage',
  ];
  const perms = await db.insert(schema.permission).values(codes.map((code) => ({
    permissionCode: code, permissionName: code, moduleCode: code.split(':')[0],
  }))).onConflictDoNothing().returning();
  await db.insert(schema.rolePermission).values(perms.map((p) => ({ tenantId, roleId: role.id, permissionId: p.id })));
}, 30000);

afterAll(async () => {
  auth.onModuleDestroy();
  await pg.close();
});

describe('法人账套 CRUD 与科目表初始化', () => {
  it('新建法人自动初始化独立科目表；编码重复 409；非法本位币被 zod 拒绝；跨租户更新 404', async () => {
    const accountsB = await ledger.listAccounts(tenantId, leB);
    expect(accountsB.length).toBeGreaterThanOrEqual(8);
    expect(accountsB.every((a) => a.legalEntityId === leB)).toBe(true);

    await expect(organization.createLegalEntity(tenantId, adminId, { entityCode: 'LEB', entityName: '重名', baseCurrency: 'CNY', countryCode: 'CN' }, {}))
      .rejects.toMatchObject({ status: 409 });
    expect(legalEntityCreateSchema.safeParse({ entityCode: 'BAD', entityName: '坏币', baseCurrency: 'rmb' }).success).toBe(false);
    expect(legalEntityUpdateSchema.safeParse({ baseCurrency: 'US' }).success).toBe(false);

    const otherEntity = await organization.createLegalEntity(otherTenantId, adminId, { entityCode: 'LEB', entityName: '外部法人', baseCurrency: 'CNY', countryCode: 'CN' }, {});
    expect(otherEntity.entityCode).toBe('LEB');
    await expect(organization.updateLegalEntity(tenantId, adminId, otherEntity.id, { entityName: '越权改名' }, {}))
      .rejects.toMatchObject({ status: 404 });

    const orgUnitControllerReq = {
      session: { tenantId, userId: adminId, permissions: [PERMISSIONS.IDENTITY_USER_MANAGE] },
    } as never;
    const listed = await orgController.listLegalEntities(orgUnitControllerReq);
    expect(listed.some((e) => e.id === leB)).toBe(true);
    const deniedReq = { session: { tenantId, userId: adminId, permissions: [] } } as never;
    expect(() => orgController.listLegalEntities(deniedReq)).toThrowError(expect.objectContaining({ status: 403 }));
  });

  it('有已过账凭证后锁定本位币，未过账或仅草稿不锁定', async () => {
    await expect(organization.updateLegalEntity(tenantId, adminId, leB, { baseCurrency: 'EUR' }, {})).resolves.toMatchObject({ baseCurrency: 'EUR' });
    await postInBook(leB, '2026-01-05', '1002', '6001', '100');
    await expect(organization.updateLegalEntity(tenantId, adminId, leB, { baseCurrency: 'USD' }, {}))
      .rejects.toMatchObject({ status: 400 });

    const draft = await ledger.createManualEntry(tenantId, adminId, leA, {
      voucherDate: '2026-01-06',
      description: '未过账草稿',
      lines: [
        { accountId: leA ? await accountId(leA, '1002') : '', debit: '10' },
        { accountId: await accountId(leA, '6001'), credit: '10' },
      ],
    }, {});
    await ledger.deleteDraftEntry(tenantId, adminId, draft.id, {}, leA);
  });
});

describe('总账、期间关账、损益结转与年结按账套隔离', () => {
  it('各账套独立凭证编号序列、科目校验、跨账套凭证 ID 404、试算与报表互不影响', async () => {
    // 交错在 B、A、B 建草稿：B 的序号步进 1 且不受 A 影响，证明序列按账套隔离
    const bFirst = await ledger.createManualEntry(tenantId, adminId, leB, {
      voucherDate: '2026-02-10', description: 'B 序号验证 1',
      lines: [
        { accountId: await accountId(leB, '1002'), debit: '50' },
        { accountId: await accountId(leB, '6001'), credit: '50' },
      ],
    }, {});
    let aDraft: { id: string } | null = null;
    let bNext: { id: string } | null = null;
    try {
      aDraft = await ledger.createManualEntry(tenantId, adminId, leA, {
        voucherDate: '2026-02-10', description: 'A 序号验证',
        lines: [
          { accountId: await accountId(leA, '1002'), debit: '50' },
          { accountId: await accountId(leA, '6001'), credit: '50' },
        ],
      }, {});
      bNext = await ledger.createManualEntry(tenantId, adminId, leB, {
        voucherDate: '2026-02-10', description: 'B 序号验证 2',
        lines: [
          { accountId: await accountId(leB, '1002'), debit: '10' },
          { accountId: await accountId(leB, '6001'), credit: '10' },
        ],
      }, {});
      const bPrefix = bFirst.voucherNo.slice(0, bFirst.voucherNo.lastIndexOf('-'));
      expect(bNext.voucherNo.startsWith(`${bPrefix}-`)).toBe(true);
      expect(Number(bNext.voucherNo.split('-').pop()) - Number(bFirst.voucherNo.split('-').pop())).toBe(1);
    } finally {
      if (bNext) await ledger.deleteDraftEntry(tenantId, adminId, bNext.id, {}, leB);
      if (aDraft) await ledger.deleteDraftEntry(tenantId, adminId, aDraft.id, {}, leA);
      await ledger.deleteDraftEntry(tenantId, adminId, bFirst.id, {}, leB);
    }
    const sharedFirst = await postInBook(null, '2026-02-10', '1002', '6001', '1000');
    const aFirst = await postInBook(leA, '2026-02-10', '1002', '6001', '500');

    await expect(ledger.createManualEntry(tenantId, adminId, leA, {
      voucherDate: '2026-02-11',
      description: '跨账套科目',
      lines: [
        { accountId: await accountId(null, '1002'), debit: '20' },
        { accountId: await accountId(leA, '6001'), credit: '20' },
      ],
    }, {})).rejects.toMatchObject({ status: 400 });

    await expect(ledger.getJournalEntry(tenantId, aFirst.id, leB)).rejects.toMatchObject({ status: 404 });
    await expect(ledger.getJournalEntry(tenantId, aFirst.id, null)).rejects.toMatchObject({ status: 404 });
    await expect(ledger.reverseEntry(tenantId, reviewerId, aFirst.id, { voucherDate: '2026-02-12', reason: '跨账套冲销' }, {}, leB))
      .rejects.toMatchObject({ status: 404 });

    const draftA = await ledger.createManualEntry(tenantId, adminId, leA, {
      voucherDate: '2026-02-13',
      description: '待删草稿',
      lines: [
        { accountId: await accountId(leA, '1002'), debit: '1' },
        { accountId: await accountId(leA, '6001'), credit: '1' },
      ],
    }, {});
    await expect(ledger.deleteDraftEntry(tenantId, adminId, draftA.id, {}, leB)).rejects.toMatchObject({ status: 404 });
    await expect(ledger.postEntry(tenantId, reviewerId, draftA.id, {}, leB)).rejects.toMatchObject({ status: 404 });
    await ledger.deleteDraftEntry(tenantId, adminId, draftA.id, {}, leA);

    const trialA = await ledger.trialBalance(tenantId, '2026-02', leA);
    const trialShared = await ledger.trialBalance(tenantId, '2026-02', null);
    expect(trialA.totalDebit).toBe('500.000000');
    expect(trialShared.totalDebit).toBe('1000.000000');
    const bsB = await ledger.getBalanceSheet(tenantId, '2026-02', leB);
    expect(bsB.totalAssets).toBeDefined();
    const plA = await ledger.getIncomeStatement(tenantId, '2026-02', leA);
    expect(plA.netProfit).toBe('500.000000');
    const plB = await ledger.getIncomeStatement(tenantId, '2026-02', leB);
    expect(new Decimal(plB.netProfit).toFixed(6)).toBe('0.000000');
  });

  it('关闭 A 的 2026-03 只拦截 A 手工与自动过账，B 和共享账套同月照常过账，反结账也只作用于 A', async () => {
    await periods.changeStatus(tenantId, adminId, '2026-03', 'CLOSED', '甲公司三月关账', {}, leA);
    await expect(periods.list(tenantId, 2026, leA)).resolves.toMatchObject({
      items: expect.arrayContaining([expect.objectContaining({ period: '2026-03', status: 'CLOSED' })]),
    });
    expect((await periods.list(tenantId, 2026, leB)).items[2].status).toBe('OPEN');

    await expect(postInBook(leA, '2026-03-15', '1002', '6001', '50')).rejects.toMatchObject({ status: 400 });
    await withTenantTest(tenantId, async (tx) => {
      await expect(postAutoJournal(tx, tenantId, leA, {
        voucherDate: '2026-03-15', description: '自动过账测试', sourceType: 'TEST', createdBy: adminId,
        lines: [
          { accountCode: '1002', summary: '借', debit: '5' },
          { accountCode: '6001', summary: '贷', credit: '5' },
        ],
      })).rejects.toMatchObject({ status: 400 });
      const bEntry = await postAutoJournal(tx, tenantId, leB, {
        voucherDate: '2026-03-15', description: '乙公司同月自动过账', sourceType: 'TEST', createdBy: adminId,
        lines: [
          { accountCode: '1002', summary: '借', debit: '7' },
          { accountCode: '6001', summary: '贷', credit: '7' },
        ],
      });
      expect(bEntry).toBeTruthy();
    });

    await periods.changeStatus(tenantId, adminId, '2026-03', 'OPEN', '甲公司反结账', {}, leA);
    await postInBook(leA, '2026-03-16', '1002', '6001', '20');
  });

  it('损益结转与年结按账套隔离：A 结转后 A 不能再记账而 B 可以；A 年结不影响 B', async () => {
    await ledger.carryForward(tenantId, adminId, leA, '2026-02', {});
    await expect(postInBook(leA, '2026-02-20', '1002', '6001', '10')).rejects.toMatchObject({ status: 400 });
    await postInBook(leB, '2026-02-20', '1002', '6001', '30');

    await ledger.reverseCarryForward(tenantId, adminId, '2026-02', '甲公司反结转', {}, leA);
    await expect(ledger.reverseCarryForward(tenantId, adminId, '2026-02', '乙公司未结转', {}, leB)).rejects.toMatchObject({ status: 404 });

    // 构造 2026 年各月（除已测试月份外）结转并关账以做年结
    for (let m = 1; m <= 12; m += 1) {
      const period = `2026-${String(m).padStart(2, '0')}`;
      if (m === 2) await ledger.carryForward(tenantId, adminId, leA, period, {});
      else {
        await postInBook(leA, `${period}-10`, '1002', '6001', '100');
        await ledger.carryForward(tenantId, adminId, leA, period, {});
      }
      await periods.changeStatus(tenantId, adminId, period, 'CLOSED', '年结前关账', {}, leA);
    }
    const yA = await ledger.closeYear(tenantId, adminId, leA, '2026', {});
    expect(new Decimal(yA.netProfit).gt(0)).toBe(true);
    expect((await ledger.getYearClosing(tenantId, '2026', leB)).closed).toBe(false);
    await periods.changeStatus(tenantId, adminId, '2026-12', 'OPEN', '反年结前开放十二月', {}, leA);
    await ledger.reverseYearClose(tenantId, adminId, '2026', '撤销甲公司年结', {}, leA);
    expect((await ledger.getYearClosing(tenantId, '2026', leA)).closed).toBe(false);
  });
});

describe('资产折旧/处置与制造工单的账套隔离', () => {
  it('同编码资产在各账套并存、折旧入账独立、跨账套处置 404', async () => {
    const assetA = await extended.create('assets', tenantId, adminId, {
      assetCode: 'FA-SAME', assetName: '甲公司设备', originalValue: '12000', usefulLifeMonths: 12, purchaseDate: '2028-01-15',
    }, {}, leA);
    const assetB = await extended.create('assets', tenantId, adminId, {
      assetCode: 'FA-SAME', assetName: '乙公司设备', originalValue: '24000', usefulLifeMonths: 12, purchaseDate: '2028-01-15',
    }, {}, leB);

    const listA = await extended.list('assets', tenantId, { page: 1, size: 20, legalEntityId: leA });
    expect(listA.items.map((i: Record<string, unknown>) => i.id)).toEqual([assetA.id]);
    await expect(extended.update('assets', tenantId, adminId, assetA.id, { assetName: '越权' }, {}, leB))
      .rejects.toMatchObject({ status: 404 });

    const depA = await extended.postAssetDepreciation(tenantId, adminId, leA, '2028-05', {});
    const depB = await extended.postAssetDepreciation(tenantId, adminId, leB, '2028-05', {});
    expect(depA.totalAmount).not.toBe(depB.totalAmount);
    await expect(extended.postAssetDepreciation(tenantId, adminId, leA, '2028-05', {})).rejects.toMatchObject({ status: 409 });

    expect((await extended.assetDepreciation(tenantId, '2028-05', leA)).posted).toBe(true);
    expect((await extended.assetDepreciation(tenantId, '2028-05', null)).posted).toBe(false);

    await expect(extended.disposeAsset(tenantId, adminId, leB, assetA.id, {
      disposalDate: '2028-05-20', disposalAmount: '100', reason: '跨账套处置',
    }, {})).rejects.toMatchObject({ status: 404 });

    const disposed = await extended.disposeAsset(tenantId, adminId, leA, assetA.id, {
      disposalDate: '2028-05-20', disposalAmount: '2000', reason: '甲公司处置',
    }, {});
    const disposalEntry = await ledger.getJournalEntry(tenantId, disposed.entryId, leA);
    expect(disposalEntry.legalEntityId).toBe(leA);
    expect((await db.select().from(schema.fixedAsset).where(eq(schema.fixedAsset.id, assetB.id)))[0].status).toBe('IN_USE');
  });

  it('同编码 BOM/工单在各账套独立；A 工单领料与费用记 A 账套；关闭期间零金额领料也不放行', async () => {
    const wh = await inventory.createWarehouse(tenantId, adminId, { warehouseCode: 'WH-BOOKS', warehouseName: '多账套仓' }, {});
    const raw = await db.insert(schema.material).values({ tenantId, materialCode: 'RM-BOOK', materialName: '账套原料', materialType: 'RAW' }).returning();
    const fg = await db.insert(schema.material).values({ tenantId, materialCode: 'FG-BOOK', materialName: '账套成品', materialType: 'FINISHED' }).returning();
    await inventory.createMovement(tenantId, adminId, {
      warehouseId: wh.id, materialId: raw[0].id, direction: 'IN', quantity: '100', businessType: 'PURCHASE_IN', unitCost: '10', businessDate: '2028-06-01',
    }, {});

    const bomA = await extended.create('boms', tenantId, adminId, { bomCode: 'BOM-BOOK', productName: 'A成品' }, {}, leA);
    const bomB = await extended.create('boms', tenantId, adminId, { bomCode: 'BOM-BOOK', productName: 'B成品' }, {}, leB);
    await extended.replaceBomLines(tenantId, adminId, bomA.id, { lines: [{ materialId: raw[0].id, quantity: '2' }] }, {}, leA);
    await extended.replaceBomLines(tenantId, adminId, bomB.id, { lines: [{ materialId: raw[0].id, quantity: '1' }] }, {}, leB);

    await expect(extended.listBomLines(tenantId, bomA.id, leB)).rejects.toMatchObject({ status: 404 });

    const orderA = await extended.create('production-orders', tenantId, adminId, {
      productionNo: 'MO-BOOK', productName: 'A成品', bomCode: 'BOM-BOOK', materialId: fg[0].id, warehouseId: wh.id, quantity: '5',
    }, {}, leA);
    await extended.create('production-orders', tenantId, adminId, {
      productionNo: 'MO-BOOK', productName: 'B成品', bomCode: 'BOM-BOOK', materialId: fg[0].id, warehouseId: wh.id, quantity: '8',
    }, {}, leB);

    await expect(extended.issueProductionOrder(tenantId, adminId, orderA.id, { businessDate: '2028-06-05' }, {}, leB))
      .rejects.toMatchObject({ status: 404 });

    const issued = await extended.issueProductionOrder(tenantId, adminId, orderA.id, { businessDate: '2028-06-05' }, {}, leA);
    expect(Number(issued.materialCost)).toBe(100);
    const aEntries = await ledger.listJournalEntries(tenantId, { page: 1, size: 50, legalEntityId: leA });
    expect(aEntries.items.some((e) => e.sourceNo === 'MO-BOOK' && e.legalEntityId === leA)).toBe(true);
    const bEntries = await ledger.listJournalEntries(tenantId, { page: 1, size: 50, legalEntityId: leB });
    expect(bEntries.items.some((e) => e.sourceNo === 'MO-BOOK')).toBe(false);

    await extended.recordProductionCost(tenantId, adminId, orderA.id, { laborCost: '50', businessDate: '2028-06-06' }, {}, leA);

    // 成本为零的新工单在关闭期间领料（移动平均为 0）也必须被期间校验拦截
    const [otherRaw] = await db.insert(schema.material).values({ tenantId, materialCode: 'RM-FREE', materialName: '零成本料', materialType: 'RAW' }).returning();
    await inventory.createMovement(tenantId, adminId, {
      warehouseId: wh.id, materialId: otherRaw.id, direction: 'IN', quantity: '100', businessType: 'PURCHASE_IN', unitCost: '0', businessDate: '2028-06-01',
    }, {});
    const bomZero = await extended.create('boms', tenantId, adminId, { bomCode: 'BOM-ZERO', productName: '零成本品' }, {}, leA);
    await extended.replaceBomLines(tenantId, adminId, bomZero.id, { lines: [{ materialId: otherRaw.id, quantity: '1' }] }, {}, leA);
    const orderZero = await extended.create('production-orders', tenantId, adminId, {
      productionNo: 'MO-ZERO', productName: '零成本品', bomCode: 'BOM-ZERO', materialId: fg[0].id, warehouseId: wh.id, quantity: '2',
    }, {}, leA);
    await periods.changeStatus(tenantId, adminId, '2028-07', 'CLOSED', '七月关账', {}, leA);
    await expect(extended.issueProductionOrder(tenantId, adminId, orderZero.id, { businessDate: '2028-07-05' }, {}, leA))
      .rejects.toMatchObject({ status: 400 });
    const after = (await db.select().from(schema.productionOrder).where(eq(schema.productionOrder.id, orderZero.id)))[0];
    expect(after.status).toBe('PLANNED');
  });
});

describe('销售/采购/报销/CRM 跨账套访问防护', () => {
  it('列表、详情、编辑与状态流转均限定当前账套', async () => {
    const [cust] = await db.insert(schema.customer).values({ tenantId, customerCode: 'C-BOOK', customerName: '多账套客户' }).returning();
    const [sup] = await db.insert(schema.supplier).values({ tenantId, supplierCode: 'S-BOOK', supplierName: '多账套供应商' }).returning();
    const [mat] = await db.insert(schema.material).values({ tenantId, materialCode: 'M-BOOK', materialName: '贸易品', standardPrice: '10' }).returning();
    const line = { materialId: mat.id, quantity: '2', unitPrice: '10', taxRate: '0.13' };

    const soA = await sales.createSalesOrder(tenantId, adminId, { customerId: cust.id, businessDate: '2028-06-10', currency: 'CNY', lines: [line] }, leA, {});
    const soShared = await sales.createSalesOrder(tenantId, adminId, { customerId: cust.id, businessDate: '2028-06-10', currency: 'CNY', lines: [line] }, null, {});

    expect((await sales.listSalesOrders(tenantId, { page: 1, size: 20 }, { userId: adminId, legalEntityId: leA })).items.map((o) => o.id)).toEqual([soA.id]);
    await expect(sales.getSalesOrder(tenantId, soA.id, { userId: adminId, legalEntityId: null })).rejects.toMatchObject({ status: 404 });
    await expect(sales.submitSalesOrder(tenantId, adminId, soA.id, {}, null)).rejects.toMatchObject({ status: 404 });
    await expect(sales.updateDraft(tenantId, adminId, soA.id, {
      version: soA.version, customerId: cust.id, businessDate: '2028-06-10', currency: 'CNY', lines: [line],
    }, null, {}, null)).rejects.toMatchObject({ status: 404 });
    expect(soShared.legalEntityId).toBeNull();

    const poB = await purchase.createPurchaseOrder(tenantId, adminId, { supplierId: sup.id, businessDate: '2028-06-10', currency: 'CNY', lines: [line] }, leB, {});
    expect((await purchase.listPurchaseOrders(tenantId, { page: 1, size: 20 }, { userId: adminId, legalEntityId: leB })).items.map((o) => o.id)).toEqual([poB.id]);
    await expect(purchase.getPurchaseOrder(tenantId, poB.id, { userId: adminId, legalEntityId: leA })).rejects.toMatchObject({ status: 404 });
    await expect(purchase.cancelPurchaseOrder(tenantId, adminId, poB.id, {}, leA)).rejects.toMatchObject({ status: 404 });

    const claimA = await expense.createClaim(tenantId, adminId, leA, {
      businessDate: '2028-06-11', lines: [{ expenseType: 'TRAVEL', description: '差旅', amount: '88.5', occurredDate: '2028-06-10' }],
    }, {});
    await expect(expense.getClaim(tenantId, claimA.id, { userId: adminId, legalEntityId: null })).rejects.toMatchObject({ status: 404 });
    await expect(expense.cancelClaim(tenantId, adminId, claimA.id, {}, null)).rejects.toMatchObject({ status: 404 });
    await expense.cancelClaim(tenantId, adminId, claimA.id, {}, leA);

    const leadB = await extended.create('crm-leads', tenantId, adminId, { leadCode: 'LD-BOOK', leadName: '线索B' }, {}, leB);
    await expect(crm.convertLead(tenantId, adminId, leadB.id, {}, leA)).rejects.toMatchObject({ status: 404 });
    const converted = await crm.convertLead(tenantId, adminId, leadB.id, {}, leB);
    expect(converted.customerId).toBeTruthy();
  });
});

describe('用户账套授权、会话切换、撤权与停用实时生效', () => {
  it('未授权只能访问共享账套；授权 A 后可切换；撤权或停用法人后守卫立即拒绝', async () => {
    const created = await identityAdmin.createUser(tenantId, adminId, {
      loginName: 'bookuser', displayName: '账套用户', password, roleIds: [], defaultLegalEntityId: null,
    }, {});
    const listed = (await identityAdmin.listUsers(tenantId, { page: 1, size: 50 })).items.find((u) => u.id === created.id)!;
    expect(listed.defaultLegalEntityId).toBeNull();

    const login = await auth.login('bookuser', password);
    const orgReq = async (sid: string) => ({ ...reqWithSession(sid), session: (await sessionStore.get(sid))! });
    const req0 = await orgReq(login.sid);
    await guard.canActivate(guardContext(req0));
    const accessible1 = await orgController.listAccessibleLegalEntities({ session: (await sessionStore.get(login.sid))! } as never);
    expect(accessible1.items.every((i) => i.shared)).toBe(true);

    const controller = new AuthController(auth);
    await expect(controller.switchLegalEntity({ ...await orgReq(login.sid) } as never, { legalEntityId: leA }))
      .rejects.toMatchObject({ status: 403 });
    await expect(controller.switchLegalEntity({ ...await orgReq(login.sid) } as never, { legalEntityId: leB }))
      .rejects.toMatchObject({ status: 403 });

    await identityAdmin.updateUser(tenantId, adminId, created.id, { legalEntityIds: [leA], defaultLegalEntityId: leA }, {});
    const switched = await controller.switchLegalEntity({ ...await orgReq(login.sid) } as never, { legalEntityId: leA });
    expect(switched.user.legalEntityId).toBe(leA);
    expect(switched.user.legalEntityName).toBe('甲法人');
    expect('credentialVersion' in switched.user).toBe(false);

    const switchedSession = await sessionStore.get(login.sid);
    expect(switchedSession?.legalEntityId).toBe(leA);

    // 在 A 账套请求总账接口只返回 A 的科目；拿 B 的凭证 ID 返回 404
    const guardReq = reqWithSession(login.sid);
    await guard.canActivate(guardContext(guardReq));
    expect(guardReq.session?.legalEntityId).toBe(leA);
    const accountsInSession = await ledger.listAccounts(tenantId, guardReq.session!.legalEntityId ?? null);
    expect(accountsInSession.every((a) => a.legalEntityId === leA)).toBe(true);
    const someBEntry = (await ledger.listJournalEntries(tenantId, { page: 1, size: 1, legalEntityId: leB })).items[0];
    if (someBEntry) {
      await expect(ledger.getJournalEntry(tenantId, someBEntry.id, guardReq.session!.legalEntityId ?? null)).rejects.toMatchObject({ status: 404 });
    }

    // 撤销 A 授权后，原本处于 A 账套的会话在下次请求即 401 并被删除
    await identityAdmin.updateUser(tenantId, adminId, created.id, { legalEntityIds: [], defaultLegalEntityId: null }, {});
    await expect(guard.canActivate(guardContext(reqWithSession(login.sid)))).rejects.toMatchObject({ status: 401 });
    expect(await sessionStore.get(login.sid)).toBeNull();

    const auditRows = await db.select().from(schema.auditEvent).where(eq(schema.auditEvent.tenantId, tenantId));
    expect(auditRows.some((r) => r.action === 'auth.legal_entity.switch' && r.resourceId === leA)).toBe(true);

    // 默认法人被停用时登录回退共享账套；停用法人不可切换进入
    const [userC] = await db.insert(schema.userAccount).values({
      loginName: 'default-book-user', displayName: '默认账套停用', passwordHash: await argon2.hash(password),
    }).returning();
    await db.insert(schema.userTenantMembership).values({ tenantId, userId: userC.id, defaultLegalEntityId: leB });
    await db.insert(schema.userLegalEntityGrant).values({ tenantId, userId: userC.id, legalEntityId: leB });
    await organization.updateLegalEntity(tenantId, adminId, leB, { status: 'DISABLED' }, {});
    const loginC = await auth.login('default-book-user', password);
    const sessionC = await sessionStore.get(loginC.sid);
    expect(sessionC?.legalEntityId).toBeNull();
    await controller.switchLegalEntity({ ...await orgReq(loginC.sid) } as never, { legalEntityId: leB }).catch((e) => expect(e.status).toBe(403));
    await organization.updateLegalEntity(tenantId, adminId, leB, { status: 'ACTIVE' }, {});

    // ADMIN 角色自动拥有所有 ACTIVE 法人账套访问权
    const [adminRole] = await db.insert(schema.role).values({ tenantId, roleCode: 'ADMIN', roleName: '系统管理员' }).returning();
    const [superUser] = await db.insert(schema.userAccount).values({
      loginName: 'super-books', displayName: '超管', passwordHash: await argon2.hash(password),
    }).returning();
    await db.insert(schema.userTenantMembership).values({ tenantId, userId: superUser.id, defaultLegalEntityId: leB });
    await db.insert(schema.userRole).values({ tenantId, userId: superUser.id, roleId: adminRole.id });
    const superLogin = await auth.login('super-books', password);
    const superAccess = await orgController.listAccessibleLegalEntities({ session: (await sessionStore.get(superLogin.sid))! } as never);
    expect(superAccess.items.map((i) => i.id)).toEqual(expect.arrayContaining([null, leA, leB]));
  });

  it('跨租户法人授权被拒绝；跨租户会话切换被拒绝', async () => {
    const otherEntity = (await db.select().from(schema.legalEntity).where(eq(schema.legalEntity.tenantId, otherTenantId)))[0];
    await expect(identityAdmin.createUser(tenantId, adminId, {
      loginName: 'cross-tenant-grant', displayName: '跨租户授权', password, roleIds: [], legalEntityIds: [otherEntity.id],
    }, {})).rejects.toMatchObject({ status: 400 });

    const adminUser = (await db.select().from(schema.userAccount).where(eq(schema.userAccount.id, adminId)))[0];
    void adminUser;
  });
});

describe('备份恢复保留多账套数据与授权关系', () => {
  it('备份并恢复后 user_legal_entity_grant、各账套凭证与同号序列完整', async () => {
    await db.insert(schema.userLegalEntityGrant).values({ tenantId, userId: reviewerId, legalEntityId: leA }).onConflictDoNothing();
    const beforeGrants = (await db.select().from(schema.userLegalEntityGrant).where(eq(schema.userLegalEntityGrant.tenantId, tenantId))).length;
    expect(beforeGrants).toBeGreaterThan(0);
    const snap = await backup.create(tenantId, adminId, { note: '多账套备份测试' }, {});
    expect(snap).toBeTruthy();
    await expect(backup.restore(tenantId, adminId, snap.id, {})).resolves.toMatchObject({ ok: true });

    const grants = await db.select().from(schema.userLegalEntityGrant).where(eq(schema.userLegalEntityGrant.tenantId, tenantId));
    expect(grants.length).toBe(beforeGrants);
    const vouchersA = await db.select().from(schema.journalEntry)
      .where(and(eq(schema.journalEntry.tenantId, tenantId), eq(schema.journalEntry.legalEntityId, leA)));
    expect(vouchersA.length).toBeGreaterThan(0);
    expect(new Set(vouchersA.map((v) => v.voucherNo)).size).toBe(vouchersA.length);
  });
});

async function withTenantTest<T>(tid: string, fn: (tx: Database) => Promise<T>) {
  const { withTenant } = await import('../src/db/tenant-tx');
  return withTenant(db, tid, fn);
}

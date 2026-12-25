import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { and, eq, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as schema from '../src/db/schema';
import type { Database } from '../src/db/client';
import { AuditService } from '../src/modules/platform/audit.service';
import { BackupService } from '../src/modules/backup/backup.service';
import { LedgerService } from '../src/modules/finance/ledger.service';
import { AccountingPeriodService } from '../src/modules/finance/accounting-period.service';

const backupDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-backup-'));
process.env.NEXUS_BACKUP_DIR = backupDir;

const db = drizzle(new PGlite(), { schema }) as unknown as Database;
const audit = new AuditService(db);
const backup = new BackupService(db, audit);

let tenantAId = '';
let tenantBId = '';
const actorId = randomUUID();
let orgParentId = '';
let orgChildId = '';
let originalEntryId = '';
let reversalEntryId = '';

beforeAll(async () => {
  await db.execute(sql`set row_security = off`);
  await migrate(db as never, { migrationsFolder: path.resolve(__dirname, '../migrations') });
  const [tA] = await db.insert(schema.tenant).values({ tenantCode: 'BKA', tenantName: '备份租户A' }).returning();
  const [tB] = await db.insert(schema.tenant).values({ tenantCode: 'BKB', tenantName: '备份租户B' }).returning();
  tenantAId = tA.id;
  tenantBId = tB.id;
  await db.insert(schema.userAccount).values({ id: actorId, loginName: 'bk_actor', displayName: '备份管理员', passwordHash: 'x' });
  const [c] = await db.insert(schema.customer).values({ tenantId: tA.id, customerCode: 'BKC-1', customerName: '备份客户一' }).returning();
  await db.insert(schema.customer).values({ tenantId: tA.id, customerCode: 'BKC-2', customerName: '备份客户二' });
  const [m] = await db.insert(schema.material).values({ tenantId: tA.id, materialCode: 'BKM-1', materialName: '备份物料' }).returning();
  const [order] = await db.insert(schema.salesOrder).values({
    tenantId: tA.id, documentNo: 'SO-BK-1', customerId: c.id, businessDate: '2026-12-19',
    status: 'DRAFT', totalAmount: '10.000000', taxAmount: '0', createdBy: actorId,
  }).returning();
  await db.insert(schema.salesOrderLine).values({
    tenantId: tA.id, orderId: order.id, lineNo: 1, materialId: m.id, quantity: '2.000000',
    unitPrice: '5.000000', taxRate: '0', amount: '10.000000', taxAmount: '0.000000',
  });
  // 自引用外键：子部门先插入也应在恢复时正确排序
  const [parent] = await db.insert(schema.orgUnit).values({ tenantId: tA.id, orgCode: 'BKHQ', orgName: '总部', orgType: 'HQ' }).returning();
  orgParentId = parent.id;
  const [child] = await db.insert(schema.orgUnit).values({
    tenantId: tA.id, orgCode: 'BKD1', orgName: '一部', orgType: 'DEPARTMENT', parentId: parent.id,
  }).returning();
  orgChildId = child.id;
  await db.insert(schema.documentSequence).values({ tenantId: tA.id, scope: 'SALES_ORDER', periodKey: '202612', nextVal: 7 });
  const ledger = new LedgerService(db, audit);
  const accounts = await ledger.listAccounts(tenantAId);
  const original = await ledger.createManualEntry(tenantAId, actorId, null, {
    voucherDate: '2026-11-01', description: '备份原凭证', lines: [
      { accountId: accounts.find(a => a.accountCode === '6602')!.id, debit: '10' },
      { accountId: accounts.find(a => a.accountCode === '1002')!.id, credit: '10' },
    ],
  }, {});
  originalEntryId = original.id;
  await ledger.postEntry(tenantAId, randomUUID(), original.id, {});
  const reversed = await ledger.reverseEntry(tenantAId, actorId, original.id, {
    voucherDate: '2026-12-01', reason: '备份冲销关联',
  }, {});
  reversalEntryId = reversed.id;
  await new AccountingPeriodService(db, audit).changeStatus(tenantAId, actorId, '2026-11', 'CLOSED', '备份关闭期', {});
  // 0049/0050 新增表与自引用层级（预算 + 预算明细 + 预算调整）
  const [budget] = await db.insert(schema.budget).values({
    tenantId: tA.id, budgetCode: 'BKB-1', budgetName: '备份预算', fiscalYear: 2026, totalAmount: '100', status: 'DRAFT',
  }).returning();
  await db.insert(schema.budgetLine).values({
    tenantId: tA.id, budgetId: budget.id, lineNo: 1, annualAmount: '100',
  });
  await db.insert(schema.ssoConfig).values({
    tenantId: tA.id, providerType: 'SAML', name: '备份 SAML', enabled: true,
    samlEntityId: 'urn:nexus:bk', samlSsoUrl: 'https://idp.example.com/sso', samlCertificate: 'CERT',
  });
});

afterAll(() => {
  delete process.env.NEXUS_BACKUP_DIR;
  fs.rmSync(backupDir, { recursive: true, force: true });
});

describe('数据备份与恢复', () => {
  let backupId = '';
  let backupFileName = '';

  it('创建备份：导出全部租户表为 JSON 文件并登记记录', async () => {
    const row = await backup.create(tenantAId, actorId, { note: '首次备份' }, {});
    backupId = row.id;
    backupFileName = row.fileName;
    expect(row.fileName).toContain(tenantAId);
    expect(row.size).toBeGreaterThan(100);
    expect(row.note).toBe('首次备份');
    expect(row.tableCounts?.customer).toBe(2);
    expect(row.tableCounts?.org_unit).toBe(2);
    expect(fs.existsSync(path.join(backupDir, row.fileName))).toBe(true);

    const listed = await backup.list(tenantAId);
    expect(listed.items[0]).toMatchObject({ id: row.id, note: '首次备份', createdByName: '备份管理员' });
    expect((await backup.list(tenantBId)).items).toHaveLength(0);
  });

  it('下载备份文件包含租户快照内容', async () => {
    const file = await backup.download(tenantAId, backupId);
    expect(file.fileName).toBe(path.basename(backupFileName));
    const manifest = JSON.parse(file.buffer.toString('utf8'));
    expect(manifest.tenantId).toBe(tenantAId);
    expect(manifest.tables.customer).toHaveLength(2);
    expect(manifest.tables.org_unit).toHaveLength(2);
    expect(manifest.tables.accounting_period).toHaveLength(2);
    expect(manifest.tables.budget).toHaveLength(1);
    expect(manifest.tables.budget_line).toHaveLength(1);
    expect(manifest.tables.sso_config).toHaveLength(1);
    expect(manifest.tables.journal_entry.find((e: { id: string }) => e.id === reversalEntryId).reversal_of_id).toBe(originalEntryId);
  });

  it('恢复：清空租户业务数据后按快照回填（含自引用与无 id 表）', async () => {
    // 变更数据：新增客户、改名、删除部门（自引用）与订单行，改动编号序列
    await db.insert(schema.customer).values({ tenantId: tenantAId, customerCode: 'BKC-3', customerName: '新增客户' });
    await db.update(schema.customer).set({ customerName: '已改名客户' }).where(eq(schema.customer.customerCode, 'BKC-1'));
    await db.delete(schema.orgUnit).where(eq(schema.orgUnit.id, orgChildId));
    await db.delete(schema.salesOrderLine).where(eq(schema.salesOrderLine.tenantId, tenantAId));
    await db.update(schema.documentSequence).set({ nextVal: 99 }).where(eq(schema.documentSequence.tenantId, tenantAId));

    const result = await backup.restore(tenantAId, actorId, backupId, {});
    expect(result.ok).toBe(true);
    expect(result.restoredTables).toBeGreaterThan(5);
    expect(result.restoredRows).toBeGreaterThan(5);

    const customers = await db.select().from(schema.customer).where(eq(schema.customer.tenantId, tenantAId));
    expect(customers).toHaveLength(2);
    expect(customers.find((r) => r.customerCode === 'BKC-1')?.customerName).toBe('备份客户一');

    const orgs = await db.select().from(schema.orgUnit).where(eq(schema.orgUnit.tenantId, tenantAId));
    expect(orgs).toHaveLength(2);
    expect(orgs.find((o) => o.id === orgChildId)?.parentId).toBe(orgParentId);
    expect(orgs.find((o) => o.id === orgChildId)?.orgName).toBe('一部');

    const seq = await db.select().from(schema.documentSequence).where(eq(schema.documentSequence.tenantId, tenantAId));
    expect(seq.find((s) => s.scope === 'SALES_ORDER')?.nextVal).toBe(7);

    // 订单行随恢复保留（销售订单外键约束满足）
    const lines = await db.select().from(schema.salesOrderLine).where(eq(schema.salesOrderLine.tenantId, tenantAId));
    expect(lines).toHaveLength(1);
    const entries = await db.select().from(schema.journalEntry).where(eq(schema.journalEntry.tenantId, tenantAId));
    expect(entries.find(e => e.id === reversalEntryId)?.reversalOfId).toBe(originalEntryId);
    expect(entries.find(e => e.id === originalEntryId)?.reversedBy).toBe(actorId);
    const period = await db.select().from(schema.accountingPeriod).where(and(
      eq(schema.accountingPeriod.tenantId, tenantAId), eq(schema.accountingPeriod.period, '2026-11'),
    ));
    expect(period[0].status).toBe('CLOSED');
    const budgets = await db.select().from(schema.budget).where(eq(schema.budget.tenantId, tenantAId));
    expect(budgets).toHaveLength(1);
    const budgetLines = await db.select().from(schema.budgetLine).where(eq(schema.budgetLine.tenantId, tenantAId));
    expect(budgetLines).toHaveLength(1);
    expect(budgetLines[0].budgetId).toBe(budgets[0].id);
    const sso = await db.select().from(schema.ssoConfig).where(eq(schema.ssoConfig.tenantId, tenantAId));
    expect(sso[0].samlEntityId).toBe('urn:nexus:bk');

    const restoreEvents = await db.select().from(schema.auditEvent).where(eq(schema.auditEvent.action, 'backup.restore'));
    expect(restoreEvents.length).toBe(1);
  });

  it('租户隔离与删除：跨租户不可恢复/下载；删除备份同时移除文件', async () => {
    await expect(backup.restore(tenantBId, actorId, backupId, {})).rejects.toMatchObject({ status: 404 });
    await expect(backup.download(tenantBId, backupId)).rejects.toMatchObject({ status: 404 });

    await backup.remove(tenantAId, actorId, backupId, {});
    expect(fs.existsSync(path.join(backupDir, backupFileName))).toBe(false);
    expect((await backup.list(tenantAId)).items).toHaveLength(0);
    await expect(backup.remove(tenantAId, actorId, backupId, {})).rejects.toMatchObject({ status: 404 });
  });
});

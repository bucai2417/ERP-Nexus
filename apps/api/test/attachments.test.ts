import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { eq, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as schema from '../src/db/schema';
import type { Database } from '../src/db/client';
import { AuditService } from '../src/modules/platform/audit.service';
import { AttachmentService } from '../src/modules/attachments/attachment.service';

const uploadDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-attach-'));
process.env.NEXUS_UPLOAD_DIR = uploadDir;

const db = drizzle(new PGlite(), { schema }) as unknown as Database;
const audit = new AuditService(db);
const attachments = new AttachmentService(db, audit);

let tenantAId = '';
let tenantBId = '';
let orderId = '';
const actorId = randomUUID();

beforeAll(async () => {
  await db.execute(sql`set row_security = off`);
  await migrate(db as never, { migrationsFolder: path.resolve(__dirname, '../migrations') });
  const [tA] = await db.insert(schema.tenant).values({ tenantCode: 'ATA', tenantName: '附件租户A' }).returning();
  const [tB] = await db.insert(schema.tenant).values({ tenantCode: 'ATB', tenantName: '附件租户B' }).returning();
  tenantAId = tA.id;
  tenantBId = tB.id;
  const [c] = await db.insert(schema.customer).values({ tenantId: tA.id, customerCode: 'AC-1', customerName: '附件客户' }).returning();
  const [order] = await db.insert(schema.salesOrder).values({
    tenantId: tA.id, documentNo: 'SO-ATT-0001', customerId: c.id, businessDate: '2026-12-19',
    status: 'DRAFT', totalAmount: '1', taxAmount: '0', createdBy: actorId,
  }).returning();
  orderId = order.id;
});

afterAll(() => {
  delete process.env.NEXUS_UPLOAD_DIR;
  fs.rmSync(uploadDir, { recursive: true, force: true });
});

describe('附件管理：上传、列表、下载与删除', () => {
  it('上传 → 列表 → 读取 → 删除，文件落盘并写审计', async () => {
    const content = Buffer.from('hello attachment 附件内容');
    const uploaded = await attachments.upload(tenantAId, actorId, {
      entityType: 'sales-order',
      entityId: orderId,
      fileName: '合同扫描件.pdf',
      mimeType: 'application/pdf',
      contentBase64: content.toString('base64'),
    }, {});
    expect(uploaded.fileName).toBe('合同扫描件.pdf');
    expect(uploaded.size).toBe(content.length);

    const listed = await attachments.list(tenantAId, 'sales-order', orderId);
    expect(listed.items).toHaveLength(1);
    expect(listed.items[0].id).toBe(uploaded.id);
    expect(listed.items[0].fileName).toBe('合同扫描件.pdf');

    const meta = await attachments.getMeta(tenantAId, uploaded.id);
    expect(meta.mimeType).toBe('application/pdf');
    const bytes = attachments.readFile(meta);
    expect(bytes.toString()).toBe('hello attachment 附件内容');
    expect(fs.existsSync(path.join(uploadDir, meta.storageKey))).toBe(true);

    await attachments.remove(tenantAId, actorId, uploaded.id, {});
    expect((await attachments.list(tenantAId, 'sales-order', orderId)).items).toHaveLength(0);
    expect(fs.existsSync(path.join(uploadDir, meta.storageKey))).toBe(false);

    const uploadEvents = await db.select().from(schema.auditEvent).where(eq(schema.auditEvent.action, 'attachment.upload'));
    const deleteEvents = await db.select().from(schema.auditEvent).where(eq(schema.auditEvent.action, 'attachment.delete'));
    expect(uploadEvents.length).toBe(1);
    expect(deleteEvents.length).toBe(1);
  });

  it('无效内容 / 不存在单据 / 跨租户访问被拦截', async () => {
    await expect(attachments.upload(tenantAId, actorId, {
      entityType: 'sales-order', entityId: orderId, fileName: 'empty.txt', contentBase64: '!!!!',
    }, {})).rejects.toMatchObject({ status: 400 });

    await expect(attachments.upload(tenantAId, actorId, {
      entityType: 'sales-order', entityId: randomUUID(), fileName: 'a.txt',
      contentBase64: Buffer.from('x').toString('base64'),
    }, {})).rejects.toMatchObject({ status: 404 });

    const uploaded = await attachments.upload(tenantAId, actorId, {
      entityType: 'sales-order', entityId: orderId, fileName: 'note.txt',
      contentBase64: Buffer.from('note').toString('base64'),
    }, {});
    await expect(attachments.getMeta(tenantBId, uploaded.id)).rejects.toMatchObject({ status: 404 });
    expect((await attachments.list(tenantBId, 'sales-order', orderId)).items).toHaveLength(0);
  });

  it('扩展业务实体附件 + 附件中心概览与跨实体列表', async () => {
    const [ct] = await db.insert(schema.contract).values({
      tenantId: tenantAId, contractCode: 'CT-ATT-001', title: '附件合同', amount: '100',
    }).returning();
    const up = await attachments.upload(tenantAId, actorId, {
      entityType: 'contract', entityId: ct.id, fileName: '合同附件.txt',
      contentBase64: Buffer.from('contract attachment').toString('base64'),
    }, {});
    expect(up.entityType).toBe('contract');
    expect((await attachments.list(tenantAId, 'contract', ct.id)).items).toHaveLength(1);

    const overview = await attachments.overview(tenantAId);
    expect(overview.byType.find((b) => b.entityType === 'contract')?.count).toBe(1);
    expect(overview.totalFiles).toBeGreaterThanOrEqual(1);

    const all = await attachments.listAll(tenantAId, { page: 1, size: 20 });
    const row = all.items.find((i) => i.id === up.id)!;
    expect(row.entityNo).toBe('CT-ATT-001');
    expect(row.fileName).toBe('合同附件.txt');
    const filtered = await attachments.listAll(tenantAId, { entityType: 'contract', page: 1, size: 20 });
    expect(filtered.items.every((i) => i.entityType === 'contract')).toBe(true);
    expect((await attachments.listAll(tenantBId, { page: 1, size: 20 })).items).toHaveLength(0);
  });
});

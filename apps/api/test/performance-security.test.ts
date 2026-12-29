import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import * as argon2 from 'argon2';
import { eq, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as schema from '../src/db/schema';
import type { Database } from '../src/db/client';
import { AuditService } from '../src/modules/platform/audit.service';
import { AttachmentService } from '../src/modules/attachments/attachment.service';
import { assertSafeUpload, resolveKey, sha256, sniffMime } from '../src/common/file-storage';
import { decodeCursor, encodeCursor, parseOrderListSort } from '../src/common/pagination';
import { AuthService, assertPasswordStrength } from '../src/modules/identity/auth.service';
import { sessionStore } from '../src/common/session-store';

const pg = new PGlite();
const db = drizzle(pg, { schema }) as unknown as Database;
const audit = new AuditService(db);
const attachments = new AttachmentService(db, audit);
const auth = new AuthService(db, audit, { ipMaxAttempts: 100 });
let tenantId = '';
let orderId = '';
const actorId = randomUUID();

beforeAll(async () => {
  await db.execute(sql`set row_security = off`);
  await migrate(db as never, { migrationsFolder: path.resolve(__dirname, '../migrations') });
  const [t] = await db.insert(schema.tenant).values({ tenantCode: 'PERF-SEC', tenantName: '性能安全租户' }).returning();
  tenantId = t.id;
  const [c] = await db.insert(schema.customer).values({ tenantId, customerCode: 'PS-1', customerName: '性能客户' }).returning();
  const [o] = await db.insert(schema.salesOrder).values({
    tenantId, documentNo: 'SO-PS-0001', customerId: c.id, businessDate: '2026-12-20',
    status: 'DRAFT', totalAmount: '1', taxAmount: '0', createdBy: actorId,
  }).returning();
  orderId = o.id;
});
afterAll(async () => {
  auth.onModuleDestroy();
  await pg.close();
});

describe('数据库性能与索引', () => {
  it('0074 迁移创建 file_blob 与高频复合索引，且 RLS 已启用', async () => {
    const tables = await db.execute(sql`select to_regclass('file_blob') as ok`);
    expect((tables as { rows: { ok: string }[] }).rows[0].ok).toBe('file_blob');
    const indexes = await db.execute(sql`select indexname from pg_indexes where indexname in (
      'idx_file_blob_tenant', 'idx_file_attachment_tenant_recent', 'idx_file_attachment_entity_recent',
      'idx_audit_event_tenant_recent')`);
    const names = (indexes as { rows: { indexname: string }[] }).rows.map((r) => r.indexname);
    expect(names).toHaveLength(4);
    const rls = await db.execute(sql`select relrowsecurity from pg_class where relname = 'file_blob'`);
    expect((rls as { rows: { relrowsecurity: boolean }[] }).rows[0].relrowsecurity).toBe(true);
  });

  it('游标编解码与排序字段白名单拒绝注入', () => {
    const token = encodeCursor({ createdAt: '2026-12-20T10:00:00.000Z', id: randomUUID() });
    expect(decodeCursor(token)).toMatchObject({ createdAt: '2026-12-20T10:00:00.000Z' });
    expect(decodeCursor('not-base64-json')).toBeNull();
    expect(decodeCursor(encodeCursor({ createdAt: 'x', id: 'y' }))).toBeNull();
    expect(parseOrderListSort({ sort: 'createdAt; DROP TABLE sales_order' }).sort).toBe('createdAt');
    expect(parseOrderListSort({ sort: 'totalAmount', order: 'asc' })).toEqual({ sort: 'totalAmount', order: 'asc' });
  });

  it('附件概览在 SQL 侧聚合，与明细一致', async () => {
    const content = Buffer.from('aggregate overview test');
    await attachments.uploadBuffer(tenantId, actorId, {
      entityType: 'sales-order', entityId: orderId, fileName: 'a.txt', mimeType: 'text/plain', buffer: content,
    }, {});
    await attachments.uploadBuffer(tenantId, actorId, {
      entityType: 'sales-order', entityId: orderId, fileName: 'b.txt', mimeType: 'text/plain', buffer: Buffer.from('second'),
    }, {});
    const overview = await attachments.overview(tenantId);
    const listed = await attachments.list(tenantId, 'sales-order', orderId);
    expect(overview.totalFiles).toBe(listed.items.length);
    expect(overview.totalSize).toBe(listed.items.reduce((sum, item) => sum + item.size, 0));
  });
});

describe('文件存储安全与去重', () => {
  it('resolveKey 拦截路径穿越，魔数与危险类型校验生效', () => {
    expect(() => resolveKey('/tmp/uploads', '../outside')).toThrow('非法的文件存储路径');
    expect(() => resolveKey('/tmp/uploads', 'a/../../b')).toThrow('非法的文件存储路径');
    expect(sniffMime(Buffer.from('%PDF-1.7'))).toBe('application/pdf');
    expect(sniffMime(Buffer.from('<script>alert(1)</script>'))).toBe('text/html');
    expect(() => assertSafeUpload('x.html', 'text/html', Buffer.from('<html></html>'))).toThrow();
    expect(() => assertSafeUpload('x.svg', 'image/svg+xml', Buffer.from('<svg></svg>'))).toThrow();
    expect(() => assertSafeUpload('x.pdf', 'application/pdf', Buffer.from('<script>alert(1)</script>'))).toThrow();
    expect(() => assertSafeUpload('ok.txt', 'text/plain', Buffer.from('plain'))).not.toThrow();
  });

  it('同租户相同内容命中 SHA-256 去重，删除后引用计数正确', async () => {
    const buffer = Buffer.from(`dedup-${randomUUID()}`);
    const a = await attachments.uploadBuffer(tenantId, actorId, {
      entityType: 'sales-order', entityId: orderId, fileName: 'a.txt', mimeType: 'text/plain', buffer,
    }, {});
    const b = await attachments.uploadBuffer(tenantId, actorId, {
      entityType: 'sales-order', entityId: orderId, fileName: 'b.txt', mimeType: 'text/plain', buffer,
    }, {});
    const metaA = await attachments.getMeta(tenantId, a.id);
    const metaB = await attachments.getMeta(tenantId, b.id);
    expect(metaA.storageKey).toBe(metaB.storageKey);
    const [blob] = await db.select().from(schema.fileBlob).where(eq(schema.fileBlob.sha256, sha256(buffer)));
    expect(blob.refCount).toBe(2);
    await attachments.remove(tenantId, actorId, a.id, {});
    const [afterDelete] = await db.select().from(schema.fileBlob).where(eq(schema.fileBlob.sha256, sha256(buffer)));
    expect(afterDelete.refCount).toBe(1);
    expect(attachments.readFile(metaB).equals(buffer)).toBe(true);
    await attachments.remove(tenantId, actorId, b.id, {});
    expect(await db.select().from(schema.fileBlob).where(eq(schema.fileBlob.sha256, sha256(buffer)))).toHaveLength(0);
  });
});

describe('登录与会话安全', () => {
  it('弱口令被拒绝，会话上限踢出最旧会话', async () => {
    expect(() => assertPasswordStrength('12345678')).toThrow();
    expect(() => assertPasswordStrength('aaaaaaaa')).toThrow();
    const pw = 'NexusTest!2026';
    expect(() => assertPasswordStrength(pw)).not.toThrow();
    const [user] = await db.insert(schema.userAccount).values({
      loginName: `sess-${randomUUID().slice(0, 8)}`,
      displayName: '会话上限用户',
      passwordHash: await argon2.hash(pw, { type: argon2.argon2id }),
    }).returning();
    await db.insert(schema.userTenantMembership).values({ tenantId, userId: user.id });
    const first = await sessionStore.set(randomUUID(), {
      userId: user.id, loginName: user.loginName, displayName: user.displayName,
      tenantId, tenantName: '性能安全租户', legalEntityId: null, legalEntityName: null, roles: [], permissions: [],
    }, 3600);
    expect(first).toEqual([]);
    const sids: string[] = [];
    for (let i = 0; i < 6; i++) {
      const sid = randomUUID();
      await sessionStore.set(sid, {
        userId: user.id, loginName: user.loginName, displayName: user.displayName,
        tenantId, tenantName: '性能安全租户', legalEntityId: null, legalEntityName: null, roles: [], permissions: [],
      }, 3600);
      sids.push(sid);
    }
    expect(await sessionStore.get(sids[0])).toBeNull();
    expect(await sessionStore.get(sids[5])).not.toBeNull();
  });
});

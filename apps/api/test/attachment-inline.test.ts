import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { describe, expect, it } from 'vitest';
import { PERMISSIONS as P } from '@nexus/shared';
import * as schema from '../src/db/schema';
import type { Database } from '../src/db/client';
import { AuditService } from '../src/modules/platform/audit.service';
import { AttachmentService } from '../src/modules/attachments/attachment.service';
import { AttachmentController } from '../src/modules/attachments/attachment.controller';

const db = drizzle(new PGlite(), { schema }) as unknown as Database;
const audit = new AuditService(db);
const service = new AttachmentService(db, audit);
const controller = new AttachmentController(service);
const actor = { tenantId: '', userId: randomUUID(), permissions: [P.ATTACHMENT_MANAGE, P.CONTRACT_VIEW] };
const reqOf = () => ({ session: { ...actor, roles: [] }, headers: {}, id: 'req-inline', ip: '127.0.0.1' } as never);

let uploadedId = '';

describe('附件在线预览安全控制', () => {
  it('仅白名单 MIME 在 inline=1 时返回 inline，其余强制下载', async () => {
    await db.execute(sql`set row_security = off`);
    await migrate(db as never, { migrationsFolder: path.resolve(__dirname, '../migrations') });
    const [tenant] = await db.insert(schema.tenant).values({ tenantCode: 'INL-1', tenantName: '预览租户' }).returning();
    actor.tenantId = tenant.id;
    const [contract] = await db.insert(schema.contract).values({
      tenantId: tenant.id, contractCode: 'CT-INL-1', title: '预览测试合同', amount: '100',
    }).returning();

    const upload = async (fileName: string, mimeType: string, content: Buffer) =>
      service.upload(actor.tenantId, actor.userId, {
        entityType: 'contract', entityId: contract.id, fileName, mimeType, contentBase64: content.toString('base64'),
      }, {});

    const headersOf = async (id: string, inline?: string) => {
      const captured: Record<string, string> = {};
      await controller.download(reqOf(), id, inline, { header: (k: string, v: string) => { captured[k] = v; } } as never);
      return captured;
    };

    const pdf = await upload('合同.pdf', 'application/pdf', Buffer.from('%PDF-1.4\n1 0 obj'));
    uploadedId = pdf.id;
    const inline = await headersOf(pdf.id, '1');
    expect(inline['Content-Disposition']).toContain('inline;');
    expect(inline['Content-Type']).toBe('application/pdf');
    expect(inline['X-Content-Type-Options']).toBe('nosniff');
    expect((await headersOf(pdf.id, '0'))['Content-Disposition']).toContain('attachment;');

    const txt = await upload('说明.txt', 'text/plain', Buffer.from('plain note'));
    expect((await headersOf(txt.id, '1'))['Content-Disposition']).toContain('attachment;');
    await expect(upload('恶意.svg', 'image/svg+xml', Buffer.from('<svg onload="alert(1)"/>'))).rejects.toThrow();
    await expect(upload('伪装.pdf', 'application/pdf', Buffer.from('<html><script>alert(1)</script>'))).rejects.toThrow();
  });
});

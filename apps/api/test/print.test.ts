import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { eq, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { beforeAll, describe, expect, it } from 'vitest';
import * as schema from '../src/db/schema';
import type { Database } from '../src/db/client';
import { AuditService } from '../src/modules/platform/audit.service';
import { PrintService } from '../src/modules/print/print.service';

const db = drizzle(new PGlite(), { schema }) as unknown as Database;
const audit = new AuditService(db);
const print = new PrintService(db, audit);

let tenantAId = '';
let tenantBId = '';
let actorId = '';
let orderId = '';

const simpleConfig = {
  title: '销售订单（自定义）',
  companyName: '示例公司',
  headerFields: [{ label: '订单号', field: 'documentNo' }],
  lineColumns: [{ label: '物料', field: 'materialName' }, { label: '数量', field: 'quantity', align: 'right' as const }],
  footerFields: [{ label: '价税合计', field: 'grandTotal' }],
  note: '自定义模板备注',
};

beforeAll(async () => {
  await db.execute(sql`set row_security = off`);
  await migrate(db as never, { migrationsFolder: path.resolve(__dirname, '../migrations') });
  const [tA] = await db.insert(schema.tenant).values({ tenantCode: 'PRA', tenantName: '打印租户A' }).returning();
  const [tB] = await db.insert(schema.tenant).values({ tenantCode: 'PRB', tenantName: '打印租户B' }).returning();
  tenantAId = tA.id;
  tenantBId = tB.id;
  actorId = randomUUID();
  const [c] = await db.insert(schema.customer).values({
    tenantId: tA.id, customerCode: 'PC-1', customerName: '打印客户', contactName: '张三',
  }).returning();
  const [m] = await db.insert(schema.material).values({
    tenantId: tA.id, materialCode: 'PM-1', materialName: '打印物料', spec: '规格A', uomCode: '件',
  }).returning();
  const [order] = await db.insert(schema.salesOrder).values({
    tenantId: tA.id, documentNo: 'SO-PRINT-0001', customerId: c.id, businessDate: '2026-12-19',
    status: 'APPROVED', totalAmount: '18.000000', taxAmount: '2.340000', createdBy: actorId,
  }).returning();
  orderId = order.id;
  await db.insert(schema.salesOrderLine).values({
    tenantId: tA.id, orderId, lineNo: 1, materialId: m.id, quantity: '2.000000', unitPrice: '9.000000',
    taxRate: '0.130000', amount: '18.000000', taxAmount: '2.340000',
  });
});

describe('打印中心：模板、渲染数据与打印记录', () => {
  it('模板列表含系统默认模板；自定义模板创建/重名冲突/更新/删除', async () => {
    const initial = await print.listTemplates(tenantAId, 'sales-order');
    expect(initial.items).toHaveLength(1);
    expect(initial.items[0]).toMatchObject({ id: null, isSystem: true, name: '系统默认模板' });

    const created = await print.createTemplate(tenantAId, actorId, {
      entityType: 'sales-order',
      name: '自定义 A4',
      config: simpleConfig,
    }, {});
    expect(created.name).toBe('自定义 A4');
    await expect(print.createTemplate(tenantAId, actorId, {
      entityType: 'sales-order',
      name: '自定义 A4',
      config: simpleConfig,
    }, {})).rejects.toMatchObject({ status: 409 });

    const listed = await print.listTemplates(tenantAId, 'sales-order');
    expect(listed.items).toHaveLength(2);
    expect(listed.items[1]).toMatchObject({ id: created.id, isSystem: false, name: '自定义 A4' });

    const updated = await print.updateTemplate(tenantAId, actorId, created.id, { name: '自定义 A4 二版' }, {});
    expect(updated.name).toBe('自定义 A4 二版');
    await expect(print.updateTemplate(tenantBId, actorId, created.id, { name: '越权' }, {})).rejects.toMatchObject({ status: 404 });

    await print.deleteTemplate(tenantAId, actorId, created.id, {});
    expect((await print.listTemplates(tenantAId, 'sales-order')).items).toHaveLength(1);
    await expect(print.deleteTemplate(tenantAId, actorId, created.id, {})).rejects.toMatchObject({ status: 404 });
  });

  it('渲染销售订单：变量、明细循环、状态标签与合计', async () => {
    const doc = await print.render(tenantAId, 'sales-order', orderId);
    expect(doc.entityNo).toBe('SO-PRINT-0001');
    expect(doc.data.documentNo).toBe('SO-PRINT-0001');
    expect(doc.data.customerName).toBe('打印客户');
    expect(doc.data.customerContact).toBe('张三');
    expect(doc.data.statusLabel).toBe('已批准');
    expect(doc.data.grandTotal).toBe('20.34');
    expect(doc.lines).toHaveLength(1);
    expect(doc.lines[0]).toMatchObject({
      lineNo: '1', materialCode: 'PM-1', materialName: '打印物料', spec: '规格A', quantity: '2.000000',
    });
    await expect(print.render(tenantAId, 'sales-order', randomUUID())).rejects.toMatchObject({ status: 404 });
  });

  it('渲染遵循数据范围：无角色的其他用户无法获取非本人创建的单据', async () => {
    const stranger = randomUUID();
    await expect(
      print.render(tenantAId, 'sales-order', orderId, { userId: stranger }),
    ).rejects.toMatchObject({ status: 404 });

    const [customerRow] = await db.select().from(schema.customer).limit(1);
    const [own] = await db.insert(schema.salesOrder).values({
      tenantId: tenantAId, documentNo: 'SO-PRINT-0002', customerId: customerRow.id,
      businessDate: '2026-12-19', status: 'DRAFT', totalAmount: '1', taxAmount: '0', createdBy: stranger,
    }).returning();
    const doc = await print.render(tenantAId, 'sales-order', own.id, { userId: stranger });
    expect(doc.entityNo).toBe('SO-PRINT-0002');
  });

  it('打印记录写入 print_record 与审计事件', async () => {
    const rec = await print.recordPrint(tenantAId, actorId, {
      entityType: 'sales-order', entityId: orderId, templateId: null, templateName: '系统默认模板',
    }, {});
    expect(rec.entityNo).toBe('SO-PRINT-0001');
    expect(rec.printedBy).toBe(actorId);
    const events = await db.select().from(schema.auditEvent).where(eq(schema.auditEvent.action, 'print.record'));
    expect(events.length).toBe(1);
    expect(events[0].resourceId).toBe(orderId);
    await expect(print.recordPrint(tenantAId, actorId, {
      entityType: 'sales-order', entityId: randomUUID(), templateId: null, templateName: 'x',
    }, {})).rejects.toMatchObject({ status: 404 });
  });
});

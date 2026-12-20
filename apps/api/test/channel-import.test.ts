import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import * as schema from '../src/db/schema';
import type { Database } from '../src/db/client';
import { withTenant } from '../src/db/tenant-tx';
import { AuditService } from '../src/modules/platform/audit.service';
import { NotificationChannelService } from '../src/modules/platform/notification-channel.service';
import { pushNotification } from '../src/modules/platform/notification-sink';
import { MasterDataService } from '../src/modules/masterdata/masterdata.service';

const memDb = drizzle(new PGlite(), { schema });
const db = memDb as unknown as Database;
const audit = new AuditService(db);
const channels = new NotificationChannelService(db, audit);
const masterdata = new MasterDataService(db, audit);
const fetchMock = vi.fn();

let tenantAId = '';
let tenantBId = '';
const actorId = randomUUID();
let userId = '';

beforeAll(async () => {
  await memDb.execute(sql`set row_security = off`);
  await migrate(memDb, { migrationsFolder: path.resolve(__dirname, '../migrations') });
  const [tA] = await memDb.insert(schema.tenant).values({ tenantCode: 'CHA', tenantName: '通道租户A' }).returning();
  const [tB] = await memDb.insert(schema.tenant).values({ tenantCode: 'CHB', tenantName: '通道租户B' }).returning();
  tenantAId = tA.id;
  tenantBId = tB.id;
  userId = randomUUID();
  vi.stubGlobal('fetch', fetchMock);
});

afterAll(() => {
  vi.unstubAllGlobals();
});

describe('消息通道（企业微信 / 钉钉 / 通用 Webhook）', () => {
  it('通道配置新增/更新、密钥不回显、租户隔离', async () => {
    expect(await channels.getChannel(tenantAId)).toBeNull();
    const created = await channels.upsertChannel(tenantAId, actorId, {
      channelType: 'WECOM', webhookUrl: 'https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=abc', enabled: true,
    }, {});
    expect(created.channelType).toBe('WECOM');
    expect(created.hasSecret).toBe(false);
    const updated = await channels.upsertChannel(tenantAId, actorId, {
      channelType: 'DINGTALK', webhookUrl: 'https://oapi.dingtalk.com/robot/send?access_token=tok', secret: 'SEC123', enabled: true,
    }, {});
    expect(updated.id).toBe(created.id);
    expect(updated.channelType).toBe('DINGTALK');
    expect(updated.hasSecret).toBe(true);
    expect(updated).not.toHaveProperty('secret');
    expect(await channels.getChannel(tenantBId)).toBeNull();
  });

  it('pushNotification 在启用通道时写入外发队列；停用后不写入；dispatchAll 投递并签名', async () => {
    await withTenant(db, tenantAId, (tx) =>
      pushNotification(tx, { tenantId: tenantAId, userId, type: 'APPROVAL_TASK', title: '待审批：测试单', content: '节点：经理审批', link: '/workflow' }),
    );
    let rows = await db.select().from(schema.notificationDispatch);
    expect(rows).toHaveLength(1);
    expect(rows[0].status).toBe('PENDING');

    fetchMock.mockReset();
    fetchMock.mockResolvedValue({ ok: true, text: async () => JSON.stringify({ errcode: 0 }) });
    const result = await channels.dispatchAll();
    expect(result.sent).toBe(1);
    expect(result.failed).toBe(0);
    const [calledUrl, calledInit] = fetchMock.mock.calls[0] as [string, { body: string; method: string }];
    expect(calledUrl).toContain('oapi.dingtalk.com/robot/send');
    expect(calledUrl).toContain('timestamp=');
    expect(calledUrl).toContain('sign=');
    expect(calledInit.method).toBe('POST');
    expect(JSON.parse(calledInit.body)).toMatchObject({ msgtype: 'text' });
    expect(calledInit.body).toContain('待审批：测试单');
    rows = await db.select().from(schema.notificationDispatch);
    expect(rows[0].status).toBe('SENT');
    expect(rows[0].attempts).toBe(1);

    // 停用通道后不再入队
    await channels.upsertChannel(tenantAId, actorId, {
      channelType: 'DINGTALK', webhookUrl: 'https://oapi.dingtalk.com/robot/send?access_token=tok', enabled: false,
    }, {});
    await withTenant(db, tenantAId, (tx) =>
      pushNotification(tx, { tenantId: tenantAId, userId, title: '停用后通知' }),
    );
    rows = await db.select().from(schema.notificationDispatch);
    expect(rows).toHaveLength(1);
  });

  it('投递失败计入重试次数；测试发送返回成功或错误', async () => {
    await channels.upsertChannel(tenantAId, actorId, {
      channelType: 'WECOM', webhookUrl: 'https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=abc', enabled: true,
    }, {});
    await withTenant(db, tenantAId, (tx) =>
      pushNotification(tx, { tenantId: tenantAId, userId, title: '重试通知' }),
    );
    fetchMock.mockReset();
    fetchMock.mockResolvedValueOnce({ ok: false, status: 502, text: async () => '' });
    const failed = await channels.dispatchAll();
    expect(failed.failed).toBe(1);
    const pending = (await db.select().from(schema.notificationDispatch)).find((r) => r.title === '重试通知')!;
    expect(pending.status).toBe('PENDING');
    expect(pending.attempts).toBe(1);
    expect(pending.lastError).toContain('HTTP 502');

    fetchMock.mockResolvedValueOnce({ ok: true, text: async () => JSON.stringify({ errcode: 0 }) });
    expect(await channels.sendTest(tenantAId)).toEqual({ ok: true });
    fetchMock.mockRejectedValueOnce(new Error('network down'));
    const bad = await channels.sendTest(tenantAId);
    expect(bad.ok).toBe(false);
    expect(bad.error).toContain('network down');
  });
});

describe('主数据批量导入（期初建账模板）', () => {
  it('逐条校验：成功导入、重复编码与非法数据计入错误清单', async () => {
    const result = await masterdata.importMasterData('customer', tenantAId, actorId, [
      { customerCode: 'IMP-C1', customerName: '导入客户一' },
      { customerCode: 'IMP-C1', customerName: '重复客户' },
      { customerCode: 'IMP-C2' },
    ], {});
    expect(result.total).toBe(3);
    expect(result.imported).toBe(1);
    expect(result.failed).toBe(2);
    expect(result.errors.map((e) => e.index)).toEqual([1, 2]);
    const list = await masterdata.listCustomers(tenantAId, { page: 1, size: 20, keyword: 'IMP-C1' });
    expect(list.total).toBe(1);

    const materials = await masterdata.importMasterData('material', tenantAId, actorId, [
      { materialCode: 'IMP-M1', materialName: '导入物料一', trackingType: 'BATCH' },
    ], {});
    expect(materials).toMatchObject({ total: 1, imported: 1, failed: 0 });
    const materialsList = await masterdata.listMaterials(tenantAId, { page: 1, size: 20, keyword: 'IMP-M1' });
    expect(materialsList.items[0].trackingType).toBe('BATCH');

    const suppliers = await masterdata.importMasterData('supplier', tenantBId, actorId, [
      { supplierCode: 'IMP-S1', supplierName: '导入供应商一' },
    ], {});
    expect(suppliers.imported).toBe(1);
  });
});

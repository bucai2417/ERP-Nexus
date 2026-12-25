import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { PERMISSIONS as P } from '@nexus/shared';
import { sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { beforeAll, describe, expect, it } from 'vitest';
import * as schema from '../src/db/schema';
import type { Database } from '../src/db/client';
import { withTenant } from '../src/db/tenant-tx';
import { resolvePermissions } from '../src/modules/identity/access';
import { IdentityAdminService } from '../src/modules/identity/identity-admin.service';
import { AuditService } from '../src/modules/platform/audit.service';
import { WorkflowService } from '../src/modules/workflow/workflow.service';
import { SalesOrderService } from '../src/modules/sales/sales-order.service';
import { PurchaseOrderService } from '../src/modules/purchase/purchase-order.service';
import { ExpenseService } from '../src/modules/expense/expense.service';

const memDb = drizzle(new PGlite(), { schema });
const db = memDb as unknown as Database;
const audit = new AuditService(db);
const identity = new IdentityAdminService(db, audit);
const workflow = new WorkflowService(db, audit);
const sales = new SalesOrderService(db, audit, workflow);
const purchases = new PurchaseOrderService(db, audit, workflow);
const expenses = new ExpenseService(db, audit, workflow);

let tenantId = '';
let deptA = '';
let deptA1 = '';
let deptB = '';
let customerId = '';
let supplierId = '';
const actorId = randomUUID();

const users: Record<string, { id: string; orgUnitId: string | null }> = {};

async function mkUser(key: string, orgUnitId: string | null, roleId: string | null) {
  const id = randomUUID();
  await memDb.insert(schema.userAccount).values({ id, loginName: `scope_${key}`, displayName: key, passwordHash: 'x' });
  await memDb.insert(schema.userTenantMembership).values({ tenantId, userId: id, orgUnitId });
  if (roleId) await memDb.insert(schema.userRole).values({ tenantId, userId: id, roleId });
  users[key] = { id, orgUnitId };
  return id;
}

async function mkRole(code: string, scopeType: string) {
  const [r] = await memDb.insert(schema.role).values({ tenantId, roleCode: code, roleName: code, scopeType }).returning();
  return r.id;
}

beforeAll(async () => {
  await memDb.execute(sql`set row_security = off`);
  await migrate(memDb, { migrationsFolder: path.resolve(__dirname, '../migrations') });
  const [t] = await memDb.insert(schema.tenant).values({ tenantCode: 'DSCA', tenantName: '数据范围租户' }).returning();
  tenantId = t.id;

  const [hq] = await memDb.insert(schema.orgUnit).values({ tenantId, orgCode: 'HQ', orgName: '总部', orgType: 'HQ' }).returning();
  const [a] = await memDb.insert(schema.orgUnit).values({ tenantId, orgCode: 'A', orgName: '部门A', orgType: 'DEPARTMENT', parentId: hq.id }).returning();
  deptA = a.id;
  const [a1] = await memDb.insert(schema.orgUnit).values({ tenantId, orgCode: 'A1', orgName: '部门A1', orgType: 'DEPARTMENT', parentId: a.id }).returning();
  deptA1 = a1.id;
  const [b] = await memDb.insert(schema.orgUnit).values({ tenantId, orgCode: 'B', orgName: '部门B', orgType: 'DEPARTMENT', parentId: hq.id }).returning();
  deptB = b.id;

  const [c] = await memDb.insert(schema.customer).values({ tenantId, customerCode: 'C1', customerName: '客户一' }).returning();
  customerId = c.id;
  const [s] = await memDb.insert(schema.supplier).values({ tenantId, supplierCode: 'S1', supplierName: '供应商一' }).returning();
  supplierId = s.id;

  const roleDept = await mkRole('SCOPE_DEPT', 'DEPT');
  const roleSub = await mkRole('SCOPE_DEPT_SUB', 'DEPT_AND_SUB');
  const roleSelf = await mkRole('SCOPE_SELF', 'SELF');
  const roleAll = await mkRole('SCOPE_ALL', 'ALL');
  const [roleAdmin] = await memDb.insert(schema.role).values({ tenantId, roleCode: 'ADMIN', roleName: '管理员', scopeType: 'ALL', isSystem: true }).returning();
  await memDb.insert(schema.permission).values({ permissionCode: 'test:any:view', permissionName: '任意查看', moduleCode: 'test' });

  await mkUser('deptUser', deptA, roleDept);
  await mkUser('subUser', deptA, roleSub);
  await mkUser('selfUser', deptA, roleSelf);
  await mkUser('bUser', deptB, roleDept);
  await mkUser('allUser', deptB, roleAll);
  await mkUser('noDeptUser', null, roleDept);
  await mkUser('childUser', deptA1, roleSelf);
  await mkUser('adminUser', deptB, roleAdmin.id);

  const mkSales = async (documentNo: string, createdBy: string) => {
    await memDb.insert(schema.salesOrder).values({
      tenantId, documentNo, customerId, businessDate: '2026-12-18', status: 'DRAFT',
      totalAmount: '10', taxAmount: '0', createdBy,
    });
  };
  await mkSales('SO-O1', users.deptUser.id);
  await mkSales('SO-O2', users.subUser.id);
  await mkSales('SO-O3', users.selfUser.id);
  await mkSales('SO-O4', users.bUser.id);
  await mkSales('SO-O5', users.noDeptUser.id);
  await mkSales('SO-O6', users.allUser.id);
  await mkSales('SO-O7', users.childUser.id);

  await memDb.insert(schema.purchaseOrder).values({ tenantId, documentNo: 'PO-O1', supplierId, businessDate: '2026-12-18', status: 'DRAFT', totalAmount: '10', taxAmount: '0', createdBy: users.deptUser.id });
  await memDb.insert(schema.purchaseOrder).values({ tenantId, documentNo: 'PO-O4', supplierId, businessDate: '2026-12-18', status: 'DRAFT', totalAmount: '10', taxAmount: '0', createdBy: users.bUser.id });

  await memDb.insert(schema.expenseClaim).values({ tenantId, documentNo: 'EC-O1', applicantId: users.deptUser.id, businessDate: '2026-12-18', status: 'DRAFT', totalAmount: '10', createdBy: users.deptUser.id });
  await memDb.insert(schema.expenseClaim).values({ tenantId, documentNo: 'EC-O4', applicantId: users.bUser.id, businessDate: '2026-12-18', status: 'DRAFT', totalAmount: '10', createdBy: users.bUser.id });
});

function actor(key: string) {
  const u = users[key];
  return { userId: u.id, orgUnitId: u.orgUnitId };
}

describe('部门数据范围与管理员绕过', () => {
  it('ADMIN 角色无需 role_permission 也返回全部权限（含源码新增权限）', async () => {
    const perms = await withTenant(db, tenantId, (tx) => resolvePermissions(tx, tenantId, users.adminUser.id));
    expect(perms?.roles).toContain('ADMIN');
    expect(perms?.permissions).toContain('test:any:view');
    for (const code of Object.values(P)) expect(perms?.permissions).toContain(code);
    expect(perms?.permissions).toContain(P.AI_CONFIG_MANAGE);
    expect(perms?.permissions).toContain(P.AI_MODEL_USE);
  });

  it('DEPT / DEPT_AND_SUB / SELF / ALL 各自过滤销售订单列表', async () => {
    const nos = async (key: string) =>
      (await sales.listSalesOrders(tenantId, { page: 1, size: 50 }, actor(key))).items.map((i) => i.documentNo).sort();
    expect(await nos('deptUser')).toEqual(['SO-O1', 'SO-O2', 'SO-O3']);
    expect(await nos('subUser')).toEqual(['SO-O1', 'SO-O2', 'SO-O3', 'SO-O7']);
    expect(await nos('selfUser')).toEqual(['SO-O3']);
    expect(await nos('bUser')).toEqual(['SO-O4', 'SO-O6']);
    expect(await nos('allUser')).toEqual(['SO-O1', 'SO-O2', 'SO-O3', 'SO-O4', 'SO-O5', 'SO-O6', 'SO-O7']);
    expect(await nos('noDeptUser')).toEqual(['SO-O5']);
    expect(await nos('adminUser')).toEqual(['SO-O1', 'SO-O2', 'SO-O3', 'SO-O4', 'SO-O5', 'SO-O6', 'SO-O7']);
  });

  it('越权详情返回 404，权限内可读', async () => {
    const list = await sales.listSalesOrders(tenantId, { page: 1, size: 50 }, actor('deptUser'));
    const own = list.items.find((i) => i.documentNo === 'SO-O1')!;
    expect((await sales.getSalesOrder(tenantId, own.id, actor('deptUser'))).documentNo).toBe('SO-O1');
    const otherList = await sales.listSalesOrders(tenantId, { page: 1, size: 50 }, actor('bUser'));
    const other = otherList.items.find((i) => i.documentNo === 'SO-O4')!;
    await expect(sales.getSalesOrder(tenantId, other.id, actor('deptUser'))).rejects.toMatchObject({ status: 404 });
  });

  it('采购订单与费用报销同样按数据范围过滤', async () => {
    const poNos = (await purchases.listPurchaseOrders(tenantId, { page: 1, size: 50 }, actor('deptUser'))).items.map((i) => i.documentNo).sort();
    expect(poNos).toEqual(['PO-O1']);
    const poAll = (await purchases.listPurchaseOrders(tenantId, { page: 1, size: 50 }, actor('allUser'))).items.map((i) => i.documentNo).sort();
    expect(poAll).toEqual(['PO-O1', 'PO-O4']);

    const ecNos = (await expenses.listClaims(tenantId, { page: 1, size: 50 }, actor('deptUser'))).items.map((i) => i.documentNo).sort();
    expect(ecNos).toEqual(['EC-O1']);
    const ecAll = (await expenses.listClaims(tenantId, { page: 1, size: 50 }, actor('allUser'))).items.map((i) => i.documentNo).sort();
    expect(ecAll).toEqual(['EC-O1', 'EC-O4']);
  });

  it('用户部门与角色数据范围可配置；非法部门被拒', async () => {
    const role = await identity.createRole(tenantId, actorId, { roleCode: 'SCOPE_CFG', roleName: '配置测试', scopeType: 'DEPT_AND_SUB' }, {});
    expect(role.scopeType).toBe('DEPT_AND_SUB');
    const roles = await identity.listRoles(tenantId);
    expect(roles.find((r) => r.id === role.id)?.scopeType).toBe('DEPT_AND_SUB');
    await identity.updateRole(tenantId, actorId, role.id, { scopeType: 'SELF' }, {});
    expect((await identity.listRoles(tenantId)).find((r) => r.id === role.id)?.scopeType).toBe('SELF');

    const created = await identity.createUser(tenantId, actorId, {
      loginName: 'scope_new_user', displayName: '新用户', password: 'Passw0rd!', roleIds: [role.id], orgUnitId: deptA,
    }, {});
    const list = await identity.listUsers(tenantId, { page: 1, size: 50, keyword: 'scope_new_user' });
    expect(list.items[0]).toMatchObject({ orgUnitId: deptA, orgUnitName: '部门A' });
    await identity.updateUser(tenantId, actorId, created.id, { orgUnitId: deptB }, {});
    expect((await identity.listUsers(tenantId, { page: 1, size: 50, keyword: 'scope_new_user' })).items[0].orgUnitId).toBe(deptB);
    await expect(identity.updateUser(tenantId, actorId, created.id, { orgUnitId: randomUUID() }, {})).rejects.toMatchObject({ status: 400 });
    await expect(identity.createUser(tenantId, actorId, { loginName: 'scope_bad_org', displayName: '坏部门', password: 'Passw0rd!', roleIds: [], orgUnitId: randomUUID() }, {})).rejects.toMatchObject({ status: 400 });
  });
});

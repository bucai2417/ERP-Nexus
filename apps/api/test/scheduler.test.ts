import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { beforeAll, describe, expect, it } from 'vitest';
import * as schema from '../src/db/schema';
import type { Database } from '../src/db/client';
import { AuditService } from '../src/modules/platform/audit.service';
import { WorkflowService } from '../src/modules/workflow/workflow.service';
import { SchedulerService } from '../src/modules/scheduler/scheduler.service';

const db = drizzle(new PGlite(), { schema }) as unknown as Database;
const audit = new AuditService(db);
const workflow = new WorkflowService(db, audit);
const scheduler = new SchedulerService(db, workflow);

let tenantId = '';
let warehouseId = '';
let materialId = '';
const actorId = randomUUID();

beforeAll(async () => {
  await db.execute(sql`set row_security = off`);
  await migrate(db as never, { migrationsFolder: path.resolve(__dirname, '../migrations') });
  const [t] = await db.insert(schema.tenant).values({ tenantCode: 'JOB', tenantName: '调度租户' }).returning();
  tenantId = t.id;
  const [w] = await db.insert(schema.warehouse).values({ tenantId, warehouseCode: 'JW1', warehouseName: '调度仓' }).returning();
  warehouseId = w.id;
  const [m] = await db.insert(schema.material).values({ tenantId, materialCode: 'JM1', materialName: '调度物料' }).returning();
  materialId = m.id;
});

describe('作业调度中心：内置任务、到期执行、手动触发与库存校验', () => {
  it('登记内置任务；tick 只执行到期任务', async () => {
    await scheduler.ensureJobs();
    await scheduler.ensureJobs(); // 幂等
    const jobs = await scheduler.listJobs();
    expect(jobs.items.map((j) => j.jobCode).sort()).toEqual(['AI_KB_CONNECTOR_SYNC', 'AI_KB_SYNC', 'AUTO_REPLENISH', 'DAILY_BRIEFING', 'INVENTORY_CHECK', 'REPORT_SUBSCRIPTION', 'WORKFLOW_ESCALATION']);

    await scheduler.tick();
    const escalation = jobs.items.find((j) => j.jobCode === 'WORKFLOW_ESCALATION')!;
    const inventoryJob = jobs.items.find((j) => j.jobCode === 'INVENTORY_CHECK')!;
    expect((await scheduler.listRuns(escalation.id)).items).toHaveLength(1);
    expect((await scheduler.listRuns(inventoryJob.id)).items).toHaveLength(1);

    // 周期未到，第二次 tick 不重复执行
    await scheduler.tick();
    expect((await scheduler.listRuns(escalation.id)).items).toHaveLength(1);
  });

  it('手动触发记录运行结果；库存余额与流水不一致被识别', async () => {
    const jobs = await scheduler.listJobs();
    const escalation = jobs.items.find((j) => j.jobCode === 'WORKFLOW_ESCALATION')!;
    const inventoryJob = jobs.items.find((j) => j.jobCode === 'INVENTORY_CHECK')!;

    const manual = await scheduler.runJobById(escalation.id, 'MANUAL', actorId);
    expect(manual.status).toBe('SUCCESS');
    expect(manual.triggerType).toBe('MANUAL');
    expect(manual.triggeredBy).toBe(actorId);
    expect(manual.result).toMatchObject({ tenants: 1, escalated: 0, reminded: 0 });

    // 余额 10 但无任何流水 → 差异 1 条
    await db.insert(schema.inventoryBalance).values({ tenantId, warehouseId, materialId, qty: '10' });
    const mismatchRun = await scheduler.runJobById(inventoryJob.id, 'MANUAL', actorId);
    expect(mismatchRun.status).toBe('SUCCESS');
    expect((mismatchRun.result as { mismatches: number }).mismatches).toBe(1);

    // 补一笔同数量入库流水后一致
    await db.insert(schema.inventoryTransaction).values({
      tenantId, warehouseId, materialId, businessType: 'OTHER', direction: 'IN', quantity: '10.000000',
      businessDate: '2026-12-19',
    });
    const okRun = await scheduler.runJobById(inventoryJob.id, 'MANUAL', actorId);
    expect((okRun.result as { mismatches: number }).mismatches).toBe(0);

    const refreshed = await scheduler.listJobs();
    expect(refreshed.items.find((j) => j.jobCode === 'INVENTORY_CHECK')?.lastStatus).toBe('SUCCESS');
  });

  it('可调整执行周期与启停状态', async () => {
    const jobs = await scheduler.listJobs();
    const job = jobs.items.find((j) => j.jobCode === 'WORKFLOW_ESCALATION')!;
    const updated = await scheduler.updateJob(job.id, { intervalSeconds: 300, enabled: false });
    expect(updated).toMatchObject({ intervalSeconds: 300, enabled: false });
    await expect(scheduler.updateJob(randomUUID(), { enabled: true })).rejects.toMatchObject({ status: 404 });
  });
});

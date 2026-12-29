import { Inject, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { and, desc, eq, sql } from 'drizzle-orm';
import { Decimal } from 'decimal.js';
import { ERROR_CODES, type ScheduledJobUpdateInput } from '@nexus/shared';
import type { Database } from '../../db/client';
import { inventoryBalance, inventoryTransaction, scheduledJob, scheduledJobRun, tenant } from '../../db/schema';
import { withTenant } from '../../db/tenant-tx';
import { DATABASE } from '../platform/database.token';
import { AutomationService } from '../automation/automation.service';
import { BackupService } from '../backup/backup.service';
import { NotificationChannelService } from '../platform/notification-channel.service';
import { OpsService } from '../platform/ops.service';
import { BriefingService } from '../insights/briefing.service';
import { SubscriptionService } from '../subscriptions/subscription.service';
import { WorkflowService } from '../workflow/workflow.service';
import { RagKnowledgeService } from '../ai/rag/service';
import { KbConnectorService } from '../ai/rag/connector.service';
import { AiScheduledTaskService } from '../ai/scheduled-task/ai-scheduled-task.service';
import { t } from '../../common/i18n';

interface BuiltinJob {
  jobCode: string;
  jobName: string;
  description: string;
  intervalSeconds: number;
}

const BUILTIN_JOBS: BuiltinJob[] = [
  {
    jobCode: 'WORKFLOW_ESCALATION',
    jobName: '审批超时自动转办',
    description: '扫描超时未处理的审批任务：委托提醒受托人、或签节点兜底转交、其余记录超时提醒。',
    intervalSeconds: 600,
  },
  {
    jobCode: 'INVENTORY_CHECK',
    jobName: '库存余额校验',
    description: '按库存流水重算全部租户各仓库 + 物料的结存数量，与库存余额比对并输出差异样本。',
    intervalSeconds: 86400,
  },
  {
    jobCode: 'REPORT_SUBSCRIPTION',
    jobName: '报表订阅定时推送',
    description: '扫描启用中的报表订阅（销售 / 采购 / 库存 / 税务概览），到期后生成摘要并发送站内通知。',
    intervalSeconds: 300,
  },
  {
    jobCode: 'AUTO_REPLENISH',
    jobName: '再订货点自动补货',
    description: '可用量小于或等于再订货点时生成采购草稿；同供应商已有该物料的未完结采购单时跳过。',
    intervalSeconds: 1800,
  },
  {
    jobCode: 'DAILY_BRIEFING',
    jobName: '每日经营简报',
    description: '每个租户向拥有报表查看权限的成员推送经营简报（本月销售额、采购、开票、回款环比，风险与待办）。',
    intervalSeconds: 86400,
  },
  {
    jobCode: 'AI_KB_SYNC',
    jobName: '知识库 URL 自动同步',
    description: '扫描启用了同步周期的 URL 知识文档，到期后重新抓取、比对内容并在变更时生成新版本。',
    intervalSeconds: 600,
  },
  {
    jobCode: 'AI_KB_CONNECTOR_SYNC',
    jobName: '外部知识库连接器同步',
    description: '扫描启用且到期的外部知识库连接器（飞书知识库），拉取文档变更并增量更新知识文档与分块索引。',
    intervalSeconds: 600,
  },
];

function messageOf(error: unknown): string {
  return (error instanceof Error ? error.message : String(error)).slice(0, 500);
}

@Injectable()
export class SchedulerService {
  constructor(
    @Inject(DATABASE) private readonly database: Database,
    private readonly workflow: WorkflowService,
    private readonly subscriptions?: SubscriptionService,
    private readonly automation?: AutomationService,
    private readonly briefing?: BriefingService,
    @Optional() private readonly rag?: RagKnowledgeService,
    @Optional() private readonly connectors?: KbConnectorService,
    @Optional() private readonly aiTasks?: AiScheduledTaskService,
    @Optional() private readonly channels?: NotificationChannelService,
    @Optional() private readonly ops?: OpsService,
    @Optional() private readonly backups?: BackupService,
  ) {}

  /** 登记内置任务（幂等）；NEXUS_ESCALATION_INTERVAL_MS 可覆盖超时转办周期。 */
  async ensureJobs(): Promise<void> {
    for (const job of BUILTIN_JOBS) {
      await this.database
        .insert(scheduledJob)
        .values({
          jobCode: job.jobCode,
          jobName: job.jobName,
          description: job.description,
          intervalSeconds: job.intervalSeconds,
        })
        .onConflictDoNothing({ target: scheduledJob.jobCode });
    }
    const override = Number(process.env.NEXUS_ESCALATION_INTERVAL_MS ?? 0);
    if (Number.isFinite(override) && override > 0) {
      await this.database
        .update(scheduledJob)
        .set({ intervalSeconds: Math.max(5, Math.round(override / 1000)), updatedAt: new Date() })
        .where(eq(scheduledJob.jobCode, 'WORKFLOW_ESCALATION'));
    }
  }

  async listJobs() {
    const jobs = await this.database.select().from(scheduledJob).orderBy(scheduledJob.jobCode);
    return { items: jobs };
  }

  async listRuns(jobId: string) {
    const job = await this.findJob(jobId);
    const items = await this.database
      .select()
      .from(scheduledJobRun)
      .where(eq(scheduledJobRun.jobCode, job.jobCode))
      .orderBy(desc(scheduledJobRun.startedAt), desc(scheduledJobRun.id))
      .limit(50);
    return { items };
  }

  async updateJob(jobId: string, input: ScheduledJobUpdateInput) {
    await this.findJob(jobId);
    const [updated] = await this.database
      .update(scheduledJob)
      .set({
        ...(input.enabled !== undefined ? { enabled: input.enabled } : {}),
        ...(input.intervalSeconds !== undefined ? { intervalSeconds: input.intervalSeconds } : {}),
        updatedAt: new Date(),
      })
      .where(eq(scheduledJob.id, jobId))
      .returning();
    return updated;
  }

  async runJobById(jobId: string, triggerType: 'MANUAL' | 'SCHEDULED', triggeredBy?: string | null) {
    const job = await this.findJob(jobId);
    return this.runJob(job, triggerType, triggeredBy ?? null);
  }

  /** 定时器入口：执行所有到期（距上次运行超过周期或从未运行）的启用任务。 */
  async tick(): Promise<void> {
    const jobs = await this.database.select().from(scheduledJob).where(eq(scheduledJob.enabled, true));
    const now = Date.now();
    for (const job of jobs) {
      const [latest] = await this.database
        .select({ startedAt: scheduledJobRun.startedAt })
        .from(scheduledJobRun)
        .where(eq(scheduledJobRun.jobCode, job.jobCode))
        .orderBy(desc(scheduledJobRun.startedAt))
        .limit(1);
      const due = !latest || now - latest.startedAt.getTime() >= job.intervalSeconds * 1000;
      if (due) await this.runJob(job, 'SCHEDULED', null);
    }
    if (this.aiTasks) {
      await this.aiTasks.runDue().catch((err) => console.error('[scheduler] ai scheduled tasks failed:', err));
    }
    if (this.channels) {
      await this.channels.dispatchAll().catch((err) => console.error('[scheduler] notification channel dispatch failed:', err));
    }
    if (this.ops) {
      await this.ops.scanAllTenants().catch((err) => console.error('[scheduler] ops anomaly scan failed:', err));
      await this.ops.pruneOldLogs().catch((err) => console.error('[scheduler] ops log prune failed:', err));
    }
    if (this.backups) {
      await this.backups.runAutoBackups().catch((err) => console.error('[scheduler] auto backup failed:', err));
    }
  }

  private async findJob(jobId: string) {
    const [job] = await this.database.select().from(scheduledJob).where(eq(scheduledJob.id, jobId)).limit(1);
    if (!job) throw new NotFoundException({ code: ERROR_CODES.SYSTEM_NOT_FOUND, message: t('err.the-scheduled-job-does-not-exist') });
    return job;
  }

  private async runJob(job: typeof scheduledJob.$inferSelect, triggerType: 'MANUAL' | 'SCHEDULED', triggeredBy: string | null) {
    const startedAt = new Date();
    let status: 'SUCCESS' | 'FAILED' = 'SUCCESS';
    let message: string | null = null;
    let result: Record<string, unknown> | null = null;
    try {
      result = await this.execute(job.jobCode);
      if (job.jobCode === 'AUTO_REPLENISH' && Number(result.failed) > 0) {
        status = 'FAILED';
        message = `${result.failed} 条补货策略执行失败，请查看自动化中心运行日志`;
      }
    } catch (error) {
      status = 'FAILED';
      message = messageOf(error);
    }
    const finishedAt = new Date();
    const [run] = await this.database
      .insert(scheduledJobRun)
      .values({
        jobCode: job.jobCode,
        triggerType,
        status,
        startedAt,
        finishedAt,
        durationMs: finishedAt.getTime() - startedAt.getTime(),
        message,
        triggeredBy,
        result,
      })
      .returning();
    await this.database
      .update(scheduledJob)
      .set({ lastRunAt: startedAt, lastStatus: status, updatedAt: new Date() })
      .where(eq(scheduledJob.id, job.id));
    return run;
  }

  private async execute(jobCode: string): Promise<Record<string, unknown>> {
    if (jobCode === 'WORKFLOW_ESCALATION') {
      const summary = await this.workflow.escalateAllTenants();
      return { ...summary };
    }
    if (jobCode === 'INVENTORY_CHECK') {
      return this.checkInventoryBalances();
    }
    if (jobCode === 'REPORT_SUBSCRIPTION') {
      if (!this.subscriptions) return { tenants: 0, ran: 0, skipped: 0 };
      return { ...(await this.subscriptions.runDue()) };
    }
    if (jobCode === 'AUTO_REPLENISH') {
      if (!this.automation) return { tenants: 0, checked: 0, triggered: 0, skipped: 0, failed: 0 };
      return { ...(await this.automation.runReplenishAllTenants()) };
    }
    if (jobCode === 'DAILY_BRIEFING') {
      if (!this.briefing) return { tenants: 0, notified: 0 };
      return { ...(await this.briefing.pushDailyBriefings()) };
    }
    if (jobCode === 'AI_KB_SYNC') {
      if (!this.rag) return { tenants: 0, checked: 0, updated: 0, unchanged: 0, failed: 0 };
      return { ...(await this.rag.syncDueUrls()) };
    }
    if (jobCode === 'AI_KB_CONNECTOR_SYNC') {
      if (!this.connectors) return { tenants: 0, checked: 0, updated: 0, unchanged: 0, failed: 0 };
      return { ...(await this.connectors.syncDue()) };
    }
    throw new Error(`未知调度任务：${jobCode}`);
  }

  /** 库存余额 = 流水投影（规格书 53C.6）：按流水方向重算净额并比对余额表。 */
  private async checkInventoryBalances(): Promise<Record<string, unknown>> {
    const tenants = await this.database.select({ id: tenant.id }).from(tenant);
    let mismatches = 0;
    const samples: {
      tenantId: string;
      warehouseId: string;
      materialId: string;
      balanceQty: string;
      ledgerQty: string;
    }[] = [];
    for (const t of tenants) {
      await withTenant(this.database, t.id, async (tx) => {
        const balances = await tx
          .select({
            warehouseId: inventoryBalance.warehouseId,
            materialId: inventoryBalance.materialId,
            qty: inventoryBalance.qty,
          })
          .from(inventoryBalance)
          .where(eq(inventoryBalance.tenantId, t.id));
        const sums = await tx
          .select({
            warehouseId: inventoryTransaction.warehouseId,
            materialId: inventoryTransaction.materialId,
            net: sql<string>`coalesce(sum(case when ${inventoryTransaction.direction} = 'IN' then ${inventoryTransaction.quantity} else -${inventoryTransaction.quantity} end), 0)::text`,
          })
          .from(inventoryTransaction)
          .where(eq(inventoryTransaction.tenantId, t.id))
          .groupBy(inventoryTransaction.warehouseId, inventoryTransaction.materialId);
        const ledger = new Map(sums.map((s) => [`${s.warehouseId}:${s.materialId}`, s.net]));
        for (const b of balances) {
          const key = `${b.warehouseId}:${b.materialId}`;
          const net = ledger.get(key) ?? '0';
          if (new Decimal(b.qty).sub(net).abs().gt('0.000001')) {
            mismatches += 1;
            if (samples.length < 20) {
              samples.push({ tenantId: t.id, warehouseId: b.warehouseId, materialId: b.materialId, balanceQty: b.qty, ledgerQty: net });
            }
          }
          ledger.delete(key);
        }
        for (const [key, net] of ledger) {
          if (new Decimal(net).abs().gt('0.000001')) {
            mismatches += 1;
            if (samples.length < 20) {
              const [warehouseId, materialId] = key.split(':');
              samples.push({ tenantId: t.id, warehouseId, materialId, balanceQty: '0', ledgerQty: net });
            }
          }
        }
      });
    }
    return { tenantsChecked: tenants.length, mismatches, samples };
  }
}

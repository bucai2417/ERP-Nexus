import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { BadRequestException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { and, desc, eq, sql } from 'drizzle-orm';
import { ERROR_CODES, type BackupCreateInput } from '@nexus/shared';
import type { Database } from '../../db/client';
import { backupPolicy, dataBackup, userAccount } from '../../db/schema';
import { withTenant } from '../../db/tenant-tx';
import { AuditService } from '../platform/audit.service';
import { DATABASE } from '../platform/database.token';
import { t } from '../../common/i18n';

export interface BackupRequestMeta {
  requestId?: string | null;
  clientIp?: string | null;
}

const EXCLUDED_TABLES = new Set(['data_backup']);

export function backupRoot(): string {
  return process.env.NEXUS_BACKUP_DIR || path.resolve(process.cwd(), '.data/backups');
}

function rowsOf(result: unknown): Record<string, unknown>[] {
  if (Array.isArray(result)) return result as Record<string, unknown>[];
  const wrapped = result as { rows?: Record<string, unknown>[] };
  return wrapped?.rows ?? [];
}

interface FkEdge {
  child: string;
  parent: string;
  cols: string[];
  refCols: string[];
  self: boolean;
}

interface SchemaInfo {
  tables: string[];
  edges: FkEdge[];
  jsonCols: Map<string, Set<string>>;
}

/** 读取当前库中包含 tenant_id 的表、外键关系（用于恢复排序）与 jsonb 列。 */
async function introspect(tx: Database): Promise<SchemaInfo> {
  const tableRes = await tx.execute(sql`
    select c.table_name as table_name
    from information_schema.columns c
    join information_schema.tables t
      on t.table_name = c.table_name and t.table_schema = c.table_schema and t.table_type = 'BASE TABLE'
    where c.table_schema = 'public' and c.column_name = 'tenant_id'
  `);
  const tables = rowsOf(tableRes)
    .map((r) => String(r.table_name))
    .filter((t) => !EXCLUDED_TABLES.has(t));
  const tableSet = new Set(tables);

  const fkRes = await tx.execute(sql`
    select cl.relname as child, pl.relname as parent,
           array(
             select att.attname from unnest(c.conkey) with ordinality k(attnum, ord)
             join pg_attribute att on att.attrelid = c.conrelid and att.attnum = k.attnum
             order by k.ord
           ) as cols,
           array(
             select att.attname from unnest(c.confkey) with ordinality k(attnum, ord)
             join pg_attribute att on att.attrelid = c.confrelid and att.attnum = k.attnum
             order by k.ord
           ) as refcols
    from pg_constraint c
    join pg_class cl on cl.oid = c.conrelid
    join pg_class pl on pl.oid = c.confrelid
    where c.contype = 'f'
  `);
  const edges: FkEdge[] = [];
  for (const raw of rowsOf(fkRes)) {
    const r = raw as { child: string; parent: string; cols?: string[]; refcols?: string[] };
    if (!tableSet.has(r.child) || !tableSet.has(r.parent)) continue;
    edges.push({
      child: r.child,
      parent: r.parent,
      cols: Array.isArray(r.cols) ? r.cols : [],
      refCols: Array.isArray(r.refcols) ? r.refcols : [],
      self: r.child === r.parent,
    });
  }

  const jsonRes = await tx.execute(sql`
    select table_name, column_name from information_schema.columns
    where table_schema = 'public' and data_type = 'jsonb'
  `);
  const jsonCols = new Map<string, Set<string>>();
  for (const raw of rowsOf(jsonRes)) {
    const r = raw as { table_name: string; column_name: string };
    const set = jsonCols.get(r.table_name) ?? new Set<string>();
    set.add(r.column_name);
    jsonCols.set(r.table_name, set);
  }
  return { tables, edges, jsonCols };
}

/** 外键拓扑排序：父表先于子表（用于插入顺序；删除时取逆序）。 */
function orderTables(tables: string[], edges: FkEdge[]): string[] {
  const deps = new Map<string, Set<string>>();
  for (const t of tables) deps.set(t, new Set());
  for (const e of edges) {
    if (!e.self) deps.get(e.child)?.add(e.parent);
  }
  const ordered: string[] = [];
  const visited = new Set<string>();
  const visiting = new Set<string>();
  const visit = (t: string) => {
    if (visited.has(t) || visiting.has(t)) return;
    visiting.add(t);
    for (const parent of deps.get(t) ?? []) visit(parent);
    visiting.delete(t);
    visited.add(t);
    ordered.push(t);
  };
  for (const t of [...tables].sort()) visit(t);
  return ordered;
}

/** 自引用外键（如 org_unit.parent_id）的行级排序：父行先于子行。 */
function orderSelfRows(rows: Record<string, unknown>[], selfEdges: FkEdge[]): Record<string, unknown>[] {
  const edge = selfEdges.find((e) => e.cols.length === 1 && e.refCols.length === 1);
  if (!edge || rows.length <= 1) return rows;
  const col = edge.cols[0];
  const all = new Set(rows.map((r) => String(r.id)));
  const placed = new Set<string>();
  const out: Record<string, unknown>[] = [];
  let pending = rows;
  while (pending.length > 0) {
    const next: Record<string, unknown>[] = [];
    let progressed = false;
    for (const row of pending) {
      const parent = row[col] as string | null;
      if (parent == null || !all.has(parent) || placed.has(parent)) {
        out.push(row);
        placed.add(String(row.id));
        progressed = true;
      } else {
        next.push(row);
      }
    }
    if (!progressed) {
      out.push(...next);
      break;
    }
    pending = next;
  }
  return out;
}

@Injectable()
export class BackupService {
  constructor(
    @Inject(DATABASE) private readonly database: Database,
    private readonly audit: AuditService,
  ) {}

  async list(tenantId: string) {
    return withTenant(this.database, tenantId, async (tx) => {
      const items = await tx
        .select({
          id: dataBackup.id,
          tenantId: dataBackup.tenantId,
          fileName: dataBackup.fileName,
          size: dataBackup.size,
          note: dataBackup.note,
          tableCounts: dataBackup.tableCounts,
          createdBy: dataBackup.createdBy,
          createdByName: userAccount.displayName,
          createdAt: dataBackup.createdAt,
        })
        .from(dataBackup)
        .leftJoin(userAccount, eq(userAccount.id, dataBackup.createdBy))
        .where(eq(dataBackup.tenantId, tenantId))
        .orderBy(desc(dataBackup.createdAt), desc(dataBackup.id));
      return { items };
    });
  }

  /** 创建租户级逻辑备份：导出全部带 tenant_id 的表为 JSON 文件并登记记录。 */
  async create(tenantId: string, actorId: string, input: BackupCreateInput, meta: BackupRequestMeta) {
    return withTenant(this.database, tenantId, async (tx) => {
      const { tables, edges } = await introspect(tx);
      const ordered = orderTables(tables, edges);
      const manifest: {
        version: number;
        tenantId: string;
        createdAt: string;
        tables: Record<string, Record<string, unknown>[]>;
      } = { version: 1, tenantId, createdAt: new Date().toISOString(), tables: {} };
      const tableCounts: Record<string, number> = {};
      let totalRows = 0;
      for (const table of ordered) {
        const res = await tx.execute(sql`select * from ${sql.identifier(table)} where tenant_id = ${tenantId}`);
        const rows = rowsOf(res);
        manifest.tables[table] = rows;
        tableCounts[table] = rows.length;
        totalRows += rows.length;
      }
      const json = JSON.stringify(manifest);
      const size = Buffer.byteLength(json);
      const stamp = new Date().toISOString().replace(/[-:.TZ]/g, '').slice(0, 14);
      const fileName = path.join(tenantId, `backup-${stamp}-${randomUUID().slice(0, 8)}.json`);
      const filePath = path.join(backupRoot(), fileName);
      fs.mkdirSync(path.dirname(filePath), { recursive: true });
      fs.writeFileSync(filePath, json, 'utf8');

      const [row] = await tx
        .insert(dataBackup)
        .values({
          tenantId,
          fileName,
          size,
          note: input.note?.trim() || null,
          tableCounts,
          createdBy: actorId,
        })
        .returning();
      await this.audit.record(tx, {
        tenantId,
        userId: actorId,
        action: 'backup.create',
        resourceType: 'data_backup',
        resourceId: row.id,
        payload: { fileName, size, tables: ordered.length, rows: totalRows },
        ...meta,
      });
      return row;
    });
  }

  async download(tenantId: string, id: string) {
    const row = await this.getRow(tenantId, id);
    const filePath = path.join(backupRoot(), row.fileName);
    if (!fs.existsSync(filePath)) {
      throw new NotFoundException({ code: ERROR_CODES.SYSTEM_NOT_FOUND, message: t('err.the-backup-file-is-missing-or-lost') });
    }
    return { fileName: path.basename(row.fileName), buffer: fs.readFileSync(filePath) };
  }

  async remove(tenantId: string, actorId: string, id: string, meta: BackupRequestMeta) {
    return withTenant(this.database, tenantId, async (tx) => {
      const [row] = await tx
        .delete(dataBackup)
        .where(sql`${dataBackup.tenantId} = ${tenantId} and ${dataBackup.id} = ${id}`)
        .returning();
      if (!row) throw new NotFoundException({ code: ERROR_CODES.SYSTEM_NOT_FOUND, message: t('err.the-backup-record-does-not-exist') });
      fs.rmSync(path.join(backupRoot(), row.fileName), { force: true });
      await this.audit.record(tx, {
        tenantId,
        userId: actorId,
        action: 'backup.delete',
        resourceType: 'data_backup',
        resourceId: id,
        payload: { fileName: row.fileName },
        ...meta,
      });
      return { ok: true as const };
    });
  }

  /** 从备份恢复当前租户数据：清空租户业务表后按外键顺序回填（同一事务，失败整体回滚）。 */
  async restore(tenantId: string, actorId: string, id: string, meta: BackupRequestMeta) {
    const row = await this.getRow(tenantId, id);
    const filePath = path.join(backupRoot(), row.fileName);
    if (!fs.existsSync(filePath)) {
      throw new NotFoundException({ code: ERROR_CODES.SYSTEM_NOT_FOUND, message: t('err.the-backup-file-is-missing-or-lost') });
    }
    let manifest: { version: number; tenantId: string; tables: Record<string, Record<string, unknown>[]> };
    try {
      manifest = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    } catch {
      throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message: t('err.the-backup-file-is-corrupted-and-cannot-be-par') });
    }
    if (manifest.version !== 1 || manifest.tenantId !== tenantId) {
      throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message: t('err.the-backup-file-does-not-match-the-current-ten') });
    }
    return withTenant(this.database, tenantId, async (tx) => {
      const { tables, edges, jsonCols } = await introspect(tx);
      const ordered = orderTables(tables, edges);
      // 子表先删
      for (const table of [...ordered].reverse()) {
        await tx.execute(sql`delete from ${sql.identifier(table)} where tenant_id = ${tenantId}`);
      }
      let restoredTables = 0;
      let restoredRows = 0;
      for (const table of ordered) {
        const rows = manifest.tables[table];
        if (!Array.isArray(rows) || rows.length === 0) continue;
        const selfEdges = edges.filter((e) => e.self && e.child === table);
        const orderedRows = orderSelfRows(rows, selfEdges);
        const columnSet = new Set<string>();
        for (const r of orderedRows) for (const k of Object.keys(r)) columnSet.add(k);
        const columnList = [...columnSet];
        const jsonSet = jsonCols.get(table) ?? new Set<string>();
        const chunkSize = 100;
        for (let i = 0; i < orderedRows.length; i += chunkSize) {
          const chunk = orderedRows.slice(i, i + chunkSize);
          const valuesSql = chunk.map(
            (r) => sql`(${sql.join(
              columnList.map((col) => {
                const raw = (r as Record<string, unknown>)[col];
                if (raw === undefined || raw === null) return sql`${null}`;
                // jsonb 列需以 JSON 文本传参（数组 / 对象 / 字符串均按 JSON 字面量）
                const value = jsonSet.has(col) ? JSON.stringify(raw) : raw;
                return sql`${value}`;
              }),
              sql`, `,
            )})`,
          );
          await tx.execute(
            sql`insert into ${sql.identifier(table)} (${sql.join(columnList.map((c) => sql.identifier(c)), sql`, `)}) values ${sql.join(valuesSql, sql`, `)}`,
          );
        }
        restoredTables += 1;
        restoredRows += orderedRows.length;
      }
      await this.audit.record(tx, {
        tenantId,
        userId: actorId,
        action: 'backup.restore',
        resourceType: 'data_backup',
        resourceId: id,
        payload: { fileName: row.fileName, tables: restoredTables, rows: restoredRows },
        ...meta,
      });
      return { ok: true as const, restoredTables, restoredRows };
    });
  }

  /** 自动备份策略：按租户配置周期与保留数，由 scheduler tick 驱动。 */
  async getPolicy(tenantId: string) {
    return withTenant(this.database, tenantId, async (tx) => {
      const [row] = await tx.select().from(backupPolicy).where(eq(backupPolicy.tenantId, tenantId)).limit(1);
      return row ?? {
        tenantId, enabled: false, intervalHours: 24, keepCount: 14,
        lastRunAt: null, lastStatus: null, lastError: null, updatedBy: null,
      };
    });
  }

  async setPolicy(
    tenantId: string, actorId: string,
    input: { enabled: boolean; intervalHours: number; keepCount: number },
    meta: BackupRequestMeta,
  ) {
    return withTenant(this.database, tenantId, async (tx) => {
      const [row] = await tx.insert(backupPolicy).values({
        tenantId,
        enabled: input.enabled,
        intervalHours: input.intervalHours,
        keepCount: input.keepCount,
        updatedBy: actorId,
        updatedAt: new Date(),
      }).onConflictDoUpdate({
        target: backupPolicy.tenantId,
        set: {
          enabled: input.enabled,
          intervalHours: input.intervalHours,
          keepCount: input.keepCount,
          updatedBy: actorId,
          updatedAt: new Date(),
        },
      }).returning();
      await this.audit.record(tx, {
        tenantId,
        userId: actorId,
        action: 'backup.policy_update',
        resourceType: 'backup_policy',
        resourceId: tenantId,
        payload: { enabled: row.enabled, intervalHours: row.intervalHours, keepCount: row.keepCount },
        ...meta,
      });
      return row;
    });
  }

  /** 按策略执行到期租户的自动备份，并按 keepCount 清理过期备份文件与记录。 */
  async runAutoBackups(): Promise<{ tenants: number; created: number; pruned: number; failed: number }> {
    const policies = await this.database.select().from(backupPolicy).where(eq(backupPolicy.enabled, true));
    let created = 0;
    let pruned = 0;
    let failed = 0;
    for (const policy of policies) {
      const now = Date.now();
      const due = !policy.lastRunAt
        || now - policy.lastRunAt.getTime() >= policy.intervalHours * 3600_000;
      if (!due) continue;
      try {
        await this.create(policy.tenantId, policy.updatedBy ?? '', { note: '自动定时备份' }, {
          requestId: 'auto-backup', clientIp: null,
        });
        created += 1;
        await withTenant(this.database, policy.tenantId, async (tx) => {
          await tx.update(backupPolicy)
            .set({ lastRunAt: new Date(), lastStatus: 'SUCCESS', lastError: null, updatedAt: new Date() })
            .where(eq(backupPolicy.tenantId, policy.tenantId));
          const rows = await tx.select({ id: dataBackup.id, fileName: dataBackup.fileName })
            .from(dataBackup)
            .where(eq(dataBackup.tenantId, policy.tenantId))
            .orderBy(desc(dataBackup.createdAt), desc(dataBackup.id));
          const stale = rows.slice(Math.max(1, policy.keepCount));
          for (const item of stale) {
            await tx.delete(dataBackup).where(and(eq(dataBackup.tenantId, policy.tenantId), eq(dataBackup.id, item.id)));
            fs.rmSync(path.join(backupRoot(), item.fileName), { force: true });
            pruned += 1;
          }
        });
      } catch (err) {
        failed += 1;
        const message = (err instanceof Error ? err.message : String(err)).slice(0, 300);
        await this.database.update(backupPolicy)
          .set({ lastRunAt: new Date(), lastStatus: 'FAILED', lastError: message, updatedAt: new Date() })
          .where(eq(backupPolicy.tenantId, policy.tenantId));
      }
    }
    return { tenants: policies.length, created, pruned, failed };
  }

  /** 导入外部备份 JSON：严格校验版本与租户归属后落盘登记，不直接覆盖数据。 */
  async importFile(
    tenantId: string, actorId: string, raw: string, note?: string, meta: BackupRequestMeta = {},
  ) {
    const MAX_IMPORT_BYTES = 10 * 1024 * 1024;
    if (Buffer.byteLength(raw, 'utf8') > MAX_IMPORT_BYTES) {
      throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message: '备份文件超过 10 MB 上限' });
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message: t('err.the-backup-file-is-corrupted-and-cannot-be-par') });
    }
    const manifest = parsed as {
      version?: unknown; tenantId?: unknown; createdAt?: unknown; tables?: unknown;
    } | null;
    if (!manifest || typeof manifest !== 'object' || manifest.version !== 1 || manifest.tenantId !== tenantId
      || !manifest.tables || typeof manifest.tables !== 'object' || Array.isArray(manifest.tables)) {
      throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message: t('err.the-backup-file-does-not-match-the-current-ten') });
    }
    const tables = manifest.tables as Record<string, unknown>;
    const tableCounts: Record<string, number> = {};
    let totalRows = 0;
    for (const [name, rows] of Object.entries(tables)) {
      if (!/^[a-z][a-z0-9_]{0,62}$/.test(name) || !Array.isArray(rows)) {
        throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message: t('err.the-backup-file-is-corrupted-and-cannot-be-par') });
      }
      tableCounts[name] = rows.length;
      totalRows += rows.length;
    }
    const json = JSON.stringify(manifest);
    const size = Buffer.byteLength(json);
    const stamp = new Date().toISOString().replace(/[-:.TZ]/g, '').slice(0, 14);
    const fileName = path.join(tenantId, `import-${stamp}-${randomUUID().slice(0, 8)}.json`);
    const filePath = path.join(backupRoot(), fileName);
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, json, { encoding: 'utf8', mode: 0o600 });
    return withTenant(this.database, tenantId, async (tx) => {
      const [row] = await tx.insert(dataBackup).values({
        tenantId,
        fileName,
        size,
        note: note?.trim() ? `导入 · ${note.trim()}`.slice(0, 300) : '导入备份',
        tableCounts,
        createdBy: actorId,
      }).returning();
      await this.audit.record(tx, {
        tenantId,
        userId: actorId,
        action: 'backup.import',
        resourceType: 'data_backup',
        resourceId: row.id,
        payload: { fileName, size, tables: Object.keys(tableCounts).length, rows: totalRows },
        ...meta,
      });
      return row;
    });
  }

  private async getRow(tenantId: string, id: string) {
    return withTenant(this.database, tenantId, async (tx) => {
      const [row] = await tx
        .select()
        .from(dataBackup)
        .where(sql`${dataBackup.tenantId} = ${tenantId} and ${dataBackup.id} = ${id}`)
        .limit(1);
      if (!row) throw new NotFoundException({ code: ERROR_CODES.SYSTEM_NOT_FOUND, message: t('err.the-backup-record-does-not-exist') });
      return row;
    });
  }
}

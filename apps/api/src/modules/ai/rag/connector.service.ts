import { BadRequestException, ForbiddenException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { and, desc, eq, gt, isNull, like, lte, or, sql } from 'drizzle-orm';
import { z } from 'zod';
import { PERMISSIONS as P } from '@nexus/shared';
import type { Database } from '../../../db/client';
import { aiKbConnector, aiKbDocument, aiKbSyncLog, tenant } from '../../../db/schema';
import { withTenant } from '../../../db/tenant-tx';
import { t } from '../../../common/i18n';
import { decryptSecrets, encryptSecrets } from '../../../common/secret-box';
import { AuditService } from '../../platform/audit.service';
import { DATABASE } from '../../platform/database.token';
import { scrub } from '../agent-model';
import { RagKnowledgeService, type RagActor } from './service';
import {
  getDocxRawContent, getTenantAccessToken, getWikiNode, listWikiNodes, listWikiSpaces, testFeishuConnection,
  type FeishuWikiNode, type FeishuWikiSpace,
} from './feishu-client';

const tagsSchema = z.array(z.string().trim().min(1).max(40)).max(20);
const aclSchema = z.array(z.string().trim().min(1).max(100)).max(50);
const appIdSchema = z.string().trim().min(3).max(120).regex(/^[A-Za-z0-9_-]+$/, 'App ID 仅支持字母、数字、下划线和连字符');
const appSecretSchema = z.string().trim().min(6).max(500);

const connectorBase = z.object({
  name: z.string().trim().min(1).max(120),
  spaceId: z.string().uuid(),
  appId: appIdSchema,
  wikiSpaceId: z.string().trim().max(200).nullable().optional(),
  rootNodeToken: z.string().trim().max(200).nullable().optional(),
  category: z.string().trim().min(1).max(60).optional(),
  tags: tagsSchema.optional(),
  acl: aclSchema.optional(),
  syncIntervalMinutes: z.number().int().min(0).max(10080).optional(),
  maxDocuments: z.number().int().min(1).max(500).optional(),
  enabled: z.boolean().optional(),
});

export const kbConnectorCreateSchema = connectorBase.extend({ appSecret: appSecretSchema }).strict();
export const kbConnectorUpdateSchema = connectorBase.partial().extend({ appSecret: appSecretSchema.optional() }).strict();
export const kbConnectorDiscoverSchema = z.object({
  wikiSpaceId: z.string().trim().max(200).optional(),
  parentNodeToken: z.string().trim().max(200).optional(),
}).strict();

export type KbConnectorCreateInput = z.infer<typeof kbConnectorCreateSchema>;
export type KbConnectorUpdateInput = z.infer<typeof kbConnectorUpdateSchema>;
export type KbConnectorDiscoverInput = z.infer<typeof kbConnectorDiscoverSchema>;

export interface FeishuSpaceOption {
  spaceId: string;
  name: string;
  description: string;
}

export interface FeishuNodeOption {
  nodeToken: string;
  objType: string;
  objToken: string;
  title: string;
  parentNodeToken: string | null;
  hasChild: boolean;
}

export interface KbConnectorDiscoverResult {
  spaces: FeishuSpaceOption[];
  nodes: FeishuNodeOption[];
  wikiSpaceId: string | null;
  hasMore: boolean;
}

export interface KbConnectorView {
  id: string;
  name: string;
  provider: string;
  spaceId: string;
  appId: string;
  hasSecret: boolean;
  configuredSecrets: string[];
  wikiSpaceId: string | null;
  rootNodeToken: string | null;
  category: string;
  tags: string[];
  acl: string[];
  syncIntervalMinutes: number;
  maxDocuments: number;
  enabled: boolean;
  lastSyncedAt: string | null;
  nextSyncAt: string | null;
  lastSyncStatus: string | null;
  lastSyncError: string | null;
  lastTestAt: string | null;
  lastTestStatus: string | null;
  documentCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface KbConnectorSyncResult {
  connectorId: string;
  status: 'SYNCED' | 'FAILED';
  created: number;
  updated: number;
  unchanged: number;
  skipped: number;
  failed: number;
  spaces: number;
  nodes: number;
  error?: string;
}

interface SyncNode {
  nodeToken: string;
  objType: string;
  objToken: string;
  title: string;
  wikiSpaceId: string;
  spaceName: string;
}

function normalizeTags(tags: string[] | undefined): string[] {
  return [...new Set((tags ?? []).map(tag => tag.trim()).filter(Boolean))].slice(0, 20);
}

function normalizeAcl(acl: string[] | undefined): string[] {
  return [...new Set((acl ?? []).map(item => item.trim()).filter(Boolean))].slice(0, 50);
}

function errorText(error: unknown, max = 500): string {
  return scrub(error instanceof Error ? error.message : String(error)).slice(0, max);
}

@Injectable()
export class KbConnectorService {
  private readonly syncing = new Set<string>();

  constructor(
    @Inject(DATABASE) private readonly db: Database,
    private readonly audit: AuditService,
    private readonly rag: RagKnowledgeService,
  ) {}

  private async scoped<T>(actor: RagActor, fn: (tx: Database) => Promise<T>) {
    return withTenant(this.db, actor.tenantId, async tx => {
      await tx.execute(sql`select set_config('app.user_id', ${actor.userId}, true)`);
      return fn(tx);
    });
  }

  private async assertManager(actor: RagActor) {
    if (!actor.permissions.includes(P.AI_CONFIG_MANAGE)) {
      throw new ForbiddenException(t('ai.answer.noToolPermission'));
    }
  }

  private prefix(connectorId: string) {
    return `feishu:${connectorId}:`;
  }

  private async load(actor: RagActor, id: string) {
    return this.scoped(actor, async tx => {
      const [row] = await tx.select().from(aiKbConnector)
        .where(and(eq(aiKbConnector.tenantId, actor.tenantId), eq(aiKbConnector.id, id))).limit(1);
      if (!row) throw new NotFoundException(t('ai.answer.notFound'));
      return row;
    });
  }

  private async docCount(tx: Database, tenantId: string, row: typeof aiKbConnector.$inferSelect) {
    const [count] = await tx.select({ n: sql<number>`count(*)::int` }).from(aiKbDocument).where(and(
      eq(aiKbDocument.tenantId, tenantId), eq(aiKbDocument.spaceId, row.spaceId),
      like(aiKbDocument.externalId, `${this.prefix(row.id)}%`),
    ));
    return count?.n ?? 0;
  }

  private toView(row: typeof aiKbConnector.$inferSelect, documentCount: number): KbConnectorView {
    const secrets = decryptSecrets(row.appSecretEncrypted);
    const hasSecret = Boolean(secrets.appSecret);
    return {
      id: row.id, name: row.name, provider: row.provider, spaceId: row.spaceId,
      appId: row.appId, hasSecret, configuredSecrets: hasSecret ? ['appSecret'] : [],
      wikiSpaceId: row.wikiSpaceId, rootNodeToken: row.rootNodeToken,
      category: row.category, tags: row.tags ?? [], acl: row.acl ?? [],
      syncIntervalMinutes: row.syncIntervalMinutes, maxDocuments: row.maxDocuments, enabled: row.enabled,
      lastSyncedAt: row.lastSyncedAt?.toISOString() ?? null, nextSyncAt: row.nextSyncAt?.toISOString() ?? null,
      lastSyncStatus: row.lastSyncStatus, lastSyncError: row.lastSyncError,
      lastTestAt: row.lastTestAt?.toISOString() ?? null, lastTestStatus: row.lastTestStatus,
      documentCount, createdAt: row.createdAt.toISOString(), updatedAt: row.updatedAt.toISOString(),
    };
  }

  private async log(
    tx: Database, actor: RagActor, spaceId: string, action: string,
    detail: Record<string, unknown>, status = 'SUCCESS',
  ) {
    await tx.insert(aiKbSyncLog).values({
      tenantId: actor.tenantId, spaceId, docId: null, action, status, detail, createdBy: actor.userId,
    });
  }

  async list(actor: RagActor): Promise<KbConnectorView[]> {
    await this.assertManager(actor);
    return this.scoped(actor, async tx => {
      const rows = await tx.select().from(aiKbConnector)
        .where(eq(aiKbConnector.tenantId, actor.tenantId))
        .orderBy(desc(aiKbConnector.updatedAt), desc(aiKbConnector.id));
      const items: KbConnectorView[] = [];
      for (const row of rows) items.push(this.toView(row, await this.docCount(tx, actor.tenantId, row)));
      return items;
    });
  }

  async create(actor: RagActor, input: KbConnectorCreateInput): Promise<KbConnectorView> {
    await this.assertManager(actor);
    await this.rag.managedSpace(actor, input.spaceId);
    return this.scoped(actor, async tx => {
      const [dup] = await tx.select({ id: aiKbConnector.id }).from(aiKbConnector)
        .where(and(eq(aiKbConnector.tenantId, actor.tenantId), eq(aiKbConnector.name, input.name))).limit(1);
      if (dup) throw new BadRequestException(t('ai.rag.connector.nameExists'));
      const now = new Date();
      const [row] = await tx.insert(aiKbConnector).values({
        tenantId: actor.tenantId, name: input.name, provider: 'feishu', spaceId: input.spaceId,
        appId: input.appId, appSecretEncrypted: encryptSecrets({ appSecret: input.appSecret }),
        wikiSpaceId: input.wikiSpaceId?.trim() || null, rootNodeToken: input.rootNodeToken?.trim() || null,
        category: input.category ?? 'general', tags: normalizeTags(input.tags), acl: normalizeAcl(input.acl),
        syncIntervalMinutes: input.syncIntervalMinutes ?? 360, maxDocuments: input.maxDocuments ?? 200,
        enabled: input.enabled ?? true, createdBy: actor.userId, createdAt: now, updatedAt: now,
      }).returning();
      await this.audit.record(tx, {
        tenantId: actor.tenantId, userId: actor.userId, action: 'ai.rag.connector.create',
        resourceType: 'ai_kb_connector', resourceId: row.id,
        payload: {
          name: row.name, provider: row.provider, spaceId: row.spaceId, appId: row.appId,
          syncIntervalMinutes: row.syncIntervalMinutes, maxDocuments: row.maxDocuments,
          configKeys: Object.keys(input).filter(key => key !== 'appSecret'), secretKeys: ['appSecret'],
        },
      });
      return this.toView(row, 0);
    });
  }

  async update(actor: RagActor, id: string, input: KbConnectorUpdateInput): Promise<KbConnectorView> {
    await this.assertManager(actor);
    if (input.spaceId !== undefined) await this.rag.managedSpace(actor, input.spaceId);
    return this.scoped(actor, async tx => {
      const [existing] = await tx.select().from(aiKbConnector)
        .where(and(eq(aiKbConnector.tenantId, actor.tenantId), eq(aiKbConnector.id, id))).limit(1);
      if (!existing) throw new NotFoundException(t('ai.answer.notFound'));
      if (input.name && input.name !== existing.name) {
        const [dup] = await tx.select({ id: aiKbConnector.id }).from(aiKbConnector)
          .where(and(eq(aiKbConnector.tenantId, actor.tenantId), eq(aiKbConnector.name, input.name))).limit(1);
        if (dup) throw new BadRequestException(t('ai.rag.connector.nameExists'));
      }
      const now = new Date();
      const [updated] = await tx.update(aiKbConnector).set({
        name: input.name ?? existing.name,
        spaceId: input.spaceId ?? existing.spaceId,
        appId: input.appId ?? existing.appId,
        ...(input.appSecret ? { appSecretEncrypted: encryptSecrets({ appSecret: input.appSecret }) } : {}),
        ...(input.wikiSpaceId !== undefined ? { wikiSpaceId: input.wikiSpaceId?.trim() || null } : {}),
        ...(input.rootNodeToken !== undefined ? { rootNodeToken: input.rootNodeToken?.trim() || null } : {}),
        ...(input.category !== undefined ? { category: input.category } : {}),
        ...(input.tags !== undefined ? { tags: normalizeTags(input.tags) } : {}),
        ...(input.acl !== undefined ? { acl: normalizeAcl(input.acl) } : {}),
        ...(input.syncIntervalMinutes !== undefined ? {
          syncIntervalMinutes: input.syncIntervalMinutes,
          nextSyncAt: input.syncIntervalMinutes > 0 ? new Date(now.getTime() + input.syncIntervalMinutes * 60000) : null,
        } : {}),
        ...(input.maxDocuments !== undefined ? { maxDocuments: input.maxDocuments } : {}),
        ...(input.enabled !== undefined ? { enabled: input.enabled } : {}),
        updatedAt: now,
      }).where(and(eq(aiKbConnector.tenantId, actor.tenantId), eq(aiKbConnector.id, id))).returning();
      await this.audit.record(tx, {
        tenantId: actor.tenantId, userId: actor.userId, action: 'ai.rag.connector.update',
        resourceType: 'ai_kb_connector', resourceId: id,
        payload: {
          configKeys: Object.keys(input).filter(key => key !== 'appSecret'),
          secretKeys: input.appSecret ? ['appSecret'] : [],
        },
      });
      return this.toView(updated!, await this.docCount(tx, actor.tenantId, updated!));
    });
  }

  async remove(actor: RagActor, id: string) {
    await this.assertManager(actor);
    return this.scoped(actor, async tx => {
      const [deleted] = await tx.delete(aiKbConnector)
        .where(and(eq(aiKbConnector.tenantId, actor.tenantId), eq(aiKbConnector.id, id))).returning();
      if (!deleted) throw new NotFoundException(t('ai.answer.notFound'));
      await this.log(tx, actor, deleted.spaceId, 'connector_delete', { connectorId: id, name: deleted.name });
      await this.audit.record(tx, {
        tenantId: actor.tenantId, userId: actor.userId, action: 'ai.rag.connector.delete',
        resourceType: 'ai_kb_connector', resourceId: id, payload: { name: deleted.name, spaceId: deleted.spaceId },
      });
      return { ok: true };
    });
  }

  async test(actor: RagActor, id: string): Promise<{ ok: boolean; status: string; spaces: number }> {
    await this.assertManager(actor);
    const conn = await this.load(actor, id);
    const now = new Date();
    try {
      const secret = decryptSecrets(conn.appSecretEncrypted).appSecret ?? '';
      if (!secret) throw new Error(t('ai.rag.connector.secretMissing'));
      const result = await testFeishuConnection(conn.appId, secret);
      const status = result.firstSpace
        ? t('ai.rag.connector.testOkSpace', { name: result.firstSpace })
        : t('ai.rag.connector.testOk');
      await this.scoped(actor, async tx => {
        await tx.update(aiKbConnector).set({ lastTestAt: now, lastTestStatus: status, updatedAt: now })
          .where(and(eq(aiKbConnector.tenantId, actor.tenantId), eq(aiKbConnector.id, id)));
        await this.audit.record(tx, {
          tenantId: actor.tenantId, userId: actor.userId, action: 'ai.rag.connector.test',
          resourceType: 'ai_kb_connector', resourceId: id, payload: { ok: true, spaces: result.spaces },
        });
      });
      return { ok: true, status, spaces: result.spaces };
    } catch (error) {
      const status = errorText(error, 200);
      await this.scoped(actor, async tx => {
        await tx.update(aiKbConnector).set({ lastTestAt: now, lastTestStatus: status, updatedAt: now })
          .where(and(eq(aiKbConnector.tenantId, actor.tenantId), eq(aiKbConnector.id, id)));
        await this.audit.record(tx, {
          tenantId: actor.tenantId, userId: actor.userId, action: 'ai.rag.connector.test',
          resourceType: 'ai_kb_connector', resourceId: id, payload: { ok: false, error: status.slice(0, 120) },
        });
      });
      return { ok: false, status, spaces: 0 };
    }
  }

  private async browseSpaces(token: string): Promise<FeishuSpaceOption[]> {
    const spaces: FeishuSpaceOption[] = [];
    let pageToken: string | undefined;
    for (let page = 0; page < 2; page++) {
      const res = await listWikiSpaces(token, pageToken, 50);
      for (const item of res.items) {
        if (spaces.length >= 100) break;
        if (spaces.some(space => space.spaceId === item.spaceId)) continue;
        spaces.push({ spaceId: item.spaceId, name: item.name, description: item.description });
      }
      if (spaces.length >= 100 || !res.hasMore || !res.pageToken || res.pageToken === pageToken) break;
      pageToken = res.pageToken;
    }
    return spaces;
  }

  private async browseNodes(token: string, spaceId: string, parentToken?: string) {
    const nodes: FeishuNodeOption[] = [];
    let pageToken: string | undefined;
    let hasMore = false;
    for (let page = 0; page < 2; page++) {
      const res = await listWikiNodes(token, spaceId, parentToken, pageToken);
      for (const node of res.items) {
        if (nodes.length >= 100) { hasMore = true; break; }
        nodes.push({
          nodeToken: node.nodeToken, objType: node.objType, objToken: node.objToken,
          title: node.title, parentNodeToken: node.parentNodeToken, hasChild: node.hasChild,
        });
      }
      if (nodes.length >= 100) { hasMore = true; break; }
      if (!res.hasMore || !res.pageToken || res.pageToken === pageToken) { hasMore = false; break; }
      pageToken = res.pageToken;
      hasMore = true;
    }
    return { nodes, hasMore };
  }

  /** 在线浏览飞书知识空间与节点，用于配置界面选择空间和根节点（使用已保存凭据）。 */
  async discover(actor: RagActor, id: string, input: KbConnectorDiscoverInput = {}): Promise<KbConnectorDiscoverResult> {
    await this.assertManager(actor);
    const conn = await this.load(actor, id);
    const parentToken = input.parentNodeToken?.trim() || undefined;
    const explicitSpace = input.wikiSpaceId?.trim() || '';
    let targetSpaceId = explicitSpace || conn.wikiSpaceId || '';
    if (parentToken && !targetSpaceId) throw new BadRequestException(t('ai.rag.connector.spaceRequired'));
    try {
      const secret = decryptSecrets(conn.appSecretEncrypted).appSecret ?? '';
      if (!secret) throw new Error(t('ai.rag.connector.secretMissing'));
      const token = await getTenantAccessToken(conn.appId, secret);
      let spaces: FeishuSpaceOption[] = [];
      if (!parentToken) {
        spaces = await this.browseSpaces(token);
        if (!targetSpaceId && spaces.length === 1) targetSpaceId = spaces[0]!.spaceId;
        if (targetSpaceId && !spaces.some(space => space.spaceId === targetSpaceId)) {
          if (explicitSpace) throw new Error(t('ai.rag.connector.wikiSpaceNotFound'));
          targetSpaceId = '';
        }
      }
      if (!targetSpaceId) return { spaces, nodes: [], wikiSpaceId: null, hasMore: false };
      const result = await this.browseNodes(token, targetSpaceId, parentToken);
      return { spaces, nodes: result.nodes, wikiSpaceId: targetSpaceId, hasMore: result.hasMore };
    } catch (error) {
      if (error instanceof BadRequestException) throw error;
      throw new BadRequestException(errorText(error, 300));
    }
  }

  async sync(actor: RagActor, id: string): Promise<KbConnectorSyncResult> {
    await this.assertManager(actor);
    if (this.syncing.has(id)) throw new BadRequestException(t('ai.rag.connector.syncing'));
    this.syncing.add(id);
    try {
      return await this.doSync(actor, id);
    } finally {
      this.syncing.delete(id);
    }
  }

  private async fetchSpaces(token: string, wikiSpaceId: string | null) {
    const spaces: FeishuWikiSpace[] = [];
    let pageToken: string | undefined;
    for (let page = 0; page < 20; page++) {
      const res = await listWikiSpaces(token, pageToken, 50);
      for (const item of res.items) {
        if (wikiSpaceId && item.spaceId !== wikiSpaceId) continue;
        if (!spaces.some(space => space.spaceId === item.spaceId)) spaces.push(item);
      }
      if (!res.hasMore || !res.pageToken || res.pageToken === pageToken) break;
      pageToken = res.pageToken;
    }
    if (wikiSpaceId && !spaces.length) throw new Error(t('ai.rag.connector.wikiSpaceNotFound'));
    return spaces;
  }

  private async collectNodes(token: string, space: FeishuWikiSpace, maxDocuments: number, root: FeishuWikiNode | null) {
    const nodes: SyncNode[] = [];
    let skipped = 0;
    let failed = 0;
    const queue: { parentToken?: string; depth: number }[] = [];
    if (root) {
      if (root.objType === 'docx' && root.objToken) {
        nodes.push({
          nodeToken: root.nodeToken, objType: root.objType, objToken: root.objToken,
          title: root.title || '未命名文档', wikiSpaceId: space.spaceId, spaceName: space.name,
        });
      } else {
        skipped += 1;
      }
      if (root.hasChild) queue.push({ parentToken: root.nodeToken, depth: 1 });
    } else {
      queue.push({ depth: 0 });
    }
    let pages = 0;
    while (queue.length && nodes.length < maxDocuments) {
      const current = queue.shift()!;
      if (current.depth > 8) continue;
      let pageToken: string | undefined;
      for (let page = 0; page < 50; page++) {
        if (++pages > 200) return { nodes, skipped, failed };
        let res;
        try {
          res = await listWikiNodes(token, space.spaceId, current.parentToken, pageToken);
        } catch {
          failed += 1;
          break;
        }
        for (const node of res.items) {
          if (nodes.length >= maxDocuments) break;
          if (node.objType === 'docx' && node.objToken) {
            nodes.push({
              nodeToken: node.nodeToken, objType: node.objType, objToken: node.objToken,
              title: node.title || '未命名文档', wikiSpaceId: space.spaceId, spaceName: space.name,
            });
          } else {
            skipped += 1;
          }
          if (node.hasChild) queue.push({ parentToken: node.nodeToken, depth: current.depth + 1 });
        }
        if (!res.hasMore || !res.pageToken || res.pageToken === pageToken) break;
        pageToken = res.pageToken;
      }
    }
    return { nodes, skipped, failed };
  }

  private async doSync(actor: RagActor, id: string): Promise<KbConnectorSyncResult> {
    const conn = await this.load(actor, id);
    const startedAt = new Date();
    const nextSyncAt = conn.syncIntervalMinutes > 0
      ? new Date(startedAt.getTime() + conn.syncIntervalMinutes * 60000) : null;
    const summary: KbConnectorSyncResult = {
      connectorId: id, status: 'SYNCED', created: 0, updated: 0, unchanged: 0, skipped: 0, failed: 0, spaces: 0, nodes: 0,
    };
    const finish = async (status: 'SYNCED' | 'FAILED', error: string | null) => {
      summary.status = status;
      if (error) summary.error = error;
      await this.scoped(actor, async tx => {
        await tx.update(aiKbConnector).set({
          lastSyncedAt: startedAt, nextSyncAt,
          lastSyncStatus: status === 'FAILED' ? 'FAILED' : (summary.failed > 0 ? 'PARTIAL' : 'SYNCED'),
          lastSyncError: error, updatedAt: new Date(),
        }).where(and(eq(aiKbConnector.tenantId, actor.tenantId), eq(aiKbConnector.id, id)));
        const { connectorId, status: resultStatus, ...detail } = summary;
        await this.log(tx, actor, conn.spaceId, 'connector_sync', {
          connectorId, status: resultStatus, ...detail, error: error ?? undefined,
        }, status === 'FAILED' ? 'FAILED' : 'SUCCESS');
        await this.audit.record(tx, {
          tenantId: actor.tenantId, userId: actor.userId, action: 'ai.rag.connector.sync',
          resourceType: 'ai_kb_connector', resourceId: id,
          payload: { status: resultStatus, ...detail },
        });
      });
    };
    try {
      const secret = decryptSecrets(conn.appSecretEncrypted).appSecret ?? '';
      if (!secret) throw new Error(t('ai.rag.connector.secretMissing'));
      await this.rag.managedSpace(actor, conn.spaceId);
      const token = await getTenantAccessToken(conn.appId, secret);
      const rootNode = conn.rootNodeToken ? await getWikiNode(token, conn.rootNodeToken) : null;
      const spaces = await this.fetchSpaces(token, conn.wikiSpaceId || rootNode?.spaceId || null);
      summary.spaces = spaces.length;
      const targets: SyncNode[] = [];
      for (const space of spaces) {
        const root = rootNode && (!rootNode.spaceId || rootNode.spaceId === space.spaceId) ? rootNode : null;
        const remaining = Math.max(0, conn.maxDocuments - targets.length);
        if (remaining === 0) break;
        const collected = await this.collectNodes(token, space, remaining, root);
        summary.skipped += collected.skipped;
        summary.failed += collected.failed;
        targets.push(...collected.nodes.slice(0, remaining));
      }
      summary.nodes = targets.length;
      for (const node of targets) {
        try {
          const raw = await getDocxRawContent(token, node.objToken);
          const text = raw.trim();
          if (text.length < 10) {
            summary.skipped += 1;
            continue;
          }
          const result = await this.rag.syncExternalDocument(actor, {
            spaceId: conn.spaceId,
            externalId: `${this.prefix(conn.id)}${node.nodeToken}`,
            title: node.title,
            category: conn.category || 'general',
            content: text,
            tags: conn.tags ?? [],
            acl: conn.acl ?? [],
            enabled: true,
            sourceType: 'text',
            sourceName: `飞书知识库 · ${node.spaceName}`.slice(0, 260),
            sourceUrl: null,
            metadata: {
              connectorId: conn.id, provider: 'feishu', wikiSpaceId: node.wikiSpaceId,
              nodeToken: node.nodeToken, objToken: node.objToken, objType: node.objType, spaceName: node.spaceName,
            },
            note: '飞书知识库同步',
          });
          if (result.status === 'CREATED') summary.created += 1;
          else if (result.status === 'UPDATED') summary.updated += 1;
          else if (result.status === 'UNCHANGED') summary.unchanged += 1;
          else summary.skipped += 1;
        } catch (error) {
          summary.failed += 1;
          const message = errorText(error, 300);
          await this.scoped(actor, async tx => {
            await this.log(tx, actor, conn.spaceId, 'connector_document', {
              connectorId: conn.id, nodeToken: node.nodeToken, title: node.title.slice(0, 80), error: message,
            }, 'FAILED');
          }).catch(() => undefined);
        }
      }
      const allFailed = summary.failed > 0 && summary.created + summary.updated + summary.unchanged === 0;
      const partialError = allFailed
        ? t('ai.rag.connector.syncFailed')
        : summary.failed > 0 ? t('ai.rag.connector.partialFailed', { n: summary.failed }) : null;
      await finish(allFailed ? 'FAILED' : 'SYNCED', partialError);
      return summary;
    } catch (error) {
      const message = errorText(error, 500);
      await finish('FAILED', message);
      return summary;
    }
  }

  /** 调度任务入口：扫描全部租户到期且启用的外部知识库连接器并同步。 */
  async syncDue(): Promise<{ tenants: number; checked: number; updated: number; unchanged: number; failed: number }> {
    const tenants = await this.db.select({ id: tenant.id }).from(tenant);
    let checked = 0;
    let updated = 0;
    let unchanged = 0;
    let failed = 0;
    for (const item of tenants) {
      const due = await withTenant(this.db, item.id, async tx => {
        const now = new Date();
        return tx.select().from(aiKbConnector).where(and(
          eq(aiKbConnector.tenantId, item.id),
          eq(aiKbConnector.enabled, true),
          gt(aiKbConnector.syncIntervalMinutes, 0),
          or(isNull(aiKbConnector.nextSyncAt), lte(aiKbConnector.nextSyncAt, now)),
        )).limit(10);
      });
      for (const conn of due) {
        checked += 1;
        try {
          const actor: RagActor = {
            tenantId: item.id, userId: conn.createdBy,
            permissions: [P.AI_CONFIG_MANAGE, P.AI_ASSISTANT_USE],
          };
          const result = await this.sync(actor, conn.id);
          if (result.status === 'FAILED') failed += 1;
          else if (result.created + result.updated > 0) updated += 1;
          else unchanged += 1;
        } catch {
          failed += 1;
        }
      }
    }
    return { tenants: tenants.length, checked, updated, unchanged, failed };
  }
}

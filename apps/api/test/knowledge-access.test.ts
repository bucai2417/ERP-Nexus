import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { vector } from '@electric-sql/pglite/vector';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { Reflector } from '@nestjs/core';
import { ForbiddenException, type ExecutionContext } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PERMISSIONS as P } from '@nexus/shared';
import * as schema from '../src/db/schema';
import type { Database } from '../src/db/client';
import { addMembers } from './members';
import { AuditService } from '../src/modules/platform/audit.service';
import { RagKnowledgeService, type RagActor } from '../src/modules/ai/rag/service';
import { RagController } from '../src/modules/ai/rag/controller';
import { AiKnowledgeController } from '../src/modules/ai/ai-knowledge.controller';
import { EmbeddingProviderService } from '../src/modules/ai/rag/embedding-provider.service';
import { VectorStore } from '../src/modules/ai/rag/vector-store';
import { PermissionsGuard } from '../src/common/permissions.guard';
import { REQUIRED_ANY_PERMISSIONS, REQUIRED_PERMISSIONS } from '../src/common/permissions.decorator';

const pg = new PGlite({ extensions: { vector } });
const memory = drizzle(pg, { schema });
const db = memory as unknown as Database;
const audit = new AuditService(db);
const rag = new RagKnowledgeService(db, audit, new EmbeddingProviderService(db, audit), new VectorStore(db));

const tenantA = randomUUID();
const tenantB = randomUUID();
const base = { legalEntityId: null };
const admin: RagActor = { ...base, userId: randomUUID(), tenantId: tenantA, permissions: Object.values(P) };
const reader: RagActor = { ...base, userId: randomUUID(), tenantId: tenantA, permissions: [P.AI_KNOWLEDGE_USE] };
const assistant: RagActor = { ...base, userId: randomUUID(), tenantId: tenantA, permissions: [P.AI_ASSISTANT_USE] };
const aclReader: RagActor = { ...base, userId: randomUUID(), tenantId: tenantA, permissions: [P.AI_KNOWLEDGE_USE] };
const nobody: RagActor = { ...base, userId: randomUUID(), tenantId: tenantA, permissions: [] };
const otherReader: RagActor = { ...base, userId: randomUUID(), tenantId: tenantB, permissions: [P.AI_KNOWLEDGE_USE] };

let publicSpaceId = '';
let publicDocId = '';
let restrictedDocId = '';

beforeAll(async () => {
  await migrate(memory, { migrationsFolder: path.resolve(__dirname, '../migrations') });
  for (const [id, name] of [[tenantA, '知识库权限租户A'], [tenantB, '知识库权限租户B']] as const) {
    await db.insert(schema.tenant).values({ id, tenantName: name, tenantCode: id });
  }
  await addMembers(db, tenantA, [admin.userId], admin.permissions);
  await addMembers(db, tenantA, [reader.userId], reader.permissions);
  await addMembers(db, tenantA, [assistant.userId], assistant.permissions);
  await addMembers(db, tenantA, [aclReader.userId], aclReader.permissions);
  await addMembers(db, tenantA, [nobody.userId], nobody.permissions);
  await addMembers(db, tenantB, [otherReader.userId], otherReader.permissions);
}, 30000);

afterAll(async () => {
  await pg.close();
});

describe('知识库访问权限（ai:knowledge:use）', () => {
  it('迁移 0065 插入使用知识库权限，并授予 ADMIN 与已有智能助手权限的角色', async () => {
    const perms = await db.select().from(schema.permission);
    const kbPerm = perms.find(p => p.permissionCode === 'ai:knowledge:use');
    expect(kbPerm).toBeTruthy();
    expect(kbPerm?.permissionName).toBe('使用知识库');

    const [adminRole] = await db.insert(schema.role)
      .values({ tenantId: tenantA, roleCode: 'ADMIN', roleName: '迁移验收管理员' }).returning();
    const [assistRole] = await db.insert(schema.role)
      .values({ tenantId: tenantA, roleCode: 'ASSIST', roleName: '迁移验收助手角色' }).returning();
    const [plainRole] = await db.insert(schema.role)
      .values({ tenantId: tenantA, roleCode: 'PLAIN', roleName: '迁移验收普通角色' }).returning();
    const assistantPerm = perms.find(p => p.permissionCode === P.AI_ASSISTANT_USE)!;
    await db.insert(schema.rolePermission)
      .values({ tenantId: tenantA, roleId: assistRole.id, permissionId: assistantPerm.id });

    const migrationSql = fs.readFileSync(
      path.resolve(__dirname, '../migrations/0065_knowledge_use_permission.sql'), 'utf8',
    );
    await pg.exec(migrationSql.replace(/--> statement-breakpoint/g, ''));

    const grants = await db.select().from(schema.rolePermission);
    const granted = (roleId: string) => grants.some(g => g.roleId === roleId && g.permissionId === kbPerm!.id);
    expect(granted(adminRole.id)).toBe(true);
    expect(granted(assistRole.id)).toBe(true);
    expect(granted(plainRole.id)).toBe(false);
  });

  it('仅持使用知识库权限可读空间、文档与检索，写操作被拒绝', async () => {
    const pub = await rag.createSpace(admin, { name: '公共知识库', acl: [], enabled: true });
    const restricted = await rag.createSpace(admin, { name: '限定知识库', acl: [aclReader.userId], enabled: true });
    publicSpaceId = pub.id;
    const pubDoc = await rag.createDocument(admin, {
      spaceId: pub.id, title: '差旅报销制度', category: 'finance',
      content: '差旅报销需附发票与审批单，住宿标准每晚上限五百元。',
      tags: ['报销'], sourceType: 'text', acl: [], enabled: true,
    });
    publicDocId = pubDoc.id;
    const restrictedDoc = await rag.createDocument(admin, {
      spaceId: restricted.id, title: '付款审批制度', category: 'finance',
      content: '财务付款审批需财务经理确认并留存完整凭证。',
      tags: ['付款'], sourceType: 'text', acl: [], enabled: true,
    });
    restrictedDocId = restrictedDoc.id;

    const readerSpaces = await rag.spaces(reader);
    expect(readerSpaces.some(s => s.id === pub.id)).toBe(true);
    expect(readerSpaces.some(s => s.id === restricted.id)).toBe(false);

    const readerDocs = await rag.documents(reader, {});
    expect(readerDocs.items.some(d => d.id === pubDoc.id)).toBe(true);
    expect(readerDocs.items.some(d => d.id === restrictedDoc.id)).toBe(false);

    const detail = await rag.documentDetail(reader, pubDoc.id);
    expect(detail.title).toBe('差旅报销制度');
    await expect(rag.documentDetail(reader, restrictedDoc.id)).rejects.toMatchObject({ status: 403 });

    const found = await rag.search(reader, '差旅报销 发票 审批单');
    expect(found.hits.length).toBeGreaterThan(0);
    expect(found.hits[0].docId).toBe(pubDoc.id);
    const hidden = await rag.search(reader, '财务付款审批 财务经理');
    expect(hidden.hits.some(h => h.docId === restrictedDoc.id)).toBe(false);

    await expect(rag.createSpace(reader, { name: '越权空间', acl: [], enabled: true }))
      .rejects.toMatchObject({ status: 403 });
    await expect(rag.updateSpace(reader, pub.id, { name: '改名' })).rejects.toMatchObject({ status: 403 });
    await expect(rag.reindexSpace(reader, pub.id)).rejects.toMatchObject({ status: 403 });
    await expect(rag.removeSpace(reader, pub.id)).rejects.toMatchObject({ status: 403 });
    await expect(rag.createDocument(reader, {
      spaceId: pub.id, title: '越权文档', category: 'general',
      content: '这是一段用于验证写权限被拒绝的文档内容。', tags: [], sourceType: 'text', acl: [], enabled: true,
    })).rejects.toMatchObject({ status: 403 });
    await expect(rag.removeDocument(reader, pubDoc.id)).rejects.toMatchObject({ status: 403 });

    const aclSpaces = await rag.spaces(aclReader);
    expect(aclSpaces.some(s => s.id === restricted.id)).toBe(true);
    expect((await rag.documentDetail(aclReader, restrictedDoc.id)).title).toBe('付款审批制度');

    expect((await rag.spaces(assistant)).some(s => s.id === pub.id)).toBe(true);
    expect((await rag.search(assistant, '差旅报销 发票 审批单')).hits[0]?.docId).toBe(pubDoc.id);

    await expect(rag.spaces(nobody)).rejects.toMatchObject({ status: 403 });
    await expect(rag.search(nobody, '差旅报销')).rejects.toMatchObject({ status: 403 });

    expect(await rag.spaces(otherReader)).toEqual([]);
    const crossTenant = await rag.search(otherReader, '差旅报销 发票 审批单');
    expect(crossTenant.hits).toEqual([]);
  });
});

function contextFor(handler: Function, cls: Function, permissions: string[]): ExecutionContext {
  return {
    getHandler: () => handler,
    getClass: () => cls,
    switchToHttp: () => ({ getRequest: () => ({ session: { permissions } }) }),
  } as unknown as ExecutionContext;
}

describe('权限守卫的 OR 语义（RequireAnyPermissions）', () => {
  const guard = new PermissionsGuard(new Reflector());

  it('知识库只读接口允许使用知识库或智能助手任一权限，写接口仍需配置管理权限', () => {
    const readHandlers = [
      RagController.prototype.spaces,
      RagController.prototype.documents,
      RagController.prototype.document,
      RagController.prototype.downloadFile,
      RagController.prototype.versions,
      RagController.prototype.versionDetail,
      RagController.prototype.search,
    ];
    for (const handler of readHandlers) {
      expect(Reflect.getMetadata(REQUIRED_ANY_PERMISSIONS, handler)).toEqual([P.AI_KNOWLEDGE_USE, P.AI_ASSISTANT_USE]);
      expect(guard.canActivate(contextFor(handler, RagController, [P.AI_KNOWLEDGE_USE]))).toBe(true);
      expect(guard.canActivate(contextFor(handler, RagController, [P.AI_ASSISTANT_USE]))).toBe(true);
      expect(() => guard.canActivate(contextFor(handler, RagController, []))).toThrow(ForbiddenException);
    }
    expect(Reflect.getMetadata(REQUIRED_PERMISSIONS, RagController)).toBeUndefined();

    const writeHandler = RagController.prototype.createSpace;
    expect(Reflect.getMetadata(REQUIRED_PERMISSIONS, writeHandler)).toEqual([P.AI_CONFIG_MANAGE]);
    expect(guard.canActivate(contextFor(writeHandler, RagController, [P.AI_CONFIG_MANAGE]))).toBe(true);
    expect(() => guard.canActivate(contextFor(writeHandler, RagController, [P.AI_KNOWLEDGE_USE]))).toThrow(ForbiddenException);
  });

  it('旧知识库控制器：搜索允许任一权限，增删改查仍需配置管理权限', () => {
    expect(Reflect.getMetadata(REQUIRED_PERMISSIONS, AiKnowledgeController)).toBeUndefined();
    const search = AiKnowledgeController.prototype.search;
    expect(Reflect.getMetadata(REQUIRED_ANY_PERMISSIONS, search)).toEqual([P.AI_KNOWLEDGE_USE, P.AI_ASSISTANT_USE]);
    expect(guard.canActivate(contextFor(search, AiKnowledgeController, [P.AI_KNOWLEDGE_USE]))).toBe(true);
    expect(guard.canActivate(contextFor(search, AiKnowledgeController, [P.AI_ASSISTANT_USE]))).toBe(true);
    expect(() => guard.canActivate(contextFor(search, AiKnowledgeController, []))).toThrow(ForbiddenException);

    for (const handler of [
      AiKnowledgeController.prototype.list,
      AiKnowledgeController.prototype.create,
      AiKnowledgeController.prototype.update,
      AiKnowledgeController.prototype.remove,
    ]) {
      expect(Reflect.getMetadata(REQUIRED_PERMISSIONS, handler)).toEqual([P.AI_CONFIG_MANAGE]);
      expect(() => guard.canActivate(contextFor(handler, AiKnowledgeController, [P.AI_KNOWLEDGE_USE]))).toThrow(ForbiddenException);
      expect(guard.canActivate(contextFor(handler, AiKnowledgeController, [P.AI_CONFIG_MANAGE]))).toBe(true);
    }

    let error: unknown;
    try {
      guard.canActivate(contextFor(search, AiKnowledgeController, []));
    } catch (err) {
      error = err;
    }
    expect(error).toBeInstanceOf(ForbiddenException);
    expect((error as ForbiddenException).getResponse()).toMatchObject({ code: 'PERM_DENIED' });
  });
});

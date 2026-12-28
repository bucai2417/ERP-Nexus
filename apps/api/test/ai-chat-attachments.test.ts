import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PERMISSIONS as P } from '@nexus/shared';
import { config } from '../src/config';
import * as schema from '../src/db/schema';
import type { Database } from '../src/db/client';
import { addMembers } from './members';
import { AuditService } from '../src/modules/platform/audit.service';
import { RagKnowledgeService } from '../src/modules/ai/rag/service';
import { ModelRegistryService } from '../src/modules/ai/rag/model-registry.service';
import { RagChatService } from '../src/modules/ai/rag/chat.service';
import {
  ChatAttachmentService, MAX_CHAT_ATTACHMENT_BYTES, chatAttachmentUploadSchema,
} from '../src/modules/ai/rag/chat-attachment.service';
import { chatFileDir } from '../src/modules/ai/rag/chat-file-store';

const uploadDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-chat-attach-'));
process.env.NEXUS_CHAT_FILE_DIR = uploadDir;

const pg = new PGlite();
const memory = drizzle(pg, { schema });
const db = memory as unknown as Database;
const audit = new AuditService(db);
const rag = new RagKnowledgeService(db, audit);
const models = new ModelRegistryService(db, audit);
const attachments = new ChatAttachmentService(db, audit);
const chat = new RagChatService(db, audit, rag, models, attachments);

const tenantA = randomUUID();
const tenantB = randomUUID();
const admin = { userId: randomUUID(), tenantId: tenantA, legalEntityId: null, permissions: Object.values(P) };
const member = { userId: randomUUID(), tenantId: tenantA, legalEntityId: null, permissions: [P.AI_ASSISTANT_USE] };
const other = { userId: randomUUID(), tenantId: tenantA, legalEntityId: null, permissions: [P.AI_ASSISTANT_USE] };
const otherAdmin = { userId: randomUUID(), tenantId: tenantB, legalEntityId: null, permissions: Object.values(P) };

const initialAiConfig = { ...config.ai };

beforeAll(async () => {
  await migrate(memory, { migrationsFolder: path.resolve(__dirname, '../migrations') });
  for (const [id, name] of [[tenantA, '附件租户A'], [tenantB, '附件租户B']] as const) {
    await db.insert(schema.tenant).values({ id, tenantName: name, tenantCode: id });
  }
  await addMembers(db, tenantA, [admin.userId], admin.permissions);
  await addMembers(db, tenantA, [member.userId, other.userId], [P.AI_ASSISTANT_USE]);
  await addMembers(db, tenantB, [otherAdmin.userId], otherAdmin.permissions);
  config.ai = { endpoint: '', key: '', model: '' };
}, 30000);

afterAll(async () => {
  config.ai = initialAiConfig;
  delete process.env.NEXUS_CHAT_FILE_DIR;
  fs.rmSync(uploadDir, { recursive: true, force: true });
  await pg.close();
});

describe('AI 对话附件：上传、鉴权、存储与清理', () => {
  it('上传文本/图片/视频/文档附件，校验类型与大小，并隔离属主', async () => {
    const textBuffer = Buffer.from('差旅报销需附发票与审批单，单笔超过五千元须总经理签核。', 'utf8');
    const text = await attachments.upload(member, { fileName: '差旅制度.txt', mimeType: 'text/plain', buffer: textBuffer }, {});
    expect(text.kind).toBe('text');
    expect(text.parsed).toBe(true);
    expect(text.warnings).toEqual([]);
    expect(text.url).toBe(`/api/v1/ai/chat/attachments/${text.id}/content`);
    const stored = await attachments.content(member, text.id);
    expect(stored.buffer.equals(textBuffer)).toBe(true);
    expect(stored.row.kind).toBe('text');

    const rows = await db.select().from(schema.aiChatAttachment).where(eq(schema.aiChatAttachment.id, text.id));
    expect(rows).toHaveLength(1);
    expect(fs.existsSync(path.join(chatFileDir(), rows[0].storageKey))).toBe(true);

    const png = await attachments.upload(member, {
      fileName: '截图.PNG', mimeType: 'image/png',
      buffer: Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]),
    });
    expect(png).toMatchObject({ kind: 'image', mimeType: 'image/png', parsed: false });
    const video = await attachments.upload(member, { fileName: 'demo.mp4', mimeType: 'video/mp4', buffer: Buffer.from('fake-mp4-video') });
    expect(video.kind).toBe('video');
    const audio = await attachments.upload(member, { fileName: 'memo.mp3', mimeType: 'audio/mpeg', buffer: Buffer.from('fake-mp3-audio') });
    expect(audio.kind).toBe('audio');

    // 解析失败的文档仍保留为附件并记录告警
    const broken = await attachments.upload(member, {
      fileName: 'note.docx', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      buffer: Buffer.from('not-a-real-docx'),
    });
    expect(broken.kind).toBe('document');
    expect(broken.parsed).toBe(false);
    expect(broken.warnings.length).toBeGreaterThan(0);

    // 拒绝：危险类型、空内容、超限
    await expect(attachments.upload(member, { fileName: 'malware.exe', buffer: Buffer.from('MZ') })).rejects.toMatchObject({ status: 400 });
    await expect(attachments.upload(member, { fileName: 'logo.svg', buffer: Buffer.from('<svg></svg>') })).rejects.toMatchObject({ status: 400 });
    await expect(attachments.upload(member, { fileName: 'empty.txt', buffer: Buffer.alloc(0) })).rejects.toMatchObject({ status: 400 });
    await expect(attachments.upload(member, { fileName: 'big.txt', buffer: Buffer.alloc(MAX_CHAT_ATTACHMENT_BYTES + 1) })).rejects.toMatchObject({ status: 400 });
    expect(chatAttachmentUploadSchema.safeParse({
      fileName: 'a', contentBase64: 'x'.repeat(Math.ceil(MAX_CHAT_ATTACHMENT_BYTES * 4 / 3) + 2048),
    }).success).toBe(false);

    // 属主与租户隔离
    await expect(attachments.content(other, text.id)).rejects.toMatchObject({ status: 404 });
    await expect(attachments.remove(other, text.id)).rejects.toMatchObject({ status: 404 });
    await expect(attachments.content(otherAdmin, text.id)).rejects.toMatchObject({ status: 404 });

    // 无 AI_ASSISTANT_USE 权限的用户被拒绝
    const noPerm = { userId: randomUUID(), tenantId: tenantA, legalEntityId: null, permissions: [] };
    await addMembers(db, tenantA, [noPerm.userId], []);
    await expect(attachments.loadForActor(noPerm, [text.id])).rejects.toMatchObject({ status: 403 });

    // 审计不落附件正文；删除同步清理文件与记录
    const audits = await db.select().from(schema.auditEvent);
    const uploadAudit = audits.find(e => e.action === 'ai.chat.attachment.upload' && e.resourceId === text.id);
    expect(uploadAudit).toBeTruthy();
    expect(JSON.stringify(uploadAudit?.payload)).not.toContain('差旅报销需附发票');

    const storedKey = rows[0].storageKey;
    expect(await attachments.remove(member, text.id)).toEqual({ ok: true });
    expect(fs.existsSync(path.join(chatFileDir(), storedKey))).toBe(false);
    expect(await db.select().from(schema.aiChatAttachment).where(eq(schema.aiChatAttachment.id, text.id))).toHaveLength(0);
    await expect(attachments.content(member, text.id)).rejects.toMatchObject({ status: 404 });
    expect((await db.select().from(schema.auditEvent)).some(e => e.action === 'ai.chat.attachment.delete' && e.resourceId === text.id)).toBe(true);

    for (const item of [png, video, audio, broken]) await attachments.remove(member, item.id);
  });
});

describe('AI 对话附件：问答上下文、持久化、导出与清理', () => {
  it('附件文本作为不可信证据进入回答，随轮次返回并可导出', async () => {
    const att = await attachments.upload(member, {
      fileName: '报销制度.txt', mimeType: 'text/plain',
      buffer: Buffer.from('报销制度：差旅报销需附发票与审批单，单笔超过五千元须总经理签核。'),
    });
    const events: { event: string; data: Record<string, unknown> }[] = [];
    const turn = await chat.ask(member, {
      question: '这份附件里的报销制度要求是什么？', ragMode: 'off', attachmentIds: [att.id],
    }, {}, event => { events.push(event); }, randomUUID());
    expect(turn.mode).toBe('LOCAL');
    expect(turn.attachments).toHaveLength(1);
    expect(turn.attachments[0]).toMatchObject({ id: att.id, fileName: '报销制度.txt', kind: 'text', url: att.url });
    expect(turn.ragStats.attachments).toBe(1);
    expect(turn.answer).toContain('以下是从您上传的附件中提取的内容摘要');
    expect(turn.answer).toContain('差旅报销需附发票与审批单');
    expect(events.some(e => e.event === 'context' && Array.isArray(e.data.attachments))).toBe(true);

    const history = await chat.history(member, turn.conversationId, 100);
    expect(history.items[0].attachments[0]).toMatchObject({ id: att.id, url: att.url });
    const exported = await chat.exportMarkdown(member, turn.conversationId);
    expect(exported.markdown).toContain('**附件：**');
    expect(exported.markdown).toContain('报销制度.txt');

    // 他人不可引用该附件；不存在的附件被拒绝
    await expect(chat.ask(other, { question: '总结一下附件', attachmentIds: [att.id] }, {}, () => undefined, randomUUID()))
      .rejects.toMatchObject({ status: 404 });
    await expect(chat.ask(member, { question: '总结一下附件', attachmentIds: [randomUUID()] }, {}, () => undefined, randomUUID()))
      .rejects.toMatchObject({ status: 404 });
    // 超过每条消息 6 个附件上限
    await expect(chat.ask(member, {
      question: '总结一下附件', attachmentIds: Array.from({ length: 7 }, () => att.id),
    }, {}, () => undefined, randomUUID())).rejects.toMatchObject({ status: 400 });

    // 编辑重发：保留当前请求引用的附件，清理被截断轮次的旧附件
    const oldAtt = await attachments.upload(member, {
      fileName: '旧附件.txt', buffer: Buffer.from('旧附件内容：差旅住宿标准为每晚五百元。'),
    });
    const first = await chat.ask(member, {
      conversationId: turn.conversationId, question: '第一问', ragMode: 'off', attachmentIds: [oldAtt.id],
    }, {}, () => undefined, randomUUID());
    expect(first.attachments[0].id).toBe(oldAtt.id);
    const edited = await chat.ask(member, {
      conversationId: turn.conversationId, question: '重新提问', ragMode: 'off', editTurnId: turn.id, attachmentIds: [att.id],
    }, {}, () => undefined, randomUUID());
    expect(edited.attachments[0].id).toBe(att.id);
    expect(await db.select().from(schema.aiChatAttachment).where(eq(schema.aiChatAttachment.id, oldAtt.id))).toHaveLength(0);

    // 清空会话：删除关联附件记录与文件
    const row = (await db.select().from(schema.aiChatAttachment).where(eq(schema.aiChatAttachment.id, att.id)))[0];
    expect(row).toBeTruthy();
    const key = row.storageKey;
    expect(await chat.clearConversation(member, turn.conversationId)).toEqual({ ok: true });
    expect(await db.select().from(schema.aiChatAttachment).where(eq(schema.aiChatAttachment.id, att.id))).toHaveLength(0);
    expect(fs.existsSync(path.join(chatFileDir(), key))).toBe(false);
  }, 30000);

  it('删除会话时一并清理附件', async () => {
    const att = await attachments.upload(member, {
      fileName: '会话附件.txt', buffer: Buffer.from('会话附件：采购申请须由部门经理审批。'),
    });
    const turn = await chat.ask(member, { question: '采购审批要求？', ragMode: 'off', attachmentIds: [att.id] }, {}, () => undefined, randomUUID());
    expect(turn.attachments[0].id).toBe(att.id);
    expect(await chat.deleteConversation(member, turn.conversationId)).toEqual({ ok: true });
    expect(await db.select().from(schema.aiChatAttachment).where(eq(schema.aiChatAttachment.id, att.id))).toHaveLength(0);
  });
});

describe('AI 对话附件：模型提示词证据与图片视觉注入', () => {
  it('视觉模型接收图片 data URL，非视觉模型退化为文字说明', async () => {
    const requests: string[] = [];
    const server = createServer(async (req, res) => {
      let body = '';
      for await (const chunk of req) body += chunk;
      const parsedBody = JSON.parse(body) as { stream?: boolean };
      if (parsedBody.stream === false) {
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({
          id: 'chatcmpl-title', object: 'chat.completion', created: 1, model: 'vision-test',
          choices: [{ index: 0, message: { role: 'assistant', content: '附件内容总结' }, finish_reason: 'stop' }],
          usage: { prompt_tokens: 10, completion_tokens: 4, total_tokens: 14 },
        }));
        return;
      }
      requests.push(body);
      res.writeHead(200, { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-cache' });
      const send = (delta: Record<string, unknown>, finish: string | null = null) => res.write(
        `data: ${JSON.stringify({ id: 'chatcmpl-attach', object: 'chat.completion.chunk', created: 1, model: 'vision-test', choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`,
      );
      send({ role: 'assistant', content: '' });
      send({ content: '根据附件(附件1)，报销需附发票与审批单。' });
      send({ content: '' }, 'stop');
      res.write('data: [DONE]\n\n');
      res.end();
    });
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
    const addr = server.address();
    if (!addr || typeof addr === 'string') throw new Error('本机测试服务未启动');
    config.ai = { endpoint: '', key: '', model: '' };
    const visionProvider = await models.create(admin, {
      name: 'vision-model', baseUrl: `http://127.0.0.1:${addr.port}/v1`, model: 'gpt-4o-mini',
      apiKey: 'sk-attach-test', isDefault: true, maxTokens: 512,
    });
    const textAtt = await attachments.upload(admin, {
      fileName: '报销说明.txt', mimeType: 'text/plain', buffer: Buffer.from('报销说明：差旅报销需附发票与审批单。'),
    });
    const pngBuffer = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 9, 9, 9, 9]);
    const imageAtt = await attachments.upload(admin, { fileName: '发票截图.png', mimeType: 'image/png', buffer: pngBuffer });
    try {
      const turn = await chat.ask(admin, {
        question: '请总结附件内容', providerId: visionProvider.id, ragMode: 'off',
        attachmentIds: [textAtt.id, imageAtt.id],
      }, {}, () => undefined, randomUUID());
      expect(turn.mode).toBe('RAG');
      expect(turn.answer).toContain('附件1');
      expect(turn.attachments).toHaveLength(2);
      expect(turn.ragStats.attachments).toBe(2);
      expect(requests).toHaveLength(1);
      const payload = JSON.parse(requests[0]) as { messages: { role: string; content: unknown }[] };
      const system = String(payload.messages.find(m => m.role === 'system')?.content ?? '');
      expect(system).toContain('<user_attachments>');
      expect(system).toContain('报销说明');
      expect(system).toContain('差旅报销需附发票与审批单');
      expect(system).toContain('以图像形式提供');
      expect(system).toContain('(附件N)');
      const lastUser = payload.messages[payload.messages.length - 1];
      expect(lastUser.role).toBe('user');
      expect(Array.isArray(lastUser.content)).toBe(true);
      const parts = lastUser.content as { type: string; text?: string; image_url?: { url?: string }; url?: string }[];
      expect(parts[0]).toMatchObject({ type: 'text', text: '请总结附件内容' });
      expect(parts.some(part => part.type === 'image_url'
        && String(part.image_url?.url ?? part.url ?? '').startsWith('data:image/png;base64,'))).toBe(true);

      const plainProvider = await models.create(admin, {
        name: 'plain-model', baseUrl: `http://127.0.0.1:${addr.port}/v1`, model: 'rag-test',
        apiKey: 'sk-attach-test', isDefault: false, maxTokens: 512,
      });
      const plainTurn = await chat.ask(admin, {
        question: '这张图片写了什么？', providerId: plainProvider.id, ragMode: 'off', attachmentIds: [imageAtt.id],
      }, {}, () => undefined, randomUUID());
      expect(plainTurn.mode).toBe('RAG');
      expect(requests).toHaveLength(2);
      const plainPayload = JSON.parse(requests[1]) as { messages: { role: string; content: unknown }[] };
      const plainSystem = String(plainPayload.messages.find(m => m.role === 'system')?.content ?? '');
      expect(plainSystem).toContain('当前模型不支持视觉输入');
      const plainLast = plainPayload.messages[plainPayload.messages.length - 1];
      expect(plainLast.content).toBe('这张图片写了什么？');
      expect(JSON.stringify(plainPayload)).not.toContain('image_url');

      await models.remove(admin, visionProvider.id);
      await models.remove(admin, plainProvider.id);
    } finally {
      server.closeAllConnections();
      server.close();
    }
    await attachments.remove(admin, textAtt.id);
    await attachments.remove(admin, imageAtt.id);
  }, 30000);
});

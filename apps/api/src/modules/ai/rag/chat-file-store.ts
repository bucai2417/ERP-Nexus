import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';

/** 聊天附件目录：优先 NEXUS_CHAT_FILE_DIR，其次附件目录下的 chat 子目录。 */
export function chatFileDir(): string {
  if (process.env.NEXUS_CHAT_FILE_DIR) return path.resolve(process.env.NEXUS_CHAT_FILE_DIR);
  const uploadRoot = process.env.NEXUS_UPLOAD_DIR || path.resolve(process.cwd(), '.data/uploads');
  return path.join(uploadRoot, 'chat');
}

function resolveKey(key: string): string {
  const root = chatFileDir();
  const target = path.resolve(root, key);
  if (target !== root && !target.startsWith(root + path.sep)) {
    throw new Error('非法的文件存储路径');
  }
  return target;
}

export function saveChatFile(tenantId: string, buffer: Buffer): string {
  const key = `${tenantId}/${randomUUID()}`;
  const target = resolveKey(key);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, buffer, { mode: 0o600 });
  return key;
}

export function readChatFile(key: string): Buffer | null {
  try {
    const target = resolveKey(key);
    if (!fs.existsSync(target)) return null;
    return fs.readFileSync(target);
  } catch {
    return null;
  }
}

export function deleteChatFile(key: string | null | undefined): void {
  if (!key) return;
  try {
    const target = resolveKey(key);
    if (fs.existsSync(target)) fs.unlinkSync(target);
  } catch { /* 删除失败不阻断业务 */ }
}

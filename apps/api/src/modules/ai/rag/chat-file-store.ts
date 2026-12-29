import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { LocalStorageProvider, resolveKey } from '../../../common/file-storage';

/** 聊天附件目录：优先 NEXUS_CHAT_FILE_DIR，其次附件目录下的 chat 子目录。 */
export function chatFileDir(): string {
  if (process.env.NEXUS_CHAT_FILE_DIR) return path.resolve(process.env.NEXUS_CHAT_FILE_DIR);
  const uploadRoot = process.env.NEXUS_UPLOAD_DIR || path.resolve(process.cwd(), '.data/uploads');
  return path.join(uploadRoot, 'chat');
}

function resolveKeyOrThrow(key: string): string {
  return resolveKey(chatFileDir(), key);
}

export function saveChatFile(tenantId: string, buffer: Buffer): string {
  const key = `${tenantId}/${randomUUID()}`;
  new LocalStorageProvider(chatFileDir()).writeAtomic(key, buffer);
  return key;
}

export function readChatFile(key: string): Buffer | null {
  try {
    const target = resolveKeyOrThrow(key);
    if (!fs.existsSync(target)) return null;
    return fs.readFileSync(target);
  } catch {
    return null;
  }
}

export function deleteChatFile(key: string | null | undefined): void {
  if (!key) return;
  try {
    new LocalStorageProvider(chatFileDir()).remove(key);
  } catch { /* 删除失败不阻断业务 */ }
}

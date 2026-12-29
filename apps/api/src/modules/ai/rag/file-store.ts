import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { LocalStorageProvider, resolveKey } from '../../../common/file-storage';

/** 知识库原始文件目录：优先 NEXUS_KB_FILE_DIR，其次附件目录下的 kb 子目录。 */
export function kbFileDir(): string {
  if (process.env.NEXUS_KB_FILE_DIR) return path.resolve(process.env.NEXUS_KB_FILE_DIR);
  const uploadRoot = process.env.NEXUS_UPLOAD_DIR || path.resolve(process.cwd(), '.data/uploads');
  return path.join(uploadRoot, 'kb');
}

function resolveKeyOrThrow(key: string): string {
  return resolveKey(kbFileDir(), key);
}

export function saveKbFile(tenantId: string, buffer: Buffer): string {
  const key = `${tenantId}/${randomUUID()}`;
  new LocalStorageProvider(kbFileDir()).writeAtomic(key, buffer);
  return key;
}

export function readKbFile(key: string): Buffer | null {
  try {
    const target = resolveKeyOrThrow(key);
    if (!fs.existsSync(target)) return null;
    return fs.readFileSync(target);
  } catch {
    return null;
  }
}

export function deleteKbFile(key: string | null | undefined): void {
  if (!key) return;
  try {
    new LocalStorageProvider(kbFileDir()).remove(key);
  } catch { /* 删除失败不阻断业务 */ }
}

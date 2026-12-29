import { createHash, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { createReadStream } from 'node:fs';

export interface StorageProvider {
  resolveKey(key: string): string;
  writeAtomic(key: string, data: Buffer): string;
  readStream(key: string): { stream: ReturnType<typeof createReadStream>; size: number };
  remove(key: string): void;
  exists(key: string): boolean;
}

export function resolveKey(root: string, key: string): string {
  const base = path.resolve(root);
  if (!key || key.includes('\0')) throw new Error('非法的文件存储路径');
  const target = path.resolve(base, key);
  if (target !== base && !target.startsWith(base + path.sep)) {
    throw new Error('非法的文件存储路径');
  }
  return target;
}

export class LocalStorageProvider implements StorageProvider {
  constructor(private readonly root: string) {}

  resolveKey(key: string): string {
    return resolveKey(this.root, key);
  }

  writeAtomic(key: string, data: Buffer): string {
    const target = this.resolveKey(key);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    const temp = `${target}.${randomUUID()}.tmp`;
    try {
      fs.writeFileSync(temp, data, { mode: 0o600 });
      fs.renameSync(temp, target);
    } catch (err) {
      fs.rmSync(temp, { force: true });
      throw err;
    }
    return key;
  }

  readStream(key: string): { stream: ReturnType<typeof createReadStream>; size: number } {
    const target = this.resolveKey(key);
    if (!fs.existsSync(target)) throw new Error('文件不存在');
    return { stream: createReadStream(target), size: fs.statSync(target).size };
  }

  remove(key: string): void {
    try {
      fs.rmSync(this.resolveKey(key), { force: true });
    } catch { /* 删除失败不阻断业务 */ }
  }

  exists(key: string): boolean {
    try {
      return fs.existsSync(this.resolveKey(key));
    } catch {
      return false;
    }
  }
}

export function sha256(data: Buffer): string {
  return createHash('sha256').update(data).digest('hex');
}

const DANGEROUS_SIGNATURES: { mime: string; match: (b: Buffer) => boolean }[] = [
  { mime: 'text/html', match: (b) => /^\s*<!doctype html|^\s*<html|^\s*<script/i.test(b.toString('utf8', 0, 256)) },
  { mime: 'image/svg+xml', match: (b) => /^\s*(<\?xml[^>]*>\s*)?<svg[\s>]/i.test(b.toString('utf8', 0, 256)) },
  { mime: 'application/x-msdownload', match: (b) => b.subarray(0, 2).toString() === 'MZ' },
  { mime: 'application/x-sh', match: (b) => /^#!\s*\/bin\/(ba)?sh/.test(b.toString('utf8', 0, 64)) },
];

const KNOWN_MIMES = new Map<string, string>([
  ['%PDF-', 'application/pdf'],
  ['\x89PNG\r\n\x1a\n', 'image/png'],
  ['\xff\xd8\xff', 'image/jpeg'],
  ['GIF87a', 'image/gif'],
  ['GIF89a', 'image/gif'],
  ['RIFF', 'image/webp'],
  ['PK\x03\x04', 'application/zip'],
]);

/** 魔数嗅探：仅识别已知危险签名与常见文件头，其余返回 null。 */
export function sniffMime(buffer: Buffer): string | null {
  for (const sig of DANGEROUS_SIGNATURES) {
    if (sig.match(buffer)) return sig.mime;
  }
  const head = buffer.subarray(0, 16);
  for (const [prefix, mime] of KNOWN_MIMES) {
    const bytes = Buffer.from(prefix, 'latin1');
    if (head.subarray(0, bytes.length).equals(bytes)) {
      if (mime === 'image/webp') return head.subarray(8, 12).toString() === 'WEBP' ? mime : null;
      return mime;
    }
  }
  return null;
}

const DANGEROUS_MIMES = new Set([
  'text/html', 'image/svg+xml', 'application/xhtml+xml', 'application/javascript', 'text/javascript',
  'application/x-msdownload', 'application/x-msdos-program', 'application/x-sh',
]);

/** 拒绝明确的危险可执行/脚本内容；保留对纯文本附件与既有 Base64 契约的兼容。 */
export function assertSafeUpload(fileName: string, declaredMime: string | undefined, buffer: Buffer): void {
  const sniffed = sniffMime(buffer);
  if (sniffed && DANGEROUS_MIMES.has(sniffed)) {
    throw new Error('禁止上传 HTML/SVG/可执行脚本等危险文件类型');
  }
  const mime = (declaredMime || '').toLowerCase().split(';')[0].trim();
  if (DANGEROUS_MIMES.has(mime) || /\.(html?|svg|xhtml|js|mjs|exe|bat|cmd|sh|ps1)$/i.test(fileName)) {
    throw new Error('禁止上传 HTML/SVG/可执行脚本等危险文件类型');
  }
}

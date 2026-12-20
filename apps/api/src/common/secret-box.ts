import fs from 'node:fs';
import path from 'node:path';
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';

let cachedMaterial: string | null = null;
let cachedKey: Buffer | null = null;

/** 密钥材料：优先 NEXUS_SECRET_KEY 环境变量，其次 NEXUS_SECRET_KEY_FILE 或 .data/secret.key（自动生成）。 */
function keyMaterial(): string {
  if (process.env.NEXUS_SECRET_KEY) return process.env.NEXUS_SECRET_KEY;
  const file = process.env.NEXUS_SECRET_KEY_FILE || path.resolve(process.cwd(), '.data/secret.key');
  if (fs.existsSync(file)) return fs.readFileSync(file, 'utf8').trim();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const material = randomBytes(32).toString('hex');
  fs.writeFileSync(file, material, { mode: 0o600 });
  return material;
}

function key(): Buffer {
  const material = keyMaterial();
  if (cachedKey && cachedMaterial === material) return cachedKey;
  cachedMaterial = material;
  cachedKey = createHash('sha256').update(material).digest();
  return cachedKey;
}

/** AES-256-GCM 加密凭据 JSON（布局：v1.iv.tag.ciphertext，均 base64）。 */
export function encryptSecrets(secrets: Record<string, string>): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key(), iv);
  const data = Buffer.concat([cipher.update(JSON.stringify(secrets), 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return ['v1', iv.toString('base64'), tag.toString('base64'), data.toString('base64')].join('.');
}

export function decryptSecrets(payload: string | null | undefined): Record<string, string> {
  if (!payload) return {};
  const parts = payload.split('.');
  if (parts.length !== 4 || parts[0] !== 'v1') return {};
  try {
    const iv = Buffer.from(parts[1], 'base64');
    const tag = Buffer.from(parts[2], 'base64');
    const data = Buffer.from(parts[3], 'base64');
    const decipher = createDecipheriv('aes-256-gcm', key(), iv);
    decipher.setAuthTag(tag);
    const out = Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8');
    const parsed = JSON.parse(out) as unknown;
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, string>) : {};
  } catch {
    return {};
  }
}

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { afterAll, describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);
const { prepare } = require('../../../scripts/prepare-production.cjs') as {
  prepare: (directory: string) => { created: boolean; files: string[] };
};
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-deployment-'));
afterAll(() => fs.rmSync(root, { recursive: true, force: true }));

describe('生产部署密钥准备', () => {
  it('生成互不相同的密钥与连接地址，重复执行保留旧文件', () => {
    const directory = path.join(root, 'complete');
    const result = prepare(directory);
    expect(result.created).toBe(true);
    expect(result.files).toHaveLength(7);
    const read = (name: string) => fs.readFileSync(path.join(directory, name), 'utf8');
    const appUri = new URL(read('app_database_url'));
    expect(appUri.username).toBe('nexus_app');
    expect(appUri.hostname).toBe('postgres');
    expect(decodeURIComponent(appUri.password)).toBe(read('app_password'));
    const redisUri = new URL(read('redis_url'));
    expect(decodeURIComponent(redisUri.password)).toBe(read('redis_password'));
    const names = ['postgres_password', 'app_password', 'redis_password', 'secret_key', 'initial_admin_password'];
    expect(new Set(names.map(read)).size).toBe(5);
    expect(names.every(name => read(name).length >= 32)).toBe(true);
    const before = result.files.map(read);
    expect(prepare(directory).created).toBe(false);
    expect(result.files.map(read)).toEqual(before);
    if (process.platform !== 'win32') {
      expect(fs.statSync(directory).mode & 0o777).toBe(0o700);
      expect(fs.statSync(path.join(directory, 'secret_key')).mode & 0o777).toBe(0o444);
    }
  });

  it('缺失部分密钥时停止，不覆盖或重新生成剩余密钥', () => {
    const directory = path.join(root, 'partial');
    fs.mkdirSync(directory);
    fs.writeFileSync(path.join(directory, 'postgres_password'), 'existing');
    expect(() => prepare(directory)).toThrow('密钥目录不完整');
    expect(fs.readFileSync(path.join(directory, 'postgres_password'), 'utf8')).toBe('existing');
    expect(fs.readdirSync(directory)).toEqual(['postgres_password']);
  });
});

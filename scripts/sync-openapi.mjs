#!/usr/bin/env node
// 读取仓库根 openapi.json，生成前端 API 路径清单（前端客户端自动同步）
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import openapiTS, { astToString } from 'openapi-typescript';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const specPath = path.join(root, 'openapi.json');
if (!fs.existsSync(specPath)) {
  console.error('[openapi-sync] openapi.json 不存在，请先运行 pnpm openapi:generate');
  process.exit(1);
}
const spec = JSON.parse(fs.readFileSync(specPath, 'utf8'));
const paths = {};
for (const [p, item] of Object.entries(spec.paths ?? {})) {
  paths[p] = Object.keys(item)
    .filter((m) => ['get', 'post', 'put', 'patch', 'delete'].includes(m))
    .map((m) => m.toUpperCase());
}
const outDir = path.join(root, 'apps', 'web', 'src', 'services', 'generated');
fs.mkdirSync(outDir, { recursive: true });
const types = astToString(await openapiTS(pathToFileURL(specPath)));
const generated = path.join(outDir, 'openapi.ts');
fs.writeFileSync(generated + '.tmp', `// 由 pnpm openapi:sync 生成\n${types}`);
fs.renameSync(generated + '.tmp', generated);
const out = `// 自动生成：scripts/sync-openapi.mjs ← openapi.json（请勿手改）
export const API_PATHS = ${JSON.stringify(paths, null, 2)} as const;
export type ApiPath = keyof typeof API_PATHS;
export const OPENAPI_INFO = ${JSON.stringify({ title: spec.info?.title, version: spec.info?.version })} as const;
`;
fs.writeFileSync(path.join(outDir, 'api-paths.ts'), out);
console.log(`[openapi-sync] wrote ${Object.keys(paths).length} paths to apps/web/src/services/generated/api-paths.ts`);

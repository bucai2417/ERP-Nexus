#!/usr/bin/env node
import { createInterface } from 'node:readline';

const baseUrl = (process.env.NEXUS_BASE_URL || 'http://127.0.0.1:3001').replace(/\/$/, '');
const token = process.env.NEXUS_API_TOKEN || '';
const args = process.argv.slice(2);

function usage() {
  console.log(`NEXUS ERP 外部 Agent CLI（MCP Streamable HTTP 客户端）

用法：
  node scripts/nexus-mcp-cli.mjs list
  node scripts/nexus-mcp-cli.mjs call <toolName> [jsonArgs] [confirmKey]
  node scripts/nexus-mcp-cli.mjs config
  printf '{"jsonrpc":"2.0","id":1,"method":"tools/list"}\\n' | node scripts/nexus-mcp-cli.mjs stdio

环境变量：
  NEXUS_API_TOKEN  必填，nxpat_* 账号 API Token
  NEXUS_BASE_URL   默认 http://127.0.0.1:3001
`);
}

async function rpc(method, params = {}, id = 1) {
  if (!token) throw new Error('请设置 NEXUS_API_TOKEN');
  const response = await fetch(`${baseUrl}/api/v1/ai/mcp`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-nexus-csrf': '1',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ jsonrpc: '2.0', id, method, params }),
    signal: AbortSignal.timeout(30_000),
    redirect: 'error',
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}: ${(await response.text()).slice(0, 300)}`);
  return response.json();
}

async function main() {
  const [command, ...rest] = args;
  if (!command || command === '--help' || command === '-h') return usage();
  if (command === 'list') {
    const res = await rpc('tools/list');
    if (res.error) throw new Error(JSON.stringify(res.error));
    console.log(JSON.stringify(res.result.tools, null, 2));
    return;
  }
  if (command === 'call') {
    const [name, rawArgs = '{}', confirmKey] = rest;
    if (!name) throw new Error('缺少工具名称');
    const parsed = JSON.parse(rawArgs);
    if (confirmKey) parsed.confirmKey = confirmKey;
    const res = await rpc('tools/call', { name, arguments: parsed });
    console.log(JSON.stringify(res, null, 2));
    return;
  }
  if (command === 'stdio') {
    const rl = createInterface({ input: process.stdin, crlfDelay: Infinity });
    for await (const line of rl) {
      if (!line.trim()) continue;
      let payload;
      try { payload = JSON.parse(line); } catch { continue; }
      const response = await rpc(payload.method, payload.params ?? {}, payload.id ?? null);
      process.stdout.write(`${JSON.stringify(response)}\n`);
    }
    return;
  }
  throw new Error(`未知命令：${command}`);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exitCode = 1;
});

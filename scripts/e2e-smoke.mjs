#!/usr/bin/env node
// NEXUS ERP 端到端冒烟：对已启动的 API 走真实 HTTP 链路（登录 → 凭证 → 税务 → 资金 → 退出）。
// 用法：NEXUS_ADMIN_PASSWORD=... API_BASE=http://localhost:3100/api/v1 node scripts/e2e-smoke.mjs
const base = (process.env.API_BASE ?? 'http://localhost:3001/api/v1').replace(/\/+$/, '');
const origin = new URL(base).origin;
const loginName = process.env.NEXUS_E2E_USER ?? 'admin';
const password = process.env.NEXUS_ADMIN_PASSWORD ?? '';

if (!password) {
  console.error('[e2e] 缺少 NEXUS_ADMIN_PASSWORD');
  process.exit(1);
}

let cookie = '';
let step = 0;
const TOTAL = 23;

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function pass(name) {
  step += 1;
  console.log(`[e2e] ${step}/${TOTAL} ${name}`);
}

async function call(method, path, body) {
  const headers = {};
  if (body !== undefined) headers['content-type'] = 'application/json';
  if (cookie) headers.cookie = cookie;
  if (method !== 'GET') {
    headers['x-nexus-csrf'] = '1';
    headers.origin = origin;
  }
  const response = await fetch(`${base}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }
  if (method === 'POST' && path === '/auth/login' && response.ok) {
    const raw = typeof response.headers.getSetCookie === 'function'
      ? response.headers.getSetCookie()
      : [response.headers.get('set-cookie')].filter(Boolean);
    cookie = raw.filter(Boolean).map((value) => value.split(';')[0]).join('; ');
  }
  if (!response.ok) {
    throw new Error(`${method} ${path} -> HTTP ${response.status}: ${String(text).slice(0, 500)}`);
  }
  return data;
}

async function main() {
  const health = await call('GET', '/health');
  assert(health?.status === 'ok', '健康检查未返回 ok');
  pass('健康检查');

  await call('POST', '/auth/login', { loginName, password });
  assert(cookie.includes('nx_sid='), '登录未返回 nx_sid Cookie');
  pass('登录');

  const me = await call('GET', '/auth/me');
  assert(me?.user?.loginName === loginName, '/auth/me 未返回当前登录用户');
  pass('读取当前用户');

  const accounts = await call('GET', '/finance/accounts');
  assert(Array.isArray(accounts), '科目列表不是数组');
  const cash = accounts.find((item) => item.accountCode === '1002');
  const revenue = accounts.find((item) => item.accountCode === '6001');
  assert(cash && revenue, '缺少默认科目 1002 / 6001');
  pass('读取会计科目');

  const periods = await call('GET', '/finance/periods?year=2026');
  assert(periods && Array.isArray(periods.items ?? periods), '会计期间列表格式异常');
  pass('读取会计期间');

  const suffix = Date.now().toString(36).toUpperCase().slice(-6);
  const entry = await call('POST', '/finance/journal-entries', {
    voucherDate: '2026-12-20',
    description: `E2E 冒烟凭证 ${suffix}`,
    lines: [
      { accountId: cash.id, debit: '1.23' },
      { accountId: revenue.id, credit: '1.23' },
    ],
  });
  assert(entry?.id && entry?.status === 'DRAFT', '新建手工凭证应返回 DRAFT');
  pass('新建手工凭证');

  const listed = await call('GET', '/finance/journal-entries?page=1&size=20');
  const rows = Array.isArray(listed) ? listed : listed?.items ?? [];
  assert(rows.some((item) => item.id === entry.id), '凭证列表未包含新建凭证');
  pass('凭证列表可见');

  const summary = await call('GET', '/finance/currency-summary?period=2026-12');
  assert(summary && Array.isArray(summary.items), '币种汇总格式异常');
  pass('币种汇总');

  const taxCode = await call('POST', '/tax/codes', {
    code: `E2E${suffix}`.slice(0, 30),
    name: 'E2E 冒烟税码',
    rate: '0.13',
    effectiveFrom: '2026-01-01',
  });
  assert(taxCode?.id, '新建税码失败');
  const taxCodes = await call('GET', '/tax/codes');
  assert(Array.isArray(taxCodes) && taxCodes.some((item) => item.id === taxCode.id), '税码列表未包含新建税码');
  pass('税码创建与列表');

  const fundPlan = await call('POST', '/funds/fund-plans', {
    period: '2026-12',
    category: 'INFLOW',
    description: `E2E 冒烟资金计划 ${suffix}`,
    plannedAmount: '100.00',
  });
  assert(fundPlan?.id, '新建资金计划失败');
  const fundPlans = await call('GET', '/funds/fund-plans?period=2026-12');
  assert(Array.isArray(fundPlans) && fundPlans.some((item) => item.id === fundPlan.id), '资金计划列表未包含新建计划');
  pass('资金计划创建与列表');

  const forecast = await call('GET', '/funds/cash-forecast?from=2026-12&months=1');
  assert(forecast && Array.isArray(forecast.items), '现金流预测格式异常');
  pass('现金流预测');

  const capabilities = await call('GET', '/ai/capabilities');
  assert(capabilities && typeof capabilities === 'object', 'AI 能力清单格式异常');
  pass('AI 能力清单');

  const tools = await call('GET', '/ai/tools');
  assert(tools && (Array.isArray(tools) || Array.isArray(tools.items)), 'AI 工具目录格式异常');
  pass('AI 契约驱动工具目录');

  const doc = await call('POST', '/ai/knowledge', {
    title: `E2E 冒烟知识 ${suffix}`,
    category: 'POLICY',
    content: 'NEXUS ERP 端到端冒烟知识条目：测试知识库分块与关键词检索能力。',
    enabled: true,
  });
  assert(doc?.id, '新建知识库文档失败');
  const hits = await call('GET', '/ai/knowledge/search?q=知识库分块&limit=5');
  assert(Array.isArray(hits) && hits.some((item) => item.docId === doc.id), '知识库检索未命中新建文档');
  pass('AI 知识库创建与检索');
  await call('DELETE', `/ai/knowledge/${doc.id}`);
  pass('AI 知识库文档删除');

  const outboxSubs = await call('GET', '/platform/outbox/subscriptions');
  assert(outboxSubs && Array.isArray(outboxSubs.items), 'Outbox 订阅列表格式异常');
  pass('Outbox 订阅管理');

  const outboxDeliveries = await call('GET', '/platform/outbox/deliveries');
  assert(outboxDeliveries && Array.isArray(outboxDeliveries.items), 'Outbox 投递记录格式异常');
  pass('Outbox 投递记录');

  const reportOrders = await call('GET', '/reports/orders');
  assert(reportOrders && typeof reportOrders === 'object', '订单报表格式异常');
  pass('订单报表');

  const jobs = await call('GET', '/scheduler/jobs');
  assert(jobs && (Array.isArray(jobs) || Array.isArray(jobs.items)), '调度任务列表格式异常');
  pass('作业调度列表');

  const audit = await call('GET', '/audit/events?page=1&size=10');
  assert(audit && (Array.isArray(audit) || Array.isArray(audit.items)), '审计事件列表格式异常');
  pass('审计事件列表');

  const approvals = await call('GET', '/workflow/tasks/my?page=1&size=10');
  assert(approvals && (Array.isArray(approvals) || Array.isArray(approvals.items)), '审批列表格式异常');
  pass('审批工作流列表');

  await call('DELETE', `/finance/journal-entries/${entry.id}`);
  pass('删除草稿凭证');

  await call('POST', '/auth/logout', {});
  cookie = '';
  pass('退出登录');

  console.log(`[e2e] PASS ${step}/${TOTAL}`);
}

main().catch((error) => {
  console.error(`[e2e] FAIL at step ${step + 1}: ${error?.message ?? error}`);
  process.exit(1);
});

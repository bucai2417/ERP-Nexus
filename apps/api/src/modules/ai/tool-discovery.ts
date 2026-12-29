import { z } from 'zod';
import type { OpenAPIObject, OperationObject, ParameterObject, SchemaObject } from '@nestjs/swagger';
import { scrub } from './agent-model';
import type { ToolPolicy, ToolRisk, ToolSpec, ToolContext } from './tool-spec';

interface AgentExtension {
  summary?: string;
  risk?: ToolRisk;
  expose?: 'auto' | 'explicit' | 'deny';
  tags?: string[];
  requiresConfirm?: boolean;
  maxRows?: number;
  requiredPermissions?: string[];
  requiredAnyPermissions?: string[];
}

const DENIED_PATH = /\/payment|fund|journal|voucher|period|closing|reopen|reverse|\/post|export|backup|secret|token|sso|audit|password|reset|import|batch|approve|reject|submit|cancel|sql|config|\/download|\/render/i;
const DENIED_TAGS = new Set(['ai', 'auth', 'health', 'system', 'backup', 'data', 'integrations', 'platform', 'scheduler', 'custom-fields']);
const SENSITIVE_FIELD = /secret|password|api[_ -]?key|token|hash/i;
const TAG_LABELS: Record<string, string> = {
  sales: '销售', purchase: '采购', inventory: '库存', reports: '经营报表', finance: '财务',
  expense: '费用', masterdata: '主数据', workflow: '审批', organization: '组织', identity: '用户',
  crm: '客户关系', manufacturing: '制造', hr: '人力资源', retail: '零售', ecommerce: '电商',
  project: '项目', quality: '质检', asset: '资产', contract: '合同', budget: '预算',
};

function toolSchema(
  path: string, parameters: ParameterObject[],
): { schema: z.ZodObject<Record<string, z.ZodTypeAny>>; pathParams: string[] } | null {
  const pathParams = [...path.matchAll(/\{([^}]+)\}/g)].map(match => match[1]);
  if (pathParams.length > 4) return null;
  const shape: Record<string, z.ZodTypeAny> = {};
  for (const name of pathParams) {
    if (SENSITIVE_FIELD.test(name)) return null;
    const param = parameters.find(p => 'in' in p && p.in === 'path' && p.name === name);
    if (!param) return null;
    const schema = (param.schema ?? {}) as SchemaObject;
    if (schema.type === 'string') {
      if (schema.format === 'uuid') shape[name] = z.string().uuid();
      else if (Array.isArray(schema.enum) && schema.enum.length && schema.enum.every(v => typeof v === 'string')) {
        shape[name] = z.enum(schema.enum as [string, ...string[]]);
      } else shape[name] = z.string().trim().min(1).max(200);
    } else if (schema.type === 'integer' || schema.type === 'number') {
      shape[name] = z.coerce.number().int().min(0).max(1000000000);
    } else return null;
  }
  const queries = parameters.filter(p => 'in' in p && p.in === 'query');
  if (queries.length > 6) return null;
  for (const param of queries) {
    if (SENSITIVE_FIELD.test(param.name) || pathParams.includes(param.name)) return null;
    const schema = (param.schema ?? {}) as SchemaObject;
    if (schema.type === 'string') shape[param.name] = z.string().trim().max(param.name === 'keyword' ? 100 : 80).optional();
    else if (schema.type === 'integer' || schema.type === 'number') {
      const max = param.name === 'size' ? 20 : param.name === 'page' ? 5 : 100000;
      shape[param.name] = z.coerce.number().int().min(0).max(max).optional();
    } else if (schema.type === 'boolean') shape[param.name] = z.enum(['true', 'false']).optional();
    else return null;
  }
  return { schema: z.object(shape).strict(), pathParams };
}

function hasSensitiveResponse(op: OperationObject): boolean {
  const success = Object.entries(op.responses ?? {}).find(([code]) => code.startsWith('2'));
  const text = JSON.stringify(success?.[1] ?? {});
  return SENSITIVE_FIELD.test(text);
}

function describeTool(tag: string, path: string, summary?: string) {
  if (summary) return scrub(summary).slice(0, 200);
  const label = TAG_LABELS[tag] ?? tag;
  const parts = path.split('/').filter(Boolean).slice(1).map(part => part.replace(/^\{|\}$/g, ''));
  return `查询${label}数据（${parts.join(' / ') || '列表'}），仅返回只读结果。`;
}

export function discoverOpenApiTools(
  document: OpenAPIObject,
  policy: ToolPolicy = {},
): ToolSpec[] {
  const specs: ToolSpec[] = [];
  for (const [path, item] of Object.entries(document.paths)) {
    const op = item.get;
    if (!op || !op.security?.length) continue;
    const ext = ((op as unknown as Record<string, unknown>)['x-nexus-agent'] ?? {}) as AgentExtension;
    if (ext.expose === 'deny' || ext.risk && ext.risk !== 'safe') continue;
    if (DENIED_PATH.test(path)) continue;
    const tags = ext.tags ?? op.tags ?? [];
    if (tags.some(tag => DENIED_TAGS.has(tag))) continue;
    if (hasSensitiveResponse(op)) continue;
    const built = toolSchema(path, (op.parameters ?? []) as ParameterObject[]);
    if (!built) continue;
    const { schema: argsSchema, pathParams } = built;
    const tag = tags[0] ?? 'data';
    const name = `get_${tag}_${path.replace(/^\/api\/v1\//, '').replace(/[^a-zA-Z0-9]+/g, '_').replace(/^_|_$/g, '').toLowerCase()}`;
    const maxRows = ext.maxRows ?? 20;
    specs.push({
      name,
      title: ext.summary || describeTool(tag, path),
      description: describeTool(tag, path, ext.summary),
      argsSchema,
      requiredPermissions: ext.requiredPermissions ?? [],
      requiredAnyPermissions: ext.requiredAnyPermissions ?? [],
      risk: 'safe',
      tags,
      source: 'openapi',
      needsConfirm: ext.requiresConfirm ?? false,
      timeoutMs: 8000,
      maxRows,
      href: path,
      endpoint: path,
      handler: async (ctx, args) => {
        const query: Record<string, unknown> = { ...args };
        let endpoint = path;
        for (const name of pathParams) {
          const value = query[name];
          delete query[name];
          endpoint = endpoint.replace(`{${name}}`, encodeURIComponent(String(value)));
        }
        query.size = Math.min(Number(query.size ?? maxRows), maxRows);
        if (!ctx.transport) throw new Error('工具传输通道未配置');
        const headers: Record<string, string> = { 'x-nexus-locale': ctx.locale ?? 'zh-CN' };
        if (ctx.bearerToken) headers.authorization = `Bearer ${ctx.bearerToken}`;
        else headers.cookie = ctx.cookie ?? '';
        const response = await ctx.transport.get(endpoint, query, headers);
        if (response.status === 401 || response.status === 403) throw new Error(`查询接口拒绝访问（HTTP ${response.status}）`);
        if (response.status >= 400) throw new Error(`查询接口返回 HTTP ${response.status}`);
        const trimmed = Array.isArray((response.body as { items?: unknown })?.items)
          ? { ...(response.body as Record<string, unknown>), items: (response.body as { items: unknown[] }).items.slice(0, maxRows) }
          : response.body;
        return `<untrusted_data>\n${scrub(JSON.stringify(trimmed)).slice(0, 8192)}\n</untrusted_data>`;
      },
    });
  }
  return specs;
}

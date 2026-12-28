import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { ChatOpenAI } from '@langchain/openai';
import { HumanMessage, SystemMessage, ToolMessage, type BaseMessage } from '@langchain/core/messages';
import type { AgentMetric, AgentTool } from '@nexus/shared';
import { config } from '../../config';
import { t } from '../../common/i18n';
import { assertSafeEndpoint } from './endpoint-policy';
import { MODEL_TIMEOUTS } from './model-errors';

export type ReadTool = Exclude<AgentTool, 'draft'>;
const descriptions: Record<ReadTool, string> = {
  tasks: '当前用户的待办和申请数', sales: '销售订单状态及有效订单未税金额', purchase: '采购订单状态及有效订单未税金额',
  stock: '分单位可用库存和缺货组合数', catalog: '客户供应商物料统计', forecast: '用前三个月的销售额预测当月',
  briefing: '本月与上月的销售采购金额环比、审批中订单与待办数', risks: '预警中心实时计算的经营风险列表', knowledge: '查询本地操作指南',
};

/** 仅脱敏真正的密钥/邮箱/手机号/UUID，避免把日期、订单号、金额等正常业务数据误伤。 */
export function scrub(text: string) {
  return text
    .replace(/(?:bearer\s+[A-Za-z0-9._~+/=-]{8,}|sk-[A-Za-z0-9_-]{16,})/gi, t('ai.scrub.redacted'))
    .replace(/(?:密码|密钥|令牌)\s*(?:[:：=]|为|是)\s*[^\s，。；]{3,}|(?:password|passwd|secret|api[_ -]?key|token)s?\s*[:：=]\s*[^\s，。；]{3,}/gi, t('ai.scrub.redacted'))
    .replace(/[\w.+-]+@[\w.-]+\.[A-Za-z]+/g, t('ai.scrub.email'))
    .replace(/(?<!\d)1[3-9]\d(?:[\s-]?\d{4}){2}(?!\d)/g, t('ai.scrub.phone'))
    .replace(/[A-Fa-f\d]{8}-(?:[A-Fa-f\d]{4}-){3}[A-Fa-f\d]{12}/g, t('ai.scrub.id'));
}

export function localPlan(question: string, prior: ReadTool[] = []): ReadTool[] {
  if (/怎么|如何|操作指南|流程说明|帮助|how to|how do|guide|help/i.test(question)) return ['knowledge'];
  if (/简报|经营概览|经营分析|经营情况|这个月怎么样|briefing|overview|business summary|how is this month/i.test(question)) return ['briefing', 'risks', 'stock', 'tasks'];
  const names: ReadTool[] = [];
  if (/待办|审批|申请|任务|todo|task|approval|request/i.test(question)) names.push('tasks');
  if (/风险|预警|异常|隐患|risk|alert|warning|anomaly/i.test(question)) names.push('risks');
  if (/预测|预估|forecast|predict/i.test(question)) names.push('forecast');
  else if (/销售|销单|营收|销售额|收入|sales|revenue|income/i.test(question)) names.push('sales');
  if (/采购|进货|purchase|procure/i.test(question)) names.push('purchase');
  if (/库存|可用量|出库|入库|仓库|缺货|stock|inventory|available|warehouse|out of stock/i.test(question)) names.push('stock');
  if (/主数据|客户|供应商|物料|master data|customer|supplier|material/i.test(question) && !names.length) names.push('catalog');
  if (!names.length && prior.length && /刚才|再查|上月|本月|上个月|继续|再看|刷新|again|last month|this month|continue|more|refresh/i.test(question)) return prior;
  return names.length ? names : ['knowledge'];
}

@Injectable()
export class AgentModel {
  available() {
    const { endpoint, model, key } = config.ai;
    return Boolean(endpoint && model && key && assertSafeEndpoint(endpoint));
  }

  async run(question: string, prior: ReadTool[], tools: ReadTool[], read: (name: ReadTool) => Promise<AgentMetric>) {
    if (!this.available()) throw new ServiceUnavailableException(t('ai.answer.modelNotConfigured'));
    const model = new ChatOpenAI({
      apiKey: config.ai.key, model: config.ai.model, temperature: 0, maxTokens: 600, maxRetries: 0, timeout: MODEL_TIMEOUTS.legacyAgentMs,
      configuration: { baseURL: config.ai.endpoint },
    });
    const bound = model.bindTools(tools.map(name => ({ type: 'function' as const, function: {
      name, description: descriptions[name], parameters: { type: 'object', properties: {}, additionalProperties: false },
    } })));
    const messages: BaseMessage[] = [
      new SystemMessage(t('ai.model.system', { lang: t('ai.model.lang') })),
      new HumanMessage(t('ai.model.prior', { prior: prior.join('、') || t('ai.model.priorNone'), question: scrub(question) })),
    ];
    const used = new Map<string, AgentMetric>();
    const budget = AbortSignal.timeout(MODEL_TIMEOUTS.legacyAgentBudgetMs);
    for (let round = 0; round < 3; round++) {
      const result = await bound.invoke(messages, { signal: budget });
      if (result.invalid_tool_calls?.length) throw new Error('无效工具参数');
      const calls = result.tool_calls ?? [];
      if (!calls.length) {
        if (!used.size || typeof result.content !== 'string' || !result.content.trim()) throw new Error('缺少指标依据');
        return scrub(result.content.trim()).slice(0, 1600);
      }
      if (round === 2 || calls.length > 5) throw new Error('超过工具调用预算');
      messages.push(result);
      for (const call of calls) {
        const name = tools.find(t => t === call.name);
        if (!name || !call.id || Object.keys(call.args).length || used.has(name)) throw new Error('非授权或重复工具');
        const metric = await read(name);
        used.set(name, metric);
        const rows = metric.rows.map(r => ({ label: name === 'stock' && r.label.length <= 20 && !/^[a-zA-Z]{1,8}$/.test(r.label) ? t('ai.model.unitGroup') : r.label, value: r.value }));
        messages.push(new ToolMessage({ tool_call_id: call.id, content: JSON.stringify({ rows, note: metric.note }) }));
      }
    }
    throw new Error('超出轮次');
  }
}

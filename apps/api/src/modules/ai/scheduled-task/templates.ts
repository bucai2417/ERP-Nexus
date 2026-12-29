import type { AiTaskScheduleConfig, AiWorkflowTemplateId } from '@nexus/shared';

export interface AiWorkflowTemplate {
  id: AiWorkflowTemplateId;
  name: string;
  description: string;
  question: string;
  scheduleConfig: AiTaskScheduleConfig;
  createTodoOnSuccess: boolean;
  emitEventOnSuccess: boolean;
  requiredPermissions: string[];
}

export const AI_WORKFLOW_TEMPLATES: AiWorkflowTemplate[] = [
  {
    id: 'DAILY_SALES_BRIEFING',
    name: '每日销售经营简报',
    description: '每天上午汇总昨日销售额、订单量与异常风险，完成后生成待办提醒',
    question: '汇总昨日销售额、订单数量、回款情况与异常预警，按条目列出需跟进事项',
    scheduleConfig: { kind: 'DAILY', timeOfDay: '09:00', timeZoneOffsetMinutes: 480 },
    createTodoOnSuccess: true,
    emitEventOnSuccess: false,
    requiredPermissions: [],
  },
  {
    id: 'LOW_STOCK_REPLENISH',
    name: '库存与补货建议巡检',
    description: '每隔 4 小时检查低库存物料并给出补货建议，完成后生成待办提醒',
    question: '检查库存低于再订货点的物料，列出仓库、物料编码、可用量与建议补货数量',
    scheduleConfig: { kind: 'INTERVAL', intervalSeconds: 14400 },
    createTodoOnSuccess: true,
    emitEventOnSuccess: false,
    requiredPermissions: [],
  },
  {
    id: 'ORDER_TO_INVOICE',
    name: '待开票订单核对',
    description: '每天下午核对已批准未开票的订单，生成待办提醒',
    question: '列出已批准但尚未开票的销售与采购订单，包含单号、客户或供应商、金额与业务日期',
    scheduleConfig: { kind: 'DAILY', timeOfDay: '16:00', timeZoneOffsetMinutes: 480 },
    createTodoOnSuccess: true,
    emitEventOnSuccess: false,
    requiredPermissions: [],
  },
  {
    id: 'EXCEPTION_RISK_REVIEW',
    name: '经营异常与风险复核',
    description: '每周一上午汇总逾期应收、审批超时与经营风险，完成后生成待办提醒',
    question: '汇总当前逾期应收、超时审批任务、库存异常与经营风险，并给出优先处理顺序',
    scheduleConfig: { kind: 'WEEKLY', timeOfDay: '09:30', daysOfWeek: [1], timeZoneOffsetMinutes: 480 },
    createTodoOnSuccess: true,
    emitEventOnSuccess: false,
    requiredPermissions: [],
  },
];

export function templateOf(id: AiWorkflowTemplateId): AiWorkflowTemplate {
  return AI_WORKFLOW_TEMPLATES.find(x => x.id === id)!;
}

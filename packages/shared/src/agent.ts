import { z } from 'zod';

export const agentQuestionSchema = z.object({
  conversationId: z.string().uuid().optional(),
  question: z.string().trim().min(1).max(1000),
  useModel: z.boolean().default(false),
}).strict();
export type AgentQuestion = z.infer<typeof agentQuestionSchema>;

export const agentTools = ['tasks', 'sales', 'purchase', 'stock', 'catalog', 'forecast', 'briefing', 'risks', 'knowledge', 'draft'] as const;
export type AgentTool = typeof agentTools[number];
export interface AgentMetric {
  tool: AgentTool;
  label: string;
  source: string;
  href: string;
  rows: { label: string; value: string }[];
  note: string;
}
export interface AgentDraft {
  type: 'sales' | 'purchase';
  partyId: string;
  partyName: string;
  partyCode: string;
  materialId: string;
  materialName: string;
  materialCode: string;
  unit: string;
  quantity: string;
  unitPrice: string;
  priceSource: 'standard' | 'manual';
  taxRate: string;
  amount: string;
  tax: string;
  currency: string;
  businessDate: string;
  legalEntityId: string | null;
}
export interface AgentProposal {
  id: string;
  draft: AgentDraft;
  status: 'PENDING' | 'CANCELLED' | 'CONFIRMED' | 'EXPIRED';
  expiresAt: string;
  documentNo: string | null;
}
export interface AgentTurn {
  id: string;
  conversationId: string;
  question: string;
  answer: string;
  createdAt: string;
  mode: string;
  metrics: AgentMetric[];
  proposal: AgentProposal | null;
}
export interface AgentConversation { id: string; title: string; updatedAt: string }
export interface AgentCapabilities { modelAvailable: boolean; tools: AgentTool[]; canConfirm: boolean }

export const workflowBatchActionSchema = z.object({
  taskIds: z.array(z.string().uuid()).min(1, '请选择至少一条任务').max(50, '单次最多处理 50 条'),
  comment: z.string().trim().max(500).optional(),
}).strict();
export type WorkflowBatchActionInput = z.infer<typeof workflowBatchActionSchema>;
export interface WorkflowBatchItem {
  taskId: string;
  ok: boolean;
  businessNo: string | null;
  message: string | null;
}

export type BriefingSeverity = 'CRITICAL' | 'WARNING' | 'INFO';
export interface BriefingPoint {
  severity: BriefingSeverity;
  title: string;
  detail: string;
  link: string;
}
export interface BriefingMetric {
  label: string;
  current: string;
  previous: string | null;
  changeRate: string | null;
  unit: string;
}
export interface BusinessBriefing {
  generatedAt: string;
  period: string;
  metrics: BriefingMetric[];
  highlights: BriefingPoint[];
  risks: BriefingPoint[];
  todos: BriefingPoint[];
  summary: string;
}
export interface OrderMetric {
  count: number;
  drafts: number;
  pending: number;
  approved: number;
  amounts: { month: string; currency: string; total: string }[];
  month: string;
}

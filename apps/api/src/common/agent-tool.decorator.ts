import { SetMetadata } from '@nestjs/common';

export interface AgentToolMeta {
  summary?: string;
  risk?: 'safe' | 'write' | 'danger';
  expose?: 'auto' | 'explicit' | 'deny';
  tags?: string[];
  requiresConfirm?: boolean;
  maxRows?: number;
}

export const AGENT_TOOL_META = 'nexusAgentTool';
export const AgentTool = (meta: AgentToolMeta = {}) => SetMetadata(AGENT_TOOL_META, meta);

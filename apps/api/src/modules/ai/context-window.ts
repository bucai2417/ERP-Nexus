import { AIMessage, ToolMessage, type BaseMessage } from '@langchain/core/messages';

function estimateTokens(messages: BaseMessage[]): number {
  return Math.ceil(messages.reduce((sum, m) => sum + JSON.stringify(m.content).length, 0) / 3);
}

export function compactMessages(messages: BaseMessage[], windowTokens = 6000): BaseMessage[] {
  if (estimateTokens(messages) <= windowTokens) return messages;
  const result: BaseMessage[] = [];
  for (const message of messages) {
    if (message instanceof ToolMessage && typeof message.content === 'string' && message.content.length > 1200) {
      result.push(new ToolMessage({ tool_call_id: message.tool_call_id, content: message.content.slice(0, 1200) + '…[已截断]' }));
    } else if (message instanceof AIMessage && Array.isArray(message.content) && message.content.length > 4) {
      result.push(new AIMessage({ content: '[历史工具调用结果已压缩]', tool_calls: message.tool_calls }));
    } else {
      result.push(message);
    }
  }
  return result;
}

import { AIMessage, ToolMessage, type BaseMessage } from '@langchain/core/messages';

const MAX_TOOL_CHARS = 2400;
const OLD_TOOL_CHARS = 900;
const MIN_TOOL_CHARS = 300;

function estimateTokens(messages: BaseMessage[]): number {
  return Math.ceil(messages.reduce((sum, m) => sum + JSON.stringify(m.content).length, 0) / 3);
}

function truncateToolMessage(message: ToolMessage, limit: number): ToolMessage {
  if (typeof message.content !== 'string' || message.content.length <= limit) return message;
  return new ToolMessage({
    tool_call_id: message.tool_call_id,
    content: message.content.slice(0, limit) + '…[已截断]',
  });
}

export function compactMessages(messages: BaseMessage[], windowTokens = 6000): BaseMessage[] {
  let result = messages.map(message =>
    message instanceof ToolMessage ? truncateToolMessage(message, MAX_TOOL_CHARS) : message);
  if (estimateTokens(result) <= windowTokens) return result;
  const lastToolIndex = result.reduce((last, message, index) => (message instanceof ToolMessage ? index : last), -1);
  result = result.map((message, index) => {
    if (message instanceof ToolMessage && index !== lastToolIndex) return truncateToolMessage(message, OLD_TOOL_CHARS);
    if (message instanceof AIMessage && Array.isArray(message.content) && message.content.length > 4) {
      return new AIMessage({ content: '[历史工具调用结果已压缩]', tool_calls: message.tool_calls });
    }
    return message;
  });
  if (estimateTokens(result) <= windowTokens) return result;
  return result.map(message => (message instanceof ToolMessage ? truncateToolMessage(message, MIN_TOOL_CHARS) : message));
}

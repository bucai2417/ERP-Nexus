import { HumanMessage, type BaseMessage } from '@langchain/core/messages';
import { load } from '@langchain/core/load';
import { scrub } from './agent-model';

/** 将 JSONB 中序列化的 LangChain 消息还原为消息实例，保证工具调用配对与恢复逻辑可用。 */
export async function reviveMessages(raw: unknown[]): Promise<BaseMessage[]> {
  return Promise.all((raw ?? []).map(async (item) => {
    if (item && typeof item === 'object' && typeof (item as { _getType?: unknown })._getType === 'function') {
      return item as BaseMessage;
    }
    if (item && typeof item === 'object' && 'lc' in item) {
      return await load(JSON.stringify(item)) as BaseMessage;
    }
    return item as BaseMessage;
  }));
}

/** 从挂起时的历史消息恢复原始提问，避免确认恢复后的轮次丢失原问题文本。 */
export function recoveryQuestion(messages: BaseMessage[]): string | null {
  for (const message of messages) {
    if (!(message instanceof HumanMessage)) continue;
    const text = typeof message.content === 'string' ? message.content : '';
    const match = text.match(/<untrusted_data>\s*([\s\S]*?)\s*<\/untrusted_data>/);
    const question = scrub(match ? match[1] : text).trim();
    if (question) return question.slice(0, 500);
  }
  return null;
}

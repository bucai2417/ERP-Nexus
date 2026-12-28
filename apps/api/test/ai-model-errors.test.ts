import { describe, expect, it } from 'vitest';
import { MODEL_TIMEOUTS, describeModelFailure } from '../src/modules/ai/model-errors';

describe('模型调用错误映射与超时预算', () => {
  it('超时、网络、限流与上游错误可重试并给出本地化说明', () => {
    const timeout = describeModelFailure(Object.assign(new Error('The operation was aborted due to timeout'), { name: 'TimeoutError' }), MODEL_TIMEOUTS.testMs);
    expect(timeout).toMatchObject({ code: 'TIMEOUT', retryable: true });
    expect(timeout.message).toContain('45');
    expect(describeModelFailure(new Error('Request timed out.'))).toMatchObject({ code: 'TIMEOUT', retryable: true });
    expect(describeModelFailure(new TypeError('fetch failed'))).toMatchObject({ code: 'NETWORK', retryable: true });
    expect(describeModelFailure(Object.assign(new Error('Too Many Requests'), { status: 429 }))).toMatchObject({ code: 'RATE_LIMIT', retryable: true });
    expect(describeModelFailure(Object.assign(new Error('Bad Gateway'), { status: 502 }))).toMatchObject({ code: 'UPSTREAM', retryable: true });
    expect(describeModelFailure(Object.assign(new Error('Service Unavailable'), { getStatus: () => 503 }))).toMatchObject({ code: 'UPSTREAM', retryable: true });
  });

  it('鉴权、模型不存在、参数错误与业务中文错误不自动重试', () => {
    expect(describeModelFailure(Object.assign(new Error('Unauthorized'), { status: 401 }))).toMatchObject({ code: 'AUTH', retryable: false });
    expect(describeModelFailure(Object.assign(new Error('Forbidden'), { status: 403 }))).toMatchObject({ code: 'AUTH', retryable: false });
    expect(describeModelFailure(Object.assign(new Error('Not Found'), { status: 404 }))).toMatchObject({ code: 'MODEL_NOT_FOUND', retryable: false });
    expect(describeModelFailure(Object.assign(new Error('Bad Request'), { status: 400 }))).toMatchObject({ code: 'BAD_REQUEST', retryable: false });
    expect(describeModelFailure(new Error('今日 AI 用量已达上限（200000 tokens）'))).toMatchObject({ code: 'UNKNOWN', retryable: false });
    expect(describeModelFailure(new Error('今日 AI 用量已达上限（200000 tokens）')).message).toContain('今日 AI 用量已达上限');
    expect(describeModelFailure(new Error('something odd'))).toMatchObject({ code: 'UNKNOWN', retryable: false });
  });

  it('超时预算覆盖慢速上游且聊天预算大于单次超时', () => {
    expect(MODEL_TIMEOUTS.testMs).toBeGreaterThanOrEqual(30000);
    expect(MODEL_TIMEOUTS.discoverMs).toBeGreaterThanOrEqual(30000);
    expect(MODEL_TIMEOUTS.agentMs).toBeGreaterThanOrEqual(60000);
    expect(MODEL_TIMEOUTS.chatBudgetMs).toBeGreaterThan(MODEL_TIMEOUTS.chatMs);
    expect(MODEL_TIMEOUTS.agentBudgetMs).toBeGreaterThan(MODEL_TIMEOUTS.agentMs);
  });
});

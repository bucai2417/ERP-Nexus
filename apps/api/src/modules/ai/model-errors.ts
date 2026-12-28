import { t } from '../../common/i18n';

/** 统一的模型调用超时预算。上游中转站或推理模型响应较慢，旧 8s/15s 过短会误报超时。 */
export const MODEL_TIMEOUTS = {
  testMs: 45000,
  discoverMs: 30000,
  chatMs: 120000,
  chatBudgetMs: 180000,
  agentMs: 60000,
  agentBudgetMs: 120000,
  legacyAgentMs: 60000,
  legacyAgentBudgetMs: 90000,
  summaryMs: 30000,
  embeddingMs: 60000,
} as const;

export type ModelErrorCode =
  | 'TIMEOUT'
  | 'NETWORK'
  | 'AUTH'
  | 'RATE_LIMIT'
  | 'MODEL_NOT_FOUND'
  | 'BAD_REQUEST'
  | 'UPSTREAM'
  | 'UNKNOWN';

export interface ModelFailure {
  code: ModelErrorCode;
  message: string;
  retryable: boolean;
}

function errorStatus(error: unknown): number | null {
  if (!error || typeof error !== 'object') return null;
  const e = error as Record<string, unknown> & { getStatus?: () => number };
  if (typeof e.status === 'number') return e.status;
  if (typeof e.statusCode === 'number') return e.statusCode;
  if (typeof e.getStatus === 'function') {
    try {
      const status = e.getStatus();
      return typeof status === 'number' ? status : null;
    } catch {
      return null;
    }
  }
  const response = e.response as { status?: unknown } | undefined;
  return response && typeof response.status === 'number' ? response.status : null;
}

/**
 * 把模型/网络异常转成可读的本地化消息与可重试标记。
 * 超时、网络、限流、上游 5xx 可重试；鉴权、模型不存在、参数错误与业务中文错误不重试。
 */
export function describeModelFailure(error: unknown, timeoutMs?: number): ModelFailure {
  const name = error instanceof Error ? error.name : '';
  const raw = error instanceof Error ? error.message : typeof error === 'string' ? error : '';
  const lower = `${name} ${raw}`.toLowerCase();
  const status = errorStatus(error);
  const hasCjk = /[一-鿿]/.test(raw);
  const seconds = timeoutMs ? Math.max(1, Math.round(timeoutMs / 1000)) : 0;

  if (/timeout|timed out|aborted due to timeout|etimedout/.test(lower)) {
    return {
      code: 'TIMEOUT',
      message: seconds ? t('ai.error.timeout', { seconds }) : t('ai.error.timeoutUnknown'),
      retryable: true,
    };
  }
  if (hasCjk) {
    return { code: 'UNKNOWN', message: raw.slice(0, 300), retryable: false };
  }
  if (status === 401 || status === 403) {
    return { code: 'AUTH', message: t('ai.error.auth', { status }), retryable: false };
  }
  if (status === 404) {
    return { code: 'MODEL_NOT_FOUND', message: t('ai.error.modelNotFound'), retryable: false };
  }
  if (status === 429) {
    return { code: 'RATE_LIMIT', message: t('ai.error.rateLimit'), retryable: true };
  }
  if (status && status >= 500) {
    return { code: 'UPSTREAM', message: t('ai.error.upstream', { status }), retryable: true };
  }
  if (status && status >= 400) {
    return { code: 'BAD_REQUEST', message: t('ai.error.badRequest', { status }), retryable: false };
  }
  if (/econnrefused|econnreset|enotfound|eai_again|fetch failed|network|socket|und_err|apiconnectionerror|connection error/.test(lower)) {
    return { code: 'NETWORK', message: t('ai.error.network'), retryable: true };
  }
  return { code: 'UNKNOWN', message: t('ai.error.unknown'), retryable: false };
}

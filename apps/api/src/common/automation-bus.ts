import type { AutomationTriggerType } from '@nexus/shared';

export interface AutomationEvent {
  tenantId: string;
  triggerType: AutomationTriggerType;
  entityType: string;
  entityId: string;
  entityNo?: string | null;
  /** 事件金额（十进制字符串），用于规则条件过滤。 */
  amount: string;
  /** 通知类动作的接收人（通常为单据创建人 / 发起人）。 */
  ownerId?: string | null;
  link?: string | null;
  detail?: string | null;
  /** 扩展属性：partyId / warehouseId / materialId / status / orgUnitId / initiatorId，供规则多条件过滤。 */
  attrs?: Record<string, string | null>;
}

type Handler = (event: AutomationEvent) => Promise<void>;

let handler: Handler | null = null;

/** 由 AutomationService 在模块初始化时注册（避免业务模块对自动化模块的循环依赖）。 */
export function registerAutomationHandler(next: Handler): void {
  handler = next;
}

/**
 * 业务事务提交后触发自动化事件（fire-and-forget）。
 * 未注册处理器（如未启动自动化模块）时静默忽略；返回 Promise 便于测试等待。
 */
export function emitAutomationEvent(event: AutomationEvent): Promise<void> | null {
  if (!handler) return null;
  const current = handler;
  return current(event).catch((err) => {
    console.error('[automation] event handling failed:', err instanceof Error ? err.message : err);
  });
}

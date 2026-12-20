const STATUS_TEXT: Record<string, string> = {
  DRAFT: '草稿',
  SUBMITTED: '已提交',
  PENDING_APPROVAL: '审批中',
  APPROVED: '已批准',
  EXECUTING: '执行中',
  PARTIALLY_COMPLETED: '部分完成',
  COMPLETED: '已完成',
  REJECTED: '已驳回',
  WITHDRAWN: '已撤回',
  VOIDED: '已作废',
  CANCELLED: '已取消',
};

export function statusLabel(status: string): string {
  return STATUS_TEXT[status] ?? status;
}

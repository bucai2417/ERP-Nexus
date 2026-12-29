export interface PageQuery {
  page: number;
  size: number;
  keyword?: string;
}

export interface Paged<T> {
  items: T[];
  total: number;
  page: number;
  size: number;
}

export function parsePageQuery(query: Record<string, unknown>): PageQuery {
  const page = Math.max(1, parseInt(String(query.page ?? '1'), 10) || 1);
  const size = Math.min(100, Math.max(1, parseInt(String(query.size ?? '20'), 10) || 20));
  const keyword =
    typeof query.keyword === 'string' && query.keyword.trim() ? query.keyword.trim() : undefined;
  return { page, size, keyword };
}

export const ORDER_LIST_SORT_FIELDS = ['documentNo', 'businessDate', 'totalAmount', 'status', 'createdAt'] as const;
export type OrderListSortField = (typeof ORDER_LIST_SORT_FIELDS)[number];

export function parseOrderListSort(query: Record<string, unknown>): { sort: OrderListSortField; order: 'asc' | 'desc' } {
  const sort = typeof query.sort === 'string' && (ORDER_LIST_SORT_FIELDS as readonly string[]).includes(query.sort)
    ? (query.sort as OrderListSortField) : 'createdAt';
  return { sort, order: query.order === 'asc' ? 'asc' : 'desc' };
}

export interface Cursor {
  createdAt: string;
  id: string;
}

export function encodeCursor(cursor: Cursor): string {
  return Buffer.from(JSON.stringify(cursor), 'utf8').toString('base64url');
}

/** 严格解析 keyset 游标；非法值返回 null，调用方按首页处理或拒绝。 */
export function decodeCursor(raw: unknown): Cursor | null {
  if (typeof raw !== 'string' || !raw || raw.length > 512) return null;
  try {
    const parsed: unknown = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8'));
    if (!parsed || typeof parsed !== 'object') return null;
    const { createdAt, id } = parsed as Record<string, unknown>;
    if (typeof createdAt !== 'string' || typeof id !== 'string') return null;
    if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/.test(createdAt) || !/^[0-9a-f-]{36}$/i.test(id)) return null;
    return { createdAt, id };
  } catch {
    return null;
  }
}

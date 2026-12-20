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

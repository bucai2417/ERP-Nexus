import { useQuery } from '@tanstack/react-query';
import { authApi } from '../services/api';

/**
 * 统一的前端权限判断：
 * - can(code) / canAny(...codes)：按 /auth/me 的 permissions 判断（后端 ADMIN 已兜底全部权限）
 * - isAdmin：roles 含 ADMIN 时双保险恒真
 */
export function usePermissions() {
  const me = useQuery({ queryKey: ['me'], queryFn: authApi.me, retry: false });
  const permissions = new Set(me.data?.user.permissions ?? []);
  const isAdmin = (me.data?.user.roles ?? []).includes('ADMIN');
  const can = (code?: string | null) => isAdmin || !code || permissions.has(code);
  const canAny = (...codes: (string | null | undefined)[]) => isAdmin || codes.some((c) => Boolean(c) && permissions.has(c as string));
  return { me, permissions, isAdmin, can, canAny };
}

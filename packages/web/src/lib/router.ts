import { CLI_AUTHORIZE_PATH } from '@cuedo/shared';
import { useCallback, useEffect, useMemo, useState } from 'react';

/** 前端路由状态解析结果 */
export type AppRoute =
  | { page: 'cue' }
  | { page: 'space'; slug: string }
  | { page: 'cli' }
  | { page: 'setup' }
  | { page: 'login' }
  | { page: 'invite'; token: string };

/** 解析当前 URL 路径为强类型路由 */
export function parseRoute(pathname: string): AppRoute {
  const clean = pathname.replace(/\/+$/, '') || '/';

  if (clean === CLI_AUTHORIZE_PATH) return { page: 'cli' };
  if (clean === '/setup') {
    return { page: 'setup' };
  }
  if (clean === '/login') {
    return { page: 'login' };
  }
  if (clean === '/cue' || clean === '/') {
    return { page: 'cue' };
  }

  const inviteMatch = clean.match(/^\/invite\/([^/]+)$/);
  if (inviteMatch?.[1]) {
    return { page: 'invite', token: decodeURIComponent(inviteMatch[1]) };
  }

  const spaceMatch = clean.match(/^\/spaces\/([^/]+)$/);
  if (spaceMatch?.[1]) {
    return { page: 'space', slug: decodeURIComponent(spaceMatch[1]) };
  }

  return { page: 'cue' };
}

/** 轻量原生 History API 路由 Hook，零额外依赖且严格稳定 route 引用 */
export function useAppRouter() {
  const [pathname, setPathname] = useState<string>(() => window.location.pathname);

  useEffect(() => {
    const onPopState = () => {
      setPathname(window.location.pathname);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const navigate = useCallback((to: string, options?: { replace?: boolean }) => {
    if (window.location.pathname === to) return;
    if (options?.replace) {
      window.history.replaceState(null, '', to);
    } else {
      window.history.pushState(null, '', to);
    }
    setPathname(to);
  }, []);

  // 使用 useMemo 缓存解析结果，防止重渲染产生新对象引用触发下游 useEffect 死循环
  const route = useMemo(() => parseRoute(pathname), [pathname]);
  return { route, pathname, navigate };
}

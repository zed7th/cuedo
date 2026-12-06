import { useCallback, useEffect, useState } from 'react';

/** 前端路由状态解析结果 */
export type AppRoute =
  | { page: 'cue' }
  | { page: 'space'; slug: string }
  | { page: 'setup' }
  | { page: 'login' }
  | { page: 'invite'; token: string };

/** 解析当前 URL 路径为强类型路由 */
export function parseRoute(pathname: string): AppRoute {
  const clean = pathname.replace(/\/+$/, '') || '/';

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

/** 轻量原生 History API 路由 Hook，零额外依赖 */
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

  const route = parseRoute(pathname);
  return { route, pathname, navigate };
}

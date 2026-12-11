import { useCallback, useEffect, useState } from 'react';

export type SessionTab = 'council' | 'leader';

export type AppRoute =
  | { page: 'new' }
  | { page: 'session'; sessionId: string; tab: SessionTab };

export function parseRoute(pathname: string): AppRoute {
  const clean = pathname.replace(/\/+$/, '') || '/';
  const match = clean.match(/^\/sessions\/([^/]+)(?:\/(rounds|leader))?$/);
  if (match) {
    const sessionId = decodeURIComponent(match[1]);
    const tab: SessionTab = match[2] === 'leader' ? 'leader' : 'council';
    return { page: 'session', sessionId, tab };
  }
  return { page: 'new' };
}

export function buildSessionPath(sessionId: string, tab: SessionTab = 'council'): string {
  return `/sessions/${encodeURIComponent(sessionId)}/${tab === 'leader' ? 'leader' : 'rounds'}`;
}

export function useRoute(): {
  route: AppRoute;
  navigate: (to: string, opts?: { replace?: boolean }) => void;
} {
  const [route, setRoute] = useState<AppRoute>(() => parseRoute(window.location.pathname));

  useEffect(() => {
    const onPopState = () => setRoute(parseRoute(window.location.pathname));
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const navigate = useCallback((to: string, opts?: { replace?: boolean }) => {
    if (window.location.pathname !== to) {
      if (opts?.replace) {
        window.history.replaceState(null, '', to);
      } else {
        window.history.pushState(null, '', to);
      }
    }
    setRoute(parseRoute(to));
  }, []);

  return { route, navigate };
}

import { useCallback, useEffect, useState } from 'react';

export type AppRoute =
  | { page: 'new' }
  | { page: 'session'; sessionId: string; view: 'overview' }
  | { page: 'session'; sessionId: string; view: 'member'; memberId: string }
  | { page: 'session'; sessionId: string; view: 'leader-new' }
  | { page: 'session'; sessionId: string; view: 'leader-compare' }
  | { page: 'session'; sessionId: string; view: 'leader'; reviewId: string };

export function parseRoute(pathname: string): AppRoute {
  const clean = pathname.replace(/\/+$/, '') || '/';

  const memberMatch = clean.match(/^\/sessions\/([^/]+)\/members\/([^/]+)$/);
  if (memberMatch) {
    return {
      page: 'session',
      sessionId: decodeURIComponent(memberMatch[1]),
      view: 'member',
      memberId: decodeURIComponent(memberMatch[2]),
    };
  }

  const leaderCompareMatch = clean.match(/^\/sessions\/([^/]+)\/leaders\/compare$/);
  if (leaderCompareMatch) {
    return {
      page: 'session',
      sessionId: decodeURIComponent(leaderCompareMatch[1]),
      view: 'leader-compare',
    };
  }

  const leaderNewMatch = clean.match(/^\/sessions\/([^/]+)\/(?:leaders\/new|leader)$/);
  if (leaderNewMatch) {
    return {
      page: 'session',
      sessionId: decodeURIComponent(leaderNewMatch[1]),
      view: 'leader-new',
    };
  }

  const leaderMatch = clean.match(/^\/sessions\/([^/]+)\/leaders\/([^/]+)$/);
  if (leaderMatch) {
    return {
      page: 'session',
      sessionId: decodeURIComponent(leaderMatch[1]),
      view: 'leader',
      reviewId: decodeURIComponent(leaderMatch[2]),
    };
  }

  const sessionMatch = clean.match(/^\/sessions\/([^/]+)(?:\/rounds)?$/);
  if (sessionMatch) {
    return {
      page: 'session',
      sessionId: decodeURIComponent(sessionMatch[1]),
      view: 'overview',
    };
  }

  return { page: 'new' };
}

export function buildOverviewPath(sessionId: string): string {
  return `/sessions/${encodeURIComponent(sessionId)}/rounds`;
}

export function buildMemberPath(sessionId: string, memberId: string): string {
  return `/sessions/${encodeURIComponent(sessionId)}/members/${encodeURIComponent(memberId)}`;
}

export function buildLeaderNewPath(sessionId: string): string {
  return `/sessions/${encodeURIComponent(sessionId)}/leaders/new`;
}

export function buildLeaderComparePath(sessionId: string): string {
  return `/sessions/${encodeURIComponent(sessionId)}/leaders/compare`;
}

export function buildLeaderPath(sessionId: string, reviewId: string): string {
  return `/sessions/${encodeURIComponent(sessionId)}/leaders/${encodeURIComponent(reviewId)}`;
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

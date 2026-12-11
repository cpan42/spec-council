import { useEffect, useState } from 'react';
import type { CouncilSession, StreamEvent } from '@shared/types';

function applyStreamEvent(prev: CouncilSession | null, evt: StreamEvent): CouncilSession | null {
  if (evt.type === 'session_snapshot') return evt.session;
  if (!prev) return prev;

  switch (evt.type) {
    case 'heartbeat':
      return prev;

    case 'round_created': {
      if (prev.rounds.some((r) => r.id === evt.round.id)) return prev;
      return { ...prev, rounds: [...prev.rounds, evt.round], updatedAt: Date.now() };
    }

    case 'member_session_bound':
      return {
        ...prev,
        members: prev.members.map((m) =>
          m.id === evt.memberId ? { ...m, externalSessionId: evt.externalSessionId } : m,
        ),
      };

    case 'round_git_guard':
      return {
        ...prev,
        rounds: prev.rounds.map((r) => (r.id === evt.roundId ? { ...r, gitGuard: evt.gitGuard } : r)),
      };

    case 'member_status':
      return {
        ...prev,
        rounds: prev.rounds.map((r) => {
          if (r.id !== evt.roundId) return r;
          const existing = r.responses[evt.memberId] ?? {
            memberId: evt.memberId,
            status: evt.status,
            content: '',
            activities: [],
          };
          return {
            ...r,
            responses: {
              ...r.responses,
              [evt.memberId]: {
                ...existing,
                status: evt.status,
                servedModel: evt.servedModel ?? existing.servedModel,
                error: evt.error,
                startedAt: evt.startedAt ?? existing.startedAt,
                finishedAt: evt.finishedAt ?? existing.finishedAt,
              },
            },
          };
        }),
      };

    case 'member_activity':
      return {
        ...prev,
        rounds: prev.rounds.map((r) => {
          if (r.id !== evt.roundId) return r;
          const existing = r.responses[evt.memberId];
          if (!existing) return r;
          const activities = [...existing.activities, evt.activity].slice(-200);
          return {
            ...r,
            responses: { ...r.responses, [evt.memberId]: { ...existing, activities } },
          };
        }),
      };

    case 'member_text':
      return {
        ...prev,
        rounds: prev.rounds.map((r) => {
          if (r.id !== evt.roundId) return r;
          const existing = r.responses[evt.memberId];
          if (!existing) return r;
          const content = evt.mode === 'replace' ? evt.text : existing.content + evt.text;
          return {
            ...r,
            responses: { ...r.responses, [evt.memberId]: { ...existing, content } },
          };
        }),
      };

    case 'leader_review_created': {
      if (prev.leaderReviews.some((r) => r.id === evt.review.id)) return prev;
      return { ...prev, leaderReviews: [...prev.leaderReviews, evt.review], updatedAt: Date.now() };
    }

    case 'leader_review_deleted':
      return {
        ...prev,
        leaderReviews: prev.leaderReviews.filter((r) => r.id !== evt.reviewId),
        updatedAt: Date.now(),
      };

    case 'leader_turn_added':
      return {
        ...prev,
        leaderReviews: prev.leaderReviews.map((rev) => {
          if (rev.id !== evt.reviewId) return rev;
          if (rev.turns.some((t) => t.id === evt.turn.id)) return rev;
          return { ...rev, turns: [...rev.turns, evt.turn] };
        }),
      };

    case 'leader_status':
      return {
        ...prev,
        leaderReviews: prev.leaderReviews.map((rev) => {
          if (rev.id !== evt.reviewId) return rev;
          return {
            ...rev,
            turns: rev.turns.map((t) =>
              t.id === evt.turnId
                ? {
                    ...t,
                    status: evt.status,
                    servedModel: evt.servedModel ?? t.servedModel,
                    error: evt.error,
                    startedAt: evt.startedAt ?? t.startedAt,
                    finishedAt: evt.finishedAt ?? t.finishedAt,
                  }
                : t,
            ),
          };
        }),
      };

    case 'leader_activity':
      return {
        ...prev,
        leaderReviews: prev.leaderReviews.map((rev) => {
          if (rev.id !== evt.reviewId) return rev;
          return {
            ...rev,
            turns: rev.turns.map((t) =>
              t.id === evt.turnId
                ? { ...t, activities: [...(t.activities ?? []), evt.activity].slice(-200) }
                : t,
            ),
          };
        }),
      };

    case 'leader_text':
      return {
        ...prev,
        leaderReviews: prev.leaderReviews.map((rev) => {
          if (rev.id !== evt.reviewId) return rev;
          return {
            ...rev,
            turns: rev.turns.map((t) =>
              t.id === evt.turnId
                ? { ...t, content: evt.mode === 'replace' ? evt.text : t.content + evt.text }
                : t,
            ),
          };
        }),
      };

    case 'leader_git_guard':
      return {
        ...prev,
        leaderReviews: prev.leaderReviews.map((rev) => {
          if (rev.id !== evt.reviewId) return rev;
          return {
            ...rev,
            turns: rev.turns.map((t) => (t.id === evt.turnId ? { ...t, gitGuard: evt.gitGuard } : t)),
          };
        }),
      };

    default:
      return prev;
  }
}

export function useSessionStream(
  sessionId: string | null,
  onMetaChange?: () => void,
): { session: CouncilSession | null; connected: boolean; error: string | null; notFound: boolean } {
  const [session, setSession] = useState<CouncilSession | null>(null);
  const [connected, setConnected] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notFound, setNotFound] = useState(false);

  useEffect(() => {
    if (!sessionId) {
      setSession(null);
      setConnected(false);
      setError(null);
      setNotFound(false);
      return;
    }

    let cancelled = false;
    let es: EventSource | null = null;
    let receivedStreamEvent = false;
    setSession(null);
    setError(null);
    setNotFound(false);

    const closeStream = () => {
      if (es) {
        es.close();
        es = null;
      }
      if (!cancelled) setConnected(false);
    };

    // Fast REST hydration so the session renders in milliseconds without waiting on SSE handshake
    const fetchSnapshot = () => {
      void fetch(`/api/sessions/${encodeURIComponent(sessionId)}`)
        .then(async (res) => {
          if (cancelled) return;
          if (res.status === 404) {
            setNotFound(true);
            closeStream();
            return;
          }
          if (!res.ok) return;
          const data = (await res.json()) as { session?: CouncilSession };
          if (!cancelled && data.session) {
            // If SSE has not delivered newer incremental events yet (or on tab refocus), hydrate immediately
            setSession((prev) => (!prev || !receivedStreamEvent ? data.session! : prev));
          }
        })
        .catch(() => undefined);
    };

    const openStream = () => {
      if (cancelled || es || document.visibilityState === 'hidden') return;
      const source = new EventSource(`/api/sessions/${encodeURIComponent(sessionId)}/stream`);
      es = source;

      source.onopen = () => {
        if (cancelled || es !== source) return;
        setConnected(true);
        setError(null);
      };

      source.addEventListener('council', (msg) => {
        if (cancelled || es !== source) return;
        try {
          const evt = JSON.parse((msg as MessageEvent).data) as StreamEvent;
          receivedStreamEvent = true;
          setSession((prev) => applyStreamEvent(prev, evt));
          if (
            evt.type === 'round_created' ||
            evt.type === 'leader_review_created' ||
            evt.type === 'leader_review_deleted' ||
            (evt.type === 'member_status' && (evt.status === 'done' || evt.status === 'error'))
          ) {
            onMetaChange?.();
          }
        } catch {
          /* ignore malformed event */
        }
      });

      source.onerror = () => {
        if (cancelled || es !== source) return;
        setConnected(false);
        if (document.visibilityState === 'visible') {
          setError('Stream disconnected — reconnecting…');
        }
      };
    };

    // Release SSE connection when tab is hidden so multiple open localhost tabs never exhaust
    // Chrome's HTTP/1.1 6-connection-per-origin limit, then resync immediately when focused again.
    const handleVisibility = () => {
      if (cancelled) return;
      if (document.visibilityState === 'hidden') {
        closeStream();
      } else {
        receivedStreamEvent = false;
        fetchSnapshot();
        openStream();
      }
    };

    const handlePageHide = () => {
      closeStream();
    };

    fetchSnapshot();
    openStream();

    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('pagehide', handlePageHide);
    window.addEventListener('beforeunload', handlePageHide);

    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('pagehide', handlePageHide);
      window.removeEventListener('beforeunload', handlePageHide);
      closeStream();
    };
  }, [sessionId]);

  return { session, connected, error, notFound };
}

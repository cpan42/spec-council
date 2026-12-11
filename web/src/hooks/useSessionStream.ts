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
    setSession(null);
    setError(null);
    setNotFound(false);

    // Quick existence check so direct URLs to deleted/unknown sessions fail fast with a clear UI state
    void fetch(`/api/sessions/${encodeURIComponent(sessionId)}`)
      .then((res) => {
        if (!cancelled && res.status === 404) {
          setNotFound(true);
          es.close();
        }
      })
      .catch(() => undefined);

    const es = new EventSource(`/api/sessions/${encodeURIComponent(sessionId)}/stream`);

    es.onopen = () => {
      if (cancelled) return;
      setConnected(true);
      setError(null);
    };

    es.addEventListener('council', (msg) => {
      if (cancelled) return;
      try {
        const evt = JSON.parse((msg as MessageEvent).data) as StreamEvent;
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

    es.onerror = () => {
      if (cancelled) return;
      setConnected(false);
      setError('Stream disconnected — reconnecting…');
    };

    return () => {
      cancelled = true;
      es.close();
      setConnected(false);
    };
  }, [sessionId]);

  return { session, connected, error, notFound };
}

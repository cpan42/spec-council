import { useCallback, useEffect, useRef, useState } from 'react';
import { Download, FolderGit2, HelpCircle, Users, Wifi, WifiOff } from 'lucide-react';
import type { AgentInfo, CouncilSession, SessionSummary } from '@shared/types';
import { api } from './api/client';
import { CouncilSetup } from './components/CouncilSetup';
import { ExportModal } from './components/ExportModal';
import { HelpModal } from './components/HelpModal';
import { LeaderCompareBoard, LeaderLauncher, LeaderReader } from './components/LeaderPanel';
import { MemberReader } from './components/MemberReader';
import { ResponseBoard } from './components/ResponseBoard';
import { SessionSidebar } from './components/SessionSidebar';
import {
  buildLeaderNewPath,
  buildLeaderPath,
  buildMemberPath,
  useRoute,
} from './hooks/useRoute';
import { useSessionStream } from './hooks/useSessionStream';
import { useTheme } from './hooks/useTheme';

export function App() {
  const { route, navigate } = useRoute();
  const { theme, toggleTheme } = useTheme();
  const activeSessionId = route.page === 'session' ? route.sessionId : null;

  const [agents, setAgents] = useState<AgentInfo[]>([]);
  const [refreshingAgents, setRefreshingAgents] = useState(false);
  const [defaultWorkspacePath, setDefaultWorkspacePath] = useState('');
  const [defaultJudgePrompt, setDefaultJudgePrompt] = useState('');
  const [sessions, setSessions] = useState<SessionSummary[]>([]);
  const [exportReviewId, setExportReviewId] = useState<string | null>(null);
  const [showExport, setShowExport] = useState(false);
  const [showHelp, setShowHelp] = useState(false);

  const loadSessions = useCallback(async () => {
    try {
      const { sessions: list } = await api.listSessions();
      setSessions(list);
    } catch {
      /* ignore transient error */
    }
  }, []);

  const agentStreamRef = useRef<EventSource | null>(null);

  const loadAgents = useCallback((refresh = false) => {
    agentStreamRef.current?.close();
    agentStreamRef.current = null;
    setRefreshingAgents(true);

    let finished = false;
    const es = new EventSource(`/api/agents/stream${refresh ? '?refresh=1' : ''}`);
    agentStreamRef.current = es;

    const finish = () => {
      if (finished) return;
      finished = true;
      es.close();
      if (agentStreamRef.current === es) agentStreamRef.current = null;
      setRefreshingAgents(false);
    };

    es.addEventListener('init', (ev) => {
      try {
        const data = JSON.parse((ev as MessageEvent).data) as { agents?: AgentInfo[] };
        if (Array.isArray(data.agents)) setAgents(data.agents);
      } catch {
        /* ignore */
      }
    });

    es.addEventListener('agent', (ev) => {
      try {
        const data = JSON.parse((ev as MessageEvent).data) as { agent?: AgentInfo };
        const updated = data.agent;
        if (!updated) return;
        setAgents((prev) => {
          const idx = prev.findIndex((a) => a.id === updated.id);
          if (idx === -1) return [...prev, updated];
          const next = [...prev];
          next[idx] = updated;
          return next;
        });
      } catch {
        /* ignore */
      }
    });

    es.addEventListener('done', () => {
      finish();
    });

    es.onerror = () => {
      if (finished) return;
      finish();
      // Fallback to standard JSON endpoint if SSE fails (e.g. older backend before restart)
      void api
        .getAgents(refresh)
        .then(({ agents: list }) => setAgents(list))
        .catch(() => undefined);
    };
  }, []);

  useEffect(() => {
    return () => {
      agentStreamRef.current?.close();
      agentStreamRef.current = null;
    };
  }, []);

  useEffect(() => {
    void api.getDefaults().then((d) => {
      setDefaultWorkspacePath(d.defaultWorkspacePath);
      setDefaultJudgePrompt(d.defaultJudgePrompt);
    });
    void loadAgents(false);
    void loadSessions();
  }, [loadAgents, loadSessions]);

  // Normalize bare "/" to "/new" so every page has an explicit, distinct URL
  useEffect(() => {
    if (window.location.pathname === '/') {
      navigate('/new', { replace: true });
    }
  }, [navigate]);

  const { session, connected, error: streamError, notFound } = useSessionStream(activeSessionId, loadSessions);

  // Keep browser tab title synced with current page / member / leader
  useEffect(() => {
    if (route.page === 'new') {
      document.title = 'New Council · Spec Council';
    } else if (session) {
      if (route.view === 'member') {
        const m = session.members.find((x) => x.id === route.memberId);
        document.title = `${m?.label ?? 'Member'} · ${session.title} · Spec Council`;
      } else if (route.view === 'leader') {
        const rev = session.leaderReviews.find((x) => x.id === route.reviewId);
        document.title = `Leader: ${rev?.leader.label ?? 'Review'} · ${session.title} · Spec Council`;
      } else if (route.view === 'leader-compare') {
        document.title = `Compare Leaders · ${session.title} · Spec Council`;
      } else if (route.view === 'leader-new') {
        document.title = `New Leader Review · ${session.title} · Spec Council`;
      } else {
        document.title = `Split Compare · ${session.title} · Spec Council`;
      }
    } else {
      document.title = `${route.sessionId} · Spec Council`;
    }
  }, [route, session]);

  useEffect(() => {
    setShowExport(false);
  }, [activeSessionId]);

  const handleSessionCreated = (created: CouncilSession) => {
    // Open Split Compare on initial launch so user can watch all members stream in parallel
    navigate(
      created.members.length === 1
        ? buildMemberPath(created.id, created.members[0].id)
        : `/sessions/${encodeURIComponent(created.id)}/rounds`,
    );
    void loadSessions();
  };

  const handleDeleteSession = async (id: string) => {
    await api.deleteSession(id);
    if (activeSessionId === id) navigate('/new');
    void loadSessions();
  };

  const renderSessionContent = (s: CouncilSession) => {
    if (route.page !== 'session') return null;

    if (route.view === 'member') {
      const member = s.members.find((m) => m.id === route.memberId) ?? s.members[0];
      if (!member) return null;
      return <MemberReader key={member.id} session={s} member={member} />;
    }

    if (route.view === 'leader') {
      const review = s.leaderReviews.find((r) => r.id === route.reviewId);
      if (!review) {
        return (
          <LeaderLauncher
            session={s}
            agents={agents}
            defaultJudgePrompt={defaultJudgePrompt}
            onReviewsCreated={(created) => {
              if (created[0]) navigate(buildLeaderPath(s.id, created[0].id));
            }}
          />
        );
      }
      return (
        <LeaderReader
          key={review.id}
          session={s}
          review={review}
          onExport={() => {
            setExportReviewId(review.id);
            setShowExport(true);
          }}
          onDeleted={() => {
            const remaining = s.leaderReviews.filter((r) => r.id !== review.id);
            if (remaining[0]) {
              navigate(buildLeaderPath(s.id, remaining[0].id), { replace: true });
            } else {
              navigate(buildLeaderNewPath(s.id), { replace: true });
            }
          }}
          onNavigate={navigate}
        />
      );
    }

    if (route.view === 'leader-compare') {
      return (
        <LeaderCompareBoard
          session={s}
          onExportReview={(revId) => {
            setExportReviewId(revId);
            setShowExport(true);
          }}
          onNavigate={navigate}
        />
      );
    }

    if (route.view === 'leader-new') {
      return (
        <LeaderLauncher
          session={s}
          agents={agents}
          defaultJudgePrompt={defaultJudgePrompt}
          onReviewsCreated={(created) => {
            if (created[0]) navigate(buildLeaderPath(s.id, created[0].id));
          }}
        />
      );
    }

    return (
      <ResponseBoard
        session={s}
        onOpenMember={(memberId) => navigate(buildMemberPath(s.id, memberId))}
        onGoToLeader={() => {
          if (s.leaderReviews.length > 0) {
            navigate(buildLeaderPath(s.id, s.leaderReviews[s.leaderReviews.length - 1].id));
          } else {
            navigate(buildLeaderNewPath(s.id));
          }
        }}
      />
    );
  };

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-zinc-950 text-zinc-100">
      <SessionSidebar
        sessions={sessions}
        activeSession={session}
        route={route}
        agents={agents}
        refreshingAgents={refreshingAgents}
        theme={theme}
        onToggleTheme={toggleTheme}
        onNavigate={navigate}
        onDeleteSession={(id) => void handleDeleteSession(id)}
        onRefreshAgents={() => void loadAgents(true)}
      />

      <main className="flex min-w-0 flex-1 flex-col overflow-hidden">
        {!activeSessionId ? (
          <div className="flex flex-1 flex-col overflow-hidden">
            <div className="flex shrink-0 items-center justify-end border-b border-zinc-800/70 bg-zinc-950 px-6 py-2.5">
              <button
                type="button"
                onClick={() => setShowHelp(true)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-1.5 text-xs font-medium text-zinc-300 transition hover:border-indigo-500/50 hover:text-indigo-200"
              >
                <HelpCircle className="h-3.5 w-3.5" />
                Help
              </button>
            </div>
            <div className="flex-1 overflow-y-auto">
              <CouncilSetup
                agents={agents}
                defaultWorkspacePath={defaultWorkspacePath}
                onSessionCreated={handleSessionCreated}
              />
            </div>
          </div>
        ) : notFound ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-3 text-sm text-zinc-400">
            <p>
              Council session <code className="rounded bg-zinc-900 px-1.5 py-0.5 font-mono text-zinc-200">{activeSessionId}</code> was not found.
            </p>
            <button
              type="button"
              onClick={() => navigate('/new')}
              className="rounded-lg bg-indigo-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-indigo-500"
            >
              Start a New Council
            </button>
          </div>
        ) : !session ? (
          <div className="flex flex-1 items-center justify-center text-sm text-zinc-500">
            Loading council session…
          </div>
        ) : (
          <>
            {/* Slim top bar so reading canvas gets maximum vertical space */}
            <header className="flex shrink-0 items-center justify-between gap-3 border-b border-zinc-800 bg-zinc-950 px-6 py-2.5">
              <div className="min-w-0">
                <h2 className="truncate text-sm font-semibold text-zinc-100">{session.title}</h2>
                <div className="mt-0.5 flex flex-wrap items-center gap-3 text-[11px] text-zinc-500">
                  <span className="inline-flex items-center gap-1 font-mono">
                    <FolderGit2 className="h-3 w-3" />
                    {session.workspacePath || 'General (no repo)'}
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <Users className="h-3 w-3" />
                    {session.members.length} members
                  </span>
                  <span
                    className={`inline-flex items-center gap-1 ${connected ? 'text-emerald-400/90' : 'text-amber-400'}`}
                  >
                    {connected ? <Wifi className="h-3 w-3" /> : <WifiOff className="h-3 w-3" />}
                    {connected ? 'Live' : streamError || 'Connecting…'}
                  </span>
                </div>
              </div>

              <div className="flex shrink-0 items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setExportReviewId(route.page === 'session' && route.view === 'leader' ? route.reviewId : null);
                    setShowExport(true);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-xs font-medium text-zinc-200 hover:border-indigo-500/50 hover:text-indigo-200"
                >
                  <Download className="h-3.5 w-3.5" />
                  Export Bundle
                </button>
                <button
                  type="button"
                  onClick={() => setShowHelp(true)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 py-1.5 text-xs font-medium text-zinc-300 transition hover:border-indigo-500/50 hover:text-indigo-200"
                  title="Workflow Guide / 使用指南"
                >
                  <HelpCircle className="h-3.5 w-3.5" />
                  Help
                </button>
              </div>
            </header>

            <div className="min-h-0 flex-1 overflow-hidden">{renderSessionContent(session)}</div>
          </>
        )}
      </main>

      {showExport && session && (
        <ExportModal
          session={session}
          initialReviewId={exportReviewId ?? undefined}
          onClose={() => setShowExport(false)}
        />
      )}

      {showHelp && <HelpModal onClose={() => setShowHelp(false)} />}
    </div>
  );
}

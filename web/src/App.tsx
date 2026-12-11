import { useCallback, useEffect, useState } from 'react';
import { Download, FolderGit2, MessageSquare, Scale, Users, Wifi, WifiOff } from 'lucide-react';
import type { AgentInfo, CouncilSession, SessionSummary } from '@shared/types';
import { api } from './api/client';
import { CouncilSetup } from './components/CouncilSetup';
import { ExportModal } from './components/ExportModal';
import { LeaderPanel } from './components/LeaderPanel';
import { ResponseBoard } from './components/ResponseBoard';
import { SessionSidebar } from './components/SessionSidebar';
import { buildSessionPath, useRoute, type SessionTab } from './hooks/useRoute';
import { useSessionStream } from './hooks/useSessionStream';

export function App() {
  const { route, navigate } = useRoute();
  const activeSessionId = route.page === 'session' ? route.sessionId : null;
  const activeTab: SessionTab = route.page === 'session' ? route.tab : 'council';

  const [agents, setAgents] = useState<AgentInfo[]>([]);
  const [refreshingAgents, setRefreshingAgents] = useState(false);
  const [defaultWorkspacePath, setDefaultWorkspacePath] = useState('');
  const [defaultJudgePrompt, setDefaultJudgePrompt] = useState('');
  const [sessions, setSessions] = useState<SessionSummary[]>([]);
  const [exportReviewId, setExportReviewId] = useState<string | null>(null);
  const [showExport, setShowExport] = useState(false);

  const loadSessions = useCallback(async () => {
    try {
      const { sessions: list } = await api.listSessions();
      setSessions(list);
    } catch {
      /* ignore transient error */
    }
  }, []);

  const loadAgents = useCallback(async (refresh = false) => {
    setRefreshingAgents(true);
    try {
      const { agents: list } = await api.getAgents(refresh);
      setAgents(list);
    } finally {
      setRefreshingAgents(false);
    }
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

  // Keep browser tab title synced with current page / session
  useEffect(() => {
    if (route.page === 'new') {
      document.title = 'New Council · Spec Council';
    } else if (session) {
      const suffix = activeTab === 'leader' ? 'Leader Diff' : 'Rounds';
      document.title = `${session.title} (${suffix}) · Spec Council`;
    } else {
      document.title = `${route.sessionId} · Spec Council`;
    }
  }, [route, session, activeTab]);

  // Close export modal if user navigates to a different session via Back/Forward
  useEffect(() => {
    setShowExport(false);
  }, [activeSessionId]);

  const switchTab = (tab: SessionTab) => {
    if (!activeSessionId) return;
    navigate(buildSessionPath(activeSessionId, tab));
  };

  const handleSessionCreated = (created: CouncilSession) => {
    navigate(buildSessionPath(created.id, 'council'));
    void loadSessions();
  };

  const handleDeleteSession = async (id: string) => {
    await api.deleteSession(id);
    if (activeSessionId === id) navigate('/new');
    void loadSessions();
  };

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-zinc-950 text-zinc-100">
      <SessionSidebar
        sessions={sessions}
        activeSessionId={activeSessionId}
        agents={agents}
        refreshingAgents={refreshingAgents}
        onNewCouncil={() => navigate('/new')}
        onSelectSession={(id) => navigate(buildSessionPath(id, 'council'))}
        onDeleteSession={(id) => void handleDeleteSession(id)}
        onRefreshAgents={() => void loadAgents(true)}
      />

      <main className="flex min-w-0 flex-1 flex-col overflow-hidden">
        {!activeSessionId ? (
          <div className="flex-1 overflow-y-auto">
            <CouncilSetup
              agents={agents}
              defaultWorkspacePath={defaultWorkspacePath}
              onSessionCreated={handleSessionCreated}
            />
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
            {/* Session top bar */}
            <header className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-800 bg-zinc-950 px-5 py-3">
              <div className="min-w-0">
                <h2 className="truncate text-sm font-semibold text-zinc-100">{session.title}</h2>
                <div className="mt-0.5 flex flex-wrap items-center gap-3 text-[11px] text-zinc-500">
                  <span className="inline-flex items-center gap-1 font-mono">
                    <FolderGit2 className="h-3 w-3" />
                    {session.workspacePath}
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

              <div className="flex items-center gap-2">
                {/* Stage tabs (real links so URL reflects active view & supports Cmd+Click) */}
                <div className="inline-flex rounded-lg border border-zinc-800 bg-zinc-900 p-0.5">
                  <a
                    href={buildSessionPath(session.id, 'council')}
                    onClick={(e) => {
                      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
                      e.preventDefault();
                      switchTab('council');
                    }}
                    className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition ${
                      activeTab === 'council'
                        ? 'bg-zinc-800 text-zinc-100 shadow-xs'
                        : 'text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    <MessageSquare className="h-3.5 w-3.5" />
                    Council Rounds ({session.rounds.length})
                  </a>
                  <a
                    href={buildSessionPath(session.id, 'leader')}
                    onClick={(e) => {
                      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
                      e.preventDefault();
                      switchTab('leader');
                    }}
                    className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition ${
                      activeTab === 'leader'
                        ? 'bg-indigo-600/25 text-indigo-200 ring-1 ring-indigo-500/40'
                        : 'text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    <Scale className="h-3.5 w-3.5" />
                    Leader Diff ({session.leaderReviews.length})
                  </a>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    setExportReviewId(null);
                    setShowExport(true);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-xs font-medium text-zinc-200 hover:border-indigo-500/50 hover:text-indigo-200"
                >
                  <Download className="h-3.5 w-3.5" />
                  Export design.md
                </button>
              </div>
            </header>

            {/* Stage body */}
            <div className="min-h-0 flex-1 overflow-hidden">
              {activeTab === 'council' ? (
                <ResponseBoard session={session} onGoToLeader={() => switchTab('leader')} />
              ) : (
                <LeaderPanel
                  session={session}
                  agents={agents}
                  defaultJudgePrompt={defaultJudgePrompt}
                  onExportReview={(revId) => {
                    setExportReviewId(revId);
                    setShowExport(true);
                  }}
                />
              )}
            </div>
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
    </div>
  );
}

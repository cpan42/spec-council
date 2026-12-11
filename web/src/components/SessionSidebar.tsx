import { useEffect, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  Columns2,
  FolderGit2,
  FolderOpen,
  Loader2,
  MessageSquare,
  Moon,
  Plus,
  RefreshCw,
  Scale,
  Sun,
  Trash2,
  Users,
} from 'lucide-react';
import type { AgentInfo, CouncilSession, RunStatus, SessionSummary } from '@shared/types';
import type { ThemeMode } from '../hooks/useTheme';
import {
  type AppRoute,
  buildLeaderComparePath,
  buildLeaderNewPath,
  buildLeaderPath,
  buildMemberPath,
  buildOverviewPath,
} from '../hooks/useRoute';
import { ConfirmDialog } from './ConfirmDialog';

interface SessionSidebarProps {
  sessions: SessionSummary[];
  activeSession: CouncilSession | null;
  route: AppRoute;
  agents: AgentInfo[];
  refreshingAgents: boolean;
  theme: ThemeMode;
  onToggleTheme: () => void;
  onNavigate: (path: string) => void;
  onDeleteSession: (id: string) => void;
  onRefreshAgents: () => void;
}

function StatusDot({ status }: { status?: RunStatus }) {
  switch (status) {
    case 'done':
      return <span className="h-2 w-2 shrink-0 rounded-full bg-emerald-400" title="Done" />;
    case 'exploring':
      return <span className="h-2 w-2 shrink-0 animate-pulse rounded-full bg-sky-400" title="Exploring" />;
    case 'drafting':
      return <span className="h-2 w-2 shrink-0 animate-pulse rounded-full bg-indigo-400" title="Drafting" />;
    case 'error':
      return <span className="h-2 w-2 shrink-0 rounded-full bg-red-400" title="Error" />;
    case 'cancelled':
      return <span className="h-2 w-2 shrink-0 rounded-full bg-zinc-500" title="Cancelled" />;
    default:
      return <span className="h-2 w-2 shrink-0 rounded-full bg-zinc-600" title="Queued" />;
  }
}

function latestMemberStatus(session: CouncilSession, memberId: string): RunStatus | undefined {
  for (let i = session.rounds.length - 1; i >= 0; i--) {
    const resp = session.rounds[i].responses[memberId];
    if (resp) return resp.status;
  }
  return undefined;
}

function handleSpaClick(e: React.MouseEvent, path: string, onNavigate: (p: string) => void) {
  if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
  e.preventDefault();
  onNavigate(path);
}

export function SessionSidebar({
  sessions,
  activeSession,
  route,
  agents,
  refreshingAgents,
  theme,
  onToggleTheme,
  onNavigate,
  onDeleteSession,
  onRefreshAgents,
}: SessionSidebarProps) {
  const [collapsedSessions, setCollapsedSessions] = useState<Record<string, boolean>>({});
  const [membersOpen, setMembersOpen] = useState(true);
  const [leadersOpen, setLeadersOpen] = useState(true);
  const [pendingDeleteSession, setPendingDeleteSession] = useState<SessionSummary | null>(null);

  const activeSessionId = route.page === 'session' ? route.sessionId : null;

  // Automatically expand a session when navigating into a different one
  useEffect(() => {
    if (!activeSessionId) return;
    setCollapsedSessions((prev) => (prev[activeSessionId] ? { ...prev, [activeSessionId]: false } : prev));
  }, [activeSessionId]);

  const toggleSessionCollapse = (id: string) => {
    setCollapsedSessions((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  return (
    <aside className="flex h-full w-80 shrink-0 flex-col border-r border-zinc-800/90 bg-zinc-950">
      {/* Brand header + Theme switcher */}
      <div className="flex items-center justify-between border-b border-zinc-800/80 px-4 py-3">
        <div className="flex items-center gap-2">
          <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-indigo-500/20 text-indigo-300 ring-1 ring-indigo-500/40">
            <Scale className="h-4 w-4" />
          </div>
          <div>
            <h1 className="text-sm font-semibold tracking-tight text-zinc-100">Spec Council</h1>
            <p className="text-[10px] text-zinc-500">Read-Only Multi-Agent Council</p>
          </div>
        </div>
        <button
          type="button"
          onClick={onToggleTheme}
          className="inline-flex items-center gap-1 rounded-lg border border-zinc-800 bg-zinc-900 px-2 py-1.5 text-[11px] font-medium text-zinc-300 transition hover:border-zinc-700 hover:text-zinc-100"
          title={theme === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
        >
          {theme === 'dark' ? <Sun className="h-3.5 w-3.5 text-amber-400" /> : <Moon className="h-3.5 w-3.5 text-indigo-400" />}
          <span>{theme === 'dark' ? 'Light' : 'Dark'}</span>
        </button>
      </div>

      {/* New Council CTA */}
      <div className="p-3">
        <a
          href="/new"
          onClick={(e) => handleSpaClick(e, '/new', onNavigate)}
          className="flex w-full items-center justify-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-indigo-500"
        >
          <Plus className="h-4 w-4" />
          New Council
        </a>
      </div>

      {/* Sessions & Folder Tree */}
      <div className="flex-1 overflow-y-auto px-2 pb-3">
        <div className="px-2 pb-1.5 text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
          Sessions ({sessions.length})
        </div>
        {sessions.length === 0 ? (
          <p className="px-2 py-4 text-xs text-zinc-600">No saved council sessions yet.</p>
        ) : (
          <div className="space-y-1.5">
            {sessions.map((s) => {
              const isActive = s.id === activeSessionId;
              const isExpanded = isActive && !collapsedSessions[s.id];
              const repoName = s.workspacePath
                ? s.workspacePath.split('/').filter(Boolean).pop() ?? s.workspacePath
                : 'General';
              const sessionDetail = isExpanded && activeSession?.id === s.id ? activeSession : null;
              const defaultTarget =
                isActive && activeSession?.leaderReviews[0]
                  ? buildLeaderPath(s.id, activeSession.leaderReviews[0].id)
                  : isActive && activeSession?.members[0]
                    ? buildMemberPath(s.id, activeSession.members[0].id)
                    : buildOverviewPath(s.id);

              return (
                <div key={s.id} className="space-y-1">
                  <a
                    href={defaultTarget}
                    onClick={(e) => {
                      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
                      e.preventDefault();
                      if (isActive) {
                        toggleSessionCollapse(s.id);
                      } else {
                        setCollapsedSessions((prev) => ({ ...prev, [s.id]: false }));
                        onNavigate(defaultTarget);
                      }
                    }}
                    className={`group relative block cursor-pointer rounded-lg border px-2.5 py-2 transition focus:outline-none focus-visible:ring-1 focus-visible:ring-indigo-500/60 ${
                      isActive
                        ? 'border-indigo-500/40 bg-indigo-500/10 text-zinc-100'
                        : 'border-transparent text-zinc-300 hover:border-zinc-800 hover:bg-zinc-900/70'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-1">
                      <div className="flex min-w-0 items-start gap-1">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            if (isActive) {
                              toggleSessionCollapse(s.id);
                            } else {
                              setCollapsedSessions((prev) => ({ ...prev, [s.id]: false }));
                              onNavigate(defaultTarget);
                            }
                          }}
                          className="mt-0.5 rounded p-0.5 text-zinc-400 hover:bg-zinc-800/80 hover:text-zinc-100"
                          title={isExpanded ? 'Collapse session tree' : 'Expand session tree'}
                        >
                          {isExpanded ? (
                            <ChevronDown className="h-3.5 w-3.5 shrink-0 text-indigo-400" />
                          ) : (
                            <ChevronRight className="h-3.5 w-3.5 shrink-0 text-zinc-500" />
                          )}
                        </button>
                        <p className="line-clamp-2 text-xs font-medium leading-snug">{s.title}</p>
                      </div>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          setPendingDeleteSession(s);
                        }}
                        className="rounded p-1 text-zinc-500 opacity-0 transition hover:bg-zinc-800 hover:text-red-400 group-hover:opacity-100"
                        title="Delete session"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                    <div className="mt-1.5 flex items-center gap-2.5 pl-5 text-[10px] text-zinc-500">
                      <span className="inline-flex max-w-[125px] items-center gap-1 truncate font-mono">
                        <FolderGit2 className="h-3 w-3 shrink-0" />
                        {repoName}
                      </span>
                      <span className="inline-flex items-center gap-0.5" title="Council members">
                        <Users className="h-3 w-3" />
                        {s.memberCount}
                      </span>
                      <span className="inline-flex items-center gap-0.5" title="Rounds">
                        <MessageSquare className="h-3 w-3" />
                        {s.roundCount}
                      </span>
                      {s.leaderReviewCount > 0 && (
                        <span className="inline-flex items-center gap-0.5 text-indigo-400" title="Leader reviews">
                          <Scale className="h-3 w-3" />
                          {s.leaderReviewCount}
                        </span>
                      )}
                    </div>
                  </a>

                  {/* Active session folder tree */}
                  {sessionDetail && (
                    <div className="ml-3 space-y-2 border-l border-zinc-800/90 pl-2.5 pt-1">
                      {/* Members folder */}
                      <div>
                        <button
                          type="button"
                          onClick={() => setMembersOpen((v) => !v)}
                          className="flex w-full items-center gap-1.5 rounded px-1.5 py-1 text-[11px] font-semibold text-zinc-400 hover:bg-zinc-900 hover:text-zinc-200"
                        >
                          {membersOpen ? (
                            <ChevronDown className="h-3 w-3 shrink-0" />
                          ) : (
                            <ChevronRight className="h-3 w-3 shrink-0" />
                          )}
                          <FolderOpen className="h-3.5 w-3.5 shrink-0 text-sky-400/80" />
                          <span>Council Members</span>
                          <span className="ml-auto font-mono text-[10px] text-zinc-500">
                            {sessionDetail.members.length}
                          </span>
                        </button>

                        {membersOpen && (
                          <div className="mt-0.5 space-y-0.5 pl-2">
                            {sessionDetail.members.map((m) => {
                              const href = buildMemberPath(s.id, m.id);
                              const selected =
                                route.page === 'session' && route.view === 'member' && route.memberId === m.id;
                              const status = latestMemberStatus(sessionDetail, m.id);
                              return (
                                <a
                                  key={m.id}
                                  href={href}
                                  onClick={(e) => handleSpaClick(e, href, onNavigate)}
                                  title={`${m.label} (${m.model})`}
                                  className={`flex items-center gap-2 rounded-md px-2 py-1.5 text-xs transition ${
                                    selected
                                      ? 'bg-zinc-800/90 font-medium text-zinc-100 ring-1 ring-zinc-700'
                                      : 'text-zinc-400 hover:bg-zinc-900/80 hover:text-zinc-200'
                                  }`}
                                >
                                  <StatusDot status={status} />
                                  <span className="truncate">{m.label}</span>
                                </a>
                              );
                            })}

                            {/* Split compare overview link */}
                            <a
                              href={buildOverviewPath(s.id)}
                              onClick={(e) => handleSpaClick(e, buildOverviewPath(s.id), onNavigate)}
                              className={`flex items-center gap-2 rounded-md px-2 py-1.5 text-[11px] transition ${
                                route.page === 'session' && route.view === 'overview'
                                  ? 'bg-zinc-800/90 font-medium text-indigo-200 ring-1 ring-zinc-700'
                                  : 'text-zinc-500 hover:bg-zinc-900/80 hover:text-zinc-300'
                              }`}
                            >
                              <Columns2 className="h-3 w-3 shrink-0" />
                              <span>Split Compare All</span>
                            </a>
                          </div>
                        )}
                      </div>

                      {/* Leaders folder */}
                      <div>
                        <button
                          type="button"
                          onClick={() => setLeadersOpen((v) => !v)}
                          className="flex w-full items-center gap-1.5 rounded px-1.5 py-1 text-[11px] font-semibold text-zinc-400 hover:bg-zinc-900 hover:text-zinc-200"
                        >
                          {leadersOpen ? (
                            <ChevronDown className="h-3 w-3 shrink-0" />
                          ) : (
                            <ChevronRight className="h-3 w-3 shrink-0" />
                          )}
                          <FolderOpen className="h-3.5 w-3.5 shrink-0 text-indigo-400/90" />
                          <span>Leader Reviews</span>
                          <span className="ml-auto font-mono text-[10px] text-zinc-500">
                            {sessionDetail.leaderReviews.length}
                          </span>
                        </button>

                        {leadersOpen && (
                          <div className="mt-0.5 space-y-0.5 pl-2">
                            {sessionDetail.leaderReviews.map((rev, idx) => {
                              const href = buildLeaderPath(s.id, rev.id);
                              const selected =
                                route.page === 'session' && route.view === 'leader' && route.reviewId === rev.id;
                              const lastTurn = rev.turns[rev.turns.length - 1];
                              return (
                                <a
                                  key={rev.id}
                                  href={href}
                                  onClick={(e) => handleSpaClick(e, href, onNavigate)}
                                  title={`#${idx + 1} ${rev.leader.label}`}
                                  className={`flex items-center gap-2 rounded-md px-2 py-1.5 text-xs transition ${
                                    selected
                                      ? 'bg-indigo-500/20 font-medium text-indigo-100 ring-1 ring-indigo-500/40'
                                      : 'text-zinc-400 hover:bg-zinc-900/80 hover:text-zinc-200'
                                  }`}
                                >
                                  <StatusDot status={lastTurn?.status} />
                                  <Scale className="h-3 w-3 shrink-0 text-indigo-400/80" />
                                  <span className="truncate">{rev.leader.label}</span>
                                </a>
                              );
                            })}

                            {sessionDetail.leaderReviews.length >= 2 && (
                              <a
                                href={buildLeaderComparePath(s.id)}
                                onClick={(e) => handleSpaClick(e, buildLeaderComparePath(s.id), onNavigate)}
                                className={`flex items-center gap-2 rounded-md px-2 py-1.5 text-[11px] transition ${
                                  route.page === 'session' && route.view === 'leader-compare'
                                    ? 'bg-zinc-800/90 font-medium text-indigo-200 ring-1 ring-zinc-700'
                                    : 'text-zinc-500 hover:bg-zinc-900/80 hover:text-zinc-300'
                                }`}
                              >
                                <Columns2 className="h-3 w-3 shrink-0" />
                                <span>Split Compare All</span>
                              </a>
                            )}

                            <a
                              href={buildLeaderNewPath(s.id)}
                              onClick={(e) => handleSpaClick(e, buildLeaderNewPath(s.id), onNavigate)}
                              className={`flex items-center gap-2 rounded-md px-2 py-1.5 text-[11px] transition ${
                                route.page === 'session' && route.view === 'leader-new'
                                  ? 'bg-indigo-500/20 font-medium text-indigo-200 ring-1 ring-indigo-500/40'
                                  : 'text-indigo-400/80 hover:bg-zinc-900/80 hover:text-indigo-300'
                              }`}
                            >
                              <Plus className="h-3 w-3 shrink-0" />
                              <span>Run New Leader Review</span>
                            </a>
                          </div>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Detected CLI agents footer */}
      <div className="border-t border-zinc-800/80 bg-zinc-900/40 p-3">
        <div className="mb-2 flex items-center justify-between">
          <span className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
            Local CLI Agents
          </span>
          <button
            type="button"
            onClick={onRefreshAgents}
            disabled={refreshingAgents}
            className="rounded p-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200 disabled:opacity-50"
            title="Re-detect local CLIs and models"
          >
            <RefreshCw className={`h-3 w-3 ${refreshingAgents ? 'animate-spin' : ''}`} />
          </button>
        </div>
        <div className="grid grid-cols-2 gap-1.5">
          {agents.length === 0 && refreshingAgents ? (
            <div className="col-span-2 flex items-center justify-center gap-1.5 py-2 text-[11px] text-zinc-500">
              <Loader2 className="h-3 w-3 animate-spin text-indigo-400" />
              <span>Detecting CLIs…</span>
            </div>
          ) : (
            agents.map((a) => (
              <div
                key={a.id}
                className="flex items-center gap-1.5 rounded border border-zinc-800/80 bg-zinc-950/60 px-2 py-1 text-[11px]"
                title={
                  a.detecting
                    ? `Detecting ${a.name}…`
                    : a.installed
                      ? `${a.binaryPath} (${a.version ?? 'ok'})`
                      : a.error || 'Not installed'
                }
              >
                {a.detecting ? (
                  <Loader2 className="h-2.5 w-2.5 shrink-0 animate-spin text-indigo-400" />
                ) : (
                  <span
                    className={`h-1.5 w-1.5 shrink-0 rounded-full ${a.installed ? 'bg-emerald-400' : 'bg-zinc-600'}`}
                  />
                )}
                <span className={`truncate ${a.installed ? 'text-zinc-200' : 'text-zinc-500'}`}>{a.binary}</span>
              </div>
            ))
          )}
        </div>
      </div>

      {pendingDeleteSession && (
        <ConfirmDialog
          title="Delete Council Session?"
          description={`Are you sure you want to permanently delete "${pendingDeleteSession.title}"? All rounds, member proposals, and Leader reviews in this session will be removed from disk.`}
          confirmLabel="Delete Session"
          onCancel={() => setPendingDeleteSession(null)}
          onConfirm={() => {
            const id = pendingDeleteSession.id;
            setPendingDeleteSession(null);
            onDeleteSession(id);
          }}
        />
      )}
    </aside>
  );
}

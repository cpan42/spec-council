import { FolderGit2, MessageSquare, Plus, RefreshCw, Scale, Trash2, Users } from 'lucide-react';
import type { AgentInfo, SessionSummary } from '@shared/types';
import { buildSessionPath } from '../hooks/useRoute';

interface SessionSidebarProps {
  sessions: SessionSummary[];
  activeSessionId: string | null;
  agents: AgentInfo[];
  refreshingAgents: boolean;
  onNewCouncil: () => void;
  onSelectSession: (id: string) => void;
  onDeleteSession: (id: string) => void;
  onRefreshAgents: () => void;
}

export function SessionSidebar({
  sessions,
  activeSessionId,
  agents,
  refreshingAgents,
  onNewCouncil,
  onSelectSession,
  onDeleteSession,
  onRefreshAgents,
}: SessionSidebarProps) {
  return (
    <aside className="flex h-full w-72 shrink-0 flex-col border-r border-zinc-800/90 bg-zinc-950">
      {/* Brand header */}
      <div className="flex items-center justify-between border-b border-zinc-800/80 px-4 py-3.5">
        <div className="flex items-center gap-2">
          <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-indigo-500/20 text-indigo-300 ring-1 ring-indigo-500/40">
            <Scale className="h-4 w-4" />
          </div>
          <div>
            <h1 className="text-sm font-semibold tracking-tight text-zinc-100">Spec Council</h1>
            <p className="text-[10px] text-zinc-500">Read-Only Multi-Agent Design</p>
          </div>
        </div>
      </div>

      {/* New Council CTA */}
      <div className="p-3">
        <a
          href="/new"
          onClick={(e) => {
            if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
            e.preventDefault();
            onNewCouncil();
          }}
          className="flex w-full items-center justify-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-indigo-500"
        >
          <Plus className="h-4 w-4" />
          New Council
        </a>
      </div>

      {/* Session history */}
      <div className="flex-1 overflow-y-auto px-2 pb-3">
        <div className="px-2 pb-1.5 text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
          Sessions ({sessions.length})
        </div>
        {sessions.length === 0 ? (
          <p className="px-2 py-4 text-xs text-zinc-600">No saved council sessions yet.</p>
        ) : (
          <div className="space-y-1">
            {sessions.map((s) => {
              const active = s.id === activeSessionId;
              const repoName = s.workspacePath.split('/').filter(Boolean).pop() ?? s.workspacePath;
              const href = buildSessionPath(s.id, 'council');
              return (
                <a
                  key={s.id}
                  href={href}
                  onClick={(e) => {
                    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
                    e.preventDefault();
                    onSelectSession(s.id);
                  }}
                  className={`group relative block cursor-pointer rounded-lg border px-2.5 py-2 transition ${
                    active
                      ? 'border-indigo-500/40 bg-indigo-500/10 text-zinc-100'
                      : 'border-transparent text-zinc-300 hover:border-zinc-800 hover:bg-zinc-900/70'
                  }`}
                >
                  <div className="flex items-start justify-between gap-1">
                    <p className="line-clamp-2 text-xs font-medium leading-snug">{s.title}</p>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        onDeleteSession(s.id);
                      }}
                      className="rounded p-1 text-zinc-500 opacity-0 transition hover:bg-zinc-800 hover:text-red-400 group-hover:opacity-100"
                      title="Delete session"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                  <div className="mt-1.5 flex items-center gap-2.5 text-[10px] text-zinc-500">
                    <span className="inline-flex max-w-[115px] items-center gap-1 truncate font-mono">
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
          {agents.map((a) => (
            <div
              key={a.id}
              className="flex items-center gap-1.5 rounded border border-zinc-800/80 bg-zinc-950/60 px-2 py-1 text-[11px]"
              title={a.installed ? `${a.binaryPath} (${a.version ?? 'ok'})` : a.error || 'Not installed'}
            >
              <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${a.installed ? 'bg-emerald-400' : 'bg-zinc-600'}`} />
              <span className={`truncate ${a.installed ? 'text-zinc-200' : 'text-zinc-500'}`}>{a.binary}</span>
            </div>
          ))}
        </div>
      </div>
    </aside>
  );
}

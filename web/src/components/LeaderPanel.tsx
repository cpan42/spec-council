import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ChevronDown,
  ChevronRight,
  Columns2,
  Download,
  Eye,
  EyeOff,
  Maximize2,
  RotateCcw,
  Scale,
  Send,
  ShieldAlert,
  ShieldCheck,
  Square,
  Terminal,
  Trash2,
} from 'lucide-react';
import type { AgentInfo, CouncilSession, LeaderReview } from '@shared/types';
import { api } from '../api/client';
import { AgentPicker, type SelectedAgentMember } from './AgentPicker';
import { MarkdownView } from './MarkdownView';
import { AgentBadge, ServedModelBadge, StatusBadge } from './StatusBadge';

interface LeaderPanelProps {
  session: CouncilSession;
  agents: AgentInfo[];
  defaultJudgePrompt: string;
  onExportReview: (reviewId: string) => void;
}

export function LeaderPanel({ session, agents, defaultJudgePrompt, onExportReview }: LeaderPanelProps) {
  const [showLauncher, setShowLauncher] = useState(session.leaderReviews.length === 0);
  const [selectedLeaders, setSelectedLeaders] = useState<SelectedAgentMember[]>([]);
  const [blindMode, setBlindMode] = useState(true);
  const [includePartialResponses, setIncludePartialResponses] = useState(false);
  const [judgePrompt, setJudgePrompt] = useState(defaultJudgePrompt);
  const [showPromptEditor, setShowPromptEditor] = useState(false);
  const [runningJudge, setRunningJudge] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<'split' | 'focus'>('split');
  const [focusedReviewId, setFocusedReviewId] = useState<string>(
    session.leaderReviews[session.leaderReviews.length - 1]?.id ?? '',
  );

  useEffect(() => {
    if (defaultJudgePrompt && !judgePrompt) setJudgePrompt(defaultJudgePrompt);
  }, [defaultJudgePrompt]);

  useEffect(() => {
    if (selectedLeaders.length > 0) return;
    const installed = agents.filter((a) => a.installed);
    if (installed.length === 0) return;
    const first = installed[0];
    setSelectedLeaders([
      {
        key: `leader-init:${first.id}`,
        agentId: first.id,
        model: first.defaultModel || 'default',
        label: `${first.name} · default`,
      },
    ]);
  }, [agents]);

  useEffect(() => {
    if (session.leaderReviews.length > 0) {
      setFocusedReviewId(session.leaderReviews[session.leaderReviews.length - 1].id);
    } else {
      setShowLauncher(true);
    }
  }, [session.leaderReviews.length]);

  const completedMembersCount = session.members.filter((m) =>
    session.rounds.some((r) => r.responses[m.id]?.status === 'done' && r.responses[m.id]?.content.trim()),
  ).length;

  const partialMembersCount = session.members.filter((m) => {
    const hasDone = session.rounds.some((r) => r.responses[m.id]?.status === 'done' && r.responses[m.id]?.content.trim());
    const hasPartial = session.rounds.some(
      (r) => r.responses[m.id] && r.responses[m.id].status !== 'done' && r.responses[m.id].content.trim(),
    );
    return !hasDone && hasPartial;
  }).length;

  const eligibleMembersCount = includePartialResponses
    ? completedMembersCount + partialMembersCount
    : completedMembersCount;

  const handleRunJudge = async () => {
    if (selectedLeaders.length === 0) return setError('Select at least one Leader LLM.');
    setRunningJudge(true);
    setError(null);
    try {
      await api.runJudge(session.id, {
        leaders: selectedLeaders.map((l) => ({ agentId: l.agentId, model: l.model, label: l.label })),
        blindMode,
        judgePrompt,
        includePartialResponses,
      });
      setShowLauncher(false);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setRunningJudge(false);
    }
  };

  return (
    <div className="flex h-full flex-col overflow-y-auto p-4 space-y-4">
      {/* Top action bar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="flex items-center gap-2 text-sm font-semibold text-zinc-100">
            <Scale className="h-4 w-4 text-indigo-400" />
            Leader Evaluation, Design Diff & Synthesis
          </h3>
          <p className="text-xs text-zinc-400">
            Select 1 or multiple Leaders (using local CLI subscriptions) to anonymously compare proposals, surface unique risks, and synthesize the final Tech Design.
          </p>
        </div>

        <div className="flex items-center gap-2">
          {session.leaderReviews.length > 1 && (
            <div className="inline-flex rounded-md border border-zinc-800 bg-zinc-950 p-0.5">
              <button
                type="button"
                onClick={() => setViewMode('split')}
                className={`inline-flex items-center gap-1 rounded px-2 py-1 text-xs ${
                  viewMode === 'split' ? 'bg-zinc-800 text-zinc-100' : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                <Columns2 className="h-3.5 w-3.5" /> Side-by-Side
              </button>
              <button
                type="button"
                onClick={() => setViewMode('focus')}
                className={`inline-flex items-center gap-1 rounded px-2 py-1 text-xs ${
                  viewMode === 'focus' ? 'bg-zinc-800 text-zinc-100' : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                <Maximize2 className="h-3.5 w-3.5" /> Focus
              </button>
            </div>
          )}
          {session.leaderReviews.length > 0 && (
            <button
              type="button"
              onClick={() => setShowLauncher((v) => !v)}
              className="rounded-lg border border-indigo-500/40 bg-indigo-500/15 px-3 py-1.5 text-xs font-semibold text-indigo-200 hover:bg-indigo-500/25"
            >
              {showLauncher ? 'Hide Launcher' : '+ Run New Leader Review'}
            </button>
          )}
        </div>
      </div>

      {/* Leader launcher */}
      {showLauncher && (
        <div className="space-y-4 rounded-xl border border-zinc-800 bg-zinc-900/50 p-4">
          <AgentPicker
            agents={agents}
            selected={selectedLeaders}
            onChange={setSelectedLeaders}
            title="Select Leader LLM(s)"
            subtitle="Pick one Leader for fast synthesis, or multiple top models to cross-review each other's verdicts."
          />

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-zinc-800/80 pt-3">
            <div className="space-y-2">
              <label className="flex cursor-pointer items-center gap-2 text-xs text-zinc-200">
                <input
                  type="checkbox"
                  checked={blindMode}
                  onChange={(e) => setBlindMode(e.target.checked)}
                  className="h-4 w-4 rounded border-zinc-700 bg-zinc-950 text-indigo-500 focus:ring-indigo-500"
                />
                <span>
                  <strong>Blind Peer Review</strong> (anonymize as <code>Proposal A / B / C</code> in shuffled order to reduce model bias)
                </span>
              </label>

              {partialMembersCount > 0 && (
                <label className="flex cursor-pointer items-center gap-2 text-xs text-amber-300/90">
                  <input
                    type="checkbox"
                    checked={includePartialResponses}
                    onChange={(e) => setIncludePartialResponses(e.target.checked)}
                    className="h-4 w-4 rounded border-zinc-700 bg-zinc-950 text-amber-500 focus:ring-amber-500"
                  />
                  <span>
                    Include {partialMembersCount} partial/errored response(s) (explicitly tagged <code>[DEGRADED / PARTIAL]</code>)
                  </span>
                </label>
              )}
            </div>

            <button
              type="button"
              onClick={() => setShowPromptEditor((v) => !v)}
              className="inline-flex items-center gap-1 text-xs text-indigo-400 hover:text-indigo-300"
            >
              {showPromptEditor ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
              Customize Judge & Design Diff Prompt
            </button>
          </div>

          {showPromptEditor && (
            <textarea
              value={judgePrompt}
              onChange={(e) => setJudgePrompt(e.target.value)}
              rows={8}
              className="w-full rounded-lg border border-zinc-700 bg-zinc-950 p-3 font-mono text-xs text-zinc-200 focus:border-indigo-500 focus:outline-none"
            />
          )}

          {error && (
            <div className="flex items-center gap-2 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-300">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              {error}
            </div>
          )}

          <div className="flex items-center justify-between">
            <span className="text-xs text-zinc-500">
              Evaluating <strong className="text-zinc-300">{eligibleMembersCount}</strong> proposal(s) across{' '}
              <strong className="text-zinc-300">{session.rounds.length}</strong> round(s)
              {partialMembersCount > 0 && !includePartialResponses && (
                <span className="ml-1 text-amber-400/80">({partialMembersCount} incomplete excluded)</span>
              )}
            </span>
            <button
              type="button"
              disabled={runningJudge || selectedLeaders.length === 0 || eligibleMembersCount === 0}
              onClick={() => void handleRunJudge()}
              className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-500 disabled:cursor-not-allowed disabled:opacity-45"
            >
              <Scale className="h-3.5 w-3.5" />
              {runningJudge
                ? 'Launching Leader(s)…'
                : `Run ${selectedLeaders.length > 1 ? `${selectedLeaders.length} Leaders` : 'Leader'} Design Diff`}
            </button>
          </div>
        </div>
      )}

      {/* Existing Leader Reviews */}
      {session.leaderReviews.length > 0 && (
        viewMode === 'split' ? (
          <div
            className={`grid gap-4 ${
              session.leaderReviews.length === 1 ? 'grid-cols-1' : 'grid-cols-1 xl:grid-cols-2'
            }`}
          >
            {session.leaderReviews.map((rev) => (
              <LeaderReviewCard
                key={rev.id}
                session={session}
                review={rev}
                onExport={() => onExportReview(rev.id)}
              />
            ))}
          </div>
        ) : (
          <div className="space-y-3">
            <div className="flex flex-wrap gap-1.5">
              {session.leaderReviews.map((rev) => {
                const active = rev.id === focusedReviewId;
                const latestTurn = rev.turns[rev.turns.length - 1];
                return (
                  <button
                    key={rev.id}
                    type="button"
                    onClick={() => setFocusedReviewId(rev.id)}
                    className={`flex items-center gap-2 rounded-lg border px-3 py-1.5 text-xs transition ${
                      active
                        ? 'border-indigo-500/50 bg-indigo-500/15 text-zinc-100'
                        : 'border-zinc-800 bg-zinc-900/60 text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    <AgentBadge agentId={rev.leader.agentId} />
                    <span className="font-mono text-[11px]">{rev.leader.model}</span>
                    {latestTurn?.status && (
                      <StatusBadge
                        status={latestTurn.status}
                        startedAt={latestTurn.startedAt}
                        finishedAt={latestTurn.finishedAt}
                      />
                    )}
                  </button>
                );
              })}
            </div>
            {session.leaderReviews
              .filter((r) => r.id === focusedReviewId)
              .map((rev) => (
                <LeaderReviewCard
                  key={rev.id}
                  session={session}
                  review={rev}
                  onExport={() => onExportReview(rev.id)}
                />
              ))}
          </div>
        )
      )}
    </div>
  );
}

function LeaderReviewCard({
  session,
  review,
  onExport,
}: {
  session: CouncilSession;
  review: LeaderReview;
  onExport: () => void;
}) {
  const [revealMapping, setRevealMapping] = useState(true);
  const [chatInput, setChatInput] = useState('');
  const [sending, setSending] = useState(false);
  const [chatErr, setChatErr] = useState<string | null>(null);

  const lastTurn = review.turns[review.turns.length - 1];
  const isRunning =
    lastTurn?.role === 'leader' &&
    (lastTurn.status === 'queued' || lastTurn.status === 'exploring' || lastTurn.status === 'drafting');

  const handleSendChat = async () => {
    if (!chatInput.trim()) return;
    setSending(true);
    setChatErr(null);
    try {
      await api.followUpLeader(session.id, review.id, chatInput.trim());
      setChatInput('');
    } catch (err) {
      setChatErr((err as Error).message);
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="flex flex-col overflow-hidden rounded-xl border border-zinc-800 bg-zinc-900/50">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800 bg-zinc-900/80 px-3.5 py-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <Scale className="h-4 w-4 text-indigo-400" />
          <AgentBadge agentId={review.leader.agentId} />
          <span className="font-mono text-xs text-zinc-100">{review.leader.model}</span>
          <ServedModelBadge requested={review.leader.model} served={lastTurn?.servedModel} />
          {review.blindMode && (
            <span className="rounded bg-zinc-800 px-1.5 py-0.5 text-[10px] text-zinc-400">Blind</span>
          )}
        </div>
        <div className="flex items-center gap-2">
          {lastTurn?.gitGuard?.isGitRepo && lastTurn.gitGuard.cleanAfter !== undefined && (
            lastTurn.gitGuard.cleanAfter ? (
              <span
                className="inline-flex items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[10px] text-emerald-300"
                title="Verified via git status before and after this Leader turn"
              >
                <ShieldCheck className="h-3 w-3" />
                Clean
              </span>
            ) : (
              <span
                className="inline-flex items-center gap-1 rounded-full border border-red-500/40 bg-red-500/15 px-2 py-0.5 text-[10px] text-red-300"
                title={`Detected changes: ${(lastTurn.gitGuard.changedFiles ?? []).join(', ')}`}
              >
                <ShieldAlert className="h-3 w-3" />
                Changed
              </span>
            )
          )}
          {lastTurn?.status && (
            <StatusBadge status={lastTurn.status} startedAt={lastTurn.startedAt} finishedAt={lastTurn.finishedAt} />
          )}
          {isRunning && lastTurn ? (
            <button
              type="button"
              onClick={() => void api.cancelLeaderTurn(session.id, review.id, lastTurn.id)}
              className="rounded border border-zinc-700 bg-zinc-800 p-1 text-zinc-300 hover:border-red-500/50 hover:text-red-300"
              title="Cancel Leader run"
            >
              <Square className="h-3 w-3" />
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void api.retryLeaderReview(session.id, review.id)}
              className="rounded border border-zinc-700 bg-zinc-800 p-1 text-zinc-300 hover:border-indigo-500/50 hover:text-indigo-200"
              title="Retry this Leader review"
            >
              <RotateCcw className="h-3 w-3" />
            </button>
          )}
          <button
            type="button"
            onClick={onExport}
            className="inline-flex items-center gap-1 rounded border border-zinc-700 bg-zinc-800 px-2 py-1 text-[11px] font-medium text-zinc-200 hover:border-indigo-500/50 hover:text-indigo-200"
          >
            <Download className="h-3 w-3" /> Export
          </button>
          <button
            type="button"
            onClick={() => void api.deleteLeaderReview(session.id, review.id)}
            className="rounded border border-zinc-700 bg-zinc-800 p-1 text-zinc-400 hover:border-red-500/50 hover:text-red-300"
            title="Delete this Leader review"
          >
            <Trash2 className="h-3 w-3" />
          </button>
        </div>
      </div>

      {/* Blind mapping legend */}
      {review.blindMode && (
        <div className="border-b border-zinc-800/70 bg-zinc-950/60 px-3.5 py-2 text-[11px]">
          <div className="flex items-center justify-between">
            <span className="font-medium text-zinc-400">Proposal Identity Mapping (hidden from Leader):</span>
            <button
              type="button"
              onClick={() => setRevealMapping((v) => !v)}
              className="inline-flex items-center gap-1 text-zinc-400 hover:text-zinc-200"
            >
              {revealMapping ? <EyeOff className="h-3 w-3" /> : <Eye className="h-3 w-3" />}
              {revealMapping ? 'Hide' : 'Reveal'}
            </button>
          </div>
          {revealMapping && (
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {Object.entries(review.proposalMapping).map(([alias, mid]) => {
                const m = session.members.find((x) => x.id === mid);
                return (
                  <span
                    key={alias}
                    className="inline-flex items-center gap-1 rounded border border-zinc-800 bg-zinc-900 px-2 py-0.5 text-[11px] text-zinc-300"
                  >
                    <strong className="text-indigo-300">{alias}</strong>
                    <span className="text-zinc-500">→</span>
                    <span>{m ? m.label : mid}</span>
                  </span>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Turns timeline */}
      <div className="max-h-[60vh] space-y-4 overflow-y-auto p-4">
        {review.turns.map((turn, idx) => (
          <div key={turn.id}>
            {turn.role === 'user' ? (
              <div className="rounded-lg border border-indigo-500/30 bg-indigo-500/10 px-3.5 py-2.5">
                <div className="text-[10px] font-semibold uppercase tracking-wider text-indigo-300">
                  Your Follow-up to Leader
                </div>
                <p className="mt-1 whitespace-pre-wrap text-xs text-zinc-100">{turn.content}</p>
              </div>
            ) : (
              <div className="space-y-2">
                {idx > 0 && (
                  <div className="flex items-center gap-2 text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                    <span>Leader Reply</span>
                    {turn.status && (
                      <StatusBadge status={turn.status} startedAt={turn.startedAt} finishedAt={turn.finishedAt} />
                    )}
                  </div>
                )}
                {turn.activities && turn.activities.length > 0 && (
                  <div className="flex items-center gap-1.5 rounded bg-zinc-950/70 px-2.5 py-1 font-mono text-[10px] text-zinc-400">
                    <Terminal className="h-3 w-3 shrink-0 text-zinc-500" />
                    <span className="truncate">{turn.activities[turn.activities.length - 1]?.summary}</span>
                  </div>
                )}
                {turn.error && (
                  <div className="flex items-start gap-2 rounded-lg border border-red-500/30 bg-red-500/10 p-2.5 text-xs text-red-300">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                    <span>{turn.error}</span>
                  </div>
                )}
                {(turn.content.trim() || (turn.status !== 'error' && turn.status !== 'cancelled')) && (
                  <MarkdownView content={turn.content} />
                )}
              </div>
            )}
          </div>
        ))}
      </div>

      {/* Interactive Leader follow-up input */}
      <div className="border-t border-zinc-800 bg-zinc-950/60 p-3">
        {chatErr && <div className="mb-1.5 text-xs text-red-400">{chatErr}</div>}
        <div className="flex items-end gap-2">
          <textarea
            value={chatInput}
            onChange={(e) => setChatInput(e.target.value)}
            onKeyDown={(e) => {
              if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                e.preventDefault();
                void handleSendChat();
              }
            }}
            rows={2}
            disabled={isRunning}
            placeholder="Iterate with this Leader (e.g. 'Drop Redis from Proposal B, adopt Proposal A state machine, and finalize the API schema')…"
            className="flex-1 rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-xs text-zinc-100 placeholder:text-zinc-500 focus:border-indigo-500 focus:outline-none disabled:opacity-50"
          />
          <button
            type="button"
            disabled={sending || isRunning || !chatInput.trim()}
            onClick={() => void handleSendChat()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-2 text-xs font-semibold text-white hover:bg-indigo-500 disabled:cursor-not-allowed disabled:opacity-45"
          >
            <Send className="h-3.5 w-3.5" />
            Refine
          </button>
        </div>
      </div>
    </div>
  );
}

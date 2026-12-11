import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronRight,
  Columns2,
  Copy,
  Maximize2,
  MessageSquarePlus,
  RotateCcw,
  Send,
  ShieldAlert,
  ShieldCheck,
  Square,
  Terminal,
} from 'lucide-react';
import type { CouncilMember, CouncilRound, CouncilSession, MemberResponse } from '@shared/types';
import { api } from '../api/client';
import { MarkdownView } from './MarkdownView';
import { PromptDisplay } from './PromptDisplay';
import { AgentBadge, ServedModelBadge, StatusBadge } from './StatusBadge';

interface ResponseBoardProps {
  session: CouncilSession;
  onGoToLeader: () => void;
}

export function ResponseBoard({ session, onGoToLeader }: ResponseBoardProps) {
  const [selectedRoundId, setSelectedRoundId] = useState<string>(
    () => session.rounds[session.rounds.length - 1]?.id ?? '',
  );
  const [viewMode, setViewMode] = useState<'split' | 'tabs'>('split');
  const [focusedMemberId, setFocusedMemberId] = useState<string>(session.members[0]?.id ?? '');

  // Follow-up state
  const [followUpPrompt, setFollowUpPrompt] = useState('');
  const [targetMemberIds, setTargetMemberIds] = useState<string[]>(() => session.members.map((m) => m.id));
  const [sendingFollowUp, setSendingFollowUp] = useState(false);
  const [followUpError, setFollowUpError] = useState<string | null>(null);

  // Auto-switch to newest round when one is added
  useEffect(() => {
    const latest = session.rounds[session.rounds.length - 1];
    if (latest) setSelectedRoundId(latest.id);
  }, [session.rounds.length]);

  useEffect(() => {
    setTargetMemberIds(session.members.map((m) => m.id));
    if (session.members[0]) setFocusedMemberId(session.members[0].id);
  }, [session.id]);

  const round: CouncilRound | undefined =
    session.rounds.find((r) => r.id === selectedRoundId) ?? session.rounds[session.rounds.length - 1];

  const completedInRound = round
    ? Object.values(round.responses).filter((r) => r.status === 'done' && r.content.trim()).length
    : 0;

  const isBroadcast = targetMemberIds.length === session.members.length;

  const toggleTargetMember = (memberId: string) => {
    setTargetMemberIds((prev) =>
      prev.includes(memberId) ? prev.filter((id) => id !== memberId) : [...prev, memberId],
    );
  };

  const focusTargetedFollowUp = (memberId: string) => {
    setTargetMemberIds([memberId]);
    const el = document.getElementById('council-followup-input');
    el?.focus();
  };

  const handleFollowUp = async () => {
    if (!followUpPrompt.trim() || targetMemberIds.length === 0) return;
    setSendingFollowUp(true);
    setFollowUpError(null);
    try {
      await api.dispatchRound(session.id, {
        prompt: followUpPrompt.trim(),
        kind: isBroadcast ? 'broadcast' : 'targeted',
        targetMemberIds,
      });
      setFollowUpPrompt('');
    } catch (err) {
      setFollowUpError((err as Error).message);
    } finally {
      setSendingFollowUp(false);
    }
  };

  if (!round) {
    return (
      <div className="p-8 text-center text-sm text-zinc-500">
        No rounds yet in this session. Send a prompt below to start.
      </div>
    );
  }

  const visibleMembers = round.targetMemberIds
    .map((id) => session.members.find((m) => m.id === id))
    .filter((m): m is CouncilMember => Boolean(m));

  const activeFocusMember = visibleMembers.find((m) => m.id === focusedMemberId) ?? visibleMembers[0];

  return (
    <div className="flex h-full flex-col">
      {/* Round selector & controls bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800/80 bg-zinc-900/30 px-4 py-2.5">
        <div className="flex flex-wrap items-center gap-1.5">
          {session.rounds.map((r) => {
            const active = r.id === round.id;
            return (
              <button
                key={r.id}
                type="button"
                onClick={() => setSelectedRoundId(r.id)}
                className={`rounded-md border px-2.5 py-1 text-xs font-medium transition ${
                  active
                    ? 'border-indigo-500/50 bg-indigo-500/15 text-indigo-200'
                    : 'border-zinc-800 bg-zinc-900 text-zinc-400 hover:text-zinc-200'
                }`}
              >
                Round #{r.index}
                <span className="ml-1 text-[10px] opacity-70">· {r.kind}</span>
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2">
          {/* Git read-only guard badge */}
          {round.gitGuard?.isGitRepo && round.gitGuard.cleanAfter !== undefined && (
            round.gitGuard.cleanAfter ? (
              <span
                className="inline-flex items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-0.5 text-[11px] text-emerald-300"
                title="Verified via git status before and after this round"
              >
                <ShieldCheck className="h-3.5 w-3.5" />
                Workspace untouched
              </span>
            ) : (
              <span
                className="inline-flex items-center gap-1 rounded-full border border-red-500/40 bg-red-500/15 px-2.5 py-0.5 text-[11px] text-red-300"
                title={`Detected changes: ${(round.gitGuard.changedFiles ?? []).join(', ')}`}
              >
                <ShieldAlert className="h-3.5 w-3.5" />
                Changed: {(round.gitGuard.changedFiles ?? []).slice(0, 2).join(', ')}
              </span>
            )
          )}

          {/* View toggle */}
          <div className="inline-flex rounded-md border border-zinc-800 bg-zinc-950 p-0.5">
            <button
              type="button"
              onClick={() => setViewMode('split')}
              className={`inline-flex items-center gap-1 rounded px-2 py-1 text-xs ${
                viewMode === 'split' ? 'bg-zinc-800 text-zinc-100' : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <Columns2 className="h-3.5 w-3.5" /> Split
            </button>
            <button
              type="button"
              onClick={() => setViewMode('tabs')}
              className={`inline-flex items-center gap-1 rounded px-2 py-1 text-xs ${
                viewMode === 'tabs' ? 'bg-zinc-800 text-zinc-100' : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <Maximize2 className="h-3.5 w-3.5" /> Focus
            </button>
          </div>

          {completedInRound >= 1 && (
            <button
              type="button"
              onClick={onGoToLeader}
              className="rounded-md bg-indigo-600/90 px-3 py-1 text-xs font-semibold text-white hover:bg-indigo-500"
            >
              Leader Judge & Diff →
            </button>
          )}
        </div>
      </div>

      {/* Round prompt banner */}
      <div className="border-b border-zinc-800/70 bg-zinc-950/70 px-4 py-2.5">
        <div className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
          Round #{round.index} Prompt ({round.kind})
        </div>
        <div className="mt-0.5">
          <PromptDisplay prompt={round.prompt} compact />
        </div>
      </div>

      {/* Responses area */}
      <div className="flex-1 overflow-y-auto p-4">
        {viewMode === 'split' ? (
          <div
            className={`grid gap-4 ${
              visibleMembers.length === 1
                ? 'grid-cols-1'
                : visibleMembers.length === 2
                  ? 'grid-cols-1 lg:grid-cols-2'
                  : 'grid-cols-1 lg:grid-cols-2 2xl:grid-cols-3'
            }`}
          >
            {visibleMembers.map((m) => (
              <MemberCard
                key={m.id}
                sessionId={session.id}
                roundId={round.id}
                member={m}
                response={round.responses[m.id]}
                onTargetedFollowUp={() => focusTargetedFollowUp(m.id)}
              />
            ))}
          </div>
        ) : (
          <div className="space-y-3">
            <div className="flex flex-wrap gap-1.5">
              {visibleMembers.map((m) => {
                const resp = round.responses[m.id];
                const active = activeFocusMember?.id === m.id;
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setFocusedMemberId(m.id)}
                    className={`flex items-center gap-2 rounded-lg border px-3 py-1.5 text-xs transition ${
                      active
                        ? 'border-indigo-500/50 bg-indigo-500/15 text-zinc-100'
                        : 'border-zinc-800 bg-zinc-900/60 text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    <AgentBadge agentId={m.agentId} />
                    <span className="font-mono text-[11px]">{m.model}</span>
                    {resp && <StatusBadge status={resp.status} startedAt={resp.startedAt} finishedAt={resp.finishedAt} />}
                  </button>
                );
              })}
            </div>
            {activeFocusMember && (
              <MemberCard
                sessionId={session.id}
                roundId={round.id}
                member={activeFocusMember}
                response={round.responses[activeFocusMember.id]}
                onTargetedFollowUp={() => focusTargetedFollowUp(activeFocusMember.id)}
                expanded
              />
            )}
          </div>
        )}
      </div>

      {/* Follow-up composer */}
      <div className="border-t border-zinc-800 bg-zinc-900/60 px-4 py-3">
        <div className="mb-2 flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] font-medium text-zinc-400">Follow-up targets:</span>
          <button
            type="button"
            onClick={() => setTargetMemberIds(session.members.map((m) => m.id))}
            className={`rounded px-2 py-0.5 text-[11px] font-medium ${
              isBroadcast
                ? 'bg-indigo-500/20 text-indigo-200 ring-1 ring-indigo-500/40'
                : 'bg-zinc-800 text-zinc-400 hover:text-zinc-200'
            }`}
          >
            All ({session.members.length})
          </button>
          {session.members.map((m) => {
            const checked = targetMemberIds.includes(m.id);
            return (
              <button
                key={m.id}
                type="button"
                onClick={() => toggleTargetMember(m.id)}
                className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[11px] transition ${
                  checked
                    ? 'border-indigo-500/40 bg-indigo-500/15 text-indigo-200'
                    : 'border-zinc-800 bg-zinc-950 text-zinc-500 hover:text-zinc-300'
                }`}
              >
                <span>{m.label}</span>
              </button>
            );
          })}
        </div>

        {followUpError && (
          <div className="mb-2 text-xs text-red-400">{followUpError}</div>
        )}

        <div className="flex items-end gap-2">
          <textarea
            id="council-followup-input"
            value={followUpPrompt}
            onChange={(e) => setFollowUpPrompt(e.target.value)}
            onKeyDown={(e) => {
              if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                e.preventDefault();
                void handleFollowUp();
              }
            }}
            rows={2}
            placeholder={
              isBroadcast
                ? 'Broadcast follow-up to all council members (preserves each CLI session context)…'
                : `Send targeted follow-up to ${targetMemberIds.length} selected member(s)…`
            }
            className="flex-1 rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-xs text-zinc-100 placeholder:text-zinc-500 focus:border-indigo-500 focus:outline-none"
          />
          <button
            type="button"
            disabled={sendingFollowUp || !followUpPrompt.trim() || targetMemberIds.length === 0}
            onClick={() => void handleFollowUp()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-500 disabled:cursor-not-allowed disabled:opacity-45"
          >
            <Send className="h-3.5 w-3.5" />
            {isBroadcast ? 'Broadcast' : 'Send Targeted'}
          </button>
        </div>
      </div>
    </div>
  );
}

function MemberCard({
  sessionId,
  roundId,
  member,
  response,
  onTargetedFollowUp,
  expanded = false,
}: {
  sessionId: string;
  roundId: string;
  member: CouncilMember;
  response?: MemberResponse;
  onTargetedFollowUp: () => void;
  expanded?: boolean;
}) {
  const [showActivities, setShowActivities] = useState(false);
  const [copied, setCopied] = useState(false);

  const status = response?.status ?? 'queued';
  const isRunning = status === 'queued' || status === 'exploring' || status === 'drafting';
  const activities = response?.activities ?? [];
  const lastActivity = activities[activities.length - 1];

  const handleCopy = () => {
    if (!response?.content) return;
    void navigator.clipboard.writeText(response.content);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  return (
    <div className="flex flex-col overflow-hidden rounded-xl border border-zinc-800 bg-zinc-900/50">
      {/* Card header */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800/80 bg-zinc-900/80 px-3 py-2">
        <div className="flex min-w-0 items-center gap-2">
          <AgentBadge agentId={member.agentId} />
          <span className="truncate font-mono text-xs text-zinc-200" title={member.model}>
            {member.model}
          </span>
          <ServedModelBadge requested={member.model} served={response?.servedModel} />
        </div>
        <div className="flex items-center gap-1.5">
          <StatusBadge status={status} startedAt={response?.startedAt} finishedAt={response?.finishedAt} />
          {isRunning ? (
            <button
              type="button"
              onClick={() => void api.cancelMember(sessionId, roundId, member.id)}
              className="rounded border border-zinc-700 bg-zinc-800 p-1 text-zinc-300 hover:border-red-500/50 hover:text-red-300"
              title="Cancel this agent"
            >
              <Square className="h-3 w-3" />
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void api.retryMember(sessionId, roundId, member.id)}
              className="rounded border border-zinc-700 bg-zinc-800 p-1 text-zinc-300 hover:border-indigo-500/50 hover:text-indigo-200"
              title="Retry this agent"
            >
              <RotateCcw className="h-3 w-3" />
            </button>
          )}
          <button
            type="button"
            onClick={onTargetedFollowUp}
            className="rounded border border-zinc-700 bg-zinc-800 p-1 text-zinc-300 hover:border-indigo-500/50 hover:text-indigo-200"
            title="Targeted follow-up to only this member"
          >
            <MessageSquarePlus className="h-3 w-3" />
          </button>
          {response?.content && (
            <button
              type="button"
              onClick={handleCopy}
              className="rounded border border-zinc-700 bg-zinc-800 p-1 text-zinc-300 hover:text-zinc-100"
              title="Copy raw Markdown"
            >
              {copied ? <Check className="h-3 w-3 text-emerald-400" /> : <Copy className="h-3 w-3" />}
            </button>
          )}
        </div>
      </div>

      {/* Collapsible activity bar */}
      {activities.length > 0 && (
        <div className="border-b border-zinc-800/60 bg-zinc-950/60 px-3 py-1.5 text-[11px]">
          <button
            type="button"
            onClick={() => setShowActivities((v) => !v)}
            className="flex w-full items-center gap-1.5 text-left text-zinc-400 hover:text-zinc-200"
          >
            {showActivities ? <ChevronDown className="h-3 w-3 shrink-0" /> : <ChevronRight className="h-3 w-3 shrink-0" />}
            <Terminal className="h-3 w-3 shrink-0 text-zinc-500" />
            <span className="shrink-0 font-mono text-[10px] text-zinc-500">{activities.length} steps</span>
            {lastActivity && (
              <span className="truncate font-mono text-[10px] text-zinc-400">{lastActivity.summary}</span>
            )}
          </button>
          {showActivities && (
            <div className="mt-1.5 max-h-40 space-y-1 overflow-y-auto border-t border-zinc-800/60 pt-1.5 font-mono text-[10px] text-zinc-400">
              {activities.map((a, idx) => (
                <div key={idx} className="flex gap-2">
                  <span className="shrink-0 text-zinc-600">[{a.kind}]</span>
                  <span className="break-all">{a.summary}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Body */}
      <div className={`overflow-y-auto p-4 ${expanded ? 'max-h-[65vh]' : 'max-h-[54vh]'}`}>
        {response?.error && (
          <div className="mb-3 flex items-start gap-2 rounded-lg border border-red-500/30 bg-red-500/10 p-2.5 text-xs text-red-300">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <span className="break-words">{response.error}</span>
          </div>
        )}
        {(response?.content.trim() || (status !== 'error' && status !== 'cancelled')) && (
          <MarkdownView content={response?.content ?? ''} />
        )}
      </div>
    </div>
  );
}

import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronRight,
  Code2,
  Columns2,
  Copy,
  Eye,
  ImagePlus,
  Maximize2,
  MessageSquarePlus,
  RotateCcw,
  Send,
  ShieldAlert,
  ShieldCheck,
  Square,
  Terminal,
} from 'lucide-react';
import type { AttachedImage, CouncilMember, CouncilRound, CouncilSession, MemberResponse } from '@shared/types';
import { api } from '../api/client';
import { MarkdownView } from './MarkdownView';
import { ExpandableComposerModal } from './ExpandableComposerModal';
import { extractPastedImages, ImageThumbnailStrip, PromptDisplay } from './PromptDisplay';
import { AgentBadge, ServedModelBadge, StatusBadge } from './StatusBadge';

interface ResponseBoardProps {
  session: CouncilSession;
  onGoToLeader: () => void;
  onOpenMember?: (memberId: string) => void;
}

export function ResponseBoard({ session, onGoToLeader, onOpenMember }: ResponseBoardProps) {
  const [viewMode, setViewMode] = useState<'preview' | 'raw'>('preview');

  // Follow-up state
  const [followUpPrompt, setFollowUpPrompt] = useState('');
  const [followUpImages, setFollowUpImages] = useState<AttachedImage[]>([]);
  const [uploadingImage, setUploadingImage] = useState(false);
  const [composerExpanded, setComposerExpanded] = useState(false);
  const [targetMemberIds, setTargetMemberIds] = useState<string[]>(() => session.members.map((m) => m.id));
  const [sendingFollowUp, setSendingFollowUp] = useState(false);
  const [followUpError, setFollowUpError] = useState<string | null>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);

  const handleUploadImages = async (files: File[]) => {
    if (files.length === 0) return;
    setUploadingImage(true);
    setFollowUpError(null);
    try {
      const uploaded: AttachedImage[] = [];
      for (const f of files) {
        const { image } = await api.uploadImage(f);
        uploaded.push(image);
      }
      setFollowUpImages((prev) => [...prev, ...uploaded]);
    } catch (err) {
      setFollowUpError((err as Error).message);
    } finally {
      setUploadingImage(false);
    }
  };

  useEffect(() => {
    setTargetMemberIds(session.members.map((m) => m.id));
  }, [session.id]);

  const anyCompletedMember = session.members.some((m) =>
    session.rounds.some((r) => r.responses[m.id]?.status === 'done' && r.responses[m.id]?.content.trim()),
  );

  // Latest git guard report across rounds (for repo-backed sessions)
  const latestGitGuard = [...session.rounds]
    .reverse()
    .find((r) => r.gitGuard?.isGitRepo && r.gitGuard.cleanAfter !== undefined)?.gitGuard;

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
    if ((!followUpPrompt.trim() && followUpImages.length === 0) || targetMemberIds.length === 0) return;
    setSendingFollowUp(true);
    setFollowUpError(null);
    try {
      await api.dispatchRound(session.id, {
        prompt: followUpPrompt.trim(),
        images: followUpImages.length > 0 ? followUpImages : undefined,
        kind: isBroadcast ? 'broadcast' : 'targeted',
        targetMemberIds,
      });
      setFollowUpPrompt('');
      setFollowUpImages([]);
    } catch (err) {
      setFollowUpError((err as Error).message);
    } finally {
      setSendingFollowUp(false);
    }
  };

  if (session.rounds.length === 0) {
    return (
      <div className="p-8 text-center text-sm text-zinc-500">
        No rounds yet in this session. Send a prompt below to start.
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col">
      {/* Slim top toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800/80 bg-zinc-900/30 px-4 py-2.5">
        <div className="flex items-center gap-2 text-xs font-medium text-zinc-200">
          <Columns2 className="h-4 w-4 text-indigo-400" />
          <span>Split Compare All Members ({session.members.length})</span>
          <span className="rounded bg-zinc-800 px-1.5 py-0.5 font-mono text-[10px] text-zinc-400">
            {session.rounds.length} {session.rounds.length === 1 ? 'round' : 'rounds'}
          </span>
        </div>

        <div className="flex items-center gap-2">
          {/* Git read-only guard badge */}
          {latestGitGuard && (
            latestGitGuard.cleanAfter ? (
              <span
                className="inline-flex items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-0.5 text-[11px] text-emerald-300"
                title="Verified via git status before and after execution"
              >
                <ShieldCheck className="h-3.5 w-3.5" />
                Workspace untouched
              </span>
            ) : (
              <span
                className="inline-flex items-center gap-1 rounded-full border border-red-500/40 bg-red-500/15 px-2.5 py-0.5 text-[11px] text-red-300"
                title={`Detected changes: ${(latestGitGuard.changedFiles ?? []).join(', ')}`}
              >
                <ShieldAlert className="h-3.5 w-3.5" />
                Changed: {(latestGitGuard.changedFiles ?? []).slice(0, 2).join(', ')}
              </span>
            )
          )}

          {/* Preview | Raw toggle */}
          <div className="inline-flex rounded-md border border-zinc-800 bg-zinc-950 p-0.5">
            <button
              type="button"
              onClick={() => setViewMode('preview')}
              className={`inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] font-medium transition ${
                viewMode === 'preview' ? 'bg-zinc-800 text-zinc-100' : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <Eye className="h-3 w-3" /> Preview
            </button>
            <button
              type="button"
              onClick={() => setViewMode('raw')}
              className={`inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] font-medium transition ${
                viewMode === 'raw' ? 'bg-zinc-800 text-zinc-100' : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <Code2 className="h-3 w-3" /> Raw
            </button>
          </div>

          {anyCompletedMember && (
            <button
              type="button"
              onClick={onGoToLeader}
              className="rounded-md bg-indigo-600/90 px-3 py-1 text-xs font-semibold text-white hover:bg-indigo-500"
            >
              Leader Judge &amp; Diff →
            </button>
          )}
        </div>
      </div>

      {/* Side-by-side member columns — each column renders the member's full multi-round conversation */}
      <div className="min-h-0 flex-1 overflow-y-auto p-4">
        <div
          className={`grid h-full gap-4 ${
            session.members.length === 1
              ? 'grid-cols-1'
              : session.members.length === 2
                ? 'grid-cols-1 lg:grid-cols-2'
                : 'grid-cols-1 lg:grid-cols-2 2xl:grid-cols-3'
          }`}
        >
          {session.members.map((member) => {
            const memberRounds = session.rounds
              .map((round) => ({ round, response: round.responses[member.id] }))
              .filter((x): x is { round: CouncilRound; response: MemberResponse } => Boolean(x.response));

            return (
              <MemberConversationColumn
                key={member.id}
                sessionId={session.id}
                member={member}
                entries={memberRounds}
                viewMode={viewMode}
                onTargetedFollowUp={() => focusTargetedFollowUp(member.id)}
                onOpenMember={onOpenMember ? () => onOpenMember(member.id) : undefined}
              />
            );
          })}
        </div>
      </div>

      {/* Follow-up composer */}
      <div className="shrink-0 border-t border-zinc-800 bg-zinc-900/60 px-4 py-3">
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

        {followUpError && <div className="mb-2 text-xs text-red-400">{followUpError}</div>}

        {followUpImages.length > 0 && (
          <div className="mb-2">
            <ImageThumbnailStrip
              images={followUpImages}
              size="sm"
              onRemove={(id) => setFollowUpImages((prev) => prev.filter((img) => img.id !== id))}
            />
          </div>
        )}

        <input
          ref={imageInputRef}
          type="file"
          accept="image/*"
          multiple
          className="hidden"
          onChange={(e) => {
            if (e.target.files?.length) void handleUploadImages(Array.from(e.target.files));
            e.target.value = '';
          }}
        />

        <div className="flex items-end gap-2">
          <button
            type="button"
            onClick={() => imageInputRef.current?.click()}
            disabled={uploadingImage}
            className="rounded-lg border border-zinc-700 bg-zinc-900 p-2 text-zinc-400 transition hover:border-indigo-500/60 hover:text-indigo-200 disabled:opacity-45"
            title="Attach image (or press ⌘V to paste screenshot)"
          >
            <ImagePlus className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => setComposerExpanded(true)}
            className="rounded-lg border border-zinc-700 bg-zinc-900 p-2 text-zinc-400 transition hover:border-indigo-500/60 hover:text-indigo-200"
            title="Expand follow-up editor"
          >
            <Maximize2 className="h-4 w-4" />
          </button>
          <textarea
            id="council-followup-input"
            value={followUpPrompt}
            onChange={(e) => setFollowUpPrompt(e.target.value)}
            onPaste={(e) => {
              const pasted = extractPastedImages(e);
              if (pasted.length > 0) {
                e.preventDefault();
                void handleUploadImages(pasted);
              }
            }}
            onKeyDown={(e) => {
              if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                e.preventDefault();
                void handleFollowUp();
              }
            }}
            rows={2}
            placeholder={
              isBroadcast
                ? 'Broadcast follow-up to all council members (⌘V to paste screenshot)…'
                : `Send targeted follow-up to ${targetMemberIds.length} selected member(s) (⌘V to paste screenshot)…`
            }
            className="flex-1 rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-xs text-zinc-100 placeholder:text-zinc-500 focus:border-indigo-500 focus:outline-none"
          />
          <button
            type="button"
            disabled={
              sendingFollowUp ||
              uploadingImage ||
              (!followUpPrompt.trim() && followUpImages.length === 0) ||
              targetMemberIds.length === 0
            }
            onClick={() => void handleFollowUp()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-500 disabled:cursor-not-allowed disabled:opacity-45"
          >
            <Send className="h-3.5 w-3.5" />
            {isBroadcast ? 'Broadcast' : 'Send Targeted'}
          </button>
        </div>
      </div>

      {composerExpanded && (
        <ExpandableComposerModal
          title={
            isBroadcast
              ? `Broadcast Follow-up to All (${session.members.length})`
              : `Follow-up to ${targetMemberIds.length} Selected Member(s)`
          }
          value={followUpPrompt}
          onChange={setFollowUpPrompt}
          placeholder={
            isBroadcast
              ? 'Broadcast follow-up to all council members (⌘V to paste screenshot)…'
              : `Send targeted follow-up to ${targetMemberIds.length} selected member(s) (⌘V to paste screenshot)…`
          }
          submitLabel={isBroadcast ? 'Broadcast' : 'Send'}
          canSubmit={
            !sendingFollowUp &&
            !uploadingImage &&
            (Boolean(followUpPrompt.trim()) || followUpImages.length > 0) &&
            targetMemberIds.length > 0
          }
          onSubmit={() => void handleFollowUp()}
          onClose={() => setComposerExpanded(false)}
          images={followUpImages}
          uploadingImage={uploadingImage}
          onUploadImages={(files) => void handleUploadImages(files)}
          onRemoveImage={(id) => setFollowUpImages((prev) => prev.filter((img) => img.id !== id))}
          error={followUpError}
        />
      )}
    </div>
  );
}

function MemberConversationColumn({
  sessionId,
  member,
  entries,
  viewMode,
  onTargetedFollowUp,
  onOpenMember,
}: {
  sessionId: string;
  member: CouncilMember;
  entries: Array<{ round: CouncilRound; response: MemberResponse }>;
  viewMode: 'preview' | 'raw';
  onTargetedFollowUp: () => void;
  onOpenMember?: () => void;
}) {
  const [copied, setCopied] = useState(false);

  const latest = entries[entries.length - 1];
  const latestResp = latest?.response;
  const servedModel = [...entries].reverse().find((e) => e.response.servedModel)?.response.servedModel;

  const handleCopyAll = () => {
    const combined = entries
      .filter((e) => e.response.content.trim())
      .map((e) =>
        entries.length > 1
          ? `### Round #${e.round.index} (${e.round.kind})\n\n${e.response.content}`
          : e.response.content,
      )
      .join('\n\n---\n\n');
    if (!combined) return;
    void navigator.clipboard.writeText(combined);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  return (
    <div className="flex min-h-[360px] flex-col overflow-hidden rounded-xl border border-zinc-800 bg-zinc-900/50">
      {/* Sticky member header */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-zinc-800/80 bg-zinc-900/80 px-3 py-2">
        <div className="flex min-w-0 items-center gap-2">
          <AgentBadge agentId={member.agentId} />
          <span className="truncate font-mono text-xs text-zinc-200" title={member.model}>
            {member.model}
          </span>
          <ServedModelBadge requested={member.model} served={servedModel} />
          {entries.length > 1 && (
            <span className="rounded bg-zinc-800 px-1.5 py-0.5 font-mono text-[10px] text-zinc-400">
              {entries.length} turns
            </span>
          )}
        </div>
        <div className="flex items-center gap-1.5">
          {latestResp && (
            <StatusBadge
              status={latestResp.status}
              startedAt={latestResp.startedAt}
              finishedAt={latestResp.finishedAt}
            />
          )}
          {onOpenMember && (
            <button
              type="button"
              onClick={onOpenMember}
              className="rounded border border-zinc-700 bg-zinc-800 p-1 text-zinc-300 hover:border-indigo-500/50 hover:text-indigo-200"
              title="Open full-width reader for this member"
            >
              <Maximize2 className="h-3 w-3" />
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
          {entries.some((e) => e.response.content.trim()) && (
            <button
              type="button"
              onClick={handleCopyAll}
              className="rounded border border-zinc-700 bg-zinc-800 p-1 text-zinc-300 hover:text-zinc-100"
              title="Copy conversation Markdown"
            >
              {copied ? <Check className="h-3 w-3 text-emerald-400" /> : <Copy className="h-3 w-3" />}
            </button>
          )}
        </div>
      </div>

      {/* Continuous scrollable multi-round conversation thread */}
      <div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-4">
        {entries.length === 0 ? (
          <p className="text-xs text-zinc-500">No responses from this member yet.</p>
        ) : (
          entries.map(({ round, response }) => (
            <MemberTurnItem
              key={round.id}
              sessionId={sessionId}
              round={round}
              memberId={member.id}
              response={response}
              viewMode={viewMode}
              showDivider={entries.length > 1 && round.id !== entries[0].round.id}
            />
          ))
        )}
      </div>
    </div>
  );
}

function MemberTurnItem({
  sessionId,
  round,
  memberId,
  response,
  viewMode,
  showDivider,
}: {
  sessionId: string;
  round: CouncilRound;
  memberId: string;
  response: MemberResponse;
  viewMode: 'preview' | 'raw';
  showDivider: boolean;
}) {
  const [showActivities, setShowActivities] = useState(false);
  const status = response.status;
  const isRunning = status === 'queued' || status === 'exploring' || status === 'drafting';
  const activities = response.activities ?? [];
  const lastActivity = activities[activities.length - 1];

  return (
    <div className={showDivider ? 'space-y-3 border-t border-zinc-800/80 pt-5' : 'space-y-3'}>
      {/* Turn prompt bubble */}
      <div className="rounded-lg border border-zinc-800/90 bg-zinc-950/70 px-3 py-2">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
            Round #{round.index} · {round.kind}
          </span>
          <div className="flex items-center gap-1.5">
            <StatusBadge status={status} startedAt={response.startedAt} finishedAt={response.finishedAt} />
            {isRunning ? (
              <button
                type="button"
                onClick={() => void api.cancelMember(sessionId, round.id, memberId)}
                className="rounded border border-zinc-700 bg-zinc-800 p-0.5 text-zinc-300 hover:border-red-500/50 hover:text-red-300"
                title="Stop this turn"
              >
                <Square className="h-2.5 w-2.5" />
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void api.retryMember(sessionId, round.id, memberId)}
                className="rounded border border-zinc-700 bg-zinc-800 p-0.5 text-zinc-300 hover:border-indigo-500/50 hover:text-indigo-200"
                title="Retry this turn"
              >
                <RotateCcw className="h-2.5 w-2.5" />
              </button>
            )}
          </div>
        </div>
        <div className="mt-1">
          <PromptDisplay prompt={round.prompt} images={round.images} compact />
        </div>
      </div>

      {/* Collapsible tool activity bar */}
      {activities.length > 0 && (
        <div className="rounded-lg border border-zinc-800/60 bg-zinc-950/60 px-2.5 py-1.5 text-[11px]">
          <button
            type="button"
            onClick={() => setShowActivities((v) => !v)}
            className="flex w-full items-center gap-1.5 text-left text-zinc-400 hover:text-zinc-200"
          >
            {showActivities ? (
              <ChevronDown className="h-3 w-3 shrink-0" />
            ) : (
              <ChevronRight className="h-3 w-3 shrink-0" />
            )}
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

      {/* Response body */}
      {response.error && (
        <div className="flex items-start gap-2 rounded-lg border border-red-500/30 bg-red-500/10 p-2.5 text-xs text-red-300">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <span className="break-words">{response.error}</span>
        </div>
      )}
      {(response.content.trim() || (status !== 'error' && status !== 'cancelled')) &&
        (viewMode === 'raw' ? (
          <pre className="overflow-x-auto whitespace-pre-wrap rounded-lg border border-zinc-800 bg-zinc-950 p-3 font-mono text-xs leading-relaxed text-zinc-300">
            {response.content || 'Waiting for response…'}
          </pre>
        ) : (
          <MarkdownView content={response.content} />
        ))}
    </div>
  );
}

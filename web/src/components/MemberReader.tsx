import { useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronRight,
  Code2,
  Copy,
  Eye,
  ImagePlus,
  Maximize2,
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

interface MemberReaderProps {
  session: CouncilSession;
  member: CouncilMember;
}

export function MemberReader({ session, member }: MemberReaderProps) {
  const [viewMode, setViewMode] = useState<'preview' | 'raw'>('preview');
  const [copiedRoundId, setCopiedRoundId] = useState<string | null>(null);
  const [followUpPrompt, setFollowUpPrompt] = useState('');
  const [followUpImages, setFollowUpImages] = useState<AttachedImage[]>([]);
  const [uploadingImage, setUploadingImage] = useState(false);
  const [composerExpanded, setComposerExpanded] = useState(false);
  const [followUpScope, setFollowUpScope] = useState<'targeted' | 'broadcast'>('targeted');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);

  const handleUploadImages = async (files: File[]) => {
    if (files.length === 0) return;
    setUploadingImage(true);
    setError(null);
    try {
      const uploaded: AttachedImage[] = [];
      for (const f of files) {
        const { image } = await api.uploadImage(f);
        uploaded.push(image);
      }
      setFollowUpImages((prev) => [...prev, ...uploaded]);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setUploadingImage(false);
    }
  };

  const memberRounds = session.rounds
    .map((round) => ({ round, response: round.responses[member.id] }))
    .filter((entry): entry is { round: CouncilRound; response: MemberResponse } => Boolean(entry.response));

  const latest = memberRounds[memberRounds.length - 1];
  const latestStatus = latest?.response.status ?? 'queued';
  const isRunning = latestStatus === 'queued' || latestStatus === 'exploring' || latestStatus === 'drafting';

  const handleCopy = (roundId: string, content: string) => {
    void navigator.clipboard.writeText(content);
    setCopiedRoundId(roundId);
    setTimeout(() => setCopiedRoundId(null), 1500);
  };

  const handleSendFollowUp = async () => {
    if (!followUpPrompt.trim() && followUpImages.length === 0) return;
    setSending(true);
    setError(null);
    try {
      await api.dispatchRound(session.id, {
        prompt: followUpPrompt.trim(),
        images: followUpImages.length > 0 ? followUpImages : undefined,
        kind: followUpScope,
        targetMemberIds: followUpScope === 'broadcast' ? session.members.map((m) => m.id) : [member.id],
      });
      setFollowUpPrompt('');
      setFollowUpImages([]);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="flex h-full flex-col overflow-hidden">
      {/* Compact sticky member header */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-zinc-800/80 bg-zinc-900/40 px-6 py-2.5">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <AgentBadge agentId={member.agentId} />
          <span className="font-mono text-xs font-medium text-zinc-100">{member.model}</span>
          <ServedModelBadge requested={member.model} served={latest?.response.servedModel} />
          <StatusBadge
            status={latestStatus}
            startedAt={latest?.response.startedAt}
            finishedAt={latest?.response.finishedAt}
          />
          {latest?.round.gitGuard?.isGitRepo && latest.round.gitGuard.cleanAfter !== undefined && (
            latest.round.gitGuard.cleanAfter ? (
              <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[10px] text-emerald-300">
                <ShieldCheck className="h-3 w-3" /> Clean
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 rounded-full border border-red-500/40 bg-red-500/15 px-2 py-0.5 text-[10px] text-red-300">
                <ShieldAlert className="h-3 w-3" /> Changed
              </span>
            )
          )}
        </div>

        <div className="flex items-center gap-2">
          {/* Preview / Raw toggle */}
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

          {latest && (
            isRunning ? (
              <button
                type="button"
                onClick={() => void api.cancelMember(session.id, latest.round.id, member.id)}
                className="inline-flex items-center gap-1 rounded-md border border-zinc-700 bg-zinc-800 px-2.5 py-1 text-[11px] text-zinc-200 hover:border-red-500/50 hover:text-red-300"
              >
                <Square className="h-3 w-3" /> Cancel
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void api.retryMember(session.id, latest.round.id, member.id)}
                className="inline-flex items-center gap-1 rounded-md border border-zinc-700 bg-zinc-800 px-2.5 py-1 text-[11px] text-zinc-200 hover:border-indigo-500/50 hover:text-indigo-200"
              >
                <RotateCcw className="h-3 w-3" /> Retry
              </button>
            )
          )}

          {latest?.response.content && (
            <button
              type="button"
              onClick={() => handleCopy(latest.round.id, latest.response.content)}
              className="inline-flex items-center gap-1 rounded-md border border-zinc-700 bg-zinc-800 px-2.5 py-1 text-[11px] text-zinc-200 hover:text-white"
            >
              {copiedRoundId === latest.round.id ? (
                <Check className="h-3 w-3 text-emerald-400" />
              ) : (
                <Copy className="h-3 w-3" />
              )}
              {copiedRoundId === latest.round.id ? 'Copied' : 'Copy'}
            </button>
          )}
        </div>
      </div>

      {/* Full-width reading canvas */}
      <div className="flex-1 overflow-y-auto px-6 py-6">
        <div className="mx-auto max-w-4xl space-y-8">
          {memberRounds.length === 0 ? (
            <p className="text-sm text-zinc-500">This member has not participated in any round yet.</p>
          ) : (
            memberRounds.map(({ round, response }) => (
              <RoundSection
                key={round.id}
                round={round}
                response={response}
                viewMode={viewMode}
              />
            ))
          )}
        </div>
      </div>

      {/* Bottom follow-up composer */}
      <div className="shrink-0 border-t border-zinc-800 bg-zinc-900/50 px-6 py-3">
        <div className="mx-auto max-w-4xl space-y-2">
          <div className="flex items-center gap-2 text-[11px]">
            <span className="text-zinc-500">Follow-up target:</span>
            <button
              type="button"
              onClick={() => setFollowUpScope('targeted')}
              className={`rounded px-2 py-0.5 font-medium transition ${
                followUpScope === 'targeted'
                  ? 'bg-indigo-500/20 text-indigo-200 ring-1 ring-indigo-500/40'
                  : 'bg-zinc-800 text-zinc-400 hover:text-zinc-200'
              }`}
            >
              Only {member.label}
            </button>
            <button
              type="button"
              onClick={() => setFollowUpScope('broadcast')}
              className={`rounded px-2 py-0.5 font-medium transition ${
                followUpScope === 'broadcast'
                  ? 'bg-indigo-500/20 text-indigo-200 ring-1 ring-indigo-500/40'
                  : 'bg-zinc-800 text-zinc-400 hover:text-zinc-200'
              }`}
            >
              Broadcast to All ({session.members.length})
            </button>
          </div>

          {error && <div className="text-xs text-red-400">{error}</div>}

          {followUpImages.length > 0 && (
            <ImageThumbnailStrip
              images={followUpImages}
              size="sm"
              onRemove={(id) => setFollowUpImages((prev) => prev.filter((img) => img.id !== id))}
            />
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
                  void handleSendFollowUp();
                }
              }}
              rows={2}
              placeholder={
                followUpScope === 'targeted'
                  ? `Ask ${member.label} a targeted follow-up (⌘V to paste screenshot)…`
                  : `Broadcast a follow-up to all ${session.members.length} members (⌘V to paste screenshot)…`
              }
              className="flex-1 rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-xs text-zinc-100 placeholder:text-zinc-500 focus:border-indigo-500 focus:outline-none"
            />
            <button
              type="button"
              disabled={sending || uploadingImage || (!followUpPrompt.trim() && followUpImages.length === 0)}
              onClick={() => void handleSendFollowUp()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-500 disabled:opacity-45"
            >
              <Send className="h-3.5 w-3.5" />
              {followUpScope === 'targeted' ? 'Send' : 'Broadcast'}
            </button>
          </div>
        </div>
      </div>

      {composerExpanded && (
        <ExpandableComposerModal
          title={
            followUpScope === 'targeted'
              ? `Follow-up to ${member.label}`
              : `Broadcast Follow-up to All (${session.members.length})`
          }
          value={followUpPrompt}
          onChange={setFollowUpPrompt}
          placeholder={
            followUpScope === 'targeted'
              ? `Ask ${member.label} a targeted follow-up (⌘V to paste screenshot)…`
              : `Broadcast a follow-up to all ${session.members.length} members (⌘V to paste screenshot)…`
          }
          submitLabel={followUpScope === 'targeted' ? 'Send' : 'Broadcast'}
          canSubmit={!sending && !uploadingImage && (Boolean(followUpPrompt.trim()) || followUpImages.length > 0)}
          onSubmit={() => void handleSendFollowUp()}
          onClose={() => setComposerExpanded(false)}
          images={followUpImages}
          uploadingImage={uploadingImage}
          onUploadImages={(files) => void handleUploadImages(files)}
          onRemoveImage={(id) => setFollowUpImages((prev) => prev.filter((img) => img.id !== id))}
          error={error}
        />
      )}
    </div>
  );
}

function RoundSection({
  round,
  response,
  viewMode,
}: {
  round: CouncilRound;
  response: MemberResponse;
  viewMode: 'preview' | 'raw';
}) {
  const [showActivities, setShowActivities] = useState(false);
  const activities = response.activities ?? [];
  const lastActivity = activities[activities.length - 1];

  return (
    <article className="space-y-4">
      {/* Prompt box */}
      <div className="rounded-xl border border-zinc-800/90 bg-zinc-900/50 px-4 py-3">
        <div className="flex items-center justify-between gap-2 text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
          <span>
            Round #{round.index} · {round.kind}
          </span>
          <StatusBadge status={response.status} startedAt={response.startedAt} finishedAt={response.finishedAt} />
        </div>
        <div className="mt-1">
          <PromptDisplay prompt={round.prompt} images={round.images} />
        </div>
      </div>

      {/* Collapsible tool activity bar */}
      {activities.length > 0 && (
        <div className="rounded-lg border border-zinc-800/80 bg-zinc-950/70 px-3 py-2 text-[11px]">
          <button
            type="button"
            onClick={() => setShowActivities((v) => !v)}
            className="flex w-full items-center gap-1.5 text-left text-zinc-400 hover:text-zinc-200"
          >
            {showActivities ? (
              <ChevronDown className="h-3.5 w-3.5 shrink-0" />
            ) : (
              <ChevronRight className="h-3.5 w-3.5 shrink-0" />
            )}
            <Terminal className="h-3.5 w-3.5 shrink-0 text-zinc-500" />
            <span className="shrink-0 font-mono text-[10px] text-zinc-500">{activities.length} steps</span>
            {lastActivity && <span className="truncate font-mono text-[11px] text-zinc-400">{lastActivity.summary}</span>}
          </button>
          {showActivities && (
            <div className="mt-2 max-h-56 space-y-1 overflow-y-auto border-t border-zinc-800/70 pt-2 font-mono text-[11px] text-zinc-400">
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

      {/* Error banner */}
      {response.error && (
        <div className="flex items-start gap-2 rounded-lg border border-red-500/30 bg-red-500/10 p-3 text-xs text-red-300">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <span className="break-words">{response.error}</span>
        </div>
      )}

      {/* Content */}
      {(response.content.trim() || (response.status !== 'error' && response.status !== 'cancelled')) && (
        viewMode === 'preview' ? (
          <MarkdownView content={response.content} />
        ) : (
          <pre className="whitespace-pre-wrap rounded-xl border border-zinc-800 bg-zinc-900/60 p-4 font-mono text-xs leading-relaxed text-zinc-200">
            {response.content}
          </pre>
        )
      )}
    </article>
  );
}

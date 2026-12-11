import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronRight,
  Code2,
  Copy,
  Download,
  Eye,
  EyeOff,
  ImagePlus,
  Maximize2,
  Minimize2,
  RotateCcw,
  Scale,
  Send,
  ShieldAlert,
  ShieldCheck,
  Square,
  Terminal,
  Trash2,
  X,
} from 'lucide-react';
import type { AgentInfo, AttachedImage, CouncilSession, LeaderReview } from '@shared/types';
import { api } from '../api/client';
import { buildLeaderPath, buildMemberPath } from '../hooks/useRoute';
import { AgentPicker, type SelectedAgentMember } from './AgentPicker';
import { ConfirmDialog } from './ConfirmDialog';
import { ExpandableComposerModal } from './ExpandableComposerModal';
import { MarkdownView } from './MarkdownView';
import { extractPastedImages, ImageThumbnailStrip, PromptDisplay } from './PromptDisplay';
import { AgentBadge, ServedModelBadge, StatusBadge } from './StatusBadge';

interface LeaderLauncherProps {
  session: CouncilSession;
  agents: AgentInfo[];
  defaultJudgePrompt: string;
  onReviewsCreated: (reviews: LeaderReview[]) => void;
}

export function LeaderLauncher({
  session,
  agents,
  defaultJudgePrompt,
  onReviewsCreated,
}: LeaderLauncherProps) {
  const [selectedLeaders, setSelectedLeaders] = useState<SelectedAgentMember[]>([]);
  const [blindMode, setBlindMode] = useState(true);
  const [includePartialResponses, setIncludePartialResponses] = useState(false);
  const [judgePrompt, setJudgePrompt] = useState(defaultJudgePrompt);
  const [promptTouched, setPromptTouched] = useState(false);
  const [promptExpanded, setPromptExpanded] = useState(false);
  const [previewSection, setPreviewSection] = useState<'context' | 'proposals' | null>(null);
  const [previewMode, setPreviewMode] = useState<'preview' | 'raw'>('preview');
  const [previewCopied, setPreviewCopied] = useState(false);
  const [runningJudge, setRunningJudge] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (defaultJudgePrompt && !promptTouched) {
      setJudgePrompt(defaultJudgePrompt);
    }
  }, [defaultJudgePrompt, promptTouched]);

  useEffect(() => {
    if (!promptExpanded && !previewSection) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (previewSection) setPreviewSection(null);
        else setPromptExpanded(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [promptExpanded, previewSection]);

  const completedMembersCount = session.members.filter((m) =>
    session.rounds.some((r) => r.responses[m.id]?.status === 'done' && r.responses[m.id]?.content.trim()),
  ).length;

  const partialMembersCount = session.members.filter((m) => {
    const hasDone = session.rounds.some(
      (r) => r.responses[m.id]?.status === 'done' && r.responses[m.id]?.content.trim(),
    );
    const hasPartial = session.rounds.some(
      (r) => r.responses[m.id] && r.responses[m.id].status !== 'done' && r.responses[m.id].content.trim(),
    );
    return !hasDone && hasPartial;
  }).length;

  const eligibleMembersCount = includePartialResponses
    ? completedMembersCount + partialMembersCount
    : completedMembersCount;

  const attachedImageCount = session.rounds.reduce((sum, r) => sum + (r.images?.length ?? 0), 0);
  const blindPreviewLabels = Array.from({ length: Math.min(eligibleMembersCount, 3) }, (_, i) =>
    String.fromCharCode(65 + i),
  ).join('/');
  const isPromptModified = Boolean(defaultJudgePrompt && judgePrompt.trim() !== defaultJudgePrompt.trim());

  const buildContextPreview = () => {
    const initialRound = session.rounds.find((r) => r.index === 1) ?? session.rounds[0];
    if (!initialRound) return '# Original Prompt\n\n(No prompt yet)';
    return `# Original Prompt\n\n${initialRound.prompt.trim()}`;
  };

  const buildProposalsPreview = () => {
    const isEligible = (resp?: { status: string; content: string }) => {
      if (!resp || !resp.content.trim()) return false;
      return includePartialResponses ? true : resp.status === 'done';
    };
    const initialRound = session.rounds.find((r) => r.index === 1) ?? session.rounds[0];
    const hasFollowUps = session.rounds.some((r) => r.id !== initialRound?.id);
    const hasTargeted = session.rounds.some((r) => r.kind === 'targeted');
    const participating = session.members.filter((m) => session.rounds.some((r) => isEligible(r.responses[m.id])));
    const blocks = participating.map((m, idx) => {
      const letter = String.fromCharCode(65 + idx);
      const label = blindMode ? `Proposal ${letter}` : `${m.label} (${m.agentId}/${m.model})`;
      const chunks: string[] = [];
      let anyPartial = false;
      for (const r of session.rounds) {
        const resp = r.responses[m.id];
        if (!isEligible(resp)) continue;
        const isPartial = resp.status !== 'done';
        if (isPartial) anyPartial = true;
        const banner = isPartial
          ? `> ⚠️ **[DEGRADED / PARTIAL RESPONSE — status: \`${resp.status}\`]**\n\n`
          : '';
        if (r.id === initialRound?.id) {
          if (hasFollowUps) {
            chunks.push(`### Round #${r.index} — ${label}\n\n${banner}${resp.content.trim()}`);
          } else {
            chunks.push(`${banner}${resp.content.trim()}`);
          }
        } else {
          chunks.push(
            `### Round #${r.index} — User Follow-up (${r.kind})\n${r.prompt.trim()}\n\n### Round #${r.index} — ${label}\n\n${banner}${resp.content.trim()}`,
          );
        }
      }
      const turnBadge = hasFollowUps ? ` (${chunks.length} ${chunks.length === 1 ? 'turn' : 'turns'})` : '';
      return `## ${label}${turnBadge}${anyPartial ? ' [DEGRADED / PARTIAL]' : ''}\n\n${chunks.join('\n\n')}`;
    });
    const fairnessNote = hasTargeted
      ? '> Note: Targeted follow-up questions appear only inside the specific participant’s conversation where they were asked. Do NOT penalize other participants for follow-up questions they were never asked.\n\n'
      : '';
    return `# Council Conversations (${participating.length})\n\n${fairnessNote}${blocks.join('\n\n---\n\n')}`;
  };

  const previewContent =
    previewSection === 'context'
      ? buildContextPreview()
      : previewSection === 'proposals'
        ? buildProposalsPreview()
        : '';

  const handleRunJudge = async () => {
    if (selectedLeaders.length === 0) return setError('Select at least one Leader LLM.');
    setRunningJudge(true);
    setError(null);
    try {
      const { reviews } = await api.runJudge(session.id, {
        leaders: selectedLeaders.map((l) => ({ agentId: l.agentId, model: l.model, label: l.label })),
        blindMode,
        judgePrompt: judgePrompt.trim() || undefined,
        includePartialResponses,
      });
      onReviewsCreated(reviews);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setRunningJudge(false);
    }
  };

  return (
    <div className="h-full overflow-y-auto px-6 py-8">
      <div className="mx-auto max-w-5xl space-y-5">
        <div>
          <h3 className="flex items-center gap-2 text-lg font-semibold text-zinc-100">
            <Scale className="h-5 w-5 text-indigo-400" />
            Run New Leader Review &amp; Synthesis
          </h3>
          <p className="mt-1 text-xs text-zinc-400">
            Select 1 or multiple Leaders (using local CLI subscriptions) to compare all responses, surface unique blind spots &amp; trade-offs, and synthesize the strongest answer.
          </p>
        </div>

        <div className="space-y-4 rounded-xl border border-zinc-800 bg-zinc-900/50 p-5">
          <AgentPicker
            agents={agents}
            selected={selectedLeaders}
            onChange={setSelectedLeaders}
            title="Select Leader LLM(s)"
            subtitle="Pick one Leader for fast synthesis, or multiple top models to cross-review each other's verdicts."
          />

          <div className="space-y-3 border-t border-zinc-800/80 pt-3">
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

            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-medium text-zinc-200">Leader Review Prompt</span>
                  {judgePrompt.trim() && (
                    <span className="font-mono text-[10px] text-zinc-500">
                      {judgePrompt.trim().length.toLocaleString()} chars
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-1.5">
                  {isPromptModified && (
                    <button
                      type="button"
                      onClick={() => {
                        setPromptTouched(false);
                        setJudgePrompt(defaultJudgePrompt);
                      }}
                      className="inline-flex items-center gap-1 rounded-md border border-zinc-700/80 bg-zinc-900 px-2 py-0.5 text-[11px] text-zinc-300 transition hover:border-indigo-500/60 hover:text-indigo-200"
                      title="Restore the default universal comparison prompt"
                    >
                      <RotateCcw className="h-3 w-3" />
                      Reset Default
                    </button>
                  )}
                  {judgePrompt.trim() && (
                    <button
                      type="button"
                      onClick={() => {
                        setPromptTouched(true);
                        setJudgePrompt('');
                      }}
                      className="rounded-md border border-zinc-700/80 bg-zinc-900 px-2 py-0.5 text-[11px] text-zinc-400 transition hover:border-zinc-500 hover:text-zinc-200"
                    >
                      Clear
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setPromptExpanded(true)}
                    className="inline-flex items-center gap-1 rounded-md border border-zinc-700/80 bg-zinc-900 px-2.5 py-0.5 text-[11px] font-medium text-zinc-300 transition hover:border-indigo-500/60 hover:text-indigo-200"
                    title="Expand Leader Prompt to full-screen editor"
                  >
                    <Maximize2 className="h-3 w-3" />
                    Expand
                  </button>
                </div>
              </div>
              <textarea
                value={judgePrompt}
                onChange={(e) => {
                  setPromptTouched(true);
                  setJudgePrompt(e.target.value);
                }}
                rows={7}
                placeholder="Write custom instructions for the Leader (if left empty, the default universal comparison prompt is used automatically)…"
                className="min-h-[160px] w-full resize-y rounded-lg border border-zinc-700 bg-zinc-950 p-3 text-xs leading-relaxed text-zinc-200 placeholder:text-zinc-600 focus:border-indigo-500 focus:outline-none"
              />

              {/* Transparent visual pipeline showing exact prompt assembly sent to Leader via stdin */}
              <div className="rounded-lg border border-zinc-800/90 bg-zinc-950/70 px-3 py-2.5">
                <div className="mb-2 flex items-center justify-between text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                  <span>How the Leader Input Is Assembled (Auto-Sent via stdin)</span>
                  {attachedImageCount > 0 && (
                    <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 font-mono normal-case text-emerald-300">
                      + {attachedImageCount} attached image{attachedImageCount > 1 ? 's' : ''}
                    </span>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                  <button
                    type="button"
                    onClick={() => setPromptExpanded(true)}
                    className="group flex items-center gap-1.5 rounded-md border border-indigo-500/40 bg-indigo-500/10 px-2.5 py-1.5 text-left text-indigo-200 transition hover:border-indigo-400/70 hover:bg-indigo-500/15"
                    title="Click to expand & edit Leader prompt"
                  >
                    <span className="flex h-4 w-4 items-center justify-center rounded-full bg-indigo-500/30 font-mono text-[10px] font-bold">
                      1
                    </span>
                    <div>
                      <div className="font-medium leading-tight">Your Leader Prompt</div>
                      <div className="text-[10px] text-indigo-300/75">
                        {judgePrompt.trim() ? 'Editable above' : 'Default rubric fallback'}
                      </div>
                    </div>
                  </button>

                  <span className="px-0.5 font-mono text-xs text-zinc-600">+</span>

                  <button
                    type="button"
                    onClick={() => {
                      setPreviewMode('preview');
                      setPreviewSection('context');
                    }}
                    className="group flex items-center gap-2 rounded-md border border-zinc-800 bg-zinc-900/90 px-2.5 py-1.5 text-left text-zinc-300 transition hover:border-indigo-500/50 hover:bg-zinc-900 hover:text-zinc-100"
                    title="Click to inspect read-only Original Prompt"
                  >
                    <span className="flex h-4 w-4 items-center justify-center rounded-full bg-zinc-800 font-mono text-[10px] font-bold text-zinc-400 group-hover:bg-indigo-500/25 group-hover:text-indigo-200">
                      2
                    </span>
                    <div>
                      <div className="font-mono text-[11px] font-medium leading-tight text-zinc-200">
                        # Original Prompt
                      </div>
                      <div className="text-[10px] text-zinc-500">
                        Shared Round #1 question · Click to inspect
                      </div>
                    </div>
                    <Eye className="h-3.5 w-3.5 shrink-0 text-zinc-500 transition group-hover:text-indigo-300" />
                  </button>

                  <span className="px-0.5 font-mono text-xs text-zinc-600">+</span>

                  <button
                    type="button"
                    onClick={() => {
                      setPreviewMode('preview');
                      setPreviewSection('proposals');
                    }}
                    className="group flex items-center gap-2 rounded-md border border-zinc-800 bg-zinc-900/90 px-2.5 py-1.5 text-left text-zinc-300 transition hover:border-indigo-500/50 hover:bg-zinc-900 hover:text-zinc-100"
                    title="Click to inspect read-only Council Conversations payload"
                  >
                    <span className="flex h-4 w-4 items-center justify-center rounded-full bg-zinc-800 font-mono text-[10px] font-bold text-zinc-400 group-hover:bg-indigo-500/25 group-hover:text-indigo-200">
                      3
                    </span>
                    <div>
                      <div className="font-mono text-[11px] font-medium leading-tight text-zinc-200">
                        # Council Conversations ({eligibleMembersCount})
                      </div>
                      <div className="text-[10px] text-zinc-500">
                        Per-member full history ({session.rounds.length} {session.rounds.length === 1 ? 'round' : 'rounds'}) ·{' '}
                        {blindMode
                          ? `Blind (${blindPreviewLabels ? `Proposal ${blindPreviewLabels}${eligibleMembersCount > 3 ? '/…' : ''}` : 'A/B'})`
                          : 'Named'}{' '}
                        · Click to inspect
                      </div>
                    </div>
                    <Eye className="h-3.5 w-3.5 shrink-0 text-zinc-500 transition group-hover:text-indigo-300" />
                  </button>
                </div>
              </div>
            </div>
          </div>

          {error && (
            <div className="flex items-center gap-2 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-300">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              {error}
            </div>
          )}

          <div className="flex items-center justify-between pt-1">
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
                : `Run ${selectedLeaders.length > 1 ? `${selectedLeaders.length} Leaders` : 'Leader'} Review`}
            </button>
          </div>
        </div>
      </div>

      {/* Read-only preview modal for auto-appended Leader input sections (#2 Context / #3 Proposals) */}
      {previewSection && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs"
          onClick={() => setPreviewSection(null)}
        >
          <div
            className="flex h-[85vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-zinc-800 bg-zinc-950 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-zinc-800 px-5 py-3.5">
              <div className="flex items-center gap-2">
                <span className="flex h-5 w-5 items-center justify-center rounded-full bg-indigo-500/20 font-mono text-[11px] font-bold text-indigo-300">
                  {previewSection === 'context' ? '2' : '3'}
                </span>
                <div>
                  <h4 className="font-mono text-sm font-semibold text-zinc-100">
                    {previewSection === 'context'
                      ? '# Original Prompt'
                      : `# Council Conversations (${eligibleMembersCount})`}
                  </h4>
                  <p className="text-[11px] text-zinc-500">
                    Read-only preview · {previewContent.length.toLocaleString()} chars
                    {previewSection === 'proposals' && blindMode
                      ? ' · Actual Proposal A/B order is randomly shuffled when launched'
                      : ''}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <div className="inline-flex rounded-md border border-zinc-800 bg-zinc-900 p-0.5">
                  <button
                    type="button"
                    onClick={() => setPreviewMode('preview')}
                    className={`inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-medium ${
                      previewMode === 'preview' ? 'bg-zinc-800 text-zinc-100' : 'text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    <Eye className="h-3 w-3" /> Preview
                  </button>
                  <button
                    type="button"
                    onClick={() => setPreviewMode('raw')}
                    className={`inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-medium ${
                      previewMode === 'raw' ? 'bg-zinc-800 text-zinc-100' : 'text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    <Code2 className="h-3 w-3" /> Raw
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    void navigator.clipboard.writeText(previewContent);
                    setPreviewCopied(true);
                    setTimeout(() => setPreviewCopied(false), 1500);
                  }}
                  className="inline-flex items-center gap-1 rounded-md border border-zinc-700 bg-zinc-900 px-2.5 py-1 text-[11px] font-medium text-zinc-200 hover:bg-zinc-800"
                >
                  {previewCopied ? <Check className="h-3 w-3 text-emerald-400" /> : <Copy className="h-3 w-3" />}
                  {previewCopied ? 'Copied' : 'Copy'}
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewSection(null)}
                  className="rounded p-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
                  title="Close (Esc)"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-5">
              {previewMode === 'preview' ? (
                <div className="mx-auto max-w-3xl">
                  <MarkdownView content={previewContent} />
                </div>
              ) : (
                <pre className="whitespace-pre-wrap rounded-xl border border-zinc-800 bg-zinc-900/60 p-4 font-mono text-xs leading-relaxed text-zinc-200">
                  {previewContent}
                </pre>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Expanded fullscreen Judge Prompt editor */}
      {promptExpanded && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs"
          onClick={() => setPromptExpanded(false)}
        >
          <div
            className="flex h-[88vh] w-full max-w-5xl flex-col gap-3 rounded-2xl border border-zinc-800 bg-zinc-950 p-5 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Scale className="h-4 w-4 text-indigo-400" />
                <span className="text-sm font-semibold text-zinc-100">Leader Review Prompt</span>
                <span className="font-mono text-[11px] text-zinc-500">
                  {judgePrompt.length.toLocaleString()} chars
                </span>
              </div>
              <div className="flex items-center gap-1.5">
                {isPromptModified && (
                  <button
                    type="button"
                    onClick={() => {
                      setPromptTouched(false);
                      setJudgePrompt(defaultJudgePrompt);
                    }}
                    className="inline-flex items-center gap-1 rounded-md border border-zinc-700/80 bg-zinc-900 px-2.5 py-1 text-[11px] text-zinc-300 transition hover:border-indigo-500/60 hover:text-indigo-200"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    Reset Default
                  </button>
                )}
                {judgePrompt.trim() && (
                  <button
                    type="button"
                    onClick={() => {
                      setPromptTouched(true);
                      setJudgePrompt('');
                    }}
                    className="rounded-md border border-zinc-700/80 bg-zinc-900 px-2.5 py-1 text-[11px] text-zinc-400 transition hover:border-zinc-500 hover:text-zinc-200"
                  >
                    Clear
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setPromptExpanded(false)}
                  className="inline-flex items-center gap-1 rounded-md border border-zinc-700/80 bg-zinc-900 px-2.5 py-1 text-[11px] font-medium text-zinc-300 transition hover:border-zinc-500 hover:text-zinc-100"
                  title="Minimize editor (Esc)"
                >
                  <Minimize2 className="h-3.5 w-3.5" />
                  Minimize
                </button>
              </div>
            </div>

            <textarea
              value={judgePrompt}
              onChange={(e) => {
                setPromptTouched(true);
                setJudgePrompt(e.target.value);
              }}
              placeholder="Write custom instructions for the Leader (if left empty, the default universal comparison prompt is used automatically)…"
              className="min-h-0 flex-1 resize-none rounded-lg border border-zinc-700 bg-zinc-950 p-3.5 text-sm leading-relaxed text-zinc-100 placeholder:text-zinc-600 focus:border-indigo-500 focus:outline-none"
            />

            <div className="flex items-center justify-between">
              <span className="text-xs text-zinc-500">
                Evaluating <strong className="text-zinc-300">{eligibleMembersCount}</strong> proposal(s) across{' '}
                <strong className="text-zinc-300">{session.rounds.length}</strong> round(s) · Press{' '}
                <kbd className="rounded bg-zinc-800 px-1.5 py-0.5 font-mono text-[10px] text-zinc-400">Esc</kbd> to minimize
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setPromptExpanded(false)}
                  className="rounded-lg border border-zinc-700 px-3 py-1.5 text-xs font-medium text-zinc-300 hover:bg-zinc-800"
                >
                  Done
                </button>
                <button
                  type="button"
                  disabled={runningJudge || selectedLeaders.length === 0 || eligibleMembersCount === 0}
                  onClick={() => {
                    setPromptExpanded(false);
                    void handleRunJudge();
                  }}
                  className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-indigo-500 disabled:cursor-not-allowed disabled:opacity-45"
                >
                  <Scale className="h-3.5 w-3.5" />
                  {runningJudge
                    ? 'Launching Leader(s)…'
                    : `Run ${selectedLeaders.length > 1 ? `${selectedLeaders.length} Leaders` : 'Leader'} Review`}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

interface LeaderReaderProps {
  session: CouncilSession;
  review: LeaderReview;
  onExport: () => void;
  onDeleted: () => void;
  onNavigate: (path: string) => void;
}

export function LeaderReader({ session, review, onExport, onDeleted, onNavigate }: LeaderReaderProps) {
  const [viewMode, setViewMode] = useState<'preview' | 'raw'>('preview');
  const [revealMapping, setRevealMapping] = useState(true);
  const [showJudgePrompt, setShowJudgePrompt] = useState(false);
  const [expandedActivityTurnId, setExpandedActivityTurnId] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [copied, setCopied] = useState(false);
  const [chatInput, setChatInput] = useState('');
  const [chatImages, setChatImages] = useState<AttachedImage[]>([]);
  const [uploadingImage, setUploadingImage] = useState(false);
  const [chatExpanded, setChatExpanded] = useState(false);
  const [sending, setSending] = useState(false);
  const [chatErr, setChatErr] = useState<string | null>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);

  const firstRound = session.rounds[0];

  const handleUploadImages = async (files: File[]) => {
    if (files.length === 0) return;
    setUploadingImage(true);
    setChatErr(null);
    try {
      const uploaded: AttachedImage[] = [];
      for (const f of files) {
        const { image } = await api.uploadImage(f);
        uploaded.push(image);
      }
      setChatImages((prev) => [...prev, ...uploaded]);
    } catch (err) {
      setChatErr((err as Error).message);
    } finally {
      setUploadingImage(false);
    }
  };

  const lastTurn = review.turns[review.turns.length - 1];
  const isRunning =
    lastTurn?.role === 'leader' &&
    (lastTurn.status === 'queued' || lastTurn.status === 'exploring' || lastTurn.status === 'drafting');

  const latestLeaderContent =
    [...review.turns].reverse().find((t) => t.role === 'leader' && t.content.trim())?.content ?? '';

  const handleCopy = () => {
    if (!latestLeaderContent) return;
    void navigator.clipboard.writeText(latestLeaderContent);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  const handleDelete = async () => {
    await api.deleteLeaderReview(session.id, review.id);
    onDeleted();
  };

  const handleSendChat = async () => {
    if (!chatInput.trim() && chatImages.length === 0) return;
    setSending(true);
    setChatErr(null);
    try {
      await api.followUpLeader(
        session.id,
        review.id,
        chatInput.trim(),
        chatImages.length > 0 ? chatImages : undefined,
      );
      setChatInput('');
      setChatImages([]);
    } catch (err) {
      setChatErr((err as Error).message);
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="flex h-full flex-col overflow-hidden">
      {/* Compact sticky Leader header */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-zinc-800/80 bg-zinc-900/40 px-6 py-2.5">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <Scale className="h-4 w-4 text-indigo-400" />
          <AgentBadge agentId={review.leader.agentId} />
          <span className="font-mono text-xs font-medium text-zinc-100">{review.leader.model}</span>
          <ServedModelBadge requested={review.leader.model} served={lastTurn?.servedModel} />
          {review.blindMode && (
            <span className="rounded bg-zinc-800 px-1.5 py-0.5 text-[10px] text-zinc-400">Blind</span>
          )}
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

          {isRunning && lastTurn ? (
            <button
              type="button"
              onClick={() => void api.cancelLeaderTurn(session.id, review.id, lastTurn.id)}
              className="inline-flex items-center gap-1 rounded-md border border-zinc-700 bg-zinc-800 px-2 py-1 text-[11px] text-zinc-200 hover:border-red-500/50 hover:text-red-300"
              title="Cancel Leader run"
            >
              <Square className="h-3 w-3" /> Cancel
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void api.retryLeaderReview(session.id, review.id)}
              className="rounded-md border border-zinc-700 bg-zinc-800 p-1.5 text-zinc-300 hover:border-indigo-500/50 hover:text-indigo-200"
              title="Retry this Leader review"
            >
              <RotateCcw className="h-3.5 w-3.5" />
            </button>
          )}

          {latestLeaderContent && (
            <button
              type="button"
              onClick={handleCopy}
              className="rounded-md border border-zinc-700 bg-zinc-800 p-1.5 text-zinc-300 hover:text-zinc-100"
              title="Copy latest Leader Markdown"
            >
              {copied ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
            </button>
          )}

          <button
            type="button"
            onClick={onExport}
            className="inline-flex items-center gap-1 rounded-md border border-zinc-700 bg-zinc-800 px-2.5 py-1 text-[11px] font-medium text-zinc-200 hover:border-indigo-500/50 hover:text-indigo-200"
          >
            <Download className="h-3 w-3" /> Export
          </button>

          <button
            type="button"
            onClick={() => setConfirmDelete(true)}
            className="rounded-md border border-zinc-700 bg-zinc-800 p-1.5 text-zinc-400 hover:border-red-500/50 hover:text-red-300"
            title="Delete this Leader review"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Blind mapping legend (clickable links straight to each member's reader!) */}
      {review.blindMode && (
        <div className="shrink-0 border-b border-zinc-800/70 bg-zinc-950/80 px-6 py-2 text-[11px]">
          <div className="mx-auto flex max-w-4xl flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-zinc-500">Blind Mapping:</span>
              {revealMapping &&
                Object.entries(review.proposalMapping).map(([alias, mid]) => {
                  const m = session.members.find((x) => x.id === mid);
                  const href = buildMemberPath(session.id, mid);
                  return (
                    <a
                      key={alias}
                      href={href}
                      onClick={(e) => {
                        if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
                        e.preventDefault();
                        onNavigate(href);
                      }}
                      className="inline-flex items-center gap-1 rounded border border-zinc-800 bg-zinc-900 px-2 py-0.5 text-[11px] text-zinc-300 transition hover:border-indigo-500/50 hover:text-indigo-200"
                      title="Open this member's full proposal"
                    >
                      <strong className="text-indigo-300">{alias}</strong>
                      <span className="text-zinc-600">→</span>
                      <span>{m ? m.label : mid}</span>
                    </a>
                  );
                })}
            </div>
            <button
              type="button"
              onClick={() => setRevealMapping((v) => !v)}
              className="inline-flex items-center gap-1 text-zinc-500 hover:text-zinc-200"
            >
              {revealMapping ? <EyeOff className="h-3 w-3" /> : <Eye className="h-3 w-3" />}
              {revealMapping ? 'Hide' : 'Reveal'}
            </button>
          </div>
        </div>
      )}

      {/* Generous full-height reading canvas */}
      <div className="flex-1 overflow-y-auto px-6 py-6">
        <div className="mx-auto max-w-4xl space-y-6">
          {/* Transparent context card: Original Prompt + optional Leader Review instructions */}
          {firstRound && (
            <div className="rounded-xl border border-zinc-800/90 bg-zinc-900/50 px-4 py-3">
              <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                <span>
                  Original Prompt · {Object.keys(review.proposalMapping).length} proposal(s) across{' '}
                  {review.includedRoundIds.length || session.rounds.length} round(s)
                </span>
                {review.judgePrompt && (
                  <button
                    type="button"
                    onClick={() => setShowJudgePrompt((v) => !v)}
                    className="inline-flex items-center gap-1 normal-case tracking-normal text-[11px] font-medium text-indigo-400 hover:text-indigo-300"
                  >
                    {showJudgePrompt ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />}
                    {showJudgePrompt ? 'Hide Leader Prompt' : 'View Leader Prompt'}
                  </button>
                )}
              </div>
              <div className="mt-1.5">
                <PromptDisplay prompt={firstRound.prompt} images={firstRound.images} />
              </div>
              {showJudgePrompt && review.judgePrompt && (
                <div className="mt-3 border-t border-zinc-800/80 pt-2.5">
                  <div className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                    Leader Review Instructions
                  </div>
                  <pre className="max-h-56 overflow-y-auto whitespace-pre-wrap rounded-lg border border-zinc-800 bg-zinc-950 p-2.5 font-mono text-[11px] leading-relaxed text-zinc-300">
                    {review.judgePrompt}
                  </pre>
                </div>
              )}
            </div>
          )}

          {review.turns.map((turn, idx) => {
            const activities = turn.activities ?? [];
            const expanded = expandedActivityTurnId === turn.id;
            return (
              <div key={turn.id}>
                {turn.role === 'user' ? (
                  <div className="rounded-xl border border-indigo-500/30 bg-indigo-500/10 px-4 py-3">
                    <div className="text-[10px] font-semibold uppercase tracking-wider text-indigo-300">
                      Your Follow-up to Leader
                    </div>
                    <div className="mt-1">
                      <PromptDisplay prompt={turn.content} images={turn.images} />
                    </div>
                  </div>
                ) : (
                  <div className="space-y-3">
                    {idx > 0 && (
                      <div className="flex items-center gap-2 text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                        <span>Leader Reply</span>
                        {turn.status && (
                          <StatusBadge status={turn.status} startedAt={turn.startedAt} finishedAt={turn.finishedAt} />
                        )}
                      </div>
                    )}

                    {activities.length > 0 && (
                      <div className="rounded-lg border border-zinc-800/80 bg-zinc-950/70 px-3 py-2 text-[11px]">
                        <button
                          type="button"
                          onClick={() => setExpandedActivityTurnId(expanded ? null : turn.id)}
                          className="flex w-full items-center gap-1.5 text-left text-zinc-400 hover:text-zinc-200"
                        >
                          {expanded ? (
                            <ChevronDown className="h-3.5 w-3.5 shrink-0" />
                          ) : (
                            <ChevronRight className="h-3.5 w-3.5 shrink-0" />
                          )}
                          <Terminal className="h-3.5 w-3.5 shrink-0 text-zinc-500" />
                          <span className="shrink-0 font-mono text-[10px] text-zinc-500">
                            {activities.length} steps
                          </span>
                          <span className="truncate font-mono text-[11px] text-zinc-400">
                            {activities[activities.length - 1]?.summary}
                          </span>
                        </button>
                        {expanded && (
                          <div className="mt-2 max-h-56 space-y-1 overflow-y-auto border-t border-zinc-800/70 pt-2 font-mono text-[11px] text-zinc-400">
                            {activities.map((a, i) => (
                              <div key={i} className="flex gap-2">
                                <span className="shrink-0 text-zinc-600">[{a.kind}]</span>
                                <span className="break-all">{a.summary}</span>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )}

                    {turn.error && (
                      <div className="flex items-start gap-2 rounded-lg border border-red-500/30 bg-red-500/10 p-3 text-xs text-red-300">
                        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                        <span>{turn.error}</span>
                      </div>
                    )}

                    {(turn.content.trim() || (turn.status !== 'error' && turn.status !== 'cancelled')) && (
                      viewMode === 'preview' ? (
                        <MarkdownView content={turn.content} />
                      ) : (
                        <pre className="whitespace-pre-wrap rounded-xl border border-zinc-800 bg-zinc-900/60 p-4 font-mono text-xs leading-relaxed text-zinc-200">
                          {turn.content}
                        </pre>
                      )
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Bottom interactive follow-up input */}
      <div className="shrink-0 border-t border-zinc-800 bg-zinc-900/50 px-6 py-3">
        <div className="mx-auto max-w-4xl space-y-2">
          {chatErr && <div className="text-xs text-red-400">{chatErr}</div>}
          {chatImages.length > 0 && (
            <ImageThumbnailStrip
              images={chatImages}
              size="sm"
              onRemove={(id) => setChatImages((prev) => prev.filter((img) => img.id !== id))}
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
              disabled={isRunning || uploadingImage}
              onClick={() => imageInputRef.current?.click()}
              className="rounded-lg border border-zinc-700 bg-zinc-900 p-2 text-zinc-400 transition hover:border-indigo-500/60 hover:text-indigo-200 disabled:opacity-45"
              title="Attach image (or press ⌘V to paste screenshot)"
            >
              <ImagePlus className="h-4 w-4" />
            </button>
            <button
              type="button"
              disabled={isRunning}
              onClick={() => setChatExpanded(true)}
              className="rounded-lg border border-zinc-700 bg-zinc-900 p-2 text-zinc-400 transition hover:border-indigo-500/60 hover:text-indigo-200 disabled:opacity-45"
              title="Expand follow-up editor"
            >
              <Maximize2 className="h-4 w-4" />
            </button>
            <textarea
              value={chatInput}
              onChange={(e) => setChatInput(e.target.value)}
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
                  void handleSendChat();
                }
              }}
              rows={2}
              disabled={isRunning}
              placeholder="Follow up with this Leader (⌘V to paste screenshot · ⌘↵ to send)…"
              className="flex-1 rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-xs text-zinc-100 placeholder:text-zinc-500 focus:border-indigo-500 focus:outline-none disabled:opacity-50"
            />
            <button
              type="button"
              disabled={sending || isRunning || uploadingImage || (!chatInput.trim() && chatImages.length === 0)}
              onClick={() => void handleSendChat()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-500 disabled:cursor-not-allowed disabled:opacity-45"
            >
              <Send className="h-3.5 w-3.5" />
              Send
            </button>
          </div>
        </div>
      </div>

      {chatExpanded && (
        <ExpandableComposerModal
          title={`Follow-up to Leader (${review.leader.label})`}
          value={chatInput}
          onChange={setChatInput}
          placeholder="Follow up with this Leader (⌘V to paste screenshot)…"
          submitLabel="Send"
          canSubmit={!sending && !isRunning && !uploadingImage && (Boolean(chatInput.trim()) || chatImages.length > 0)}
          onSubmit={() => void handleSendChat()}
          onClose={() => setChatExpanded(false)}
          images={chatImages}
          uploadingImage={uploadingImage}
          onUploadImages={(files) => void handleUploadImages(files)}
          onRemoveImage={(id) => setChatImages((prev) => prev.filter((img) => img.id !== id))}
          error={chatErr}
        />
      )}

      {confirmDelete && (
        <ConfirmDialog
          title="Delete Leader Review?"
          description={`Are you sure you want to permanently delete the Leader review by "${review.leader.label}"? All synthesis turns and follow-ups for this review will be removed.`}
          confirmLabel="Delete Review"
          onCancel={() => setConfirmDelete(false)}
          onConfirm={() => {
            setConfirmDelete(false);
            void handleDelete();
          }}
        />
      )}
    </div>
  );
}

interface LeaderCompareBoardProps {
  session: CouncilSession;
  onExportReview: (reviewId: string) => void;
  onNavigate: (path: string) => void;
}

export function LeaderCompareBoard({ session, onExportReview, onNavigate }: LeaderCompareBoardProps) {
  const [viewMode, setViewMode] = useState<'preview' | 'raw'>('preview');
  const [pendingDelete, setPendingDelete] = useState<LeaderReview | null>(null);

  return (
    <div className="flex h-full flex-col overflow-hidden">
      {/* Compact bar */}
      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-zinc-800/80 bg-zinc-900/40 px-5 py-2.5">
        <div className="flex items-center gap-2 text-xs font-semibold text-zinc-200">
          <Scale className="h-4 w-4 text-indigo-400" />
          <span>Split Compare All Leaders ({session.leaderReviews.length})</span>
        </div>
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
      </div>

      {/* Original prompt context strip */}
      {session.rounds[0] && (
        <div className="shrink-0 border-b border-zinc-800/70 bg-zinc-950/70 px-5 py-2.5">
          <div className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">Original Prompt</div>
          <div className="mt-0.5">
            <PromptDisplay prompt={session.rounds[0].prompt} images={session.rounds[0].images} compact />
          </div>
        </div>
      )}

      {/* Side-by-side grid */}
      <div className="flex-1 overflow-y-auto p-4">
        <div
          className={`grid gap-4 ${
            session.leaderReviews.length <= 1 ? 'grid-cols-1' : 'grid-cols-1 xl:grid-cols-2'
          }`}
        >
          {session.leaderReviews.map((rev) => {
            const lastTurn = rev.turns[rev.turns.length - 1];
            const isRunning =
              lastTurn?.role === 'leader' &&
              (lastTurn.status === 'queued' || lastTurn.status === 'exploring' || lastTurn.status === 'drafting');
            const fullPath = buildLeaderPath(session.id, rev.id);

            return (
              <div
                key={rev.id}
                className="flex flex-col overflow-hidden rounded-xl border border-zinc-800 bg-zinc-900/50"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800 bg-zinc-900/80 px-3.5 py-2">
                  <div className="flex min-w-0 flex-wrap items-center gap-2">
                    <AgentBadge agentId={rev.leader.agentId} />
                    <span className="truncate font-mono text-xs text-zinc-100">{rev.leader.model}</span>
                    <ServedModelBadge requested={rev.leader.model} served={lastTurn?.servedModel} />
                  </div>
                  <div className="flex items-center gap-1.5">
                    {lastTurn?.status && (
                      <StatusBadge
                        status={lastTurn.status}
                        startedAt={lastTurn.startedAt}
                        finishedAt={lastTurn.finishedAt}
                      />
                    )}
                    <a
                      href={fullPath}
                      onClick={(e) => {
                        if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
                        e.preventDefault();
                        onNavigate(fullPath);
                      }}
                      className="rounded border border-zinc-700 bg-zinc-800 p-1 text-zinc-300 hover:border-indigo-500/50 hover:text-indigo-200"
                      title="Open full-width reader"
                    >
                      <Maximize2 className="h-3 w-3" />
                    </a>
                    {isRunning && lastTurn ? (
                      <button
                        type="button"
                        onClick={() => void api.cancelLeaderTurn(session.id, rev.id, lastTurn.id)}
                        className="rounded border border-zinc-700 bg-zinc-800 p-1 text-zinc-300 hover:border-red-500/50 hover:text-red-300"
                        title="Cancel"
                      >
                        <Square className="h-3 w-3" />
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => void api.retryLeaderReview(session.id, rev.id)}
                        className="rounded border border-zinc-700 bg-zinc-800 p-1 text-zinc-300 hover:border-indigo-500/50 hover:text-indigo-200"
                        title="Retry"
                      >
                        <RotateCcw className="h-3 w-3" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => onExportReview(rev.id)}
                      className="rounded border border-zinc-700 bg-zinc-800 p-1 text-zinc-300 hover:border-indigo-500/50 hover:text-indigo-200"
                      title="Export"
                    >
                      <Download className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setPendingDelete(rev)}
                      className="rounded border border-zinc-700 bg-zinc-800 p-1 text-zinc-400 hover:border-red-500/50 hover:text-red-300"
                      title="Delete review"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                </div>

                {/* Compact blind mapping */}
                {rev.blindMode && (
                  <div className="flex flex-wrap gap-1 border-b border-zinc-800/70 bg-zinc-950/60 px-3.5 py-1.5 text-[10px]">
                    {Object.entries(rev.proposalMapping).map(([alias, mid]) => {
                      const m = session.members.find((x) => x.id === mid);
                      return (
                        <span key={alias} className="rounded border border-zinc-800 bg-zinc-900 px-1.5 py-0.5 text-zinc-300">
                          <strong className="text-indigo-300">{alias}</strong> → {m ? m.label : mid}
                        </span>
                      );
                    })}
                  </div>
                )}

                <div className="max-h-[68vh] space-y-4 overflow-y-auto p-4">
                  {rev.turns.map((turn) => (
                    <div key={turn.id}>
                      {turn.role === 'user' ? (
                        <div className="rounded-lg border border-indigo-500/30 bg-indigo-500/10 px-3 py-2 text-xs text-zinc-100">
                          <div className="mb-0.5 text-[10px] font-semibold uppercase text-indigo-300">Follow-up</div>
                          <PromptDisplay prompt={turn.content} images={turn.images} />
                        </div>
                      ) : (
                        <>
                          {turn.error && (
                            <div className="mb-2 flex items-start gap-2 rounded-lg border border-red-500/30 bg-red-500/10 p-2.5 text-xs text-red-300">
                              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                              <span>{turn.error}</span>
                            </div>
                          )}
                          {(turn.content.trim() || (turn.status !== 'error' && turn.status !== 'cancelled')) &&
                            (viewMode === 'preview' ? (
                              <MarkdownView content={turn.content} />
                            ) : (
                              <pre className="whitespace-pre-wrap rounded-lg border border-zinc-800 bg-zinc-950/60 p-3 font-mono text-xs text-zinc-200">
                                {turn.content}
                              </pre>
                            ))}
                        </>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {pendingDelete && (
        <ConfirmDialog
          title="Delete Leader Review?"
          description={`Are you sure you want to permanently delete the Leader review by "${pendingDelete.leader.label}"? All synthesis turns and follow-ups for this review will be removed.`}
          confirmLabel="Delete Review"
          onCancel={() => setPendingDelete(null)}
          onConfirm={() => {
            const targetId = pendingDelete.id;
            setPendingDelete(null);
            void api.deleteLeaderReview(session.id, targetId);
          }}
        />
      )}
    </div>
  );
}

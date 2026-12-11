import { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  FileText,
  FolderGit2,
  FolderOpen,
  Maximize2,
  Minimize2,
  Paperclip,
  Send,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react';
import type { AgentInfo, AttachedImage, CouncilSession } from '@shared/types';
import { api, type WorkspaceInspectResult } from '../api/client';
import { AgentPicker, type SelectedAgentMember } from './AgentPicker';
import { FolderBrowserModal } from './FolderBrowserModal';
import { extractPastedImages, formatByteSize, ImageThumbnailStrip } from './PromptDisplay';

interface CouncilSetupProps {
  agents: AgentInfo[];
  defaultWorkspacePath: string;
  onSessionCreated: (session: CouncilSession) => void;
}

interface AttachedFile {
  id: string;
  name: string;
  size: number;
  lines: number;
  content: string;
}

const MAX_ATTACH_BYTES = 512 * 1024; // 512 KB per file soft cap to protect CLI context budgets

const PROMPT_TEMPLATES = [
  {
    name: 'Tech Design / RFC',
    body: `## Problem & Goal\n\n\n## Constraints & Non-Goals\n- \n\n## Questions to Address\n1. Proposed architecture & component boundaries\n2. Data/state model and API contracts\n3. Edge cases, concurrency/failure modes, and rollout risks\n4. Trade-offs vs alternatives`,
  },
  {
    name: 'Architecture Trade-off',
    body: `Compare concrete architectural options in this repository for:\n\n[Describe problem]\n\nPlease inspect the existing codebase first, then evaluate at least 2–3 viable designs with pros/cons, hidden couplings, and a clear recommendation.`,
  },
  {
    name: 'Migration / Refactor',
    body: `Design a safe, incremental migration plan for:\n\n[Describe target refactor/migration]\n\nCover: blast radius in the current codebase, step-by-step rollout order, backward compatibility, rollback strategy, and verification checks.`,
  },
  {
    name: 'Deep Research',
    body: `Research the following topic thoroughly and provide a structured, evidence-backed briefing:\n\n## Topic\n[Topic / Technology / Competitor landscape]\n\n## Focus Areas\n1. Current state of the art & key players / open-source projects\n2. Core technical or product trade-offs (comparison matrix)\n3. Hidden pitfalls, counter-arguments, and blind spots\n4. Concrete actionable recommendations`,
  },
  {
    name: 'Idea Brainstorming',
    body: `Brainstorm high-leverage ideas for:\n\n[Goal / Product / Problem space]\n\nPlease propose:\n- 3–5 distinct directions (including at least 1 non-obvious / contrarian idea)\n- Target user & concrete value proposition for each\n- Key risks, validation experiments, and which 1–2 ideas to prioritize first`,
  },
  {
    name: 'Code / Security Audit',
    body: `Perform a thorough read-only audit of [subsystem / module / recent changes] in this repository.\n\nFocus on:\n1. Correctness bugs, race conditions, and edge cases\n2. Security, permission, or data-integrity vulnerabilities\n3. Performance bottlenecks or resource leaks\n4. Prioritized remediation plan with exact file references`,
  },
  {
    name: 'General Q&A',
    body: `[Ask any technical, product, or general question — compare answers across multiple models side-by-side and synthesize with a Leader]`,
  },
];

export function CouncilSetup({ agents, defaultWorkspacePath, onSessionCreated }: CouncilSetupProps) {
  const [workspacePath, setWorkspacePath] = useState('');
  const [wsInfo, setWsInfo] = useState<WorkspaceInspectResult | null>(null);
  const [showFolderBrowser, setShowFolderBrowser] = useState(false);
  const [selectedMembers, setSelectedMembers] = useState<SelectedAgentMember[]>([]);
  const [prompt, setPrompt] = useState('');
  const [attachedFiles, setAttachedFiles] = useState<AttachedFile[]>([]);
  const [attachedImages, setAttachedImages] = useState<AttachedImage[]>([]);
  const [uploadingImage, setUploadingImage] = useState(false);
  const [previewFileId, setPreviewFileId] = useState<string | null>(null);
  const [composerExpanded, setComposerExpanded] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!composerExpanded) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setComposerExpanded(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [composerExpanded]);

  // Inspect workspace path on change (debounced)
  useEffect(() => {
    const trimmed = workspacePath.trim();
    if (!trimmed) {
      setWsInfo(null);
      return;
    }
    const t = setTimeout(() => {
      api
        .inspectWorkspace(trimmed)
        .then(setWsInfo)
        .catch((err) => setWsInfo({ exists: false, path: trimmed, error: (err as Error).message }));
    }, 350);
    return () => clearTimeout(t);
  }, [workspacePath]);

  const uploadImageFiles = async (imageFiles: File[]) => {
    if (imageFiles.length === 0) return;
    setUploadingImage(true);
    const warnings: string[] = [];
    const uploaded: AttachedImage[] = [];
    for (const file of imageFiles) {
      try {
        const { image } = await api.uploadImage(file);
        uploaded.push(image);
      } catch (err) {
        warnings.push(`"${file.name || 'image'}": ${(err as Error).message}`);
      }
    }
    if (uploaded.length > 0) {
      setAttachedImages((prev) => [...prev, ...uploaded]);
    }
    if (warnings.length > 0) setError(warnings.join(' '));
    else setError(null);
    setUploadingImage(false);
  };

  const importFiles = async (fileList: FileList | File[]) => {
    const files = Array.from(fileList);
    if (files.length === 0) return;
    const imageFiles = files.filter(
      (f) => f.type.startsWith('image/') || /\.(png|jpe?g|webp|gif)$/i.test(f.name),
    );
    const textFiles = files.filter((f) => !imageFiles.includes(f));

    if (imageFiles.length > 0) {
      await uploadImageFiles(imageFiles);
    }

    const next: AttachedFile[] = [];
    const warnings: string[] = [];

    for (const file of textFiles) {
      if (file.size > MAX_ATTACH_BYTES) {
        warnings.push(`"${file.name}" exceeds 512 KB (${formatByteSize(file.size)}) and was skipped.`);
        continue;
      }
      try {
        const text = await file.text();
        // Quick binary check (NUL byte)
        if (text.includes('\u0000')) {
          warnings.push(`"${file.name}" appears to be a binary file and was skipped.`);
          continue;
        }
        next.push({
          id: `${file.name}:${Date.now()}:${Math.random().toString(36).slice(2, 6)}`,
          name: file.name,
          size: file.size,
          lines: text ? text.split('\n').length : 0,
          content: text,
        });
      } catch {
        warnings.push(`Failed to read "${file.name}".`);
      }
    }

    if (next.length > 0) {
      setAttachedFiles((prev) => [...prev, ...next]);
    }
    if (warnings.length > 0) {
      setError(warnings.join(' '));
    } else if (imageFiles.length === 0) {
      setError(null);
    }
  };

  const removeAttachedFile = (id: string) => {
    setAttachedFiles((prev) => prev.filter((f) => f.id !== id));
    if (previewFileId === id) setPreviewFileId(null);
  };

  const buildDispatchedPrompt = () => {
    const trimmedPrompt = prompt.trim();
    if (attachedFiles.length === 0) return trimmedPrompt;
    const filesBlock = attachedFiles
      .map((f) => `<attached_file name="${f.name}">\n${f.content}\n</attached_file>`)
      .join('\n\n');
    return [trimmedPrompt, filesBlock].filter(Boolean).join('\n\n');
  };

  const workspaceInvalid = Boolean(workspacePath.trim()) && wsInfo?.exists === false;

  const canSubmit =
    !submitting &&
    !uploadingImage &&
    selectedMembers.length > 0 &&
    Boolean(prompt.trim() || attachedFiles.length > 0 || attachedImages.length > 0) &&
    !workspaceInvalid;

  const handleSubmit = async () => {
    if (workspaceInvalid) return setError('The specified local directory does not exist (or leave it empty for General mode).');
    if (selectedMembers.length === 0) return setError('Select at least one Agent × Model member.');
    if (!prompt.trim() && attachedFiles.length === 0 && attachedImages.length === 0) {
      return setError('Enter a prompt or attach at least one reference file or image.');
    }

    setSubmitting(true);
    setError(null);
    try {
      const initialPrompt = buildDispatchedPrompt();
      const firstLine = prompt
        .trim()
        .split('\n')
        .map((l) => l.replace(/^#+\s*/, '').trim())
        .find(Boolean);
      const title =
        firstLine?.slice(0, 80) ||
        (attachedFiles.length > 0
          ? `Review: ${attachedFiles.map((f) => f.name).join(', ')}`.slice(0, 80)
          : attachedImages.length > 0
            ? `Image: ${attachedImages.map((i) => i.name).join(', ')}`.slice(0, 80)
            : undefined);

      const { session } = await api.createSession({
        title,
        workspacePath: workspacePath.trim(),
        members: selectedMembers.map((m) => ({
          agentId: m.agentId,
          model: m.model,
          label: m.label,
        })),
        initialPrompt,
        images: attachedImages.length > 0 ? attachedImages : undefined,
      });
      setComposerExpanded(false);
      onSessionCreated(session);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSubmitting(false);
    }
  };

  const renderComposerContent = (expanded: boolean) => {
    const previewFile = attachedFiles.find((f) => f.id === previewFileId) ?? null;

    return (
      <div
        className={`flex flex-col gap-3 ${expanded ? 'h-full' : ''}`}
        onDragOver={(e) => {
          e.preventDefault();
          setDragOver(true);
        }}
        onDragLeave={(e) => {
          if (e.currentTarget.contains(e.relatedTarget as Node)) return;
          setDragOver(false);
        }}
        onDrop={(e) => {
          e.preventDefault();
          setDragOver(false);
          if (e.dataTransfer.files?.length) {
            void importFiles(e.dataTransfer.files);
          }
        }}
      >
        {/* Header + actions */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <label className="text-sm font-semibold text-zinc-100">3. Prompt &amp; Context</label>
            {attachedFiles.length > 0 && (
              <span className="rounded-full bg-indigo-500/15 px-2 py-0.5 font-mono text-[10px] text-indigo-300">
                {attachedFiles.length} file{attachedFiles.length > 1 ? 's' : ''}
              </span>
            )}
            {attachedImages.length > 0 && (
              <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 font-mono text-[10px] text-emerald-300">
                {attachedImages.length} image{attachedImages.length > 1 ? 's' : ''}
              </span>
            )}
            {uploadingImage && (
              <span className="text-[11px] text-zinc-400">Saving image…</span>
            )}
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 rounded-md border border-zinc-700/80 bg-zinc-900 px-2.5 py-1 text-[11px] font-medium text-zinc-200 transition hover:border-indigo-500/60 hover:text-indigo-200"
              title="Import local text/markdown/code files as collapsed context references (or drag & drop)"
            >
              <Paperclip className="h-3.5 w-3.5 text-indigo-400" />
              Import File
            </button>
            <button
              type="button"
              onClick={() => setComposerExpanded(!expanded)}
              className="inline-flex items-center gap-1 rounded-md border border-zinc-700/80 bg-zinc-900 px-2.5 py-1 text-[11px] font-medium text-zinc-300 transition hover:border-zinc-500 hover:text-zinc-100"
              title={expanded ? 'Exit expanded editor (Esc)' : 'Expand to full-screen editor'}
            >
              {expanded ? (
                <>
                  <Minimize2 className="h-3.5 w-3.5" />
                  Minimize
                </>
              ) : (
                <>
                  <Maximize2 className="h-3.5 w-3.5" />
                  Expand
                </>
              )}
            </button>
          </div>
        </div>

        {/* Templates strip */}
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="inline-flex items-center gap-1 text-[11px] text-zinc-500">
            <Sparkles className="h-3 w-3" /> Templates:
          </span>
          {PROMPT_TEMPLATES.map((tpl) => {
            const isActive = prompt.trim() === tpl.body.trim();
            return (
              <button
                key={tpl.name}
                type="button"
                onClick={() => setPrompt(isActive ? '' : tpl.body)}
                className={`rounded border px-2 py-0.5 text-[11px] transition ${
                  isActive
                    ? 'border-indigo-500/70 bg-indigo-500/20 text-indigo-200'
                    : 'border-zinc-700/80 bg-zinc-900 text-zinc-300 hover:border-indigo-500/60 hover:text-indigo-200'
                }`}
              >
                {tpl.name}
              </button>
            );
          })}
          {prompt.trim() && (
            <button
              type="button"
              onClick={() => setPrompt('')}
              className="ml-auto text-[11px] text-zinc-500 transition hover:text-zinc-300"
              title="Clear prompt"
            >
              Clear
            </button>
          )}
        </div>

        {/* Attached images & reference files */}
        {(attachedImages.length > 0 || attachedFiles.length > 0) && (
          <div className="space-y-2 rounded-lg border border-zinc-800 bg-zinc-950/70 p-2.5">
            {attachedImages.length > 0 && (
              <ImageThumbnailStrip
                images={attachedImages}
                onRemove={(id) => setAttachedImages((prev) => prev.filter((img) => img.id !== id))}
              />
            )}
            {attachedFiles.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5">
              {attachedFiles.map((f) => {
                const isPreviewing = previewFileId === f.id;
                return (
                  <div
                    key={f.id}
                    className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-xs transition ${
                      isPreviewing
                        ? 'border-indigo-500/50 bg-indigo-500/15 text-indigo-200'
                        : 'border-zinc-700/80 bg-zinc-900 text-zinc-200'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => setPreviewFileId(isPreviewing ? null : f.id)}
                      className="inline-flex items-center gap-1 text-left"
                      title={`Click to ${isPreviewing ? 'collapse' : 'preview'} ${f.name}`}
                    >
                      {isPreviewing ? (
                        <ChevronDown className="h-3 w-3 opacity-70" />
                      ) : (
                        <ChevronRight className="h-3 w-3 opacity-70" />
                      )}
                      <FileText className="h-3.5 w-3.5 text-indigo-400" />
                      <span className="max-w-[180px] truncate font-mono text-[11px]">{f.name}</span>
                      <span className="font-mono text-[10px] text-zinc-500">
                        {formatByteSize(f.size)} · {f.lines}L
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => removeAttachedFile(f.id)}
                      className="ml-0.5 rounded p-0.5 text-zinc-400 hover:bg-zinc-700 hover:text-zinc-100"
                      title={`Remove ${f.name}`}
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </div>
                );
              })}
              </div>
            )}

            {previewFile && (
              <div className="space-y-1">
                <div className="flex items-center justify-between text-[11px] text-zinc-500">
                  <span className="font-mono text-zinc-400">{previewFile.name} (preview)</span>
                  <button
                    type="button"
                    onClick={() => setPreviewFileId(null)}
                    className="text-zinc-400 hover:text-zinc-200"
                  >
                    Collapse
                  </button>
                </div>
                <pre className="max-h-48 overflow-auto rounded border border-zinc-800 bg-zinc-950 p-2.5 font-mono text-[11px] leading-relaxed text-zinc-300">
                  {previewFile.content}
                </pre>
              </div>
            )}
          </div>
        )}

        {/* Textarea */}
        <div
          className={`relative flex flex-col ${expanded ? 'min-h-0 flex-1' : ''} ${
            dragOver ? 'rounded-lg ring-2 ring-indigo-500/70' : ''
          }`}
        >
          <textarea
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            onPaste={(e) => {
              const pasted = extractPastedImages(e);
              if (pasted.length > 0) {
                e.preventDefault();
                void uploadImageFiles(pasted);
              }
            }}
            onKeyDown={(e) => {
              if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                e.preventDefault();
                void handleSubmit();
              }
            }}
            rows={expanded ? undefined : 11}
            placeholder="Write your prompt… (⌘V to paste screenshots, or drag & drop / Import File to attach images & documents)"
            className={`w-full rounded-lg border border-zinc-700 bg-zinc-950 p-3.5 text-sm leading-relaxed text-zinc-100 placeholder:text-zinc-600 focus:border-indigo-500 focus:outline-none ${
              expanded ? 'h-full flex-1 resize-none' : 'min-h-[260px] resize-y'
            }`}
          />
          {dragOver && (
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center rounded-lg bg-indigo-950/60 backdrop-blur-[1px]">
              <span className="inline-flex items-center gap-2 rounded-lg border border-indigo-400/50 bg-zinc-950/90 px-4 py-2 text-xs font-medium text-indigo-200">
                <Paperclip className="h-4 w-4" />
                Drop files here to attach as collapsed context references
              </span>
            </div>
          )}
        </div>

        {error && (
          <div className="flex items-center gap-2 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-300">
            <AlertCircle className="h-4 w-4 shrink-0" />
            {error}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs text-zinc-500">
            Dispatching to <strong className="text-zinc-300">{selectedMembers.length}</strong> member(s) in parallel
            {prompt.trim() && (
              <span className="ml-2 font-mono text-[11px] text-zinc-500">
                · {prompt.trim().length.toLocaleString()} chars
              </span>
            )}{' '}
            · <kbd className="rounded bg-zinc-800 px-1.5 py-0.5 font-mono text-[10px] text-zinc-400">⌘↵</kbd> to send
          </span>
          <button
            type="button"
            disabled={!canSubmit}
            onClick={() => void handleSubmit()}
            className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white shadow transition hover:bg-indigo-500 disabled:cursor-not-allowed disabled:opacity-45"
          >
            <Send className="h-4 w-4" />
            {submitting ? 'Convening…' : 'Convene Council'}
          </button>
        </div>
      </div>
    );
  };

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-6 px-6 py-8">
      {/* Hidden shared file picker */}
      <input
        ref={fileInputRef}
        type="file"
        multiple
        className="hidden"
        onChange={(e) => {
          if (e.target.files?.length) {
            void importFiles(e.target.files);
          }
          e.target.value = '';
        }}
      />

      <div>
        <div className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-0.5 text-[11px] font-medium text-emerald-300">
          <ShieldCheck className="h-3.5 w-3.5" />
          Zero Extra API Keys · Native Read-Only Isolation
        </div>
        <h2 className="mt-2 text-2xl font-bold tracking-tight text-zinc-100">Convene a Spec Council</h2>
        <p className="mt-1 text-sm text-zinc-400">
          Run multiple local Coding Agents in parallel for Tech Design, deep research, brainstorming, or multi-model Q&amp;A — compare blind spots and synthesize with Leader Diff.
        </p>
      </div>

      {/* 1. Workspace directory (optional — defaults to empty for General Q&A / Research mode) */}
      <section className="space-y-2 rounded-xl border border-zinc-800 bg-zinc-900/40 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <label className="flex items-center gap-1.5 text-sm font-semibold text-zinc-100">
            <FolderGit2 className="h-4 w-4 text-indigo-400" />
            1. Target Local Directory / Repository
            <span className="rounded-full border border-zinc-700/80 bg-zinc-900 px-2 py-0.5 text-[10px] font-normal text-zinc-400">
              Optional
            </span>
          </label>
          {workspacePath.trim() && (
            <button
              type="button"
              onClick={() => setWorkspacePath('')}
              className="rounded border border-zinc-700/80 bg-zinc-900 px-2 py-0.5 text-[11px] text-zinc-300 transition hover:border-indigo-500/60 hover:text-indigo-200"
            >
              Clear (General Mode)
            </button>
          )}
        </div>
        <div className="flex items-center gap-2">
          <input
            value={workspacePath}
            onChange={(e) => setWorkspacePath(e.target.value)}
            autoComplete="off"
            spellCheck={false}
            placeholder="Leave empty for General Q&A / Deep Research, or type / browse a local path (e.g. ~/code/my-repo)…"
            className="min-w-0 flex-1 rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 font-mono text-xs text-zinc-100 placeholder:text-zinc-600 focus:border-indigo-500 focus:outline-none"
          />
          <button
            type="button"
            onClick={() => setShowFolderBrowser(true)}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-zinc-700/80 bg-zinc-900 px-3 py-2 text-xs font-medium text-zinc-200 transition hover:border-indigo-500/60 hover:text-indigo-200"
            title="Browse local folders"
          >
            <FolderOpen className="h-3.5 w-3.5 text-indigo-400" />
            Browse…
          </button>
        </div>
        {!workspacePath.trim() ? (
          <div className="flex items-center gap-1.5 text-xs text-indigo-300/90">
            <Sparkles className="h-3.5 w-3.5 shrink-0" />
            <span>
              General / No-Repo mode — agents run in an isolated empty workspace without reading any local codebase.
            </span>
          </div>
        ) : (
          wsInfo && (
            <div className="flex flex-wrap items-center gap-3 text-xs">
              {wsInfo.exists ? (
                <>
                  <span className="inline-flex items-center gap-1 text-emerald-400">
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    Valid directory
                  </span>
                  {wsInfo.isGitRepo ? (
                    <span className="font-mono text-zinc-400">
                      branch: <strong className="text-zinc-200">{wsInfo.branch}</strong>
                      {wsInfo.dirtyCount ? (
                        <span className="ml-2 text-amber-400">({wsInfo.dirtyCount} uncommitted)</span>
                      ) : (
                        <span className="ml-2 text-emerald-400/80">(clean)</span>
                      )}
                    </span>
                  ) : (
                    <span className="text-zinc-500">Not a Git repo (native CLI read-only flags still enforced)</span>
                  )}
                </>
              ) : (
                <span className="inline-flex items-center gap-1 text-red-400">
                  <AlertCircle className="h-3.5 w-3.5" />
                  {wsInfo.error || 'Directory does not exist'}
                </span>
              )}
            </div>
          )
        )}
      </section>

      {/* 2. Council roster */}
      <section className="rounded-xl border border-zinc-800 bg-zinc-900/40 p-4">
        <AgentPicker
          agents={agents}
          selected={selectedMembers}
          onChange={setSelectedMembers}
          title="2. Select Council Members (Agent × Model)"
          subtitle="Pick any combination of local CLI agents. You can add the same agent multiple times with different models (e.g. OpenCode with DeepSeek, Kimi, GLM, or Cursor with Claude, GPT, Gemini)."
        />
      </section>

      {/* 3. Prompt composer */}
      <section className="rounded-xl border border-zinc-800 bg-zinc-900/40 p-4">
        {renderComposerContent(false)}
      </section>

      {/* Local folder browser modal */}
      {showFolderBrowser && (
        <FolderBrowserModal
          initialPath={workspacePath.trim() || defaultWorkspacePath}
          onSelect={(selectedPath) => setWorkspacePath(selectedPath)}
          onClose={() => setShowFolderBrowser(false)}
        />
      )}

      {/* Expanded fullscreen modal composer */}
      {composerExpanded && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs"
          onClick={() => setComposerExpanded(false)}
        >
          <div
            className="flex h-[88vh] w-full max-w-5xl flex-col rounded-2xl border border-zinc-800 bg-zinc-950 p-5 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            {renderComposerContent(true)}
          </div>
        </div>
      )}
    </div>
  );
}

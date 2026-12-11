import { useEffect, useState } from 'react';
import { Check, Code2, Copy, Download, Eye, FileCheck2, FileText, Folder, FolderOpen, FolderOutput, X } from 'lucide-react';
import type { CouncilSession } from '@shared/types';
import { api } from '../api/client';
import { FolderBrowserModal } from './FolderBrowserModal';
import { MarkdownView } from './MarkdownView';

interface ExportModalProps {
  session: CouncilSession;
  initialReviewId?: string;
  onClose: () => void;
}

interface ExportFile {
  relativePath: string;
  content: string;
}

function formatSize(text: string): string {
  const bytes = new Blob([text]).size;
  return bytes < 1024 ? `${bytes} B` : `${(bytes / 1024).toFixed(1)} KB`;
}

export function ExportModal({ session, initialReviewId, onClose }: ExportModalProps) {
  const [reviewId, setReviewId] = useState<string>(
    initialReviewId || session.leaderReviews[session.leaderReviews.length - 1]?.id || '',
  );
  const [includeDecisionAppendix, setIncludeDecisionAppendix] = useState(true);
  const [includeRawProposals, setIncludeRawProposals] = useState(true);
  const [outputDir, setOutputDir] = useState('');
  const [userEditedDir, setUserEditedDir] = useState(false);
  const [showFolderBrowser, setShowFolderBrowser] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !showFolderBrowser) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, showFolderBrowser]);
  const [files, setFiles] = useState<ExportFile[]>([]);
  const [activeFilePath, setActiveFilePath] = useState('design.md');
  const [previewMode, setPreviewMode] = useState<'preview' | 'raw'>('preview');
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [copied, setCopied] = useState(false);
  const [savedResult, setSavedResult] = useState<{ savedDir?: string; savedFiles: string[] } | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    setSavedResult(null);
    api
      .exportDesign(session.id, {
        reviewId: reviewId || undefined,
        includeDecisionAppendix,
        includeRawProposals,
      })
      .then((res) => {
        if (!active) return;
        const nextFiles: ExportFile[] =
          Array.isArray(res.files) && res.files.length > 0
            ? res.files
            : [{ relativePath: 'design.md', content: res.markdown ?? '' }];
        setFiles(nextFiles);
        if (!userEditedDir) {
          setOutputDir(res.suggestedDir || 'spec-council/export');
        }
        setActiveFilePath((prev) => (nextFiles.some((f) => f.relativePath === prev) ? prev : nextFiles[0].relativePath));
      })
      .catch((err) => {
        if (active) setError((err as Error).message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [session.id, reviewId, includeDecisionAppendix, includeRawProposals]);

  const activeFile = files.find((f) => f.relativePath === activeFilePath) ?? files[0];
  const rootFiles = files.filter((f) => !f.relativePath.includes('/'));
  const proposalFiles = files.filter((f) => f.relativePath.startsWith('proposals/'));

  const handleCopy = () => {
    if (!activeFile?.content) return;
    void navigator.clipboard.writeText(activeFile.content);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const handleSave = async () => {
    const trimmed = outputDir.trim();
    if (!trimmed) return;
    setSaving(true);
    setError(null);
    setSavedResult(null);
    try {
      const res = await api.exportDesign(session.id, {
        reviewId: reviewId || undefined,
        includeDecisionAppendix,
        includeRawProposals,
        saveToDir: trimmed,
      });
      const nextFiles: ExportFile[] =
        Array.isArray(res.files) && res.files.length > 0
          ? res.files
          : [{ relativePath: 'design.md', content: res.markdown ?? '' }];
      setFiles(nextFiles);
      const written = res.savedFiles ?? (res.savedPath ? [res.savedPath] : []);
      if (written.length === 0) {
        setError('Server did not write files — if you just rebuilt Spec Council, please restart the running server process (Ctrl+C then rerun node dist/cli.js).');
      } else {
        setSavedResult({
          savedDir: res.savedDir,
          savedFiles: written,
        });
      }
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className="flex h-[88vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-zinc-800 bg-zinc-950 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex shrink-0 items-center justify-between border-b border-zinc-800 px-5 py-3.5">
          <div className="flex items-center gap-2">
            <FolderOutput className="h-4 w-4 text-indigo-400" />
            <h3 className="text-sm font-semibold text-zinc-100">Export Session Bundle</h3>
            <span className="rounded bg-zinc-800 px-1.5 py-0.5 font-mono text-[10px] text-zinc-400">
              {files.length} {files.length === 1 ? 'file' : 'files'}
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded p-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Options */}
        <div className="shrink-0 space-y-2.5 border-b border-zinc-800 bg-zinc-900/40 px-5 py-3 text-xs">
          {session.leaderReviews.length > 0 && (
            <div className="flex items-center gap-2">
              <label className="text-zinc-400">Source Leader Review:</label>
              <select
                value={reviewId}
                onChange={(e) => setReviewId(e.target.value)}
                className="rounded border border-zinc-700 bg-zinc-950 px-2.5 py-1 text-xs text-zinc-100 focus:border-indigo-500 focus:outline-none"
              >
                {session.leaderReviews.map((r, i) => (
                  <option key={r.id} value={r.id}>
                    #{i + 1} · {r.leader.label}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="flex flex-wrap gap-5">
            <label className="flex cursor-pointer items-center gap-2 text-zinc-200">
              <input
                type="checkbox"
                checked={includeDecisionAppendix}
                onChange={(e) => setIncludeDecisionAppendix(e.target.checked)}
                className="h-3.5 w-3.5 rounded border-zinc-700 bg-zinc-950 text-indigo-500"
              />
              Include Decision Record (ADR & Blind Mapping)
            </label>
            <label className="flex cursor-pointer items-center gap-2 text-zinc-200">
              <input
                type="checkbox"
                checked={includeRawProposals}
                onChange={(e) => setIncludeRawProposals(e.target.checked)}
                className="h-3.5 w-3.5 rounded border-zinc-700 bg-zinc-950 text-indigo-500"
              />
              Include Raw Member Proposals (separate files in <code className="font-mono text-indigo-300">proposals/</code>)
            </label>
          </div>
        </div>

        {/* Main 2-column body: Vertical file tree on left + Markdown preview on right */}
        <div className="flex min-h-0 flex-1 overflow-hidden">
          {/* Vertical file tree sidebar */}
          <aside className="flex w-72 shrink-0 flex-col border-r border-zinc-800 bg-zinc-900/30">
            <div className="border-b border-zinc-800/70 px-3.5 py-2 text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
              Output Files ({files.length})
            </div>
            <div className="flex-1 space-y-1 overflow-y-auto p-2">
              {rootFiles.map((f) => {
                const active = f.relativePath === activeFile?.relativePath;
                return (
                  <button
                    key={f.relativePath}
                    type="button"
                    onClick={() => setActiveFilePath(f.relativePath)}
                    className={`flex w-full items-center justify-between gap-2 rounded-lg border px-2.5 py-2 text-left transition ${
                      active
                        ? 'border-indigo-500/50 bg-indigo-500/15 text-indigo-100'
                        : 'border-transparent text-zinc-300 hover:bg-zinc-800/70 hover:text-zinc-100'
                    }`}
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <FileText className="h-3.5 w-3.5 shrink-0 text-indigo-400" />
                      <span className="truncate font-mono text-xs">{f.relativePath}</span>
                    </span>
                    <span className="shrink-0 font-mono text-[10px] text-zinc-500">{formatSize(f.content)}</span>
                  </button>
                );
              })}

              {proposalFiles.length > 0 && (
                <div className="pt-2">
                  <div className="flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium text-zinc-400">
                    <Folder className="h-3.5 w-3.5 text-zinc-500" />
                    <span className="font-mono">proposals/</span>
                  </div>
                  <div className="mt-0.5 space-y-1 pl-3">
                    {proposalFiles.map((f) => {
                      const active = f.relativePath === activeFile?.relativePath;
                      const fileName = f.relativePath.replace(/^proposals\//, '');
                      return (
                        <button
                          key={f.relativePath}
                          type="button"
                          onClick={() => setActiveFilePath(f.relativePath)}
                          title={f.relativePath}
                          className={`flex w-full items-start justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-left transition ${
                            active
                              ? 'border-indigo-500/50 bg-indigo-500/15 text-indigo-100'
                              : 'border-transparent text-zinc-400 hover:bg-zinc-800/70 hover:text-zinc-200'
                          }`}
                        >
                          <span className="flex min-w-0 items-start gap-1.5">
                            <FileText className="mt-0.5 h-3 w-3 shrink-0 opacity-70" />
                            <span className="break-all font-mono text-[11px] leading-snug">{fileName}</span>
                          </span>
                          <span className="shrink-0 pt-0.5 font-mono text-[10px] text-zinc-500">
                            {formatSize(f.content)}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          </aside>

          {/* Right file preview */}
          <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
            <div className="flex shrink-0 items-center justify-between gap-2 border-b border-zinc-800/70 bg-zinc-950 px-4 py-2">
              <span className="truncate font-mono text-xs text-zinc-300">
                {outputDir ? `${outputDir.replace(/\/$/, '')}/` : ''}
                <strong className="text-indigo-300">{activeFile?.relativePath ?? 'design.md'}</strong>
              </span>
              <div className="flex shrink-0 items-center gap-2">
                <div className="inline-flex rounded-md border border-zinc-800 bg-zinc-900 p-0.5">
                  <button
                    type="button"
                    onClick={() => setPreviewMode('preview')}
                    className={`inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-medium transition ${
                      previewMode === 'preview' ? 'bg-zinc-800 text-zinc-100' : 'text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    <Eye className="h-3 w-3" /> Preview
                  </button>
                  <button
                    type="button"
                    onClick={() => setPreviewMode('raw')}
                    className={`inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-medium transition ${
                      previewMode === 'raw' ? 'bg-zinc-800 text-zinc-100' : 'text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    <Code2 className="h-3 w-3" /> Raw
                  </button>
                </div>
                <button
                  type="button"
                  onClick={handleCopy}
                  disabled={!activeFile?.content}
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-md border border-zinc-700 bg-zinc-900 px-2.5 py-1 text-[11px] font-medium text-zinc-200 hover:bg-zinc-800 disabled:opacity-40"
                >
                  {copied ? <Check className="h-3 w-3 text-emerald-400" /> : <Copy className="h-3 w-3" />}
                  {copied ? 'Copied' : 'Copy File'}
                </button>
              </div>
            </div>
            <div className="flex-1 overflow-y-auto p-5">
              {loading ? (
                <p className="text-xs text-zinc-500">Generating export bundle…</p>
              ) : previewMode === 'preview' ? (
                <div className="mx-auto max-w-3xl">
                  <MarkdownView content={activeFile?.content ?? ''} />
                </div>
              ) : (
                <pre className="whitespace-pre-wrap rounded-lg border border-zinc-800 bg-zinc-900/60 p-4 font-mono text-xs leading-relaxed text-zinc-200">
                  {activeFile?.content ?? ''}
                </pre>
              )}
            </div>
          </div>
        </div>

        {/* Footer actions */}
        <div className="shrink-0 space-y-2 border-t border-zinc-800 bg-zinc-900/60 px-5 py-3.5">
          {error && <div className="text-xs text-red-400">{error}</div>}
          {savedResult && (
            <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-300">
              <div className="flex items-center gap-1.5 font-medium">
                <FileCheck2 className="h-4 w-4 shrink-0" />
                Wrote {savedResult.savedFiles.length} {savedResult.savedFiles.length === 1 ? 'file' : 'files'} to{' '}
                <code className="font-mono">{savedResult.savedDir || savedResult.savedFiles[0]}</code>
              </div>
            </div>
          )}
          <div className="flex flex-wrap items-center gap-2.5">
            <label className="shrink-0 text-xs font-medium text-zinc-400">Output folder:</label>
            <input
              value={outputDir}
              onChange={(e) => {
                setUserEditedDir(true);
                setOutputDir(e.target.value);
              }}
              placeholder="spec-council/20261211-161530"
              className="min-w-[240px] flex-1 rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-1.5 font-mono text-xs text-zinc-100 focus:border-indigo-500 focus:outline-none"
            />
            <button
              type="button"
              onClick={() => setShowFolderBrowser(true)}
              className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-zinc-700 bg-zinc-900 px-2.5 py-1.5 text-xs font-medium text-zinc-200 transition hover:border-indigo-500/60 hover:text-indigo-200"
              title="Browse local folder"
            >
              <FolderOpen className="h-3.5 w-3.5 text-indigo-400" />
              Browse…
            </button>
            <button
              type="button"
              onClick={() => void handleSave()}
              disabled={saving || !outputDir.trim()}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-indigo-500 disabled:opacity-45"
            >
              <Download className="h-3.5 w-3.5" />
              {saving ? 'Writing…' : `Write Folder (${files.length})`}
            </button>
          </div>
        </div>
      </div>

      {showFolderBrowser && (
        <FolderBrowserModal
          initialPath={session.workspacePath || ''}
          onSelect={(dir) => {
            setUserEditedDir(true);
            setOutputDir(dir);
          }}
          onClose={() => setShowFolderBrowser(false)}
        />
      )}
    </div>
  );
}

import { useEffect, useState } from 'react';
import { Check, Copy, Download, FileCheck2, X } from 'lucide-react';
import type { CouncilSession } from '@shared/types';
import { api } from '../api/client';

interface ExportModalProps {
  session: CouncilSession;
  initialReviewId?: string;
  onClose: () => void;
}

export function ExportModal({ session, initialReviewId, onClose }: ExportModalProps) {
  const [reviewId, setReviewId] = useState<string>(
    initialReviewId || session.leaderReviews[session.leaderReviews.length - 1]?.id || '',
  );
  const [includeDecisionAppendix, setIncludeDecisionAppendix] = useState(true);
  const [includeRawProposals, setIncludeRawProposals] = useState(false);
  const [saveToPath, setSaveToPath] = useState('docs/design.md');
  const [markdown, setMarkdown] = useState('');
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [copied, setCopied] = useState(false);
  const [savedPath, setSavedPath] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    api
      .exportDesign(session.id, {
        reviewId: reviewId || undefined,
        includeDecisionAppendix,
        includeRawProposals,
      })
      .then((res) => {
        if (active) setMarkdown(res.markdown);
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

  const handleCopy = () => {
    void navigator.clipboard.writeText(markdown);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const handleSave = async () => {
    if (!saveToPath.trim()) return;
    setSaving(true);
    setError(null);
    setSavedPath(null);
    try {
      const res = await api.exportDesign(session.id, {
        reviewId: reviewId || undefined,
        includeDecisionAppendix,
        includeRawProposals,
        saveToPath: saveToPath.trim(),
      });
      setMarkdown(res.markdown);
      setSavedPath(res.savedPath ?? saveToPath);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs">
      <div className="flex max-h-[88vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-zinc-800 bg-zinc-950 shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-zinc-800 px-5 py-3.5">
          <div className="flex items-center gap-2">
            <Download className="h-4 w-4 text-indigo-400" />
            <h3 className="text-sm font-semibold text-zinc-100">Export Tech Design (Markdown)</h3>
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
        <div className="space-y-3 border-b border-zinc-800 bg-zinc-900/40 px-5 py-3.5 text-xs">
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

          <div className="flex flex-wrap gap-4">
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
              Include Raw Member Proposals
            </label>
          </div>
        </div>

        {/* Preview */}
        <div className="flex-1 overflow-y-auto p-5">
          {loading ? (
            <p className="text-xs text-zinc-500">Generating Markdown…</p>
          ) : (
            <pre className="whitespace-pre-wrap rounded-lg border border-zinc-800 bg-zinc-900/60 p-4 font-mono text-xs leading-relaxed text-zinc-200">
              {markdown}
            </pre>
          )}
        </div>

        {/* Footer actions */}
        <div className="space-y-2 border-t border-zinc-800 bg-zinc-900/60 px-5 py-3.5">
          {error && <div className="text-xs text-red-400">{error}</div>}
          {savedPath && (
            <div className="flex items-center gap-1.5 text-xs text-emerald-400">
              <FileCheck2 className="h-4 w-4" />
              Saved to <code className="font-mono">{savedPath}</code>
            </div>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <input
              value={saveToPath}
              onChange={(e) => setSaveToPath(e.target.value)}
              placeholder="docs/design.md (relative to workspace or absolute)"
              className="min-w-[220px] flex-1 rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-1.5 font-mono text-xs text-zinc-100 focus:border-indigo-500 focus:outline-none"
            />
            <button
              type="button"
              onClick={handleCopy}
              disabled={!markdown}
              className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-800 px-3 py-1.5 text-xs font-medium text-zinc-100 hover:bg-zinc-700"
            >
              {copied ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
              {copied ? 'Copied' : 'Copy Markdown'}
            </button>
            <button
              type="button"
              onClick={() => void handleSave()}
              disabled={saving || !saveToPath.trim()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-indigo-500 disabled:opacity-45"
            >
              <Download className="h-3.5 w-3.5" />
              {saving ? 'Saving…' : 'Write to Workspace'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

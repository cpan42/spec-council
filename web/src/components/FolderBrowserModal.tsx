import { useEffect, useState } from 'react';
import { ArrowUp, Check, Folder, FolderGit2, Home, Loader2, Search, X } from 'lucide-react';
import { api, type WorkspaceBrowseResult } from '../api/client';

interface FolderBrowserModalProps {
  initialPath?: string;
  onSelect: (path: string) => void;
  onClose: () => void;
}

export function FolderBrowserModal({ initialPath = '', onSelect, onClose }: FolderBrowserModalProps) {
  const [data, setData] = useState<WorkspaceBrowseResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showHidden, setShowHidden] = useState(false);
  const [filter, setFilter] = useState('');

  const loadDir = async (targetPath: string, hidden = showHidden) => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.browseWorkspace(targetPath, hidden);
      setData(res);
      setFilter('');
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadDir(initialPath, false);
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const filteredEntries = (data?.entries ?? []).filter((entry) =>
    filter.trim() ? entry.name.toLowerCase().includes(filter.trim().toLowerCase()) : true,
  );

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className="flex h-[72vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-zinc-800 bg-zinc-950 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex shrink-0 items-center justify-between border-b border-zinc-800 px-5 py-3.5">
          <div className="flex items-center gap-2">
            <FolderGit2 className="h-4 w-4 text-indigo-400" />
            <h3 className="text-sm font-semibold text-zinc-100">Browse Local Directory</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded p-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Navigation toolbar */}
        <div className="flex flex-wrap items-center gap-2 border-b border-zinc-800/80 bg-zinc-900/50 px-4 py-2.5">
          <button
            type="button"
            disabled={!data?.parent || loading}
            onClick={() => data?.parent && void loadDir(data.parent)}
            className="inline-flex items-center gap-1 rounded border border-zinc-700/80 bg-zinc-900 px-2 py-1 text-xs text-zinc-200 transition hover:bg-zinc-800 disabled:cursor-not-allowed disabled:opacity-40"
            title="Parent directory"
          >
            <ArrowUp className="h-3.5 w-3.5" />
            Up
          </button>
          <button
            type="button"
            disabled={!data?.home || loading}
            onClick={() => data?.home && void loadDir(data.home)}
            className="inline-flex items-center gap-1 rounded border border-zinc-700/80 bg-zinc-900 px-2 py-1 text-xs text-zinc-200 transition hover:bg-zinc-800 disabled:cursor-not-allowed disabled:opacity-40"
            title="Home directory (~)"
          >
            <Home className="h-3.5 w-3.5" />
            Home
          </button>
          <div className="min-w-0 flex-1 truncate rounded border border-zinc-800 bg-zinc-950 px-2.5 py-1 font-mono text-xs text-zinc-300">
            {data?.path || 'Loading…'}
          </div>
          <label className="inline-flex cursor-pointer items-center gap-1.5 text-[11px] text-zinc-400">
            <input
              type="checkbox"
              checked={showHidden}
              onChange={(e) => {
                const next = e.target.checked;
                setShowHidden(next);
                if (data?.path) void loadDir(data.path, next);
              }}
              className="rounded border-zinc-700 bg-zinc-900"
            />
            Hidden
          </label>
        </div>

        {/* Filter bar */}
        <div className="border-b border-zinc-800/60 px-4 py-2">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-500" />
            <input
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              placeholder="Filter subdirectories in current folder…"
              className="w-full rounded-md border border-zinc-800 bg-zinc-950 py-1.5 pl-8 pr-3 text-xs text-zinc-100 placeholder:text-zinc-600 focus:border-indigo-500 focus:outline-none"
            />
          </div>
        </div>

        {/* Directory list */}
        <div className="flex-1 overflow-y-auto p-2">
          {loading ? (
            <div className="flex h-full items-center justify-center gap-2 text-xs text-zinc-500">
              <Loader2 className="h-4 w-4 animate-spin" />
              Reading directory…
            </div>
          ) : error ? (
            <div className="p-4 text-xs text-red-400">{error}</div>
          ) : filteredEntries.length === 0 ? (
            <div className="flex h-full items-center justify-center text-xs text-zinc-500">
              {filter.trim() ? `No folders match “${filter}”.` : 'No subdirectories here.'}
            </div>
          ) : (
            <div className="space-y-0.5">
              {filteredEntries.map((entry) => (
                <div
                  key={entry.path}
                  className="group flex items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 transition hover:bg-zinc-900"
                >
                  <button
                    type="button"
                    onClick={() => void loadDir(entry.path)}
                    className="flex min-w-0 flex-1 items-center gap-2 text-left"
                  >
                    {entry.isGitRepo ? (
                      <FolderGit2 className="h-4 w-4 shrink-0 text-emerald-400" />
                    ) : (
                      <Folder className="h-4 w-4 shrink-0 text-zinc-400" />
                    )}
                    <span className="truncate font-mono text-xs text-zinc-200 group-hover:text-zinc-100">
                      {entry.name}
                    </span>
                    {entry.isGitRepo && (
                      <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 font-mono text-[10px] text-emerald-400">
                        git
                      </span>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onSelect(entry.path);
                      onClose();
                    }}
                    className="shrink-0 rounded border border-zinc-700/80 bg-zinc-900 px-2 py-0.5 text-[11px] font-medium text-zinc-300 opacity-0 transition hover:border-indigo-500/60 hover:bg-indigo-500/20 hover:text-indigo-200 group-hover:opacity-100"
                  >
                    Select
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex shrink-0 items-center justify-between gap-3 border-t border-zinc-800 bg-zinc-900/40 px-4 py-3">
          <span className="min-w-0 truncate font-mono text-[11px] text-zinc-400">
            {data?.path ?? ''}
          </span>
          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-zinc-700 px-3 py-1.5 text-xs font-medium text-zinc-300 hover:bg-zinc-800"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={!data?.path}
              onClick={() => {
                if (!data?.path) return;
                onSelect(data.path);
                onClose();
              }}
              className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-1.5 text-xs font-semibold text-white transition hover:bg-indigo-500 disabled:opacity-40"
            >
              <Check className="h-3.5 w-3.5" />
              Select This Folder
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

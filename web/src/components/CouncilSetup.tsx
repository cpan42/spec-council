import { useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, FolderGit2, Send, ShieldCheck, Sparkles } from 'lucide-react';
import type { AgentInfo, CouncilSession } from '@shared/types';
import { api, type WorkspaceInspectResult } from '../api/client';
import { AgentPicker, type SelectedAgentMember } from './AgentPicker';

interface CouncilSetupProps {
  agents: AgentInfo[];
  defaultWorkspacePath: string;
  onSessionCreated: (session: CouncilSession) => void;
}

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
];

export function CouncilSetup({ agents, defaultWorkspacePath, onSessionCreated }: CouncilSetupProps) {
  const [workspacePath, setWorkspacePath] = useState(defaultWorkspacePath);
  const [wsInfo, setWsInfo] = useState<WorkspaceInspectResult | null>(null);
  const [selectedMembers, setSelectedMembers] = useState<SelectedAgentMember[]>([]);
  const [prompt, setPrompt] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (defaultWorkspacePath && !workspacePath) {
      setWorkspacePath(defaultWorkspacePath);
    }
  }, [defaultWorkspacePath]);

  // Pre-select installed CLIs (up to 3) once detected so user can start in one click
  useEffect(() => {
    if (selectedMembers.length > 0) return;
    const installed = agents.filter((a) => a.installed);
    if (installed.length === 0) return;
    const initial: SelectedAgentMember[] = installed.slice(0, 3).map((a) => ({
      key: `init:${a.id}:default`,
      agentId: a.id,
      model: a.defaultModel || 'default',
      label: `${a.name} · default`,
    }));
    setSelectedMembers(initial);
  }, [agents]);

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

  const handleSubmit = async () => {
    if (!workspacePath.trim()) return setError('Please enter a local workspace path.');
    if (selectedMembers.length === 0) return setError('Select at least one Agent × Model member.');
    if (!prompt.trim()) return setError('Enter your Tech Design question or prompt.');

    setSubmitting(true);
    setError(null);
    try {
      const { session } = await api.createSession({
        workspacePath: workspacePath.trim(),
        members: selectedMembers.map((m) => ({
          agentId: m.agentId,
          model: m.model,
          label: m.label,
        })),
        initialPrompt: prompt.trim(),
      });
      onSessionCreated(session);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-6 px-6 py-8">
      <div>
        <div className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-0.5 text-[11px] font-medium text-emerald-300">
          <ShieldCheck className="h-3.5 w-3.5" />
          Zero Extra API Keys · Native Read-Only Isolation
        </div>
        <h2 className="mt-2 text-2xl font-bold tracking-tight text-zinc-100">Convene a Tech Design Council</h2>
        <p className="mt-1 text-sm text-zinc-400">
          Run multiple local Coding Agents in parallel over your real repository, compare blind spots, and synthesize a unified design with Leader Diff.
        </p>
      </div>

      {/* 1. Workspace directory */}
      <section className="space-y-2 rounded-xl border border-zinc-800 bg-zinc-900/40 p-4">
        <label className="flex items-center gap-1.5 text-sm font-semibold text-zinc-100">
          <FolderGit2 className="h-4 w-4 text-indigo-400" />
          1. Target Local Repository
        </label>
        <input
          value={workspacePath}
          onChange={(e) => setWorkspacePath(e.target.value)}
          placeholder="/path/to/your/repo"
          className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 font-mono text-xs text-zinc-100 placeholder:text-zinc-600 focus:border-indigo-500 focus:outline-none"
        />
        {wsInfo && (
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
        )}
      </section>

      {/* 2. Council roster */}
      <section className="rounded-xl border border-zinc-800 bg-zinc-900/40 p-4">
        <AgentPicker
          agents={agents}
          selected={selectedMembers}
          onChange={setSelectedMembers}
          title="2. Select Council Members (Agent × Model)"
          subtitle="Pick any combination of local CLI agents. You can add the same agent multiple times with different models (e.g. OpenCode with DeepSeek, Kimi, GLM)."
        />
      </section>

      {/* 3. Prompt composer */}
      <section className="space-y-3 rounded-xl border border-zinc-800 bg-zinc-900/40 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <label className="text-sm font-semibold text-zinc-100">3. Tech Design Question</label>
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="inline-flex items-center gap-1 text-[11px] text-zinc-500">
              <Sparkles className="h-3 w-3" /> Templates:
            </span>
            {PROMPT_TEMPLATES.map((tpl) => (
              <button
                key={tpl.name}
                type="button"
                onClick={() => setPrompt((prev) => (prev.trim() ? `${prev}\n\n${tpl.body}` : tpl.body))}
                className="rounded border border-zinc-700/80 bg-zinc-900 px-2 py-0.5 text-[11px] text-zinc-300 hover:border-indigo-500/60 hover:text-indigo-200"
              >
                {tpl.name}
              </button>
            ))}
          </div>
        </div>

        <textarea
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          onKeyDown={(e) => {
            if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
              e.preventDefault();
              void handleSubmit();
            }
          }}
          rows={7}
          placeholder="Describe the architecture problem, requirements, constraints, or specific files/subsystems to analyze…"
          className="w-full rounded-lg border border-zinc-700 bg-zinc-950 p-3 text-sm text-zinc-100 placeholder:text-zinc-600 focus:border-indigo-500 focus:outline-none"
        />

        {error && (
          <div className="flex items-center gap-2 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-300">
            <AlertCircle className="h-4 w-4 shrink-0" />
            {error}
          </div>
        )}

        <div className="flex items-center justify-between">
          <span className="text-xs text-zinc-500">
            Dispatching to <strong className="text-zinc-300">{selectedMembers.length}</strong> member(s) in parallel ·{' '}
            <kbd className="rounded bg-zinc-800 px-1.5 py-0.5 font-mono text-[10px] text-zinc-400">⌘↵</kbd> to send
          </span>
          <button
            type="button"
            disabled={submitting || selectedMembers.length === 0 || !prompt.trim() || wsInfo?.exists === false}
            onClick={() => void handleSubmit()}
            className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white shadow transition hover:bg-indigo-500 disabled:cursor-not-allowed disabled:opacity-45"
          >
            <Send className="h-4 w-4" />
            {submitting ? 'Convening…' : 'Convene Council'}
          </button>
        </div>
      </section>
    </div>
  );
}

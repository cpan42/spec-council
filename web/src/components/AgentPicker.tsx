import { useMemo, useState } from 'react';
import { Plus, Search, ShieldCheck, X } from 'lucide-react';
import type { AgentId, AgentInfo } from '@shared/types';
import { AgentBadge } from './StatusBadge';

export interface SelectedAgentMember {
  key: string;
  agentId: AgentId;
  model: string;
  label: string;
}

interface AgentPickerProps {
  agents: AgentInfo[];
  selected: SelectedAgentMember[];
  onChange: (next: SelectedAgentMember[]) => void;
  title?: string;
  subtitle?: string;
}

export function AgentPicker({ agents, selected, onChange, title, subtitle }: AgentPickerProps) {
  const installed = agents.filter((a) => a.installed);
  const [activeAgentId, setActiveAgentId] = useState<AgentId>(() => installed[0]?.id ?? 'claude');
  const [modelSearch, setModelSearch] = useState('');
  const [customModel, setCustomModel] = useState('');

  const activeAgent = agents.find((a) => a.id === activeAgentId) ?? installed[0] ?? agents[0];

  const filteredModels = useMemo(() => {
    if (!activeAgent) return [];
    const q = modelSearch.trim().toLowerCase();
    if (!q) return activeAgent.models;
    return activeAgent.models.filter(
      (m) => m.id.toLowerCase().includes(q) || m.label.toLowerCase().includes(q),
    );
  }, [activeAgent, modelSearch]);

  const addMember = (agent: AgentInfo, modelId: string) => {
    const cleanModel = modelId.trim() || 'default';
    const shortModel = cleanModel.includes('/') ? cleanModel.split('/').pop()! : cleanModel;
    const label = cleanModel === 'default' ? `${agent.name} · default` : `${agent.name} · ${shortModel}`;
    const item: SelectedAgentMember = {
      key: `${agent.id}:${cleanModel}:${Date.now()}:${Math.random().toString(36).slice(2, 6)}`,
      agentId: agent.id,
      model: cleanModel,
      label,
    };
    onChange([...selected, item]);
  };

  const removeMember = (key: string) => {
    onChange(selected.filter((s) => s.key !== key));
  };

  return (
    <div className="space-y-3">
      {(title || subtitle) && (
        <div>
          {title && <h3 className="text-sm font-semibold text-zinc-100">{title}</h3>}
          {subtitle && <p className="text-xs text-zinc-400">{subtitle}</p>}
        </div>
      )}

      {/* Selected roster chips */}
      <div className="min-h-[44px] rounded-lg border border-zinc-800 bg-zinc-900/60 p-2">
        {selected.length === 0 ? (
          <p className="px-1 py-1 text-xs text-zinc-500">
            No members selected yet. Click models below to add — you can add the same Agent multiple times with different models.
          </p>
        ) : (
          <div className="flex flex-wrap gap-1.5">
            {selected.map((m) => (
              <span
                key={m.key}
                className="inline-flex items-center gap-1.5 rounded-md border border-zinc-700/80 bg-zinc-800/90 px-2 py-1 text-xs text-zinc-100"
              >
                <AgentBadge agentId={m.agentId} />
                <span className="max-w-[200px] truncate font-mono text-[11px] text-zinc-200">{m.model}</span>
                <button
                  type="button"
                  onClick={() => removeMember(m.key)}
                  className="rounded p-0.5 text-zinc-400 hover:bg-zinc-700 hover:text-zinc-100"
                  title="Remove member"
                >
                  <X className="h-3 w-3" />
                </button>
              </span>
            ))}
          </div>
        )}
      </div>

      {/* Agent tabs */}
      <div className="rounded-lg border border-zinc-800 bg-zinc-900/40">
        <div className="flex flex-wrap items-center gap-1 border-b border-zinc-800 p-2">
          {agents.map((a) => {
            const isActive = activeAgent?.id === a.id;
            return (
              <button
                key={a.id}
                type="button"
                onClick={() => {
                  setActiveAgentId(a.id);
                  setModelSearch('');
                  setCustomModel('');
                }}
                disabled={!a.installed}
                className={`flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium transition ${
                  isActive
                    ? 'bg-indigo-500/20 text-indigo-200 ring-1 ring-indigo-500/40'
                    : a.installed
                      ? 'text-zinc-300 hover:bg-zinc-800'
                      : 'cursor-not-allowed text-zinc-600'
                }`}
              >
                <span
                  className={`h-1.5 w-1.5 rounded-full ${a.installed ? 'bg-emerald-400' : 'bg-zinc-600'}`}
                />
                <span>{a.name}</span>
                {a.version && <span className="font-mono text-[10px] text-zinc-500">{a.version.split(' ')[0]}</span>}
              </button>
            );
          })}
        </div>

        {activeAgent && (
          <div className="space-y-2.5 p-3">
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-zinc-400">
              <span className="inline-flex items-center gap-1 text-emerald-400/90">
                <ShieldCheck className="h-3.5 w-3.5" />
                Read-only: <code className="font-mono text-zinc-300">{activeAgent.readOnlySummary}</code>
              </span>
              {activeAgent.models.length > 6 && (
                <div className="relative">
                  <Search className="pointer-events-none absolute left-2 top-1/2 h-3 w-3 -translate-y-1/2 text-zinc-500" />
                  <input
                    value={modelSearch}
                    onChange={(e) => setModelSearch(e.target.value)}
                    placeholder="Filter models (e.g. deepseek, kimi, glm)…"
                    className="w-60 rounded border border-zinc-700 bg-zinc-950 py-1 pl-7 pr-2 text-xs text-zinc-100 placeholder:text-zinc-500 focus:border-indigo-500 focus:outline-none"
                  />
                </div>
              )}
            </div>

            <div className="flex max-h-36 flex-wrap gap-1.5 overflow-y-auto pr-1">
              {filteredModels.map((m) => {
                const count = selected.filter((s) => s.agentId === activeAgent.id && s.model === m.id).length;
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => addMember(activeAgent, m.id)}
                    className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-xs transition ${
                      count > 0
                        ? 'border-indigo-500/50 bg-indigo-500/15 text-indigo-200 hover:bg-indigo-500/25'
                        : 'border-zinc-700/70 bg-zinc-950/70 text-zinc-300 hover:border-zinc-500 hover:text-zinc-100'
                    }`}
                    title={`Add ${activeAgent.name} (${m.id})`}
                  >
                    <Plus className="h-3 w-3 opacity-70" />
                    <span className="font-mono text-[11px]">{m.id}</span>
                    {count > 0 && (
                      <span className="ml-0.5 rounded bg-indigo-500/30 px-1 text-[10px] font-semibold">
                        ×{count}
                      </span>
                    )}
                  </button>
                );
              })}
              {filteredModels.length === 0 && (
                <span className="text-xs text-zinc-500">No models match “{modelSearch}”.</span>
              )}
            </div>

            {/* Custom model input */}
            <div className="flex items-center gap-2 pt-1">
              <input
                value={customModel}
                onChange={(e) => setCustomModel(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && customModel.trim()) {
                    e.preventDefault();
                    addMember(activeAgent, customModel.trim());
                    setCustomModel('');
                  }
                }}
                placeholder={`Custom ${activeAgent.name} model ID (optional)…`}
                className="flex-1 rounded border border-zinc-800 bg-zinc-950 px-2.5 py-1 text-xs text-zinc-200 placeholder:text-zinc-600 focus:border-indigo-500 focus:outline-none"
              />
              <button
                type="button"
                disabled={!customModel.trim()}
                onClick={() => {
                  if (!customModel.trim()) return;
                  addMember(activeAgent, customModel.trim());
                  setCustomModel('');
                }}
                className="inline-flex items-center gap-1 rounded border border-zinc-700 bg-zinc-800 px-2.5 py-1 text-xs font-medium text-zinc-200 hover:bg-zinc-700 disabled:cursor-not-allowed disabled:opacity-40"
              >
                <Plus className="h-3 w-3" /> Add Custom
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

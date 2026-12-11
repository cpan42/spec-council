import { useEffect, useMemo, useState } from 'react';
import { Check, Loader2, Plus, Search, ShieldCheck, X } from 'lucide-react';
import type { AgentId, AgentInfo, AgentModelOption } from '@shared/types';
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

const FAMILY_PRIORITY = ['claude', 'gpt', 'gemini', 'grok', 'kimi', 'glm', 'deepseek', 'composer', 'muse'];

export function getModelFamily(model: AgentModelOption): string {
  const id = model.id.trim();
  // Provider-scoped models (e.g. OpenCode: "zhipuai/glm-5.3", "moonshotai-cn/kimi-k3")
  if (id.includes('/')) {
    return id.split('/')[0].toLowerCase();
  }
  // Merge wrapper prefixes like "cursor-grok-4.6-high" into "grok"
  const normalized = id.toLowerCase().replace(/^cursor-(?=[a-z])/, '');
  const firstDash = normalized.indexOf('-');
  return firstDash > 0 ? normalized.slice(0, firstDash) : normalized;
}

export function groupModelsByFamily(models: AgentModelOption[]): Array<{ family: string; models: AgentModelOption[] }> {
  const map = new Map<string, AgentModelOption[]>();
  for (const m of models) {
    const fam = getModelFamily(m);
    const list = map.get(fam);
    if (list) list.push(m);
    else map.set(fam, [m]);
  }
  return [...map.entries()]
    .map(([family, list]) => ({ family, models: list }))
    .sort((a, b) => {
      const pa = FAMILY_PRIORITY.indexOf(a.family);
      const pb = FAMILY_PRIORITY.indexOf(b.family);
      if (pa !== -1 || pb !== -1) {
        if (pa === -1) return 1;
        if (pb === -1) return -1;
        return pa - pb;
      }
      if (b.models.length !== a.models.length) return b.models.length - a.models.length;
      return a.family.localeCompare(b.family);
    });
}

export function AgentPicker({ agents, selected, onChange, title, subtitle }: AgentPickerProps) {
  const installed = agents.filter((a) => a.installed);
  const [activeAgentId, setActiveAgentId] = useState<AgentId>(() => installed[0]?.id ?? 'claude');
  const [userPickedTab, setUserPickedTab] = useState(false);
  const [modelSearch, setModelSearch] = useState('');
  const [selectedFamily, setSelectedFamily] = useState<string | null>(null);
  const [customModel, setCustomModel] = useState('');

  // Auto-switch to the first ready installed agent as soon as progressive detection resolves one
  useEffect(() => {
    if (userPickedTab) return;
    const current = agents.find((a) => a.id === activeAgentId);
    if (current?.installed) return;
    const firstReady = agents.find((a) => a.installed);
    if (firstReady) setActiveAgentId(firstReady.id);
  }, [agents, activeAgentId, userPickedTab]);

  const activeAgent = agents.find((a) => a.id === activeAgentId) ?? installed[0] ?? agents[0];

  const filteredModels = useMemo(() => {
    if (!activeAgent) return [];
    const q = modelSearch.trim().toLowerCase();
    if (!q) return activeAgent.models;
    return activeAgent.models.filter(
      (m) => m.id.toLowerCase().includes(q) || m.label.toLowerCase().includes(q),
    );
  }, [activeAgent, modelSearch]);

  const useFamilyColumns = Boolean(activeAgent && activeAgent.models.length > 8);

  const defaultOption = useMemo(
    () => filteredModels.find((m) => m.id === 'default'),
    [filteredModels],
  );

  const familyGroups = useMemo(() => {
    if (!useFamilyColumns) return [];
    return groupModelsByFamily(filteredModels.filter((m) => m.id !== 'default'));
  }, [filteredModels, useFamilyColumns]);

  const activeFamily = useMemo(
    () => (selectedFamily && familyGroups.some((g) => g.family === selectedFamily) ? selectedFamily : null),
    [selectedFamily, familyGroups],
  );

  const visibleFamilyGroups = useMemo(
    () => (activeFamily ? familyGroups.filter((g) => g.family === activeFamily) : familyGroups),
    [familyGroups, activeFamily],
  );

  const addMember = (agent: AgentInfo, modelId: string) => {
    const cleanModel = modelId.trim() || 'default';
    if (selected.some((s) => s.agentId === agent.id && s.model === cleanModel)) return;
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

  const toggleMember = (agent: AgentInfo, modelId: string) => {
    const cleanModel = modelId.trim() || 'default';
    const exists = selected.some((s) => s.agentId === agent.id && s.model === cleanModel);
    if (exists) {
      onChange(selected.filter((s) => !(s.agentId === agent.id && s.model === cleanModel)));
    } else {
      addMember(agent, cleanModel);
    }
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
            No members selected yet. Click models below to select or unselect — you can pick multiple models under the same CLI.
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
        {agents.length === 0 ? (
          <div className="flex items-center justify-center gap-2 py-8 text-xs text-zinc-400">
            <Loader2 className="h-4 w-4 animate-spin text-indigo-400" />
            <span>Detecting local CLI agents &amp; available models…</span>
          </div>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-1 border-b border-zinc-800 p-2">
              {agents.map((a) => {
                const isActive = activeAgent?.id === a.id;
                const isDetecting = Boolean(a.detecting);
                return (
                  <button
                    key={a.id}
                    type="button"
                    onClick={() => {
                      setUserPickedTab(true);
                      setActiveAgentId(a.id);
                      setModelSearch('');
                      setSelectedFamily(null);
                      setCustomModel('');
                    }}
                    disabled={!a.installed && !isDetecting}
                    className={`flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium transition ${
                      isActive
                        ? 'bg-indigo-500/20 text-indigo-200 ring-1 ring-indigo-500/40'
                        : a.installed
                          ? 'text-zinc-300 hover:bg-zinc-800'
                          : isDetecting
                            ? 'text-zinc-400 hover:bg-zinc-800/60'
                            : 'cursor-not-allowed text-zinc-600'
                    }`}
                  >
                    {isDetecting ? (
                      <Loader2 className="h-3 w-3 animate-spin text-indigo-400" />
                    ) : (
                      <span
                        className={`h-1.5 w-1.5 rounded-full ${a.installed ? 'bg-emerald-400' : 'bg-zinc-600'}`}
                      />
                    )}
                    <span>{a.name}</span>
                    {a.version && (
                      <span className="font-mono text-[10px] text-zinc-500">{a.version.split(' ')[0]}</span>
                    )}
                  </button>
                );
              })}
            </div>

            {activeAgent && activeAgent.detecting ? (
              <div className="flex items-center justify-center gap-2 py-8 text-xs text-zinc-400">
                <Loader2 className="h-4 w-4 animate-spin text-indigo-400" />
                <span>Detecting {activeAgent.name} &amp; fetching available models…</span>
              </div>
            ) : activeAgent && !activeAgent.installed ? (
              <div className="p-4 text-xs text-zinc-500">
                {activeAgent.name} (<code className="font-mono">{activeAgent.binary}</code>) was not found on PATH.
              </div>
            ) : activeAgent ? (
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
                    placeholder="Filter models (e.g. claude, gpt, glm, kimi)…"
                    className="w-64 rounded border border-zinc-700 bg-zinc-950 py-1 pl-7 pr-2 text-xs text-zinc-100 placeholder:text-zinc-500 focus:border-indigo-500 focus:outline-none"
                  />
                </div>
              )}
            </div>

            {useFamilyColumns ? (
              <div className="space-y-2">
                {(defaultOption || familyGroups.length > 0) && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    {defaultOption &&
                      (() => {
                        const isPicked = selected.some(
                          (s) => s.agentId === activeAgent.id && s.model === defaultOption.id,
                        );
                        return (
                          <button
                            type="button"
                            onClick={() => toggleMember(activeAgent, defaultOption.id)}
                            className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs transition ${
                              isPicked
                                ? 'border-indigo-500/60 bg-indigo-500/20 text-indigo-200 hover:bg-indigo-500/30'
                                : 'border-zinc-700/70 bg-zinc-950/70 text-zinc-300 hover:border-zinc-500 hover:text-zinc-100'
                            }`}
                            title={isPicked ? `Remove ${defaultOption.id}` : defaultOption.label}
                          >
                            {isPicked ? (
                              <Check className="h-3 w-3 text-indigo-300" />
                            ) : (
                              <Plus className="h-3 w-3 opacity-70" />
                            )}
                            <span className="font-mono text-[11px]">{defaultOption.id}</span>
                          </button>
                        );
                      })()}

                    {familyGroups.length > 1 && (
                      <>
                        <span className="mx-0.5 h-4 w-px bg-zinc-800" />
                        <button
                          type="button"
                          onClick={() => setSelectedFamily(null)}
                          className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium transition ${
                            activeFamily === null
                              ? 'border-indigo-500/50 bg-indigo-500/20 text-indigo-200'
                              : 'border-zinc-800 bg-zinc-950/60 text-zinc-400 hover:border-zinc-700 hover:text-zinc-200'
                          }`}
                        >
                          All
                          <span className="font-mono text-[10px] opacity-75">{familyGroups.length}</span>
                        </button>
                        {familyGroups.map(({ family, models }) => {
                          const isSelected = activeFamily === family;
                          return (
                            <button
                              key={family}
                              type="button"
                              onClick={() => setSelectedFamily(isSelected ? null : family)}
                              className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 font-mono text-[11px] transition ${
                                isSelected
                                  ? 'border-indigo-500/60 bg-indigo-500/20 text-indigo-200'
                                  : 'border-zinc-800 bg-zinc-950/60 text-zinc-400 hover:border-zinc-700 hover:text-zinc-200'
                              }`}
                              title={`Filter to ${family} (${models.length} models)`}
                            >
                              <span>{family}</span>
                              <span className="text-[10px] opacity-70">{models.length}</span>
                            </button>
                          );
                        })}
                      </>
                    )}
                  </div>
                )}

                {visibleFamilyGroups.length > 0 ? (
                  activeFamily && visibleFamilyGroups.length === 1 ? (
                    <div className="overflow-hidden rounded-lg border border-zinc-800/90 bg-zinc-950/60">
                      <div className="flex items-center justify-between border-b border-zinc-800/80 bg-zinc-900/90 px-3 py-1.5">
                        <span className="font-mono text-[11px] font-semibold uppercase tracking-wide text-zinc-200">
                          {visibleFamilyGroups[0].family}
                        </span>
                        <span className="rounded bg-zinc-800 px-1.5 py-0.5 font-mono text-[10px] text-zinc-400">
                          {visibleFamilyGroups[0].models.length} models
                        </span>
                      </div>
                      <div className="grid max-h-56 grid-cols-1 gap-1 overflow-y-auto p-2 sm:grid-cols-2 lg:grid-cols-3">
                        {visibleFamilyGroups[0].models.map((m) => {
                          const isPicked = selected.some(
                            (s) => s.agentId === activeAgent.id && s.model === m.id,
                          );
                          const displayName = m.id.includes('/') ? m.id.split('/').slice(1).join('/') : m.id;
                          return (
                            <button
                              key={m.id}
                              type="button"
                              onClick={() => toggleMember(activeAgent, m.id)}
                              className={`flex w-full items-center justify-between gap-1.5 rounded border px-2 py-1 text-left text-xs transition ${
                                isPicked
                                  ? 'border-indigo-500/60 bg-indigo-500/20 text-indigo-200 hover:bg-indigo-500/30'
                                  : 'border-transparent bg-zinc-900/50 text-zinc-300 hover:border-zinc-700 hover:bg-zinc-800/80 hover:text-zinc-100'
                              }`}
                              title={`${isPicked ? 'Click to unselect' : 'Click to select'}: ${m.label} (${m.id})`}
                            >
                              <span className="flex min-w-0 items-center gap-1.5">
                                {isPicked ? (
                                  <Check className="h-3 w-3 shrink-0 text-indigo-300" />
                                ) : (
                                  <Plus className="h-3 w-3 shrink-0 opacity-60" />
                                )}
                                <span className="truncate font-mono text-[11px]">{displayName}</span>
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  ) : (
                    <div className="flex gap-2.5 overflow-x-auto pb-1.5">
                      {visibleFamilyGroups.map(({ family, models }) => (
                        <div
                          key={family}
                          className="flex w-56 shrink-0 flex-col overflow-hidden rounded-lg border border-zinc-800/90 bg-zinc-950/60"
                        >
                          <div className="flex items-center justify-between border-b border-zinc-800/80 bg-zinc-900/90 px-2.5 py-1.5">
                            <span className="font-mono text-[11px] font-semibold uppercase tracking-wide text-zinc-200">
                              {family}
                            </span>
                            <span className="rounded bg-zinc-800 px-1.5 py-0.5 font-mono text-[10px] text-zinc-400">
                              {models.length}
                            </span>
                          </div>
                          <div className="max-h-56 space-y-1 overflow-y-auto p-1.5">
                            {models.map((m) => {
                              const isPicked = selected.some(
                                (s) => s.agentId === activeAgent.id && s.model === m.id,
                              );
                              const displayName = m.id.includes('/') ? m.id.split('/').slice(1).join('/') : m.id;
                              return (
                                <button
                                  key={m.id}
                                  type="button"
                                  onClick={() => toggleMember(activeAgent, m.id)}
                                  className={`flex w-full items-center justify-between gap-1.5 rounded border px-2 py-1 text-left text-xs transition ${
                                    isPicked
                                      ? 'border-indigo-500/60 bg-indigo-500/20 text-indigo-200 hover:bg-indigo-500/30'
                                      : 'border-transparent bg-zinc-900/50 text-zinc-300 hover:border-zinc-700 hover:bg-zinc-800/80 hover:text-zinc-100'
                                  }`}
                                  title={`${isPicked ? 'Click to unselect' : 'Click to select'}: ${m.label} (${m.id})`}
                                >
                                  <span className="flex min-w-0 items-center gap-1.5">
                                    {isPicked ? (
                                      <Check className="h-3 w-3 shrink-0 text-indigo-300" />
                                    ) : (
                                      <Plus className="h-3 w-3 shrink-0 opacity-60" />
                                    )}
                                    <span className="truncate font-mono text-[11px]">{displayName}</span>
                                  </span>
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      ))}
                    </div>
                  )
                ) : (
                  !defaultOption && (
                    <span className="text-xs text-zinc-500">No models match “{modelSearch}”.</span>
                  )
                )}
              </div>
            ) : (
              <div className="flex max-h-36 flex-wrap gap-1.5 overflow-y-auto pr-1">
                {filteredModels.map((m) => {
                  const isPicked = selected.some((s) => s.agentId === activeAgent.id && s.model === m.id);
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => toggleMember(activeAgent, m.id)}
                      className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs transition ${
                        isPicked
                          ? 'border-indigo-500/60 bg-indigo-500/20 text-indigo-200 hover:bg-indigo-500/30'
                          : 'border-zinc-700/70 bg-zinc-950/70 text-zinc-300 hover:border-zinc-500 hover:text-zinc-100'
                      }`}
                      title={`${isPicked ? 'Remove' : 'Add'} ${activeAgent.name} (${m.id})`}
                    >
                      {isPicked ? (
                        <Check className="h-3 w-3 text-indigo-300" />
                      ) : (
                        <Plus className="h-3 w-3 opacity-70" />
                      )}
                      <span className="font-mono text-[11px]">{m.id}</span>
                    </button>
                  );
                })}
                {filteredModels.length === 0 && (
                  <span className="text-xs text-zinc-500">No models match “{modelSearch}”.</span>
                )}
              </div>
            )}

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
            ) : null}
          </>
        )}
      </div>
    </div>
  );
}

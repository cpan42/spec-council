import { useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, Clock, Loader2, PenLine, XCircle, Ban } from 'lucide-react';
import type { AgentId, RunStatus } from '@shared/types';

/** Heuristic match so aliases like "opus" match "claude-opus-5-5", "deepseek/deepseek-flash" matches "deepseek-flash", and Cursor display labels like "Gemini 3.5 Flash" match "gemini-3.5-flash". */
export function isServedModelMismatch(requested: string, served?: string): boolean {
  if (!served || !requested || requested === 'default' || requested.trim().toLowerCase() === 'auto') return false;
  const req = requested.trim().toLowerCase();
  const reqShort = req.includes('/') ? req.split('/').pop()! : req;
  const srv = served.trim().toLowerCase();
  const srvShort = srv.includes('/') ? srv.split('/').pop()! : srv;
  if (req === srv || reqShort === srvShort) return false;
  if (srv.includes(reqShort) || reqShort.includes(srvShort)) return false;

  // Normalize punctuation/spaces (e.g. "gemini-3.5-flash" <-> "Gemini 3.5 Flash")
  const norm = (s: string) => s.replace(/[^a-z0-9.]+/g, '');
  const nReq = norm(reqShort);
  const nSrv = norm(srvShort);
  if (nReq && nSrv && (nReq === nSrv || nSrv.includes(nReq) || nReq.includes(nSrv))) return false;

  // Token overlap for display names with extra qualifiers (e.g. "claude-opus-5-thinking-high" <-> "Claude Opus 5 1M Thinking")
  const tokens = (s: string) =>
    s
      .split(/[^a-z0-9.]+/)
      .filter((t) => t.length > 0 && !['1m', 'low', 'medium', 'high', 'xhigh', 'max', 'fast', 'thinking', 'none', 'cursor'].includes(t));
  const reqTokens = tokens(reqShort);
  const srvTokens = new Set(tokens(srvShort));
  if (reqTokens.length >= 2 && reqTokens.every((t) => srvTokens.has(t))) return false;

  return true;
}

export function ServedModelBadge({ requested, served }: { requested: string; served?: string }) {
  if (!served) return null;
  if (requested === 'default') {
    return (
      <span
        className="max-w-[160px] truncate rounded bg-zinc-800/80 px-1.5 py-0.5 font-mono text-[10px] text-zinc-400"
        title={`Resolved CLI default model: ${served}`}
      >
        → {served}
      </span>
    );
  }
  if (!isServedModelMismatch(requested, served)) return null;
  return (
    <span
      className="inline-flex max-w-[190px] items-center gap-1 truncate rounded border border-amber-500/40 bg-amber-500/15 px-1.5 py-0.5 font-mono text-[10px] text-amber-300"
      title={`Silent model fallback detected! Requested "${requested}", but CLI served "${served}".`}
    >
      <AlertTriangle className="h-3 w-3 shrink-0" />
      <span className="truncate">served: {served}</span>
    </span>
  );
}

export function AgentBadge({ agentId }: { agentId: AgentId }) {
  const styles: Record<AgentId, string> = {
    claude: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
    codex: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
    opencode: 'bg-sky-500/15 text-sky-300 border-sky-500/30',
    agy: 'bg-violet-500/15 text-violet-300 border-violet-500/30',
    cursor: 'bg-rose-500/15 text-rose-300 border-rose-500/30',
    pi: 'bg-teal-500/15 text-teal-300 border-teal-500/30',
  };
  const labels: Record<AgentId, string> = {
    claude: 'Claude Code',
    codex: 'Codex',
    opencode: 'OpenCode',
    agy: 'Agy',
    cursor: 'Cursor',
    pi: 'Pi',
  };
  return (
    <span className={`inline-flex items-center rounded border px-1.5 py-0.5 text-[11px] font-medium ${styles[agentId]}`}>
      {labels[agentId]}
    </span>
  );
}

export function StatusBadge({
  status,
  startedAt,
  finishedAt,
}: {
  status: RunStatus;
  startedAt?: number;
  finishedAt?: number;
}) {
  const isRunning = status === 'queued' || status === 'exploring' || status === 'drafting';
  const [now, setNow] = useState(Date.now());

  useEffect(() => {
    if (!isRunning || !startedAt) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [isRunning, startedAt]);

  const elapsedSec = startedAt ? Math.max(0, Math.round(((finishedAt ?? now) - startedAt) / 1000)) : undefined;
  const elapsed = elapsedSec !== undefined ? formatElapsed(elapsedSec) : '';

  const cfg: Record<RunStatus, { cls: string; icon: React.ReactNode; label: string }> = {
    queued: {
      cls: 'bg-zinc-800 text-zinc-300 border-zinc-700',
      icon: <Clock className="h-3 w-3" />,
      label: 'Queued',
    },
    exploring: {
      cls: 'bg-sky-500/15 text-sky-300 border-sky-500/30',
      icon: <Loader2 className="h-3 w-3 animate-spin" />,
      label: 'Exploring',
    },
    drafting: {
      cls: 'bg-indigo-500/15 text-indigo-300 border-indigo-500/30',
      icon: <PenLine className="h-3 w-3 animate-pulse" />,
      label: 'Drafting',
    },
    done: {
      cls: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
      icon: <CheckCircle2 className="h-3 w-3" />,
      label: 'Done',
    },
    error: {
      cls: 'bg-red-500/15 text-red-300 border-red-500/30',
      icon: <XCircle className="h-3 w-3" />,
      label: 'Error',
    },
    cancelled: {
      cls: 'bg-zinc-800 text-zinc-400 border-zinc-700',
      icon: <Ban className="h-3 w-3" />,
      label: 'Cancelled',
    },
  };

  const { cls, icon, label } = cfg[status];
  return (
    <span className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium ${cls}`}>
      {icon}
      <span>{label}</span>
      {elapsed && <span className="font-mono text-[10px] opacity-80">{elapsed}</span>}
    </span>
  );
}

function formatElapsed(sec: number): string {
  if (sec < 60) return `${sec}s`;
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}m${s.toString().padStart(2, '0')}s`;
}

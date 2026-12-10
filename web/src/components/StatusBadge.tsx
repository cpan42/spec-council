import { useEffect, useState } from 'react';
import { CheckCircle2, Clock, Loader2, PenLine, XCircle, Ban } from 'lucide-react';
import type { AgentId, RunStatus } from '@shared/types';

export function AgentBadge({ agentId }: { agentId: AgentId }) {
  const styles: Record<AgentId, string> = {
    claude: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
    codex: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
    opencode: 'bg-sky-500/15 text-sky-300 border-sky-500/30',
    agy: 'bg-violet-500/15 text-violet-300 border-violet-500/30',
  };
  const labels: Record<AgentId, string> = {
    claude: 'Claude Code',
    codex: 'Codex',
    opencode: 'OpenCode',
    agy: 'Agy',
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

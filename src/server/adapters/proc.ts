import { spawn } from 'node:child_process';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { access, constants } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const execFileAsync = promisify(execFile);

/** Extra bin dirs commonly used by CLI agent installers (not always on PATH for GUI-launched processes). */
const EXTRA_BIN_DIRS = [
  path.join(os.homedir(), '.local', 'bin'),
  '/opt/homebrew/bin',
  '/usr/local/bin',
  path.join(os.homedir(), '.bun', 'bin'),
  path.join(os.homedir(), '.npm-global', 'bin'),
  path.join(os.homedir(), '.opencode', 'bin'),
];

export function augmentedEnv(extra: Record<string, string> = {}): NodeJS.ProcessEnv {
  const current = (process.env.PATH ?? '').split(path.delimiter).filter(Boolean);
  const merged = [...current];
  for (const dir of EXTRA_BIN_DIRS) if (!merged.includes(dir)) merged.push(dir);
  return {
    ...process.env,
    PATH: merged.join(path.delimiter),
    NO_COLOR: '1',
    SPEC_COUNCIL_NESTED: '1',
    ...extra,
  };
}

export function shouldDisableExternalMcp(): boolean {
  const v = (process.env.SPEC_COUNCIL_ALLOW_MCP ?? '').toLowerCase();
  return !(v === '1' || v === 'true' || v === 'yes');
}

/** Resolve a binary to an absolute path using the augmented PATH. */
export async function resolveBinary(binary: string): Promise<string | undefined> {
  const envPath = augmentedEnv().PATH ?? '';
  for (const dir of envPath.split(path.delimiter)) {
    if (!dir) continue;
    const candidate = path.join(dir, binary);
    try {
      await access(candidate, constants.X_OK);
      return candidate;
    } catch {
      /* try next */
    }
  }
  return undefined;
}

export async function runCapture(
  bin: string,
  args: string[],
  opts: { cwd?: string; timeoutMs?: number } = {},
): Promise<{ stdout: string; stderr: string }> {
  const { stdout, stderr } = await execFileAsync(bin, args, {
    cwd: opts.cwd,
    env: augmentedEnv(),
    timeout: opts.timeoutMs ?? 20_000,
    maxBuffer: 16 * 1024 * 1024,
  });
  return { stdout: String(stdout), stderr: String(stderr) };
}

export interface StreamProcessOptions {
  bin: string;
  args: string[];
  cwd: string;
  stdin?: string;
  signal?: AbortSignal;
  /** Called for every complete stdout line */
  onLine: (line: string) => void;
  /** Kill if no stdout/stderr output for this long (default 15 min) */
  idleTimeoutMs?: number;
}

export interface StreamProcessResult {
  code: number | null;
  signal: NodeJS.Signals | null;
  stderr: string;
  aborted: boolean;
  idleTimedOut: boolean;
}

/** Spawn a CLI without a shell, stream stdout line-by-line, and clean up the whole process group on abort. */
export function streamProcess(opts: StreamProcessOptions): Promise<StreamProcessResult> {
  return new Promise((resolve, reject) => {
    const child = spawn(opts.bin, opts.args, {
      cwd: opts.cwd,
      env: augmentedEnv(),
      shell: false,
      detached: true, // own process group so we can kill descendants
      stdio: ['pipe', 'pipe', 'pipe'],
    });

    let stderr = '';
    let buffer = '';
    let aborted = false;
    let idleTimedOut = false;
    let settled = false;
    const idleMs = opts.idleTimeoutMs ?? 15 * 60_000;
    let idleTimer: NodeJS.Timeout | undefined;

    const killGroup = (sig: NodeJS.Signals) => {
      if (child.pid === undefined) return;
      try {
        process.kill(-child.pid, sig);
      } catch {
        try {
          child.kill(sig);
        } catch {
          /* already gone */
        }
      }
    };

    const terminate = () => {
      killGroup('SIGTERM');
      setTimeout(() => {
        if (child.exitCode === null && child.signalCode === null) killGroup('SIGKILL');
      }, 3000).unref();
    };

    const resetIdle = () => {
      if (idleTimer) clearTimeout(idleTimer);
      idleTimer = setTimeout(() => {
        idleTimedOut = true;
        terminate();
      }, idleMs);
    };
    resetIdle();

    const onAbort = () => {
      aborted = true;
      terminate();
    };
    if (opts.signal) {
      if (opts.signal.aborted) onAbort();
      else opts.signal.addEventListener('abort', onAbort, { once: true });
    }

    activeChildren.add(child.pid ?? -1);

    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk: string) => {
      resetIdle();
      buffer += chunk;
      let idx: number;
      while ((idx = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, idx).replace(/\r$/, '');
        buffer = buffer.slice(idx + 1);
        if (line.trim()) {
          try {
            opts.onLine(line);
          } catch (err) {
            stderr += `\n[spec-council parser error] ${(err as Error).message}`;
          }
        }
      }
    });

    child.stderr.setEncoding('utf8');
    child.stderr.on('data', (chunk: string) => {
      resetIdle();
      stderr += chunk;
      if (stderr.length > 200_000) stderr = stderr.slice(-100_000);
    });

    child.on('error', (err) => {
      if (settled) return;
      settled = true;
      if (idleTimer) clearTimeout(idleTimer);
      activeChildren.delete(child.pid ?? -1);
      reject(err);
    });

    child.on('close', (code, signal) => {
      if (settled) return;
      settled = true;
      if (idleTimer) clearTimeout(idleTimer);
      activeChildren.delete(child.pid ?? -1);
      opts.signal?.removeEventListener('abort', onAbort);
      if (buffer.trim()) {
        try {
          opts.onLine(buffer.replace(/\r$/, ''));
        } catch {
          /* ignore */
        }
      }
      resolve({ code, signal, stderr, aborted, idleTimedOut });
    });

    if (opts.stdin !== undefined) {
      child.stdin.on('error', () => {
        /* CLI may close stdin early */
      });
      child.stdin.end(opts.stdin);
    } else {
      child.stdin.end();
    }
  });
}

/** PIDs (process-group leaders) of live agent subprocesses, used for cleanup on server shutdown. */
export const activeChildren = new Set<number>();

export function killAllChildren(): void {
  for (const pid of activeChildren) {
    if (pid <= 0) continue;
    try {
      process.kill(-pid, 'SIGTERM');
    } catch {
      /* ignore */
    }
  }
}

export function tryParseJson(line: string): any | undefined {
  const trimmed = line.trim();
  if (!trimmed.startsWith('{')) return undefined;
  try {
    return JSON.parse(trimmed);
  } catch {
    return undefined;
  }
}

export function truncate(text: string, max = 160): string {
  const oneLine = text.replace(/\s+/g, ' ').trim();
  return oneLine.length > max ? `${oneLine.slice(0, max - 1)}…` : oneLine;
}

/** Produce a concise human summary for a tool invocation from heterogeneous CLI payloads. */
export function summarizeTool(name: string, input: unknown): string {
  const i = (input ?? {}) as Record<string, unknown>;
  const pick =
    i.file_path ?? i.filePath ?? i.path ?? i.AbsolutePath ?? i.Path ?? i.pattern ?? i.Pattern ??
    i.query ?? i.Query ?? i.command ?? i.Command ?? i.CommandLine ?? i.cmd ?? i.url ?? i.SearchPath ??
    i.DirectoryPath ?? i.description;
  let detail = '';
  if (Array.isArray(pick)) detail = pick.join(' ');
  else if (typeof pick === 'string') detail = pick;
  else if (input && typeof input === 'object') detail = JSON.stringify(input);
  return truncate(detail ? `${name}: ${detail}` : name);
}

export function stderrTail(stderr: string, max = 800): string {
  const cleaned = stderr
    .split('\n')
    .filter((l) => l.trim() && !/^\s*at\s/.test(l))
    .slice(-12)
    .join('\n');
  return cleaned.length > max ? cleaned.slice(-max) : cleaned;
}

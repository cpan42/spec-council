import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { promisify } from 'node:util';
import type { GitGuardReport } from '../../shared/types.js';

const execFileAsync = promisify(execFile);

export interface GitSnapshot {
  isGitRepo: boolean;
  /** porcelain lines (status + path) */
  entries: string[];
  /** hash of `git diff HEAD` so edits to already-dirty files are also detected */
  diffHash?: string;
}

async function git(cwd: string, args: string[]): Promise<string> {
  const { stdout } = await execFileAsync('git', args, { cwd, timeout: 15_000, maxBuffer: 32 * 1024 * 1024 });
  return String(stdout);
}

export async function gitSnapshot(workspacePath: string): Promise<GitSnapshot> {
  try {
    const status = await git(workspacePath, ['status', '--porcelain=v1', '--untracked-files=all']);
    let diffHash: string | undefined;
    try {
      const diff = await git(workspacePath, ['diff', 'HEAD', '--no-ext-diff', '--binary']);
      diffHash = createHash('sha1').update(diff).digest('hex');
    } catch {
      /* repo without commits: rely on porcelain only */
    }
    return {
      isGitRepo: true,
      entries: status.split('\n').map((l) => l.trimEnd()).filter(Boolean),
      diffHash,
    };
  } catch {
    return { isGitRepo: false, entries: [] };
  }
}

/**
 * Compare before/after snapshots. The workspace may already be dirty before the round,
 * so we flag only entries that appeared, disappeared, or whose diff content changed during the round.
 */
export function compareSnapshots(before: GitSnapshot, after: GitSnapshot): GitGuardReport {
  if (!before.isGitRepo || !after.isGitRepo) return { isGitRepo: false };
  const beforeSet = new Set(before.entries);
  const afterSet = new Set(after.entries);
  const appeared = after.entries.filter((e) => !beforeSet.has(e));
  const disappeared = before.entries.filter((e) => !afterSet.has(e));
  const changedFiles = [...new Set([...appeared, ...disappeared].map((e) => e.slice(3)))];
  if (changedFiles.length === 0 && before.diffHash && after.diffHash && before.diffHash !== after.diffHash) {
    changedFiles.push('(content of already-modified tracked files changed)');
  }
  return {
    isGitRepo: true,
    cleanBefore: before.entries.length === 0,
    cleanAfter: changedFiles.length === 0,
    changedFiles,
  };
}

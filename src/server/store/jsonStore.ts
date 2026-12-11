import { mkdir, readFile, readdir, rename, unlink, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { CouncilSession, SessionSummary } from '../../shared/types.js';

export function defaultDataDir(): string {
  return process.env.SPEC_COUNCIL_HOME ?? path.join(os.homedir(), '.spec-council');
}

/** Resolve a user-supplied filesystem path, expanding leading `~` or `~/` to the user's home directory. */
export function expandHomePath(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (trimmed === '~') return os.homedir();
  if (trimmed.startsWith('~/') || trimmed.startsWith('~\\')) {
    return path.resolve(os.homedir(), trimmed.slice(2));
  }
  return path.resolve(trimmed);
}

/** Atomic JSON-file session store: one file per session in <dataDir>/sessions. */
export class JsonSessionStore {
  readonly dir: string;
  /** Guaranteed-empty isolated working directory for General / No-Repository sessions */
  readonly emptyWorkspaceDir: string;
  /** Local directory storing pasted/uploaded image attachments for CLI multimodal inspection */
  readonly attachmentsDir: string;
  private writeChains = new Map<string, Promise<void>>();

  constructor(dataDir = defaultDataDir()) {
    this.dir = path.join(dataDir, 'sessions');
    this.emptyWorkspaceDir = path.join(dataDir, '_general-workspace');
    this.attachmentsDir = path.join(dataDir, 'attachments');
  }

  async init(): Promise<void> {
    await mkdir(this.dir, { recursive: true });
    await mkdir(this.emptyWorkspaceDir, { recursive: true });
    await mkdir(this.attachmentsDir, { recursive: true });
  }

  private file(id: string): string {
    if (!/^[\w-]+$/.test(id)) throw new Error(`invalid session id: ${id}`);
    return path.join(this.dir, `${id}.json`);
  }

  async get(id: string): Promise<CouncilSession | undefined> {
    try {
      return JSON.parse(await readFile(this.file(id), 'utf8')) as CouncilSession;
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
      throw err;
    }
  }

  /** Serialize writes per session; write to temp file then rename for atomicity. */
  save(session: CouncilSession): Promise<void> {
    const target = this.file(session.id);
    const snapshot = JSON.stringify(session, null, 2);
    const prev = this.writeChains.get(session.id) ?? Promise.resolve();
    const next = prev
      .catch(() => undefined)
      .then(async () => {
        const tmp = `${target}.${process.pid}.${Date.now()}.tmp`;
        await writeFile(tmp, snapshot, 'utf8');
        await rename(tmp, target);
      });
    this.writeChains.set(session.id, next);
    next.finally(() => {
      if (this.writeChains.get(session.id) === next) this.writeChains.delete(session.id);
    }).catch(() => undefined);
    return next;
  }

  async delete(id: string): Promise<void> {
    await (this.writeChains.get(id) ?? Promise.resolve()).catch(() => undefined);
    try {
      await unlink(this.file(id));
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err;
    }
  }

  async list(): Promise<SessionSummary[]> {
    let files: string[] = [];
    try {
      files = (await readdir(this.dir)).filter((f) => f.endsWith('.json'));
    } catch {
      return [];
    }
    const out: SessionSummary[] = [];
    for (const f of files) {
      try {
        const s = JSON.parse(await readFile(path.join(this.dir, f), 'utf8')) as CouncilSession;
        out.push(summarize(s));
      } catch {
        /* skip corrupt file */
      }
    }
    return out.sort((a, b) => b.updatedAt - a.updatedAt);
  }

  /** Wait for all pending writes (used on shutdown). */
  async flush(): Promise<void> {
    await Promise.allSettled([...this.writeChains.values()]);
  }
}

export function summarize(s: CouncilSession): SessionSummary {
  return {
    id: s.id,
    title: s.title,
    workspacePath: s.workspacePath,
    memberCount: s.members.length,
    roundCount: s.rounds.length,
    leaderReviewCount: s.leaderReviews.length,
    createdAt: s.createdAt,
    updatedAt: s.updatedAt,
  };
}

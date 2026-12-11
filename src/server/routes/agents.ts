import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { readdir, stat } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { Hono } from 'hono';
import { streamSSE } from 'hono/streaming';
import type { AdapterRegistry } from '../adapters/registry.js';
import { DEFAULT_JUDGE_PROMPT } from '../orchestrator/judge.js';
import { expandHomePath } from '../store/jsonStore.js';

const execFileAsync = promisify(execFile);

export function createMetaRoutes(registry: AdapterRegistry, defaultWorkspacePath: string): Hono {
  const app = new Hono();

  app.get('/agents', async (c) => {
    const refresh = c.req.query('refresh') === '1' || c.req.query('refresh') === 'true';
    const agents = await registry.detectAll(refresh);
    return c.json({ agents });
  });

  /** Progressive agent detection stream: emits cached/placeholder states immediately, then each agent as it resolves. */
  app.get('/agents/stream', (c) => {
    const refresh = c.req.query('refresh') === '1' || c.req.query('refresh') === 'true';
    return streamSSE(c, async (stream) => {
      let aborted = false;
      stream.onAbort(() => {
        aborted = true;
      });

      const initial = registry.getInitialStates(refresh);
      await stream.writeSSE({ event: 'init', data: JSON.stringify({ agents: initial }) });

      const pending = initial.filter((a) => a.detecting);
      await Promise.all(
        pending.map(async (stub) => {
          const info = await registry.detectOne(stub.id, refresh);
          if (aborted) return;
          try {
            await stream.writeSSE({ event: 'agent', data: JSON.stringify({ agent: info }) });
          } catch {
            aborted = true;
          }
        }),
      );

      if (!aborted) {
        try {
          await stream.writeSSE({ event: 'done', data: '{}' });
        } catch {
          /* client closed */
        }
      }
    });
  });

  app.get('/defaults', (c) => {
    return c.json({
      defaultWorkspacePath,
      defaultJudgePrompt: DEFAULT_JUDGE_PROMPT,
    });
  });

  app.get('/workspace/inspect', async (c) => {
    const raw = (c.req.query('path') || defaultWorkspacePath).trim();
    const resolved = expandHomePath(raw);
    try {
      const s = await stat(resolved);
      if (!s.isDirectory()) {
        return c.json({ exists: false, path: resolved, error: 'Path is not a directory' }, 400);
      }
    } catch {
      return c.json({ exists: false, path: resolved, error: 'Directory does not exist' }, 400);
    }

    let isGitRepo = false;
    let branch: string | undefined;
    let dirtyCount = 0;
    try {
      const [br, st] = await Promise.all([
        execFileAsync('git', ['rev-parse', '--abbrev-ref', 'HEAD'], { cwd: resolved, timeout: 5_000 }),
        execFileAsync('git', ['status', '--porcelain=v1'], { cwd: resolved, timeout: 5_000 }),
      ]);
      isGitRepo = true;
      branch = String(br.stdout).trim();
      dirtyCount = String(st.stdout)
        .split('\n')
        .filter((l) => l.trim().length > 0).length;
    } catch {
      /* not a git repo */
    }

    return c.json({
      exists: true,
      path: resolved,
      name: path.basename(resolved),
      isGitRepo,
      branch,
      dirtyCount,
    });
  });

  app.get('/workspace/browse', async (c) => {
    const raw = (c.req.query('path') || '').trim();
    const showHidden = c.req.query('hidden') === '1' || c.req.query('hidden') === 'true';
    const home = os.homedir();
    const candidate = raw ? expandHomePath(raw) : home;

    let resolved = candidate;
    try {
      const s = await stat(resolved);
      if (!s.isDirectory()) resolved = path.dirname(resolved);
    } catch {
      resolved = home;
    }

    try {
      const dirents = await readdir(resolved, { withFileTypes: true });
      const entries = dirents
        .filter((d) => d.isDirectory())
        .filter((d) => showHidden || !d.name.startsWith('.'))
        .map((d) => {
          const full = path.join(resolved, d.name);
          return {
            name: d.name,
            path: full,
            isGitRepo: existsSync(path.join(full, '.git')),
          };
        })
        .sort((a, b) => a.name.localeCompare(b.name));

      const parent = path.dirname(resolved);
      return c.json({
        path: resolved,
        parent: parent !== resolved ? parent : null,
        home,
        entries,
      });
    } catch (err) {
      return c.json({ error: `Cannot read directory: ${(err as Error).message}` }, 400);
    }
  });

  return app;
}

import { execFile } from 'node:child_process';
import { stat } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { Hono } from 'hono';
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

  return app;
}

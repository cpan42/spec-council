import { mkdir, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { Hono } from 'hono';
import type { CouncilOrchestrator } from '../orchestrator/runner.js';
import { buildExportBundle } from '../orchestrator/judge.js';
import { expandHomePath, type JsonSessionStore } from '../store/jsonStore.js';

export function createSessionRoutes(
  orchestrator: CouncilOrchestrator,
  store: JsonSessionStore,
  defaultExportBaseDir?: string,
): Hono {
  const app = new Hono();

  app.get('/sessions', async (c) => {
    const sessions = await store.list();
    return c.json({ sessions });
  });

  app.post('/sessions', async (c) => {
    try {
      const body = await c.req.json();
      const rawWorkspace = String(body.workspacePath ?? '').trim();
      let workspacePath = '';
      if (rawWorkspace) {
        workspacePath = expandHomePath(rawWorkspace);
        try {
          const s = await stat(workspacePath);
          if (!s.isDirectory()) return c.json({ error: 'workspacePath is not a directory' }, 400);
        } catch {
          return c.json({ error: `Directory not found: ${workspacePath}` }, 400);
        }
      }

      const session = await orchestrator.createSession({
        title: body.title,
        workspacePath,
        members: Array.isArray(body.members) ? body.members : [],
      });

      const initialImages = Array.isArray(body.images) ? body.images : undefined;
      if ((typeof body.initialPrompt === 'string' && body.initialPrompt.trim()) || initialImages?.length) {
        await orchestrator.dispatchRound(session.id, {
          prompt: typeof body.initialPrompt === 'string' ? body.initialPrompt : '',
          images: initialImages,
          kind: 'initial',
        });
      }

      const fresh = (await orchestrator.getSession(session.id)) ?? session;
      return c.json({ session: fresh }, 201);
    } catch (err) {
      return c.json({ error: (err as Error).message }, 400);
    }
  });

  app.get('/sessions/:id', async (c) => {
    const session = await orchestrator.getSession(c.req.param('id'));
    if (!session) return c.json({ error: 'Session not found' }, 404);
    return c.json({ session });
  });

  app.delete('/sessions/:id', async (c) => {
    await orchestrator.deleteSession(c.req.param('id'));
    return c.json({ ok: true });
  });

  app.post('/sessions/:id/rounds', async (c) => {
    try {
      const body = await c.req.json();
      const round = await orchestrator.dispatchRound(c.req.param('id'), {
        prompt: String(body.prompt ?? ''),
        images: Array.isArray(body.images) ? body.images : undefined,
        kind: body.kind,
        targetMemberIds: Array.isArray(body.targetMemberIds) ? body.targetMemberIds : undefined,
      });
      return c.json({ round }, 201);
    } catch (err) {
      return c.json({ error: (err as Error).message }, 400);
    }
  });

  app.post('/sessions/:id/rounds/:roundId/members/:memberId/cancel', (c) => {
    const cancelled = orchestrator.cancelMember(
      c.req.param('id'),
      c.req.param('roundId'),
      c.req.param('memberId'),
    );
    return c.json({ cancelled });
  });

  app.post('/sessions/:id/rounds/:roundId/members/:memberId/retry', async (c) => {
    try {
      await orchestrator.retryMember(c.req.param('id'), c.req.param('roundId'), c.req.param('memberId'));
      return c.json({ ok: true });
    } catch (err) {
      return c.json({ error: (err as Error).message }, 400);
    }
  });

  app.post('/sessions/:id/judge', async (c) => {
    try {
      const body = await c.req.json();
      const reviews = await orchestrator.runLeaderReviews(c.req.param('id'), {
        leaders: Array.isArray(body.leaders) ? body.leaders : [],
        blindMode: body.blindMode !== false,
        judgePrompt: typeof body.judgePrompt === 'string' ? body.judgePrompt : undefined,
        includePartialResponses: Boolean(body.includePartialResponses),
        includedRoundIds: Array.isArray(body.includedRoundIds) ? body.includedRoundIds : undefined,
        includedMemberIds: Array.isArray(body.includedMemberIds) ? body.includedMemberIds : undefined,
      });
      return c.json({ reviews }, 201);
    } catch (err) {
      return c.json({ error: (err as Error).message }, 400);
    }
  });

  app.post('/sessions/:id/reviews/:reviewId/followup', async (c) => {
    try {
      const body = await c.req.json();
      const turn = await orchestrator.followUpLeader(
        c.req.param('id'),
        c.req.param('reviewId'),
        String(body.prompt ?? ''),
        Array.isArray(body.images) ? body.images : undefined,
      );
      return c.json({ turn }, 201);
    } catch (err) {
      return c.json({ error: (err as Error).message }, 400);
    }
  });

  app.post('/sessions/:id/reviews/:reviewId/turns/:turnId/cancel', (c) => {
    const cancelled = orchestrator.cancelLeaderTurn(
      c.req.param('id'),
      c.req.param('reviewId'),
      c.req.param('turnId'),
    );
    return c.json({ cancelled });
  });

  app.delete('/sessions/:id/reviews/:reviewId', async (c) => {
    try {
      const deleted = await orchestrator.deleteLeaderReview(c.req.param('id'), c.req.param('reviewId'));
      return c.json({ deleted });
    } catch (err) {
      return c.json({ error: (err as Error).message }, 400);
    }
  });

  app.post('/sessions/:id/reviews/:reviewId/retry', async (c) => {
    try {
      const turn = await orchestrator.retryLeaderReview(c.req.param('id'), c.req.param('reviewId'));
      return c.json({ turn });
    } catch (err) {
      return c.json({ error: (err as Error).message }, 400);
    }
  });

  app.post('/sessions/:id/export', async (c) => {
    try {
      const session = await orchestrator.getSession(c.req.param('id'));
      if (!session) return c.json({ error: 'Session not found' }, 404);
      const body = await c.req.json().catch(() => ({}));
      const includeRawProposals = Boolean(body.includeRawProposals);
      const bundle = buildExportBundle(session, {
        reviewId: typeof body.reviewId === 'string' ? body.reviewId : undefined,
        includeDecisionAppendix: Boolean(body.includeDecisionAppendix),
        includeRawProposals,
      });

      const rawDir = typeof body.saveToDir === 'string' ? body.saveToDir.trim() : '';
      const rawPath = typeof body.saveToPath === 'string' ? body.saveToPath.trim() : '';

      if (rawDir || rawPath) {
        // Multi-file folder export when saveToDir is specified, or when includeRawProposals is true,
        // or when the target path doesn't end with .md.
        const isSingleMdFile = Boolean(rawPath) && rawPath.toLowerCase().endsWith('.md') && !includeRawProposals && !rawDir;

        const exportBase = session.workspacePath || defaultExportBaseDir || process.cwd();
        const resolveExportTarget = (p: string) =>
          p.startsWith('~') || path.isAbsolute(p) ? expandHomePath(p) : path.resolve(exportBase, p);

        if (isSingleMdFile) {
          const targetPath = resolveExportTarget(rawPath);
          await mkdir(path.dirname(targetPath), { recursive: true });
          await writeFile(targetPath, bundle.markdown, 'utf8');
          return c.json({
            markdown: bundle.markdown,
            suggestedDir: bundle.suggestedDir,
            files: bundle.files,
            savedPath: targetPath,
            savedFiles: [targetPath],
          });
        }

        // Folder export: write design.md + proposals/*.md into the target directory
        const dirInput = rawDir || (rawPath.toLowerCase().endsWith('.md') ? path.dirname(rawPath) : rawPath);
        const mainFileName =
          !rawDir && rawPath.toLowerCase().endsWith('.md') ? path.basename(rawPath) : 'design.md';
        const targetDir = resolveExportTarget(dirInput);

        const savedFiles: string[] = [];
        for (const f of bundle.files) {
          const rel = f.relativePath === 'design.md' ? mainFileName : f.relativePath;
          const dest = path.resolve(targetDir, rel);
          await mkdir(path.dirname(dest), { recursive: true });
          await writeFile(dest, f.content, 'utf8');
          savedFiles.push(dest);
        }

        return c.json({
          markdown: bundle.markdown,
          suggestedDir: bundle.suggestedDir,
          files: bundle.files,
          savedDir: targetDir,
          savedPath: savedFiles[0],
          savedFiles,
        });
      }

      return c.json({
        markdown: bundle.markdown,
        suggestedDir: bundle.suggestedDir,
        files: bundle.files,
      });
    } catch (err) {
      return c.json({ error: (err as Error).message }, 400);
    }
  });

  return app;
}

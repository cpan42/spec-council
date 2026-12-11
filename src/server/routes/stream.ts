import { Hono } from 'hono';
import { streamSSE } from 'hono/streaming';
import type { CouncilOrchestrator } from '../orchestrator/runner.js';

export function createStreamRoutes(orchestrator: CouncilOrchestrator): Hono {
  const app = new Hono();

  app.get('/sessions/:id/stream', async (c) => {
    const id = c.req.param('id');
    const session = await orchestrator.getSession(id);
    if (!session) return c.json({ error: 'Session not found' }, 404);

    return streamSSE(c, async (stream) => {
      let closed = false;
      let writeChain = Promise.resolve();
      let cleanup = () => {};

      const enqueue = (payload: unknown) => {
        if (closed) return;
        writeChain = writeChain
          .then(() =>
            stream.writeSSE({
              event: 'council',
              data: JSON.stringify(payload),
            }),
          )
          .catch(() => {
            cleanup();
          });
      };

      // Send full state immediately so reconnects or page refreshes are always in sync
      enqueue({ type: 'session_snapshot', session });

      const unsubscribe = orchestrator.subscribe(id, (evt) => enqueue(evt));
      const heartbeat = setInterval(() => {
        enqueue({ type: 'heartbeat', ts: Date.now() });
      }, 15_000);

      await new Promise<void>((resolve) => {
        cleanup = () => {
          if (closed) return;
          closed = true;
          clearInterval(heartbeat);
          unsubscribe();
          resolve();
        };
        stream.onAbort(cleanup);
      });
    });
  });

  return app;
}

import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { serveStatic } from '@hono/node-server/serve-static';
import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { AdapterRegistry } from './adapters/registry.js';
import { CouncilOrchestrator } from './orchestrator/runner.js';
import { createMetaRoutes } from './routes/agents.js';
import { createAttachmentRoutes } from './routes/attachments.js';
import { createSessionRoutes } from './routes/sessions.js';
import { createStreamRoutes } from './routes/stream.js';
import { expandHomePath, JsonSessionStore } from './store/jsonStore.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export interface ServerContext {
  app: Hono;
  registry: AdapterRegistry;
  store: JsonSessionStore;
  orchestrator: CouncilOrchestrator;
}

export interface CreateServerOptions {
  defaultWorkspacePath?: string;
  dataDir?: string;
  registry?: AdapterRegistry;
  webDistDir?: string;
}

export async function createServer(options: CreateServerOptions = {}): Promise<ServerContext> {
  const defaultWorkspacePath = expandHomePath(options.defaultWorkspacePath ?? process.cwd());
  const registry = options.registry ?? new AdapterRegistry();
  const store = new JsonSessionStore(options.dataDir);
  await store.init();
  const orchestrator = new CouncilOrchestrator(registry, store);

  const app = new Hono();
  app.use('/api/*', cors());

  app.get('/api/health', (c) => c.json({ ok: true, name: 'spec-council', version: '0.1.0' }));
  app.route('/api', createMetaRoutes(registry, defaultWorkspacePath));
  app.route('/api', createAttachmentRoutes(store));
  app.route('/api', createSessionRoutes(orchestrator, store, defaultWorkspacePath));
  app.route('/api', createStreamRoutes(orchestrator));

  // Serve compiled Vite frontend in production (`dist/web`)
  const webDist = options.webDistDir ?? resolveWebDistDir();
  if (webDist && existsSync(path.join(webDist, 'index.html'))) {
    const relRoot = path.relative(process.cwd(), webDist) || '.';
    app.use('/assets/*', serveStatic({ root: relRoot }));
    app.use('/favicon.svg', serveStatic({ root: relRoot }));
    app.get('*', async (c) => {
      if (c.req.path.startsWith('/api/')) return c.json({ error: 'Not found' }, 404);
      const html = await readFile(path.join(webDist, 'index.html'), 'utf8');
      return c.html(html);
    });
  } else {
    app.get('/', (c) =>
      c.text(
        'Spec Council API server is running.\nRun `pnpm run build` to bundle the Web UI, or `pnpm run dev` for Vite dev mode on http://localhost:5173.\n',
      ),
    );
  }

  return { app, registry, store, orchestrator };
}

function resolveWebDistDir(): string | undefined {
  // When running compiled `dist/server/index.js` -> `dist/web`
  // When running via `tsx src/cli.ts` -> `<repo>/dist/web`
  const candidates = [
    path.resolve(__dirname, '../web'),
    path.resolve(__dirname, '../../dist/web'),
  ];
  return candidates.find((p) => existsSync(path.join(p, 'index.html')));
}

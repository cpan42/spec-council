#!/usr/bin/env node
import { spawn } from 'node:child_process';
import net from 'node:net';
import path from 'node:path';
import { serve } from '@hono/node-server';
import { killAllChildren } from './server/adapters/proc.js';
import { createServer } from './server/index.js';
import { expandHomePath } from './server/store/jsonStore.js';

interface CliFlags {
  workspaceDir: string;
  port: number;
  portExplicit: boolean;
  openBrowser: boolean;
  dataDir?: string;
}

function parseArgs(argv: string[]): CliFlags {
  let workspaceDir = process.cwd();
  let port = Number(process.env.PORT ?? 3000);
  let portExplicit = Boolean(process.env.PORT);
  let openBrowser = true;
  let dataDir: string | undefined;

  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '-h' || a === '--help') {
      console.log(`
Spec Council — Local multi-coding-agent deliberation & Design Diff platform

Usage:
  spec-council [workspace-dir] [options]

Options:
  -p, --port <number>    Port to listen on (default: 3000; auto-increments if busy)
  --no-open              Do not open browser automatically
  --data-dir <path>      Override session storage directory (default: ~/.spec-council)
  -h, --help             Show this help message
`);
      process.exit(0);
    } else if (a === '-p' || a === '--port') {
      port = Number(argv[++i]);
      portExplicit = true;
    } else if (a === '--no-open') {
      openBrowser = false;
    } else if (a === '--data-dir') {
      dataDir = argv[++i];
    } else if (!a.startsWith('-')) {
      workspaceDir = expandHomePath(a);
    }
  }

  return { workspaceDir, port, portExplicit, openBrowser, dataDir };
}

function findAvailablePort(startPort: number, strict: boolean): Promise<number> {
  return new Promise((resolve, reject) => {
    const tryPort = (p: number) => {
      const srv = net.createServer();
      srv.unref();
      srv.on('error', (err: NodeJS.ErrnoException) => {
        if (!strict && err.code === 'EADDRINUSE' && p < startPort + 20) {
          tryPort(p + 1);
        } else {
          reject(err);
        }
      });
      srv.listen(p, '127.0.0.1', () => {
        srv.close(() => resolve(p));
      });
    };
    tryPort(startPort);
  });
}

function openUrl(url: string): void {
  const cmd = process.platform === 'darwin' ? 'open' : process.platform === 'win32' ? 'cmd' : 'xdg-open';
  const args = process.platform === 'win32' ? ['/c', 'start', '', url] : [url];
  try {
    const child = spawn(cmd, args, { detached: true, stdio: 'ignore' });
    child.unref();
  } catch {
    /* ignore */
  }
}

async function main(): Promise<void> {
  const flags = parseArgs(process.argv.slice(2));
  const port = await findAvailablePort(flags.port, flags.portExplicit);
  const { app, orchestrator, registry } = await createServer({
    defaultWorkspacePath: flags.workspaceDir,
    dataDir: flags.dataDir,
  });

  const server = serve({ fetch: app.fetch, port, hostname: '127.0.0.1' }, () => {
    const url = `http://localhost:${port}`;
    console.log(`\n  Spec Council running at ${url}`);
    console.log(`  Default workspace:      ${flags.workspaceDir}\n`);
    if (flags.openBrowser) openUrl(url);
  });

  // Pre-warm agent CLI detection in background
  void registry.detectAll().catch(() => undefined);

  let shuttingDown = false;
  const shutdown = async () => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log('\nShutting down Spec Council…');
    server.close();
    await orchestrator.shutdown();
    killAllChildren();
    process.exit(0);
  };

  process.on('SIGINT', () => void shutdown());
  process.on('SIGTERM', () => void shutdown());
}

main().catch((err) => {
  console.error('Failed to start Spec Council:', err);
  process.exit(1);
});

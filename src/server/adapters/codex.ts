import { readFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { AgentInfo, AgentModelOption } from '../../shared/types.js';
import type { AdapterCallbacks, AdapterRunOptions, AdapterRunResult, AgentAdapter } from './types.js';
import {
  resolveBinary,
  runCapture,
  shouldDisableExternalMcp,
  streamProcess,
  stderrTail,
  summarizeTool,
  tryParseJson,
  truncate,
} from './proc.js';
import { DEFAULT_MODEL, isDefaultModel } from './claude.js';

/**
 * Codex CLI adapter.
 * Read-only strategy: `-s read-only` OS sandbox (writes are blocked at the kernel sandbox level)
 * plus `approval_policy="never"` so it never blocks waiting for an interactive approval.
 */
export class CodexAdapter implements AgentAdapter {
  readonly id = 'codex' as const;
  readonly name = 'Codex CLI';
  readonly binary = 'codex';
  readonly readOnlySummary = '-s read-only sandbox + approval_policy=never';

  async detect(): Promise<AgentInfo> {
    const binaryPath = await resolveBinary(this.binary);
    const models: AgentModelOption[] = [{ id: DEFAULT_MODEL, label: 'CLI default (~/.codex/config.toml)' }];
    const configured = await readCodexConfiguredModels();
    for (const m of configured) if (!models.some((x) => x.id === m)) models.push({ id: m, label: `${m} (from config.toml)` });
    for (const m of ['gpt-5.5', 'gpt-5.5-codex', 'gpt-5', 'o3']) {
      if (!models.some((x) => x.id === m)) models.push({ id: m, label: m });
    }
    const base: AgentInfo = {
      id: this.id,
      name: this.name,
      binary: this.binary,
      installed: Boolean(binaryPath),
      binaryPath,
      supportsDynamicModels: false,
      defaultModel: DEFAULT_MODEL,
      readOnlySummary: this.readOnlySummary,
      models,
    };
    if (!binaryPath) return { ...base, error: 'codex not found on PATH' };
    try {
      const { stdout } = await runCapture(binaryPath, ['--version'], { timeoutMs: 15_000 });
      base.version = stdout.trim().split('\n')[0];
    } catch (err) {
      base.error = `version check failed: ${(err as Error).message}`;
    }
    return base;
  }

  buildArgs(options: AdapterRunOptions): string[] {
    const common = ['--json', '--skip-git-repo-check', '-c', 'approval_policy="never"', '-c', 'sandbox_mode="read-only"'];
    if (shouldDisableExternalMcp()) common.push('-c', 'mcp_servers={}');
    const modelArgs = isDefaultModel(options.model) ? [] : ['-m', options.model];
    const imageArgs = (options.imagePaths ?? []).flatMap((p) => ['-i', p]);
    if (options.resumeSessionId) {
      // `exec resume` has no -s/-C flags; sandbox is set via config override and cwd via spawn cwd.
      return ['exec', 'resume', ...common, ...modelArgs, ...imageArgs, options.resumeSessionId, '-'];
    }
    return ['exec', ...common, '-s', 'read-only', '-C', options.workspacePath, ...modelArgs, ...imageArgs, '-'];
  }

  async run(options: AdapterRunOptions, cb: AdapterCallbacks): Promise<AdapterRunResult> {
    const bin = (await resolveBinary(this.binary)) ?? this.binary;
    const parser = new CodexStreamParser(cb);
    const prompt = options.systemPreamble && !options.resumeSessionId
      ? `${options.systemPreamble}\n\n---\n\n${options.prompt}`
      : options.prompt;

    const result = await streamProcess({
      bin,
      args: this.buildArgs(options),
      cwd: options.workspacePath,
      stdin: prompt,
      signal: options.signal,
      onLine: (line) => parser.handle(line),
    });

    if (result.aborted) throw new Error('cancelled');
    if (result.idleTimedOut) throw new Error('timed out waiting for Codex output');
    if (parser.errorMessage && !parser.content) throw new Error(parser.errorMessage);
    if (result.code !== 0 && !parser.content) {
      throw new Error(`codex exited with code ${result.code}: ${stderrTail(result.stderr)}`);
    }
    return { content: parser.content, externalSessionId: parser.sessionId, servedModel: parser.servedModel };
  }
}

async function readCodexConfiguredModels(): Promise<string[]> {
  const home = process.env.CODEX_HOME ?? path.join(os.homedir(), '.codex');
  try {
    const text = await readFile(path.join(home, 'config.toml'), 'utf8');
    const found = new Set<string>();
    for (const match of text.matchAll(/^\s*model\s*=\s*"([^"]+)"/gm)) found.add(match[1]);
    return [...found];
  } catch {
    return [];
  }
}

export class CodexStreamParser {
  sessionId?: string;
  servedModel?: string;
  errorMessage?: string;
  private messages: string[] = [];
  private fallbackMessages: string[] = [];

  constructor(private cb: AdapterCallbacks) {}

  get content(): string {
    const active = this.messages.join('\n\n').trim();
    return active || this.fallbackMessages.join('\n\n').trim();
  }

  private demotePreToolMessages(): void {
    if (this.messages.length === 0) return;
    for (const msg of this.messages) {
      this.cb.onActivity?.({ ts: Date.now(), kind: 'status', summary: truncate(msg, 200) });
    }
    this.fallbackMessages = [...this.messages];
    this.messages = [];
    this.cb.onTextReplace?.('');
  }

  handle(line: string): void {
    const evt = tryParseJson(line);
    if (!evt) return;
    const reportedModel = evt.model ?? evt.thread?.model ?? evt.turn?.model;
    if (typeof reportedModel === 'string' && reportedModel.trim() && this.servedModel !== reportedModel.trim()) {
      this.servedModel = reportedModel.trim();
      this.cb.onServedModel?.(this.servedModel);
    }
    switch (evt.type) {
      case 'thread.started':
        if (evt.thread_id) {
          this.sessionId = evt.thread_id;
          this.cb.onSessionId?.(evt.thread_id);
        }
        this.cb.onActivity?.({ ts: Date.now(), kind: 'status', summary: 'Codex thread started' });
        return;
      case 'item.started':
      case 'item.updated':
      case 'item.completed': {
        const item = evt.item ?? {};
        const done = evt.type === 'item.completed';
        if (item.type === 'agent_message' && done && typeof item.text === 'string') {
          this.messages.push(item.text);
          this.cb.onTextReplace?.(this.messages.join('\n\n').trim());
        } else if (item.type === 'reasoning' && done && item.text) {
          this.cb.onActivity?.({ ts: Date.now(), kind: 'thinking', summary: truncate(item.text, 200) });
        } else if (item.type === 'command_execution' && evt.type === 'item.started') {
          this.demotePreToolMessages();
          this.cb.onActivity?.({ ts: Date.now(), kind: 'tool', summary: summarizeTool('shell', { command: cleanCommand(item.command) }) });
        } else if (item.type === 'file_change' && evt.type !== 'item.updated') {
          this.cb.onActivity?.({ ts: Date.now(), kind: 'status', summary: 'Attempted file change (blocked by read-only sandbox)' });
        } else if (item.type === 'mcp_tool_call' && evt.type === 'item.started') {
          this.demotePreToolMessages();
          this.cb.onActivity?.({ ts: Date.now(), kind: 'tool', summary: summarizeTool(`${item.server ?? 'mcp'}.${item.tool ?? 'tool'}`, item.arguments) });
        } else if (item.type === 'web_search' && evt.type === 'item.started') {
          this.demotePreToolMessages();
          this.cb.onActivity?.({ ts: Date.now(), kind: 'tool', summary: summarizeTool('web_search', { query: item.query }) });
        } else if (item.type === 'error' && item.message) {
          this.cb.onActivity?.({ ts: Date.now(), kind: 'status', summary: truncate(`error: ${item.message}`) });
        }
        return;
      }
      case 'turn.failed':
        this.errorMessage = evt.error?.message ?? 'Codex turn failed';
        return;
      case 'error':
        this.errorMessage = evt.message ?? 'Codex error';
        return;
      default:
        return;
    }
  }
}

function cleanCommand(command: unknown): string {
  if (typeof command !== 'string') return JSON.stringify(command);
  // Codex wraps commands like: /bin/zsh -lc "node -p ..." — show the inner command
  const m = command.match(/^\S*sh -l?c (["'])([\s\S]*)\1$/);
  return m ? m[2].replace(/\\"/g, '"') : command;
}

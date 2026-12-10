import type { AgentInfo, AgentModelOption } from '../../shared/types.js';
import type { AdapterCallbacks, AdapterRunOptions, AdapterRunResult, AgentAdapter } from './types.js';
import { resolveBinary, runCapture, streamProcess, stderrTail, summarizeTool, tryParseJson, truncate } from './proc.js';
import { DEFAULT_MODEL, isDefaultModel } from './claude.js';

/**
 * OpenCode adapter.
 * Read-only strategy: built-in `plan` agent, whose permission ruleset denies `edit: *`
 * (only its own plan files under .opencode/plans are writable).
 */
export class OpenCodeAdapter implements AgentAdapter {
  readonly id = 'opencode' as const;
  readonly name = 'OpenCode';
  readonly binary = 'opencode';
  readonly readOnlySummary = '--agent plan (built-in ruleset denies edit:*)';

  private modelCache?: { at: number; models: AgentModelOption[] };

  async detect(): Promise<AgentInfo> {
    const binaryPath = await resolveBinary(this.binary);
    const base: AgentInfo = {
      id: this.id,
      name: this.name,
      binary: this.binary,
      installed: Boolean(binaryPath),
      binaryPath,
      supportsDynamicModels: true,
      defaultModel: DEFAULT_MODEL,
      readOnlySummary: this.readOnlySummary,
      models: [{ id: DEFAULT_MODEL, label: 'CLI default (opencode config)' }],
    };
    if (!binaryPath) return { ...base, error: 'opencode not found on PATH' };
    try {
      const { stdout } = await runCapture(binaryPath, ['--version'], { timeoutMs: 15_000 });
      base.version = stdout.trim().split('\n').pop();
    } catch (err) {
      base.error = `version check failed: ${(err as Error).message}`;
    }
    try {
      base.models.push(...(await this.listModels(binaryPath)));
    } catch (err) {
      base.error = `${base.error ? `${base.error}; ` : ''}model listing failed: ${(err as Error).message}`;
    }
    return base;
  }

  private async listModels(binaryPath: string): Promise<AgentModelOption[]> {
    if (this.modelCache && Date.now() - this.modelCache.at < 5 * 60_000) return this.modelCache.models;
    const { stdout } = await runCapture(binaryPath, ['models'], { timeoutMs: 30_000 });
    const models = parseOpenCodeModels(stdout);
    this.modelCache = { at: Date.now(), models };
    return models;
  }

  buildArgs(options: AdapterRunOptions): string[] {
    const args = ['run', '--format', 'json', '--agent', 'plan', '--dir', options.workspacePath];
    if (!isDefaultModel(options.model)) args.push('-m', options.model);
    if (options.resumeSessionId) args.push('-s', options.resumeSessionId);
    return args;
  }

  async run(options: AdapterRunOptions, cb: AdapterCallbacks): Promise<AdapterRunResult> {
    const bin = (await resolveBinary(this.binary)) ?? this.binary;
    const parser = new OpenCodeStreamParser(cb);
    const prompt = options.systemPreamble && !options.resumeSessionId
      ? `${options.systemPreamble}\n\n---\n\n${options.prompt}`
      : options.prompt;

    const result = await streamProcess({
      bin,
      args: this.buildArgs(options),
      cwd: options.workspacePath,
      stdin: prompt, // `opencode run` reads the message from stdin when no positional message is given
      signal: options.signal,
      onLine: (line) => parser.handle(line),
    });

    if (result.aborted) throw new Error('cancelled');
    if (result.idleTimedOut) throw new Error('timed out waiting for OpenCode output');
    if (parser.errorMessage && !parser.content) throw new Error(parser.errorMessage);
    if (result.code !== 0 && !parser.content) {
      throw new Error(`opencode exited with code ${result.code}: ${stderrTail(result.stderr)}`);
    }
    if (!parser.content && result.stderr.trim()) {
      throw new Error(`opencode produced no answer: ${stderrTail(result.stderr)}`);
    }
    return { content: parser.content, externalSessionId: parser.sessionId };
  }
}

export function parseOpenCodeModels(stdout: string): AgentModelOption[] {
  return stdout
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => /^[\w.-]+\/[\w.:@/-]+$/.test(l))
    .map((id) => ({ id, label: id, provider: id.split('/')[0] }));
}

export class OpenCodeStreamParser {
  sessionId?: string;
  errorMessage?: string;
  /** text parts keyed by part id, in arrival order (parts may be re-emitted as they grow) */
  private parts = new Map<string, string>();

  constructor(private cb: AdapterCallbacks) {}

  get content(): string {
    return [...this.parts.values()].join('\n\n').trim();
  }

  handle(line: string): void {
    const evt = tryParseJson(line);
    if (!evt) return;
    const sid = evt.sessionID ?? evt.part?.sessionID;
    if (sid && !this.sessionId) {
      this.sessionId = sid;
      this.cb.onSessionId?.(sid);
    }
    const part = evt.part ?? {};
    switch (evt.type) {
      case 'text':
        if (typeof part.text === 'string') {
          this.parts.set(part.id ?? `p${this.parts.size}`, part.text);
          this.cb.onTextReplace?.(this.content);
        }
        return;
      case 'reasoning':
        if (part.text) this.cb.onActivity?.({ ts: Date.now(), kind: 'thinking', summary: truncate(part.text, 200) });
        return;
      case 'tool_use': {
        const input = part.state?.input;
        const status = part.state?.status;
        let summary = summarizeTool(part.tool ?? 'tool', input);
        if (status === 'error') summary = truncate(`${summary} → blocked/error: ${part.state?.error ?? ''}`);
        this.cb.onActivity?.({ ts: Date.now(), kind: 'tool', summary });
        return;
      }
      case 'step_start':
        return;
      case 'error':
        this.errorMessage = evt.error?.data?.message ?? evt.error?.message ?? evt.message ?? 'OpenCode error';
        return;
      default:
        return;
    }
  }
}

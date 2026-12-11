import type { AgentInfo, AgentModelOption } from '../../shared/types.js';
import type { AdapterCallbacks, AdapterRunOptions, AdapterRunResult, AgentAdapter } from './types.js';
import { resolveBinary, runCapture, streamProcess, stderrTail, summarizeTool, tryParseJson, truncate } from './proc.js';
import { DEFAULT_MODEL, isDefaultModel } from './claude.js';

/**
 * Pi coding agent (`pi`) adapter.
 * Read-only strategy: `--tools read,grep,find,ls` (strict allowlist excluding write/edit/bash)
 * plus `--no-mcp` by default (opt-in via SPEC_COUNCIL_ALLOW_MCP=1).
 */
export class PiAdapter implements AgentAdapter {
  readonly id = 'pi' as const;
  readonly name = 'Pi';
  readonly binary = 'pi';
  readonly readOnlySummary = '--tools read,grep,find,ls --no-mcp (strict allowlist; write/edit/bash disabled)';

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
      models: [{ id: DEFAULT_MODEL, label: 'CLI default (pi settings)' }],
    };
    if (!binaryPath) return { ...base, error: 'pi not found on PATH' };
    try {
      const { stdout } = await runCapture(binaryPath, ['--version'], { timeoutMs: 15_000 });
      base.version = stdout.trim().split('\n')[0];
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
    const { stdout } = await runCapture(binaryPath, ['--list-models'], { timeoutMs: 30_000 });
    const models = parsePiModels(stdout);
    this.modelCache = { at: Date.now(), models };
    return models;
  }

  buildArgs(options: AdapterRunOptions): string[] {
    const args = ['-p', '--mode', 'json', '--tools', 'read,grep,find,ls'];
    if (process.env.SPEC_COUNCIL_ALLOW_MCP !== '1') {
      args.push('--no-mcp');
    }
    if (options.systemPreamble && !options.resumeSessionId) {
      args.push('--append-system-prompt', options.systemPreamble);
    }
    if (!isDefaultModel(options.model)) {
      args.push('--model', options.model);
    }
    if (options.resumeSessionId) {
      args.push('--session', options.resumeSessionId);
    }
    for (const img of options.imagePaths ?? []) {
      args.push(`@${img}`);
    }
    return args;
  }

  async run(options: AdapterRunOptions, cb: AdapterCallbacks): Promise<AdapterRunResult> {
    const bin = (await resolveBinary(this.binary)) ?? this.binary;
    const parser = new PiStreamParser(cb);

    const result = await streamProcess({
      bin,
      args: this.buildArgs(options),
      cwd: options.workspacePath,
      stdin: options.prompt, // `pi -p` reads prompt cleanly from stdin, avoiding OS ARG_MAX limits
      signal: options.signal,
      onLine: (line) => parser.handle(line),
    });

    if (result.aborted) throw new Error('cancelled');
    if (result.idleTimedOut) throw new Error('timed out waiting for pi output');
    if (parser.errorMessage && !parser.content) throw new Error(parser.errorMessage);
    if (result.code !== 0 && !parser.content) {
      throw new Error(`pi exited with code ${result.code}: ${stderrTail(result.stderr)}`);
    }
    if (!parser.content && result.stderr.trim()) {
      throw new Error(`pi produced no answer: ${stderrTail(result.stderr)}`);
    }
    return { content: parser.content, externalSessionId: parser.sessionId, servedModel: parser.servedModel };
  }
}

export function parsePiModels(stdout: string): AgentModelOption[] {
  const cleaned = stdout
    .replace(/\x1b\[[0-9;]*[A-Za-z]/g, '')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  const models: AgentModelOption[] = [];
  const seen = new Set<string>();
  for (const line of cleaned) {
    // Skip table header ("provider   model   context ...") or separator rows
    if (/^provider\s+model\b/i.test(line) || /^[-=]+/.test(line)) continue;
    const cols = line.split(/\s+/);
    if (cols.length < 2) continue;
    const [provider, model] = cols;
    if (!/^[a-z0-9][a-z0-9._-]*$/i.test(provider) || !/^[a-z0-9][a-z0-9._:@/-]*$/i.test(model)) continue;
    const id = `${provider}/${model}`;
    if (seen.has(id)) continue;
    seen.add(id);
    models.push({ id, label: id, provider });
  }
  return models;
}

export class PiStreamParser {
  sessionId?: string;
  servedModel?: string;
  errorMessage?: string;
  private currentTurnText = '';
  private finalText = '';
  private fallbackText = '';
  private thinkingBuf = '';

  constructor(private cb: AdapterCallbacks) {}

  get content(): string {
    return (this.finalText || this.currentTurnText || this.fallbackText).trim();
  }

  private flushThinking(): void {
    const t = this.thinkingBuf.trim();
    this.thinkingBuf = '';
    if (!t) return;
    const firstLine = t.split('\n')[0].replace(/^\*+|\*+$/g, '').trim();
    this.cb.onActivity?.({
      ts: Date.now(),
      kind: 'thinking',
      summary: truncate(firstLine || t, 180),
    });
  }

  private demoteNarrationBeforeTool(): void {
    const narration = this.currentTurnText.trim();
    if (narration) {
      this.fallbackText = narration;
      this.cb.onActivity?.({ ts: Date.now(), kind: 'status', summary: truncate(narration, 200) });
      this.currentTurnText = '';
      this.cb.onTextReplace?.('');
    }
  }

  handle(line: string): void {
    const evt = tryParseJson(line);
    if (!evt) return;

    if (evt.type === 'session' && typeof evt.id === 'string' && evt.id) {
      if (!this.sessionId) {
        this.sessionId = evt.id;
        this.cb.onSessionId?.(evt.id);
      }
      return;
    }

    if (evt.type === 'message_start' && evt.message?.role === 'assistant') {
      const m = evt.message;
      const modelId =
        typeof m.model === 'string' && m.model.trim()
          ? typeof m.provider === 'string' && m.provider.trim()
            ? `${m.provider.trim()}/${m.model.trim()}`
            : m.model.trim()
          : undefined;
      if (modelId && this.servedModel !== modelId) {
        this.servedModel = modelId;
        this.cb.onServedModel?.(modelId);
        this.cb.onActivity?.({
          ts: Date.now(),
          kind: 'status',
          summary: `Model: ${modelId}`,
        });
      }
      return;
    }

    if (evt.type === 'message_update' && evt.assistantMessageEvent) {
      const ev = evt.assistantMessageEvent;
      switch (ev.type) {
        case 'thinking_delta':
          if (typeof ev.delta === 'string') this.thinkingBuf += ev.delta;
          return;
        case 'thinking_end':
          this.flushThinking();
          return;
        case 'toolcall_start':
          this.flushThinking();
          this.demoteNarrationBeforeTool();
          return;
        case 'text_delta':
          if (typeof ev.delta === 'string' && ev.delta) {
            this.flushThinking();
            this.currentTurnText += ev.delta;
            this.cb.onTextDelta?.(ev.delta);
          }
          return;
        default:
          return;
      }
    }

    if (evt.type === 'tool_execution_start') {
      this.flushThinking();
      this.demoteNarrationBeforeTool();
      this.cb.onActivity?.({
        ts: Date.now(),
        kind: 'tool',
        summary: summarizeTool(evt.toolName ?? 'tool', evt.args),
      });
      return;
    }

    if (evt.type === 'tool_execution_end' && evt.isError) {
      this.cb.onActivity?.({
        ts: Date.now(),
        kind: 'status',
        summary: truncate(`${evt.toolName ?? 'tool'} error`),
      });
      return;
    }

    if ((evt.type === 'message_end' || evt.type === 'turn_end') && evt.message?.role === 'assistant') {
      this.flushThinking();
      const msg = evt.message;
      if (msg.stopReason === 'error' && msg.errorMessage) {
        this.errorMessage = String(msg.errorMessage);
        return;
      }
      if (msg.stopReason === 'toolUse') {
        // Intermediate tool-calling turn; any narration was already demoted
        return;
      }
      const blocks = Array.isArray(msg.content) ? msg.content : [];
      const text = blocks
        .filter((b: any) => b?.type === 'text' && typeof b.text === 'string')
        .map((b: any) => b.text)
        .join('')
        .trim();
      if (text) {
        this.finalText = text;
        if (!this.currentTurnText.trim()) {
          this.cb.onTextReplace?.(text);
        }
      }
      return;
    }

    if (evt.type === 'agent_end' && Array.isArray(evt.messages)) {
      const lastAssistant = [...evt.messages].reverse().find((m: any) => m?.role === 'assistant');
      if (lastAssistant?.stopReason === 'error' && lastAssistant.errorMessage && !this.errorMessage) {
        this.errorMessage = String(lastAssistant.errorMessage);
      }
    }
  }
}

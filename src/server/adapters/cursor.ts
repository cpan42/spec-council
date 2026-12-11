import type { AgentInfo, AgentModelOption } from '../../shared/types.js';
import {
  appendImagePromptHint,
  uniqueImageDirs,
  type AdapterCallbacks,
  type AdapterRunOptions,
  type AdapterRunResult,
  type AgentAdapter,
} from './types.js';
import { resolveBinary, runCapture, streamProcess, stderrTail, summarizeTool, tryParseJson, truncate } from './proc.js';
import { DEFAULT_MODEL, isDefaultModel } from './claude.js';

/**
 * Cursor Agent CLI (`cursor-agent`) adapter.
 * Read-only strategy: `--mode ask --sandbox enabled` — strict read-only codebase
 * exploration and Q&A (verified to block file creation/edits and avoid CreatePlan side effects).
 */
export class CursorAdapter implements AgentAdapter {
  readonly id = 'cursor' as const;
  readonly name = 'Cursor';
  readonly binary = 'cursor-agent';
  readonly readOnlySummary = '--mode ask --sandbox enabled (strict read-only exploration, no edits)';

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
      models: [{ id: DEFAULT_MODEL, label: 'CLI default (auto)' }],
    };
    if (!binaryPath) return { ...base, error: 'cursor-agent not found on PATH' };
    try {
      const { stdout } = await runCapture(binaryPath, ['--version'], { timeoutMs: 15_000 });
      base.version = stdout.trim().split('\n')[0];
    } catch (err) {
      base.error = `version check failed: ${(err as Error).message}`;
    }
    try {
      base.models.push(...(await this.listModels(binaryPath)));
    } catch (err) {
      const msg = (err as Error).message;
      const hint = /authentication required|not logged in/i.test(msg)
        ? 'Not logged in — run "cursor-agent login"'
        : `model listing failed: ${msg}`;
      base.error = `${base.error ? `${base.error}; ` : ''}${hint}`;
    }
    return base;
  }

  private async listModels(binaryPath: string): Promise<AgentModelOption[]> {
    if (this.modelCache && Date.now() - this.modelCache.at < 5 * 60_000) return this.modelCache.models;
    const { stdout } = await runCapture(binaryPath, ['models'], { timeoutMs: 30_000 });
    const models = parseCursorModels(stdout);
    this.modelCache = { at: Date.now(), models };
    return models;
  }

  buildArgs(options: AdapterRunOptions): string[] {
    const args = [
      '-p',
      '--mode',
      'ask',
      '--output-format',
      'stream-json',
      '--stream-partial-output',
      '--sandbox',
      'enabled',
      '--trust',
      '--workspace',
      options.workspacePath,
    ];
    for (const dir of uniqueImageDirs(options.imagePaths)) {
      args.push('--add-dir', dir);
    }
    if (!isDefaultModel(options.model) && options.model.trim().toLowerCase() !== 'auto') {
      args.push('--model', options.model);
    }
    if (options.resumeSessionId) args.push('--resume', options.resumeSessionId);
    return args;
  }

  async run(options: AdapterRunOptions, cb: AdapterCallbacks): Promise<AdapterRunResult> {
    const bin = (await resolveBinary(this.binary)) ?? this.binary;
    const parser = new CursorStreamParser(cb);
    const basePrompt =
      options.systemPreamble && !options.resumeSessionId
        ? `${options.systemPreamble}\n\n---\n\n${options.prompt}`
        : options.prompt;
    const prompt = appendImagePromptHint(basePrompt, options.imagePaths, 'the read tool');

    const result = await streamProcess({
      bin,
      args: this.buildArgs(options),
      cwd: options.workspacePath,
      stdin: prompt, // `cursor-agent -p` reads prompt cleanly from stdin, avoiding OS ARG_MAX limits
      signal: options.signal,
      onLine: (line) => parser.handle(line),
    });

    if (result.aborted) throw new Error('cancelled');
    if (result.idleTimedOut) throw new Error('timed out waiting for cursor-agent output');
    if (parser.errorMessage && !parser.content) throw new Error(parser.errorMessage);
    if (result.code !== 0 && !parser.content) {
      throw new Error(`cursor-agent exited with code ${result.code}: ${stderrTail(result.stderr)}`);
    }
    if (!parser.content && result.stderr.trim()) {
      throw new Error(`cursor-agent produced no answer: ${stderrTail(result.stderr)}`);
    }
    return { content: parser.content, externalSessionId: parser.sessionId, servedModel: parser.servedModel };
  }
}

export function parseCursorModels(stdout: string): AgentModelOption[] {
  const cleaned = stdout
    .replace(/\x1b\[[0-9;]*[A-Za-z]/g, '')
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  const models: AgentModelOption[] = [];
  const seen = new Set<string>();
  for (const line of cleaned) {
    if (/^(available models|tip:)/i.test(line)) continue;
    const match = line.match(/^([a-z0-9][a-z0-9._-]+)\s+-\s+(.+)$/i);
    if (!match) continue;
    const id = match[1].trim();
    const label = match[2].trim();
    if (id.toLowerCase() === 'auto' || seen.has(id)) continue;
    seen.add(id);
    models.push({ id, label: `${label} (${id})` });
  }
  return models;
}

export class CursorStreamParser {
  sessionId?: string;
  servedModel?: string;
  errorMessage?: string;
  private currentTurnText = '';
  private streamedCurrentTurn = false;
  private finalResult = '';
  private fallbackText = '';
  private thinkingBuf = '';

  constructor(private cb: AdapterCallbacks) {}

  get content(): string {
    return (this.currentTurnText || this.finalResult || this.fallbackText).trim();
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
      this.streamedCurrentTurn = false;
      this.cb.onTextReplace?.('');
    }
  }

  handle(line: string): void {
    const evt = tryParseJson(line);
    if (!evt) return;

    if (typeof evt.session_id === 'string' && evt.session_id && !this.sessionId) {
      this.sessionId = evt.session_id;
      this.cb.onSessionId?.(evt.session_id);
    }

    if (evt.type === 'system' && evt.subtype === 'init') {
      if (typeof evt.model === 'string' && evt.model.trim()) {
        const m = evt.model.trim();
        this.servedModel = m;
        this.cb.onServedModel?.(m);
      }
      this.cb.onActivity?.({
        ts: Date.now(),
        kind: 'status',
        summary: `Session started (model: ${evt.model ?? 'auto'})`,
      });
      return;
    }

    if (evt.type === 'thinking') {
      if (evt.subtype === 'delta' && typeof evt.text === 'string') {
        this.thinkingBuf += evt.text;
      } else if (evt.subtype === 'completed') {
        this.flushThinking();
      }
      return;
    }

    if (evt.type === 'tool_call') {
      this.flushThinking();
      const tc = evt.tool_call && typeof evt.tool_call === 'object' ? evt.tool_call : {};
      const toolKey = Object.keys(tc).find((k) => k.endsWith('ToolCall')) ?? Object.keys(tc)[0];
      const payload = toolKey ? tc[toolKey] : undefined;
      const toolName = toolKey ? toolKey.replace(/ToolCall$/, '') : 'tool';

      if (evt.subtype === 'started') {
        this.demoteNarrationBeforeTool();
        this.cb.onActivity?.({
          ts: Date.now(),
          kind: 'tool',
          summary: summarizeTool(toolName, payload?.args),
        });
      } else if (evt.subtype === 'completed') {
        const res = payload?.result;
        if (res?.rejected || res?.error) {
          const reason =
            typeof res.error === 'string'
              ? res.error
              : res.error?.message ?? res.rejected?.reason ?? 'blocked/denied';
          this.cb.onActivity?.({
            ts: Date.now(),
            kind: 'status',
            summary: truncate(`${toolName} blocked: ${reason}`, 180),
          });
        }
      }
      return;
    }

    if (evt.type === 'assistant') {
      this.flushThinking();
      const blocks = Array.isArray(evt.message?.content) ? evt.message.content : [];
      const text = blocks
        .filter((b: any) => b?.type === 'text' && typeof b.text === 'string')
        .map((b: any) => b.text)
        .join('');
      if (!text) return;

      // With `--stream-partial-output`, incremental deltas carry `timestamp_ms`, followed by
      // a final assembled `assistant` event WITHOUT `timestamp_ms`. Avoid duplicating text!
      if (evt.timestamp_ms !== undefined) {
        this.currentTurnText += text;
        this.streamedCurrentTurn = true;
        this.cb.onTextDelta?.(text);
      } else if (!this.streamedCurrentTurn) {
        this.currentTurnText = text;
        this.cb.onTextReplace?.(text);
      } else {
        // Assembled turn complete: keep canonical text in memory without duplicating UI stream
        this.currentTurnText = text;
      }
      return;
    }

    if (evt.type === 'result') {
      this.flushThinking();
      if (evt.is_error || evt.subtype === 'error') {
        this.errorMessage = String(evt.result || evt.error || 'cursor-agent error');
      }
      if (typeof evt.result === 'string' && evt.result.trim()) {
        this.finalResult = evt.result;
        if (!this.currentTurnText.trim()) {
          this.cb.onTextReplace?.(this.finalResult);
        }
      }
    }
  }
}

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
    for (const img of options.imagePaths ?? []) args.push('-f', img);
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
    return { content: parser.content, externalSessionId: parser.sessionId, servedModel: parser.servedModel };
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
  servedModel?: string;
  errorMessage?: string;
  /** Text parts emitted during the current step */
  private currentStepParts = new Map<string, string>();
  /** Whether the current step invoked any tools (meaning its text is pre-tool narration) */
  private currentStepUsedTools = false;
  /** Final answer text parts from non-tool steps (reason: stop) */
  private finalParts = new Map<string, string>();
  /** Fallback text in case stream ends mid-step before a final stop step */
  private fallbackText = '';

  constructor(private cb: AdapterCallbacks) {}

  get content(): string {
    const committed = [...this.finalParts.values()].join('\n\n').trim();
    if (committed) return committed;
    const active = [...this.currentStepParts.values()].join('\n\n').trim();
    return active || this.fallbackText;
  }

  private flushStepAsNarration(): void {
    const narration = [...this.currentStepParts.values()].join('\n\n').trim();
    if (narration) {
      this.fallbackText = narration;
      this.cb.onActivity?.({ ts: Date.now(), kind: 'status', summary: truncate(narration, 200) });
    }
    this.currentStepParts.clear();
    const committed = [...this.finalParts.values()].join('\n\n').trim();
    this.cb.onTextReplace?.(committed);
  }

  handle(line: string): void {
    const evt = tryParseJson(line);
    if (!evt) return;
    const sid = evt.sessionID ?? evt.part?.sessionID;
    if (sid && !this.sessionId) {
      this.sessionId = sid;
      this.cb.onSessionId?.(sid);
    }
    const modelId = evt.part?.modelID ?? evt.modelID ?? evt.model;
    if (typeof modelId === 'string' && modelId.trim() && this.servedModel !== modelId.trim()) {
      this.servedModel = modelId.trim();
      this.cb.onServedModel?.(this.servedModel);
    }

    const part = evt.part ?? {};
    switch (evt.type) {
      case 'step_start':
        this.currentStepParts.clear();
        this.currentStepUsedTools = false;
        return;
      case 'text':
        if (typeof part.text === 'string') {
          this.currentStepParts.set(part.id ?? `p${this.currentStepParts.size}`, part.text);
          const preview = [...this.finalParts.values(), ...this.currentStepParts.values()].join('\n\n').trim();
          this.cb.onTextReplace?.(preview);
        }
        return;
      case 'reasoning':
        if (part.text) this.cb.onActivity?.({ ts: Date.now(), kind: 'thinking', summary: truncate(part.text, 200) });
        return;
      case 'tool_use': {
        this.currentStepUsedTools = true;
        // Demote any pre-tool narration already streamed in this step into the activity log
        if (this.currentStepParts.size > 0) this.flushStepAsNarration();
        const input = part.state?.input;
        const status = part.state?.status;
        let summary = summarizeTool(part.tool ?? 'tool', input);
        if (status === 'error') summary = truncate(`${summary} → blocked/error: ${part.state?.error ?? ''}`);
        this.cb.onActivity?.({ ts: Date.now(), kind: 'tool', summary });
        return;
      }
      case 'step_finish': {
        const isToolStep = part.reason === 'tool-calls' || this.currentStepUsedTools;
        if (isToolStep) {
          this.flushStepAsNarration();
        } else if (this.currentStepParts.size > 0) {
          for (const [k, v] of this.currentStepParts.entries()) {
            this.finalParts.set(k, v);
          }
          this.currentStepParts.clear();
          this.cb.onTextReplace?.([...this.finalParts.values()].join('\n\n').trim());
        }
        return;
      }
      case 'error':
        this.errorMessage = evt.error?.data?.message ?? evt.error?.message ?? evt.message ?? 'OpenCode error';
        return;
      default:
        return;
    }
  }
}

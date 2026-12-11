import type { AgentInfo } from '../../shared/types.js';
import type { AdapterCallbacks, AdapterRunOptions, AdapterRunResult, AgentAdapter } from './types.js';
import { resolveBinary, runCapture, streamProcess, stderrTail, summarizeTool, tryParseJson, truncate } from './proc.js';

export const DEFAULT_MODEL = 'default';

/** Treat "default" / empty as "don't pass a model flag" so the CLI's own configured default is used. */
export function isDefaultModel(model: string | undefined): boolean {
  return !model || model === DEFAULT_MODEL;
}

/**
 * Claude Code adapter.
 * Read-only strategy: `--permission-mode dontAsk` (anything not pre-approved is auto-denied, never prompts),
 * explicit allow-list of read-only tools, and explicit deny-list of all file-mutating tools.
 */
export class ClaudeAdapter implements AgentAdapter {
  readonly id = 'claude' as const;
  readonly name = 'Claude Code';
  readonly binary = 'claude';
  readonly readOnlySummary =
    '--permission-mode dontAsk + allow Read/Grep/Glob/WebSearch/WebFetch/read-only git + deny Edit/Write/NotebookEdit';

  static readonly ALLOWED_TOOLS = [
    'Read',
    'Grep',
    'Glob',
    'LS',
    'WebSearch',
    'WebFetch',
    'Bash(git log:*)',
    'Bash(git show:*)',
    'Bash(git diff:*)',
    'Bash(git status:*)',
    'Bash(git ls-files:*)',
    'Bash(ls:*)',
    'Bash(cat:*)',
    'Bash(wc:*)',
    'Bash(rg:*)',
  ];
  static readonly DISALLOWED_TOOLS = ['Edit', 'Write', 'MultiEdit', 'NotebookEdit'];

  async detect(): Promise<AgentInfo> {
    const binaryPath = await resolveBinary(this.binary);
    const base: AgentInfo = {
      id: this.id,
      name: this.name,
      binary: this.binary,
      installed: Boolean(binaryPath),
      binaryPath,
      supportsDynamicModels: false,
      defaultModel: DEFAULT_MODEL,
      readOnlySummary: this.readOnlySummary,
      models: [
        { id: DEFAULT_MODEL, label: 'CLI default (your configured model)' },
        { id: 'opus', label: 'opus (latest Opus alias)' },
        { id: 'sonnet', label: 'sonnet (latest Sonnet alias)' },
        { id: 'haiku', label: 'haiku (latest Haiku alias)' },
      ],
    };
    if (!binaryPath) return { ...base, error: 'claude not found on PATH' };
    try {
      const { stdout } = await runCapture(binaryPath, ['--version'], { timeoutMs: 15_000 });
      base.version = stdout.trim().split('\n')[0];
    } catch (err) {
      base.error = `version check failed: ${(err as Error).message}`;
    }
    return base;
  }

  buildArgs(options: AdapterRunOptions): string[] {
    const args = [
      '-p',
      '--output-format',
      'stream-json',
      '--verbose',
      '--include-partial-messages',
      '--permission-mode',
      'dontAsk',
      '--allowedTools',
      ClaudeAdapter.ALLOWED_TOOLS.join(','),
      '--disallowedTools',
      ClaudeAdapter.DISALLOWED_TOOLS.join(','),
    ];
    if (!isDefaultModel(options.model)) args.push('--model', options.model);
    if (options.systemPreamble) args.push('--append-system-prompt', options.systemPreamble);
    if (options.resumeSessionId) args.push('--resume', options.resumeSessionId);
    return args;
  }

  async run(options: AdapterRunOptions, cb: AdapterCallbacks): Promise<AdapterRunResult> {
    const bin = (await resolveBinary(this.binary)) ?? this.binary;
    const args = this.buildArgs(options);
    const parser = new ClaudeStreamParser(cb);

    const result = await streamProcess({
      bin,
      args,
      cwd: options.workspacePath,
      stdin: options.prompt, // prompt via stdin avoids argv size limits
      signal: options.signal,
      onLine: (line) => parser.handle(line),
    });

    if (result.aborted) throw new Error('cancelled');
    if (result.idleTimedOut) throw new Error('timed out waiting for Claude Code output');
    if (parser.errorMessage) throw new Error(parser.errorMessage);
    if (result.code !== 0 && !parser.content) {
      throw new Error(`claude exited with code ${result.code}: ${stderrTail(result.stderr)}`);
    }
    return { content: parser.content, externalSessionId: parser.sessionId };
  }
}

export class ClaudeStreamParser {
  content = '';
  sessionId?: string;
  errorMessage?: string;
  private streamedText = '';
  private sawPartial = false;

  constructor(private cb: AdapterCallbacks) {}

  handle(line: string): void {
    const evt = tryParseJson(line);
    if (!evt) return;

    if (evt.session_id && !this.sessionId) {
      this.sessionId = evt.session_id;
      this.cb.onSessionId?.(evt.session_id);
    }

    switch (evt.type) {
      case 'system':
        if (evt.subtype === 'init') {
          this.cb.onActivity?.({ ts: Date.now(), kind: 'status', summary: `Session started (model: ${evt.model ?? 'default'})` });
        } else if (evt.subtype === 'api_retry') {
          this.cb.onActivity?.({ ts: Date.now(), kind: 'status', summary: `API retry #${evt.attempt}` });
        }
        return;
      case 'stream_event': {
        const e = evt.event;
        if (evt.parent_tool_use_id) return; // ignore subagent internals
        if (e?.type === 'content_block_delta' && e.delta?.type === 'text_delta' && typeof e.delta.text === 'string') {
          this.sawPartial = true;
          this.streamedText += e.delta.text;
          this.cb.onTextDelta?.(e.delta.text);
        } else if (e?.type === 'message_start' && this.streamedText && !this.streamedText.endsWith('\n\n')) {
          // New assistant message after tool use: separate paragraphs in the live stream
          this.streamedText += '\n\n';
          this.cb.onTextDelta?.('\n\n');
        }
        return;
      }
      case 'assistant': {
        if (evt.parent_tool_use_id) return;
        const blocks: any[] = evt.message?.content ?? [];
        for (const block of blocks) {
          if (block.type === 'tool_use') {
            this.cb.onActivity?.({ ts: Date.now(), kind: 'tool', summary: summarizeTool(block.name, block.input) });
          } else if (block.type === 'thinking' && block.thinking) {
            this.cb.onActivity?.({ ts: Date.now(), kind: 'thinking', summary: truncate(block.thinking, 200) });
          } else if (block.type === 'text' && block.text && !this.sawPartial) {
            this.streamedText += (this.streamedText ? '\n\n' : '') + block.text;
            this.cb.onTextReplace?.(this.streamedText);
          }
        }
        return;
      }
      case 'result': {
        if (evt.is_error || (evt.subtype && evt.subtype !== 'success')) {
          this.errorMessage = String(evt.result || evt.error || evt.subtype || 'Claude Code returned an error');
        }
        // The final `result` field holds the last assistant message; prefer full streamed text for completeness.
        const finalText = typeof evt.result === 'string' ? evt.result : '';
        this.content = this.streamedText.trim() || finalText;
        if (finalText && !this.streamedText.trim()) this.cb.onTextReplace?.(finalText);
        if (Array.isArray(evt.permission_denials) && evt.permission_denials.length) {
          this.cb.onActivity?.({
            ts: Date.now(),
            kind: 'status',
            summary: `Read-only guard blocked ${evt.permission_denials.length} mutating tool call(s)`,
          });
        }
        return;
      }
      default:
        return;
    }
  }

  /** Called when stream ends without a result event */
  finalize(): void {
    if (!this.content) this.content = this.streamedText.trim();
  }
}

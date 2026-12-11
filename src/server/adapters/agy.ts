import { readFile } from 'node:fs/promises';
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
 * Antigravity CLI (`agy`) adapter.
 * Read-only strategy: `--mode plan --sandbox` (blocks workspace mutations and shell commands,
 * allowing read-only repo inspection).
 */
export class AgyAdapter implements AgentAdapter {
  readonly id = 'agy' as const;
  readonly name = 'Antigravity (agy)';
  readonly binary = 'agy';
  readonly readOnlySummary = '--mode plan --sandbox (blocks workspace edits & shell commands)';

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
      models: [{ id: DEFAULT_MODEL, label: 'CLI default (agy config)' }],
    };
    if (!binaryPath) return { ...base, error: 'agy not found on PATH' };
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
    const { stdout } = await runCapture(binaryPath, ['models'], { timeoutMs: 30_000 });
    const models = parseAgyModels(stdout);
    this.modelCache = { at: Date.now(), models };
    return models;
  }

  buildArgs(options: AdapterRunOptions): string[] {
    const args = [
      '--input-format',
      'stream-json',
      '--output-format',
      'stream-json',
      '--mode',
      'plan',
      '--sandbox',
      '--disable-slash-commands',
    ];
    for (const dir of uniqueImageDirs(options.imagePaths)) {
      args.push('--add-dir', dir);
    }
    if (!isDefaultModel(options.model)) args.push('--model', options.model);
    if (options.resumeSessionId) args.push('-r', options.resumeSessionId);
    return args;
  }

  async run(options: AdapterRunOptions, cb: AdapterCallbacks): Promise<AdapterRunResult> {
    const bin = (await resolveBinary(this.binary)) ?? this.binary;
    const parser = new AgyStreamParser(cb);

    const agyNote =
      'IMPORTANT: Include your COMPLETE technical design directly in your final response text (do not only link to an external plan artifact file).';
    const basePrompt =
      options.systemPreamble && !options.resumeSessionId
        ? `${options.systemPreamble}\n${agyNote}\n\n---\n\n${options.prompt}`
        : options.prompt;
    const prompt = appendImagePromptHint(basePrompt, options.imagePaths, 'the read_file tool');

    // Stream prompt as NDJSON over stdin to avoid OS ARG_MAX / E2BIG limits on large Leader Judge prompts
    const stdinPayload = `${JSON.stringify({ event: 'user', message: { content: prompt } })}\n`;

    const result = await streamProcess({
      bin,
      args: this.buildArgs(options),
      cwd: options.workspacePath,
      stdin: stdinPayload,
      signal: options.signal,
      onLine: (line) => parser.handle(line),
    });

    if (result.aborted) throw new Error('cancelled');
    if (result.idleTimedOut) throw new Error('timed out waiting for agy output');
    if (parser.errorMessage && !parser.content) throw new Error(parser.errorMessage);
    if (result.code !== 0 && !parser.content) {
      throw new Error(`agy exited with code ${result.code}: ${stderrTail(result.stderr)}`);
    }

    let content = parser.content;
    // If plan mode wrote a rich implementation_plan.md artifact and only returned a short pointer summary,
    // surface the artifact content so the user sees the full design inline.
    if (parser.planArtifactPath && (content.length < 500 || content.includes('implementation_plan.md'))) {
      try {
        const artifact = (await readFile(parser.planArtifactPath, 'utf8')).trim();
        if (artifact.length > content.length) {
          content = content ? `${artifact}\n\n---\n\n${content}` : artifact;
          cb.onTextReplace?.(content);
        }
      } catch {
        /* ignore if artifact not readable */
      }
    }

    return { content, externalSessionId: parser.sessionId, servedModel: parser.servedModel };
  }
}

export function parseAgyModels(stdout: string): AgentModelOption[] {
  // Strip ANSI escape codes and spinner carriage-return frames
  const cleaned = stdout
    .replace(/\x1b\[[0-9;]*[A-Za-z]/g, '')
    .split('\n')
    .map((line) => line.split('\r').pop() ?? '')
    .map((line) => line.trim())
    .filter(Boolean);

  const models: AgentModelOption[] = [];
  for (const line of cleaned) {
    if (line.toLowerCase().includes('fetching available models')) continue;
    const match = line.match(/^([a-z0-9][a-z0-9._-]+)(?:\t+|\s{2,})(.+)$/);
    if (match) {
      models.push({ id: match[1], label: `${match[2].trim()} (${match[1]})` });
    }
  }
  return models;
}

export class AgyStreamParser {
  sessionId?: string;
  servedModel?: string;
  errorMessage?: string;
  planArtifactPath?: string;
  private streamed = '';
  private finalResult = '';
  private seenTools = new Set<string>();

  constructor(private cb: AdapterCallbacks) {}

  get content(): string {
    return (this.finalResult || this.streamed).trim();
  }

  handle(line: string): void {
    const evt = tryParseJson(line);
    if (!evt) return;

    const cid = evt.conversation_id ?? evt.step_update?.conversation_id ?? evt.result?.conversation_id;
    if (cid && !this.sessionId) {
      this.sessionId = cid;
      this.cb.onSessionId?.(cid);
    }

    if (evt.event === 'init') {
      if (typeof evt.init?.model === 'string' && evt.init.model.trim()) {
        const m = evt.init.model.trim();
        this.servedModel = m;
        this.cb.onServedModel?.(m);
      }
      this.cb.onActivity?.({
        ts: Date.now(),
        kind: 'status',
        summary: `Session started (model: ${evt.init?.model ?? 'default'})`,
      });
      return;
    }

    if (evt.event === 'step_update' && evt.step_update) {
      const su = evt.step_update;
      if (su.step_type === 'tool' && su.tool_name) {
        const key = `${su.step_index}:${su.tool_name}`;
        const params = su.tool_info?.parameters;
        const p = params?.Path ?? params?.path;
        if (su.tool_name === 'write_file' && typeof p === 'string' && p.endsWith('implementation_plan.md')) {
          this.planArtifactPath = p;
        }
        if (su.state === 'ACTIVE' && !this.seenTools.has(key)) {
          this.seenTools.add(key);
          this.cb.onActivity?.({
            ts: Date.now(),
            kind: 'tool',
            summary: summarizeTool(su.tool_name, params),
          });
        } else if (su.state === 'ERROR') {
          this.cb.onActivity?.({
            ts: Date.now(),
            kind: 'status',
            summary: truncate(`${su.tool_name} blocked: ${su.tool_info?.error?.message ?? 'denied'}`),
          });
        }
      } else if (su.step_type === 'agent_response' && typeof su.text_delta === 'string' && su.text_delta) {
        this.streamed += su.text_delta;
        this.cb.onTextDelta?.(su.text_delta);
      }
      return;
    }

    if (evt.event === 'result' && evt.result) {
      const r = evt.result;
      if (r.status && r.status !== 'SUCCESS') {
        this.errorMessage = String(r.error || r.status);
      }
      if (typeof r.response === 'string' && r.response.trim()) {
        this.finalResult = r.response;
        if (!this.streamed.trim()) this.cb.onTextReplace?.(this.finalResult);
      }
      if (Array.isArray(r.denied_actions) && r.denied_actions.length) {
        this.cb.onActivity?.({
          ts: Date.now(),
          kind: 'status',
          summary: `Read-only sandbox denied ${r.denied_actions.length} action(s)`,
        });
      }
    }
  }
}

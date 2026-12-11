import { describe, expect, it } from 'vitest';
import { AgyAdapter, AgyStreamParser, parseAgyModels } from '../src/server/adapters/agy.js';
import { CursorAdapter, CursorStreamParser, parseCursorModels } from '../src/server/adapters/cursor.js';
import { PiAdapter, PiStreamParser, parsePiModels } from '../src/server/adapters/pi.js';
import { ClaudeAdapter, ClaudeStreamParser } from '../src/server/adapters/claude.js';
import { CodexAdapter, CodexStreamParser } from '../src/server/adapters/codex.js';
import { OpenCodeAdapter, OpenCodeStreamParser, parseOpenCodeModels } from '../src/server/adapters/opencode.js';

describe('CLI Adapter read-only arg builders', () => {
  it('ClaudeAdapter enforces dontAsk, allowed read-only tools, and disallowed write tools', () => {
    const adapter = new ClaudeAdapter();
    const args = adapter.buildArgs({
      workspacePath: '/tmp/repo',
      model: 'opus',
      prompt: 'design',
      resumeSessionId: 'sess-123',
      systemPreamble: 'READ ONLY',
    });
    expect(args).toContain('--permission-mode');
    expect(args).toContain('dontAsk');
    expect(args).toContain('--strict-mcp-config');
    expect(args).toContain('--allowedTools');
    expect(args.join(' ')).toContain('WebSearch,WebFetch');
    expect(args).toContain('--disallowedTools');
    expect(args.join(' ')).toContain('Edit,Write');
    expect(args).toContain('--model');
    expect(args).toContain('opus');
    expect(args).toContain('--resume');
    expect(args).toContain('sess-123');
    expect(args).toContain('--append-system-prompt');
  });

  it('ClaudeAdapter omits --model when model is default', () => {
    const args = new ClaudeAdapter().buildArgs({ workspacePath: '/tmp', model: 'default', prompt: 'hi' });
    expect(args).not.toContain('--model');
  });

  it('CodexAdapter uses read-only sandbox and stdin prompt for initial and resume turns', () => {
    const adapter = new CodexAdapter();
    const initial = adapter.buildArgs({ workspacePath: '/tmp/repo', model: 'gpt-5', prompt: 'hi' });
    expect(initial.slice(0, 2)).toEqual(['exec', '--json']);
    expect(initial).toContain('-s');
    expect(initial).toContain('read-only');
    expect(initial).toContain('approval_policy="never"');
    expect(initial).toContain('mcp_servers={}');
    expect(initial.at(-1)).toBe('-');

    const resumed = adapter.buildArgs({
      workspacePath: '/tmp/repo',
      model: 'default',
      prompt: 'follow up',
      resumeSessionId: 'thr-99',
    });
    expect(resumed.slice(0, 2)).toEqual(['exec', 'resume']);
    expect(resumed).toContain('sandbox_mode="read-only"');
    expect(resumed.slice(-2)).toEqual(['thr-99', '-']);
  });

  it('OpenCodeAdapter uses built-in plan agent and -s for resume', () => {
    const args = new OpenCodeAdapter().buildArgs({
      workspacePath: '/tmp/repo',
      model: 'deepseek/deepseek-v4-pro',
      prompt: 'hi',
      resumeSessionId: 'ses_abc',
    });
    expect(args).toEqual([
      'run',
      '--format',
      'json',
      '--agent',
      'plan',
      '--dir',
      '/tmp/repo',
      '-m',
      'deepseek/deepseek-v4-pro',
      '-s',
      'ses_abc',
    ]);
  });

  it('AgyAdapter uses --input-format stream-json and --mode plan --sandbox without argv prompt', () => {
    const args = new AgyAdapter().buildArgs({
      workspacePath: '/tmp/repo',
      model: 'gemini-4-neon-high',
      prompt: 'hello',
      resumeSessionId: 'conv-1',
    });
    expect(args).toContain('--input-format');
    expect(args).toContain('--output-format');
    expect(args).toContain('stream-json');
    expect(args).toContain('--mode');
    expect(args).toContain('plan');
    expect(args).toContain('--sandbox');
    expect(args).toContain('-r');
    expect(args).toContain('conv-1');
    expect(args.some((a) => a.startsWith('--print'))).toBe(false);
  });
});

describe('CLI JSONL stream parsers', () => {
  it('ClaudeStreamParser extracts session_id, tool activity, partial deltas, and final result', () => {
    const deltas: string[] = [];
    const activities: string[] = [];
    let sid = '';
    const parser = new ClaudeStreamParser({
      onSessionId: (s) => (sid = s),
      onTextDelta: (d) => deltas.push(d),
      onActivity: (a) => activities.push(a.summary),
    });

    parser.handle(JSON.stringify({ type: 'system', subtype: 'init', session_id: 'c-1', model: 'opus' }));
    parser.handle(
      JSON.stringify({
        type: 'assistant',
        session_id: 'c-1',
        parent_tool_use_id: null,
        message: { content: [{ type: 'tool_use', name: 'Read', input: { file_path: 'package.json' } }] },
      }),
    );
    parser.handle(
      JSON.stringify({
        type: 'stream_event',
        parent_tool_use_id: null,
        event: { type: 'content_block_delta', delta: { type: 'text_delta', text: 'Hello ' } },
      }),
    );
    parser.handle(
      JSON.stringify({
        type: 'stream_event',
        parent_tool_use_id: null,
        event: { type: 'content_block_delta', delta: { type: 'text_delta', text: 'World' } },
      }),
    );
    parser.handle(JSON.stringify({ type: 'result', subtype: 'success', is_error: false, result: 'Hello World' }));

    expect(sid).toBe('c-1');
    expect(deltas.join('')).toBe('Hello World');
    expect(parser.content).toBe('Hello World');
    expect(activities.some((a) => a.includes('Read: package.json'))).toBe(true);
  });

  it('CodexStreamParser demotes pre-tool narration into activities and keeps final agent_message clean', () => {
    const activities: string[] = [];
    let sid = '';
    const parser = new CodexStreamParser({
      onSessionId: (s) => (sid = s),
      onActivity: (a) => activities.push(a.summary),
    });

    parser.handle(JSON.stringify({ type: 'thread.started', thread_id: 'codex-thr-1' }));
    parser.handle(
      JSON.stringify({
        type: 'item.completed',
        item: { id: 'item_0', type: 'agent_message', text: "I'll inspect package.json first." },
      }),
    );
    parser.handle(
      JSON.stringify({
        type: 'item.started',
        item: { id: 'item_1', type: 'command_execution', command: '/bin/zsh -lc "cat package.json"' },
      }),
    );
    parser.handle(
      JSON.stringify({
        type: 'item.completed',
        item: { id: 'item_2', type: 'agent_message', text: '# Architecture\nUse Hono.' },
      }),
    );

    expect(sid).toBe('codex-thr-1');
    expect(parser.content).toBe('# Architecture\nUse Hono.');
    expect(parser.content).not.toContain('inspect package.json');
    expect(activities.some((a) => a.includes('inspect package.json'))).toBe(true);
    expect(activities.some((a) => a.includes('cat package.json'))).toBe(true);
  });

  it('OpenCodeStreamParser demotes tool-step narration and keeps only the final stop step content', () => {
    const activities: string[] = [];
    let sid = '';
    const parser = new OpenCodeStreamParser({
      onSessionId: (s) => (sid = s),
      onActivity: (a) => activities.push(a.summary),
    });

    // Step 1: narration + tool call + tool-calls finish
    parser.handle(JSON.stringify({ type: 'step_start', sessionID: 'ses_oc_1' }));
    parser.handle(
      JSON.stringify({
        type: 'text',
        sessionID: 'ses_oc_1',
        part: { id: 'p0', type: 'text', text: "I'll check README first." },
      }),
    );
    parser.handle(
      JSON.stringify({
        type: 'tool_use',
        sessionID: 'ses_oc_1',
        part: { tool: 'read', state: { status: 'completed', input: { filePath: '/repo/README.md' } } },
      }),
    );
    parser.handle(
      JSON.stringify({ type: 'step_finish', sessionID: 'ses_oc_1', part: { reason: 'tool-calls' } }),
    );

    // Step 2: clean final answer + stop finish
    parser.handle(JSON.stringify({ type: 'step_start', sessionID: 'ses_oc_1' }));
    parser.handle(
      JSON.stringify({
        type: 'text',
        sessionID: 'ses_oc_1',
        part: { id: 'p1', type: 'text', text: '# Final Design\nProposal from DeepSeek' },
      }),
    );
    parser.handle(
      JSON.stringify({ type: 'step_finish', sessionID: 'ses_oc_1', part: { reason: 'stop' } }),
    );

    expect(sid).toBe('ses_oc_1');
    expect(parser.content).toBe('# Final Design\nProposal from DeepSeek');
    expect(parser.content).not.toContain('check README first');
    expect(activities.some((a) => a.includes('check README first'))).toBe(true);
    expect(activities.some((a) => a.includes('/repo/README.md'))).toBe(true);
  });

  it('AgyStreamParser extracts conversation_id, tool steps, text_delta, and plan artifact path', () => {
    const deltas: string[] = [];
    let sid = '';
    const parser = new AgyStreamParser({
      onSessionId: (s) => (sid = s),
      onTextDelta: (d) => deltas.push(d),
    });

    parser.handle(JSON.stringify({ event: 'init', conversation_id: 'agy-conv-1', init: { model: 'gemini-4-neon-high' } }));
    parser.handle(
      JSON.stringify({
        event: 'step_update',
        step_update: {
          step_index: 2,
          state: 'ACTIVE',
          step_type: 'tool',
          tool_name: 'write_file',
          tool_info: { parameters: { Path: '/tmp/brain/implementation_plan.md' } },
        },
      }),
    );
    parser.handle(
      JSON.stringify({
        event: 'step_update',
        step_update: { step_index: 3, state: 'ACTIVE', step_type: 'agent_response', text_delta: 'Design ' },
      }),
    );
    parser.handle(
      JSON.stringify({
        event: 'result',
        result: { conversation_id: 'agy-conv-1', status: 'SUCCESS', response: 'Design complete.' },
      }),
    );

    expect(sid).toBe('agy-conv-1');
    expect(deltas).toEqual(['Design ']);
    expect(parser.planArtifactPath).toBe('/tmp/brain/implementation_plan.md');
    expect(parser.content).toBe('Design complete.');
  });

  it('model list parsers extract provider/model for OpenCode and id/label for Agy', () => {
    const oc = parseOpenCodeModels('deepseek/deepseek-v4-pro\nmoonshotai-cn/kimi-k3\nnot a model line\n');
    expect(oc.map((m) => m.id)).toEqual(['deepseek/deepseek-v4-pro', 'moonshotai-cn/kimi-k3']);

    const agy = parseAgyModels(
      '\r⠋ Fetching available models...\rgemini-4-neon-high             Gemini 4 Neon (High)\nclaude-opus-5-5-high\tClaude Opus 5.5 (High)\n',
    );
    expect(agy.map((m) => m.id)).toEqual(['gemini-4-neon-high', 'claude-opus-5-5-high']);

    const cursor = parseCursorModels(
      'Available models\n\nauto - Auto (default)\ngpt-5.3-codex - Codex 5.3\ngrok-4.7-high-fast - Grok 4.7 High Fast\u200b\u200b\nclaude-opus-5-thinking-high - Claude Opus 5 1M Thinking\n\nTip: use --model <id>\n',
    );
    expect(cursor.map((m) => m.id)).toEqual([
      'gpt-5.3-codex',
      'grok-4.7-high-fast',
      'claude-opus-5-thinking-high',
    ]);
    expect(cursor[1].label).toBe('Grok 4.7 High Fast (grok-4.7-high-fast)');
  });

  it('CursorAdapter builds strict read-only ask args with sandbox, workspace, model, and resume', () => {
    const adapter = new CursorAdapter();
    const args1 = adapter.buildArgs({
      workspacePath: '/repo',
      prompt: 'design auth',
      model: 'claude-opus-5-thinking-high',
    });
    expect(args1).toEqual([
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
      '/repo',
      '--model',
      'claude-opus-5-thinking-high',
    ]);
    expect(args1).not.toContain('--approve-mcps');
    expect(args1).not.toContain('--force');

    const args2 = adapter.buildArgs({
      workspacePath: '/repo',
      prompt: 'follow up',
      model: 'auto',
      resumeSessionId: 'cur-sess-1',
    });
    expect(args2).not.toContain('--model');
    expect(args2).toContain('--resume');
    expect(args2).toContain('cur-sess-1');
  });

  it('CursorStreamParser deduplicates partial deltas vs final assistant event and strips pre-tool narration', () => {
    const deltas: string[] = [];
    const replaces: string[] = [];
    const activities: string[] = [];
    let sid = '';
    let served = '';
    const parser = new CursorStreamParser({
      onSessionId: (s) => (sid = s),
      onServedModel: (m) => (served = m),
      onTextDelta: (d) => deltas.push(d),
      onTextReplace: (t) => replaces.push(t),
      onActivity: (a) => activities.push(`${a.kind}:${a.summary}`),
    });

    parser.handle(
      JSON.stringify({
        type: 'system',
        subtype: 'init',
        session_id: 'cur-123',
        model: 'Gemini 3.5 Flash',
      }),
    );
    parser.handle(JSON.stringify({ type: 'thinking', subtype: 'delta', text: '**Reading package.json**\nDetails...' }));
    parser.handle(JSON.stringify({ type: 'thinking', subtype: 'completed' }));
    // Pre-tool narration should be demoted when tool_call starts
    parser.handle(
      JSON.stringify({
        type: 'assistant',
        message: { role: 'assistant', content: [{ type: 'text', text: 'Let me inspect package.json first.' }] },
        timestamp_ms: 1000,
      }),
    );
    parser.handle(
      JSON.stringify({
        type: 'tool_call',
        subtype: 'started',
        tool_call: { readToolCall: { args: { path: '/repo/package.json' } } },
      }),
    );
    parser.handle(
      JSON.stringify({
        type: 'assistant',
        message: { role: 'assistant', content: [{ type: 'text', text: 'The package is ' }] },
        timestamp_ms: 2000,
      }),
    );
    parser.handle(
      JSON.stringify({
        type: 'assistant',
        message: { role: 'assistant', content: [{ type: 'text', text: 'spec-council.' }] },
        timestamp_ms: 2050,
      }),
    );
    // Final assembled assistant message without timestamp_ms must NOT duplicate text
    parser.handle(
      JSON.stringify({
        type: 'assistant',
        message: { role: 'assistant', content: [{ type: 'text', text: 'The package is spec-council.' }] },
      }),
    );
    parser.handle(
      JSON.stringify({
        type: 'result',
        subtype: 'success',
        is_error: false,
        result: 'The package is spec-council.',
        session_id: 'cur-123',
      }),
    );

    expect(sid).toBe('cur-123');
    expect(served).toBe('Gemini 3.5 Flash');
    expect(parser.content).toBe('The package is spec-council.');
    expect(deltas).toEqual(['Let me inspect package.json first.', 'The package is ', 'spec-council.']);
    expect(replaces).toEqual(['']); // reset once when tool_call demoted pre-tool narration
    expect(activities.some((a) => a.startsWith('thinking:Reading package.json'))).toBe(true);
    expect(activities.some((a) => a.includes('/repo/package.json'))).toBe(true);
    expect(activities.some((a) => a.includes('Let me inspect package.json first.'))).toBe(true);
  });

  it('parsePiModels parses tabular provider/model list', () => {
    const models = parsePiModels(
      'provider   model                      context  max-out  thinking  images\n' +
        'anthropic  claude-opus-5-5            1M       128K     yes       yes\n' +
        'deepseek   deepseek-flash             1M       384K     yes       yes\n',
    );
    expect(models).toEqual([
      { id: 'anthropic/claude-opus-5-5', label: 'anthropic/claude-opus-5-5', provider: 'anthropic' },
      { id: 'deepseek/deepseek-flash', label: 'deepseek/deepseek-flash', provider: 'deepseek' },
    ]);
  });

  it('PiAdapter builds strict read-only tool allowlist args with --no-mcp and --session resume', () => {
    const adapter = new PiAdapter();
    const args1 = adapter.buildArgs({
      workspacePath: '/repo',
      prompt: 'design auth',
      model: 'deepseek/deepseek-flash',
      systemPreamble: 'READ ONLY',
    });
    expect(args1).toEqual([
      '-p',
      '--mode',
      'json',
      '--tools',
      'read,grep,find,ls',
      '--no-mcp',
      '--append-system-prompt',
      'READ ONLY',
      '--model',
      'deepseek/deepseek-flash',
    ]);

    const args2 = adapter.buildArgs({
      workspacePath: '/repo',
      prompt: 'follow up',
      model: 'default',
      resumeSessionId: 'pi-sess-42',
    });
    expect(args2).not.toContain('--model');
    expect(args2).not.toContain('--append-system-prompt');
    expect(args2).toContain('--session');
    expect(args2).toContain('pi-sess-42');
  });

  it('PiStreamParser extracts session, servedModel, tool execution, thinking, and strips pre-tool narration', () => {
    const deltas: string[] = [];
    const replaces: string[] = [];
    const activities: string[] = [];
    let sid = '';
    let served = '';
    const parser = new PiStreamParser({
      onSessionId: (s) => (sid = s),
      onServedModel: (m) => (served = m),
      onTextDelta: (d) => deltas.push(d),
      onTextReplace: (t) => replaces.push(t),
      onActivity: (a) => activities.push(`${a.kind}:${a.summary}`),
    });

    parser.handle(JSON.stringify({ type: 'session', version: 3, id: 'pi-sess-99', cwd: '/repo' }));
    parser.handle(
      JSON.stringify({
        type: 'message_start',
        message: { role: 'assistant', provider: 'deepseek', model: 'deepseek-flash' },
      }),
    );
    parser.handle(
      JSON.stringify({
        type: 'message_update',
        assistantMessageEvent: { type: 'text_delta', delta: 'Checking package.json...' },
      }),
    );
    parser.handle(
      JSON.stringify({
        type: 'tool_execution_start',
        toolName: 'read',
        args: { path: '/repo/package.json' },
      }),
    );
    parser.handle(
      JSON.stringify({
        type: 'message_update',
        assistantMessageEvent: { type: 'thinking_delta', delta: 'Inspecting fields' },
      }),
    );
    parser.handle(
      JSON.stringify({
        type: 'message_update',
        assistantMessageEvent: { type: 'thinking_end' },
      }),
    );
    parser.handle(
      JSON.stringify({
        type: 'message_update',
        assistantMessageEvent: { type: 'text_delta', delta: 'Package is spec-council.' },
      }),
    );
    parser.handle(
      JSON.stringify({
        type: 'turn_end',
        message: {
          role: 'assistant',
          stopReason: 'stop',
          content: [{ type: 'text', text: 'Package is spec-council.' }],
        },
      }),
    );

    expect(sid).toBe('pi-sess-99');
    expect(served).toBe('deepseek/deepseek-flash');
    expect(parser.content).toBe('Package is spec-council.');
    expect(replaces).toEqual(['']);
    expect(deltas).toEqual(['Checking package.json...', 'Package is spec-council.']);
    expect(activities.some((a) => a.includes('/repo/package.json'))).toBe(true);
    expect(activities.some((a) => a.includes('Checking package.json...'))).toBe(true);
    expect(activities.some((a) => a.startsWith('thinking:Inspecting fields'))).toBe(true);
  });

  it('forwards imagePaths natively across all 6 CLI adapters', () => {
    const img = '/tmp/attachments/img_test_1.png';
    const base = { workspacePath: '/repo', prompt: 'Inspect screenshot', model: 'default', imagePaths: [img] };

    const claudeArgs = new ClaudeAdapter().buildArgs(base);
    expect(claudeArgs).toContain('--add-dir');
    expect(claudeArgs).toContain('/tmp/attachments');

    const codexArgs = new CodexAdapter().buildArgs(base);
    expect(codexArgs).toContain('-i');
    expect(codexArgs).toContain(img);

    const ocArgs = new OpenCodeAdapter().buildArgs(base);
    expect(ocArgs).toContain('-f');
    expect(ocArgs).toContain(img);

    const agyArgs = new AgyAdapter().buildArgs(base);
    expect(agyArgs).toContain('--add-dir');
    expect(agyArgs).toContain('/tmp/attachments');

    const cursorArgs = new CursorAdapter().buildArgs(base);
    expect(cursorArgs).toContain('--add-dir');
    expect(cursorArgs).toContain('/tmp/attachments');

    const piArgs = new PiAdapter().buildArgs(base);
    expect(piArgs).toContain(`@${img}`);
  });
});

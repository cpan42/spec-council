import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { AgentId, AgentInfo } from '../src/shared/types.js';
import { AdapterRegistry } from '../src/server/adapters/registry.js';
import type { AdapterCallbacks, AdapterRunOptions, AdapterRunResult, AgentAdapter } from '../src/server/adapters/types.js';
import { createServer } from '../src/server/index.js';

class MockAdapter implements AgentAdapter {
  readonly calls: AdapterRunOptions[] = [];

  constructor(
    readonly id: AgentId,
    readonly name: string,
    readonly binary: string,
  ) {}

  readonly readOnlySummary = 'mock-read-only';

  async detect(): Promise<AgentInfo> {
    return {
      id: this.id,
      name: this.name,
      binary: this.binary,
      installed: true,
      version: '1.0.0-mock',
      supportsDynamicModels: false,
      defaultModel: 'default',
      readOnlySummary: this.readOnlySummary,
      models: [{ id: 'default', label: 'default' }],
    };
  }

  async run(options: AdapterRunOptions, cb: AdapterCallbacks): Promise<AdapterRunResult> {
    this.calls.push(options);
    const sid = `${this.id}_sess_${this.calls.length}`;
    cb.onSessionId?.(options.resumeSessionId ?? sid);
    cb.onActivity?.({ ts: Date.now(), kind: 'tool', summary: `Read: ${options.workspacePath}/README.md` });
    const text = `[${this.id}/${options.model}${options.resumeSessionId ? ` resumed:${options.resumeSessionId}` : ''}] Answer for: ${options.prompt.slice(0, 40)}`;
    cb.onTextDelta?.(text);
    return { content: text, externalSessionId: options.resumeSessionId ?? sid };
  }
}

const tempDirs: string[] = [];

afterEach(async () => {
  while (tempDirs.length) {
    const dir = tempDirs.pop()!;
    await rm(dir, { recursive: true, force: true });
  }
});

describe('Spec Council API & Orchestrator integration', () => {
  it('runs full multi-instance council -> follow-up resume -> multi-Leader judge -> export flow', async () => {
    const dataDir = await mkdtemp(path.join(os.tmpdir(), 'sc-api-data-'));
    const wsDir = await mkdtemp(path.join(os.tmpdir(), 'sc-api-ws-'));
    tempDirs.push(dataDir, wsDir);

    const claude = new MockAdapter('claude', 'Claude Code', 'claude');
    const opencode = new MockAdapter('opencode', 'OpenCode', 'opencode');
    const codex = new MockAdapter('codex', 'Codex', 'codex');
    const agy = new MockAdapter('agy', 'Agy', 'agy');
    const registry = new AdapterRegistry([claude, codex, opencode, agy]);

    const { app, orchestrator } = await createServer({
      defaultWorkspacePath: wsDir,
      dataDir,
      registry,
      webDistDir: '/nonexistent',
    });

    // 1. Health & agents
    const healthRes = await app.request('/api/health');
    expect(healthRes.status).toBe(200);
    const agentsRes = await app.request('/api/agents');
    const agentsJson = (await agentsRes.json()) as { agents: AgentInfo[] };
    expect(agentsJson.agents).toHaveLength(4);

    // 2. Create session with 2x OpenCode (different models) + 1x Claude
    const createRes = await app.request('/api/sessions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        workspacePath: wsDir,
        members: [
          { agentId: 'opencode', model: 'deepseek/deepseek-v4-pro', label: 'OpenCode · deepseek' },
          { agentId: 'opencode', model: 'moonshotai-cn/kimi-k3', label: 'OpenCode · kimi' },
          { agentId: 'claude', model: 'opus', label: 'Claude · opus' },
        ],
        initialPrompt: 'Design a rate limiter for local SSE streams',
      }),
    });
    expect(createRes.status).toBe(201);
    const { session: created } = (await createRes.json()) as { session: any };
    expect(created.members).toHaveLength(3);
    expect(created.rounds).toHaveLength(1);

    // Wait briefly for async mock runs to settle
    await new Promise((r) => setTimeout(r, 80));

    const afterR1 = await orchestrator.getSession(created.id);
    expect(afterR1?.rounds[0].responses[created.members[0].id].status).toBe('done');
    expect(afterR1?.members[0].externalSessionId).toBeTruthy();

    // 3. Targeted follow-up to ONLY member #1 (verifies resumeSessionId is passed!)
    const targetId = created.members[0].id;
    const followRes = await app.request(`/api/sessions/${created.id}/rounds`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        prompt: 'Elaborate on sliding window memory overhead',
        kind: 'targeted',
        targetMemberIds: [targetId],
      }),
    });
    expect(followRes.status).toBe(201);
    await new Promise((r) => setTimeout(r, 80));

    const resumedCall = opencode.calls.find((c) => c.prompt.includes('sliding window'));
    expect(resumedCall?.resumeSessionId).toBe(afterR1?.members[0].externalSessionId);

    // 4. Multi-Leader Blind Review (Codex + Agy)
    const judgeRes = await app.request(`/api/sessions/${created.id}/judge`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        leaders: [
          { agentId: 'codex', model: 'default' },
          { agentId: 'agy', model: 'gemini-4-neon-high' },
        ],
        blindMode: true,
      }),
    });
    expect(judgeRes.status).toBe(201);
    await new Promise((r) => setTimeout(r, 80));

    const afterJudge = await orchestrator.getSession(created.id);
    expect(afterJudge?.leaderReviews).toHaveLength(2);
    expect(afterJudge?.leaderReviews[0].turns[0].status).toBe('done');
    // Both leaders share the same blind proposal mapping for apples-to-apples comparison
    expect(afterJudge?.leaderReviews[0].proposalMapping).toEqual(afterJudge?.leaderReviews[1].proposalMapping);

    // 5. Interactive Leader follow-up chat
    const revId = afterJudge!.leaderReviews[0].id;
    const chatRes = await app.request(`/api/sessions/${created.id}/reviews/${revId}/followup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prompt: 'Finalize section 5 as a concise spec.' }),
    });
    expect(chatRes.status).toBe(201);
    await new Promise((r) => setTimeout(r, 80));
    expect(codex.calls).toHaveLength(2);
    expect(codex.calls[1].resumeSessionId).toBeTruthy();

    // 6. Retry & Delete a Leader review
    const secondRevId = afterJudge!.leaderReviews[1].id;
    const retryRevRes = await app.request(`/api/sessions/${created.id}/reviews/${secondRevId}/retry`, {
      method: 'POST',
    });
    expect(retryRevRes.status).toBe(200);
    await new Promise((r) => setTimeout(r, 80));
    expect(agy.calls).toHaveLength(2);

    const delRevRes = await app.request(`/api/sessions/${created.id}/reviews/${secondRevId}`, {
      method: 'DELETE',
    });
    expect(delRevRes.status).toBe(200);
    const afterDel = await orchestrator.getSession(created.id);
    expect(afterDel?.leaderReviews).toHaveLength(1);

    // 7. Export multi-file bundle (design.md + separate proposals/*.md) into a dedicated spec-council folder
    const exportRes = await app.request(`/api/sessions/${created.id}/export`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        reviewId: revId,
        includeDecisionAppendix: true,
        includeRawProposals: true,
        saveToDir: 'spec-council/demo-export',
      }),
    });
    expect(exportRes.status).toBe(200);
    const exported = (await exportRes.json()) as {
      markdown: string;
      savedDir: string;
      savedFiles: string[];
      files: Array<{ relativePath: string; content: string }>;
    };
    expect(exported.savedDir).toBe(path.join(wsDir, 'spec-council/demo-export'));
    expect(exported.savedFiles).toHaveLength(4); // design.md + 3 separate member proposal files
    const designDisk = await readFile(path.join(exported.savedDir, 'design.md'), 'utf8');
    expect(designDisk).toContain('Appendix: Spec Council Decision Record');
    expect(designDisk).toContain('## Raw Member Proposals');
    const firstProposalDisk = await readFile(exported.savedFiles[1], 'utf8');
    expect(firstProposalDisk).toContain('## Round #1 (initial)');

    await orchestrator.shutdown();
  });
});

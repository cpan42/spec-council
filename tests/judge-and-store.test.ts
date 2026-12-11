import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { CouncilSession } from '../src/shared/types.js';
import { compareSnapshots, gitSnapshot } from '../src/server/orchestrator/gitGuard.js';
import { buildExportBundle, buildExportMarkdown, buildJudgePrompt } from '../src/server/orchestrator/judge.js';
import { expandHomePath, JsonSessionStore } from '../src/server/store/jsonStore.js';

function sampleSession(): CouncilSession {
  return {
    id: 'sc_test_1',
    title: 'Design Event Bus',
    workspacePath: '/tmp/example-repo',
    members: [
      { id: 'm1', agentId: 'claude', model: 'opus', label: 'Claude Code · opus' },
      { id: 'm2', agentId: 'opencode', model: 'deepseek/deepseek-v4-pro', label: 'OpenCode · deepseek-v4-pro' },
    ],
    rounds: [
      {
        id: 'r1',
        index: 1,
        kind: 'initial',
        prompt: 'Design an in-process event bus with backpressure.',
        targetMemberIds: ['m1', 'm2'],
        responses: {
          m1: { memberId: 'm1', status: 'done', content: 'Use bounded ring buffer per subscriber.', activities: [] },
          m2: { memberId: 'm2', status: 'done', content: 'Use async generator queue with drop-oldest.', activities: [] },
        },
        createdAt: 1000,
      },
    ],
    leaderReviews: [
      {
        id: 'rev1',
        leader: { id: 'l1', agentId: 'codex', model: 'default', label: 'Codex CLI · default' },
        blindMode: true,
        proposalMapping: { 'Proposal A': 'm2', 'Proposal B': 'm1' },
        includedRoundIds: ['r1'],
        judgePrompt: 'Judge prompt',
        turns: [
          {
            id: 't1',
            role: 'leader',
            content: '## 1. Executive Verdict\nCombine ring buffer with drop-oldest policy.',
            status: 'done',
            ts: 2000,
          },
        ],
        createdAt: 2000,
      },
    ],
    createdAt: 1000,
    updatedAt: 2000,
  };
}

describe('buildJudgePrompt & buildExportMarkdown', () => {
  it('anonymizes identities in blindMode and preserves mapping', () => {
    const payload = buildJudgePrompt(sampleSession(), { blindMode: true, rng: () => 0.1 });
    expect(Object.keys(payload.proposalMapping)).toEqual(['Proposal A', 'Proposal B']);
    expect(payload.fullPrompt).toContain('## Proposal A');
    expect(payload.fullPrompt).toContain('## Proposal B');
    // Real agent/model names must not leak into blind judge prompt
    expect(payload.fullPrompt).not.toContain('Claude Code');
    expect(payload.fullPrompt).not.toContain('deepseek-v4-pro');
  });

  it('includes agent/model labels when blindMode is false', () => {
    const payload = buildJudgePrompt(sampleSession(), { blindMode: false });
    expect(payload.fullPrompt).toContain('Claude Code · opus');
    expect(payload.fullPrompt).toContain('OpenCode · deepseek-v4-pro');
    expect(payload.fullPrompt).toContain('Key Differences & Trade-offs');
    expect(payload.fullPrompt).toContain('Unique Blind Spots');
  });

  it('excludes partial/errored responses by default and tags them degraded when opted in', () => {
    const s = sampleSession();
    s.rounds[0].responses.m2 = {
      memberId: 'm2',
      status: 'error',
      content: 'Half-written draft before timeout...',
      error: 'timeout',
      activities: [],
    };

    const strict = buildJudgePrompt(s, { blindMode: true, rng: () => 0.1 });
    expect(Object.values(strict.proposalMapping)).toEqual(['m1']);
    expect(strict.fullPrompt).not.toContain('Half-written draft');
    expect(strict.participantManifest).toEqual([{ alias: 'Proposal A', memberId: 'm1', status: 'done', partial: false }]);

    const withPartial = buildJudgePrompt(s, { blindMode: true, includePartialResponses: true, rng: () => 0.1 });
    expect(Object.keys(withPartial.proposalMapping)).toEqual(['Proposal A', 'Proposal B']);
    expect(withPartial.fullPrompt).toContain('[DEGRADED / PARTIAL RESPONSE');
    expect(withPartial.fullPrompt).toContain('Half-written draft before timeout...');
    expect(withPartial.participantManifest.some((e) => e.memberId === 'm2' && e.partial && e.status === 'error')).toBe(
      true,
    );
  });

  it('scopes targeted follow-ups exclusively inside the targeted participant conversation', () => {
    const s = sampleSession();
    s.rounds.push({
      id: 'r2',
      index: 2,
      kind: 'targeted',
      prompt: 'How does your ring buffer handle slow consumers?',
      targetMemberIds: ['m1'],
      responses: {
        m1: {
          memberId: 'm1',
          status: 'done',
          content: 'Drop oldest frames and emit lag metrics.',
          activities: [],
        },
      },
      createdAt: 1500,
    });

    const payload = buildJudgePrompt(s, { blindMode: false });
    const [originalSection, conversationsSection] = payload.fullPrompt.split('# Council Conversations');
    // Targeted follow-up must NOT pollute the shared Original Prompt section
    expect(originalSection).toContain('# Original Prompt');
    expect(originalSection).not.toContain('How does your ring buffer handle slow consumers?');
    // It must appear inside m1's conversation with fairness note and NOT inside m2's
    expect(conversationsSection).toContain('Do NOT penalize other participants');
    expect(conversationsSection).toContain('### Round #2 — User Follow-up (targeted)\nHow does your ring buffer handle slow consumers?');
    expect(conversationsSection).toContain('Claude Code · opus (claude/opus) (2 turns)');
    expect(conversationsSection).toContain('OpenCode · deepseek-v4-pro (opencode/deepseek/deepseek-v4-pro) (1 turn)');
  });

  it('exports final design with separate proposal files under proposals/ linked from design.md', () => {
    const bundle = buildExportBundle(sampleSession(), {
      includeDecisionAppendix: true,
      includeRawProposals: true,
    });
    expect(bundle.suggestedDir).toMatch(/^spec-council\/\d{8}-\d{6}$/);
    expect(bundle.files.map((f) => f.relativePath)).toEqual([
      'design.md',
      'proposals/proposal-a-opencode-deepseek-deepseek-v4-pro.md',
      'proposals/proposal-b-claude-opus.md',
    ]);
    // Main design.md stays clean and links to individual proposal files instead of inlining all raw text
    expect(bundle.markdown).toContain('# Design Event Bus');
    expect(bundle.markdown).toContain('Combine ring buffer with drop-oldest policy.');
    expect(bundle.markdown).toContain('Appendix: Spec Council Decision Record');
    expect(bundle.markdown).toContain('./proposals/proposal-a-opencode-deepseek-deepseek-v4-pro.md');
    expect(bundle.markdown).toContain('./proposals/proposal-b-claude-opus.md');
    expect(bundle.markdown).not.toContain('Use bounded ring buffer per subscriber.');
    // Raw member proposal lives cleanly in its own file
    const propB = bundle.files.find((f) => f.relativePath.includes('proposal-b'))!;
    expect(propB.content).toContain('# Proposal B — Claude Code · opus');
    expect(propB.content).toContain('Use bounded ring buffer per subscriber.');
  });

  it('exports only design.md when includeRawProposals is false', () => {
    const md = buildExportMarkdown(sampleSession(), {
      includeDecisionAppendix: true,
      includeRawProposals: false,
    });
    expect(md).toContain('# Design Event Bus');
    expect(md).not.toContain('## Raw Member Proposals');
  });
});

describe('gitGuard', () => {
  it('detects untouched workspaces and flags newly created or modified files', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'sc-gitguard-'));
    try {
      execFileSync('git', ['init', '-q'], { cwd: dir });
      await writeFile(path.join(dir, 'a.txt'), 'v1\n');
      execFileSync('git', ['add', '.'], { cwd: dir });
      execFileSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-qm', 'init'], { cwd: dir });

      const before = await gitSnapshot(dir);
      const afterClean = await gitSnapshot(dir);
      expect(compareSnapshots(before, afterClean)).toMatchObject({
        isGitRepo: true,
        cleanBefore: true,
        cleanAfter: true,
        changedFiles: [],
      });

      // Simulate accidental mutation
      await writeFile(path.join(dir, 'leaked.txt'), 'oops');
      const afterDirty = await gitSnapshot(dir);
      const report = compareSnapshots(before, afterDirty);
      expect(report.cleanAfter).toBe(false);
      expect(report.changedFiles).toContain('leaked.txt');
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});

describe('JsonSessionStore', () => {
  it('saves, loads, lists, and deletes sessions atomically', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'sc-store-'));
    try {
      const store = new JsonSessionStore(dir);
      await store.init();
      const s = sampleSession();
      await store.save(s);
      const loaded = await store.get(s.id);
      expect(loaded?.title).toBe('Design Event Bus');
      const list = await store.list();
      expect(list).toHaveLength(1);
      expect(list[0].leaderReviewCount).toBe(1);
      await store.delete(s.id);
      expect(await store.get(s.id)).toBeUndefined();
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('expands leading ~ and ~/ paths to user home directory', () => {
    expect(expandHomePath('')).toBe('');
    expect(expandHomePath('~')).toBe(os.homedir());
    expect(expandHomePath('~/code/ai-council')).toBe(path.resolve(os.homedir(), 'code/ai-council'));
  });
});

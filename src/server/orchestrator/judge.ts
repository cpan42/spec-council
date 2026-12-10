import type { CouncilMember, CouncilRound, CouncilSession } from '../../shared/types.js';

export const DEFAULT_JUDGE_PROMPT = `You are acting as a Principal Software Architect judging competing Technical Design proposals for the same problem.
Carefully analyze the original problem statement, any follow-up rounds, and EVERY proposal below. Then write a clear, concrete review in Markdown with these exact sections:

## 1. Executive Verdict
Which overall direction is strongest and why (2–4 concise sentences).

## 2. Consensus Points
Where all or most proposals agree (foundational decisions you can lock in with high confidence).

## 3. Key Divergences & Design Diff
First provide a **Markdown comparison table** contrasting the proposals across: Architecture / Approach, Data & State Model, Operational Complexity, Scalability & Failure Modes, and Key Trade-offs.
Then briefly explain the 2–4 most consequential disagreements and what drives each choice.

## 4. Unique Blind Spots & Risks Caught
Highlight critical edge cases, concurrency/consistency hazards, security pitfalls, or codebase constraints noticed by only one or a minority of proposals. Explicitly credit which Proposal caught each risk.

## 5. Synthesized Recommended Design
Produce a cohesive, actionable Tech Design that combines the strongest elements across proposals. Explicitly state which ideas from which Proposal were adopted or rejected and why.`;

export interface BuiltJudgePayload {
  /** Maps displayed label (e.g. "Proposal A" or member label) -> memberId */
  proposalMapping: Record<string, string>;
  /** Complete prompt sent to the Leader CLI */
  fullPrompt: string;
}

/** Deterministic-friendly Fisher-Yates shuffle (supports custom RNG for unit tests). */
export function shuffle<T>(items: readonly T[], rng: () => number = Math.random): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function indexToLetter(i: number): string {
  // 0 -> A, 25 -> Z, 26 -> AA
  let n = i;
  let s = '';
  do {
    s = String.fromCharCode(65 + (n % 26)) + s;
    n = Math.floor(n / 26) - 1;
  } while (n >= 0);
  return s;
}

/**
 * Assemble the full Leader Judge prompt from selected council rounds and members.
 * In blind mode, member names/models are masked as "Proposal A / B / C" in randomized order
 * to eliminate provider/self-preference bias.
 */
export function buildJudgePrompt(
  session: CouncilSession,
  opts: {
    includedRoundIds?: string[];
    includedMemberIds?: string[];
    blindMode: boolean;
    judgePrompt?: string;
    rng?: () => number;
  },
): BuiltJudgePayload {
  const rounds = opts.includedRoundIds?.length
    ? session.rounds.filter((r) => opts.includedRoundIds!.includes(r.id))
    : session.rounds;

  const memberFilter = opts.includedMemberIds?.length ? new Set(opts.includedMemberIds) : undefined;
  const participatingMembers = session.members.filter((m) => {
    if (memberFilter && !memberFilter.has(m.id)) return false;
    return rounds.some((r) => {
      const resp = r.responses[m.id];
      return resp && resp.content.trim().length > 0;
    });
  });

  if (participatingMembers.length === 0) {
    throw new Error('No completed member proposals available to judge.');
  }

  const orderedMembers: CouncilMember[] = opts.blindMode
    ? shuffle(participatingMembers, opts.rng)
    : participatingMembers;

  const proposalMapping: Record<string, string> = {};
  const labelByMemberId = new Map<string, string>();
  orderedMembers.forEach((m, idx) => {
    const displayLabel = opts.blindMode ? `Proposal ${indexToLetter(idx)}` : `${m.label} (${m.agentId}/${m.model})`;
    proposalMapping[displayLabel] = m.id;
    labelByMemberId.set(m.id, displayLabel);
  });

  const sections: string[] = [];
  sections.push((opts.judgePrompt?.trim() || DEFAULT_JUDGE_PROMPT).trim());

  // Original prompt(s) context
  const problemLines: string[] = [];
  for (const r of rounds) {
    const tag = r.index === 1 ? 'Initial Problem Statement' : `Follow-up Round #${r.index} (${r.kind})`;
    problemLines.push(`### ${tag}\n${r.prompt.trim()}`);
  }
  sections.push(`---\n\n# Problem & Follow-Up Context\n\n${problemLines.join('\n\n')}`);

  // Individual proposals grouped cleanly per participant so Leader can compare end-to-end designs
  const proposalBlocks: string[] = [];
  for (const m of orderedMembers) {
    const label = labelByMemberId.get(m.id)!;
    const perRoundChunks: string[] = [];
    for (const r of rounds) {
      const resp = r.responses[m.id];
      if (!resp || !resp.content.trim()) continue;
      if (rounds.length > 1) {
        perRoundChunks.push(`### Round #${r.index}${r.kind === 'targeted' ? ` (Targeted prompt: ${r.prompt.trim().slice(0, 120)})` : ''}\n\n${resp.content.trim()}`);
      } else {
        perRoundChunks.push(resp.content.trim());
      }
    }
    proposalBlocks.push(`## ${label}\n\n${perRoundChunks.join('\n\n')}`);
  }

  sections.push(`---\n\n# Competing Proposals (${orderedMembers.length})\n\n${proposalBlocks.join('\n\n---\n\n')}`);

  return {
    proposalMapping,
    fullPrompt: sections.join('\n\n'),
  };
}

/** Generate an exportable Markdown document for a session's finalized Tech Design. */
export function buildExportMarkdown(
  session: CouncilSession,
  opts: {
    reviewId?: string;
    includeDecisionAppendix?: boolean;
    includeRawProposals?: boolean;
  } = {},
): string {
  const parts: string[] = [];
  parts.push(`# ${session.title}`);
  parts.push(
    `> Generated by **Spec Council** · Workspace: \`${session.workspacePath}\` · Date: ${new Date(session.updatedAt).toISOString().slice(0, 10)}`,
  );

  // Pick chosen Leader review (or latest)
  const review = opts.reviewId
    ? session.leaderReviews.find((r) => r.id === opts.reviewId)
    : session.leaderReviews[session.leaderReviews.length - 1];

  const latestLeaderTurn = review
    ? [...review.turns].reverse().find((t) => t.role === 'leader' && t.content.trim())
    : undefined;

  if (latestLeaderTurn) {
    parts.push(latestLeaderTurn.content.trim());
  } else {
    parts.push('_No completed Leader synthesis yet. See member proposals below._');
  }

  if (opts.includeDecisionAppendix && review) {
    const mappingLines = Object.entries(review.proposalMapping).map(([alias, mid]) => {
      const m = session.members.find((x) => x.id === mid);
      return `- **${alias}**: ${m ? `${m.label} (\`${m.agentId}\` / \`${m.model}\`)` : mid}`;
    });
    const firstJudge = review.turns.find((t) => t.role === 'leader' && t.content.trim());
    const appendix: string[] = [
      '---',
      '## Appendix: Spec Council Decision Record',
      `- **Leader**: ${review.leader.label} (\`${review.leader.agentId}\` / \`${review.leader.model}\`)`,
      `- **Blind Review**: ${review.blindMode ? 'Enabled' : 'Disabled'}`,
      '### Council Panel',
      ...mappingLines,
    ];
    if (firstJudge && firstJudge.id !== latestLeaderTurn?.id) {
      appendix.push('### Initial Leader Design Diff', firstJudge.content.trim());
    }
    parts.push(appendix.join('\n\n'));
  }

  if (opts.includeRawProposals) {
    const raw: string[] = ['---', '## Appendix: Raw Council Transcript'];
    for (const r of session.rounds) {
      raw.push(`### Round #${r.index} (${r.kind})\n\n**Prompt:**\n\n${r.prompt.trim()}`);
      for (const mid of r.targetMemberIds) {
        const m = session.members.find((x) => x.id === mid);
        const resp = r.responses[mid];
        if (!resp?.content.trim()) continue;
        raw.push(`#### ${m ? `${m.label} (${m.agentId}/${m.model})` : mid}\n\n${resp.content.trim()}`);
      }
    }
    parts.push(raw.join('\n\n'));
  }

  return parts.join('\n\n') + '\n';
}

export function deriveSessionTitle(prompt: string): string {
  const firstLine = prompt
    .split('\n')
    .map((l) => l.replace(/^#+\s*/, '').trim())
    .find(Boolean);
  if (!firstLine) return 'Untitled Tech Design';
  return firstLine.length > 72 ? `${firstLine.slice(0, 71)}…` : firstLine;
}

export function latestRoundCompletedCount(round: CouncilRound): number {
  return Object.values(round.responses).filter((r) => r.status === 'done' && r.content.trim().length > 0).length;
}

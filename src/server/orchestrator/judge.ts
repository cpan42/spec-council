import type {
  CouncilMember,
  CouncilRound,
  CouncilSession,
  LeaderParticipantManifestEntry,
  RunStatus,
} from '../../shared/types.js';

export const DEFAULT_JUDGE_PROMPT = `Carefully compare all responses below against the user's original prompt and any follow-up rounds, then synthesize the strongest, most reliable answer. Ground claims in verifiable evidence (files, sources, or concrete reasoning) whenever relevant. If any response is marked \`[DEGRADED / PARTIAL]\`, do NOT treat its omissions as agreement or consensus.

Write a clear, structured Markdown review covering:
1. **Executive Verdict** — which direction or response is strongest and why (2–4 concise sentences).
2. **Consensus** — key points where most responses agree with high confidence.
3. **Key Differences & Trade-offs** — a concise Markdown comparison table followed by the most consequential disagreements (preserve genuine unresolved trade-offs rather than manufacturing polite compromise).
4. **Unique Blind Spots, Risks & Fact-Checks** — critical insights, edge cases, risks, or factual issues caught by only one or a minority of responses (credit which Proposal caught each).
5. **Synthesized Recommendation** — a cohesive final answer combining the strongest elements across responses, noting what was adopted or rejected and why.
6. **Open Questions for Decision** — 2–5 concrete trade-offs or judgment calls left for the user to decide (omit if none apply).`;

export interface BuiltJudgePayload {
  /** Maps displayed label (e.g. "Proposal A" or member label) -> memberId */
  proposalMapping: Record<string, string>;
  /** Completion/degradation manifest for every proposal included in the judge prompt */
  participantManifest: LeaderParticipantManifestEntry[];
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
    includePartialResponses?: boolean;
    rng?: () => number;
  },
): BuiltJudgePayload {
  const includePartial = Boolean(opts.includePartialResponses);
  const rounds = opts.includedRoundIds?.length
    ? session.rounds.filter((r) => opts.includedRoundIds!.includes(r.id))
    : session.rounds;

  const isEligibleResponse = (resp?: { status: RunStatus; content: string }) => {
    if (!resp || resp.content.trim().length === 0) return false;
    return includePartial ? true : resp.status === 'done';
  };

  const memberFilter = opts.includedMemberIds?.length ? new Set(opts.includedMemberIds) : undefined;
  const participatingMembers = session.members.filter((m) => {
    if (memberFilter && !memberFilter.has(m.id)) return false;
    return rounds.some((r) => isEligibleResponse(r.responses[m.id]));
  });

  if (participatingMembers.length === 0) {
    throw new Error(
      includePartial
        ? 'No non-empty member proposals available to judge.'
        : 'No completed member proposals available to judge yet (wait for at least one member to finish, or enable partial responses).',
    );
  }

  const orderedMembers: CouncilMember[] = opts.blindMode
    ? shuffle(participatingMembers, opts.rng)
    : participatingMembers;

  const proposalMapping: Record<string, string> = {};
  const labelByMemberId = new Map<string, string>();
  const participantManifest: LeaderParticipantManifestEntry[] = [];

  orderedMembers.forEach((m, idx) => {
    const displayLabel = opts.blindMode ? `Proposal ${indexToLetter(idx)}` : `${m.label} (${m.agentId}/${m.model})`;
    proposalMapping[displayLabel] = m.id;
    labelByMemberId.set(m.id, displayLabel);
  });

  const sections: string[] = [];
  sections.push((opts.judgePrompt?.trim() || DEFAULT_JUDGE_PROMPT).trim());

  // Shared initial prompt appears once to avoid duplicating large prompts/attachments per participant
  const initialRound = rounds.find((r) => r.index === 1) ?? rounds[0];
  if (initialRound) {
    sections.push(`---\n\n# Original Prompt\n\n${initialRound.prompt.trim()}`);
  }

  const hasFollowUps = rounds.some((r) => r.id !== initialRound?.id);
  const hasTargeted = rounds.some((r) => r.kind === 'targeted');

  // Individual conversations grouped cleanly per participant; follow-up prompts appear ONLY inside
  // the conversations of participants who were actually asked them.
  const proposalBlocks: string[] = [];
  for (const m of orderedMembers) {
    const label = labelByMemberId.get(m.id)!;
    const perRoundChunks: string[] = [];
    let anyPartial = false;
    let worstStatus: RunStatus = 'done';

    for (const r of rounds) {
      const resp = r.responses[m.id];
      if (!isEligibleResponse(resp)) continue;
      const isPartial = resp.status !== 'done';
      if (isPartial) {
        anyPartial = true;
        worstStatus = resp.status;
      }
      const degradedBanner = isPartial
        ? `> ⚠️ **[DEGRADED / PARTIAL RESPONSE — status: \`${resp.status}\`${resp.error ? `, error: ${resp.error}` : ''}]** This response did not complete cleanly. Do NOT treat missing sections or omissions as consensus.\n\n`
        : '';

      if (r.id === initialRound?.id) {
        if (hasFollowUps) {
          perRoundChunks.push(`### Round #${r.index} — ${label}\n\n${degradedBanner}${resp.content.trim()}`);
        } else {
          perRoundChunks.push(`${degradedBanner}${resp.content.trim()}`);
        }
      } else {
        perRoundChunks.push(
          `### Round #${r.index} — User Follow-up (${r.kind})\n${r.prompt.trim()}\n\n### Round #${r.index} — ${label}\n\n${degradedBanner}${resp.content.trim()}`,
        );
      }
    }

    participantManifest.push({
      alias: label,
      memberId: m.id,
      status: worstStatus,
      partial: anyPartial,
    });

    const turnBadge = hasFollowUps ? ` (${perRoundChunks.length} ${perRoundChunks.length === 1 ? 'turn' : 'turns'})` : '';
    const headingSuffix = anyPartial ? ' [DEGRADED / PARTIAL]' : '';
    proposalBlocks.push(`## ${label}${turnBadge}${headingSuffix}\n\n${perRoundChunks.join('\n\n')}`);
  }

  const fairnessNote = hasTargeted
    ? '> Note: Targeted follow-up questions appear only inside the specific participant’s conversation where they were asked. Do NOT penalize other participants for follow-up questions they were never asked.\n\n'
    : '';

  sections.push(
    `---\n\n# Council Conversations (${orderedMembers.length})\n\n${fairnessNote}${proposalBlocks.join('\n\n---\n\n')}`,
  );

  return {
    proposalMapping,
    participantManifest,
    fullPrompt: sections.join('\n\n'),
  };
}

export interface ExportFileEntry {
  /** Path relative to the export directory (e.g. "design.md" or "proposals/proposal-a-claude.md") */
  relativePath: string;
  content: string;
}

export interface ExportBundle {
  /** Suggested workspace-relative output folder (e.g. "spec-council/2026-12-11-design-event-bus") */
  suggestedDir: string;
  /** Content of the main design.md file */
  markdown: string;
  /** All files to be written (design.md, plus one file per member under proposals/ when includeRawProposals=true) */
  files: ExportFileEntry[];
}

export function slugifySegment(raw: string, fallback: string, maxLen = 40): string {
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/[`*_~#]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-+|-+$/g, '');
  if (!cleaned) return fallback;
  return cleaned.length > maxLen ? cleaned.slice(0, maxLen).replace(/-+$/g, '') || fallback : cleaned;
}

function formatLocalTimestamp(ts: number): string {
  const d = new Date(ts);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
}

/**
 * Build a multi-file export bundle for a session.
 * When `includeRawProposals` is enabled, each member's raw responses are placed in a separate
 * Markdown file under `proposals/` and linked cleanly from `design.md`.
 */
export function buildExportBundle(
  session: CouncilSession,
  opts: {
    reviewId?: string;
    includeDecisionAppendix?: boolean;
    includeRawProposals?: boolean;
  } = {},
): ExportBundle {
  const dateStr = new Date(session.updatedAt).toISOString().slice(0, 10);
  const suggestedDir = `spec-council/${formatLocalTimestamp(session.updatedAt)}`;

  const review = opts.reviewId
    ? session.leaderReviews.find((r) => r.id === opts.reviewId)
    : session.leaderReviews[session.leaderReviews.length - 1];

  // Reverse lookup: memberId -> blind alias (e.g. "Proposal A") when available
  const aliasByMemberId = new Map<string, string>();
  if (review) {
    for (const [alias, mid] of Object.entries(review.proposalMapping)) {
      aliasByMemberId.set(mid, alias);
    }
  }

  // Build individual member proposal files when requested
  const proposalFiles: Array<{ member: CouncilMember; alias?: string; entry: ExportFileEntry }> = [];
  if (opts.includeRawProposals) {
    const usedNames = new Set<string>();
    const orderedMembers = review
      ? [
          ...Object.values(review.proposalMapping)
            .map((mid) => session.members.find((m) => m.id === mid))
            .filter((m): m is CouncilMember => Boolean(m)),
          ...session.members.filter((m) => !Object.values(review.proposalMapping).includes(m.id)),
        ]
      : session.members;

    let seq = 0;
    for (const member of orderedMembers) {
      const roundSections: string[] = [];
      for (const r of session.rounds) {
        const resp = r.responses[member.id];
        if (!resp?.content.trim()) continue;
        const promptQuote = r.prompt
          .trim()
          .split('\n')
          .map((l) => `> ${l}`)
          .join('\n');
        roundSections.push(
          `## Round #${r.index} (${r.kind})\n\n**Prompt:**\n\n${promptQuote}\n\n---\n\n${resp.content.trim()}`,
        );
      }
      if (roundSections.length === 0) continue;

      seq += 1;
      const alias = review?.blindMode ? aliasByMemberId.get(member.id) : undefined;
      const prefix = alias ? slugifySegment(alias, `proposal-${seq}`, 20) : String(seq).padStart(2, '0');
      const memberSlug = slugifySegment(`${member.agentId}-${member.model}`, member.id, 36);
      let baseName = `${prefix}-${memberSlug}`;
      let candidate = baseName;
      let dup = 2;
      while (usedNames.has(candidate)) {
        candidate = `${baseName}-${dup++}`;
      }
      usedNames.add(candidate);

      const relativePath = `proposals/${candidate}.md`;
      const heading = alias ? `# ${alias} — ${member.label}` : `# ${member.label}`;
      const wsLabel = session.workspacePath || 'General (no repository)';
      const meta = `> **Agent**: \`${member.agentId}\` · **Model**: \`${member.model}\` · **Workspace**: \`${wsLabel}\` · **Date**: ${dateStr}`;
      const content = [heading, meta, ...roundSections].join('\n\n') + '\n';
      proposalFiles.push({ member, alias, entry: { relativePath, content } });
    }
  }

  const proposalPathByMemberId = new Map(proposalFiles.map((p) => [p.member.id, p.entry.relativePath]));

  // Build primary design.md
  const parts: string[] = [];
  parts.push(`# ${session.title}`);
  parts.push(
    `> Generated by **Spec Council** · Workspace: \`${session.workspacePath || 'General (no repository)'}\` · Date: ${dateStr}`,
  );

  const latestLeaderTurn = review
    ? [...review.turns].reverse().find((t) => t.role === 'leader' && t.content.trim())
    : undefined;

  if (latestLeaderTurn) {
    parts.push(latestLeaderTurn.content.trim());
  } else {
    parts.push('_No completed Leader synthesis yet. See individual member proposals._');
  }

  if (opts.includeDecisionAppendix && review) {
    const manifestByMemberId = new Map((review.participantManifest ?? []).map((e) => [e.memberId, e]));
    const mappingLines = Object.entries(review.proposalMapping).map(([alias, mid]) => {
      const m = session.members.find((x) => x.id === mid);
      const rel = proposalPathByMemberId.get(mid);
      const manifest = manifestByMemberId.get(mid);
      const statusTag = manifest?.partial ? ` *(degraded: ${manifest.status})*` : '';
      const label = m ? `${m.label} (\`${m.agentId}\` / \`${m.model}\`)` : mid;
      return rel
        ? `- **${alias}**: ${label}${statusTag} — [Raw Proposal](./${rel})`
        : `- **${alias}**: ${label}${statusTag}`;
    });
    const firstJudge = review.turns.find((t) => t.role === 'leader' && t.content.trim());
    const appendix: string[] = [
      '---',
      '## Appendix: Spec Council Decision Record',
      `- **Leader**: ${review.leader.label} (\`${review.leader.agentId}\` / \`${review.leader.model}\`)`,
      `- **Blind Review**: ${review.blindMode ? 'Enabled' : 'Disabled'}`,
      '### Council Panel',
      mappingLines.join('\n'),
    ];
    if (firstJudge && firstJudge.id !== latestLeaderTurn?.id) {
      appendix.push('### Initial Leader Design Diff', firstJudge.content.trim());
    }
    parts.push(appendix.join('\n\n'));
  }

  if (opts.includeRawProposals && proposalFiles.length > 0) {
    const links = proposalFiles.map(({ member, alias, entry }) => {
      const title = alias ? `${alias} — ${member.label}` : member.label;
      return `- [${title}](./${entry.relativePath}) (\`${member.agentId}\` / \`${member.model}\`)`;
    });
    parts.push(['---', '## Raw Member Proposals', links.join('\n')].join('\n\n'));
  }

  const markdown = parts.join('\n\n') + '\n';
  const files: ExportFileEntry[] = [
    { relativePath: 'design.md', content: markdown },
    ...proposalFiles.map((p) => p.entry),
  ];

  return { suggestedDir, markdown, files };
}

/** Generate the primary design.md Markdown document for a session. */
export function buildExportMarkdown(
  session: CouncilSession,
  opts: {
    reviewId?: string;
    includeDecisionAppendix?: boolean;
    includeRawProposals?: boolean;
  } = {},
): string {
  return buildExportBundle(session, opts).markdown;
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

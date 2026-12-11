import { randomUUID } from 'node:crypto';
import type {
  AgentId,
  AttachedImage,
  CouncilMember,
  CouncilRound,
  CouncilSession,
  LeaderReview,
  LeaderTurn,
  MemberResponse,
  RunStatus,
  StreamEvent,
  ToolActivity,
} from '../../shared/types.js';
import type { AdapterRegistry } from '../adapters/registry.js';
import { READ_ONLY_DESIGN_PREAMBLE, READ_ONLY_GENERAL_PREAMBLE } from '../adapters/types.js';
import type { JsonSessionStore } from '../store/jsonStore.js';
import { compareSnapshots, gitSnapshot } from './gitGuard.js';
import { buildJudgePrompt, DEFAULT_JUDGE_PROMPT, deriveSessionTitle } from './judge.js';

type Listener = (event: StreamEvent) => void;

export interface CreateSessionInput {
  title?: string;
  workspacePath: string;
  members: Array<{ id?: string; agentId: AgentId; model: string; label?: string }>;
}

export interface RunJudgeInput {
  leaders: Array<{ agentId: AgentId; model: string; label?: string }>;
  blindMode?: boolean;
  judgePrompt?: string;
  includePartialResponses?: boolean;
  includedRoundIds?: string[];
  includedMemberIds?: string[];
}

/**
 * Central orchestrator managing live CouncilSession state, parallel agent subprocesses,
 * cancellation/retry, git read-only verification, and SSE event fan-out.
 */
export class CouncilOrchestrator {
  /** Cached live sessions in memory (kept in sync with JsonSessionStore) */
  private sessions = new Map<string, CouncilSession>();
  /** SSE subscribers keyed by sessionId */
  private listeners = new Map<string, Set<Listener>>();
  /** Active AbortControllers keyed by runKey (`member:${sessionId}:${roundId}:${memberId}` or `leader:${sessionId}:${reviewId}:${turnId}`) */
  private activeRuns = new Map<string, AbortController>();
  /** Pending debounced save timers per session */
  private saveTimers = new Map<string, NodeJS.Timeout>();

  constructor(
    private registry: AdapterRegistry,
    private store: JsonSessionStore,
  ) {}

  async getSession(id: string): Promise<CouncilSession | undefined> {
    const cached = this.sessions.get(id);
    if (cached) return cached;
    const loaded = await this.store.get(id);
    if (loaded) {
      // Mark any stale in-flight statuses from a crashed prior server process as cancelled
      this.reconcileStaleRuns(loaded);
      this.sessions.set(id, loaded);
    }
    return loaded;
  }

  private reconcileStaleRuns(session: CouncilSession): void {
    let dirty = false;
    const isActive = (s?: RunStatus) => s === 'queued' || s === 'exploring' || s === 'drafting';
    for (const r of session.rounds) {
      for (const resp of Object.values(r.responses)) {
        if (isActive(resp.status)) {
          resp.status = 'cancelled';
          resp.error = 'Interrupted by server restart';
          dirty = true;
        }
      }
    }
    for (const rev of session.leaderReviews) {
      for (const t of rev.turns) {
        if (isActive(t.status)) {
          t.status = 'cancelled';
          t.error = 'Interrupted by server restart';
          dirty = true;
        }
      }
    }
    if (dirty) void this.store.save(session);
  }

  subscribe(sessionId: string, listener: Listener): () => void {
    let set = this.listeners.get(sessionId);
    if (!set) {
      set = new Set();
      this.listeners.set(sessionId, set);
    }
    set.add(listener);
    return () => {
      set?.delete(listener);
      if (set?.size === 0) this.listeners.delete(sessionId);
    };
  }

  private emit(sessionId: string, event: StreamEvent): void {
    const set = this.listeners.get(sessionId);
    if (!set) return;
    for (const fn of set) {
      try {
        fn(event);
      } catch {
        /* ignore dead subscriber */
      }
    }
  }

  private scheduleSave(session: CouncilSession, immediate = false): void {
    session.updatedAt = Date.now();
    const existing = this.saveTimers.get(session.id);
    if (existing) clearTimeout(existing);
    if (immediate) {
      this.saveTimers.delete(session.id);
      void this.store.save(session);
      return;
    }
    const timer = setTimeout(() => {
      this.saveTimers.delete(session.id);
      void this.store.save(session);
    }, 400);
    this.saveTimers.set(session.id, timer);
  }

  async createSession(input: CreateSessionInput): Promise<CouncilSession> {
    if (!input.members.length) throw new Error('At least one council member is required');

    const now = Date.now();
    const members: CouncilMember[] = input.members.map((m, idx) => ({
      id: m.id || `m_${idx + 1}_${randomUUID().slice(0, 6)}`,
      agentId: m.agentId,
      model: m.model || 'default',
      label: m.label?.trim() || `${this.registry.get(m.agentId).name} · ${m.model || 'default'}`,
    }));

    const session: CouncilSession = {
      id: `sc_${now.toString(36)}_${randomUUID().slice(0, 6)}`,
      title: input.title?.trim() || 'New Tech Design Council',
      workspacePath: input.workspacePath.trim(),
      members,
      rounds: [],
      leaderReviews: [],
      createdAt: now,
      updatedAt: now,
    };

    this.sessions.set(session.id, session);
    await this.store.save(session);
    return session;
  }

  async deleteSession(id: string): Promise<void> {
    // Abort any running jobs for this session
    for (const [key, ac] of this.activeRuns.entries()) {
      if (key.includes(`:${id}:`)) {
        ac.abort();
        this.activeRuns.delete(key);
      }
    }
    this.sessions.delete(id);
    await this.store.delete(id);
  }

  /**
   * Dispatch a new round (initial, broadcast follow-up, or targeted follow-up) in parallel
   * across targetMemberIds. Returns immediately once the round is queued; results stream via SSE.
   */
  async dispatchRound(
    sessionId: string,
    opts: {
      prompt: string;
      images?: AttachedImage[];
      kind?: 'initial' | 'broadcast' | 'targeted';
      targetMemberIds?: string[];
    },
  ): Promise<CouncilRound> {
    const session = await this.getSession(sessionId);
    if (!session) throw new Error(`Session not found: ${sessionId}`);
    const images = opts.images?.filter((img) => img && typeof img.localPath === 'string' && img.localPath.trim());
    const rawPrompt = opts.prompt.trim();
    if (!rawPrompt && !images?.length) throw new Error('Prompt or image attachment is required');
    const prompt = rawPrompt || 'Please inspect and analyze the attached image(s).';

    const targetIds = opts.targetMemberIds?.length
      ? opts.targetMemberIds.filter((id) => session.members.some((m) => m.id === id))
      : session.members.map((m) => m.id);
    if (targetIds.length === 0) throw new Error('No valid target members selected');

    const index = session.rounds.length + 1;
    const kind = opts.kind ?? (index === 1 ? 'initial' : targetIds.length === session.members.length ? 'broadcast' : 'targeted');

    if (index === 1 && (session.title === 'New Tech Design Council' || !session.title.trim())) {
      session.title = rawPrompt
        ? deriveSessionTitle(rawPrompt)
        : `Image review: ${images?.map((i) => i.name).join(', ') ?? 'screenshot'}`.slice(0, 80);
    }

    const responses: Record<string, MemberResponse> = {};
    for (const mid of targetIds) {
      responses[mid] = { memberId: mid, status: 'queued', content: '', activities: [] };
    }

    const round: CouncilRound = {
      id: `r_${index}_${randomUUID().slice(0, 6)}`,
      index,
      kind,
      prompt,
      ...(images?.length ? { images } : {}),
      targetMemberIds: targetIds,
      responses,
      createdAt: Date.now(),
    };

    session.rounds.push(round);
    this.emit(sessionId, { type: 'round_created', round });
    this.scheduleSave(session, true);

    // Run in background; capture git snapshot before & after all targets finish
    void this.executeRoundMembers(session, round, targetIds);
    return round;
  }

  private async executeRoundMembers(session: CouncilSession, round: CouncilRound, memberIds: string[]): Promise<void> {
    const hasWorkspace = Boolean(session.workspacePath);
    const beforeSnap = hasWorkspace ? await gitSnapshot(session.workspacePath) : undefined;
    if (beforeSnap?.isGitRepo) {
      round.gitGuard = { isGitRepo: true, cleanBefore: beforeSnap.entries.length === 0 };
      this.emit(session.id, { type: 'round_git_guard', roundId: round.id, gitGuard: round.gitGuard });
    }

    await Promise.allSettled(memberIds.map((mid) => this.runSingleMember(session, round, mid)));

    if (hasWorkspace && beforeSnap) {
      const afterSnap = await gitSnapshot(session.workspacePath);
      round.gitGuard = compareSnapshots(beforeSnap, afterSnap);
      this.emit(session.id, { type: 'round_git_guard', roundId: round.id, gitGuard: round.gitGuard });
    }
    this.scheduleSave(session, true);
  }

  private async runSingleMember(session: CouncilSession, round: CouncilRound, memberId: string): Promise<void> {
    const member = session.members.find((m) => m.id === memberId);
    const resp = round.responses[memberId];
    if (!member || !resp) return;

    const runKey = `member:${session.id}:${round.id}:${memberId}`;
    this.activeRuns.get(runKey)?.abort();
    const ac = new AbortController();
    this.activeRuns.set(runKey, ac);

    resp.status = 'exploring';
    resp.startedAt = Date.now();
    resp.finishedAt = undefined;
    resp.error = undefined;
    resp.content = '';
    resp.activities = [];
    this.emit(session.id, {
      type: 'member_status',
      roundId: round.id,
      memberId,
      status: 'exploring',
      startedAt: resp.startedAt,
    });
    this.scheduleSave(session);

    try {
      const adapter = this.registry.get(member.agentId);
      const effectiveWorkspace = session.workspacePath || this.store.emptyWorkspaceDir;
      const imagePaths = round.images?.map((img) => img.localPath).filter(Boolean);
      const result = await adapter.run(
        {
          workspacePath: effectiveWorkspace,
          model: member.model,
          prompt: round.prompt,
          imagePaths: imagePaths?.length ? imagePaths : undefined,
          resumeSessionId: member.externalSessionId,
          systemPreamble: session.workspacePath ? READ_ONLY_DESIGN_PREAMBLE : READ_ONLY_GENERAL_PREAMBLE,
          signal: ac.signal,
        },
        {
          onSessionId: (sid) => {
            if (!member.externalSessionId) {
              member.externalSessionId = sid;
              this.emit(session.id, { type: 'member_session_bound', memberId, externalSessionId: sid });
              this.scheduleSave(session);
            }
          },
          onServedModel: (model) => {
            resp.servedModel = model;
            this.emit(session.id, {
              type: 'member_status',
              roundId: round.id,
              memberId,
              status: resp.status,
              servedModel: model,
              startedAt: resp.startedAt,
            });
            this.scheduleSave(session);
          },
          onActivity: (activity: ToolActivity) => {
            resp.activities.push(activity);
            if (resp.activities.length > 200) resp.activities.shift();
            this.emit(session.id, { type: 'member_activity', roundId: round.id, memberId, activity });
            this.scheduleSave(session);
          },
          onTextDelta: (delta) => {
            if (resp.status === 'exploring') {
              resp.status = 'drafting';
              this.emit(session.id, { type: 'member_status', roundId: round.id, memberId, status: 'drafting', startedAt: resp.startedAt });
            }
            resp.content += delta;
            this.emit(session.id, { type: 'member_text', roundId: round.id, memberId, mode: 'delta', text: delta });
            this.scheduleSave(session);
          },
          onTextReplace: (fullText) => {
            if (resp.status === 'exploring' && fullText.trim()) {
              resp.status = 'drafting';
              this.emit(session.id, { type: 'member_status', roundId: round.id, memberId, status: 'drafting', startedAt: resp.startedAt });
            }
            resp.content = fullText;
            this.emit(session.id, { type: 'member_text', roundId: round.id, memberId, mode: 'replace', text: fullText });
            this.scheduleSave(session);
          },
        },
      );

      if (result.externalSessionId && !member.externalSessionId) {
        member.externalSessionId = result.externalSessionId;
        this.emit(session.id, { type: 'member_session_bound', memberId, externalSessionId: result.externalSessionId });
      }
      if (result.content && result.content !== resp.content) {
        resp.content = result.content;
        this.emit(session.id, { type: 'member_text', roundId: round.id, memberId, mode: 'replace', text: result.content });
      }
      if (result.servedModel) resp.servedModel = result.servedModel;
      resp.status = 'done';
      resp.finishedAt = Date.now();
      this.emit(session.id, {
        type: 'member_status',
        roundId: round.id,
        memberId,
        status: 'done',
        servedModel: resp.servedModel,
        startedAt: resp.startedAt,
        finishedAt: resp.finishedAt,
      });
    } catch (err) {
      const msg = (err as Error).message || 'Unknown adapter error';
      resp.finishedAt = Date.now();
      if (ac.signal.aborted || msg === 'cancelled') {
        resp.status = 'cancelled';
        resp.error = 'Cancelled by user';
      } else {
        resp.status = 'error';
        resp.error = msg;
      }
      this.emit(session.id, {
        type: 'member_status',
        roundId: round.id,
        memberId,
        status: resp.status,
        error: resp.error,
        startedAt: resp.startedAt,
        finishedAt: resp.finishedAt,
      });
    } finally {
      if (this.activeRuns.get(runKey) === ac) this.activeRuns.delete(runKey);
      this.scheduleSave(session, true);
    }
  }

  cancelMember(sessionId: string, roundId: string, memberId: string): boolean {
    const key = `member:${sessionId}:${roundId}:${memberId}`;
    const ac = this.activeRuns.get(key);
    if (!ac) return false;
    ac.abort();
    return true;
  }

  async retryMember(sessionId: string, roundId: string, memberId: string): Promise<void> {
    const session = await this.getSession(sessionId);
    if (!session) throw new Error(`Session not found: ${sessionId}`);
    const round = session.rounds.find((r) => r.id === roundId);
    if (!round) throw new Error(`Round not found: ${roundId}`);
    if (!round.responses[memberId]) throw new Error(`Member ${memberId} is not in round ${roundId}`);
    void this.executeRoundMembers(session, round, [memberId]);
  }

  /**
   * Run one or multiple Leader LLMs to judge, extract Design Diff, and synthesize proposals.
   * Each Leader runs independently via its local CLI subscription.
   */
  async runLeaderReviews(sessionId: string, input: RunJudgeInput): Promise<LeaderReview[]> {
    const session = await this.getSession(sessionId);
    if (!session) throw new Error(`Session not found: ${sessionId}`);
    if (!input.leaders.length) throw new Error('Select at least one Leader');

    const blindMode = input.blindMode ?? true;
    const judgePromptText = input.judgePrompt?.trim() || DEFAULT_JUDGE_PROMPT;
    const includedRoundIds = input.includedRoundIds?.length
      ? input.includedRoundIds
      : session.rounds.map((r) => r.id);

    // Build payload once so multi-Leader reviews share the same Proposal A/B/C mapping for clean side-by-side comparison
    const payload = buildJudgePrompt(session, {
      includedRoundIds,
      includedMemberIds: input.includedMemberIds,
      blindMode,
      judgePrompt: judgePromptText,
      includePartialResponses: Boolean(input.includePartialResponses),
    });

    const created: LeaderReview[] = [];
    for (const l of input.leaders) {
      const adapter = this.registry.get(l.agentId);
      const leaderMember: CouncilMember = {
        id: `leader_${randomUUID().slice(0, 6)}`,
        agentId: l.agentId,
        model: l.model || 'default',
        label: l.label?.trim() || `${adapter.name} · ${l.model || 'default'}`,
      };
      const turnId = `lt_${randomUUID().slice(0, 6)}`;
      const leaderTurn: LeaderTurn = {
        id: turnId,
        role: 'leader',
        content: '',
        status: 'queued',
        activities: [],
        ts: Date.now(),
      };
      const review: LeaderReview = {
        id: `rev_${Date.now().toString(36)}_${randomUUID().slice(0, 5)}`,
        leader: leaderMember,
        blindMode,
        proposalMapping: payload.proposalMapping,
        participantManifest: payload.participantManifest,
        includedRoundIds,
        judgePrompt: judgePromptText,
        turns: [leaderTurn],
        createdAt: Date.now(),
      };
      session.leaderReviews.push(review);
      created.push(review);
      this.emit(sessionId, { type: 'leader_review_created', review });
    }
    this.scheduleSave(session, true);

    // Dispatch all selected Leaders in parallel
    for (const rev of created) {
      void this.executeLeaderTurn(session, rev, rev.turns[0], payload.fullPrompt);
    }

    return created;
  }

  /** Continue interactive follow-up conversation with a chosen Leader using native session resume. */
  async followUpLeader(
    sessionId: string,
    reviewId: string,
    prompt: string,
    images?: AttachedImage[],
  ): Promise<LeaderTurn> {
    const session = await this.getSession(sessionId);
    if (!session) throw new Error(`Session not found: ${sessionId}`);
    const review = session.leaderReviews.find((r) => r.id === reviewId);
    if (!review) throw new Error(`Leader review not found: ${reviewId}`);
    const validImages = images?.filter((img) => img && typeof img.localPath === 'string' && img.localPath.trim());
    const trimmed = prompt.trim();
    if (!trimmed && !validImages?.length) throw new Error('Follow-up prompt or image is required');
    const content = trimmed || 'Please inspect and respond to the attached image(s).';

    const userTurn: LeaderTurn = {
      id: `lu_${randomUUID().slice(0, 6)}`,
      role: 'user',
      content,
      ...(validImages?.length ? { images: validImages } : {}),
      ts: Date.now(),
    };
    const replyTurn: LeaderTurn = {
      id: `lt_${randomUUID().slice(0, 6)}`,
      role: 'leader',
      content: '',
      status: 'queued',
      activities: [],
      ts: Date.now() + 1,
    };

    review.turns.push(userTurn, replyTurn);
    this.emit(sessionId, { type: 'leader_turn_added', reviewId, turn: userTurn });
    this.emit(sessionId, { type: 'leader_turn_added', reviewId, turn: replyTurn });
    this.scheduleSave(session, true);

    // If native session resume ID wasn't captured for some reason, inline the prior leader response as context
    const effectivePrompt = review.leader.externalSessionId
      ? content
      : `Context — your previous synthesis:\n\n${review.turns
          .filter((t) => t.role === 'leader' && t.id !== replyTurn.id && t.content)
          .map((t) => t.content)
          .join('\n\n')}\n\n---\n\nUser follow-up:\n${content}`;

    void this.executeLeaderTurn(
      session,
      review,
      replyTurn,
      effectivePrompt,
      validImages?.map((img) => img.localPath),
    );
    return replyTurn;
  }

  cancelLeaderTurn(sessionId: string, reviewId: string, turnId: string): boolean {
    const key = `leader:${sessionId}:${reviewId}:${turnId}`;
    const ac = this.activeRuns.get(key);
    if (!ac) return false;
    ac.abort();
    return true;
  }

  async deleteLeaderReview(sessionId: string, reviewId: string): Promise<boolean> {
    const session = await this.getSession(sessionId);
    if (!session) throw new Error(`Session not found: ${sessionId}`);
    const idx = session.leaderReviews.findIndex((r) => r.id === reviewId);
    if (idx === -1) return false;

    // Abort any running turns for this review
    const prefix = `leader:${sessionId}:${reviewId}:`;
    for (const [key, ac] of this.activeRuns.entries()) {
      if (key.startsWith(prefix)) {
        ac.abort();
        this.activeRuns.delete(key);
      }
    }

    session.leaderReviews.splice(idx, 1);
    this.emit(sessionId, { type: 'leader_review_deleted', reviewId });
    this.scheduleSave(session, true);
    return true;
  }

  async retryLeaderReview(sessionId: string, reviewId: string): Promise<LeaderTurn> {
    const session = await this.getSession(sessionId);
    if (!session) throw new Error(`Session not found: ${sessionId}`);
    const review = session.leaderReviews.find((r) => r.id === reviewId);
    if (!review) throw new Error(`Leader review not found: ${reviewId}`);

    const lastLeaderTurn = [...review.turns].reverse().find((t) => t.role === 'leader');
    if (!lastLeaderTurn) throw new Error('No leader turn to retry');

    const turnIdx = review.turns.indexOf(lastLeaderTurn);
    let prompt: string;
    let followUpImagePaths: string[] | undefined;
    if (turnIdx === 0) {
      // Retrying initial Judge Diff turn: rebuild full prompt using the same review settings
      const includePartial = Boolean(review.participantManifest?.some((m) => m.partial));
      const payload = buildJudgePrompt(session, {
        includedRoundIds: review.includedRoundIds,
        includedMemberIds: Object.values(review.proposalMapping),
        blindMode: review.blindMode,
        judgePrompt: review.judgePrompt,
        includePartialResponses: includePartial,
      });
      review.proposalMapping = payload.proposalMapping;
      review.participantManifest = payload.participantManifest;
      review.leader.externalSessionId = undefined;
      prompt = payload.fullPrompt;
    } else {
      // Retrying a follow-up turn: find the preceding user message
      const prevUser = [...review.turns.slice(0, turnIdx)].reverse().find((t) => t.role === 'user');
      if (!prevUser) throw new Error('Could not find preceding user prompt to retry');
      followUpImagePaths = prevUser.images?.map((img) => img.localPath).filter(Boolean);
      prompt = review.leader.externalSessionId
        ? prevUser.content
        : `Context — your previous synthesis:\n\n${review.turns
            .slice(0, turnIdx)
            .filter((t) => t.role === 'leader' && t.content)
            .map((t) => t.content)
            .join('\n\n')}\n\n---\n\nUser follow-up:\n${prevUser.content}`;
    }

    lastLeaderTurn.content = '';
    lastLeaderTurn.error = undefined;
    lastLeaderTurn.activities = [];
    lastLeaderTurn.status = 'queued';
    lastLeaderTurn.finishedAt = undefined;
    this.emit(sessionId, {
      type: 'leader_text',
      reviewId: review.id,
      turnId: lastLeaderTurn.id,
      mode: 'replace',
      text: '',
    });
    this.emit(sessionId, {
      type: 'leader_status',
      reviewId: review.id,
      turnId: lastLeaderTurn.id,
      status: 'queued',
    });
    this.scheduleSave(session, true);

    void this.executeLeaderTurn(session, review, lastLeaderTurn, prompt, followUpImagePaths);
    return lastLeaderTurn;
  }

  private async executeLeaderTurn(
    session: CouncilSession,
    review: LeaderReview,
    turn: LeaderTurn,
    prompt: string,
    explicitImagePaths?: string[],
  ): Promise<void> {
    const runKey = `leader:${session.id}:${review.id}:${turn.id}`;
    this.activeRuns.get(runKey)?.abort();
    const ac = new AbortController();
    this.activeRuns.set(runKey, ac);

    turn.status = 'exploring';
    turn.startedAt = Date.now();
    turn.error = undefined;
    turn.activities = [];
    this.emit(session.id, {
      type: 'leader_status',
      reviewId: review.id,
      turnId: turn.id,
      status: 'exploring',
      startedAt: turn.startedAt,
    });
    this.scheduleSave(session);

    const hasWorkspace = Boolean(session.workspacePath);
    const beforeSnap = hasWorkspace ? await gitSnapshot(session.workspacePath) : undefined;
    if (beforeSnap?.isGitRepo) {
      turn.gitGuard = { isGitRepo: true, cleanBefore: beforeSnap.entries.length === 0 };
      this.emit(session.id, {
        type: 'leader_git_guard',
        reviewId: review.id,
        turnId: turn.id,
        gitGuard: turn.gitGuard,
      });
    }

    try {
      const adapter = this.registry.get(review.leader.agentId);
      const effectiveWorkspace = session.workspacePath || this.store.emptyWorkspaceDir;
      // On initial Leader evaluation, also pass any images attached in included rounds; on follow-ups, pass newly attached images
      const leaderImagePaths =
        explicitImagePaths && explicitImagePaths.length > 0
          ? explicitImagePaths
          : !review.leader.externalSessionId
            ? session.rounds
                .filter((r) => !review.includedRoundIds.length || review.includedRoundIds.includes(r.id))
                .flatMap((r) => r.images?.map((img) => img.localPath) ?? [])
            : [];
      const result = await adapter.run(
        {
          workspacePath: effectiveWorkspace,
          model: review.leader.model,
          prompt,
          imagePaths: leaderImagePaths.length ? leaderImagePaths : undefined,
          resumeSessionId: review.leader.externalSessionId,
          systemPreamble: session.workspacePath ? READ_ONLY_DESIGN_PREAMBLE : READ_ONLY_GENERAL_PREAMBLE,
          signal: ac.signal,
        },
        {
          onSessionId: (sid) => {
            if (!review.leader.externalSessionId) {
              review.leader.externalSessionId = sid;
              this.scheduleSave(session);
            }
          },
          onServedModel: (model) => {
            turn.servedModel = model;
            this.emit(session.id, {
              type: 'leader_status',
              reviewId: review.id,
              turnId: turn.id,
              status: turn.status ?? 'exploring',
              servedModel: model,
              startedAt: turn.startedAt,
            });
            this.scheduleSave(session);
          },
          onActivity: (activity) => {
            turn.activities!.push(activity);
            if (turn.activities!.length > 200) turn.activities!.shift();
            this.emit(session.id, { type: 'leader_activity', reviewId: review.id, turnId: turn.id, activity });
            this.scheduleSave(session);
          },
          onTextDelta: (delta) => {
            if (turn.status === 'exploring') {
              turn.status = 'drafting';
              this.emit(session.id, {
                type: 'leader_status',
                reviewId: review.id,
                turnId: turn.id,
                status: 'drafting',
                startedAt: turn.startedAt,
              });
            }
            turn.content += delta;
            this.emit(session.id, { type: 'leader_text', reviewId: review.id, turnId: turn.id, mode: 'delta', text: delta });
            this.scheduleSave(session);
          },
          onTextReplace: (fullText) => {
            if (turn.status === 'exploring' && fullText.trim()) {
              turn.status = 'drafting';
              this.emit(session.id, {
                type: 'leader_status',
                reviewId: review.id,
                turnId: turn.id,
                status: 'drafting',
                startedAt: turn.startedAt,
              });
            }
            turn.content = fullText;
            this.emit(session.id, { type: 'leader_text', reviewId: review.id, turnId: turn.id, mode: 'replace', text: fullText });
            this.scheduleSave(session);
          },
        },
      );

      if (result.externalSessionId && !review.leader.externalSessionId) {
        review.leader.externalSessionId = result.externalSessionId;
      }
      if (result.content && result.content !== turn.content) {
        turn.content = result.content;
        this.emit(session.id, { type: 'leader_text', reviewId: review.id, turnId: turn.id, mode: 'replace', text: result.content });
      }
      if (result.servedModel) turn.servedModel = result.servedModel;
      turn.status = 'done';
      turn.finishedAt = Date.now();
      this.emit(session.id, {
        type: 'leader_status',
        reviewId: review.id,
        turnId: turn.id,
        status: 'done',
        servedModel: turn.servedModel,
        startedAt: turn.startedAt,
        finishedAt: turn.finishedAt,
      });
    } catch (err) {
      const msg = (err as Error).message || 'Leader evaluation failed';
      turn.finishedAt = Date.now();
      if (ac.signal.aborted || msg === 'cancelled') {
        turn.status = 'cancelled';
        turn.error = 'Cancelled by user';
      } else {
        turn.status = 'error';
        turn.error = msg;
      }
      this.emit(session.id, {
        type: 'leader_status',
        reviewId: review.id,
        turnId: turn.id,
        status: turn.status,
        error: turn.error,
        startedAt: turn.startedAt,
        finishedAt: turn.finishedAt,
      });
    } finally {
      if (hasWorkspace && beforeSnap) {
        const afterSnap = await gitSnapshot(session.workspacePath);
        turn.gitGuard = compareSnapshots(beforeSnap, afterSnap);
        this.emit(session.id, {
          type: 'leader_git_guard',
          reviewId: review.id,
          turnId: turn.id,
          gitGuard: turn.gitGuard,
        });
      }
      if (this.activeRuns.get(runKey) === ac) this.activeRuns.delete(runKey);
      this.scheduleSave(session, true);
    }
  }

  /** Abort all in-flight runs and flush pending saves (used on graceful shutdown). */
  async shutdown(): Promise<void> {
    for (const ac of this.activeRuns.values()) ac.abort();
    this.activeRuns.clear();
    for (const timer of this.saveTimers.values()) clearTimeout(timer);
    this.saveTimers.clear();
    for (const session of this.sessions.values()) {
      void this.store.save(session);
    }
    await this.store.flush();
  }
}

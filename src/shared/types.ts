export type AgentId = 'claude' | 'codex' | 'opencode' | 'agy' | 'cursor' | 'pi';

export interface AgentModelOption {
  id: string;
  label: string;
  provider?: string;
}

export interface AgentInfo {
  id: AgentId;
  name: string;
  binary: string;
  installed: boolean;
  /** True while the backend is still probing this CLI binary / fetching its model catalog */
  detecting?: boolean;
  version?: string;
  binaryPath?: string;
  supportsDynamicModels: boolean;
  models: AgentModelOption[];
  defaultModel: string;
  readOnlySummary: string;
  error?: string;
}

export interface CouncilMember {
  /** Unique instance ID so the same Agent can be added multiple times with different models */
  id: string;
  agentId: AgentId;
  model: string;
  label: string;
  /** Native CLI session/conversation ID captured after turn 1 for multi-turn resume */
  externalSessionId?: string;
}

export type RunStatus =
  | 'queued'
  | 'exploring'
  | 'drafting'
  | 'done'
  | 'error'
  | 'cancelled';

export interface ToolActivity {
  ts: number;
  kind: 'tool' | 'thinking' | 'status';
  summary: string;
}

export interface MemberResponse {
  memberId: string;
  status: RunStatus;
  content: string;
  activities: ToolActivity[];
  /** Actual model reported by the CLI runtime (helps detect silent model fallback or resolve "default") */
  servedModel?: string;
  startedAt?: number;
  finishedAt?: number;
  error?: string;
}

export interface GitGuardReport {
  isGitRepo: boolean;
  cleanBefore?: boolean;
  cleanAfter?: boolean;
  changedFiles?: string[];
}

export interface AttachedImage {
  /** Safe filename stored inside ~/.spec-council/attachments/ */
  id: string;
  /** Original display filename (e.g. screenshot.png) */
  name: string;
  mimeType: string;
  size: number;
  /** Absolute local filesystem path for headless CLI adapters */
  localPath: string;
  /** Local HTTP URL for browser thumbnail preview (/api/attachments/<id>) */
  url: string;
}

export interface CouncilRound {
  id: string;
  index: number;
  kind: 'initial' | 'broadcast' | 'targeted';
  prompt: string;
  images?: AttachedImage[];
  targetMemberIds: string[];
  responses: Record<string, MemberResponse>;
  gitGuard?: GitGuardReport;
  createdAt: number;
}

export interface LeaderTurn {
  id: string;
  role: 'user' | 'leader';
  content: string;
  images?: AttachedImage[];
  status?: RunStatus;
  activities?: ToolActivity[];
  gitGuard?: GitGuardReport;
  servedModel?: string;
  startedAt?: number;
  finishedAt?: number;
  error?: string;
  ts: number;
}

export interface LeaderParticipantManifestEntry {
  alias: string;
  memberId: string;
  status: RunStatus;
  partial: boolean;
}

export interface LeaderReview {
  id: string;
  leader: CouncilMember;
  blindMode: boolean;
  /** Maps anonymized label (e.g. "Proposal A") -> CouncilMember.id */
  proposalMapping: Record<string, string>;
  /** Explicit completion status of each proposal included in this review */
  participantManifest?: LeaderParticipantManifestEntry[];
  /** Round IDs included in this evaluation */
  includedRoundIds: string[];
  judgePrompt: string;
  turns: LeaderTurn[];
  createdAt: number;
}

export interface CouncilSession {
  id: string;
  title: string;
  workspacePath: string;
  members: CouncilMember[];
  rounds: CouncilRound[];
  leaderReviews: LeaderReview[];
  createdAt: number;
  updatedAt: number;
}

export interface SessionSummary {
  id: string;
  title: string;
  workspacePath: string;
  memberCount: number;
  roundCount: number;
  leaderReviewCount: number;
  createdAt: number;
  updatedAt: number;
}

export type StreamEvent =
  | {
      type: 'session_snapshot';
      session: CouncilSession;
    }
  | {
      type: 'round_created';
      round: CouncilRound;
    }
  | {
      type: 'member_status';
      roundId: string;
      memberId: string;
      status: RunStatus;
      servedModel?: string;
      error?: string;
      startedAt?: number;
      finishedAt?: number;
    }
  | {
      type: 'member_activity';
      roundId: string;
      memberId: string;
      activity: ToolActivity;
    }
  | {
      type: 'member_text';
      roundId: string;
      memberId: string;
      /** Full accumulated content or delta depending on mode */
      mode: 'delta' | 'replace';
      text: string;
    }
  | {
      type: 'member_session_bound';
      memberId: string;
      externalSessionId: string;
    }
  | {
      type: 'round_git_guard';
      roundId: string;
      gitGuard: GitGuardReport;
    }
  | {
      type: 'leader_review_created';
      review: LeaderReview;
    }
  | {
      type: 'leader_review_deleted';
      reviewId: string;
    }
  | {
      type: 'leader_turn_added';
      reviewId: string;
      turn: LeaderTurn;
    }
  | {
      type: 'leader_status';
      reviewId: string;
      turnId: string;
      status: RunStatus;
      servedModel?: string;
      error?: string;
      startedAt?: number;
      finishedAt?: number;
    }
  | {
      type: 'leader_activity';
      reviewId: string;
      turnId: string;
      activity: ToolActivity;
    }
  | {
      type: 'leader_text';
      reviewId: string;
      turnId: string;
      mode: 'delta' | 'replace';
      text: string;
    }
  | {
      type: 'leader_git_guard';
      reviewId: string;
      turnId: string;
      gitGuard: GitGuardReport;
    }
  | {
      type: 'heartbeat';
      ts: number;
    };

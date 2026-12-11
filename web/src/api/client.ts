import type {
  AgentId,
  AgentInfo,
  AttachedImage,
  CouncilRound,
  CouncilSession,
  LeaderReview,
  LeaderTurn,
  SessionSummary,
} from '@shared/types';

export interface WorkspaceInspectResult {
  exists: boolean;
  path: string;
  name?: string;
  isGitRepo?: boolean;
  branch?: string;
  dirtyCount?: number;
  error?: string;
}

export interface WorkspaceBrowseResult {
  path: string;
  parent: string | null;
  home: string;
  entries: Array<{
    name: string;
    path: string;
    isGitRepo: boolean;
  }>;
}

export interface DefaultsResponse {
  defaultWorkspacePath: string;
  defaultJudgePrompt: string;
}

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
    ...init,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error((data as { error?: string }).error || `Request failed (${res.status})`);
  }
  return data as T;
}

export const api = {
  getDefaults: () => request<DefaultsResponse>('/api/defaults'),

  getAgents: (refresh = false) =>
    request<{ agents: AgentInfo[] }>(`/api/agents${refresh ? '?refresh=1' : ''}`),

  inspectWorkspace: (workspacePath: string) =>
    request<WorkspaceInspectResult>(`/api/workspace/inspect?path=${encodeURIComponent(workspacePath)}`),

  browseWorkspace: (dirPath = '', showHidden = false) =>
    request<WorkspaceBrowseResult>(
      `/api/workspace/browse?path=${encodeURIComponent(dirPath)}${showHidden ? '&hidden=1' : ''}`,
    ),

  listSessions: () => request<{ sessions: SessionSummary[] }>('/api/sessions'),

  getSession: (id: string) => request<{ session: CouncilSession }>(`/api/sessions/${encodeURIComponent(id)}`),

  uploadImage: async (file: File): Promise<{ image: AttachedImage }> => {
    const form = new FormData();
    form.append('file', file, file.name || `paste-${Date.now()}.png`);
    const res = await fetch('/api/attachments/image', { method: 'POST', body: form });
    if (!res.ok) {
      let message = `HTTP ${res.status}`;
      try {
        const err = (await res.json()) as { error?: string };
        if (err.error) message = err.error;
      } catch {
        /* ignore */
      }
      throw new Error(message);
    }
    return (await res.json()) as { image: AttachedImage };
  },

  createSession: (payload: {
    title?: string;
    workspacePath: string;
    members: Array<{ agentId: AgentId; model: string; label?: string }>;
    initialPrompt?: string;
    images?: AttachedImage[];
  }) =>
    request<{ session: CouncilSession }>('/api/sessions', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  deleteSession: (id: string) =>
    request<{ ok: boolean }>(`/api/sessions/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  dispatchRound: (
    sessionId: string,
    payload: {
      prompt: string;
      images?: AttachedImage[];
      kind?: 'initial' | 'broadcast' | 'targeted';
      targetMemberIds?: string[];
    },
  ) =>
    request<{ round: CouncilRound }>(`/api/sessions/${encodeURIComponent(sessionId)}/rounds`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  cancelMember: (sessionId: string, roundId: string, memberId: string) =>
    request<{ cancelled: boolean }>(
      `/api/sessions/${encodeURIComponent(sessionId)}/rounds/${encodeURIComponent(roundId)}/members/${encodeURIComponent(memberId)}/cancel`,
      { method: 'POST' },
    ),

  retryMember: (sessionId: string, roundId: string, memberId: string) =>
    request<{ ok: boolean }>(
      `/api/sessions/${encodeURIComponent(sessionId)}/rounds/${encodeURIComponent(roundId)}/members/${encodeURIComponent(memberId)}/retry`,
      { method: 'POST' },
    ),

  runJudge: (
    sessionId: string,
    payload: {
      leaders: Array<{ agentId: AgentId; model: string; label?: string }>;
      blindMode: boolean;
      judgePrompt?: string;
      includePartialResponses?: boolean;
      includedRoundIds?: string[];
      includedMemberIds?: string[];
    },
  ) =>
    request<{ reviews: LeaderReview[] }>(`/api/sessions/${encodeURIComponent(sessionId)}/judge`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  followUpLeader: (sessionId: string, reviewId: string, prompt: string, images?: AttachedImage[]) =>
    request<{ turn: LeaderTurn }>(
      `/api/sessions/${encodeURIComponent(sessionId)}/reviews/${encodeURIComponent(reviewId)}/followup`,
      {
        method: 'POST',
        body: JSON.stringify({ prompt, ...(images?.length ? { images } : {}) }),
      },
    ),

  cancelLeaderTurn: (sessionId: string, reviewId: string, turnId: string) =>
    request<{ cancelled: boolean }>(
      `/api/sessions/${encodeURIComponent(sessionId)}/reviews/${encodeURIComponent(reviewId)}/turns/${encodeURIComponent(turnId)}/cancel`,
      { method: 'POST' },
    ),

  deleteLeaderReview: (sessionId: string, reviewId: string) =>
    request<{ deleted: boolean }>(
      `/api/sessions/${encodeURIComponent(sessionId)}/reviews/${encodeURIComponent(reviewId)}`,
      { method: 'DELETE' },
    ),

  retryLeaderReview: (sessionId: string, reviewId: string) =>
    request<{ turn: LeaderTurn }>(
      `/api/sessions/${encodeURIComponent(sessionId)}/reviews/${encodeURIComponent(reviewId)}/retry`,
      { method: 'POST' },
    ),

  exportDesign: (
    sessionId: string,
    payload: {
      reviewId?: string;
      includeDecisionAppendix?: boolean;
      includeRawProposals?: boolean;
      saveToPath?: string;
      saveToDir?: string;
    },
  ) =>
    request<{
      markdown: string;
      suggestedDir: string;
      files: Array<{ relativePath: string; content: string }>;
      savedDir?: string;
      savedPath?: string;
      savedFiles?: string[];
    }>(
      `/api/sessions/${encodeURIComponent(sessionId)}/export`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
    ),
};

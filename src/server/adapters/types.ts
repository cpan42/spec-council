import type { AgentId, AgentInfo, ToolActivity } from '../../shared/types.js';

export interface AdapterRunOptions {
  workspacePath: string;
  model: string;
  prompt: string;
  /** Existing CLI session/conversation ID for multi-turn resume */
  resumeSessionId?: string;
  /** Optional extra system instructions (used for read-only advisor preamble) */
  systemPreamble?: string;
  /** AbortSignal to cancel the running subprocess cleanly */
  signal?: AbortSignal;
}

export interface AdapterCallbacks {
  onSessionId?: (sessionId: string) => void;
  onServedModel?: (model: string) => void;
  onActivity?: (activity: ToolActivity) => void;
  onTextDelta?: (delta: string) => void;
  onTextReplace?: (fullText: string) => void;
}

export interface AdapterRunResult {
  content: string;
  externalSessionId?: string;
  servedModel?: string;
}

export interface AgentAdapter {
  readonly id: AgentId;
  readonly name: string;
  readonly binary: string;
  readonly readOnlySummary: string;

  /** Check binary presence, version, and available models */
  detect(): Promise<AgentInfo>;

  /** Run one read-only non-interactive turn, streaming normalized callbacks */
  run(options: AdapterRunOptions, callbacks: AdapterCallbacks): Promise<AdapterRunResult>;
}

export const READ_ONLY_DESIGN_PREAMBLE = [
  'You are participating as a Principal Software Architect in a read-only Spec Council Technical Design session.',
  'STRICT SAFETY RULES:',
  '- Do NOT create, edit, delete, or format any files in the repository.',
  '- Do NOT run mutating shell commands (no git commit/checkout/reset, no package install, no file writes).',
  '- You MAY freely read files, search the codebase, and inspect git history/status to ground your architecture recommendations in the real repository.',
  '- Provide clear, concrete, well-structured Markdown covering architecture, trade-offs, edge cases, failure modes, and actionable design decisions.',
].join('\n');

export const READ_ONLY_GENERAL_PREAMBLE = [
  'You are participating in a Spec Council multi-model deliberation session (General / No-Repository mode).',
  'STRICT RULES:',
  '- No local code repository is attached; do NOT waste tool calls exploring the empty working directory.',
  '- Do NOT create, edit, or delete local files, and do NOT run mutating shell commands.',
  '- Focus directly on the user prompt, any attached reference files, and (where supported) live research.',
  '- Provide clear, concrete, well-structured Markdown covering key insights, trade-offs, blind spots, and actionable conclusions.',
].join('\n');

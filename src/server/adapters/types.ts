import path from 'node:path';
import type { AgentId, AgentInfo, ToolActivity } from '../../shared/types.js';

export interface AdapterRunOptions {
  workspacePath: string;
  model: string;
  prompt: string;
  /** Optional local absolute paths to attached images for multimodal inspection */
  imagePaths?: string[];
  /** Existing CLI session/conversation ID for multi-turn resume */
  resumeSessionId?: string;
  /** Optional extra system instructions (used for read-only advisor preamble) */
  systemPreamble?: string;
  /** AbortSignal to cancel the running subprocess cleanly */
  signal?: AbortSignal;
}

/** Deduplicated parent directories for attached image paths (used with CLI `--add-dir` flags). */
export function uniqueImageDirs(imagePaths?: string[]): string[] {
  if (!imagePaths?.length) return [];
  return [...new Set(imagePaths.map((p) => path.dirname(p)))];
}

/** Append an explicit read-tool instruction referencing attached local image paths. */
export function appendImagePromptHint(prompt: string, imagePaths?: string[], toolHint = 'your image/file reading tool'): string {
  if (!imagePaths?.length) return prompt;
  const lines = imagePaths.map((p, i) => `- Image ${i + 1}: ${p}`).join('\n');
  return `${prompt}\n\n[Attached local image(s) — please inspect using ${toolHint}:\n${lines}\n]`;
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
  'You are participating in a read-only Spec Council multi-model deliberation session.',
  'STRICT SAFETY RULES:',
  '- Do NOT create, edit, delete, or format any files in the workspace.',
  '- Do NOT run mutating shell commands (no git commit/checkout/reset, no package install, no file writes).',
  '- You MAY freely read and search files in the workspace to ground your answer in real evidence whenever relevant to the prompt.',
  '- Provide clear, concrete, well-structured Markdown covering key reasoning, trade-offs, edge cases/blind spots, and actionable recommendations.',
].join('\n');

export const READ_ONLY_GENERAL_PREAMBLE = [
  'You are participating in a Spec Council multi-model deliberation session (General / No-Repository mode).',
  'STRICT RULES:',
  '- No local code repository is attached; do NOT waste tool calls exploring the empty working directory.',
  '- Do NOT create, edit, or delete local files, and do NOT run mutating shell commands.',
  '- Focus directly on the user prompt, any attached reference files, and (where supported) live research.',
  '- Provide clear, concrete, well-structured Markdown covering key insights, trade-offs, blind spots, and actionable conclusions.',
].join('\n');

# Spec Council — v0.1 Lean MVP Technical Design

> **Goal**: Ship a razor-thin, daily-usable local web app (`localhost:3000`) with **zero extra API keys**, reusing locally configured CLI Coding Agents (`claude`, `codex`, `opencode`, `agy`) for read-only multi-agent Tech Design & Leader Design Diff.

---

## 1. MVP Scope Discipline

### In v0.1 (Must-Have Loop)
1. **Local Launcher**: `spec-council [dir]` (or `pnpm dev`) starts a local server (`localhost:3000`) bound to a workspace directory; UI supports switching workspace paths.
2. **CLI Auto-Detection & `Agent × Model` Multi-Instance Roster**:
   - Auto-detects `claude`, `codex`, `opencode`, `agy`.
   - Dynamic model list discovery for `opencode` (`opencode models`) and `agy` (`agy models`), plus curated defaults + free-text custom model input for `claude` and `codex`.
   - Allows adding multiple instances of the same Agent with different models (e.g., 3× `opencode` with DeepSeek / Kimi / GLM alongside `claude`, `codex`, `agy`).
3. **Practical Read-Only Safety**:
   - Enforces each CLI's native read-only / plan flags + read-only Tech Design prompt preamble.
   - Checks `git status --porcelain` before/after each round to guarantee and surface workspace cleanliness.
4. **Parallel Execution & Live Streaming View**:
   - Backend owns subprocess lifecycles; frontend streams live state via SSE (survives tab refresh).
   - Shows per-member status (`queued` / `exploring` / `drafting` / `done` / `error` / `cancelled`), elapsed time, collapsible live tool activity, plus individual **Cancel** / **Retry**.
   - **Side-by-Side Split View** + **Focus Tab View** with GFM Markdown rendering.
5. **Broadcast & Targeted Multi-Round Follow-ups**:
   - Uses each CLI's native session resume (`--resume`, `exec resume`, `-s`, `-r`) to preserve full codebase context across follow-up turns.
6. **Single or Multi-Leader Review & Design Diff**:
   - Select 1–N `(Agent, Model)` pairs as Leaders (still using local CLI subscriptions).
   - **Blind / Anonymized Toggle** (default ON): masks identities as `Proposal A / B / C` (shuffled) for judging, while showing the real mapping badge to the human.
   - Editable structured Judge Prompt outputting: **Verdict / Consensus / Design Diff Matrix / Unique Risks & Blind Spots / Synthesized Design**.
   - Interactive follow-up chat with any chosen Leader to refine the final design.
7. **Export `design.md` + Local Session History**:
   - One-click copy Markdown or write `design.md` to a chosen workspace path.
   - Atomic JSON session persistence in `~/.spec-council/sessions/`.

### Explicitly Deferred to v0.2+
- OS-level sandbox wrappers (`sandbox-exec` / `bwrap`) & automated Git worktree cloning
- Direct cloud LLM API key providers (OpenRouter / Anthropic / OpenAI SDKs)
- Cross-pollination rebuttal shortcuts ("quote snippet A → challenge B")
- File-coverage heatmap & token/cost analytics dashboard
- Reusable preset library & community plugin registry

---

## 2. Verified Local CLI Adapter Matrix

Probed directly against installed binaries on macOS (Node `v25.2.1`, pnpm `10.26.2`):

| Agent | Verified Binary & Version | Start Session Command | Native Read-Only Flags | Model Discovery | Multi-Turn Resume |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Claude Code** | `claude` `2.1.287` | `claude -p --output-format stream-json --verbose --include-partial-messages --model <m>` | `--permission-mode plan --permission-prompts none --disallowedTools "Edit,Write,MultiEdit,NotebookEdit"` | Presets (`opus`, `sonnet`, `haiku`) + custom input | `--resume <session_id>` |
| **Codex CLI** | `codex` `0.174.0` | `codex exec --json -C <dir> -m <m> -` (prompt via stdin) | `-s read-only --skip-git-repo-check -c approval_policy="never"` | Reads `~/.codex/config.toml` + presets + custom input | `codex exec resume --json -m <m> -c sandbox_mode="read-only" <session_id> -` |
| **OpenCode** | `opencode` `1.19.6` | `opencode run --format json --dir <dir> -m <provider/model>` | `--agent plan` (natively denies `edit: *`) | Dynamic via `opencode models` | `-s <session_id>` |
| **Agy** | `agy` `1.5.28` | `agy -p --output-format stream-json --model <m>` | `--mode plan --sandbox` | Dynamic via `agy models` | `-r <conversation_id>` |

### Prompt Delivery & Robustness Rules
- **No shell interpolation**: Always spawn binaries directly via `child_process.spawn(bin, args, { cwd, shell: false })`.
- **Large prompt safety**: Leader judging prompts can exceed 50KB (combining 4–6 proposals). Use `stdin` piping where supported (and fallback to a temp prompt file reference or chunked arg check if a CLI ignores stdin). Verify each adapter's exact JSONL event schema with a smoke test script (`scripts/probe-adapters.ts`).
- **Process cleanup**: Track PIDs / process groups; on Cancel, Timeout, or Server Exit (`SIGINT`/`SIGTERM`), terminate cleanly (`SIGTERM` → 3s grace → `SIGKILL`).

---

## 3. Tech Stack & Project Structure

Chosen for **zero native build friction**, **single-command local UX**, and **clean open-source readability**:

- **Language**: TypeScript (end-to-end)
- **Backend**: Node.js + **Hono** (`@hono/node-server`) — lightweight HTTP + built-in SSE streaming (`streamSSE`) + static asset serving
- **Frontend**: **Vite + React 19 + Tailwind CSS v4** + `react-markdown` + `remark-gfm` + `lucide-react`
- **Storage**: Atomic JSON files in `~/.spec-council/sessions/<sessionId>.json` behind a `SessionStore` interface (zero `node-gyp`/SQLite compilation issues across Node versions; trivial to swap to SQLite later)

```text
spec-council/
├── package.json                 # Single root package (dev, build, start, bin: spec-council)
├── tsconfig.json
├── docs/
│   ├── PRD.md
│   ├── PRD.zh-CN.md
│   └── MVP_DESIGN.md
├── src/
│   ├── cli.ts                   # CLI entry: `spec-council [dir] [--port 3000]`
│   ├── shared/
│   │   └── types.ts             # Shared data models & SSE event contracts
│   └── server/
│       ├── index.ts             # Hono app bootstrap + static serving + graceful shutdown
│       ├── routes/
│       │   ├── agents.ts        # GET /api/agents (detect + list models)
│       │   ├── sessions.ts      # CRUD sessions, dispatch round, follow-up, judge, export
│       │   └── stream.ts        # GET /api/sessions/:id/stream (SSE live updates)
│       ├── adapters/
│       │   ├── types.ts         # Unified AgentAdapter interface
│       │   ├── registry.ts      # Auto-discovery + adapter lookup
│       │   ├── claude.ts
│       │   ├── codex.ts
│       │   ├── opencode.ts
│       │   └── agy.ts
│       ├── orchestrator/
│       │   ├── runner.ts        # Parallel member execution, cancel/retry, event fan-out
│       │   ├── judge.ts         # Blind anonymizer + Leader diff prompt builder
│       │   └── gitGuard.ts      # Pre/post `git status --porcelain` cleanliness check
│       └── store/
│           └── jsonStore.ts     # Atomic JSON session store (~/.spec-council/sessions)
└── web/                         # Vite + React + Tailwind frontend
    ├── index.html
    ├── vite.config.ts           # Proxies /api -> localhost:3000 in dev
    └── src/
        ├── App.tsx
        ├── api/client.ts
        ├── hooks/useSessionStream.ts
        └── components/
            ├── SessionSidebar.tsx
            ├── CouncilSetup.tsx       # Workspace input + Agent × Model multi-instance picker
            ├── ResponseBoard.tsx      # Split / Tab view + live status + tool activity log + targeted follow-up
            ├── LeaderPanel.tsx        # Leader picker, blind toggle, Judge prompt editor, Design Diff view + Leader chat
            └── ExportModal.tsx        # Save design.md to workspace or copy Markdown
```

---

## 4. Core Data Model (`src/shared/types.ts`)

```ts
export type AgentId = 'claude' | 'codex' | 'opencode' | 'agy';

export interface CouncilMember {
  id: string;                 // Unique instance ID (allows 3x opencode with different models)
  agentId: AgentId;
  model: string;
  label: string;              // e.g. "OpenCode · deepseek-r1"
  externalSessionId?: string; // Native CLI session ID for multi-turn resume
}

export type RunStatus = 'queued' | 'exploring' | 'drafting' | 'done' | 'error' | 'cancelled';

export interface ToolActivity {
  ts: number;
  kind: 'tool' | 'thinking' | 'status';
  summary: string;            // e.g. "Read src/server/index.ts"
}

export interface MemberResponse {
  memberId: string;
  status: RunStatus;
  content: string;            // Accumulated Markdown answer
  activities: ToolActivity[];
  startedAt?: number;
  finishedAt?: number;
  error?: string;
}

export interface CouncilRound {
  id: string;
  index: number;
  kind: 'initial' | 'broadcast' | 'targeted';
  prompt: string;
  targetMemberIds: string[];
  responses: Record<string, MemberResponse>;
  gitCleanBefore?: boolean;
  gitCleanAfter?: boolean;
  createdAt: number;
}

export interface LeaderReview {
  id: string;
  leader: CouncilMember;      // Leader also reuses an Agent × Model CLI instance
  blindMode: boolean;
  proposalMapping: Record<string, string>; // e.g. { "Proposal A": memberId }
  judgePrompt: string;
  turns: Array<{
    id: string;
    role: 'judge' | 'user' | 'leader';
    content: string;
    status?: RunStatus;
    activities?: ToolActivity[];
    ts: number;
  }>;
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
```

---

## 5. Default Leader Judge Prompt (Design Diff)

Built-in, user-editable before dispatching to Leader(s):

```markdown
You are acting as a Principal Software Architect reviewing competing Technical Design proposals for the same problem.
Carefully inspect all proposals below (along with the original question and follow-ups), then output a structured review with these exact sections:

1. **Executive Verdict**: Which direction is strongest overall and why (2–4 sentences).
2. **Consensus Points**: Where all or most proposals agree.
3. **Key Divergences & Design Diff**: A Markdown comparison table contrasting the proposals across Architecture, Data/State Model, Complexity, Scalability/Failure Modes, and Trade-offs—followed by concise analysis of the critical disagreements.
4. **Unique Blind Spots & Risks Caught**: Important edge cases, concurrency/security pitfalls, or codebase constraints noticed by only one or a minority of proposals.
5. **Synthesized Recommended Design**: A concrete merged Tech Design combining the strongest elements of each proposal, explicitly citing which ideas from which Proposal (A/B/C...) were adopted or rejected and why.
```

---

## 6. Build Sequence (Implementation Milestones)

1. **Milestone 1 — Project Scaffold & Adapter Verification**:
   - Initialize TypeScript + Hono + Vite/React/Tailwind structure.
   - Implement the 4 CLI adapters (`claude`, `codex`, `opencode`, `agy`) and run real read-only streaming smoke tests against this repo to verify exact JSONL parsing and session resume.
2. **Milestone 2 — Orchestrator, SSE & Persistence**:
   - Build parallel runner, cancel/retry, `git status` guard, JSON session store, blind anonymizer, and Leader judge/follow-up endpoints.
3. **Milestone 3 — Local Web UI**:
   - Build clean, developer-grade UI (dark/light readable Markdown, split/tab response board, live activity drawer, broadcast + targeted follow-up, single/multi-Leader comparison + interactive Leader chat, `design.md` export).
4. **Milestone 4 — End-to-End Verification**:
   - Run a real Tech Design session inside `spec-council` using multiple local CLI agents, confirm zero repo edits, verify multi-turn resume, Leader diff, and `design.md` export.

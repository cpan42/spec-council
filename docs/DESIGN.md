# Spec Council — Architecture, Security & Design Invariants

This document records the core engineering, safety, and isolation decisions behind **Spec Council**. Its goal is transparency: anyone auditing or running Spec Council against a real codebase should be able to verify exactly how local CLIs are invoked, how workspace mutations and context leaks are prevented, and how reliability is guaranteed.

---

## 1. Core Philosophy & Trust Model

1. **Zero Cloud Relay & Zero Credential Scraping**:
   - Spec Council runs strictly on `127.0.0.1` (localhost). It never phones home, never relays prompts through a third-party server, and never reads or proxies OAuth tokens from your local CLI config files.
   - Instead, it spawns the **official, unmodified CLI binaries** already installed on your machine (`claude`, `codex`, `opencode`, `agy`, `cursor-agent`, `pi`) directly via `child_process.spawn` with explicit argument arrays (**never** `shell: true` or shell string interpolation).
2. **Clean Exit Boundary**:
   - Spec Council stops cleanly at design / research synthesis (`design.md` + `proposals/*.md`). It is intentionally **not** a code-editing or PR-merging orchestrator.
3. **Local-First Ownership**:
   - Subprocess lifecycles live in the local Node.js backend, not the browser tab. Refreshing or closing a tab never aborts an in-flight council; all state is persisted locally as atomic JSON files.

---

## 2. Defense-in-Depth Read-Only Isolation

Every Council Member round **and** every Leader Judge turn passes through three independent safety layers:

### Layer 1 — Official Native Read-Only / Sandbox Flags

| Adapter | Binary | Headless & Stdin Transport | Native Read-Only Enforcement | External MCP Policy (Default) |
| :--- | :--- | :--- | :--- | :--- |
| **Claude Code** | `claude` | `-p --output-format stream-json --include-partial-messages` (`stdin`) | `--permission-mode dontAsk` + explicit `--allowedTools` (`Read`, `Grep`, `Glob`, `LS`, `WebSearch`, `WebFetch`, read-only `git`) + explicit `--disallowedTools` (`Edit`, `Write`, `MultiEdit`, `NotebookEdit`) | Isolated via `--strict-mcp-config` (opt-in via `SPEC_COUNCIL_ALLOW_MCP=1`) |
| **Codex CLI** | `codex` | `exec --json -` (`stdin`) | `-s read-only` OS-level read-only sandbox + `-c approval_policy="never"` | Isolated via `-c mcp_servers={}` (opt-in via `SPEC_COUNCIL_ALLOW_MCP=1`) |
| **OpenCode** | `opencode` | `run --format json` (`stdin`) | `--agent plan` (built-in permission ruleset denies `edit:*`) | Inherits plan ruleset |
| **Antigravity** | `agy` | `--input-format stream-json --output-format stream-json` (NDJSON over `stdin`) | `--mode plan --sandbox --disable-slash-commands` (blocks workspace writes & shell commands) | Sandboxed |
| **Cursor** | `cursor-agent` | `-p --output-format stream-json --stream-partial-output` (`stdin`) | `--mode ask --sandbox enabled --trust` (strict read-only exploration; verified to block file writes and avoid `CreatePlan` side effects) | Not auto-approved (`--approve-mcps` is intentionally omitted) |
| **Pi** | `pi` | `-p --mode json` (`stdin`) | `--tools read,grep,find,ls` (strict allowlist; `write`, `edit`, and `bash` disabled) | Isolated via `--no-mcp` (opt-in via `SPEC_COUNCIL_ALLOW_MCP=1`) |

**Why every adapter pipes prompts over `stdin`**:
Leader Judge prompts combine full multi-round proposals from 3–6+ agents and easily exceed tens or hundreds of kilobytes. Passing prompts as CLI arguments hits OS `ARG_MAX` / `E2BIG` failures. All five adapters therefore stream prompts over `stdin` (including NDJSON `stdin` for `agy`).

**Why external MCP servers are isolated by default**:
User-configured external MCP servers (databases, Slack, ticketing, filesystem writers) slow down parallel agent startup and may expose unintended side-effect tools during read-only reviews. Disabling them by default makes concurrent deliberation faster, cleaner, and safer; power users can opt in with `SPEC_COUNCIL_ALLOW_MCP=1`.

### Layer 2 — Role-Scoped Read-Only System Preamble
Every fresh (non-resumed) session prepends a strict safety preamble reinforcing zero file mutations and zero destructive shell commands.

### Layer 3 — Independent Git Cleanliness Guard (`gitGuard.ts`)
Native CLI flags are never trusted blindly. For every repository-backed session, **both** member rounds and Leader turns capture `git status --porcelain=v1 --untracked-files=all` and `git diff HEAD --no-ext-diff --binary` snapshots before launch and after completion:
- Untouched working trees display a green `Workspace untouched` / `Clean` badge.
- Any unexpected modification surfaces an immediate red alert listing the exact changed files.

---

## 3. General / No-Repository Mode & Context Isolation

When Spec Council is used for **General Q&A, Topic Deep Research, or Idea Brainstorming**, the user can leave Target Directory empty (`No Repo (General Mode)`).

**Why we never fall back to `process.cwd()` or `$HOME`**:
Every spawned subprocess requires an OS working directory (`cwd`), and several CLIs (`codex -C`, `opencode --dir`, `cursor-agent --workspace`) require an explicit directory argument. If we defaulted to the directory where `spec-council` was launched, local CLIs would automatically ingest unrelated `CLAUDE.md`, `AGENTS.md`, `.cursorrules`, or Git history — silently leaking private repo context into a general research session.

**How General Mode stays clean**:
1. `JsonSessionStore` automatically provisions a dedicated, guaranteed-empty directory:
   ```text
   ~/.spec-council/_general-workspace/
   ```
   (No `.git`, no rules files, no source files.)
2. Sessions with `workspacePath: ""` run all members and Leaders inside `_general-workspace/`, switch the system preamble to `READ_ONLY_GENERAL_PREAMBLE` (instructing agents not to waste steps scanning an empty directory), and skip `gitGuard`.
3. User-supplied paths starting with `~` or `~/` are safely expanded via `expandHomePath()` across CLI flags, workspace inspection, session creation, and export routes.

---

## 4. Stream Normalization, Clean Outputs & Model Verification

Each CLI emits its own proprietary NDJSON schema. Each thin adapter normalizes its stream into unified callbacks (`onSessionId`, `onServedModel`, `onActivity`, `onTextDelta`, `onTextReplace`):

1. **Pre-Tool Narration Demotion**:
   - Agents frequently emit conversational filler before calling tools (e.g., *"Let me inspect `runner.ts` first..."*).
   - Adapters detect text emitted before a `tool_use` / `tool_call` event, demote that filler into the collapsible activity log, and keep the main answer canvas and exported `design.md` clean.
2. **Partial Stream Deduplication**:
   - CLIs like `cursor-agent --stream-partial-output` emit incremental `assistant` chunks (with `timestamp_ms`) followed by a final assembled `assistant` message (without `timestamp_ms`). `CursorStreamParser` deduplicates these so streamed text is never doubled.
3. **Served-Model Verification (`servedModel`)**:
   - Captures the actual runtime model reported by the CLI (resolving `default`/`auto` aliases and catching silent server-side model fallbacks).
   - `isServedModelMismatch()` normalizes punctuation, provider prefixes, and display names (e.g., `gemini-3.5-flash` ↔ `Gemini 3.5 Flash`) so real fallbacks trigger an amber warning without false positives.
4. **Progressive Per-Agent Discovery & Caching**:
   - `opencode`, `agy`, `cursor-agent`, and `pi` dynamically discover live model catalogs (stripping ANSI codes, spinner frames, and zero-width characters).
   - `AdapterRegistry` caches detection **per adapter** (10-minute TTL with per-agent in-flight deduplication) and streams results progressively via `GET /api/agents/stream` so fast CLIs (`claude`, `codex`, `pi`) become selectable in ~200 ms without waiting for slower remote model catalog fetches.

---

## 5. Blind Review, Multi-Leader Consistency & Integrity Guards

1. **Bias-Free Shuffling (`Proposal A / B / C`)**:
   - Before invoking Leader evaluation, participating proposals are shuffled via Fisher–Yates and anonymized so Leaders cannot favor their own model family.
2. **Shared Multi-Leader Blind Mapping**:
   - When running multiple Leaders in parallel (e.g., Gemini + GLM + Claude), all Leaders receive the **exact same** `Proposal A / B / C` mapping so humans can compare verdicts side-by-side without mental remapping.
3. **Fair Per-Participant Conversation Scoping (Targeted Follow-Up Isolation)**:
   - Leader input is transparently assembled into three clean parts (and previewable read-only in the UI before launch):
     1. **`Your Leader Prompt`**: domain-agnostic universal comparison rubric (editable WYSIWYG).
     2. **`# Original Prompt`**: the shared `Round #1` question appears **once** so large attached reference files are never duplicated N times across every participant.
     3. **`# Council Conversations (N)`**: each participant's full multi-round history is presented independently (`(1 turn)`, `(3 turns)`, etc.). Follow-up questions (`Round #2+`) appear **exclusively inside the specific participant's conversation where they were actually asked** (untruncated), paired directly above that participant's reply.
   - Whenever targeted follow-ups exist, an explicit fairness note instructs the Leader **not** to penalize other participants for follow-up questions they were never asked — eliminating unfair grading bias while still allowing the Leader to synthesize insights unearthed during targeted deep dives.
4. **Degraded / Partial Response Guard**:
   - Proposals that errored, timed out, or were cancelled are excluded from Leader input by default.
   - If the user explicitly opts to include partial drafts, the Judge prompt injects an explicit participant manifest and `[DEGRADED / PARTIAL]` warning so an absent or truncated proposal is never misinterpreted as consensus.
5. **Domain-Agnostic Synthesis Rubric**:
   - Executive Verdict · Consensus · Key Differences & Trade-offs (comparison matrix preserving unresolved trade-offs) · Unique Blind Spots, Risks & Fact-Checks · Synthesized Recommendation · Open Questions for Decision.

---

## 6. Reliability, Persistence & Browser Concurrency

1. **Atomic Local Persistence**:
   - Every session is stored at `~/.spec-council/sessions/<id>.json` using per-session serialized write chains with atomic `writeFile(tmp)` + `rename(tmp, target)` — preventing torn JSON files during concurrent parallel streaming.
   - On server startup/session load, any status left in `queued`/`exploring`/`drafting` from an abrupt crash is automatically reconciled to `cancelled` (`Interrupted by server restart`).
2. **Multi-Tab Browser Concurrency (Avoiding Chrome's HTTP/1.1 6-Connection Limit)**:
   - Over HTTP/1.1 (`http://localhost:3000`), Chrome limits an origin to 6 concurrent TCP connections. If multiple open tabs each held a permanent `EventSource` SSE stream, opening 6+ tabs would starve all subsequent page loads.
   - Spec Council solves this systematically:
     - **Instant REST Hydration**: `useSessionStream` immediately hydrates full session state from `GET /api/sessions/:id` (~1–2 ms) instead of blocking on SSE handshake.
     - **Visibility-Aware SSE Lifecycle**: Hidden background tabs automatically close their `EventSource` via `visibilitychange` (and `pagehide`/`beforeunload` on navigation/reload), immediately re-syncing and reconnecting when focused. Even with 20+ open tabs, only the visible tab holds an SSE socket.
3. **Local-Only Multimodal Image Attachments (`⌘V` Paste) & Collapsed File References**:
   - Reference text/code files imported via `Import File` or drag & drop are bounded (512 KB text-only guard), wrapped in `<attached_file name="...">` blocks, and rendered as collapsible chips in both the composer and session views.
   - Pasted screenshots (`⌘V`) or uploaded images (PNG/JPG/WebP/GIF, up to 15 MB) are saved strictly locally under `~/.spec-council/attachments/` (`POST /api/attachments/image`) and forwarded natively to all 6 CLI adapters (`codex -i`, `opencode -f`, `pi @<path>`, and `--add-dir` + native read tool for `claude`, `agy`, and `cursor-agent`) on member rounds, follow-ups, and Leader reviews.
4. **Structured Multi-File Export**:
   - Exporting writes to a dedicated timestamped folder (`spec-council/YYYYMMDD-HHmmss/design.md` + `proposals/*.md`) with relative links, keeping the main synthesis document concise and readable.

# Product Requirements Document (PRD): Spec Council

> **Language**: **English** | [简体中文](./PRD.zh-CN.md)
>
> **Version**: v0.1 (Draft)  
> **Status**: Proposal / Ready for Architecture Design  
> **Source**: Expanded from [requirment.txt](../requirment.txt)

---

## 1. Executive Summary

**Spec Council** is a **local-first web application** (`http://localhost:3000`) that orchestrates **multiple local Coding Agents and LLMs** in parallel over the same local codebase to collaborate on **complex Technical Design (Tech Design / RFC / Architecture Review)**.

Unlike generic multi-LLM chat aggregators that only forward stateless text prompts to cloud APIs, Spec Council drives **codebase-aware Coding Agents** (such as `claude` / Claude Code, `codex`, `agy`, `opencode`, etc.) under **strict read-only isolation**. Multiple agents and models independently inspect the real repository, surface blind spots and edge-case risks, and produce competing design proposals. One or more **Leader LLMs** then perform structured comparison, divergence extraction (Design Diff), cross-review, and synthesis—helping the engineer converge on a battle-tested Tech Design before writing a single line of implementation code.

**Clear Product Boundary:** Once the human engineer completes their review and finalizes the Tech Design, Spec Council's job is done. It intentionally does **not** edit repository code, apply patches, or manage multi-agent code merge conflicts.

---

## 2. Background & Pain Points

### 2.1 Why This Matters in the AI Coding Era
As AI Coding Agents dramatically reduce the cost of writing code, the engineering bottleneck shifts upstream to **design quality and risk discovery**. A missed concurrency hazard, data-migration trap, or architectural misstep is far more expensive to unwind than spending 5 minutes consulting a panel of top agents up front.

Single-agent / single-model workflows suffer from **cognitive inertia and blind spots**: each agent harness explores files differently and each model family exhibits distinct strengths and failure modes. Running multiple agents and models on the same problem—and cross-pollinating their best ideas—consistently yields stronger, safer designs.

### 2.2 Current Manual Workflow Friction
Today, senior engineers who practice multi-agent tech design face severe operational friction:
1. **Terminal sprawl**: Manually launching separate terminal windows for `agy`, `codex`, `claude code`, `opencode`, etc.—and often opening *multiple* instances of the same agent (e.g., `opencode`) just to test different models (`deepseek`, `kimi`, `glm`, `minimax`, etc.).
2. **Copy-paste repetition**: Pasting the same design prompt and context into every terminal window one by one.
3. **Painful follow-up iterations**: When refining constraints or asking follow-up questions (identical across agents or slightly tailored per agent), repeating the manual broadcast across windows.
4. **High cognitive load during synthesis**: Manually reading, diffing, and merging several multi-thousand-word Markdown proposals—or manually copying all outputs into a Leader LLM to summarize and iterate further.

---

## 3. Target Users & Core Scenarios

### 3.1 Target Personas
- **Staff / Senior Software Engineers & Tech Leads** who regularly author RFCs, system designs, migration plans, or high-risk refactoring blueprints.
- **Power users of CLI Coding Agents** who already have local subscriptions/credentials configured across multiple tools (Claude Code, Codex CLI, Agy, OpenCode, etc.) and want to leverage them together without paying for redundant API wrappers.

### 3.2 Primary Use Cases
1. **Complex Tech Design / RFC**: Designing new subsystems, distributed workflows, storage schemas, API contracts, or state machines grounded in an existing repository.
2. **High-Risk Refactoring & Migration Planning**: Evaluating rollout order, backward compatibility, rollback strategies, and hidden couplings across a real codebase.
3. **Hard Root-Cause & Architecture Trade-off Analysis**: Investigating subtle bugs or comparing competing technical options where single-model confirmation bias is dangerous.

---

## 4. Product Goals & Non-Goals

### 4.1 Goals
- **One-stop local orchestration**: Select a local workspace and multiple `(Agent, Model)` pairs—including multiple instances of the same Agent with different Models—from a single local web UI.
- **Zero-risk codebase inspection**: Guarantee **read-only safety isolation** so parallel Coding Agents can freely read files and analyze the codebase without ever mutating the working tree or running destructive commands.
- **Effortless multi-turn deliberation**: Support broadcast follow-ups, targeted per-agent follow-ups, and multi-round context retention.
- **High-signal synthesis & Design Diff**: Use single or multiple Leader LLMs (via structured judging prompts) to automatically surface **consensus, divergences/diffs, unique risk catches, and a cross-pollinated proposal**.
- **Clean handoff**: Export the finalized Tech Design (e.g., `design.md`) to disk or clipboard so the engineer can feed it straight into their preferred execution agent.

### 4.2 Explicit Non-Goals (Out of Scope)
- **No code generation/patching onto the repo**: Agents do not edit project files or commit code.
- **No multi-agent Git merge/conflict resolution**: Deliberately avoided by stopping at Tech Design sign-off.
- **No hosted multi-tenant cloud SaaS**: Local-first tool running on the developer's machine (`localhost`), reusing existing local CLI tools and auth.
- **No replacement for daily quick chat/autocomplete**: Optimized for deliberate, high-leverage design sessions rather than one-line Q&A.

---

## 5. End-to-End User Workflow

```mermaid
flowchart LR
    A["1. Select Workspace<br/>& Council Members<br/>(Agent + Model)"] --> B["2. Submit Design<br/>Prompt & Context"]
    B --> C["3. Parallel Read-Only<br/>Exploration & Responses"]
    C --> D{"4. Need<br/>Follow-up?"}
    D -- "Broadcast / Targeted" --> C
    D -- "Ready to Synthesize" --> E["5. Select Leader LLM(s)<br/>& Run Cross-Review<br/>(Consensus + Diff + Risks)"]
    E --> F["6. Human Review &<br/>Iterate with Leader"]
    F --> G["7. Finalize & Export<br/>design.md (Done)"]
```

---

## 6. Detailed Functional Requirements

### 6.1 Workspace & Council Roster Management
- **Local Workspace Binding**:
  - Pick any local project folder (or launch the CLI inside a repo directory, e.g., `spec-council .`, which opens `http://localhost:3000` bound to `cwd`).
  - Display workspace metadata (repo path, current Git branch, dirty/clean status warning).
- **Agent & Model Discovery**:
  - Auto-detect locally installed Coding Agent CLIs (`claude`, `codex`, `agy`, `opencode`, etc.) and report health/availability status.
  - Allow configuring custom CLI commands/profiles and model lists per agent.
- **Flexible Council Member Selection (`Agent × Model` Matrix)**:
  - Users can select any combination of `(Agent, Model)` pairs for a session.
  - **Multi-instance same-agent support**: Explicitly allow selecting the same Agent multiple times with different models in one council (e.g., `opencode (deepseek-r1)`, `opencode (kimi-k2)`, `opencode (glm-4.x)`, `opencode (minimax)` alongside `claude-code (claude-opus)` and `codex (gpt-5)`).
  - Support saving reusable **Council Presets** (e.g., *"Full Frontier Panel"*, *"Fast Sanity Check"*, *"OpenCode Chinese Model Shootout"*).

### 6.2 Prompting & Parallel Execution
- **Design Prompt Composer**:
  - Rich Markdown input for the problem statement, requirements, constraints, and non-goals.
  - Optional **context helpers**: reference specific file/folder paths (`@path/to/file`) or choose a built-in prompt structure template (e.g., *Tech Design / RFC*, *Architecture Trade-off*, *Migration Plan*, *Risk Audit*) to encourage comparable, structured outputs across agents.
- **Parallel Dispatch & Live Observability**:
  - Dispatch the prompt concurrently to all selected council members (with configurable max concurrency).
  - Real-time streaming status per member via SSE/WebSocket:
    - Lifecycle state: `Queued` → `Exploring Codebase` → `Drafting` → `Completed` / `Failed` / `Cancelled` / `Timed Out`.
    - Live activity feed (collapsed by default, expandable): files read, search commands executed, thinking/tool progress so the user knows an agent working for 3 minutes is active rather than hung.
    - Elapsed time and (when exposed by the CLI) token usage / cost.
  - **Independent resilience**: One agent failing, timing out, or being cancelled by the user must never block or discard results from other agents. Support one-click **Retry** for a failed member.

### 6.3 Response Comparison & Multi-Round Follow-ups
- **Flexible Reading Views**:
  - **Split / Multi-Column View**: Compare 2–4 agent responses side-by-side with synchronized or independent scrolling.
  - **Tab / Focus View**: Read one long proposal comfortably with quick member switching.
  - **Metadata badges**: Agent name, model name, latency, status, and files inspected.
- **Three Follow-up Modes** (preserving each member's multi-turn session context):
  1. **Broadcast Follow-up**: Send the exact same follow-up question or newly added constraint to all (or a checked subset of) council members.
  2. **Targeted / Customized Follow-up**: Send a tailored follow-up to one specific member (or edit the prompt per member before dispatching) to drill deeper into a specific sub-topic.
  3. **Cross-Pollination / Challenge Follow-up *(P1)***: Select a snippet/argument from Member A and forward it to Member B (or all others) asking them to critique, validate, or incorporate it.

### 6.4 Leader LLM Evaluation, Design Diff & Multi-Leader Cross-Review
This is the core value-multiplying stage of the tool.

- **Single or Multi-Leader Selection**:
  - Users can select **one Leader** or **multiple Leaders** (e.g., the strongest frontier model from each model family: Claude Opus + GPT-5 + Gemini Pro).
  - Leaders can be invoked either through a configured Coding Agent (if codebase verification during judging is desired, still read-only) or a fast direct model/CLI call over the collected proposals.
- **Structured Judge & Diff Prompting**:
  - The Leader prompt explicitly instructs the judge to analyze all member responses (and the original question + follow-up rounds) and output structured sections:
    1. **Executive Verdict & Recommended Direction**
    2. **Consensus Points (共识点)**: Where all or most proposals agree.
    3. **Key Divergences / Design Diff (核心分歧与方案异同)**: Side-by-side comparison matrix and explanation of *why* proposals differ (architecture choice, complexity, scalability, data model, failure modes, trade-offs).
    4. **Unique Blind Spots & Risks Surfaced (独有风险与盲点)**: Important edge cases, security/concurrency issues, or codebase constraints caught by only one or a minority of agents.
    5. **Cross-Pollinated Synthesis (融合推荐方案)**: A concrete merged design taking the strongest elements from each proposal, explicitly citing which ideas were adopted or rejected and why.
  - Users can view and customize the Leader Judge Prompt before running.
- **Blind / Anonymized Review Toggle *(Recommended Default: ON)***:
  - When sending member proposals to Leader LLM(s), replace agent/model identifiers with neutral labels (`Proposal A`, `Proposal B`, `Proposal C`, randomized order) to prevent model self-preference or brand bias.
  - In the UI, the human can see the mapping (`Proposal A → Claude Code / Opus`) and inspect original sources directly.
- **Multi-Leader Cross-Review**:
  - When multiple Leaders are selected, each Leader independently produces its own structured evaluation & Design Diff.
  - UI displays Leaders' verdicts side-by-side so the human can immediately see whether the top judges agree—or run an optional final meta-summary / continue chatting interactively with any chosen Leader to refine the final design.

### 6.5 Human Decision, Iteration & Artifact Export
- **Interactive Leader Chat**: After reviewing the Leader synthesis, the engineer can continue a focused multi-turn conversation with the chosen Leader (e.g., *"Drop option B's Redis layer, keep proposal C's state machine, and rewrite the API contract section"*) until the design is solid.
- **Finalize & Export**:
  - One-click **Export `design.md`** (save directly to a user-chosen path in the workspace or copy Markdown to clipboard).
  - Optional export toggles:
    - Clean Tech Design only
    - Tech Design + Key Decision Log (ADR / Trade-off Rationale from the council diff)
    - Full Session Archive (including raw member proposals & Leader reviews)
- **Session History**:
  - Persist all council sessions locally (SQLite / local JSON) indexed by workspace, allowing the engineer to revisit past designs, inspect historical diffs, or reopen a session for further discussion.

---

## 7. Security & Read-Only Isolation Architecture (Critical Requirement)

Because Spec Council invokes full-featured **Coding Agents** capable of editing files and executing arbitrary shell commands, **preventing accidental workspace mutation is a P0 requirement**.

### 7.1 Defense-in-Depth Read-Only Isolation Strategy
Spec Council enforces read-only safety across **three layers**:

| Layer | Mechanism | Purpose |
| :--- | :--- | :--- |
| **Layer 1: Agent-Native Read-Only Mode** | Configure each CLI Adapter with strict non-interactive read-only flags / permission policies (e.g., disabling `Write`, `Edit`, `MultiEdit`, and restricting `Bash` to read-only inspection or sandboxed read-only modes). Never allow interactive permission prompts to hang background workers. | Primary enforcement; keeps agents fast and avoids wasted write attempts. |
| **Layer 2: Workspace / OS Isolation** | Optional (default-enabled for Git repos) **detached read-only execution context**: either run agents against a temporary isolated `git worktree` / read-only copy or OS-level read-only sandbox (e.g., macOS `sandbox-exec` / Linux bubblewrap denying writes to the repo path). | Hard guarantee against misbehaving agents or CLI adapter bugs bypassing Layer 1. |
| **Layer 3: System Prompt + Integrity Guard** | Inject a mandatory read-only design preamble into every agent prompt; snapshot `git status` / file hashes before and after execution. If any unexpected modification is ever detected in non-worktree mode, immediately surface a high-visibility warning and offer diff/revert. | Behavioral alignment + observable safety verification. |

### 7.2 Credential & Privacy Principles
- **100% Local Execution**: Source code never leaves the user's machine except through the user's own already-authorized local CLI agents / configured API endpoints.
- **Zero Credential Duplication**: Reuse existing CLI logins (`claude`, `codex`, `agy`, `opencode`) wherever possible; no cloud account or telemetry required.

---

## 8. Technical Architecture Overview (High-Level)

```mermaid
flowchart TD
    UI["Local Web UI (localhost:3000)<br/>Council Setup | Streaming Diff View | Leader Review | Export"]
    API["Local Backend Server (Node.js / TypeScript)<br/>REST + SSE Streaming | Session Store (SQLite)"]
    ORCH["Council Orchestrator<br/>Parallel Dispatch | Turn Manager | Blind Anonymizer | Read-Only Guard"]
    
    subgraph Adapters["Pluggable Agent Adapter Layer"]
        A1["Claude Code Adapter<br/>(headless stream-json + read-only)"]
        A2["Codex CLI Adapter<br/>(exec --json + read-only sandbox)"]
        A3["OpenCode Adapter<br/>(multi-model CLI / server)"]
        A4["Agy Adapter<br/>(CLI / ACP adapter)"]
        A5["Direct API Adapter (Optional)<br/>(OpenAI-compatible / Anthropic / Gemini)"]
    end

    FS["Local Repo / Isolated Read-Only Worktree"]

    UI <--> API
    API <--> ORCH
    ORCH --> Adapters
    Adapters -. "Read-Only Access" .-> FS
```

### Key Adapter Interface Requirements
Every Agent Adapter implements a unified contract:
- `detect()`: Check CLI installation, version, and supported capabilities.
- `listModels()`: Return available or user-configured models for this agent.
- `startSession(workspacePath, model, readOnlyPolicy, prompt)` → Async stream of typed events (`status`, `tool_use`, `thinking`, `text_delta`, `usage`, `done`, `error`) + opaque `sessionId`.
- `continueSession(sessionId, prompt)` → Multi-turn follow-up preserving context (falling back to transcript replay if a specific CLI lacks native session resume).
- `abort(runId)` → Clean process tree termination (SIGTERM → SIGKILL).

---

## 9. Non-Functional Requirements

- **Fast Startup**: Single command launch (`npx ...` or local binary) ready in < 3 seconds.
- **Concurrency & Stability**: Cleanly run 4–8 agent subprocesses in parallel without zombie processes on crash or browser tab refresh (backend owns process lifecycle; UI reconnects to live stream).
- **Graceful Handling of Long Runs**: Coding Agents may take 30 seconds to 10+ minutes on large repos; streaming logs, per-agent timers, and configurable timeouts prevent black-box waiting.
- **Portability**: First-class support for macOS and Linux (Windows/WSL2 as follow-up).
- **Extensibility**: Adding a new CLI agent should require implementing one isolated adapter module (~150–300 LoC) plus a JSON config schema.

---

## 10. Phased Roadmap

### Phase 1 — MVP (v0.1): Core Council Loop
- Local web server (`localhost:3000`) bound to a target repo directory.
- Support 3–4 core CLI Adapters (`claude`, `codex`, `opencode`, `agy`) with multi-instance `(Agent, Model)` selection.
- Strict read-only isolation (native CLI read-only flags + system prompt + optional git worktree isolation).
- Parallel prompt dispatch with real-time streaming progress & side-by-side Markdown viewer.
- Broadcast & targeted follow-up rounds.
- Single & Multi-Leader evaluation with structured **Consensus / Design Diff / Unique Risks / Synthesized Proposal** output (with anonymized review toggle).
- Interactive follow-up chat with Leader + one-click export to `design.md`.
- Local SQLite persistence for session history.

### Phase 2 — Enhanced Deliberation (v0.2)
- Cross-pollination / rebuttal button (send Member A's specific claim to Member B for critique).
- Reusable Council Presets & customizable Judge Prompt templates.
- Richer visual diff / comparison table parsing from Leader structured output (JSON + Markdown hybrid).
- File-coverage summary (see which repo files each agent actually read—spot superficial answers immediately!).
- Token/latency/cost summary dashboard per session.

### Phase 3 — Ecosystem & Open-Source Polish (v0.3)
- Plugin/config system for community CLI agents (Aider, Gemini CLI, Cursor CLI, Goose, custom shell adapters, MCP/ACP adapters).
- Direct API provider support (OpenRouter, Anthropic, OpenAI, DeepSeek, etc.) for pure-LLM Leaders or non-agent panelists.
- Shareable static HTML/Markdown council report export for team RFC reviews.

---

## 11. Key Risks & Mitigations

| Risk | Impact | Mitigation |
| :--- | :--- | :--- |
| **CLI interface churn** (agent flags / JSON stream formats change across versions) | Adapter breakage | Version detection per adapter, resilient parser with raw-output fallback, thin adapter abstraction, automated smoke tests. |
| **Agent hangs on interactive approval prompt** | Subprocess stuck indefinitely | Force non-interactive/auto-deny-write flags, detach stdin/PTY handling, heartbeat + idle timeout detection with manual Cancel/Retry. |
| **Context overflow for Leader LLM** (6 agents × 4,000 words = huge input) | Truncation or degraded judging quality | Enforce concise structured proposal guidelines; show input token estimate before calling Leader; support selective inclusion of specific proposals/rounds. |
| **Read-only bypass by a rogue tool call** | Unintended repo mutation | Layered isolation (native flags + isolated worktree/sandbox + post-run `git status` verification). |
| **High token cost & latency** | User hesitation to run big councils | Show elapsed time and token counts live; support "Fast Preset" vs "Deep Design Preset"; allow starting Leader review as soon as enough agents finish (don't block on one slow straggler). |

---

## 12. Success Criteria (MVP Validation)

The MVP is considered successful when a developer doing a real complex Tech Design can:
1. Replace 4–6 manual terminal windows with a single `localhost:3000` session from prompt to final `design.md`.
2. Run multiple Coding Agents simultaneously on a live Git repository with **zero unintended file modifications**.
3. Identify at least one meaningful architectural trade-off or hidden risk via the Leader **Design Diff** that a single agent missed, in less time than reading raw transcripts manually.

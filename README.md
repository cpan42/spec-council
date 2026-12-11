<div align="center">
  <img src="./docs/logo.svg" alt="Spec Council Logo" width="88" height="88" />
  <h1>Spec Council</h1>
  <p><strong>Local-First Multi-Agent Deliberation &amp; Blind Design Diff Workbench</strong></p>
  <p>
    Run <strong>Claude Code</strong>, <strong>Codex</strong>, <strong>OpenCode</strong>, <strong>Antigravity (<code>agy</code>)</strong>, <strong>Cursor (<code>cursor-agent</code>)</strong> &amp; <strong>Pi (<code>pi</code>)</strong> side-by-side in native read-only mode — zero extra API keys required.
  </p>

  <p>
    <a href="https://www.npmjs.com/package/spec-council"><img src="https://img.shields.io/npm/v/spec-council?style=flat-square&color=4f46e5" alt="npm version" /></a>
    <a href="./LICENSE"><img src="https://img.shields.io/badge/License-MIT-4f46e5?style=flat-square" alt="MIT License" /></a>
    <img src="https://img.shields.io/badge/Node-%3E%3D20-059669?style=flat-square&logo=node.js&logoColor=white" alt="Node >= 20" />
    <img src="https://img.shields.io/badge/API%20Keys-Zero%20Extra-0284c7?style=flat-square" alt="Zero Extra API Keys" />
    <img src="https://img.shields.io/badge/Isolation-Read--Only%20%2B%20Git%20Guard-10b981?style=flat-square" alt="Read-Only + Git Guard" />
    <img src="https://img.shields.io/badge/CLIs-Claude%20%C2%B7%20Codex%20%C2%B7%20OpenCode%20%C2%B7%20Agy%20%C2%B7%20Cursor%20%C2%B7%20Pi-6366f1?style=flat-square" alt="6 Supported CLIs" />
  </p>

  <p>
    <strong>English</strong> · <a href="./README.zh-CN.md">简体中文</a>
    &nbsp;&nbsp;|&nbsp;&nbsp;
    <a href="#use-cases">Use Cases</a> ·
    <a href="#how-it-works-under-the-hood">How It Works</a> ·
    <a href="#quick-start">Quick Start</a> ·
    <a href="./docs/DESIGN.md">Design &amp; Security</a>
  </p>
</div>

<p align="center">
  <img src="./docs/demo.gif" alt="Spec Council Walkthrough — Setup, Sidebar Folder Tree, Split Compare, Blind Leader Design Diff, Light/Dark Theme, and Export Bundle" width="100%" />
</p>

---

## Why Spec Council?

In the AI coding era, writing code is cheap — **catching architectural blind spots, hidden couplings, and concurrency/migration risks before writing code** is where engineering leverage lives.

Before starting a complex Tech Design, RFC, or risky refactor, many senior engineers manually open 4–6 terminals (`claude`, `codex`, `agy`, and multiple `opencode` sessions running DeepSeek / GLM / Kimi / MiniMax), paste the same prompt into every window, repeat follow-ups, and manually diff thousands of words of Markdown.

**Spec Council** replaces terminal sprawl with a focused, local-first web workbench (`http://localhost:3000`) that **stops cleanly at design & synthesis** — never modifying your code or creating Git merge conflicts.

```mermaid
%%{init: {'flowchart': {'rankSpacing': 22, 'padding': 8}}}%%
flowchart LR
    A["1. Repo &<br/>Roster"] --> B["2. Read-Only<br/>Explore"] --> C["3. Follow-up<br/>Rounds"] --> D["4. Blind<br/>Leader Diff"] --> E["5. Export<br/>design.md"]
```

---

## Use Cases

While built with complex **Tech Design / RFC** reviews in mind, Spec Council works anywhere you want **multiple models thinking independently, challenging each other's blind spots, and synthesizing one strong answer** — all powered by your existing local CLI subscriptions:

- **Tech Design, RFC & Architecture Reviews**: Point multiple coding agents at a real codebase in read-only mode to compare architecture options, hidden couplings, data models, and migration/rollback risks before writing code.
- **Topic & Competitor Deep Research**: Dispatch multiple agents in parallel to research an open-source ecosystem, framework comparison, or technical domain — cross-checking live sources and exposing single-model hallucinations or outdated knowledge.
- **Idea Brainstorming & Product Strategy**: Generate diverse, non-obvious product or engineering ideas across distinct model families (Claude, GPT, Gemini, Grok, DeepSeek, Kimi, GLM), then have a blind Leader cluster, critique, and prioritize the best directions.
- **Read-Only Code, Security & Performance Audits**: Run parallel read-only audits over sensitive modules or PR diffs to catch concurrency bugs, permission gaps, and edge cases that any single model misses.
- **General Multi-Model Q&A (Local ChatGPT-Style Workbench)**: Use Spec Council as a clean, local-first multi-model Q&A workspace — ask any question, attach reference documents (`Import File` or drag & drop), compare answers side-by-side, run follow-ups, and synthesize with a Leader without paying for extra API keys.

---

## How It Works (Under the Hood)

Spec Council is a thin, local-only orchestration server (**Node.js + Hono + React**) that talks directly to the **official, unmodified CLI binaries** already installed on your machine — **no OAuth token scraping, no reverse-engineered API proxies, and no cloud relay**:

1. **Official Headless / Streaming JSON Mode**: Each council member (and each Leader) is spawned directly via `child_process.spawn` (no shell interpolation) in its CLI's official non-interactive JSON-streaming mode:
   - `claude -p --output-format stream-json --include-partial-messages` (prompt piped over `stdin`)
   - `codex exec --json -` (prompt piped over `stdin`)
   - `opencode run --format json` (prompt piped over `stdin`)
   - `agy --input-format stream-json --output-format stream-json` (NDJSON prompt over `stdin`, avoiding OS `ARG_MAX` limits)
   - `cursor-agent -p --mode ask --output-format stream-json --stream-partial-output` (prompt piped over `stdin`)
   - `pi -p --mode json --tools read,grep,find,ls --no-mcp` (prompt piped over `stdin`)
2. **Normalized Event Stream & Clean Outputs**: Each thin adapter parses its CLI's native NDJSON stream into unified events (`tool_use`, `thinking`, `text_delta`, `servedModel`, `sessionId`), demotes pre-tool narration (e.g. *"Let me read file X..."*) into the collapsible activity log so the final Markdown stays clean, and fans updates out to the browser via **SSE**.
3. **Native Multi-Turn Session Resume**: After Round 1, Spec Council binds each CLI's native session/thread/conversation ID (`--resume`, `exec resume`, `-s`, `-r`) so broadcast follow-ups, targeted follow-ups, and Leader refinements keep full codebase context without re-explaining everything.
4. **Defense-in-Depth Read-Only Safety**: Every CLI runs with its native read-only / plan flags plus external MCP disabled by default (`--strict-mcp-config`, `mcp_servers={}`), backed by pre/post `git status` + `git diff HEAD` snapshots on both member rounds and Leader turns. All subprocesses are owned by the local backend (surviving browser refreshes) and saved as atomic JSON files in `~/.spec-council/sessions/`.

---

## Core Features

- **Zero Extra API Keys**: Reuses your already-authenticated local CLI subscriptions (`claude`, `codex`, `opencode`, `agy`, `cursor-agent`, `pi`).
- **Multi-Instance `Agent × Model` Matrix**: Mix multiple CLIs — and spawn **multiple instances of the same CLI with different models** in one council (e.g., 3× `opencode` running DeepSeek, GLM, and Kimi, or multiple `cursor-agent` / `pi` instances across Claude / GPT / Gemini / Grok / DeepSeek). Dynamic model discovery works out of the box for `opencode`, `agy`, `cursor-agent`, and `pi`.
- **Native Read-Only Safety + Git Cleanliness Guard**: Every member and Leader runs with strict read-only flags, external MCP isolation by default, and pre/post `git status` + `git diff HEAD` verification.
- **Broadcast & Targeted Multi-Round Follow-ups**: Preserve each CLI's native session context (`--resume`, `exec resume`, `-s`, `-r`) to broadcast new constraints to everyone or drill down with a single member.
- **Single or Multi-Leader Blind Review & Design Diff**:
  - Shuffles and anonymizes proposals (`Proposal A / B / C`) to eliminate provider/self-preference bias.
  - Multiple Leaders share the exact same blind mapping so you can compare top judges side-by-side.
  - Structured 6-section verdict: **Executive Verdict · Consensus · Design Diff Matrix & Unresolved Dissent · Unique Blind Spots & Kill Criteria · Synthesized Recommended Design · Human Decision Questions**.
  - Degraded/partial response guard prevents failed or cancelled drafts from silently polluting consensus.
- **Served-Model Verification**: Displays the actual model returned by the CLI runtime and warns if silent model fallback occurs.
- **Rich Prompt Composer with File Import, `⌘V` Screenshot Paste & Templates**: Expandable full-screen editor, built-in templates, drag-and-drop / `Import File` collapsed document chips, and native clipboard screenshot paste (`⌘V`) forwarded to all 6 CLI adapters (`-i`, `-f`, `@file`, `--add-dir`) with lightbox thumbnail previews.
- **Clean Multi-File Export & Local Persistence**:
  - Exports into a dedicated timestamped folder (`spec-council/YYYYMMDD-HHmmss/`) containing a clean `design.md` (with optional ADR Decision Record) plus one standalone Markdown file per member under `proposals/`.
  - All sessions persist locally in `~/.spec-council/sessions/` with distinct bookmarkable URLs (`/sessions/<id>/rounds`, `/sessions/<id>/leader`).

---

## How It Compares

| Tool / Category | Local CLI Subscriptions (Zero Extra API Keys) | Real Repo Exploration (Read-Only) | Local Web Workbench (Split / Follow-ups) | Same CLI × Multi-Model Matrix | Blind Multi-Leader Design Diff | Stops at Design (No Code Edits) |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| **Spec Council** | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| [`karpathy/llm-council`](https://github.com/karpathy/llm-council) | ❌ (OpenRouter API) | ❌ (stateless text) | ✅ | N/A | ⚠️ (single Chairman) | ✅ |
| [`hex/claude-council`](https://github.com/hex/claude-council) | ✅ | ⚠️ (isolated empty `$TMPDIR` + injected context) | ❌ (Claude plugin) | ⚠️ | ❌ (single synthesis) | ✅ |
| Terminal Skill / MCP councils (`0xNyk`, `pal-mcp-server`, etc.) | ⚠️ | ✅ | ❌ (single terminal stream) | ⚠️ | ❌ | ✅ |
| Coding execution workbenches (`vibe-kanban`, `claude-squad`, `LoopTroop`) | ✅ | ❌ (edits code in worktrees) | ✅ | ⚠️ | ❌ | ❌ (downstream coding) |

> Spec Council is **upstream and complementary** to parallel coding workbenches like `vibe-kanban`: lock in a battle-tested `design.md` with Spec Council first, then hand it to your execution agent.

---

## Quick Start

### Prerequisites
- **Node.js** `>= 20`
- At least one locally installed & logged-in CLI Coding Agent:
  - [`claude`](https://docs.anthropic.com/en/docs/claude-code) (Claude Code)
  - [`codex`](https://github.com/openai/codex) (OpenAI Codex CLI)
  - [`opencode`](https://opencode.ai/) (OpenCode — dynamic models via `opencode models`)
  - [`agy`](https://antigravity.google/) (Google Antigravity CLI — dynamic models via `agy models`)
  - [`cursor-agent`](https://cursor.com/cli) (Cursor CLI — dynamic models via `cursor-agent models`)
  - [`pi`](https://pi.dev/) (Pi Coding Agent — dynamic models via `pi --list-models`)

### Option 1: Run via `npx` or Global Install (Recommended)

```bash
# Launch the local workbench (opens http://localhost:3000)
# Pick any local repo/folder inside the UI, or leave it empty for General Mode
npx spec-council

# Optional: install globally for faster repeated launches
npm install -g spec-council
spec-council
```

### Option 2: Run from Source

```bash
git clone https://github.com/cpan42/spec-council.git
cd spec-council
pnpm install
pnpm run build

# Launch the local workbench (opens http://localhost:3000)
node dist/cli.js
```

### Development Mode (Hot Reload)

```bash
pnpm run dev
# Backend API on http://localhost:3001 · Vite Web UI on http://localhost:5173
```

---

## CLI Options & Environment Variables

```text
spec-council [default-dir] [options]

Arguments:
  default-dir            Optional starting folder for the UI's "Browse…" picker (default: cwd)

Options:
  -p, --port <number>    Port to listen on (default: 3000; auto-increments if busy)
  --no-open              Do not open browser automatically
  --data-dir <path>      Override session storage directory (default: ~/.spec-council)
  -h, --help             Show help
```

| Environment Variable | Default | Purpose |
| :--- | :--- | :--- |
| `PORT` | `3000` | Default HTTP server port |
| `SPEC_COUNCIL_HOME` | `~/.spec-council` | Directory where atomic JSON session files are persisted |
| `SPEC_COUNCIL_ALLOW_MCP` | `0` | External MCP servers are disabled by default for Claude/Codex for faster, cleaner read-only runs; set to `1` to allow them |

---

## Supported CLI Adapters & Read-Only Guarantees

| Agent | Native Read-Only Enforcement | Model Discovery | Multi-Turn Resume |
| :--- | :--- | :--- | :--- |
| **Claude Code** (`claude`) | `--permission-mode dontAsk --strict-mcp-config` + read-only allowlist (`Read`, `Grep`, `Glob`, `LS`, `WebSearch`, `WebFetch`, read-only `git`) + explicit deny (`Edit`, `Write`, `MultiEdit`, `NotebookEdit`) | Presets (`default`, `opus`, `sonnet`, `haiku`) + custom | `--resume <session_id>` |
| **Codex CLI** (`codex`) | `-s read-only` OS sandbox + `approval_policy="never"` + `mcp_servers={}` | Reads `~/.codex/config.toml` + presets + custom | `codex exec resume <thread_id>` |
| **OpenCode** (`opencode`) | `--agent plan` (built-in ruleset denies `edit:*`) | Dynamic via `opencode models` | `-s <session_id>` |
| **Antigravity** (`agy`) | `--mode plan --sandbox --input-format stream-json` (stdin NDJSON; blocks workspace writes & shell commands) | Dynamic via `agy models` | `-r <conversation_id>` |
| **Cursor** (`cursor-agent`) | `--mode ask --sandbox enabled` (strict read-only exploration, blocks file writes & external MCP auto-approval) | Dynamic via `cursor-agent models` | `--resume <session_id>` |
| **Pi** (`pi`) | `--tools read,grep,find,ls --no-mcp` (strict read-only tool allowlist; `write`/`edit`/`bash` disabled) | Dynamic via `pi --list-models` | `--session <session_id>` |

In addition, **both** member rounds and Leader turns run `git status --porcelain` + `git diff HEAD` snapshots before and after execution, surfacing a live `Workspace untouched` / `Changed` guard badge directly in the UI.

---

## Export Bundle Structure

Clicking **Export design.md** writes a clean, self-contained folder (default: `spec-council/YYYYMMDD-HHmmss/`):

```text
spec-council/20261211-180321/
├── design.md                                   # Finalized Leader synthesis + optional ADR + links to raw proposals
└── proposals/                                  # Standalone Markdown file per participating member
    ├── proposal-a-codex-default.md
    ├── proposal-b-opencode-zhipuai-glm-5-3.md
    ├── proposal-c-agy-gemini-4-neon-xhigh.md
    └── proposal-d-claude-default.md
```

---

## Documentation & Development

- **Architecture, Security & Design Invariants**: [docs/DESIGN.md](./docs/DESIGN.md)
- **Product Requirements Document**: [docs/PRD.md](./docs/PRD.md) · [简体中文](./docs/PRD.zh-CN.md)
- **v0.1 MVP Architecture**: [docs/MVP_DESIGN.md](./docs/MVP_DESIGN.md)

```bash
pnpm run typecheck
pnpm test
pnpm run build
```

## License

[MIT](./LICENSE)

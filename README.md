# Spec Council

> Local-first multi-coding-agent deliberation & **Design Diff** platform for complex Tech Design & Specs — **zero extra API keys required**.  
> 面向复杂 Tech Design 的本地多 Coding Agent 并行评审与方案异同（Design Diff）平台 — **直接复用本地 CLI 订阅，无需额外配置 API Key**。

---

## Why Spec Council?

In the AI coding era, writing code is cheap — **catching architectural blind spots, hidden couplings, and concurrency/migration risks before writing code** is where leverage lives.

Generic multi-LLM chat wrappers (`karpathy/llm-council`, OpenRouter chat, etc.) only send stateless text prompts to cloud APIs and cannot inspect your real repository. Meanwhile, MCP/CLI bridges squeeze everything into one terminal stream where a single agent paraphrases others.

**Spec Council** fills the gap:
- **Zero Extra API Keys**: Reuses your already-authenticated local CLI Coding Agents (`claude`, `codex`, `opencode`, `agy`).
- **Multi-Instance `Agent × Model` Roster**: Combine multiple CLIs — and add the **same agent multiple times with different models** (e.g., multiple `opencode` instances running DeepSeek, Kimi, GLM, MiniMax alongside Claude Code, Codex, and Agy).
- **Strict Read-Only Isolation**: Every CLI runs in native read-only / plan mode (`dontAsk` allow/deny list, `-s read-only`, `--agent plan`, `--mode plan --sandbox`) plus a `git status` / `git diff` cleanliness guard before and after every round.
- **Broadcast & Targeted Multi-Round Follow-ups**: Send follow-ups to all members or a single member while preserving each CLI's native session resume (`--resume`, `exec resume`, `-s`, `-r`).
- **Single or Multi-Leader Blind Review & Design Diff**: Anonymize proposals (`Proposal A / B / C` in shuffled order) and have one or more Leader LLMs extract **Consensus, Key Divergences / Comparison Table, Unique Risks Caught, and a Synthesized Recommended Design** — then keep iterating with your chosen Leader until ready.
- **Clean Exit Boundary**: Export the finalized `design.md` (with optional ADR Decision Record & raw transcript) straight to your workspace. Spec Council intentionally stops at Tech Design sign-off and never edits repo code.

---

## Quick Start

### Prerequisites
- **Node.js** `>= 20` and **pnpm**
- At least one locally installed & logged-in CLI Coding Agent:
  - [`claude`](https://docs.anthropic.com/en/docs/claude-code) (Claude Code)
  - [`codex`](https://github.com/openai/codex) (OpenAI Codex CLI)
  - [`opencode`](https://opencode.ai/) (OpenCode — dynamic model discovery via `opencode models`)
  - [`agy`](https://antigravity.google/) (Antigravity CLI — dynamic model discovery via `agy models`)

### Install & Run

```bash
git clone https://github.com/cpan42/spec-council.git
cd spec-council
pnpm install
pnpm run build

# Launch against any local repository (opens http://localhost:3000)
node dist/cli.js /path/to/your/repo
```

### Development Mode

```bash
# Starts backend (port 3001) + Vite frontend (port 5173) with hot reload
pnpm run dev
```

### CLI Options

```text
spec-council [workspace-dir] [options]

Options:
  -p, --port <number>    Port to listen on (default: 3000; auto-increments if busy)
  --no-open              Do not open browser automatically
  --data-dir <path>      Override session storage directory (default: ~/.spec-council)
  -h, --help             Show help
```

---

## Supported Local CLI Adapters & Read-Only Guarantees

| Agent | Native Read-Only Enforcement | Model Discovery | Multi-Turn Resume |
| :--- | :--- | :--- | :--- |
| **Claude Code** (`claude`) | `--permission-mode dontAsk` + read-only allowlist + deny `Edit/Write/MultiEdit/NotebookEdit` | Presets (`default`, `opus`, `sonnet`, `haiku`) + custom | `--resume <session_id>` |
| **Codex CLI** (`codex`) | `-s read-only` OS sandbox + `approval_policy="never"` | Reads `~/.codex/config.toml` + presets + custom | `codex exec resume <thread_id>` |
| **OpenCode** (`opencode`) | `--agent plan` (built-in ruleset denies `edit:*`) | Dynamic via `opencode models` | `-s <session_id>` |
| **Antigravity** (`agy`) | `--mode plan --sandbox` (blocks workspace writes & shell commands) | Dynamic via `agy models` | `-r <conversation_id>` |

In addition, every round runs `git status` + `git diff HEAD` snapshots before and after execution and flags any unexpected working-tree mutation directly in the UI.

---

## Documentation

- **Product Requirements Document (English)**: [docs/PRD.md](./docs/PRD.md)
- **产品需求文档（简体中文）**: [docs/PRD.zh-CN.md](./docs/PRD.zh-CN.md)
- **v0.1 MVP Technical Design**: [docs/MVP_DESIGN.md](./docs/MVP_DESIGN.md)

---

## Verification & Testing

```bash
pnpm run typecheck
pnpm test
pnpm run build
```

## License

MIT

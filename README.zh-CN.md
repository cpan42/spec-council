# Spec Council

> [English](./README.md) | **简体中文**

**零额外 API Key，直接复用你本机已登录的 Claude Code、Codex、OpenCode 与 Antigravity (`agy`)，在真实代码库上以严格只读模式并行会诊，经匿名盲审产出结构化 Tech Design Diff。**

---

## 为什么做 Spec Council？

在 AI Coding 时代，写代码越来越便宜，**真正昂贵的是动工前遗漏的架构盲点、隐藏耦合以及并发/迁移隐患**。

做复杂 Tech Design、RFC 或高风险重构时，很多资深工程师不得不手开 4~6 个终端（`claude`、`codex`、`agy`，以及多开几个 `opencode` 分别跑 DeepSeek / GLM / Kimi / MiniMax），把同一段问题反复复制粘贴，追问时逐个窗口再操作一遍，最后对着几万字 Markdown 人工肉眼对比汇总。

**Spec Council** 把这套工作流收拢进一个极简的本地 Web 工作台（`http://localhost:3000`），并**明确止步于 Tech Design 定稿导出 `design.md`**——绝不修改你的业务代码，也不卷入多 Agent 写代码合并冲突。

```mermaid
flowchart LR
    A["1. 选择本地仓库<br/>与 Agent × Model 阵容"] --> B["2. 多 Agent 并行<br/>只读探索真实代码库"]
    B --> C["3. 广播或定向<br/>多轮会话续接追问"]
    C --> D["4. 单/多 Leader<br/>匿名盲审 Design Diff"]
    D --> E["5. 迭代定稿并导出<br/>design.md + proposals/"]
```

---

## 核心特性

- **零额外 API Key**：直接调用本地已授权的 CLI 订阅（`claude`、`codex`、`opencode`、`agy`），无需再配一套 OpenRouter 或厂商 Key。
- **同 Agent 多开不同 Model（`Agent × Model` 矩阵）**：支持自由混搭多款 CLI，也支持在同一评议会中多次添加同一个 CLI 搭配不同模型（例如多开 `opencode` 同时横评 DeepSeek、GLM、Kimi、MiniMax，再叠加 Claude Code、Codex 与 Agy）。`opencode` 和 `agy` 原生动态拉取全部可用模型列表。
- **原生只读隔离 + 全链路 Git 洁净度守卫**：所有参会成员和 Leader 均强制运行在只读/Plan 模式，默认隔离外部 MCP Server，并在每轮成员与 Leader 执行前后自动比对 `git status` / `git diff HEAD`。
- **广播 & 定向多轮追问**：复用各 CLI 原生 Session Resume（`--resume`、`exec resume`、`-s`、`-r`），支持群发新约束或只点名某一位成员深挖细节。
- **单 / 多 Leader 匿名盲审与结构化 Design Diff**：
  - 自动打乱顺序并匿名化为 `Proposal A / B / C`，消除模型自我偏袒与品牌偏见；
  - 选择多个 Leader 时共享同一份匿名映射，方便并排对比顶级评委的裁决差异；
  - 6 段结构化评判契约：**核心结论 · 共识点 · 方案异同对比矩阵与未决分歧 · 独有风险/盲点与否决条件（Kill Criteria）· 融合推荐方案 · 待人类拍板清单（Human Decision Questions）**；
  - 残缺/报错提案默认隔离，显式勾选纳入时自动注入 `[DEGRADED / PARTIAL]` 警示，杜绝将缺席误读为共识。
- **实际服务模型（`servedModel`）核验**：自动透出 `default` 解析后的真实模型名，若 CLI 发生静默模型替换则卡片自动黄标预警。
- **清爽的多文件文件夹导出 + 本地持久化**：
  - 一键导出到独立时间戳目录（`spec-council/YYYYMMDD-HHmmss/`），主文件 `design.md` 保持精炼（含可选 ADR 决策记录），每位成员的原始方案单独落在 `proposals/*.md` 并通过相对链接关联；
  - 所有会话以原子 JSON 持久化在 `~/.spec-council/sessions/`，每个会话与视图拥有独立 URL（`/sessions/<id>/rounds`、`/sessions/<id>/leader`），支持刷新不丢状态与 `⌘ + 点击` 多标签并行打开。

---

## 与同类工具对比

| 工具 / 类别 | 复用本地 CLI 订阅（零额外 Key） | 真实仓库只读自由探索 | 独立本地 Web 对比台 | 同 CLI 多开不同模型 | 多 Leader 匿名 Design Diff | 止步于设计定稿 |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| **Spec Council** | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| [`karpathy/llm-council`](https://github.com/karpathy/llm-council) | ❌（OpenRouter API） | ❌（纯文本无仓库上下文） | ✅ | N/A | ⚠️（单 Chairman） | ✅ |
| [`hex/claude-council`](https://github.com/hex/claude-council) | ✅ | ⚠️（隔离在空 `$TMPDIR` 靠注入上下文） | ❌（Claude 插件） | ⚠️ | ❌（单综合） | ✅ |
| 终端 Skill / MCP 评议插件（`0xNyk`、`pal-mcp-server` 等） | ⚠️ | ✅ | ❌（单终端对话流） | ⚠️ | ❌ | ✅ |
| 并行写码工作台（`vibe-kanban`、`claude-squad`、`LoopTroop`） | ✅ | ❌（直接改代码/提 PR） | ✅ | ⚠️ | ❌ | ❌（下游编码交付） |

> Spec Council 与 `vibe-kanban` 等并行写码编排器是**上下游互补关系**：先用 Spec Council 敲定低盲点的 `design.md`，再交给下游执行 Agent 写代码。

---

## 快速开始

### 环境要求
- **Node.js** `>= 20`
- 本机至少安装并登录了以下 CLI Coding Agent 之一：
  - [`claude`](https://docs.anthropic.com/en/docs/claude-code)（Claude Code）
  - [`codex`](https://github.com/openai/codex)（OpenAI Codex CLI）
  - [`opencode`](https://opencode.ai/)（OpenCode，通过 `opencode models` 动态拉取模型）
  - [`agy`](https://antigravity.google/)（Google Antigravity CLI，通过 `agy models` 动态拉取模型）

### 方式一：源码运行

```bash
git clone https://github.com/cpan42/spec-council.git
cd spec-council
pnpm install
pnpm run build

# 绑定任意本地仓库启动（自动打开 http://localhost:3000）
node dist/cli.js /path/to/your/repo
```

### 方式二：`npx` 一键启动*（发布到 npm 后可用）*

```bash
npx spec-council /path/to/your/repo
```

### 开发模式（热更新）

```bash
pnpm run dev
# 后端 API: http://localhost:3001 · Vite 前端: http://localhost:5173
```

---

## CLI 参数与环境变量

```text
spec-council [workspace-dir] [options]

Options:
  -p, --port <number>    监听端口（默认 3000，被占用时自动递增）
  --no-open              不自动打开浏览器
  --data-dir <path>      自定义会话持久化目录（默认 ~/.spec-council）
  -h, --help             查看帮助
```

| 环境变量 | 默认值 | 说明 |
| :--- | :--- | :--- |
| `PORT` | `3000` | 默认监听端口 |
| `SPEC_COUNCIL_HOME` | `~/.spec-council` | 会话 JSON 文件的本地存储目录 |
| `SPEC_COUNCIL_ALLOW_MCP` | `0` | 默认禁用 Claude/Codex 的外部 MCP Server 以加快只读并发启动；设为 `1` 可放开 |

---

## 导出目录结构示例

点击 **Export design.md** 后默认导出至独立时间戳目录（`spec-council/YYYYMMDD-HHmmss/`）：

```text
spec-council/20261211-180321/
├── design.md                                   # 最终 Leader 综合方案 + 可选 ADR 决策记录 + 原始方案索引链接
└── proposals/                                  # 每位参会成员各占一份独立 Markdown 文件
    ├── proposal-a-codex-default.md
    ├── proposal-b-opencode-zhipuai-glm-5-3.md
    ├── proposal-c-agy-gemini-4-neon-xhigh.md
    └── proposal-d-claude-default.md
```

---

## 文档与测试

- **产品需求文档**：[docs/PRD.zh-CN.md](./docs/PRD.zh-CN.md) · [English](./docs/PRD.md)
- **v0.1 MVP 架构设计**：[docs/MVP_DESIGN.md](./docs/MVP_DESIGN.md)

```bash
pnpm run typecheck
pnpm test
pnpm run build
```

## License

[MIT](./LICENSE)

<div align="center">
  <img src="./docs/logo.svg" alt="Spec Council Logo" width="88" height="88" />
  <h1>Spec Council</h1>
  <p><strong>本地优先的多 Agent 并行会诊与匿名 Design Diff 工作台</strong></p>
  <p>
    零额外 API Key，直接复用本机已登录的 <strong>Claude Code</strong>、<strong>Codex</strong>、<strong>OpenCode</strong>、<strong>Antigravity (<code>agy</code>)</strong>、<strong>Cursor (<code>cursor-agent</code>)</strong> 与 <strong>Pi (<code>pi</code>)</strong>，在真实代码库或独立研究模式中并行评审与交叉盲审。
  </p>

  <p>
    <a href="https://www.npmjs.com/package/spec-council"><img src="https://img.shields.io/npm/v/spec-council?style=flat-square&color=4f46e5" alt="npm version" /></a>
    <a href="./LICENSE"><img src="https://img.shields.io/badge/License-MIT-4f46e5?style=flat-square" alt="MIT License" /></a>
    <img src="https://img.shields.io/badge/Node-%3E%3D20-059669?style=flat-square&logo=node.js&logoColor=white" alt="Node >= 20" />
    <img src="https://img.shields.io/badge/API%20Key-%E9%9B%B6%E9%A2%9D%E5%A4%96%E9%85%8D%E7%BD%AE-0284c7?style=flat-square" alt="零额外 API Key" />
    <img src="https://img.shields.io/badge/%E5%AE%89%E5%85%A8%E9%9A%94%E7%A6%BB-%E5%8E%9F%E7%94%9F%E5%8F%AA%E8%AF%BB%20%2B%20Git%20Guard-10b981?style=flat-square" alt="原生只读 + Git Guard" />
    <img src="https://img.shields.io/badge/%E6%94%AF%E6%8C%81%20CLI-Claude%20%C2%B7%20Codex%20%C2%B7%20OpenCode%20%C2%B7%20Agy%20%C2%B7%20Cursor%20%C2%B7%20Pi-6366f1?style=flat-square" alt="支持 6 款 CLI" />
  </p>

  <p>
    <a href="./README.md">English</a> · <strong>简体中文</strong>
    &nbsp;&nbsp;|&nbsp;&nbsp;
    <a href="#典型应用场景use-cases">应用场景</a> ·
    <a href="#工作原理under-the-hood">工作原理</a> ·
    <a href="#快速开始">快速开始</a> ·
    <a href="./docs/DESIGN.md">架构与安全设计</a>
  </p>
</div>

<p align="center">
  <img src="./docs/demo.gif" alt="Spec Council 界面演示 — 配置阵容、左侧目录树阅读、多成员并排对比、Leader 盲审 Design Diff、浅色/深色主题与一键导出" width="100%" />
</p>

---

## 为什么做 Spec Council？

在 AI Coding 时代，写代码越来越便宜，**真正昂贵的是动工前遗漏的架构盲点、隐藏耦合以及并发/迁移隐患**。

做复杂 Tech Design、RFC 或高风险重构时，很多资深工程师不得不手开 4~6 个终端（`claude`、`codex`、`agy`，以及多开几个 `opencode` 分别跑 DeepSeek / GLM / Kimi / MiniMax），把同一段问题反复复制粘贴，追问时逐个窗口再操作一遍，最后对着几万字 Markdown 人工肉眼对比汇总。

**Spec Council** 把这套工作流收拢进一个极简的本地 Web 工作台（`http://localhost:3000`），并**明确止步于方案定稿与汇总导出**——绝不修改你的业务代码，也不卷入多 Agent 写代码合并冲突。

```mermaid
%%{init: {'flowchart': {'rankSpacing': 22, 'padding': 8}}}%%
flowchart LR
    A["1. 选仓库与<br/>阵容"] --> B["2. 并行只读<br/>探索"] --> C["3. 多轮追问<br/>续接"] --> D["4. Leader<br/>匿名盲审"] --> E["5. 导出<br/>design.md"]
```

---

## 典型应用场景（Use Cases）

除了最核心的 **Tech Design / RFC 架构评审**，只要你需要**多个模型独立思考、互相挑刺找盲点、再由 Leader 综合裁决**，Spec Council 都能直接用起来——且全程复用本机 CLI 订阅，零额外 API Key：

- **Tech Design / RFC 与架构评审**：在真实代码库上并行只读探索，横评多种架构方案、隐藏耦合、数据模型及迁移/回滚风险，动工前把坑提前暴露出来。
- **专题与竞品深度调研（Deep Research）**：让多个 Agent 并行联网或读库调研某项新技术、开源竞品或行业方案，通过 Leader 交叉核验事实来源，快速识别单一模型的幻觉或过时信息。
- **创意发散与产品头脑风暴（Idea Brainstorming）**：同时调动不同模型家族（Claude、GPT、Gemini、Grok、DeepSeek、Kimi、GLM）独立发散创意，再让匿名 Leader 去重聚类、犀利挑刺可行性并排出优先级。
- **只读代码 / 安全 / 性能体检**：对核心模块或关键改动发起多模型并行只读审计，抓出单个模型容易漏掉的并发竞争、权限漏洞与边界条件 Bug。
- **通用多模型问答（本地版多模型 ChatGPT 工作台）**：直接当成清爽的本地多模型问答页面使用——支持随时提问、拖拽或导入参考文件（`Import File`）、并排对比答案、多轮追问以及一键汇总，无需单独购买各类聚合网站会员或 API Key。

---

## 工作原理（Under the Hood）

Spec Council 本质上是一个极薄的本地编排服务（**Node.js + Hono + React**），直接驱动你本机已安装的**官方未修改 CLI 二进制**——**不抓取 OAuth Token、不做逆向 API 中转代理、也不经过任何第三方云端服务器**：

1. **官方 Headless / 流式 JSON 模式**：每个参会成员和 Leader 均由后端通过 `child_process.spawn`（无 Shell 拼接）直接拉起对应 CLI 的官方非交互流式模式，鉴权与代码库工具执行完全在官方 Runtime 内完成：
   - `claude -p --output-format stream-json --include-partial-messages`（Prompt 走 `stdin`）
   - `codex exec --json -`（Prompt 走 `stdin`）
   - `opencode run --format json`（Prompt 走 `stdin`）
   - `agy --input-format stream-json --output-format stream-json`（NDJSON 走 `stdin`，彻底规避系统 `ARG_MAX` 参数长度限制）
   - `cursor-agent -p --mode ask --output-format stream-json --stream-partial-output`（Prompt 走 `stdin`）
   - `pi -p --mode json --tools read,grep,find,ls --no-mcp`（Prompt 走 `stdin`）
2. **统一事件流与纯净正文提取**：每个薄 Adapter 把各家异构的 NDJSON 流实时归一化为标准事件（工具调用日志、思考过程、文本增量、实际服务模型 `servedModel`、原生会话 ID），自动将调工具前的过程播报归入折叠的活动日志，保持最终正文和导出的 `design.md` 干净整洁，并通过 **SSE** 实时推送到前端。
3. **原生多轮 Session Resume**：首轮结束后自动捕获各 CLI 返回的原生 `session_id` / `thread_id` / `conversation_id`，后续广播追问、单成员定向追问以及与 Leader 的 Refine 对话都会复用原生续接参数（`--resume`、`exec resume`、`-s`、`-r`），完整保留代码库探索上下文。
4. **纵深只读安全与进程托管**：所有 CLI 均启用原生只读 / Plan 参数并默认屏蔽外部 MCP Server（`--strict-mcp-config`、`mcp_servers={}`）以提速并减少副作用；成员轮次与 Leader 轮次执行前后均做 `git status` + `git diff HEAD` 快照比对。子进程生命周期由本地后端统一托管（刷新浏览器不中断），会话以原子 JSON 持久化在 `~/.spec-council/sessions/`。

---

## 核心特性

- **零额外 API Key**：直接调用本地已授权的 CLI 订阅（`claude`、`codex`、`opencode`、`agy`、`cursor-agent`、`pi`），无需再配一套 OpenRouter 或厂商 Key。
- **同 Agent 多开不同 Model（`Agent × Model` 矩阵）**：支持自由混搭多款 CLI，也支持在同一评议会中多次添加同一个 CLI 搭配不同模型（例如多开 `opencode` 横评 DeepSeek、GLM、Kimi，或多开 `cursor-agent` / `pi` 同时跑 Claude / GPT / Gemini / Grok / DeepSeek）。`opencode`、`agy`、`cursor-agent` 和 `pi` 均支持动态拉取全部可用模型列表。
- **原生只读隔离 + 全链路 Git 洁净度守卫**：所有参会成员和 Leader 均强制运行在只读/Plan 模式，默认隔离外部 MCP Server，并在每轮成员与 Leader 执行前后自动比对 `git status` / `git diff HEAD`。
- **广播 & 定向多轮追问**：复用各 CLI 原生 Session Resume（`--resume`、`exec resume`、`-s`、`-r`），支持群发新约束或只点名某一位成员深挖细节。
- **单 / 多 Leader 匿名盲审与结构化 Design Diff**：
  - 自动打乱顺序并匿名化为 `Proposal A / B / C`，消除模型自我偏袒与品牌偏见；
  - 选择多个 Leader 时共享同一份匿名映射，方便并排对比顶级评委的裁决差异；
  - 6 段结构化评判契约：**核心结论 · 共识点 · 方案异同对比矩阵与未决分歧 · 独有风险/盲点与否决条件（Kill Criteria）· 融合推荐方案 · 待人类拍板清单（Human Decision Questions）**；
  - 残缺/报错提案默认隔离，显式勾选纳入时自动注入 `[DEGRADED / PARTIAL]` 警示，杜绝将缺席误读为共识。
- **实际服务模型（`servedModel`）核验**：自动透出 `default` 解析后的真实模型名，若 CLI 发生静默模型替换则卡片自动黄标预警。
- **沉浸式 Prompt 编辑器、`⌘V` 贴图与文件导入**：支持全屏放大编辑、多场景模板、拖拽/`Import File` 折叠文档附件，以及直接 **`⌘V` 粘贴剪贴板截图**（纯本地存盘并按 6 家 CLI 原生方式 `-i` / `-f` / `@file` / `--add-dir` 喂给模型，会话中保留可放大缩略图）。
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
  - [`cursor-agent`](https://cursor.com/cli)（Cursor CLI，通过 `cursor-agent models` 动态拉取模型）
  - [`pi`](https://pi.dev/)（Pi Coding Agent，通过 `pi --list-models` 动态拉取模型）

### 方式一：`npx` 一键启动或全局安装（推荐）

```bash
# 直接启动本地工作台（自动打开 http://localhost:3000）
# 打开网页后可按需选择任意本地仓库/目录，或留空进入通用问答模式
npx spec-council

# 可选：全局安装，日常启动更快
npm install -g spec-council
spec-council
```

### 方式二：源码运行

```bash
git clone https://github.com/cpan42/spec-council.git
cd spec-council
pnpm install
pnpm run build

# 启动本地工作台（自动打开 http://localhost:3000）
node dist/cli.js
```

### 开发模式（热更新）

```bash
pnpm run dev
# 后端 API: http://localhost:3001 · Vite 前端: http://localhost:5173
```

---

## CLI 参数与环境变量

```text
spec-council [default-dir] [options]

Arguments:
  default-dir            可选，网页中 "Browse…" 文件夹选择器的默认起始目录（默认当前目录）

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

- **架构、安全与设计原则（Architecture & Design Invariants）**：[docs/DESIGN.md](./docs/DESIGN.md)
- **产品需求文档**：[docs/PRD.zh-CN.md](./docs/PRD.zh-CN.md) · [English](./docs/PRD.md)
- **v0.1 MVP 初始设计**：[docs/MVP_DESIGN.md](./docs/MVP_DESIGN.md)

```bash
pnpm run typecheck
pnpm test
pnpm run build
```

## License

[MIT](./LICENSE)

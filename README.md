# Spec Council

> Local-first multi-agent deliberation & review platform for complex Tech Design / Specs.  
> 面向复杂 Tech Design 的本地多 Coding Agent 并行评审与融合平台。

**Status**: Early Design (PRD Draft)

## Documentation
- **Product Requirements Document (English)**: [docs/PRD.md](./docs/PRD.md)
- **产品需求文档（简体中文）**: [docs/PRD.zh-CN.md](./docs/PRD.zh-CN.md)

## Core Idea
Run multiple local Coding Agents and LLMs (`claude`, `codex`, `agy`, `opencode`, etc.) in parallel over the same codebase under **strict read-only isolation**, then use single or multiple **Leader LLMs** to extract **consensus, design divergences (Design Diff), unique risks**, and synthesize a battle-tested Tech Design before writing a single line of code.

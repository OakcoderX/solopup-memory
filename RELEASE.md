# SoloPup Memory 0.28.0-beta.1

0.28.0-beta.1 在保持 **0 第三方 npm 运行时依赖** 的前提下，新增：

- **亚毫秒 `node:sqlite` FTS5 混合检索**：内置 `:memory:` `unicode61` + `trigram` FTS5、n-gram 余弦重排、中英查询归一化、分句级否定检测与否定感知 1-hop 实体关联（`sqlite-index.mjs`、`query-normalize.mjs`）。
- **首轮简报与广义变更检测**：紧凑跨项目 `global` 规范置顶（`task-brief.mjs`）、零子进程 `.git/HEAD` 读取及 shell / 内联脚本改写检测（`task-memory-runtime.mjs`）。
- **会话内结构化工作记忆（`memory_working_state`）**：纯内存 `WeakMap` 会话级草稿纸，自动追踪 `supersedes` 被替代旧值、必含项、排除项与待办动作，配合 `< 700` B 零泄漏交付复核（`working-memory.mjs`、`delivery-review.mjs`）。

专题文章与实测报告（中英双语）：
- [0.28 工程复盘、Claude Code 对比与社区共建](docs/articles/01-solopup-0.28-benchmark-review.md) · [English](docs/articles/01-solopup-0.28-benchmark-review.en.md)
- [什么是记忆、智力与 Agent Harness](docs/articles/02-memory-intelligence-and-harness.md) · [English](docs/articles/02-memory-intelligence-and-harness.en.md)

此版本为 `@beta` 预览版，稳定版仍为 `0.27.0`。 [完整变更](CHANGELOG.md)

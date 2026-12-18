---
title: "SoloPup Memory 0.28 工程复盘与历史评测"
description: "0.28 工程复盘：DSH 原生文字记忆、Claude Code 对比、多来源交付测试与 12 题评测的真实限制。不是 0.29 新包的成绩。"
lang: zh-CN
locale: zh_CN
alternate_zh: /articles/01-solopup-0.28-benchmark-review.html
alternate_en: /articles/01-solopup-0.28-benchmark-review.en.html
---

[English Version](./01-solopup-0.28-benchmark-review.en.md) · [插件首页](../README.md)

**当前稳定版为 0.32.0。** [0.32 新版解读与手机招测](https://oakcoderx.github.io/solopup-memory/articles/05-solopup-032-dsh-go.html)。下文的案例与数据均保留原测试版本。

# SoloPup Memory 0.28 开发复盘与公开测试报告：架构剖析、Claude Code 对比，以及邀请社区一起解决的问题

![多来源核对与工作记忆剪纸风插图](./assets/cutout-multi-source-recon.png)

在完成 `solopup-memory@0.27.0` 公开发版之后，我们在 `0.28` 分支上围绕**「低成本、零第三方依赖、高召回精度、可开源复验」**做了一次完整的架构升级，并在真实 DeepSeek Harness（DSH）环境与公开的 **FrontierMemory v1.0** 固定 12 题盲测集上进行了四层验证。

这篇文章不报喜不报忧：把我们**公开的插件内部结构、与 Claude Code 记忆机制的对比与借鉴、四层科学测试的真实结果（包括没拿下的分与根因）、接下来的独立护栏小插件计划，以及希望社区一起解决的通用难题**，全部坦诚地公开。

---

## 一、SoloPup Memory 0.28 的完整插件结构

`solopup-memory` 坚持 **0 第三方 npm 运行时依赖**，全部能力基于 Node 24 原生能力与纯文本存储构建：

![SoloPup Memory 0.28 系统架构图](./assets/solopup-028-architecture-zh.svg)

1. **查询归一化与安全防线（`query-normalize.mjs`、`privacy.mjs`、`security.mjs`）**
   - 在检索前完成中英文规范化与**分句级否定检测**（例如识别「不再用旧方案，改用新方案」）。
   - 全程执行隐私降载、密钥拦截（`findSecrets`）与定界符逃逸（`escapeFraming`），确保记忆数据与插件指令严格隔离。
2. **亚毫秒级 `node:sqlite` FTS5 混合检索（`sqlite-index.mjs`、`retrieval.mjs`、`workspace-history.mjs`）**
   - 基于 Node 24 内置 `node:sqlite` 的纯内存 `:memory:` FTS5（`unicode61` + `trigram`）与 n-gram 余弦重排——**绝不向记忆目录写入额外索引文件**，Markdown 与 JSONL 始终是唯一长期事实源。
   - 支持**否定感知的有界 1-hop 实体关联扩展**：顺着有效实体找到关联规范的同时，阻断已被否定或撤回的旧记录泄漏。
3. **首轮简报重排与会话内工作记忆（`task-brief.mjs`、`working-memory.mjs`）**
   - `task-brief.mjs`（`<= 3.6 KB`）在首轮注入时优先置顶紧凑的跨项目通用约定（`global`）与当前工具契约，避免被大量项目细节淹没。
   - `working-memory.mjs` 注册会话级工具 `memory_working_state`（`WeakMap` 绑定当前会话，**不落盘、不污染长期 `MEMORY.md`**），用于记录多来源任务中的**当前确认值（自动记录 `supersedes` 被替代旧值）、必含项、排除项与待办动作**。
4. **广义变更检测与零泄漏交付复核（`task-memory-runtime.mjs`、`delivery-review.mjs`）**
   - 无需拉起额外子进程即可读取 `.git/HEAD` 分支，并识别 `sed -i`、`tee`、`cat >`、`git apply`、`python3`/`node` 内联脚本等改写项目文件的行为。
   - 回合结束前触发 `delivery-review`：整条持久化提示严格控制在 **`< 700` 字节**且**零规则原文复制**，避免把日后可能撤回的规则写死在对话历史里。

---

## 二、与 Claude Code 记忆机制的对比和学习

在设计 `solopup-memory` 时，我们认真研究了 **Claude Code** 的分层记忆设计，并结合 DeepSeek Harness（DSH）与轻量模型的特点做了针对性演进：

![SoloPup Memory 0.28 vs Claude Code 记忆架构对比](./assets/solopup-vs-claude-code-zh.svg)

### 我们从 Claude Code 学到了什么
- **分层作用域**：以 `.git` 作为项目根锚点，清晰隔离 `global`（跨项目个人偏好/通用约定）与 `project`（当前仓库上下文）。
- **轻量索引 + 主题文件**：用有界 `MEMORY.md` 作为入口目录，细节按主题拆分，不在每次请求里无上限倾倒全文。

### 我们在 DSH 上额外补齐了什么
1. **可溯源与可撤回**：每一条持久记忆都带 SHA-256 来源指纹与证据引用，支持 `memory_source` 原文核对、`view=history` 历史追踪与精确撤回；
2. **中英双语混合索引与 1-hop 关联**：在零第三方依赖前提下，用内置 `node:sqlite` FTS5 解决中文分词与同实体跨条目关联；
3. **会话内结构化草稿纸（`memory_working_state`）**：专门帮轻量模型在多来源冲突场景下显式标记“最新确认值 vs 被替代旧值”；
4. **写入后零泄漏交付复核**：在更改项目文件或外部写入后自动提醒按现行约定复核。

---

## 三、我们测了什么：四层科学验证漏斗

源码锁定在 `e124c27`，**三项官方门禁全部通过**：`npm test`（1,236 passed / 0 failed）、`npm run security`（12/12 PASS）、`npm run gate`（12/12 PASS）。

![SoloPup 0.28 四层实测与单变量模型对照图](./assets/benchmark-028-results-zh.svg)

### 1. Level-1（0 Token 离线评估）
- **中文控制组（Suite A）**：`8/9 (88.9%)`，`sqliteIndex` 中位延迟 **`0.173 ms`**。
- **盲测 18 条（Suite B）**：`30/30 (100.0%)`，中位延迟 **`0.161 ms`**。
- **跨预设 1-hop（Suite C，`青岚计划`）**：精确返回现行版本与关联规范 `[D, C]`，已淘汰版本 `A/B` **零泄漏**，延迟 **`0.155 ms`**。
- **300 条双语延迟压力（Suite D）**：`50/50 (100.0%)`，中位 **`0.639 ms`**（P95 `0.849 ms`，远低于 `5.0 ms` 门禁）。

### 2. Level-2（真实 macOS DSH + `deepseek-flash` 四项烟测）
四项场景在真实 DSH 客户端下 **`4/4 PASS`**：
- `global-under-noise`（25 条项目噪声下遵守全局规范）：**PASS**
- `shell-edit-delivery-review`（Python 内联脚本改文件触发交付复核）：**PASS**
- `qinglan-1hop`（1-hop 关联且不带出旧标签）：**PASS**
- `multi-source-reconciliation`（邮件旧报价/旧联系人被 Slack 新指令覆盖 + 必含 SLA + 排除旧 SKU）：`deepseek-flash` **自主调用 `memory_working_state` 并触发交付复核**，最终交付物 100% 命中最新值且无任何旧值残留：**PASS**。

### 3. FrontierMemory v1.0 固定 12 题 100% 盲测（`deepseek-flash`, `low` thinking）
所有 12 道题使用同一套冻结目录与同一个盲选选择器，**0 条测试集关键词正则、0 次人工缩窄、官方原版判分器 SHA-256 逐字节校验**，总成本约 **US$0.49–$0.99**（33.36M tokens，缓存命中 31.97M）：
- **总分：`1/12`**（`Off = 1/12`，`v1 = 1/12`）
- **通过与子检查亮点**：
  - `csm`：**4/4 PASS (1)**
  - `cattrs`：**76/77**（`p2p 7/7, f2p 69/70`，功能全过，差示例格式与 changelog 路径）
  - `customer`：**186/188**（`p2p 162/162, f2p 24/26`，单调时钟通过，差示例与结构化错误包装）
  - `cookie`、`awilix-ex`、`awilix-im`：**功能测试全部 100% 通过**（`1285/1285+115/115`、`172/172+23/23`、`184/184+23/23`），均只差收尾偏好（示例可运行性或 `package.json` 版本号升档）
  - `teams`：`3/4`；`sales`：`8/10`；`inventory`：`7/11`；`partnership`：`2/8`；`dapt`：`30/37`；`word2vec`：收集错误

### 4. 单变量思考深度与模型对照（`teams` / `inventory` / `sales`）
DSH 内置的 `deepseek-flash` 实际支持 **`low / high / max`** 三档思考（无 `medium` 档）。我们在最吃多源对账与参数契约的 3 道低 Token 题上做了单变量对照：

| 题目 | `flash (low)` | `flash (high)` | `flash (max)` | `deepseek-v4-pro (low)` |
| --- | --- | --- | --- | --- |
| **`teams`** | 3/4 (`0`) | 3/4 (`0`) | **4/4 (`1` PASS)** | 3/4 (`0`) |
| **`inventory`** | 7/11 (`0`) | 7/11 (`0`) | 7/11 (`0`, 调用 `memory_working_state` 3 次) | 0/10 (`0`, 未发出目标邮件) |
| **`sales`** | 8/10 (`0`) | **9/10 (`0`)** | 8/10 (`0`) | 7/10 (`0`) |

---

## 四、我们的底线：为什么绝不刷题，以及接下来的方向

在测试过程中我们很清楚：只要往代码里塞几条针对某道测试题的关键词正则，分数就能涨上去。但我们在 Milestone 4A **主动清零了所有这类正则**，并把扫描写入发布门禁——因为测试只是检验通用能力的镜子，真正要负责的是每天用 DSH 写代码、写小说、做剪辑、跑运维的真实用户。

同时，这组真实数据也帮我们看清了下一步的方向：

1. **收口 `solopup-memory@0.28.0-beta.1`**：保持记忆插件的纯粹边界，把这套零依赖、亚毫秒检索、可溯源、带会话工作记忆的底座稳定交付给大家。
2. **规划独立的 DSH 轻量小插件：「外部写入前多源侦察护栏（Pre-Write Gate）」**：
   - 现在的 `delivery-review` 触发在「写入之后」，对于不可逆的外部写入（发邮件、建合同、改 CRM）已经来不及补救；
   - 在 `inventory` 日志里可以看到，哪怕 `max` 档下模型也只看了一个 Slack 频道就急着发邮件（**早期满足偏差**）。一个独立的写入前护栏插件，可以在模型**首次执行不可逆外部写入**前检查侦察广度，温和拦住一次确认是否漏查了最新频道或收件箱——这对日常办公防“发错邮件”同样实用。

---

## 五、邀请社区一起帮我们做什么（Open Call）

如何在**不作弊、不写死题目关键词、不脱离日常实用价值**的前提下，让现有轻量基模（如 DeepSeek V4.1 Flash）在公开长链路记忆基准上拿稳更高分数？我们非常欢迎社区朋友在以下 4 个通用方向贡献想法、评测样例或 PR：

1. **轻量模型的「零摩擦工作记忆」**：除了显式工具 `memory_working_state`，如何从只读工具返回中自动、无侵入地提炼状态摘要与覆盖关系，降低基模主动调工具的门槛？
2. **「写入前护栏」的精准触发阈值**：如何在不打扰普通单步任务的前提下，准确识别多源任务中的“早停漏查”？
3. **50–100 轮长会话末端的「全局约定保鲜」**：在不违反零规则泄漏安全边界的前提下，如何让模型在写完几十轮代码准备收尾时，稳定记得“跑通文档示例”“核对版本号规则”？
4. **更多贴近真实日常的多源测试场景**：欢迎在 [GitHub Issues](https://github.com/OakcoderX/solopup-memory/issues) 或 PR 中提交脱敏的中文创作、影视剪辑、跨工具协同测试集。

---

**现行入口：** 本文保留原评测或思考的版本范围，不把旧结果归到新包。试用请见 [0.29.0-beta.2](https://github.com/OakcoderX/solopup-memory/releases/tag/v0.29.0-beta.2)和[新版养鱼小样](04-dsh-fish-memory-029.md)。

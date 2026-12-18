---
title: "SoloPup Memory 0.29 工程全景：DeepSeek Harness 原生记忆插件"
description: "了解 SoloPup Memory 0.29.0-beta.2 的 DSH 原生定位、中文检索、短期小记与长期约定，以及验证口径。"
lang: zh-CN
locale: zh_CN
alternate_zh: /articles/03-dsh-native-engineering-overview.html
alternate_en: /articles/03-dsh-native-engineering-overview.en.html
---

[English Version](./03-dsh-native-engineering-overview.en.md) · [返回插件首页](https://oakcoderx.github.io/solopup-memory/) · [在 npm 查看历史版 0.29.0](https://www.npmjs.com/package/solopup-memory/v/0.29.0) · [0.28 工程复盘与公开测试](./01-solopup-0.28-benchmark-review.md)

**当前稳定版为 0.32.0。** [0.32 新版解读与手机招测](https://oakcoderx.github.io/solopup-memory/articles/05-solopup-032-dsh-go.html)。下文的案例与数据均保留原测试版本。

# SoloPup Memory 0.29：DSH 原生工程定位与 GitHub 横向对比

本文的工程测量基于历史预览版 **`0.29.0-beta.2`**，不是对[稳定版 0.29.0](https://github.com/OakcoderX/solopup-memory/releases/tag/v0.29.0)的新测量。SoloPup Memory 是专为 **DeepSeek Harness（DSH）** 打造的原生纯文本记忆插件。与 GitHub 上常见的通用外置 RAG 或重型向量库插件不同，它采用 **0 第三方 npm 运行时依赖** 架构，将工程预算全部投入**宿主原生贴合、可审计记忆治理、离线做梦巩固与全链路可复验测试**。

![SoloPup Memory 0.29 的工程定位与可复验事实](./assets/solopup-positioning-infographic-zh.svg)

---

## 一、为什么说 SoloPup 极度适配 DeepSeek Harness（DSH）？

![SoloPup Memory DSH 原生深度适配信息图](./assets/solopup-dsh-native-fit-zh.svg)

| 适配维度 | SoloPup Memory 0.29（DSH 原生方案） | 通用外置记忆插件（MCP / 外置向量库） |
| :--- | :--- | :--- |
| **宿主接入方式** | 通过 `cordis.patch.yml` 原生挂载，随 DSH 启停 | 通常需另起独立 MCP 进程、HTTP 端口或 Docker |
| **第三方运行时依赖** | **0 个第三方 npm 包**（纯 Node 24 原生 ESM） | 常依赖数十个包（Chroma/Milvus/ONNX/SDK 等） |
| **中文检索与新鲜度** | Node 24 内置 `node:sqlite` `:memory:` FTS5 + `Intl.Segmenter('zh')` 中文词切分 + 30 天新鲜度加权（**0.16–0.64 ms**） | 外置向量库或本地 Embedding 模型（常达 50–300 ms+） |
| **原话溯源与撤回** | 直连 DSH `sessionQuery` / `workingDirectory`，每条带 SHA-256 指纹与精确撤回 | 多数仅存摘要或孤立切片，难以反查原消息与撤回 |
| **日常观察与生态防污染** | `daily-notes.mjs` 独立记录低权威日常观察，严格过滤 `cron`/`schedule`/`notice`/`plugin` 噪声，并与 `dsh-soul`、`dsh-dafeiyu` 等伴侣插件共存 | 容易将定时通知或伴侣插件消息混入主人长期记忆 |
| **轻量模型优化** | 针对 `deepseek-flash` 提供 `<= 3.6 KB` 首轮简报、`memory_working_state` 草稿纸与零规则泄漏交付复核 | 容易被大量噪声淹没或在多来源冲突中沿用旧值 |
| **双模式做梦巩固** | 同时兼容普通 DSH 与隔离的 SuperAgent Worker，共享队列与跨版本回退 | 一般无闲置离线做梦或双运行时协调 |

---

## 二、工程量拆解与 GitHub 主流项目横向对比

![SoloPup Memory 0.29 工程规模与 GitHub 主流记忆项目横向对比](./assets/solopup-engineering-scale-zh.svg)

按 `0.29.0-beta.2` 源码实测：

1. **运行时真正加载的核心代码：17,251 行（79 个 `.mjs` 文件，0 第三方依赖）**
   - 存储 / 主入口 / 协议 / 快照 / 日笔记（19 文件）：`6,106 行`
   - 检索 / 内存 `node:sqlite` FTS5 / `Intl.Segmenter` 中文分词 / 工作记忆 / 跨会话接续（10 文件）：`4,289 行`
   - 做梦离线巩固 / 队列 / 双模式调度（11 文件）：`3,138 行`
   - 宿主接入 / 自动采集 / 信念修订与安全防线（39 文件）：`3,718 行`
2. **开源附带的测试、评测与验收基建：30,200 行（167 个文件，为核心代码的 1.75 倍）**
   - 单元测试 `test/`（98 文件）：`17,090 行`
   - 离线评测与发布门禁 `eval/`（37 文件）：`8,616 行`
   - 打包探针 / 压测 / 诊断与 CI `scripts/` + `ci/`（32 文件）：`4,494 行`

### 与 GitHub 主流记忆项目的四个梯队对比

| 梯队 | 代表项目 | 代码量级 | 工程量主要花在哪里 |
| :--- | :--- | :--- | :--- |
| **T1 极简 MCP / 文件插件** | `modelcontextprotocol/servers`（`memory`）、轻量 `MEMORY.md` 插件 | 300 ~ 2,000 行 | 简单读写 CRUD，无冲突修订、无溯源、无离线巩固 |
| **T2 宿主级专业插件 / 本地服务** | `claude-mem`、`mcp-memory-service`、`memsearch`、`engram` | 5,000 ~ 30,000 行 | 宿主 Hooks + 混合检索 + Web UI；依赖大量外部库 |
| **★ SoloPup Memory 0.29** | `OakcoderX/solopup-memory` | **17.3k 核心（47.5k 全仓）** | **广度克制（单宿主、零依赖、纯文本），纵深极高**（全原生实现 + 1.75x 验证密度） |
| **T3 通用记忆 SDK / 图谱引擎** | `mem0`、`graphiti` | 15,000 ~ 60,000+ 行 | 横向适配十余种向量/图数据库与多语言 SDK |
| **T4 重型平台 / Agent OS** | `cognee`、`letta`（原 MemGPT） | 50,000 ~ 150,000+ 行 | 独立微服务、三存储图谱或完整的 Agent 操作系统 |

---

## 三、常见疑问：这 3 万行测试和评测代码是运行插件必须的吗？

**不是。用户日常在 DSH 中运行 SoloPup Memory 时，完全不会加载 `test/`、`eval/` 和 `scripts/`。**

- **运行时真正执行的**：只有根目录下的 **17,251 行核心 `.mjs` 代码**（79 个文件），且 **0 第三方依赖**。
- **为什么仓库里保留了 30,200 行验证与评测代码**：
  1. **开源可验证性与抗退化**：任何开发者都可以直接运行 `npm test`、`npm run security` 和 `npm run gate`，用本地真实命令验证插件是否可靠，而不是只看宣传截图。
  2. **打包自检流程的工程习惯**：发布打包探针 `scripts/probe-package.mjs` 会把 `.tgz` 解压到干净临时目录中直接跑 `npm test` 和历史回放校验，因此当前 `package.json` 的 `files` 字段也把 `test/` 与 `eval/` 一并打入了安装包。即便未来将它们从发布包 `files` 中剔除，对 DSH 运行时也没有任何影响。

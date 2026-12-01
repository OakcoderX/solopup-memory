---
permalink: /
title: "SoloPup Memory 0.29｜DeepSeek Harness 养大肥鱼记忆插件"
description: "给 DSH 原生文字会话的开源记忆插件。看中英文 0.29 工程文章、养鱼自测、精确安装包和插件互斥说明。"
lang: zh-CN
locale: zh_CN
---

# SoloPup Memory — start here / 试用导航

SoloPup Memory 是 DeepSeek Harness 的文字记忆插件，采用 MIT 许可。配置的模型服务可能计费。

## 🎉 npm 下载破 5,000 次 / 5,000 npm downloads

[![npm 最近一周下载次数](https://img.shields.io/npm/dw/solopup-memory)](https://www.npmjs.com/package/solopup-memory) [![GitHub Star 数](https://img.shields.io/github/stars/OakcoderX/solopup-memory)](https://github.com/OakcoderX/solopup-memory#readme)

**🎉 npm 下载突破 5,000 次！** 谢谢每一位试用和反馈的朋友。SoloPup Memory 在 2026 年 10 月 30 日至 11 月 29 日（UTC）获得了 [5,141 次 npm 下载](https://api.npmjs.org/downloads/point/2026-10-30:2026-11-29/solopup-memory)。这是下载次数，不是独立用户数。如果它帮到你，欢迎在 [GitHub 点个 Star ⭐](https://github.com/OakcoderX/solopup-memory#readme)，让更多 DSH 用户找到它。

**🎉 5,000 npm downloads and counting!** Thanks to everyone who tried SoloPup Memory and shared feedback. npm recorded [5,141 downloads](https://api.npmjs.org/downloads/point/2026-10-30:2026-11-29/solopup-memory) from October 30 through November 29, 2026 (UTC). Downloads are not unique users. If the plugin helped you, [give it a star on GitHub ⭐](https://github.com/OakcoderX/solopup-memory#readme) so more DSH users can find it.

## 养大肥鱼先看这里：SoloPup Memory 0.29.0

0.29.0 是当前稳定版。它给 DeepSeek Harness（DSH）原生文字会话分开保存七天小记与长期约定，带原话和更正记录，可过滤已识别的后台通知和外部事件。**同一 profile 里不要与 `dsh-fish-memory` 同时启用；不接管 QQ、B 站或桌宠的记忆。**

**当前稳定版：0.29.0。** [快速上手](guides/quickstart.md) · [GitHub 发行包与校验](https://github.com/OakcoderX/solopup-memory/releases/tag/v0.29.0) · [npm 精确版本](https://www.npmjs.com/package/solopup-memory/v/0.29.0)。复现时请固定版本。

**Current stable release: 0.29.0.** [Quickstart](guides/quickstart.md) · [GitHub release and checksums](https://github.com/OakcoderX/solopup-memory/releases/tag/v0.29.0) · [Pinned npm version](https://www.npmjs.com/package/solopup-memory/v/0.29.0). Pin the version when reproducing a result.

- **养鱼小记不是长期约定 / Daily notes are not standing instructions**：[中文版](https://oakcoderx.github.io/solopup-memory/articles/04-dsh-fish-memory-029.html) · [English](https://oakcoderx.github.io/solopup-memory/articles/04-dsh-fish-memory-029.en.html) · [养鱼自测](guides/dsh-fish-memory.md)
- **DSH 原生工程全景 / DSH-native engineering overview**：[中文版](https://oakcoderx.github.io/solopup-memory/articles/03-dsh-native-engineering-overview.html) · [English](https://oakcoderx.github.io/solopup-memory/articles/03-dsh-native-engineering-overview.en.html)

## 0.28 历史工程复盘与专题 / Historical engineering review and essays

0.28 引入零第三方依赖的 `node:sqlite` FTS5 中英混合检索、否定感知 1-hop 关联、首轮简报重排、广义 shell 变更检测与会话内结构化工作记忆 `memory_working_state`。

- **工程复盘、Claude Code 对比与社区共建邀请**：[中文版](articles/01-solopup-0.28-benchmark-review.md) · [English](articles/01-solopup-0.28-benchmark-review.en.md)
- **理念思考：什么是记忆、智力与 Agent Harness**：[中文版](articles/02-memory-intelligence-and-harness.md) · [English](articles/02-memory-intelligence-and-harness.en.md)

## 0.26.0 历史交付案例 / Historical delivery case

0.26.0 延续了 beta.6 的同工作区原话找回，并在受支持的文件写入与 MCP 写操作后提示交付复核。历史跑分的更正和边界见 [更新日志](../CHANGELOG.md)。

第七章用第二版，结尾照旧，修改说明另附。继续同一工作区时，助手可以拿到少量有出处的现行约定。在普通 DSH 会话明确选稿后，插件可以据此判断条件约定是否适用。只读核验工具能读取指定项目 Markdown 稿件末行，给出是否符合已保存的约定及所检查文件的 SHA-256。它不会改稿，也不评判全文；编辑后收到复核提示不等于交付已通过。 [安装](guides/quickstart.md) · [发行包与源码](https://github.com/OakcoderX/solopup-memory/releases/tag/v0.26.0)

When you resume a workspace, the plugin can surface a small set of relevant, source-linked agreements. An explicit manuscript selection can resolve a conditional agreement in a normal DSH turn. A read-only tool can check the named project Markdown file's last line against a saved agreement and identify the inspected revision by SHA-256. It neither edits the file nor grades the whole manuscript. [Quick start](guides/quickstart.md) · [Release and source](https://github.com/OakcoderX/solopup-memory/releases/tag/v0.26.0)

历史归档曾在同一台 Mac 的 DSH 0.2.2-rc.3 上，用固定模型响应检查六项选稿与文件核验。归档所测插件包的 SHA-256 与公开 beta.3 下载附件不同，不能把历史结果直接归给公开包；该公开包的同流程复跑尚未完成。脚本固定响应也不代表模型自主写作或完整原生 Super Agent 实测。 [历史试验与边界 / Historical protocol and scope](https://github.com/OakcoderX/solopup-memory/blob/v0.26.0-beta.3/docs/runs/2026-11-22-manuscript-delivery.md)

此前实测，不是本次发行包复验：按关闭插件 / 0.25.0-beta.2 / 0.26.0-beta.1 顺序，两道小任务按最新约定交付 **0/2、1/2、2/2**，主任务均 **2/2**。cattrs 单题本地官方规则严格分 **0/1、0/1、1/1**，两个开启组预装了相同的已核历史约定。独立中文续写 **0/4（超时）、3/4、3/4**；beta.1 漏验了文件最后一行。这轮没有验证完整原生 Super Agent 链路。 [历史评测与复现 / Historical beta.1 comparison](https://github.com/OakcoderX/solopup-memory/blob/v0.26.0-beta.1/docs/runs/2026-11-18-memory-delivery.md)

欢迎下载源码或 [Fork](https://github.com/OakcoderX/solopup-memory/fork)，附虚构用例、环境和实际交付的复现结果，一起改进 DSH 的记忆层。 Download or fork the source and share a fictional reproduction with the versions, steps and observed output.

## 0.27.0-beta.2 自动应用更正 / Automatic corrections preview

给选定项目开启自动应用后，SoloPup 可以在 DSH 闲置时核对原话，让一条明确更正直接生效。真机对照里，下一次会话改用英文交付，内部批注仍用中文。 [当时的测试版说明](https://github.com/OakcoderX/solopup-memory/releases/tag/v0.27.0-beta.2) · [配置与撤回](dream-review.md#自动应用明确的项目更正) · [配对实测](runs/2026-11-25-dream-auto.md)

Opt in to automatic corrections for selected projects. SoloPup checks the original message while idle and applies a supported change to one value. In the desktop comparison, the next session used English for delivery and kept Chinese for internal notes. [Historical release notes](https://github.com/OakcoderX/solopup-memory/releases/tag/v0.27.0-beta.2) · [Setup and withdrawal](dream-review.md#自动应用明确的项目更正)

## 第一次使用 / Getting started

第一次使用可以从快速上手开始，用一个虚构项目试试保存和回忆。想在 DSH 压缩聊天后核对作者原话，可开启做梦复核。长稿可以按采用版本和章节回查。 [交互演示](https://oakcoderx.github.io/solopup-memory/dreaming/) · [做梦设置](dream-review.md) · [0.25 验收](runs/2026-11-14-long-project-beta.md) · [0.24 做梦验收](runs/2026-11-13-dream-review-beta1.md)

下列案例提供操作步骤。历史离线样例的实际结果见其记录。 [离线来源回查记录](runs/2026-11-07-source-recall.md)

- [快速上手 / Quick start](guides/quickstart.md)
- [DSH 养鱼教程：大肥鱼换会话如何保留长期记忆](guides/dsh-fish-memory.md)
- [适合谁 / Who it is for](guides/who-its-for.md)
- [明确记住 / Explicit remember](guides/remember.md)
- [换聊天验收 / Fresh-chat recall](guides/fresh-chat.md)
- [Markdown 稿件回查](guides/markdown-reference.md)
- [项目与全局 / Project and global scope](guides/scope.md)
- [改主意 / Corrections](guides/corrections.md)
- [条件与例外 / Conditions and exceptions](guides/conditions.md)
- [事实与猜测 / Claims and guesses](guides/claims.md)
- [隐私与费用 / Privacy and cost](guides/privacy.md)
- [完整备份 / Complete backups](guides/backup.md)
- [装不上或没记住 / Troubleshooting](guides/troubleshooting.md)
- [当前能力与限制 / Capabilities and limitations](guides/limits.md)
- [项目风格试用脚本](examples/project-style.md)
- [修订决定试用脚本](examples/revised-decision.md)
- [客户例外试用脚本](examples/client-exception.md)
- [双项目隔离试用脚本](examples/two-projects.md)
- [本人陈述与助手猜测试用脚本](examples/self-report.md)
- [检索表达差异试用脚本](examples/lexical-recall.md)
- [贡献指南](../CONTRIBUTING.md)
- [可复现问题反馈模板](../.github/ISSUE_TEMPLATE/bug_report.md)
- [语义误记反馈模板](../.github/ISSUE_TEMPLATE/semantic_report.md)
- [平台试用反馈模板](../.github/ISSUE_TEMPLATE/platform_report.md)
- [贡献PR模板](../.github/PULL_REQUEST_TEMPLATE.md)
- [测试者反馈入口](feedback.md)
- [双语媒体资料包](press-kit.md)
- [双语FAQ](faq.md)
- [预览版参与说明](beta-trial.md)
- [双语术语表](glossary.md)
- [安装方式选择页](install-options.md)

[Source repository](https://github.com/OakcoderX/solopup-memory) · [npm](https://www.npmjs.com/package/solopup-memory) · [Release evidence](../RELEASE.md)

## 已收录 / Listed on

<a href="https://agentstackdirectory.com/tools/solopup-memory/" rel="nofollow"><img src="https://agentstackdirectory.com/badge/featured-on-light.svg" alt="SoloPup Memory listed on Agent Stack Directory" width="189"></a>
<a href="https://aisotools.com/tool/solopup-memory" rel="nofollow"><img src="https://aisotools.com/badges/aiso-featured-basic.svg" alt="SoloPup Memory listed on AISO Tools" width="176"></a>
<a href="https://promoteindex.com/p/solopup-memory" rel="nofollow"><img src="https://promoteindex.com/api/v1/projects/solopup-memory/badge.svg" alt="SoloPup Memory listed on PromoteIndex" width="176"></a>
<a href="https://launchfree.io/listings/solopup-memory.html" rel="nofollow"><img src="https://launchfree.io/badge-light.svg" alt="SoloPup Memory listed on The Runway" width="179"></a>
<a href="https://aiagentideas.ai/tool/solopup-memory/" rel="nofollow"><img src="https://aiagentideas.ai/badge/solopup-memory.svg" alt="SoloPup Memory listed on AI Agent Ideas; badge displays the directory’s own score" width="206"></a>
<a href="https://postlaunchkit.com/directory/solopup-memory/" rel="nofollow"><img src="https://postlaunchkit.com/static/badge-listed-compact.svg" alt="SoloPup Memory listed on PostLaunchKit" width="176"></a>
<a href="https://aiagents.org/agents/solopup-memory"><img src="https://aiagents.org/badges/light.svg" alt="SoloPup Memory listed on aiagents.org" width="180"></a>

**DSH 生态目录 / DSH ecosystem:** [DSH Sea](https://dshsea.com/r/oakcoderx/solopup-memory) · [Awesome DeepSeek Harness Plugins (vvlife)](https://github.com/vvlife/awesome-deepseek-harness-plugins#tools--editor-ux) · [Awesome DeepSeek Harness](https://github.com/awesome-deepseekharness/awesome-deepseek-harness/blob/fdfaf4d8ab50daad27265ce97c4f82c07a08dc79/README.md#L102) · [1024 Store](https://deepseek1024.com/plugins/OakcoderX/solopup-memory) · [Awesome DSH Plugins (billLiao)](https://github.com/billLiao/awesome-dsh-plugin/blob/main/categories/memory.md#L191) · [Awesome DSH (0xsline)](https://github.com/0xsline/awesome-deepseek-harness/blob/main/README.md#L208) · [DSH Community Plugin Directory (lwmxiaobei)](https://github.com/lwmxiaobei/dsh-plugins/blob/main/README.md#L297)

**其他公开目录 / Other public directories:** [AI Central Tools](https://aicentraltools.com/community-tools/solopup-memory/) · [Indie CN](https://dev.summhub.com/en/p/solopup-memory) · [NavXD](https://navxd.com/navigation/en/tool/solopup-memory/) · [Awesome AI Tools](https://docs.aliammari.dev/en/tools/solopup-memory/) · [爱自由](https://aiziyou.ai/tool/solopup-memory/) · [AI Tools Capital](https://aitoolscapital.com/tools/solopup-memory) · [ToolPassed](https://toolpassed.com/tools/solopup-memory/) · [PRKatalog](https://prkatalog.info/sites/solopup-memory)

**Agent 与上下文工程目录 / Agent and context engineering lists:** [Awesome Agent Infrastructure](https://github.com/backblaze-labs/awesome-agent-infrastructure/blob/main/README.md#L86) · [Awesome Context Engineering](https://github.com/yzfly/awesome-context-engineering/blob/main/README.md#L458) · [Collective AI Tools](https://github.com/hanishrao/collective-ai-tools/blob/main/README.md#L553) · [Awesome AI Coding Tools](https://github.com/launchapp-dev/awesome-ai-coding-tools#prompt--context-engineering) · [Awesome AI Agents](https://github.com/Jenqyang/Awesome-AI-Agents/blob/main/README.md#L304)

这些是收录记录，不代表认证、独立测试或推荐。徽章里显示的分数或票数是目录自己的指标，不是产品实测。部分条目仍描述早期公测版；安装请以[当前快速上手](guides/quickstart.md)和 [0.26.0 稳定版](https://github.com/OakcoderX/solopup-memory/releases/tag/v0.26.0)为准。

These are listings, not endorsements or independent testing. Any score or vote count in a badge comes from the directory, not a product test. Some describe earlier betas. For current installation instructions, use the [quick start](guides/quickstart.md) and the [0.29.0 stable release](https://github.com/OakcoderX/solopup-memory/releases/tag/v0.29.0).

---
permalink: /
title: "SoloPup Memory｜DeepSeek Harness (DSH) 养大肥鱼记忆插件"
description: "用于 DeepSeek Harness 文字会话的开源记忆插件。查看稳定版安装、养大肥鱼换会话自测、DSH Go 使用说明和兼容性限制。"
lang: zh-CN
locale: zh_CN
home_language: zh
alternate_zh: /
alternate_en: /en/
---


# SoloPup Memory：DSH 记忆插件

SoloPup Memory 是 DeepSeek Harness 的文字记忆插件，采用 MIT 许可。配置的模型服务可能计费。

## 🎉 npm 下载破 5,000 次

[![npm 最近一周下载次数](https://img.shields.io/npm/dw/solopup-memory)](https://www.npmjs.com/package/solopup-memory) [![GitHub Star 数](https://img.shields.io/github/stars/OakcoderX/solopup-memory)](https://github.com/OakcoderX/solopup-memory#readme)

**🎉 npm 下载突破 5,000 次！** 谢谢每一位试用和反馈的朋友。SoloPup Memory 在 2026 年 10 月 30 日至 11 月 29 日（UTC）获得了 [5,141 次 npm 下载](https://api.npmjs.org/downloads/point/2026-10-30:2026-11-29/solopup-memory)。这是下载次数，不是独立用户数。如果它帮到你，欢迎在 [GitHub 点个 Star ⭐](https://github.com/OakcoderX/solopup-memory#readme)，让更多 DSH 用户找到它。

## 养大肥鱼与手机端先看这里：SoloPup Memory 0.32.0

0.32.0 可以按当前工作区应用仍生效的约定和独立例外，追溯原话，并复核写进交付物的内容。现支持 DSH 0.3.0-rc.1／rc.2。macOS 桌面使用 DeepSeek Flash 1214 完成真实模型验收；DSH Go Android 模拟器已测导入、工具加载和冷启动，真机请来招测。**不要在同一 profile 启用另一个占用 `memory` 槽位的插件。**

[0.32 新版解读与手机招测](https://oakcoderx.github.io/solopup-memory/articles/05-solopup-032-dsh-go.html)

**稳定版安装：0.32.0。** [快速上手](guides/quickstart.md) · [DSH Go 手机端说明与反馈](guides/dsh-go.md) · [GitHub 发行包与校验](https://github.com/OakcoderX/solopup-memory/releases/tag/v0.32.0) · [npm 精确版本](https://www.npmjs.com/package/solopup-memory/v/0.32.0)。复现时请固定版本。

- **养鱼小记不是长期约定**：[读文章](https://oakcoderx.github.io/solopup-memory/articles/04-dsh-fish-memory-029.html) · [养鱼自测](guides/dsh-fish-memory.md)
- **DSH 原生工程全景**：[读文章](https://oakcoderx.github.io/solopup-memory/articles/03-dsh-native-engineering-overview.html)
- **DSH Go 手机端说明与反馈**：[查看手机端说明与测试清单](guides/dsh-go.md)

## 0.28 历史工程复盘与专题

0.28 引入零第三方依赖的 `node:sqlite` FTS5 中英混合检索、否定感知 1-hop 关联、首轮简报重排、广义 shell 变更检测与会话内结构化工作记忆 `memory_working_state`。

- **工程复盘、Claude Code 对比与社区共建邀请**：[读文章](articles/01-solopup-0.28-benchmark-review.md)
- **理念思考：什么是记忆、智力与 Agent Harness**：[读文章](articles/02-memory-intelligence-and-harness.md)

## 0.26.0 历史交付案例

0.26.0 延续了 beta.6 的同工作区原话找回，并在受支持的文件写入与 MCP 写操作后提示交付复核。历史跑分的更正和边界见 [更新日志](https://github.com/OakcoderX/solopup-memory/blob/main/CHANGELOG.md)。

第七章用第二版，结尾照旧，修改说明另附。继续同一工作区时，助手可以拿到少量有出处的现行约定。在普通 DSH 会话明确选稿后，插件可以据此判断条件约定是否适用。只读核验工具能读取指定项目 Markdown 稿件末行，给出是否符合已保存的约定及所检查文件的 SHA-256。它不会改稿，也不评判全文；编辑后收到复核提示不等于交付已通过。 [安装](guides/quickstart.md) · [发行包与源码](https://github.com/OakcoderX/solopup-memory/releases/tag/v0.26.0)

历史归档曾在同一台 Mac 的 DSH 0.2.2-rc.3 上，用固定模型响应检查六项选稿与文件核验。归档所测插件包的 SHA-256 与公开 beta.3 下载附件不同，不能把历史结果直接归给公开包；该公开包的同流程复跑尚未完成。脚本固定响应也不代表模型自主写作或完整原生 Super Agent 实测。 [历史试验与边界](https://github.com/OakcoderX/solopup-memory/blob/v0.26.0-beta.3/docs/runs/2026-11-22-manuscript-delivery.md)

此前实测，不是本次发行包复验：按关闭插件 / 0.25.0-beta.2 / 0.26.0-beta.1 顺序，两道小任务按最新约定交付 **0/2、1/2、2/2**，主任务均 **2/2**。cattrs 单题本地官方规则严格分 **0/1、0/1、1/1**，两个开启组预装了相同的已核历史约定。独立中文续写 **0/4（超时）、3/4、3/4**；beta.1 漏验了文件最后一行。这轮没有验证完整原生 Super Agent 链路。 [历史评测与复现](https://github.com/OakcoderX/solopup-memory/blob/v0.26.0-beta.1/docs/runs/2026-11-18-memory-delivery.md)

欢迎下载源码或 [Fork](https://github.com/OakcoderX/solopup-memory/fork)，附虚构用例、环境和实际交付的复现结果，一起改进 DSH 的记忆层。

## 0.27.0-beta.2 自动应用更正

给选定项目开启自动应用后，SoloPup 可以在 DSH 闲置时核对原话，让一条明确更正直接生效。真机对照里，下一次会话改用英文交付，内部批注仍用中文。 [当时的测试版说明](https://github.com/OakcoderX/solopup-memory/releases/tag/v0.27.0-beta.2) · [配置与撤回](dream-review.md#自动应用明确的项目更正) · [配对实测](runs/2026-11-25-dream-auto.md)

## 第一次使用

[全部中文文档与试用案例](https://oakcoderx.github.io/solopup-memory/guides/)

第一次使用可以从快速上手开始，用一个虚构项目试试保存和回忆。想在 DSH 压缩聊天后核对作者原话，可开启做梦复核。长稿可以按采用版本和章节回查。 [交互演示](https://oakcoderx.github.io/solopup-memory/dreaming/) · [做梦设置](dream-review.md) · [0.25 验收](runs/2026-11-14-long-project-beta.md) · [0.24 做梦验收](runs/2026-11-13-dream-review-beta1.md)

下列案例提供操作步骤。历史离线样例的实际结果见其记录。 [离线来源回查记录](runs/2026-11-07-source-recall.md)

- [快速上手](guides/quickstart.md)
- [DSH Go 手机端说明与反馈](guides/dsh-go.md)
- [DSH 养鱼教程：大肥鱼换会话如何保留长期记忆](guides/dsh-fish-memory.md)
- [适合谁](guides/who-its-for.md)
- [明确记住](guides/remember.md)
- [换聊天验收](guides/fresh-chat.md)
- [Markdown 稿件回查](guides/markdown-reference.md)
- [项目与全局](guides/scope.md)
- [改主意](guides/corrections.md)
- [条件与例外](guides/conditions.md)
- [事实与猜测](guides/claims.md)
- [隐私与费用](guides/privacy.md)
- [完整备份](guides/backup.md)
- [装不上或没记住](guides/troubleshooting.md)
- [当前能力与限制](guides/limits.md)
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

[源码仓库](https://github.com/OakcoderX/solopup-memory) · [npm](https://www.npmjs.com/package/solopup-memory) · [发行证据](https://github.com/OakcoderX/solopup-memory/blob/main/RELEASE.md)

## 已收录

{% include directory-badges.html %}

**DSH 生态目录:** [DSH Sea](https://dshsea.com/r/oakcoderx/solopup-memory) · [Awesome DeepSeek Harness Plugins (vvlife)](https://github.com/vvlife/awesome-deepseek-harness-plugins#tools--editor-ux) · [Awesome DeepSeek Harness](https://github.com/awesome-deepseekharness/awesome-deepseek-harness/blob/fdfaf4d8ab50daad27265ce97c4f82c07a08dc79/README.md#L102) · [1024 Store](https://deepseek1024.com/plugins/OakcoderX/solopup-memory) · [Awesome DSH Plugins (billLiao)](https://github.com/billLiao/awesome-dsh-plugin/blob/main/categories/memory.md#L191) · [Awesome DSH (0xsline)](https://github.com/0xsline/awesome-deepseek-harness/blob/main/README.md#L208) · [DSH Community Plugin Directory (lwmxiaobei)](https://github.com/lwmxiaobei/dsh-plugins/blob/main/README.md#L297)

**其他公开目录:** [AI Central Tools](https://aicentraltools.com/community-tools/solopup-memory/) · [Indie CN](https://dev.summhub.com/en/p/solopup-memory) · [NavXD](https://navxd.com/navigation/en/tool/solopup-memory/) · [Awesome AI Tools](https://docs.aliammari.dev/en/tools/solopup-memory/) · [爱自由](https://aiziyou.ai/tool/solopup-memory/) · [AI Tools Capital](https://aitoolscapital.com/tools/solopup-memory) · [ToolPassed](https://toolpassed.com/tools/solopup-memory/) · [PRKatalog](https://prkatalog.info/sites/solopup-memory)

**Agent 与上下文工程目录:** [Awesome Agent Infrastructure](https://github.com/backblaze-labs/awesome-agent-infrastructure/blob/main/README.md#L86) · [Awesome Context Engineering](https://github.com/yzfly/awesome-context-engineering/blob/main/README.md#L458) · [Collective AI Tools](https://github.com/hanishrao/collective-ai-tools/blob/main/README.md#L553) · [Awesome AI Coding Tools](https://github.com/launchapp-dev/awesome-ai-coding-tools#prompt--context-engineering) · [Awesome AI Agents](https://github.com/Jenqyang/Awesome-AI-Agents/blob/main/README.md#L304)

这些是收录记录，不代表认证、独立测试或推荐。徽章里显示的分数或票数是目录自己的指标，不是产品实测。部分条目仍描述早期公测版；安装请以[当前快速上手](guides/quickstart.md)和 [0.32.0 稳定版](https://github.com/OakcoderX/solopup-memory/releases/tag/v0.32.0)为准。

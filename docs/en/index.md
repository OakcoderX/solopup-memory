---
permalink: /en/
title: "SoloPup Memory | Project memory for DeepSeek Harness"
description: "Install SoloPup Memory for DSH, try a fresh-chat memory check, and read the engineering notes and exact-version release evidence."
lang: en
locale: en_US
home_language: en
alternate_zh: /
alternate_en: /en/
---


# SoloPup Memory

**Keep project decisions and preferences across DeepSeek Harness chats without repeating them.** SoloPup Memory is an MIT-licensed plugin for native DeepSeek Harness (DSH) text sessions. It saves useful context with links to your original wording, so you can check what it remembered and why.

## Install the stable release

**Current stable release: 0.32.0.** Requires Node.js 24.9 or newer and DSH 0.2.1-rc.0 to below 0.3.0, or DSH 0.3.0-rc.1 / rc.2. Native macOS DSH 0.2.2-rc.5 passed desktop acceptance with DeepSeek Flash 1214. DSH Go Android emulator checks covered import, tool load and cold start; physical devices still need testing.

[What's new in 0.32 and DSH Go testing](https://oakcoderx.github.io/solopup-memory/articles/05-solopup-032-dsh-go.en.html)

```sh
dsh plugin --profile desktop add solopup-memory@0.32.0 --ignore-scripts
```

In that profile’s installed plugins list, confirm SoloPup Memory is at the expected version. Restart the host, then call `memory_status` in a new DSH agent chat to check whether the tool responds and the memory store is ready. Back up your memory store before upgrading. Keep only one plugin in the profile's memory slot: do not enable `dsh-fish-memory` alongside SoloPup Memory. This plugin does not take over QQ, Bilibili, or desktop pet memory. Configured model APIs may charge.

[Get it on npm](https://www.npmjs.com/package/solopup-memory/v/0.32.0) · [Release and checksums](https://github.com/OakcoderX/solopup-memory/releases/tag/v0.32.0) · [Full install guide](https://oakcoderx.github.io/solopup-memory/guides/quickstart.en.html)

## Try it in three minutes

In a fictional project, ask DSH to shortlist long films, then explicitly change the rule to “ten minutes or less.” Open a fresh chat in the same workspace and try the task without repeating the rule. Check the saved shortlist and ask for the original correction. In another workspace, verify that the rule does not carry over.

[Run the companion memory trial](https://oakcoderx.github.io/solopup-memory/articles/04-dsh-fish-memory-029.en.html) · [Read the 0.29 engineering overview](https://oakcoderx.github.io/solopup-memory/articles/03-dsh-native-engineering-overview.en.html) · [See the 0.29.0 desktop test evidence](https://github.com/OakcoderX/solopup-memory/blob/v0.29.0/release-evidence/0.29.0.json)

## 5,000 npm downloads

[![npm downloads in the last week](https://img.shields.io/npm/dw/solopup-memory)](https://www.npmjs.com/package/solopup-memory) [![GitHub stars](https://img.shields.io/github/stars/OakcoderX/solopup-memory)](https://github.com/OakcoderX/solopup-memory#readme)

**🎉 5,000 npm downloads and counting!** Thanks to everyone who tried SoloPup Memory and shared feedback. npm recorded [5,141 downloads](https://api.npmjs.org/downloads/point/2026-10-30:2026-11-29/solopup-memory) from October 30 through November 29, 2026 (UTC). Downloads are not unique users. If the plugin helped you, [give it a star on GitHub ⭐](https://github.com/OakcoderX/solopup-memory#readme) so more DSH users can find it.

## Historical: what changed in 0.29

- **Short-lived notes stay separate from durable decisions.** By default, notes more than seven local calendar days old are left out of recent context. The plugin attempts to prune old files when it next records an eligible note in that workspace, not on a timer while the workspace is idle.
- **Recognized background events stay out of those notes.** Scheduled activity and external events are filtered so they don't look like instructions you gave in chat.
- **Search handles natural wording better.** 0.29 adds native Chinese word segmentation, bilingual concept aliases, and a freshness signal. These help retrieval; they do not guarantee perfect recall.

### What we tested in 0.29

On native macOS DSH **0.2.2-rc.3**, an isolated desktop profile passed **46/46** withdrawal and workspace-scope checks. Three live DeepSeek Flash companion scenarios passed **3/3** on the exact 0.29.0 archive, using 14 model requests. The separate upgrade and rollback checks used real archives with a deterministic mock provider. The Bilibili and Dafeiyu plugin coexistence checks for startup used an isolated configuration boot, not a live Bilibili session. Full native Super Agent was not retested. [Read the versioned acceptance record](https://github.com/OakcoderX/solopup-memory/blob/v0.29.0/release-evidence/0.29.0.json).

## Try it on your own work

- **Pick up a project in a new chat.** Ask DSH to remember a fictional two-space indentation rule, open a fresh chat in the same workspace, and see whether it can recall the rule. [Fresh-chat check](https://oakcoderx.github.io/solopup-memory/guides/fresh-chat.en.html) · [Remember explicitly](https://oakcoderx.github.io/solopup-memory/guides/remember.en.html)
- **Change your mind without losing the exception.** Replace a delivery decision and check that the new wording is active and the old wording is traceable. [Corrections](https://oakcoderx.github.io/solopup-memory/guides/corrections.en.html) · [Conditions and exceptions](https://oakcoderx.github.io/solopup-memory/guides/conditions.en.html) · [Revised decision example](https://oakcoderx.github.io/solopup-memory/examples/revised-decision.en.html)
- **Keep two projects apart.** Give two fictional workspaces different conventions, then check that one never answers with the other's rule. [Two-project test](https://oakcoderx.github.io/solopup-memory/examples/two-projects.en.html) · [Project and global scope](https://oakcoderx.github.io/solopup-memory/guides/scope.en.html)
- **Check the work, not just the reply.** A remembered rule and a correct delivered file are separate things. [Check a Markdown draft against its source](https://oakcoderx.github.io/solopup-memory/guides/markdown-reference.en.html) · [Project style example](https://oakcoderx.github.io/solopup-memory/examples/project-style.en.html)
- **Separate facts from guesses.** Check that a user's statement and the assistant's inference don't get treated as the same kind of evidence. [Claims and guesses](https://oakcoderx.github.io/solopup-memory/guides/claims.en.html) · [Fictional example](https://oakcoderx.github.io/solopup-memory/examples/self-report.en.html)

## Two experiments behind the design

**Can a remembered instruction make it into a file?** In one earlier DSH comparison, the two small deliveries followed the current instruction **0/2** with the plugin off, **1/2** on 0.25.0-beta.2, and **2/2** on 0.26.0-beta.1. All three groups completed the main task **2/2**. On one FrontierMemory cattrs item, the official strict scoring rule yielded **0/1, 0/1, and 1/1**, with the same verified history preloaded in both enabled groups. An independent Chinese continuation scored **0/4 (timeout), 3/4, and 3/4** respectively; 0.26.0-beta.1 missed the last line of the full file. These are historical results, not a 0.29.0 benchmark. [Protocol and limitations](https://github.com/OakcoderX/solopup-memory/blob/v0.26.0-beta.1/docs/runs/2026-11-18-memory-delivery.md).

**What does an idle review actually change?** In a 0.27.0-beta.2 test, report-only review used **600 background tokens** and kept Chinese as the formal delivery language. Automatic application used **605** and switched formal delivery to English after restart. Both kept internal review notes in Chinese. This historical test covered one explicit correction, not general summarization. It switched automatic application on only for the comparison; see the current settings below. [Paired experiment](https://github.com/OakcoderX/solopup-memory/blob/main/docs/runs/2026-11-25-dream-auto.md) · [Settings and withdrawal](https://oakcoderx.github.io/solopup-memory/dream-review.en.html) · [Interactive demonstration](https://oakcoderx.github.io/solopup-memory/dreaming/en/)

## Reference and troubleshooting

[All English docs and examples](https://oakcoderx.github.io/solopup-memory/guides/index.en.html)

[Choose an installation method](https://oakcoderx.github.io/solopup-memory/install-options.en.html) · [Back up your data](https://oakcoderx.github.io/solopup-memory/guides/backup.en.html) · [Troubleshoot installation or recall](https://oakcoderx.github.io/solopup-memory/guides/troubleshooting.en.html) · [Privacy and model costs](https://oakcoderx.github.io/solopup-memory/guides/privacy.en.html) · [Capabilities and limitations](https://oakcoderx.github.io/solopup-memory/guides/limits.en.html) · [FAQ](https://oakcoderx.github.io/solopup-memory/faq.en.html) · [Glossary](https://oakcoderx.github.io/solopup-memory/glossary.en.html) · [Press kit](https://oakcoderx.github.io/solopup-memory/press-kit.en.html)

The guides above are in English. Linked historical run records remain in their original language.

## Engineering articles

- [0.28 engineering review and Claude Code comparison](https://oakcoderx.github.io/solopup-memory/articles/01-solopup-0.28-benchmark-review.en.html)
- [Memory, intelligence, and agent harnesses](https://oakcoderx.github.io/solopup-memory/articles/02-memory-intelligence-and-harness.en.html)

Help improve DSH memory: [fork the source](https://github.com/OakcoderX/solopup-memory/fork) or [share a fictional reproduction](https://github.com/OakcoderX/solopup-memory/issues/new/choose) with the versions, steps, and observed output. See the [English GitHub README](https://github.com/OakcoderX/solopup-memory/blob/main/README.en.md) for more examples and limitations.

## Listed on

{% include directory-badges.html %}

**DSH ecosystem:** [DSH Sea](https://dshsea.com/r/oakcoderx/solopup-memory) · [Awesome DeepSeek Harness Plugins (vvlife)](https://github.com/vvlife/awesome-deepseek-harness-plugins#tools--editor-ux) · [Awesome DeepSeek Harness](https://github.com/awesome-deepseekharness/awesome-deepseek-harness/blob/fdfaf4d8ab50daad27265ce97c4f82c07a08dc79/README.md#L102) · [1024 Store](https://deepseek1024.com/plugins/OakcoderX/solopup-memory) · [Awesome DSH Plugins (billLiao)](https://github.com/billLiao/awesome-dsh-plugin/blob/main/categories/memory.md#L191) · [Awesome DSH (0xsline)](https://github.com/0xsline/awesome-deepseek-harness/blob/main/README.md#L208) · [DSH Community Plugin Directory (lwmxiaobei)](https://github.com/lwmxiaobei/dsh-plugins/blob/main/README.md#L297)

**Other public directories:** [AI Central Tools](https://aicentraltools.com/community-tools/solopup-memory/) · [Indie CN](https://dev.summhub.com/en/p/solopup-memory) · [NavXD](https://navxd.com/navigation/en/tool/solopup-memory/) · [Awesome AI Tools](https://docs.aliammari.dev/en/tools/solopup-memory/) · [Aiziyou](https://aiziyou.ai/tool/solopup-memory/) · [AI Tools Capital](https://aitoolscapital.com/tools/solopup-memory) · [ToolPassed](https://toolpassed.com/tools/solopup-memory/) · [PRKatalog](https://prkatalog.info/sites/solopup-memory)

**Agent and context engineering:** [Awesome Agent Infrastructure](https://github.com/backblaze-labs/awesome-agent-infrastructure/blob/main/README.md#L86) · [Awesome Context Engineering](https://github.com/yzfly/awesome-context-engineering/blob/main/README.md#L458) · [Collective AI Tools](https://github.com/hanishrao/collective-ai-tools/blob/main/README.md) · [Awesome AI Coding Tools](https://github.com/launchapp-dev/awesome-ai-coding-tools#prompt--context-engineering) · [Awesome AI Agents](https://github.com/Jenqyang/Awesome-AI-Agents/blob/main/README.md#L304)

These are directory listings, not endorsements or independent tests. Scores or votes on badges are the directory’s own metrics. Some entries still describe an earlier beta; use the stable release above for current installation.

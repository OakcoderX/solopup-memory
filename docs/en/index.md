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

**Current stable release: 0.29.0.** Requirements: Node.js 24.9 or newer, and DSH 0.2.1-rc.0 or newer but below 0.3.0. The release was tested in an isolated ordinary DSH profile on macOS.

```sh
dsh plugin --profile desktop add solopup-memory@0.29.0 --ignore-scripts
```

Restart the same profile and check the loaded version with `memory_status`. Back up your memory store before upgrading. Keep only one plugin in the profile's memory slot: do not enable `dsh-fish-memory` alongside SoloPup Memory. This plugin does not take over QQ, Bilibili, or desktop pet memory. Configured model APIs may charge.

[Get it on npm](https://www.npmjs.com/package/solopup-memory/v/0.29.0) · [Release and checksums](https://github.com/OakcoderX/solopup-memory/releases/tag/v0.29.0) · [Full install guide (bilingual)](https://oakcoderx.github.io/solopup-memory/guides/quickstart.html)

## Try it in three minutes

In a fictional project, ask DSH to shortlist long films, then explicitly change the rule to “ten minutes or less.” Open a fresh chat in the same workspace and try the task without repeating the rule. Check the saved shortlist and ask for the original correction. In another workspace, verify that the rule does not carry over.

[Run the companion memory trial](https://oakcoderx.github.io/solopup-memory/articles/04-dsh-fish-memory-029.en.html) · [Read the 0.29 engineering overview](https://oakcoderx.github.io/solopup-memory/articles/03-dsh-native-engineering-overview.en.html) · [See the 0.29.0 desktop test evidence](https://github.com/OakcoderX/solopup-memory/blob/v0.29.0/release-evidence/0.29.0.json)

Version 0.29 separates seven-day notes from standing instructions and filters recognized scheduled and external events. Saving or recalling information can still fail. Verify important decisions and the finished work.

## 5,000 npm downloads

[![npm downloads in the last week](https://img.shields.io/npm/dw/solopup-memory)](https://www.npmjs.com/package/solopup-memory) [![GitHub stars](https://img.shields.io/github/stars/OakcoderX/solopup-memory)](https://github.com/OakcoderX/solopup-memory#readme)

**🎉 5,000 npm downloads and counting!** Thanks to everyone who tried SoloPup Memory and shared feedback. npm recorded [5,141 downloads](https://api.npmjs.org/downloads/point/2026-10-30:2026-11-29/solopup-memory) from October 30 through November 29, 2026 (UTC). Downloads are not unique users. If the plugin helped you, [give it a star on GitHub ⭐](https://github.com/OakcoderX/solopup-memory#readme) so more DSH users can find it.

## Earlier engineering notes

- [0.28 engineering review and Claude Code comparison](https://oakcoderx.github.io/solopup-memory/articles/01-solopup-0.28-benchmark-review.en.html)
- [Memory, intelligence, and agent harnesses](https://oakcoderx.github.io/solopup-memory/articles/02-memory-intelligence-and-harness.en.html)
- [Earlier delivery checks and their limits](https://github.com/OakcoderX/solopup-memory/blob/v0.26.0-beta.1/docs/runs/2026-11-18-memory-delivery.md)
- [Automatic corrections experiment in 0.27.0-beta.2](https://github.com/OakcoderX/solopup-memory/blob/main/docs/runs/2026-11-25-dream-auto.md)

Help improve DSH memory: [fork the source](https://github.com/OakcoderX/solopup-memory/fork) or [share a fictional reproduction](https://github.com/OakcoderX/solopup-memory/issues/new/choose) with the versions, steps, and observed output. See the [English GitHub README](https://github.com/OakcoderX/solopup-memory/blob/main/README.en.md) for more examples and limitations.

## Listed on

[DSH Sea](https://dshsea.com/r/oakcoderx/solopup-memory) · [Awesome DeepSeek Harness Plugins](https://github.com/vvlife/awesome-deepseek-harness-plugins#tools--editor-ux) · [Agent Stack Directory](https://agentstackdirectory.com/tools/solopup-memory/) · [AI Central Tools](https://aicentraltools.com/community-tools/solopup-memory/)

Listings are not endorsements or independent tests. Some still describe an earlier beta; use the stable release above for current installation.

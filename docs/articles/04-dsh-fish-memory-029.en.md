---
title: "DSH Companion Memory Tutorial: A Three-Minute SoloPup Memory 0.29 Trial"
description: "Try a fictional shortlist in a fresh DeepSeek Harness chat. Check source recall and workspace isolation, and see why dsh-fish-memory must not share the same profile."
lang: en
locale: en_US
alternate_zh: /articles/04-dsh-fish-memory-029.html
alternate_en: /articles/04-dsh-fish-memory-029.en.html
---

[中文](https://oakcoderx.github.io/solopup-memory/articles/04-dsh-fish-memory-029.html) · [Guide home](https://oakcoderx.github.io/solopup-memory/en/)

# Raising a DSH companion: keep its activity separate from your instructions

**Historical reproduction version: 0.29.0.** [GitHub release and checksums](https://github.com/OakcoderX/solopup-memory/releases/tag/v0.29.0) · [Pinned npm version](https://www.npmjs.com/package/solopup-memory/v/0.29.0). Pin this version to reproduce the steps below.

**For a new install, use stable 0.32.0.** [Quickstart](https://github.com/OakcoderX/solopup-memory/blob/main/docs/guides/quickstart.md) · [npm 0.32.0](https://www.npmjs.com/package/solopup-memory/v/0.32.0) · [GitHub Release](https://github.com/OakcoderX/solopup-memory/releases/tag/v0.32.0). · [What's new in 0.32 and DSH Go testing](https://oakcoderx.github.io/solopup-memory/articles/05-solopup-032-dsh-go.en.html)

Your fish can browse on its own. Its scheduled activity should not become something you told it to do. A passing “I’m picking films today” should not replace a project rule you explicitly changed.

Version 0.29 keeps temporary workspace observations separate from durable, source-linked decisions. Daily notes use relative date labels. By default, notes more than seven local calendar days old are excluded from recent context. The plugin attempts to prune old note files when it next records an eligible note in that workspace, not on an idle timer. Recognized scheduled, synthetic and external-origin events are excluded from those notes. Version 0.29 adds native Chinese word segmentation, concept aliases and gentle freshness ranking. These are retrieval changes, not guarantees of correct recall or model behavior.

## A three-minute check, before installing anything

In a fictional workspace, ask for long films first, then explicitly replace that rule with “keep only films of ten minutes or less.” In a fresh chat in that workspace, supply three invented films lasting 6, 10 and 24 minutes and ask the assistant to save a shortlist. Don't repeat the rule. Check the saved file, then ask for the original correction. In another empty workspace, the rule should not carry over. If you can safely generate a fictional scheduled event and inspect receipts, check that the event does not appear in the owner's daily notes. Keep this separate from whether the file is correct.

This is a trial protocol, not a score. [More examples](https://oakcoderx.github.io/solopup-memory/guides/dsh-fish-memory.html) · [Share a synthetic reproduction](https://github.com/OakcoderX/solopup-memory/issues/new/choose).

## Already using a companion plugin?

The [0.29.0 desktop acceptance receipt](https://github.com/OakcoderX/solopup-memory/releases/download/v0.29.0/desktop-acceptance.json) separates the macOS DSH 0.2.2-rc.3 checks. `dsh-bili-whale` and `dsh-dafeiyu` passed configuration startup checks; live Bilibili activity was not tested. `dsh-soul` was also exercised in live DeepSeek Flash sessions. Super Agent was not retested. SoloPup and `dsh-fish-memory` share the `memory` slot: choose one per profile and back up before switching. This is for native DSH text chats, not migration or sharing of QQ, Bilibili or desktop-pet memory.

To reproduce the 0.29.0 checks only:

```sh
dsh plugin --profile desktop add solopup-memory@0.29.0 --ignore-scripts
```

See the [engineering overview](https://oakcoderx.github.io/solopup-memory/articles/03-dsh-native-engineering-overview.en.html), [CI](https://github.com/OakcoderX/solopup-memory/actions/runs/46390107360) or [fork the source](https://github.com/OakcoderX/solopup-memory/fork). Share your exact host, model and plugin versions, a fictional case and the outcome, including failures.
